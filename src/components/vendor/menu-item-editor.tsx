"use client";

import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { Loader } from "@/components/ui/loader";
import { zar } from "@/lib/money";
import { CUSTOM_MENU_CATEGORY, MENU_CATEGORY_OPTIONS, menuCategoryOptions } from "@/lib/menu-categories";
import { cachedFetch, clearClientReadCache } from "@/lib/client-read-cache";
import { normalizeProductPreparation } from "@/lib/product-preparation";
import { shopCatalogueDepartmentLabel } from "@/lib/shop-catalogue-labels";
import type { VendorOptionGroupInput } from "@/lib/vendor-menu-options";
import { VendorMenuCatalogue } from "@/components/vendor/vendor-menu-catalogue";
import type { LocalMarketBundleType } from "@/lib/local-markets";
import type { LivestockColor } from "@/lib/livestock-listings";
import { BUTCHERY_FILTERS } from "@/lib/shop/taxonomy";
import { ELECTRONICS_ACCESSORY_GROUPS } from "@/lib/electronics-taxonomy";
import { BarcodeScannerModal } from "@/components/vendor/barcode-scanner-modal";
import { barcodeLookupSourceLabel, normalizeBarcode, type BarcodeLookupSource } from "@/lib/barcode-lookup";

type EditorOption = VendorOptionGroupInput["options"][number] & { key: string };
type EditorOptionGroup = Omit<VendorOptionGroupInput, "options"> & { key: string; options: EditorOption[] };
type LocalMarketCategory = { id: string; slug: string; name: string; parentCategoryId: string; parentCategoryName: string };
type LivestockCategory = { id: string; slug: string; name: string };
type CatalogueDepartment = { id: string; name: string; sort_order: number };
type CatalogueCategory = { id: string; department_id: string; slug: string; name: string; sort_order: number };
type CatalogueSubcategory = { id: string; category_id: string; name: string; sort_order: number };
type BarcodeLookupFeedback = {
  status: "loading" | "found" | "not-found" | "error";
  scannedBarcode: string;
  searchedBarcode: string;
  text: string;
  source?: BarcodeLookupSource;
  category?: string | null;
};

type Product = {
  id: string;
  name: string;
  description: string | null;
  menu_category: string;
  subcategory_id?: string | null;
  department_id?: string | null;
  category_id?: string | null;
  attributes?: Record<string, string>;
  barcode?: string | null;
  price_cents: number;
  is_available: boolean;
  track_stock: boolean;
  stock_count: number | null;
  low_stock_threshold: number | null;
  catalogue_product_id?: string | null;
  local_market_category_id: string | null;
  local_market_category_name?: string | null;
  livestock_category_id?: string | null;
  livestock_category_name?: string | null;
  livestock_category_slug?: string | null;
  livestock_color?: LivestockColor | null;
  market_bundle_type: LocalMarketBundleType | null;
  market_bundle_value: number | string | null;
  market_bundle_unit: string | null;
  ready_now: boolean;
  prep_minutes: number | null;
  available_for_delivery: boolean;
  available_for_collection: boolean;
  product_images: { id: string; path: string; sort_order: number; url: string }[];
  optionGroups: VendorOptionGroupInput[];
};

function editorKey() {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function editorGroups(groups: VendorOptionGroupInput[]): EditorOptionGroup[] {
  return groups.map((group) => ({
    ...group,
    key: editorKey(),
    options: group.options.map((option) => ({ ...option, key: editorKey() })),
  }));
}

async function compress(file: File): Promise<Blob> {
  const image = await createImageBitmap(file);
  const scale = Math.min(1, 1200 / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Could not prepare this image.");
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.82));
  if (!blob) throw new Error("Could not compress this image.");
  if (blob.size > 5 * 1024 * 1024) throw new Error("The compressed image is larger than 5 MB.");
  return blob;
}

export function MenuItemEditor({ itemId }: { itemId: string }) {
  const router = useRouter();
  const isNew = itemId === "new";
  const [product, setProduct] = useState<Product | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [categoryChoice, setCategoryChoice] = useState<string>(MENU_CATEGORY_OPTIONS[0]);
  const [customCategory, setCustomCategory] = useState("");
  const [menuCategories, setMenuCategories] = useState<string[]>([]);
  const [catalogueDepartments, setCatalogueDepartments] = useState<CatalogueDepartment[]>([]);
  const [catalogueCategories, setCatalogueCategories] = useState<CatalogueCategory[]>([]);
  const [catalogueSubcategories, setCatalogueSubcategories] = useState<CatalogueSubcategory[]>([]);
  const [catalogueDepartmentId, setCatalogueDepartmentId] = useState("");
  const [catalogueCategoryId, setCatalogueCategoryId] = useState("");
  const [subcategoryId, setSubcategoryId] = useState("");
  const [price, setPrice] = useState("");
  const [available, setAvailable] = useState(true);
  const [readyNow, setReadyNow] = useState(false);
  const [prepMinutes, setPrepMinutes] = useState<number | null>(null);
  const [defaultPrepMinutes, setDefaultPrepMinutes] = useState(20);
  const [availableForDelivery, setAvailableForDelivery] = useState(true);
  const [availableForCollection, setAvailableForCollection] = useState(true);
  const [trackStock, setTrackStock] = useState(false);
  const [stockCount, setStockCount] = useState(0);
  const [lowStock, setLowStock] = useState(5);
  const [optionGroups, setOptionGroups] = useState<EditorOptionGroup[]>([]);
  const [localMarketMode, setLocalMarketMode] = useState(false);
  const [butcheryMode, setButcheryMode] = useState(false);
  const [allowedButcheryDepartmentNames, setAllowedButcheryDepartmentNames] = useState<string[]>([]);
  const [electronicsMode, setElectronicsMode] = useState(false);
  const [allowedElectronicsGroupSlugs, setAllowedElectronicsGroupSlugs] = useState<string[]>([]);
  const [electronicsEntryMode, setElectronicsEntryMode] = useState<"choose" | "manual">(isNew ? "choose" : "manual");
  const [electronicsGroupId, setElectronicsGroupId] = useState("");
  const [electronicsProductTypeId, setElectronicsProductTypeId] = useState("");
  const [electronicsBrand, setElectronicsBrand] = useState("");
  const [electronicsModelName, setElectronicsModelName] = useState("");
  const [barcode, setBarcode] = useState("");
  const [barcodeSource, setBarcodeSource] = useState<BarcodeLookupSource | "">("");
  const [barcodeScannerOpen, setBarcodeScannerOpen] = useState(false);
  const [barcodeLookupBusy, setBarcodeLookupBusy] = useState(false);
  const [barcodeLookupAvailable, setBarcodeLookupAvailable] = useState(false);
  const [barcodeLookupFeedback, setBarcodeLookupFeedback] = useState<BarcodeLookupFeedback | null>(null);
  const [butcherySellingUnit, setButcherySellingUnit] = useState<"pack" | "kg">("pack");
  const [butcheryAttributes, setButcheryAttributes] = useState<Record<string, string>>({});
  const [localMarketCategories, setLocalMarketCategories] = useState<LocalMarketCategory[]>([]);
  const [livestockMode, setLivestockMode] = useState(false);
  const [livestockListingsReady, setLivestockListingsReady] = useState(true);
  const [livestockCategories, setLivestockCategories] = useState<LivestockCategory[]>([]);
  const [livestockCategoryId, setLivestockCategoryId] = useState("");
  const [livestockColor, setLivestockColor] = useState<LivestockColor | "">("");
  const [localMarketGroupId, setLocalMarketGroupId] = useState("");
  const [localMarketCategoryId, setLocalMarketCategoryId] = useState("");
  const [bundleType, setBundleType] = useState<LocalMarketBundleType>("single");
  const [bundleValue, setBundleValue] = useState("");
  const [bundleUnit, setBundleUnit] = useState("kg");
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [deletingImageId, setDeletingImageId] = useState("");
  const [loading, setLoading] = useState(!isNew);
  const [menuModeLoaded, setMenuModeLoaded] = useState(false);
  const [manualMenuAllowed, setManualMenuAllowed] = useState(false);
  const [menuModeError, setMenuModeError] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const localMarketGroups = useMemo(() => {
    const groups = new Map<string, string>();
    for (const category of localMarketCategories) {
      groups.set(category.parentCategoryId, category.parentCategoryName);
    }
    return [...groups].map(([id, groupName]) => ({ id, name: groupName }));
  }, [localMarketCategories]);
  const localMarketItems = useMemo(
    () => localMarketCategories.filter((category) => category.parentCategoryId === localMarketGroupId),
    [localMarketCategories, localMarketGroupId],
  );
  const livestockListingMode = livestockMode && (isNew || Boolean(product?.livestock_category_id));
  const butcheryListingMode = butcheryMode && (isNew || Boolean(product?.department_id || product?.category_id));
  const electronicsListingMode = electronicsMode && (isNew || Boolean(product?.department_id || product?.category_id));
  const electronicsDepartment = catalogueDepartments.find((department) => department.name === "Electronics & Accessories");
  const allowedElectronicsGroups = ELECTRONICS_ACCESSORY_GROUPS.filter((group) => allowedElectronicsGroupSlugs.includes(group.slug));
  const electronicsCatalogueGroups = catalogueCategories.filter((category) =>
    category.department_id === electronicsDepartment?.id
    && allowedElectronicsGroups.some((group) => group.slug === category.slug),
  );
  const electronicsProductTypes = catalogueSubcategories.filter((subcategory) =>
    subcategory.category_id === electronicsGroupId,
  );

  useEffect(() => {
    let cancelled = false;
    void cachedFetch("/api/vendor/menu", { cache: "no-store" }).then(async (response) => {
      const body = await response.json() as {
        menuCategories?: string[];
        defaultPrepMinutes?: number;
        canManageManualMenu?: boolean;
        barcodeLookupAvailable?: boolean;
        localMarketMode?: boolean;
        localMarketCategories?: LocalMarketCategory[];
        livestockMode?: boolean;
        livestockCategories?: LivestockCategory[];
        livestockListingsReady?: boolean;
        butcheryMode?: boolean;
        allowedButcheryDepartmentNames?: string[];
        electronicsMode?: boolean;
        allowedElectronicsGroupSlugs?: string[];
        departments?: CatalogueDepartment[];
        categories?: CatalogueCategory[];
        subcategories?: CatalogueSubcategory[];
        error?: string;
      };
      if (!response.ok) throw new Error(body.error ?? "Could not load menu categories.");
      if (typeof body.canManageManualMenu !== "boolean") throw new Error("Could not determine your menu options.");
      if (!cancelled) {
        setMenuCategories(body.menuCategories ?? []);
        setDefaultPrepMinutes(body.defaultPrepMinutes ?? 20);
        setManualMenuAllowed(body.canManageManualMenu);
        setBarcodeLookupAvailable(body.barcodeLookupAvailable === true);
        setLocalMarketMode(body.localMarketMode === true);
        setButcheryMode(body.butcheryMode === true);
        setAllowedButcheryDepartmentNames(body.allowedButcheryDepartmentNames ?? []);
        setElectronicsMode(body.electronicsMode === true);
        setAllowedElectronicsGroupSlugs(body.allowedElectronicsGroupSlugs ?? []);
        setLocalMarketCategories(body.localMarketCategories ?? []);
        setLivestockMode(body.livestockMode === true);
        setLivestockListingsReady(body.livestockListingsReady !== false);
        setLivestockCategories(body.livestockCategories ?? []);
        setCatalogueDepartments(body.departments ?? []);
        setCatalogueCategories(body.categories ?? []);
        setCatalogueSubcategories(body.subcategories ?? []);
      }
    }).catch((reason: unknown) => {
      if (!cancelled) {
        const message = reason instanceof Error ? reason.message : "Could not load menu categories.";
        setError(message);
        setMenuModeError(message);
      }
    }).finally(() => {
      if (!cancelled) setMenuModeLoaded(true);
    });
    return () => { cancelled = true; };
  }, [isNew]);

  useEffect(() => {
    if (!localMarketCategories.length) return;
    const selectedItem = localMarketCategories.find((category) => category.id === localMarketCategoryId);
    if (selectedItem) {
      if (selectedItem.parentCategoryId !== localMarketGroupId) setLocalMarketGroupId(selectedItem.parentCategoryId);
      return;
    }
    const selectedGroup = localMarketGroups.find((group) => group.id === localMarketGroupId) ?? localMarketGroups[0];
    if (!selectedGroup) return;
    if (selectedGroup.id !== localMarketGroupId) setLocalMarketGroupId(selectedGroup.id);
    setLocalMarketCategoryId(
      localMarketCategories.find((category) => category.parentCategoryId === selectedGroup.id)?.id ?? "",
    );
  }, [localMarketCategories, localMarketCategoryId, localMarketGroupId, localMarketGroups]);

  useEffect(() => {
    if (livestockCategoryId || !livestockCategories.length) return;
    setLivestockCategoryId(livestockCategories[0].id);
  }, [livestockCategories, livestockCategoryId]);

  useEffect(() => {
    if (isNew) return;
    void cachedFetch(`/api/vendor/menu/${itemId}`).then(async (response) => {
      const body = await response.json() as { product?: Product; error?: string };
      if (!response.ok || !body.product) throw new Error(body.error ?? "Could not load this item.");
      const row = body.product;
      setProduct(row);
      setName(row.name);
      setDescription(row.description ?? "");
      setSubcategoryId(row.subcategory_id ?? "");
      setCatalogueDepartmentId(row.department_id ?? "");
      setCatalogueCategoryId(row.category_id ?? "");
      setElectronicsGroupId(row.category_id ?? "");
      setElectronicsProductTypeId(row.subcategory_id ?? "");
      setElectronicsBrand(row.attributes?.brand ?? "");
      setElectronicsModelName(row.attributes?.modelName ?? "");
      const savedBarcodeSource = row.attributes?.barcodeSource;
      setBarcodeSource(savedBarcodeSource === "upcitemdb"
        || savedBarcodeSource === "open-products-facts"
        || savedBarcodeSource === "open-food-facts"
        || savedBarcodeSource === "open-beauty-facts"
        || savedBarcodeSource === "open-pet-food-facts"
        || savedBarcodeSource === "own-catalogue" ? savedBarcodeSource : "");
      setBarcode(row.barcode ?? "");
      setButcherySellingUnit(row.attributes?.selling_unit === "kg" ? "kg" : "pack");
      setButcheryAttributes(Object.fromEntries(
        BUTCHERY_FILTERS.flatMap(({ key }) => typeof row.attributes?.[key] === "string" ? [[key, row.attributes[key]]] : []),
      ));
      setLocalMarketCategoryId(row.local_market_category_id ?? "");
      setLivestockCategoryId(row.livestock_category_id ?? "");
      setLivestockColor(row.livestock_color ?? "");
      setBundleType(row.market_bundle_type ?? "single");
      setBundleValue(row.market_bundle_value === null ? "" : String(row.market_bundle_value));
      setBundleUnit(row.market_bundle_unit ?? (row.market_bundle_type === "count" ? "pieces" : "kg"));
      if (MENU_CATEGORY_OPTIONS.includes(row.menu_category as typeof MENU_CATEGORY_OPTIONS[number])) {
        setCategoryChoice(row.menu_category);
        setCustomCategory("");
      } else {
        setCategoryChoice(CUSTOM_MENU_CATEGORY);
        setCustomCategory(row.menu_category);
      }
      setPrice((row.price_cents / 100).toFixed(2));
      setAvailable(row.is_available);
      const preparation = normalizeProductPreparation(row.ready_now, row.prep_minutes);
      setReadyNow(preparation.readyNow);
      setPrepMinutes(preparation.prepMinutes);
      setAvailableForDelivery(row.available_for_delivery);
      setAvailableForCollection(row.available_for_collection);
      setTrackStock(row.track_stock);
      setStockCount(row.stock_count ?? 0);
      setLowStock(row.low_stock_threshold ?? 5);
      setOptionGroups(editorGroups(row.optionGroups ?? []));
    }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load this item."))
      .finally(() => setLoading(false));
  }, [isNew, itemId]);

  useEffect(() => {
    if (!subcategoryId) return;
    const subcategory = catalogueSubcategories.find((item) => item.id === subcategoryId);
    if (!subcategory) return;
    const category = catalogueCategories.find((item) => item.id === subcategory.category_id);
    if (!category) return;
    setCatalogueCategoryId(category.id);
    setCatalogueDepartmentId(category.department_id);
  }, [subcategoryId, catalogueCategories, catalogueSubcategories]);

  useEffect(() => {
    if (!butcheryMode || catalogueDepartmentId || !catalogueDepartments.length) return;
    const department = catalogueDepartments.find((item) => item.name === allowedButcheryDepartmentNames[0]);
    if (department) setCatalogueDepartmentId(department.id);
  }, [allowedButcheryDepartmentNames, butcheryMode, catalogueDepartmentId, catalogueDepartments]);

  useEffect(() => {
    if (!electronicsMode || catalogueDepartmentId || !electronicsDepartment) return;
    setCatalogueDepartmentId(electronicsDepartment.id);
  }, [catalogueDepartmentId, electronicsDepartment, electronicsMode]);

  async function uploadImages(productId: string) {
    const client = supabaseBrowser();
    for (const file of files) {
      const blob = await compress(file);
      const signedResponse = await fetch(`/api/vendor/menu/${productId}/images`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ size: blob.size }),
      });
      const signed = await signedResponse.json() as { path?: string; token?: string; error?: string };
      if (!signedResponse.ok || !signed.path || !signed.token) throw new Error(signed.error ?? "Could not prepare image upload.");
      const { error: uploadError } = await client.storage.from("product-images")
        .uploadToSignedUrl(signed.path, signed.token, blob, { contentType: "image/webp", cacheControl: "31536000" });
      if (uploadError) throw new Error(`Image upload failed: ${uploadError.message}`);
      const completeResponse = await fetch(`/api/vendor/menu/${productId}/images/complete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: signed.path }),
      });
      const complete = await completeResponse.json() as { error?: string };
      if (!completeResponse.ok) throw new Error(complete.error ?? "Image uploaded but could not be attached to the item.");
    }
  }

  const handleBarcodeDetected = useCallback(async (value: string) => {
    const normalizedBarcode = normalizeBarcode(value);
    setBarcode(normalizedBarcode);
    setBarcodeSource("");
    setBarcodeLookupBusy(true);
    setError("");
    setMessage("");
    setBarcodeLookupFeedback({
      status: "loading",
      scannedBarcode: value,
      searchedBarcode: normalizedBarcode,
      text: "Looking up this barcode…",
    });
    try {
      const response = await fetch(`/api/barcode-lookup?barcode=${encodeURIComponent(value)}`, { cache: "no-store" });
      const result = await response.json() as {
        found?: boolean;
        barcode?: string;
        product?: { barcode: string; title: string; brand: string | null; description: string | null; imageUrl: string | null; category: string | null; source: BarcodeLookupSource };
        error?: string;
      };
      setBarcodeScannerOpen(false);
      setElectronicsEntryMode("manual");
      const searchedBarcode = result.barcode ?? result.product?.barcode ?? value.trim();
      if (!response.ok) {
        setBarcodeLookupFeedback({
          status: "error",
          scannedBarcode: value,
          searchedBarcode,
          text: `${result.error ?? "Barcode lookup is unavailable."} Enter product details manually.`,
        });
        return;
      }
      if (!result.found || !result.product) {
        setBarcodeLookupFeedback({
          status: "not-found",
          scannedBarcode: value,
          searchedBarcode,
          text: "No product matched this barcode. Enter product details manually; the scanned barcode is kept in the form.",
        });
        return;
      }
      const title = result.product.title.trim();
      if (electronicsListingMode) {
        const foundBrand = result.product.brand ?? "";
        const model = foundBrand && title.toLocaleLowerCase().startsWith(foundBrand.toLocaleLowerCase())
          ? title.slice(foundBrand.length).trim()
          : title;
        setElectronicsBrand(foundBrand);
        setElectronicsModelName(model);
        const categoryName = result.product.category?.trim() ?? "";
        if (categoryName) {
          const matchingGroup = allowedElectronicsGroups.find((group) =>
            categoryName.toLocaleLowerCase() === group.name.toLocaleLowerCase()
            || categoryName.toLocaleLowerCase().includes(group.name.toLocaleLowerCase().split(" ")[0]));
          if (matchingGroup) {
            const matchingCatalogueGroup = electronicsCatalogueGroups.find((group) => group.slug === matchingGroup.slug);
            if (matchingCatalogueGroup) setElectronicsGroupId(matchingCatalogueGroup.id);
          }
        }
      } else {
        setName(title);
      }
      if (result.product.description) setDescription(result.product.description);
      setBarcodeSource(result.product.source);
      setBarcodeLookupFeedback({
        status: "found",
        scannedBarcode: value,
        searchedBarcode,
        source: result.product.source,
        category: result.product.category,
        text: `Product found via ${barcodeLookupSourceLabel(result.product.source)}. Verify the details before saving.`,
      });
    } catch (reason) {
      setBarcodeScannerOpen(false);
      setElectronicsEntryMode("manual");
      setBarcodeLookupFeedback({
        status: "error",
        scannedBarcode: value,
        searchedBarcode: normalizedBarcode,
        text: `${reason instanceof Error ? reason.message : "Barcode lookup failed."} Enter product details manually.`,
      });
    } finally {
      setBarcodeLookupBusy(false);
    }
  }, [allowedElectronicsGroups, electronicsCatalogueGroups, electronicsListingMode]);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const priceCents = Math.round(Number(price.replace(",", ".")) * 100);
      if (!Number.isSafeInteger(priceCents) || priceCents < 1) throw new Error("Enter a valid price greater than zero.");
      let productId = itemId;
      if (electronicsListingMode) {
        if (!electronicsGroupId || !electronicsProductTypeId) throw new Error("Choose an Electronics category and product type.");
        if (!files.length && !product?.product_images.length) {
          throw new Error("Add a product image before saving.");
        }
        const payload = {
          groupId: electronicsGroupId,
          productTypeId: electronicsProductTypeId,
          brand: electronicsBrand,
          modelName: electronicsModelName,
          description,
          barcode: barcode || null,
          barcodeSource: barcodeSource || null,
          priceCents,
          isAvailable: available,
          availableForDelivery,
          availableForCollection,
        };
        const response = await fetch(isNew ? "/api/vendor/menu" : `/api/vendor/menu/${itemId}`, {
          method: isNew ? "POST" : "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const result = await response.json() as { productId?: string; error?: string };
        if (!response.ok || (isNew && !result.productId)) throw new Error(result.error ?? "Could not save this Electronics item.");
        if (isNew) productId = result.productId as string;
      } else if (butcheryListingMode) {
        if (!catalogueDepartmentId || !catalogueCategoryId) throw new Error("Choose a Butchery department and category.");
        const payload = {
          name,
          description,
          departmentId: catalogueDepartmentId,
          categoryId: catalogueCategoryId,
          subcategoryId: subcategoryId || null,
          sellingUnit: butcherySellingUnit,
          priceCents,
          stockCount,
          lowStockThreshold: lowStock,
          isAvailable: available,
          availableForDelivery,
          availableForCollection,
          barcode: barcode || null,
          barcodeSource: barcodeSource || null,
          attributes: butcheryAttributes,
          optionGroups: optionGroups.map((group) => ({
            name: group.name,
            selectionType: group.selectionType,
            required: group.required,
            maxSelections: group.maxSelections,
            options: group.options.map((option) => ({
              name: option.name,
              priceDeltaCents: option.priceDeltaCents,
            })),
          })),
        };
        const response = await fetch(isNew ? "/api/vendor/menu" : `/api/vendor/menu/${itemId}`, {
          method: isNew ? "POST" : "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const result = await response.json() as { productId?: string; error?: string };
        if (!response.ok || (isNew && !result.productId)) throw new Error(result.error ?? "Could not save this Butchery item.");
        if (isNew) productId = result.productId as string;
      } else if (livestockListingMode) {
        if (!livestockCategoryId) throw new Error("Choose a live stock category.");
        const numericBundleValue = bundleType === "single" ? null : Number(bundleValue);
        if (bundleType !== "single" && (!Number.isFinite(numericBundleValue) || numericBundleValue === null || numericBundleValue <= 0)) {
          throw new Error("Enter a valid bundle quantity.");
        }
        if (bundleType === "count" && numericBundleValue !== null && !Number.isInteger(numericBundleValue)) {
          throw new Error("Enter a whole number for a counted bundle.");
        }
        const payload = {
          livestockCategoryId,
          livestockColor: livestockColor || null,
          bundleType,
          bundleValue: numericBundleValue,
          bundleUnit: bundleType === "single" ? null : bundleUnit,
          priceCents,
          isAvailable: available,
          availableForDelivery,
          availableForCollection,
        };
        const response = await fetch(isNew ? "/api/vendor/menu" : `/api/vendor/menu/${itemId}`, {
          method: isNew ? "POST" : "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const result = await response.json() as { productId?: string; error?: string };
        if (!response.ok || (isNew && !result.productId)) throw new Error(result.error ?? "Could not save this live stock listing.");
        if (isNew) productId = result.productId as string;
      } else if (localMarketMode) {
        if (!localMarketCategoryId) throw new Error("Choose an item.");
        const numericBundleValue = bundleType === "single" ? null : Number(bundleValue);
        if (bundleType !== "single" && (!Number.isFinite(numericBundleValue) || numericBundleValue === null || numericBundleValue <= 0)) {
          throw new Error("Enter a valid bundle quantity.");
        }
        if (bundleType === "count" && numericBundleValue !== null && !Number.isInteger(numericBundleValue)) {
          throw new Error("Enter a whole number for a counted bundle.");
        }
        const payload = {
          localMarketCategoryId,
          bundleType,
          bundleValue: numericBundleValue,
          bundleUnit: bundleType === "single" ? null : bundleUnit,
          priceCents,
          isAvailable: available,
          availableForDelivery,
          availableForCollection,
        };
        const response = await fetch(isNew ? "/api/vendor/menu" : `/api/vendor/menu/${itemId}`, {
          method: isNew ? "POST" : "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const result = await response.json() as { productId?: string; error?: string };
        if (!response.ok || (isNew && !result.productId)) throw new Error(result.error ?? "Could not save this Local Markets listing.");
        if (isNew) productId = result.productId as string;
      } else {
        const catalogueProduct = Boolean(product?.catalogue_product_id);
        if (!catalogueProduct && !subcategoryId) throw new Error("Choose a catalogue subcategory for this item.");
        const payload = {
          ...(catalogueProduct ? {} : {
            name,
            description,
            menuCategory: categoryChoice === CUSTOM_MENU_CATEGORY ? customCategory.trim() : categoryChoice,
            subcategoryId,
            priceCents,
            readyNow,
            prepMinutes,
            trackStock,
            stockCount: trackStock ? stockCount : null,
            lowStockThreshold: trackStock ? lowStock : null,
            barcode: barcode || null,
            barcodeSource: barcodeSource || null,
            optionGroups: optionGroups.map((group) => ({
              name: group.name,
              selectionType: group.selectionType,
              required: group.required,
              maxSelections: group.maxSelections,
              options: group.options.map((option) => ({
                name: option.name,
                priceDeltaCents: option.priceDeltaCents,
              })),
            })),
          }),
          isAvailable: available,
          availableForDelivery,
          availableForCollection,
        };
        if (isNew) {
          const response = await fetch("/api/vendor/menu", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              name, description, menuCategory: payload.menuCategory, subcategoryId, priceCents, readyNow, prepMinutes,
              availableForDelivery, availableForCollection, trackStock,
              barcode: barcode || null, barcodeSource: barcodeSource || null,
              stockCount: trackStock ? stockCount : null,
              lowStockThreshold: trackStock ? lowStock : null,
              isAvailable: available,
              optionGroups: payload.optionGroups,
            }),
          });
          const result = await response.json() as { productId?: string; error?: string };
          if (!response.ok || !result.productId) throw new Error(result.error ?? "Could not create this item.");
          productId = result.productId;
        } else {
          const response = await fetch(`/api/vendor/menu/${itemId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
          const result = await response.json() as { error?: string };
          if (!response.ok) throw new Error(result.error ?? "Could not save this item.");
        }
      }
      if (files.length) await uploadImages(productId);
      clearClientReadCache();
      setMessage(butcheryListingMode ? "Butchery item saved." : livestockListingMode ? "Live stock listing saved." : localMarketMode ? "Produce listing saved." : "Menu item saved.");
      if (isNew) router.replace(`/vendor/menu/${productId}`);
      else {
        setFiles([]);
        const response = await cachedFetch(`/api/vendor/menu/${productId}`);
        const result = await response.json() as { product?: Product };
        if (response.ok && result.product) setProduct(result.product);
      }
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not save this item."); }
    finally { setBusy(false); }
  }

  async function deleteItem() {
    if (!window.confirm(`Delete “${name}” from your menu?`)) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/vendor/menu/${itemId}`, { method: "DELETE" });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not delete this item.");
      clearClientReadCache();
      router.replace("/vendor/menu");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not delete this item."); }
    finally { setBusy(false); }
  }

  async function deleteImage(imageId: string) {
    if (busy || deletingImageId) return;
    setDeletingImageId(imageId);
    setError("");
    try {
      const response = await fetch(`/api/vendor/menu/${itemId}/images/${imageId}`, { method: "DELETE" });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not remove this photo.");
      clearClientReadCache();
      setProduct((current) => current ? { ...current, product_images: current.product_images.filter((image) => image.id !== imageId) } : current);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not remove this photo.");
    } finally {
      setDeletingImageId("");
    }
  }

  if (!menuModeLoaded) return <div className="card p-5"><Loader size={48} label="Loading menu options…" className="fm-loader--block" /></div>;
  if (menuModeError) return <main className="vendor-page mx-auto max-w-xl px-4 py-6">
    <Link href="/vendor/menu" className="font-bold text-[var(--primary-700)]">{"<"} Menu</Link>
    <p className="mt-5 rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]" role="alert">{menuModeError}</p>
  </main>;
  if (isNew && !manualMenuAllowed && !livestockMode) return <VendorMenuCatalogue />;
  if (loading) return <div className="card p-5"><Loader size={48} label="Loading menu item…" className="fm-loader--block" /></div>;
  if (electronicsListingMode && isNew && electronicsEntryMode === "choose") return <main className="vendor-page mx-auto min-h-screen max-w-xl px-4 py-6 pb-32">
    <Link href="/vendor/menu" className="font-bold text-[var(--primary-700)]">{"<"} Menu</Link>
    <p className="vendor-page-kicker">Your storefront</p>
    <h1 className="my-5 text-3xl font-black">Add Electronics product</h1>
    <p className="mb-5 text-sm text-[var(--text-2)]">Scan a barcode to look up product details, or enter the details yourself.</p>
    {error && <p className="mb-4 rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]" role="alert">{error}</p>}
    {barcodeScannerOpen && <BarcodeScannerModal
      onDetected={handleBarcodeDetected}
      onClose={() => setBarcodeScannerOpen(false)}
    />}
    <section className="card grid gap-3 p-4">
      <button
        className="btn btn-primary w-full"
        type="button"
        disabled={barcodeLookupBusy}
        onClick={() => setBarcodeScannerOpen(true)}
      >{barcodeLookupBusy ? "Looking up barcode…" : "Scan Barcode"}</button>
      <button className="btn btn-light w-full" type="button" onClick={() => setElectronicsEntryMode("manual")}>
        Enter Manually
      </button>
    </section>
  </main>;

  const selectedLivestockCategory = livestockCategories.find((category) => category.id === livestockCategoryId);
  const categoryOptions = menuCategoryOptions(menuCategories);
  const cataloguePreparationFixed = !manualMenuAllowed || Boolean(product?.catalogue_product_id);

  return <main className="vendor-page mx-auto min-h-screen max-w-xl px-4 py-6 pb-32">
    <Link href="/vendor/menu" className="font-bold text-[var(--primary-700)]">{"<"} Menu</Link>
    <p className="vendor-page-kicker">Your storefront</p>
    <h1 className="my-5 text-3xl font-black">{electronicsListingMode
      ? isNew ? "Add Electronics product" : "Edit Electronics product"
      : butcheryListingMode
      ? isNew ? "Add Butchery item" : "Edit Butchery item"
      : livestockListingMode
      ? isNew ? "Add live stock listing" : "Edit live stock listing"
      : localMarketMode
      ? isNew ? "Add produce listing" : "Edit produce listing"
      : isNew ? "Add menu item" : "Edit menu item"}</h1>
    {error && <p className="mb-4 rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]" role="alert">{error}</p>}
    {message && <p className="mb-4 rounded-xl bg-[var(--success-bg)] p-3 text-sm text-[var(--success)]" role="status">{message}</p>}
    {barcodeLookupFeedback && <div
      className={`mb-4 rounded-xl p-3 text-sm ${
        barcodeLookupFeedback.status === "error"
          ? "bg-[var(--danger-bg)] text-[var(--danger)]"
          : barcodeLookupFeedback.status === "found"
          ? "bg-[var(--success-bg)] text-[var(--success)]"
          : "border border-[var(--line)] bg-[var(--surface)] text-[var(--text)]"
      }`}
      role={barcodeLookupFeedback.status === "error" ? "alert" : "status"}
      aria-live={barcodeLookupFeedback.status === "error" ? "assertive" : "polite"}
    >
      <p><strong>Scanned barcode:</strong> <code className="break-all">{barcodeLookupFeedback.scannedBarcode}</code></p>
      {barcodeLookupFeedback.scannedBarcode !== barcodeLookupFeedback.searchedBarcode
        && <p className="mt-1"><strong>Barcode sent to lookup:</strong> <code className="break-all">{barcodeLookupFeedback.searchedBarcode}</code></p>}
      <p className="mt-1">{barcodeLookupFeedback.text}</p>
      {barcodeLookupFeedback.category && <p className="mt-1"><strong>Category:</strong> {barcodeLookupFeedback.category}</p>}
      {barcodeLookupFeedback.source === "open-food-facts" && <a
        className="mt-2 inline-block underline"
        href={`https://world.openfoodfacts.org/product/${encodeURIComponent(barcodeLookupFeedback.searchedBarcode)}`}
        target="_blank"
        rel="noreferrer"
      >Product data: Open Food Facts (ODbL)</a>}
      {barcodeLookupFeedback.source === "open-products-facts" && <a
        className="mt-2 inline-block underline"
        href={`https://world.openproductsfacts.org/product/${encodeURIComponent(barcodeLookupFeedback.searchedBarcode)}`}
        target="_blank"
        rel="noreferrer"
      >Product data: Open Products Facts (ODbL)</a>}
      {barcodeLookupFeedback.source === "open-beauty-facts" && <a
        className="mt-2 inline-block underline"
        href={`https://world.openbeautyfacts.org/product/${encodeURIComponent(barcodeLookupFeedback.searchedBarcode)}`}
        target="_blank"
        rel="noreferrer"
      >Product data: Open Beauty Facts (ODbL)</a>}
      {barcodeLookupFeedback.source === "open-pet-food-facts" && <a
        className="mt-2 inline-block underline"
        href={`https://world.openpetfoodfacts.org/product/${encodeURIComponent(barcodeLookupFeedback.searchedBarcode)}`}
        target="_blank"
        rel="noreferrer"
      >Product data: Open Pet Food Facts (ODbL)</a>}
    </div>}
    <form className="space-y-4" onSubmit={(event) => void save(event)}>
      {!isNew && !product?.catalogue_product_id && <section className="card p-4">
        <h2 className="mb-3 font-bold">Photos <span className="text-sm font-normal text-[var(--muted)]">(first photo is the cover)</span></h2>
        <div className="flex flex-wrap gap-3">
          {product?.product_images.map((image, index) => <div className="relative" key={image.id}>
            <Image className="h-24 w-24 rounded-xl object-cover" src={image.url} alt={`${name} photo ${index + 1}`} width={96} height={96} unoptimized />
            {index === 0 && <span className="absolute inset-x-1 bottom-1 rounded bg-black/70 px-1 text-center text-xs text-white">Cover</span>}
            <button type="button" aria-label={deletingImageId === image.id ? "Removing photo" : "Remove photo"} aria-busy={deletingImageId === image.id} disabled={busy || Boolean(deletingImageId)} className="absolute -right-2 -top-2 grid h-7 w-7 place-items-center rounded-full bg-[var(--danger)] text-white" onClick={() => void deleteImage(image.id)}>{deletingImageId === image.id ? "…" : "×"}</button>
          </div>)}
          <label className="grid h-24 w-24 cursor-pointer place-items-center rounded-xl border-2 border-dashed border-[var(--line)] text-center text-xs text-[var(--text-2)]">+ Add photo<input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(event) => setFiles((current) => [...current, ...Array.from(event.target.files ?? [])].slice(0, 8))} /></label>
        </div>
        {files.length > 0 && <p className="mt-3 text-sm">{files.length} photo(s) ready to upload</p>}
      </section>}
      {isNew && <section className="card p-4">
        <label className="block text-sm font-semibold">Product image<input className="field mt-2" type="file" accept="image/jpeg,image/png,image/webp" multiple required={electronicsListingMode} onChange={(event) => setFiles(Array.from(event.target.files ?? []).slice(0, 8))} /></label>
        <p className="mt-2 text-xs text-[var(--muted)]">Images are compressed to WebP and 1200 px before upload. Up to eight photos.</p>
        {files.length > 0 && <p className="mt-2 text-sm">{files.length} photo(s) selected</p>}
        {barcodeSource && <p className="mt-2 text-xs text-[var(--muted)]">Product details were looked up via {barcodeLookupSourceLabel(barcodeSource)}. Verify the information before publishing; upload your own product photo.</p>}
      </section>}
      {barcodeLookupAvailable && !electronicsListingMode && !localMarketMode && !livestockListingMode && !product?.catalogue_product_id && <section className="card space-y-3 p-4">
        <button
          className="btn btn-light w-full"
          type="button"
          disabled={barcodeLookupBusy}
          onClick={() => setBarcodeScannerOpen(true)}
        >{barcodeLookupBusy ? "Looking up barcode…" : "Scan Barcode"}</button>
        <label className="block text-sm font-semibold">Barcode
          <input
            className="field mt-1"
            inputMode="numeric"
            maxLength={14}
            value={barcode}
            onChange={(event) => {
              setBarcode(event.target.value.replace(/\D/g, ""));
              setBarcodeSource("");
            }}
          />
        </label>
      </section>}
      {electronicsListingMode ? <section className="card space-y-4 p-4">
        <div className="grid grid-cols-2 gap-3">
          <button type="button" className="btn btn-light" onClick={() => setBarcodeScannerOpen(true)}>Scan Barcode</button>
          <button type="button" className="btn btn-light" onClick={() => setElectronicsEntryMode("manual")}>Enter Manually</button>
        </div>
        <label className="block text-sm font-semibold">Subcategory group
          <select className="field mt-1" required value={electronicsGroupId} onChange={(event) => {
            setElectronicsGroupId(event.target.value);
            setCatalogueCategoryId(event.target.value);
            setElectronicsProductTypeId("");
            setSubcategoryId("");
          }}>
            <option value="">Choose a group</option>
            {electronicsCatalogueGroups.map((group) => <option value={group.id} key={group.id}>{group.name}</option>)}
          </select>
        </label>
        <label className="block text-sm font-semibold">Product type
          <select className="field mt-1" required disabled={!electronicsGroupId} value={electronicsProductTypeId} onChange={(event) => {
            setElectronicsProductTypeId(event.target.value);
            setSubcategoryId(event.target.value);
          }}>
            <option value="">Choose a product type</option>
            {electronicsProductTypes.map((type) => <option value={type.id} key={type.id}>{type.name}</option>)}
          </select>
        </label>
        <label className="block text-sm font-semibold">Brand
          <input className="field mt-1" required maxLength={100} value={electronicsBrand} onChange={(event) => setElectronicsBrand(event.target.value)} />
        </label>
        <label className="block text-sm font-semibold">Model / variant name
          <input className="field mt-1" maxLength={80} placeholder="e.g. TWS-10 or 20W Fast" value={electronicsModelName} onChange={(event) => setElectronicsModelName(event.target.value)} />
        </label>
        <label className="block text-sm font-semibold">Description
          <textarea className="field mt-1" rows={3} maxLength={500} value={description} onChange={(event) => setDescription(event.target.value)} />
        </label>
        <label className="block text-sm font-semibold">Barcode
          <input className="field mt-1" inputMode="numeric" maxLength={14} value={barcode} onChange={(event) => { setBarcode(event.target.value.replace(/\D/g, "")); setBarcodeSource(""); }} />
        </label>
        <label className="block text-sm font-semibold">Price in Rand<div className="relative mt-1"><span className="absolute left-3 top-3 text-[var(--muted)]">R</span><input className="field pl-8" required inputMode="decimal" value={price} onChange={(event) => setPrice(event.target.value)} /></div></label>
        {price && Number(price.replace(",", ".")) > 0 && <p className="text-sm text-[var(--muted)]">Customer price: {zar(Math.round(Number(price.replace(",", ".")) * 100))}</p>}
        {!electronicsCatalogueGroups.length && <p className="text-sm text-[var(--danger)]" role="alert">No Electronics groups are selected for your shop. Update your business category setup first.</p>}
      </section> : butcheryListingMode ? <section className="card space-y-4 p-4">
        <p className="text-sm text-[var(--text-2)]">List meat by pack or kilogram. Your signup selections limit which departments you can use.</p>
        <label className="block text-sm font-semibold">Item name<input className="field mt-1" required minLength={2} maxLength={80} value={name} onChange={(event) => setName(event.target.value)} /></label>
        <label className="block text-sm font-semibold">Description<textarea className="field mt-1" rows={3} maxLength={500} value={description} onChange={(event) => setDescription(event.target.value)} /></label>
        <label className="block text-sm font-semibold">Department
          <select className="field mt-1" required value={catalogueDepartmentId} onChange={(event) => {
            setCatalogueDepartmentId(event.target.value);
            setCatalogueCategoryId("");
            setSubcategoryId("");
          }}>
            <option value="">Choose department</option>
            {catalogueDepartments.filter((department) => allowedButcheryDepartmentNames.includes(department.name))
              .map((department) => <option value={department.id} key={department.id}>{department.name}</option>)}
          </select>
        </label>
        <label className="block text-sm font-semibold">Category
          <select className="field mt-1" required disabled={!catalogueDepartmentId} value={catalogueCategoryId} onChange={(event) => {
            setCatalogueCategoryId(event.target.value);
            setSubcategoryId("");
          }}>
            <option value="">Choose category</option>
            {catalogueCategories.filter((category) => category.department_id === catalogueDepartmentId)
              .map((category) => <option value={category.id} key={category.id}>{category.name}</option>)}
          </select>
        </label>
        <label className="block text-sm font-semibold">Type (optional)
          <select className="field mt-1" disabled={!catalogueCategoryId} value={subcategoryId} onChange={(event) => setSubcategoryId(event.target.value)}>
            <option value="">No type</option>
            {catalogueSubcategories.filter((subcategory) => subcategory.category_id === catalogueCategoryId)
              .map((subcategory) => <option value={subcategory.id} key={subcategory.id}>{subcategory.name}</option>)}
          </select>
        </label>
        <label className="block text-sm font-semibold">Price unit
          <select className="field mt-1" value={butcherySellingUnit} onChange={(event) => setButcherySellingUnit(event.target.value as "pack" | "kg")}>
            <option value="pack">Per pack</option>
            <option value="kg">Per kg</option>
          </select>
        </label>
        {BUTCHERY_FILTERS.map((filter) => <label className="block text-sm font-semibold" key={filter.key}>{filter.label}
          <select className="field mt-1" value={butcheryAttributes[filter.key] ?? ""} onChange={(event) => setButcheryAttributes((current) => ({
            ...current,
            ...(event.target.value ? { [filter.key]: event.target.value } : {}),
          }))}>
            <option value="">Not specified</option>
            {filter.options.map((option) => <option key={option} value={option}>{option}</option>)}
          </select>
        </label>)}
        <label className="block text-sm font-semibold">Price in Rand<div className="relative mt-1"><span className="absolute left-3 top-3 text-[var(--muted)]">R</span><input className="field pl-8" required inputMode="decimal" value={price} onChange={(event) => setPrice(event.target.value)} /></div></label>
        {price && Number(price.replace(",", ".")) > 0 && <p className="text-sm text-[var(--muted)]">Customer price: {zar(Math.round(Number(price.replace(",", ".")) * 100))} per {butcherySellingUnit}</p>}
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-sm font-semibold">Available stock
            <input className="field mt-1" type="number" min={0} max={10000} required value={stockCount} onChange={(event) => setStockCount(Number(event.target.value))} />
          </label>
          <label className="block text-sm font-semibold">Warn at
            <input className="field mt-1" type="number" min={0} max={10000} value={lowStock} onChange={(event) => setLowStock(Number(event.target.value))} />
          </label>
        </div>
      </section> : livestockListingMode ? <section className="card space-y-4 p-4">
        <p className="text-sm text-[var(--text-2)]">Choose what you sell, set its selling unit and price, then update its available stock from your daily stock tracker.</p>
        <label className="block text-sm font-semibold">Category
          <select className="field mt-1" required value={livestockCategoryId} onChange={(event) => {
            setLivestockCategoryId(event.target.value);
            setLivestockColor("");
          }}>
            <option value="" disabled>Choose a category</option>
            {livestockCategories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
          </select>
        </label>
        {selectedLivestockCategory?.slug === "live-chicken" && <label className="block text-sm font-semibold">Chicken colour
          <select className="field mt-1" required value={livestockColor} onChange={(event) => setLivestockColor(event.target.value as LivestockColor | "")}>
            <option value="" disabled>Choose White or Brown</option>
            <option value="white">White</option>
            <option value="brown">Brown</option>
          </select>
        </label>}
        <label className="block text-sm font-semibold">Selling unit
          <select className="field mt-1" value={bundleType} onChange={(event) => {
            const nextType = event.target.value as LocalMarketBundleType;
            setBundleType(nextType);
            setBundleValue("");
            setBundleUnit(nextType === "weight" ? "kg" : "pieces");
          }}>
            <option value="single">Single item</option>
            <option value="weight">By weight</option>
            <option value="count">Set / bundle</option>
          </select>
        </label>
        {bundleType !== "single" && <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3">
          <label className="block text-sm font-semibold">{bundleType === "weight" ? "Weight" : "Quantity"}
            <input
              className="field mt-1"
              type="number"
              min={bundleType === "weight" ? "0.001" : "1"}
              max="9999"
              step={bundleType === "weight" ? "0.001" : "1"}
              inputMode={bundleType === "weight" ? "decimal" : "numeric"}
              required
              value={bundleValue}
              onChange={(event) => setBundleValue(event.target.value)}
            />
          </label>
          <label className="block text-sm font-semibold">Unit
            <select className="field mt-1" value={bundleUnit} onChange={(event) => setBundleUnit(event.target.value)}>
              {bundleType === "weight"
                ? <><option value="kg">Kilograms</option><option value="g">Grams</option></>
                : <><option value="pieces">Pieces</option><option value="bunches">Bunches</option><option value="bags">Bags</option><option value="bundles">Bundles</option></>}
            </select>
          </label>
        </div>}
        {livestockCategories.length === 0 && <p className="text-sm text-[var(--danger)]" role="alert">No live stock categories are available yet.</p>}
        <label className="block text-sm font-semibold">Price in Rand<div className="relative mt-1"><span className="absolute left-3 top-3 text-[var(--muted)]">R</span><input className="field pl-8" required inputMode="decimal" value={price} onChange={(event) => setPrice(event.target.value)} /></div></label>
        {price && Number(price.replace(",", ".")) > 0 && <p className="text-sm text-[var(--muted)]">Customer price: {zar(Math.round(Number(price.replace(",", ".")) * 100))}</p>}
      </section> : localMarketMode ? <section className="card space-y-4 p-4">
        <p className="text-sm text-[var(--text-2)]">Choose a category, then select the item to list. Set its quantity and price below.</p>
        <label className="block text-sm font-semibold">Category
          <select className="field mt-1" required value={localMarketGroupId} onChange={(event) => {
            const nextGroupId = event.target.value;
            setLocalMarketGroupId(nextGroupId);
            setLocalMarketCategoryId(localMarketCategories.find((category) => category.parentCategoryId === nextGroupId)?.id ?? "");
          }}>
            <option value="" disabled>Choose a category</option>
            {localMarketGroups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
          </select>
        </label>
        <label className="block text-sm font-semibold">Item
          <select className="field mt-1" required value={localMarketCategoryId} onChange={(event) => setLocalMarketCategoryId(event.target.value)}>
            <option value="" disabled>Choose an item</option>
            {localMarketItems.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
          </select>
        </label>
        {localMarketCategories.length === 0 && <p className="text-sm text-[var(--danger)]" role="alert">No Local Markets items are available yet.</p>}
        <label className="block text-sm font-semibold">Selling unit
          <select className="field mt-1" value={bundleType} onChange={(event) => {
            const nextType = event.target.value as LocalMarketBundleType;
            setBundleType(nextType);
            setBundleValue("");
            setBundleUnit(nextType === "weight" ? "kg" : "pieces");
          }}>
            <option value="single">Single item</option>
            <option value="weight">By weight</option>
            <option value="count">Set / bundle</option>
          </select>
        </label>
        {bundleType !== "single" && <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3">
          <label className="block text-sm font-semibold">{bundleType === "weight" ? "Weight" : "Quantity"}
            <input
              className="field mt-1"
              type="number"
              min={bundleType === "weight" ? "0.001" : "1"}
              max="9999"
              step={bundleType === "weight" ? "0.001" : "1"}
              inputMode={bundleType === "weight" ? "decimal" : "numeric"}
              required
              value={bundleValue}
              onChange={(event) => setBundleValue(event.target.value)}
            />
          </label>
          <label className="block text-sm font-semibold">Unit
            <select className="field mt-1" value={bundleUnit} onChange={(event) => setBundleUnit(event.target.value)}>
              {bundleType === "weight"
                ? <><option value="kg">Kilograms</option><option value="g">Grams</option></>
                : <><option value="pieces">Pieces</option><option value="bunches">Bunches</option><option value="bags">Bags</option><option value="bundles">Bundles</option></>}
            </select>
          </label>
        </div>}
        <label className="block text-sm font-semibold">Price in Rand<div className="relative mt-1"><span className="absolute left-3 top-3 text-[var(--muted)]">R</span><input className="field pl-8" required inputMode="decimal" value={price} onChange={(event) => setPrice(event.target.value)} /></div></label>
        {price && Number(price.replace(",", ".")) > 0 && <p className="text-sm text-[var(--muted)]">Customer price: {zar(Math.round(Number(price.replace(",", ".")) * 100))}</p>}
      </section> : <section className="card space-y-4 p-4">
        {product?.catalogue_product_id ? <div className="rounded-xl bg-[var(--surface-2)] p-3 text-sm text-[var(--text-2)]">
          <strong className="block text-[var(--text)]">Product details are managed in the main catalogue.</strong>
          Name, description, price, category, and product options can only be changed by an administrator. Update availability here; stock is managed in your daily stock tracker.
        </div> : <>
        <label className="block text-sm font-semibold">Item name<input className="field mt-1" required minLength={2} maxLength={80} value={name} onChange={(event) => setName(event.target.value)} /></label>
        <label className="block text-sm font-semibold">Description<textarea className="field mt-1" rows={3} maxLength={500} value={description} onChange={(event) => setDescription(event.target.value)} /></label>
        <label className="block text-sm font-semibold">Department
          <select className="field mt-1" required value={catalogueDepartmentId} onChange={(event) => {
            setCatalogueDepartmentId(event.target.value);
            setCatalogueCategoryId("");
            setSubcategoryId("");
          }}>
            <option value="">Choose department</option>
            {catalogueDepartments.map((department) => <option value={department.id} key={department.id}>{shopCatalogueDepartmentLabel(department.name)}</option>)}
          </select>
        </label>
        <label className="block text-sm font-semibold">Category
          <select className="field mt-1" required disabled={!catalogueDepartmentId} value={catalogueCategoryId} onChange={(event) => {
            setCatalogueCategoryId(event.target.value);
            setSubcategoryId("");
          }}>
            <option value="">Choose category</option>
            {catalogueCategories.filter((category) => category.department_id === catalogueDepartmentId).map((category) => <option value={category.id} key={category.id}>{category.name}</option>)}
          </select>
        </label>
        <label className="block text-sm font-semibold">Subcategory
          <select className="field mt-1" required disabled={!catalogueCategoryId} value={subcategoryId} onChange={(event) => setSubcategoryId(event.target.value)}>
            <option value="">Choose subcategory</option>
            {catalogueSubcategories.filter((subcategory) => subcategory.category_id === catalogueCategoryId).map((subcategory) => <option value={subcategory.id} key={subcategory.id}>{subcategory.name}</option>)}
          </select>
        </label>
        <label className="block text-sm font-semibold">Menu category
          <select className="field mt-1" required value={categoryChoice} onChange={(event) => setCategoryChoice(event.target.value)}>
            {categoryOptions.map((category) => <option key={category} value={category}>{category}</option>)}
            <option value={CUSTOM_MENU_CATEGORY}>Custom category…</option>
          </select>
        </label>
        {categoryChoice === CUSTOM_MENU_CATEGORY && <label className="block text-sm font-semibold">Custom category name
          <input className="field mt-1" required minLength={1} maxLength={40} value={customCategory} onChange={(event) => setCustomCategory(event.target.value)} placeholder="e.g. Family combos" />
        </label>}
        <label className="block text-sm font-semibold">Price in Rand<div className="relative mt-1"><span className="absolute left-3 top-3 text-[var(--muted)]">R</span><input className="field pl-8" required inputMode="decimal" value={price} onChange={(event) => setPrice(event.target.value)} /></div></label>
        {price && Number(price.replace(",", ".")) > 0 && <p className="text-sm text-[var(--muted)]">Customer price: {zar(Math.round(Number(price.replace(",", ".")) * 100))}</p>}
        </>}
      </section>}
      {!localMarketMode && !livestockListingMode && !butcheryListingMode && !product?.catalogue_product_id && <section className="card space-y-4 p-4">
        <div>
          <h2 className="font-bold">Required choices and extras</h2>
          <p className="mt-1 text-sm text-[var(--muted)]">Customers choose required options before adding this item. Optional extras are multi-select.</p>
        </div>
        {optionGroups.map((group, groupIndex) => <fieldset key={group.key} className="space-y-3 rounded-xl border border-[var(--line)] p-3">
          <legend className="px-1 text-sm font-bold">Option group {groupIndex + 1}</legend>
          <label className="block text-sm font-semibold">Group name
            <input className="field mt-1" required maxLength={60} value={group.name} onChange={(event) => setOptionGroups((current) => current.map((item, index) => index === groupIndex ? { ...item, name: event.target.value } : item))} placeholder="e.g. Choose a size" />
          </label>
          <label className="block text-sm font-semibold">Customer selection
            <select className="field mt-1" value={group.selectionType === "single" ? "required" : "extras"} onChange={(event) => setOptionGroups((current) => current.map((item, index) => index === groupIndex ? {
              ...item,
              selectionType: event.target.value === "required" ? "single" : "multiple",
              required: event.target.value === "required",
              maxSelections: null,
            } : item))}>
              <option value="required">Required · choose one</option>
              <option value="extras">Optional · choose any extras</option>
            </select>
          </label>
          <div className="space-y-2">
            {group.options.map((option, optionIndex) => <div key={option.key} className="grid grid-cols-[minmax(0,1fr)_112px_36px] items-end gap-2">
              <label className="block min-w-0 text-sm font-semibold">Option
                <input className="field mt-1" required maxLength={60} value={option.name} onChange={(event) => setOptionGroups((current) => current.map((item, index) => index === groupIndex ? {
                  ...item,
                  options: item.options.map((entry, entryIndex) => entryIndex === optionIndex ? { ...entry, name: event.target.value } : entry),
                } : item))} placeholder="e.g. Large" />
              </label>
              <label className="block text-sm font-semibold">Extra (R)
                <input className="field mt-1" type="number" min="0" max="10000" step="0.01" value={(option.priceDeltaCents / 100).toFixed(2)} onChange={(event) => {
                  const cents = Math.round(Number(event.target.value) * 100);
                  setOptionGroups((current) => current.map((item, index) => index === groupIndex ? {
                    ...item,
                    options: item.options.map((entry, entryIndex) => entryIndex === optionIndex ? { ...entry, priceDeltaCents: Number.isFinite(cents) ? Math.max(0, cents) : 0 } : entry),
                  } : item));
                }} />
              </label>
              <button type="button" className="grid h-11 w-9 place-items-center rounded-lg border border-[var(--line)] text-xl" aria-label={`Remove ${option.name || "option"}`} disabled={group.options.length <= 1} onClick={() => setOptionGroups((current) => current.map((item, index) => index === groupIndex ? { ...item, options: item.options.filter((_, entryIndex) => entryIndex !== optionIndex) } : item))}>×</button>
            </div>)}
          </div>
          <div className="vendor-option-actions">
            <button type="button" className="vendor-option-add" disabled={group.options.length >= 20} onClick={() => setOptionGroups((current) => current.map((item, index) => index === groupIndex ? { ...item, options: [...item.options, { key: editorKey(), name: "", priceDeltaCents: 0 }] } : item))}><span aria-hidden="true">＋</span> Add option</button>
            <button type="button" className="vendor-option-remove" onClick={() => setOptionGroups((current) => current.filter((_, index) => index !== groupIndex))}><span aria-hidden="true">−</span> Remove group</button>
          </div>
        </fieldset>)}
        <button type="button" className="vendor-option-add-group" disabled={optionGroups.length >= 8} onClick={() => setOptionGroups((current) => [...current, {
          key: editorKey(),
          name: "",
          selectionType: "single",
          required: true,
          maxSelections: null,
          options: [{ key: editorKey(), name: "", priceDeltaCents: 0 }],
        }])}>+ Add choices or extras group</button>
      </section>}
      {livestockListingMode && !livestockListingsReady && <p className="rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]" role="alert">Live stock listings need the latest database migration before they can be saved.</p>}
      <section className="vendor-item-settings card">
        <div className="vendor-item-settings-heading">
          <h2>{localMarketMode || livestockListingMode || butcheryListingMode ? "Listing availability" : "Ordering &amp; preparation"}</h2>
          <p>{localMarketMode || livestockListingMode || butcheryListingMode
            ? `Choose whether this ${livestockListingMode ? "livestock" : butcheryListingMode ? "Butchery" : "produce"} listing is visible and which order methods you accept.`
            : cataloguePreparationFixed ? "Catalogue products are ready to dispatch and do not require preparation." : "Control whether customers can order this item and how quickly it is prepared."}</p>
        </div>
        <div className="vendor-item-setting-list">
          <label className="vendor-item-setting">
            <span className="vendor-item-setting-copy"><strong>Available to order</strong><small>{available ? "Visible on your customer menu and open for orders." : "Hidden from the customer menu."}</small></span>
            <span className="vendor-item-setting-control"><span className={`vendor-item-setting-status ${available ? "is-on" : ""}`}>{available ? "On menu" : "Hidden"}</span><input type="checkbox" aria-label="Available to order" checked={available} onChange={(event) => setAvailable(event.target.checked)} /></span>
          </label>
          {!localMarketMode && !livestockListingMode && (cataloguePreparationFixed
            ? <div className="vendor-item-setting"><span className="vendor-item-setting-copy"><strong>Ready now</strong><small>Catalogue products are available immediately.</small></span><span className="vendor-item-setting-control"><span className="vendor-item-setting-status is-on">Ready now</span></span></div>
            : <label className="vendor-item-setting">
              <span className="vendor-item-setting-copy"><strong>Ready now</strong><small>{readyNow ? "Skip the usual preparation wait for this item." : "Use the shop's normal preparation time."}</small></span>
              <span className="vendor-item-setting-control"><span className={`vendor-item-setting-status ${readyNow ? "is-on" : ""}`}>{readyNow ? "Ready now" : "Prep time"}</span><input type="checkbox" aria-label="Ready now" checked={readyNow} onChange={(event) => {
                const preparation = normalizeProductPreparation(event.target.checked, event.target.checked ? null : prepMinutes);
                setReadyNow(preparation.readyNow);
                setPrepMinutes(preparation.prepMinutes);
              }} /></span>
            </label>)}
        </div>
        {!localMarketMode && !livestockListingMode && (cataloguePreparationFixed
          ? <p className="text-sm text-[var(--text-2)]">No preparation time applies to catalogue items.</p>
          : <label className="block text-sm font-semibold">Item preparation time
            <select className="field mt-1" value={prepMinutes ?? ""} onChange={(event) => {
              const preparation = normalizeProductPreparation(readyNow, event.target.value ? Number(event.target.value) : null);
              setReadyNow(preparation.readyNow);
              setPrepMinutes(preparation.prepMinutes);
            }}>
              <option value="">Use shop default ({defaultPrepMinutes === 0 ? "Ready now" : `${defaultPrepMinutes} min`})</option>
              {[5, 10, 15, 20, 25, 30, 45, 60, 90, 120, 180, 240].map((minutes) => <option key={minutes} value={minutes}>{minutes} minutes</option>)}
            </select>
          </label>)}
        <fieldset className="vendor-fulfilment-control">
          <legend>Available order methods</legend>
          <p>These item settings are limited by the delivery and collection options enabled for your shop.</p>
          <div className="vendor-fulfilment-options" role="group" aria-label="Item fulfilment methods">
            <span className="vendor-fulfilment-indicator" style={{ transform: `translateX(${availableForDelivery && availableForCollection ? 0 : availableForDelivery ? 100 : 200}%)` }} aria-hidden="true" />
            {([
              { delivery: true, collection: true, label: "Both", description: "Delivery and collection" },
              { delivery: true, collection: false, label: "Delivery", description: "Delivery only" },
              { delivery: false, collection: true, label: "Collection", description: "Pickup only" },
            ] as const).map((option) => {
              const selected = availableForDelivery === option.delivery && availableForCollection === option.collection;
              return <button
                key={option.label}
                type="button"
                className={`vendor-fulfilment-option ${selected ? "is-selected" : ""}`}
                aria-pressed={selected}
                onClick={() => {
                  setAvailableForDelivery(option.delivery);
                  setAvailableForCollection(option.collection);
                }}
              ><strong>{option.label}</strong><span>{option.description}</span></button>;
            })}
          </div>
        </fieldset>
      </section>
      {!localMarketMode && <section className="vendor-item-settings card">
        {manualMenuAllowed && !product?.catalogue_product_id && !livestockListingMode && !butcheryListingMode ? <>
        <div className="vendor-item-settings-heading">
          <h2>Stock management</h2>
          <p>Keep item availability in sync with what you have on hand.</p>
        </div>
        <label className="vendor-item-setting vendor-item-setting--standalone">
          <span className="vendor-item-setting-copy"><strong>Track stock</strong><small>{trackStock ? "Orders are limited to the quantity below." : "No stock limit is applied to this item."}</small></span>
          <span className="vendor-item-setting-control"><span className={`vendor-item-setting-status ${trackStock ? "is-on" : ""}`}>{trackStock ? "Tracking" : "Unlimited"}</span><input type="checkbox" aria-label="Track stock" checked={trackStock} onChange={(event) => setTrackStock(event.target.checked)} /></span>
        </label>
        {trackStock && <div className="vendor-item-stock-fields">
          <label className="text-sm font-semibold">Stock count<input className="field mt-1" type="number" min={0} max={10000} required value={stockCount} onChange={(event) => setStockCount(Number(event.target.value))} /></label>
          <label className="text-sm font-semibold">Warn at<input className="field mt-1" type="number" min={0} max={10000} value={lowStock} onChange={(event) => setLowStock(Number(event.target.value))} /></label>
        </div>}
        </> : <>
        <div className="vendor-item-settings-heading">
        <h2>Stock management</h2>
        <p>Update this item’s stock from the daily stock tracker on your vendor dashboard. Orders automatically reduce its available count.</p>
        </div>
        </>}
      </section>}
      <button className="btn btn-primary w-full" aria-busy={busy} disabled={busy || Boolean(deletingImageId) || (livestockListingMode && !livestockListingsReady)}>{busy ? "Saving..." : localMarketMode || livestockListingMode ? "Save listing" : electronicsListingMode ? "Save product" : "Save item"}</button>
      {!isNew && <button className="vendor-danger-action w-full" type="button" aria-busy={busy} disabled={busy || Boolean(deletingImageId)} onClick={() => void deleteItem()}>Delete item</button>}
    </form>
    {barcodeScannerOpen && <BarcodeScannerModal
      onDetected={handleBarcodeDetected}
      onClose={() => setBarcodeScannerOpen(false)}
    />}
  </main>;
}
