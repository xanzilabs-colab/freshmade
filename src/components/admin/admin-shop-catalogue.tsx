"use client";

import { useEffect, useRef, useState } from "react";
import { Loader } from "@/components/ui/loader";
import { displayProductName } from "@/lib/product-display";
import { filterExistingCatalogueRows, normalizeCatalogueImport, parseCatalogueJson, type CatalogueImportRow } from "@/lib/shop-catalogue-import";
import { filterShopCatalogueProducts, sortShopCatalogueProducts, type ShopCatalogueSort } from "@/lib/shop-catalogue-filter";
import {
  applyCatalogueFieldSuggestions,
  isCatalogueValueMissing,
  selectCatalogueEnrichmentBatch,
} from "@/lib/shop-catalogue-enrichment";
import { suggestCatalogueFields } from "@/lib/shop-catalogue-gemini";
import { prioritizeShopCatalogueDepartments, shopCatalogueDepartmentLabel } from "@/lib/shop-catalogue-labels";
import { FILTERS } from "@/lib/shop/filters";
import type { GroupKey } from "@/lib/shop/types";

type Department = { id: string; name: string; sort_order: number; is_active: boolean };
type Category = { id: string; department_id: string; name: string; sort_order: number; is_active: boolean };
type Subcategory = { id: string; category_id: string; name: string; slug: string; sort_order: number; is_active: boolean };
type Product = {
  id: string; name: string; description: string | null; brand: string | null; size_label: string | null;
  barcode: string | null; external_id: string | null; source_url: string | null; price_cents: number;
  image_path: string | null; department_id: string | null; category_id: string | null; is_active: boolean;
  subcategory_id?: string | null;
  attributes?: Record<string, string>;
};
type Catalogue = { departments: Department[]; categories: Category[]; subcategories: Subcategory[]; products: Product[] };
type CatalogueReview = {
  id: string;
  confidence: number | null;
  reason: string | null;
  proposed_subcategory_id: string | null;
  product: Product | null;
};

const emptyProduct = {
  id: "", name: "", description: "", brand: "", sizeLabel: "", barcode: "", externalId: "",
  sourceUrl: "", price: "", imagePath: "", departmentId: "", categoryId: "", subcategoryId: "", isActive: true,
  attributes: {} as Record<string, string>,
};
const productSortOptions: { value: ShopCatalogueSort; label: string }[] = [
  { value: "name-asc", label: "Name (A-Z)" },
  { value: "name-desc", label: "Name (Z-A)" },
  { value: "price-asc", label: "Price (low to high)" },
  { value: "price-desc", label: "Price (high to low)" },
  { value: "brand-asc", label: "Brand (A-Z)" },
  { value: "department-asc", label: "Department (A-Z)" },
  { value: "category-asc", label: "Category (A-Z)" },
];

function getCatalogueAttributeGroup(departmentName: string | null | undefined): GroupKey {
  const normalizedDepartment = departmentName?.toLocaleLowerCase() ?? "";
  return /butchery/.test(normalizedDepartment) ? "butchery"
    : /liquor|wine|beer|alcohol/.test(normalizedDepartment) ? "liquor"
      : /hubbly|vape|nicotine/.test(normalizedDepartment) ? "hubbly"
        : /drink|beverage/.test(normalizedDepartment) ? "drinks"
          : /live|poultry/.test(normalizedDepartment) ? "livestock"
            : /grocery|groceries|food|bakery|dairy|maize|snack|pantry/.test(normalizedDepartment) ? "groceries" : "all";
}

function getCatalogueAttributeFields(departmentName: string | null | undefined) {
  return FILTERS[getCatalogueAttributeGroup(departmentName)].filter((field) => field.key !== "brand" && field.key !== "size");
}

export function AdminShopCatalogue() {
  const fileInput = useRef<HTMLInputElement>(null);
  const productFormRef = useRef<HTMLElement>(null);
  const productNameRef = useRef<HTMLInputElement>(null);
  const [data, setData] = useState<Catalogue | null>(null);
  const [product, setProduct] = useState(emptyProduct);
  const [taxonomyDepartmentId, setTaxonomyDepartmentId] = useState("");
  const [adminHeaderHeight, setAdminHeaderHeight] = useState(128);
  const [department, setDepartment] = useState({ id: "", name: "", sortOrder: "0", isActive: true });
  const [category, setCategory] = useState({ id: "", departmentId: "", name: "", sortOrder: "0", isActive: true });
  const [subcategory, setSubcategory] = useState({ id: "", departmentId: "", categoryId: "", name: "", sortOrder: "0", isActive: true });
  const [importRows, setImportRows] = useState<CatalogueImportRow[]>([]);
  const [importName, setImportName] = useState("");
  const [importDepartmentId, setImportDepartmentId] = useState("");
  const [importCategoryId, setImportCategoryId] = useState("");
  const [importSubcategoryId, setImportSubcategoryId] = useState("");
  const [filter, setFilter] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [subcategoryFilter, setSubcategoryFilter] = useState("");
  const [productSort, setProductSort] = useState<ShopCatalogueSort>("name-asc");
  const [reviews, setReviews] = useState<CatalogueReview[]>([]);
  const [reviewSubcategory, setReviewSubcategory] = useState<Record<string, string>>({});
  const [fillingFields, setFillingFields] = useState(false);
  const [fillingCatalogueFields, setFillingCatalogueFields] = useState(false);
  const [hasRunCatalogueBatch, setHasRunCatalogueBatch] = useState(false);
  const [catalogueFillProgress, setCatalogueFillProgress] = useState("");
  const [fillingReviewId, setFillingReviewId] = useState("");
  const [categoryBrands, setCategoryBrands] = useState<string[]>([]);
  const [selectedBrands, setSelectedBrands] = useState<string[]>([]);
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([]);
  const [bulkDepartmentId, setBulkDepartmentId] = useState("");
  const [bulkCategoryId, setBulkCategoryId] = useState("");
  const [bulkSubcategoryId, setBulkSubcategoryId] = useState("");
  const [loadingBrands, setLoadingBrands] = useState(false);
  const [busy, setBusy] = useState(false);
  const [removingProductId, setRemovingProductId] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function load() {
    const response = await fetch("/api/admin/shop-catalogue", { cache: "no-store" });
    const result = await response.json() as Catalogue & { error?: string };
    if (!response.ok) throw new Error(result.error ?? "Could not load the shop catalogue.");
    setData(result);
    const reviewResponse = await fetch("/api/admin/shop-catalogue/review", { cache: "no-store" });
    const reviewResult = await reviewResponse.json() as { reviews?: CatalogueReview[]; error?: string };
    if (reviewResponse.ok) setReviews(reviewResult.reviews ?? []);
  }

  function activeTaxonomy() {
    if (!data) throw new Error("The catalogue hierarchy has not loaded yet.");
    const departments = data.departments.filter((item) => item.is_active);
    const departmentNames = new Map(departments.map((item) => [item.id, item.name]));
    const categories = data.categories.flatMap((item) => {
      const department = departmentNames.get(item.department_id);
      return item.is_active && department ? [{ department, name: item.name }] : [];
    });
    const activeCategories = new Map(data.categories.filter((item) => item.is_active).map((item) => [item.id, item]));
    const subcategories = data.subcategories.flatMap((item) => {
      const categoryRecord = activeCategories.get(item.category_id);
      const category = categoryRecord?.name;
      const department = categoryRecord ? departmentNames.get(categoryRecord.department_id) : undefined;
      return item.is_active && category && department ? [{ department, category, name: item.name }] : [];
    });
    if (!departments.length || !categories.length || !subcategories.length) {
      throw new Error("The complete active department, category and subcategory hierarchy is required for AI suggestions.");
    }
    return [departments.map((item) => item.name), categories, subcategories] as const;
  }

  useEffect(() => {
    void load().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load the shop catalogue."));
  }, []);

  useEffect(() => {
    const header = document.querySelector<HTMLElement>(".admin-header");
    if (!header) return;
    const updateHeaderHeight = () => setAdminHeaderHeight(Math.ceil(header.getBoundingClientRect().height) + 8);
    updateHeaderHeight();
    const observer = new ResizeObserver(updateHeaderHeight);
    observer.observe(header);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    setSelectedBrands([]);
    if (!categoryFilter) {
      setCategoryBrands([]);
      setLoadingBrands(false);
      return;
    }
    setError("");
    setCategoryBrands([]);
    let cancelled = false;
    setLoadingBrands(true);
    async function loadBrands() {
      try {
        const response = await fetch(`/api/admin/shop-catalogue?categoryId=${encodeURIComponent(categoryFilter)}`, { cache: "no-store" });
        const result = await response.json() as { brands?: string[]; error?: string };
        if (!response.ok) throw new Error(result.error ?? "Could not load brands for this category.");
        if (!cancelled) setCategoryBrands(result.brands ?? []);
      } catch (reason) {
        if (!cancelled) setError(reason instanceof Error ? reason.message : "Could not load brands for this category.");
      } finally {
        if (!cancelled) setLoadingBrands(false);
      }
    }
    void loadBrands();
    return () => { cancelled = true; };
  }, [categoryFilter]);

  async function save(action: "department" | "category" | "subcategory" | "product", body: unknown): Promise<boolean> {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/shop-catalogue", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, [action]: body }),
      });
      const result = await response.json() as { error?: string; product?: Product };
      if (!response.ok) throw new Error(result.error ?? "Could not save the catalogue.");
      if (action === "product") {
        if (!result.product) throw new Error("The product was saved, but its updated catalogue data was not returned.");
        if (data) {
          const savedProduct = result.product;
          setData((current) => current ? {
            ...current,
            products: current.products.some((item) => item.id === savedProduct.id)
              ? current.products.map((item) => item.id === savedProduct.id ? savedProduct : item)
              : [...current.products, savedProduct],
          } : current);
        } else {
          await load();
        }
        setMessage("Catalogue product saved.");
      } else {
        await load();
        setMessage("Catalogue updated.");
      }
      return true;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save the catalogue.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function removeCatalogueProduct(item: Product) {
    setRemovingProductId(item.id);
    setData((current) => current ? {
      ...current,
      products: current.products.map((product) => product.id === item.id ? { ...product, is_active: false } : product),
    } : current);
    const saved = await save("product", {
      id: item.id, name: item.name, description: item.description, brand: item.brand, sizeLabel: item.size_label,
      barcode: item.barcode, externalId: item.external_id, sourceUrl: item.source_url, priceCents: item.price_cents,
      imagePath: item.image_path, departmentId: item.department_id, categoryId: item.category_id,
      subcategoryId: item.subcategory_id ?? null, attributes: item.attributes ?? {}, isActive: false,
    });
    if (!saved) {
      try {
        await load();
      } catch (reason) {
        const refreshError = reason instanceof Error ? reason.message : "Could not refresh the product after removal failed.";
        setData((current) => current ? {
          ...current,
          products: current.products.map((product) => product.id === item.id ? item : product),
        } : current);
        setError((current) => `${current} ${refreshError}`.trim());
      }
    }
    setRemovingProductId("");
  }

  async function importJson(data: unknown) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/shop-catalogue", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "import", data }),
      });
      const result = await response.json() as { imported?: number; error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not import this catalogue.");
      await load();
      setImportRows([]);
      setImportName("");
      setImportDepartmentId("");
      setImportCategoryId("");
      setImportSubcategoryId("");
      setMessage(`${result.imported ?? 0} unique products imported or updated.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not import this catalogue.");
    } finally {
      setBusy(false);
    }
  }

  async function applyBulkCatalogueClassification() {
    if (busy || selectedProductIds.length === 0) return;
    if (!bulkDepartmentId || !bulkCategoryId) {
      setError("Choose a department and category for the selected products.");
      return;
    }
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/shop-catalogue", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "bulkEditCatalogue",
          productIds: selectedProductIds,
          departmentId: bulkDepartmentId,
          categoryId: bulkCategoryId,
          subcategoryId: bulkSubcategoryId || null,
        }),
      });
      const result = await response.json() as { updated?: number; error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not update the selected catalogue products.");
      await load();
      setSelectedProductIds([]);
      setBulkDepartmentId("");
      setBulkCategoryId("");
      setBulkSubcategoryId("");
      setMessage(`${result.updated ?? 0} catalogue products updated for every linked vendor menu.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update the selected catalogue products.");
    } finally {
      setBusy(false);
    }
  }

  async function removeByBrandSelection(mode: "selected" | "unselected") {
    if (!categoryFilter || selectedBrands.length === 0 || busy) return;
    const targetCategoryId = categoryFilter;
    const targetBrands = [...selectedBrands];
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/shop-catalogue", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "bulkRemoveByBrand", categoryId: targetCategoryId, brands: targetBrands, mode }),
      });
      const result = await response.json() as { removed?: number; error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not remove catalogue products by brand.");
      const selected = new Set(targetBrands);
      if (data) {
        setData((current) => current ? {
          ...current,
          products: current.products.map((item) => {
            if (!item.is_active || item.category_id !== targetCategoryId) return item;
            const isSelected = selected.has(item.brand?.trim() ?? "");
            const shouldRemove = mode === "selected" ? isSelected : !isSelected;
            return shouldRemove ? { ...item, is_active: false } : item;
          }),
        } : current);
      } else {
        await load();
      }
      setCategoryBrands((brands) => brands.filter((brand) => mode === "selected" ? !selected.has(brand) : selected.has(brand)));
      setSelectedBrands([]);
      setMessage(`${result.removed ?? 0} product${result.removed === 1 ? "" : "s"} removed from the active catalogue.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not remove catalogue products by brand.");
    } finally {
      setBusy(false);
    }
  }

  async function suggestMissingImportFields(rows: CatalogueImportRow[], skippedCount = 0) {
    setFillingFields(true);
    setError("");
    const skipNote = skippedCount ? `Skipped ${skippedCount} already in the catalogue. ` : "";
    setMessage(`${skipNote}Asking AI to fill missing brand, size, department, category and subcategory fields for ${rows.length} products…`);
    try {
      const { suggestions, provider } = await suggestCatalogueFields(rows, ...activeTaxonomy());
      const enrichedRows = applyCatalogueFieldSuggestions(rows, suggestions);
      const filledFields = rows.reduce((count, row, index) => count + ([
        "brand", "sizeLabel", "department", "category", "subcategory",
      ] as const).filter((field) => !row[field]?.trim() && Boolean(enrichedRows[index][field]?.trim())).length, 0);
      setImportRows((current) => applyCatalogueFieldSuggestions(current, suggestions));
      setMessage(`${skipNote}${filledFields
        ? `${provider} suggested ${filledFields} missing fields across ${rows.length} products. Review before importing.`
        : `${rows.length} products are ready to review; ${provider} found no additional fields to fill.`}`);
    } catch (reason) {
      setError(`The JSON was read, but AI could not suggest missing fields. Review and fill them manually. ${reason instanceof Error ? reason.message : ""}`.trim());
      setMessage(`${skipNote}${rows.length} products were parsed and remain available to review and import.`);
    } finally {
      setFillingFields(false);
    }
  }

  async function fillImportFields() {
    if (fillingFields || busy || !data || !importRows.length) return;
    await suggestMissingImportFields(importRows);
  }

  async function readFile(file: File) {
    setError("");
    setMessage("");
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error("JSON files must be 10 MB or smaller.");
      const parsed = parseCatalogueJson(await file.text());
      const normalizedRows = normalizeCatalogueImport(parsed);
      if (!normalizedRows.length) throw new Error("This JSON contains no products. Upload a products file; hierarchy-only JSON files cannot be imported here.");
      const filtered = filterExistingCatalogueRows(normalizedRows, data?.products ?? []);
      const rows = filtered.rows;
      if (!rows.length) {
        setImportRows([]);
        setImportName(file.name);
        setMessage(`${filtered.skippedCount} product${filtered.skippedCount === 1 ? "" : "s"} already exist in the catalogue. Nothing needs to be filled.`);
        return;
      }
      setImportRows(rows);
      setImportName(file.name);
      setImportDepartmentId("");
      setImportCategoryId("");
      setImportSubcategoryId("");
      await suggestMissingImportFields(rows, filtered.skippedCount);
    } catch (reason) {
      setImportRows([]);
      setImportName("");
      setError(reason instanceof Error ? reason.message : "Could not read this JSON file.");
    }
  }

  const cents = (value: string) => Math.round(Number(value.replace(",", ".")) * 100);
  const categoriesForDepartment = (departmentId: string) => (data?.categories ?? []).filter((item) => item.department_id === departmentId);
  const activeDepartments = prioritizeShopCatalogueDepartments((data?.departments ?? []).filter((item) => item.is_active));
  const activeCategoriesForDepartment = (departmentId: string) => categoriesForDepartment(departmentId).filter((item) => item.is_active);
  const activeSubcategoriesForCategory = (categoryId: string) => (data?.subcategories ?? [])
    .filter((item) => item.is_active && item.category_id === categoryId);
  function editProduct(item: Product) {
    setError("");
    setMessage("");
    setProduct({
      id: item.id,
      name: item.name,
      description: item.description ?? "",
      brand: item.brand ?? "",
      sizeLabel: item.size_label ?? "",
      barcode: item.barcode ?? "",
      externalId: item.external_id ?? "",
      sourceUrl: item.source_url ?? "",
      price: (item.price_cents / 100).toFixed(2),
      imagePath: item.image_path ?? "",
      departmentId: item.department_id ?? "",
      categoryId: item.category_id ?? "",
      subcategoryId: item.subcategory_id ?? "",
      attributes: item.attributes ?? {},
      isActive: item.is_active,
    });
    requestAnimationFrame(() => {
      productFormRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      productNameRef.current?.focus({ preventScroll: true });
    });
  }
  function updateImportRow(index: number, changes: Partial<CatalogueImportRow>) {
    setImportRows((rows) => rows.map((row, rowIndex) => rowIndex === index ? { ...row, ...changes } : row));
  }
  function applyImportTarget() {
    const department = data?.departments.find((item) => item.id === importDepartmentId);
    const category = data?.categories.find((item) => item.id === importCategoryId);
    const subcategory = data?.subcategories.find((item) => item.id === importSubcategoryId);
    if (!department) return;
    if (category && category.department_id !== department.id) return;
    if (subcategory && subcategory.category_id !== category?.id) return;
    setImportRows((rows) => rows.map((row) => ({
      ...row,
      department: department.name,
      category: category?.name ?? null,
      subcategory: subcategory?.name ?? null,
    })));
  }
  async function fillProductFields() {
    if (fillingFields || busy) return;
    if (!product.name.trim()) {
      setError("Enter a product name first so AI can suggest missing fields.");
      return;
    }
    setError("");
    setMessage("");
    setFillingFields(true);
    try {
      const selectedDepartment = data?.departments.find((item) => item.id === product.departmentId);
      const selectedCategory = data?.categories.find((item) => item.id === product.categoryId);
      const selectedSubcategory = data?.subcategories.find((item) => item.id === product.subcategoryId);
      const { suggestions, provider } = await suggestCatalogueFields([{
        name: product.name.trim(),
        brand: product.brand.trim() || null,
        sizeLabel: product.sizeLabel.trim() || null,
        department: selectedDepartment?.name ?? null,
        category: selectedCategory?.name ?? null,
        subcategory: selectedSubcategory?.name ?? null,
      }], ...activeTaxonomy());
      const suggestion = suggestions.find((item) => item.index === 0);
      if (!suggestion) {
        setMessage("Those product fields are already filled in.");
        return;
      }
      const departments = data?.departments ?? [];
      const categories = data?.categories ?? [];
      const subcategories = data?.subcategories ?? [];
      setProduct((current) => {
        const departmentId = current.departmentId || departments.find((item) => (
          item.is_active && item.name === suggestion.department
        ))?.id || "";
        const categoryId = current.categoryId || categories.find((item) => (
          item.is_active && item.name === suggestion.category && item.department_id === departmentId
        ))?.id || "";
        const subcategoryId = current.subcategoryId || subcategories.find((item) => (
          item.is_active && item.name === suggestion.subcategory && item.category_id === categoryId
        ))?.id || "";
        return {
          ...current,
          brand: current.brand.trim() ? current.brand : suggestion.brand || "",
          sizeLabel: current.sizeLabel.trim() ? current.sizeLabel : suggestion.sizeLabel || "",
          departmentId,
          categoryId,
          subcategoryId,
        };
      });
      setMessage(`${provider} suggested missing fields. Review them before saving.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "AI could not suggest catalogue fields.");
    } finally {
      setFillingFields(false);
    }
  }
  async function suggestReviewSubcategory(review: CatalogueReview) {
    if (fillingReviewId || busy) return;
    if (!review.product) {
      setError("This review has no catalogue product to classify.");
      return;
    }
    setFillingReviewId(review.id);
    setError("");
    setMessage("");
    try {
      const departmentId = review.product.department_id;
      const categoryId = review.product.category_id;
      const department = data?.departments.find((item) => item.id === departmentId)?.name ?? null;
      const category = data?.categories.find((item) => item.id === categoryId)?.name ?? null;
      const { suggestions, provider } = await suggestCatalogueFields([{
        name: review.product.name,
        brand: review.product.brand,
        sizeLabel: review.product.size_label,
        department,
        category,
        subcategory: null,
      }], ...activeTaxonomy());
      const suggestion = suggestions.find((item) => item.index === 0);
      if (!suggestion?.subcategory) {
        setMessage(`${provider} could not confidently suggest a subcategory. Choose one manually.`);
        return;
      }
      const catalogue = data;
      if (!catalogue) throw new Error("The catalogue hierarchy has not loaded yet.");
      const selectedSubcategory = catalogue.subcategories.find((item) => {
        if (!item.is_active || item.name !== suggestion.subcategory) return false;
        const selectedCategory = catalogue.categories.find((entry) => entry.id === item.category_id);
        const selectedDepartment = selectedCategory
          ? catalogue.departments.find((entry) => entry.id === selectedCategory.department_id)
          : undefined;
        return selectedCategory?.name === suggestion.category && selectedDepartment?.name === suggestion.department;
      });
      if (!selectedSubcategory) {
        throw new Error("AI returned a subcategory that is not in the active catalogue hierarchy.");
      }
      setReviewSubcategory((current) => ({ ...current, [review.id]: selectedSubcategory.id }));
      setMessage(`${provider} suggests ${suggestion.department} / ${suggestion.category} / ${suggestion.subcategory}. Review the selection and approve it to save.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "AI could not suggest a subcategory.");
    } finally {
      setFillingReviewId("");
    }
  }
  async function reviewAction(action: "approve" | "reject", review: CatalogueReview) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/shop-catalogue/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          reviewId: review.id,
          ...(action === "approve" ? { subcategoryId: reviewSubcategory[review.id] || review.proposed_subcategory_id || undefined } : {}),
        }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not update this review.");
      await load();
      setMessage(action === "approve" ? "Catalogue review approved." : "Catalogue review rejected.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update this review.");
    } finally {
      setBusy(false);
    }
  }
  const filterCategories = departmentFilter
    ? activeCategoriesForDepartment(departmentFilter)
    : (data?.categories ?? []).filter((item) => item.is_active);
  const filterSubcategories = (data?.subcategories ?? []).filter((item) => {
    if (!item.is_active) return false;
    if (categoryFilter) return item.category_id === categoryFilter;
    if (!departmentFilter) return true;
    return (data?.categories ?? []).some((category) => (
      category.id === item.category_id && category.is_active && category.department_id === departmentFilter
    ));
  });
  const taxonomyDepartments = prioritizeShopCatalogueDepartments(data?.departments ?? []);
  const taxonomyDepartment = taxonomyDepartments.find((item) => item.id === taxonomyDepartmentId) ?? taxonomyDepartments[0] ?? null;
  const taxonomyCategories = taxonomyDepartment ? categoriesForDepartment(taxonomyDepartment.id) : [];
  const visibleProducts = sortShopCatalogueProducts(
    filterShopCatalogueProducts(
      data?.products ?? [],
      filter,
      departmentFilter,
      categoryFilter,
      data?.departments ?? [],
      data?.categories ?? [],
      data?.subcategories ?? [],
    ).filter((item) => !subcategoryFilter || item.subcategory_id === subcategoryFilter),
    productSort,
    data?.departments ?? [],
    data?.categories ?? [],
  );
  const selectedProductDepartment = data?.departments.find((item) => item.id === product.departmentId)?.name.toLocaleLowerCase() ?? "";
  const productAttributeFields = getCatalogueAttributeFields(selectedProductDepartment);

  async function fillVisibleCatalogueFields() {
    if (!data || busy || fillingCatalogueFields || visibleProducts.length === 0) return;
    const catalogueData = data;
    const productsToCheck = [...visibleProducts];
    let checked = 0;
    let selected = 0;
    let updated = 0;
    let skipped = 0;
    let fieldsFilled = 0;
    let failure = "";
    let refreshAfterFailure = false;
    let scanSummary = "";
    const providers = new Set<string>();
    setBusy(true);
    setFillingCatalogueFields(true);
    setError("");
    setMessage("");
    try {
      function* catalogueCandidates() {
        for (const item of productsToCheck) {
          const category = catalogueData.categories.find((candidate) => candidate.id === item.category_id);
          const departmentId = item.department_id ?? category?.department_id ?? null;
          const department = catalogueData.departments.find((candidate) => candidate.id === departmentId);
          const subcategory = catalogueData.subcategories.find((candidate) => candidate.id === item.subcategory_id);
          const attributeFields = (department ? getCatalogueAttributeFields(department.name) : [])
            .filter((field) => isCatalogueValueMissing(item.attributes?.[field.key]))
            .map(({ key, label, options }) => ({ key, label, ...(options ? { options } : {}) }));
          yield {
            catalogueProduct: item,
            name: item.name,
            description: item.description,
            brand: item.brand,
            sizeLabel: item.size_label,
            department: department?.name ?? null,
            category: category?.name ?? null,
            subcategory: subcategory?.name ?? null,
            attributes: item.attributes ?? {},
            attributeFields,
          };
        }
      }
      const selection = selectCatalogueEnrichmentBatch(catalogueCandidates());
      checked = selection.checked;
      selected = selection.rows.length;
      const batch = selection.rows.map((candidate) => candidate.catalogueProduct);
      const rows = selection.rows.map((candidate) => ({
        name: candidate.name,
        description: candidate.description,
        brand: candidate.brand,
        sizeLabel: candidate.sizeLabel,
        department: candidate.department,
        category: candidate.category,
        subcategory: candidate.subcategory,
        attributes: candidate.attributes,
        attributeFields: candidate.attributeFields,
      }));
      scanSummary = checked < productsToCheck.length
        ? `Scanned ${checked} of ${productsToCheck.length} matching products; selected ${selected} needing fields. The rest are untouched until the next click.`
        : `Scanned all ${checked} matching products; selected ${selected} needing fields.`;
      setCatalogueFillProgress(scanSummary);
      if (rows.length > 0) {
        const taxonomy = activeTaxonomy();
        const { suggestions, provider } = await suggestCatalogueFields(rows, ...taxonomy);
        if (suggestions.length) providers.add(provider);
        let enrichedRows = applyCatalogueFieldSuggestions(rows, suggestions);
        const newlyApplicableRows = enrichedRows.map((row, index) => ({
          ...row,
          attributeFields: rows[index].attributeFields.length || isCatalogueValueMissing(row.department)
            ? []
            : getCatalogueAttributeFields(row.department)
              .filter((field) => isCatalogueValueMissing(row.attributes?.[field.key]))
              .map(({ key, label, options }) => ({ key, label, ...(options ? { options } : {}) })),
        }));
        if (newlyApplicableRows.some((row) => row.attributeFields.length > 0)) {
          const attributeSuggestions = await suggestCatalogueFields(newlyApplicableRows, ...taxonomy);
          if (attributeSuggestions.suggestions.length) providers.add(attributeSuggestions.provider);
          enrichedRows = applyCatalogueFieldSuggestions(newlyApplicableRows, attributeSuggestions.suggestions);
        }
        enrichedRows = enrichedRows.map((row, index) => ({
          ...row,
          attributeFields: [...rows[index].attributeFields, ...(row.attributeFields ?? [])],
        }));
        const updates: Array<{
          id: string;
          brand?: string;
          sizeLabel?: string;
          departmentId?: string;
          categoryId?: string;
          subcategoryId?: string;
          attributes?: Record<string, string>;
        }> = [];

        batch.forEach((item, index) => {
          const enriched = enrichedRows[index];
          const category = catalogueData.categories.find((candidate) => candidate.id === item.category_id);
          const departmentId = item.department_id ?? category?.department_id
            ?? catalogueData.departments.find((candidate) => candidate.is_active && candidate.name === enriched.department)?.id;
          const categoryId = item.category_id ?? catalogueData.categories.find((candidate) => (
            candidate.is_active && candidate.department_id === departmentId && candidate.name === enriched.category
          ))?.id;
          const subcategoryId = item.subcategory_id ?? catalogueData.subcategories.find((candidate) => (
            candidate.is_active && candidate.category_id === categoryId && candidate.name === enriched.subcategory
          ))?.id;
          const brand = enriched.brand?.trim();
          const sizeLabel = enriched.sizeLabel?.trim();
          const attributes = Object.fromEntries((enriched.attributeFields ?? []).flatMap((field) => {
            const value = enriched.attributes?.[field.key];
            return isCatalogueValueMissing(item.attributes?.[field.key]) && !isCatalogueValueMissing(value)
              ? [[field.key, value.trim()]]
              : [];
          }));
          const update = {
            id: item.id,
            ...(isCatalogueValueMissing(item.brand) && brand ? { brand } : {}),
            ...(isCatalogueValueMissing(item.size_label) && sizeLabel ? { sizeLabel } : {}),
            ...(!item.department_id && departmentId ? { departmentId } : {}),
            ...(!item.category_id && categoryId ? { categoryId } : {}),
            ...(!item.subcategory_id && subcategoryId ? { subcategoryId } : {}),
            ...(Object.keys(attributes).length ? { attributes } : {}),
          };
          if (Object.keys(update).length > 1) updates.push(update);
        });

        if (updates.length) {
          setCatalogueFillProgress(`Saving AI-filled fields for ${updates.length} of ${batch.length} selected products…`);
          refreshAfterFailure = true;
          const response = await fetch("/api/admin/shop-catalogue", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "bulkEnrich", products: updates }),
          });
          const result = await response.json() as { updated?: number; fieldsFilled?: number; error?: string };
          if (!response.ok) throw new Error(result.error ?? "Could not save the AI-filled catalogue fields.");
          const batchUpdated = result.updated ?? 0;
          updated += batchUpdated;
          fieldsFilled += result.fieldsFilled ?? 0;
          skipped += batch.length - batchUpdated;
        } else {
          skipped += batch.length;
        }
      }
    } catch (reason) {
      failure = reason instanceof Error ? reason.message : "AI could not fill the visible catalogue products.";
    }

    if (updated > 0 || refreshAfterFailure) {
      try {
        await load();
      } catch (reason) {
        const refreshError = reason instanceof Error ? reason.message : "Could not reload the updated catalogue.";
        failure = failure ? `${failure} Catalogue refresh also failed: ${refreshError}` : `Catalogue fields were saved, but refresh failed: ${refreshError}`;
      }
    }
    if (!failure && selected > 0) setHasRunCatalogueBatch(true);
    if (failure) {
      setCatalogueFillProgress(`Stopped after scanning ${checked} visible products. Any saved changes were refreshed.`);
      setError(failure);
    } else {
      const provider = providers.size ? ` using ${[...providers].join(" + ")}` : "";
      setCatalogueFillProgress("");
      setMessage(selected === 0
        ? `Scanned all ${checked} matching products; no missing relevant fields were found.`
        : `${scanSummary}${provider}; filled ${fieldsFilled} fields across ${updated} products and skipped ${skipped}.${checked < productsToCheck.length ? " Click AI fill next batch to continue." : ""}`);
    }
    setBusy(false);
    setFillingCatalogueFields(false);
  }

  return <main className="admin-main">
    <div className="admin-page-heading">
      <p className="admin-eyebrow">Shop catalogue</p>
      <h1 className="text-3xl font-black">Departments, categories and products</h1>
      <p className="mt-1 text-[var(--text-2)]">Manage the master catalogue used by Browse and Shop Lists.</p>
    </div>
    {error && <p className="card mt-4 p-4 text-red-700" role="alert">{error}</p>}
    {message && <p className="card mt-4 p-4 text-green-700" role="status">{message}</p>}

    {reviews.length > 0 && <section className="card mt-6 grid gap-4 p-5">
      <h2 className="text-xl font-bold">Catalogue needs review</h2>
      <p className="text-sm text-[var(--text-2)]">{reviews.length} product{reviews.length === 1 ? "" : "s"} need a subcategory decision.</p>
      <div className="grid gap-3">
        {reviews.map((review) => {
          const product = review.product;
          return <article className="grid gap-3 rounded-xl border border-[var(--line)] p-4" key={review.id}>
            <div>
              <strong>{product?.name ?? "Catalogue product"}</strong>
              {product?.brand && <p className="text-sm text-[var(--text-2)]">{product.brand}{product.size_label ? ` · ${product.size_label}` : ""}</p>}
              {review.reason && <p className="mt-1 text-sm text-[var(--text-2)]">{review.reason}</p>}
            </div>
            <label className="grid gap-1 text-sm font-semibold">Subcategory
              <select
                className="field"
                aria-label={`Subcategory for ${product?.name ?? "catalogue product"}`}
                disabled={fillingReviewId === review.id}
                value={reviewSubcategory[review.id] ?? review.proposed_subcategory_id ?? ""}
                onChange={(event) => setReviewSubcategory((current) => ({ ...current, [review.id]: event.target.value }))}
              >
                <option value="">Choose subcategory</option>
                {(data?.subcategories ?? []).filter((item) => item.is_active).map((item) => {
                  const category = data?.categories.find((candidate) => candidate.id === item.category_id);
                  const department = category && data?.departments.find((candidate) => candidate.id === category.department_id);
                  return <option value={item.id} key={item.id}>
                    {[department ? shopCatalogueDepartmentLabel(department.name) : null, category?.name, item.name].filter(Boolean).join(" / ")}
                  </option>;
                })}
              </select>
            </label>
            <div className="flex flex-wrap gap-2">
              <button className="btn btn-secondary" type="button" disabled={busy || Boolean(fillingReviewId)} onClick={() => void suggestReviewSubcategory(review)}>
                {fillingReviewId === review.id ? "AI is suggesting…" : "AI suggest subcategory"}
              </button>
              <button className="btn btn-primary" type="button" disabled={busy || Boolean(fillingReviewId)} onClick={() => void reviewAction("approve", review)}>Approve</button>
              <button className="btn btn-secondary" type="button" disabled={busy || Boolean(fillingReviewId)} onClick={() => void reviewAction("reject", review)}>Reject</button>
            </div>
          </article>;
        })}
      </div>
    </section>}

    <section className="card mt-6 grid gap-4 p-5">
      <h2 className="text-xl font-bold">Import a JSON catalogue</h2>
      <p className="text-sm text-[var(--text-2)]">Accepts arrays and common objects such as products, items, results, catalogue or data. AI suggests missing brand, size, department, category and subcategory values from the active catalogue. Review every suggestion before importing.</p>
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-secondary" type="button" disabled={busy || fillingFields || !data} onClick={() => fileInput.current?.click()}>Choose JSON file</button>
        <input ref={fileInput} hidden disabled={busy || fillingFields || !data} type="file" accept="application/json,.json" onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void readFile(file);
          event.currentTarget.value = "";
        }} />
        {importName && <strong className="self-center text-sm">{importName} · {importRows.length} unique rows</strong>}
      </div>
      {!data && <p className="text-sm text-[var(--text-2)]" role="status">Loading the active catalogue hierarchy…</p>}
      {importRows.length > 0 && <>
        <p className="text-sm text-[var(--text-2)]">Review and edit every imported field before saving. Changes are applied only when you click Import.</p>
        <div className="admin-shopcatalogue-import-target">
          <label>Assign every product to department
            <select value={importDepartmentId} onChange={(event) => {
              setImportDepartmentId(event.target.value);
              setImportCategoryId("");
              setImportSubcategoryId("");
            }}>
              <option value="">Keep JSON values</option>
              {activeDepartments.map((item) => <option value={item.id} key={item.id}>{shopCatalogueDepartmentLabel(item.name)}</option>)}
            </select>
          </label>
          <label>Assign every product to category
            <select value={importCategoryId} disabled={!importDepartmentId} onChange={(event) => {
              setImportCategoryId(event.target.value);
              setImportSubcategoryId("");
            }}>
              <option value="">No specific category</option>
              {activeCategoriesForDepartment(importDepartmentId).map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
            </select>
          </label>
          <label>Assign every product to subcategory
            <select value={importSubcategoryId} disabled={!importCategoryId} onChange={(event) => setImportSubcategoryId(event.target.value)}>
              <option value="">No specific subcategory</option>
              {activeSubcategoriesForCategory(importCategoryId).map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
            </select>
          </label>
          <button type="button" className="btn btn-secondary" disabled={busy || fillingFields || !importDepartmentId} onClick={applyImportTarget}>Apply to all</button>
          <button type="button" className="btn btn-secondary" disabled={busy || fillingFields || !data} onClick={() => void fillImportFields()}>
            {fillingFields ? "AI is filling…" : "Suggest missing fields with AI"}
          </button>
        </div>
        <div className="admin-shopcatalogue-preview">{importRows.map((row, index) => {
          const rowDepartmentId = data?.departments.find((item) => item.name === row.department)?.id ?? "";
          const rowCategoryId = data?.categories.find((item) => (
            item.name === row.category && item.department_id === rowDepartmentId
          ))?.id ?? "";
          return <article key={`${row.externalId ?? row.name}-${index}`}>
          <div className="admin-shopcatalogue-preview-image">
            {row.imagePath
              ? <img src={row.imagePath} alt="" onError={(event) => { event.currentTarget.style.display = "none"; }} />
              : <span aria-hidden="true">No image</span>}
          </div>
          <div className="admin-shopcatalogue-preview-fields">
            <label>Name<input disabled={busy || fillingFields} value={row.name} maxLength={160} onChange={(event) => updateImportRow(index, { name: event.target.value })} /></label>
            <label>Brand<input disabled={busy || fillingFields} value={row.brand ?? ""} maxLength={100} onChange={(event) => updateImportRow(index, { brand: event.target.value || null })} /></label>
            <label>Size<input disabled={busy || fillingFields} value={row.sizeLabel ?? ""} maxLength={80} onChange={(event) => updateImportRow(index, { sizeLabel: event.target.value || null })} /></label>
            <label>Price (rand)<input disabled={busy || fillingFields} inputMode="decimal" value={(row.priceCents / 100).toFixed(2)} onChange={(event) => updateImportRow(index, { priceCents: cents(event.target.value) })} /></label>
            <label>Department<select disabled={busy || fillingFields} value={rowDepartmentId} onChange={(event) => {
              const department = data?.departments.find((item) => item.id === event.target.value);
              updateImportRow(index, { department: department?.name ?? null, category: null, subcategory: null });
            }}>
              <option value="">Keep JSON value{row.department ? ` (${row.department})` : ""}</option>
              {activeDepartments.map((item) => <option value={item.id} key={item.id}>{shopCatalogueDepartmentLabel(item.name)}</option>)}
            </select></label>
            <label>Category<select value={rowCategoryId} disabled={busy || fillingFields || !rowDepartmentId} onChange={(event) => {
              const category = data?.categories.find((item) => item.id === event.target.value);
              updateImportRow(index, { category: category?.name ?? null, subcategory: null });
            }}>
              <option value="">Keep JSON value{row.category ? ` (${row.category})` : ""}</option>
              {activeCategoriesForDepartment(rowDepartmentId).map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
            </select></label>
            <label>Subcategory<select value={data?.subcategories.find((item) => (
              item.category_id === rowCategoryId && item.name === row.subcategory
            ))?.id ?? ""} disabled={busy || fillingFields || !rowCategoryId} onChange={(event) => {
              const subcategory = data?.subcategories.find((item) => item.id === event.target.value);
              updateImportRow(index, { subcategory: subcategory?.name ?? null });
            }}>
              <option value="">Keep JSON value{row.subcategory ? ` (${row.subcategory})` : ""}</option>
              {activeSubcategoriesForCategory(rowCategoryId).map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
            </select></label>
            <label className="admin-shopcatalogue-preview-wide">Description<textarea disabled={busy || fillingFields} rows={2} value={row.description ?? ""} maxLength={1_000} onChange={(event) => updateImportRow(index, { description: event.target.value || null })} /></label>
            <label className="admin-shopcatalogue-preview-wide">Image URL or path<input disabled={busy || fillingFields} value={row.imagePath ?? ""} maxLength={1_000} onChange={(event) => updateImportRow(index, { imagePath: event.target.value || null })} /></label>
          </div>
          <button type="button" className="btn btn-secondary" disabled={busy || fillingFields} onClick={() => setImportRows((rows) => rows.filter((_, rowIndex) => rowIndex !== index))}>Remove</button>
        </article>;
        })}</div>
        <button className="btn btn-primary w-fit" disabled={busy || fillingFields} onClick={() => void importJson(importRows)}>Import and update {importRows.length} products</button>
      </>}
    </section>

    <section className="card mt-4 grid gap-4 p-5">
      <h2 className="text-xl font-bold">Departments and categories</h2>
      <div className="admin-shopcatalogue-form-grid">
        <div className="admin-shopcatalogue-form-panel">
          <h3>Add or edit a department</h3>
          <input placeholder="Department name" value={department.name} onChange={(event) => setDepartment({ ...department, name: event.target.value })} />
          <input type="number" min="0" placeholder="Sort order" value={department.sortOrder} onChange={(event) => setDepartment({ ...department, sortOrder: event.target.value })} />
          <label className="flex items-center gap-2"><input type="checkbox" checked={department.isActive} onChange={(event) => setDepartment({ ...department, isActive: event.target.checked })} /> Active</label>
          <button className="btn btn-primary w-fit" disabled={busy || !department.name} onClick={() => void save("department", {
            id: department.id || undefined, name: department.name, sortOrder: Number(department.sortOrder), isActive: department.isActive,
          })}>{department.id ? "Save department" : "Add department"}</button>
        </div>
        <div className="admin-shopcatalogue-form-panel">
          <h3>Add or edit a category</h3>
          <label>Department
            <select value={category.departmentId} onChange={(event) => setCategory({ ...category, departmentId: event.target.value })}>
              <option value="">Choose department</option>{prioritizeShopCatalogueDepartments(data?.departments ?? []).map((item) => <option value={item.id} key={item.id}>{shopCatalogueDepartmentLabel(item.name)}</option>)}
            </select>
          </label>
          <input placeholder="Category name" value={category.name} onChange={(event) => setCategory({ ...category, name: event.target.value })} />
          <input type="number" min="0" placeholder="Sort order" value={category.sortOrder} onChange={(event) => setCategory({ ...category, sortOrder: event.target.value })} />
          <label className="flex items-center gap-2"><input type="checkbox" checked={category.isActive} onChange={(event) => setCategory({ ...category, isActive: event.target.checked })} /> Active</label>
          <button className="btn btn-primary w-fit" disabled={busy || !category.departmentId || !category.name} onClick={() => void save("category", {
            id: category.id || undefined, departmentId: category.departmentId, name: category.name, sortOrder: Number(category.sortOrder), isActive: category.isActive,
          })}>{category.id ? "Save category" : "Add category"}</button>
        </div>
        <div className="admin-shopcatalogue-form-panel">
          <h3>Add or edit a subcategory</h3>
          <label>Department
            <select value={subcategory.departmentId} onChange={(event) => setSubcategory({
              ...subcategory,
              departmentId: event.target.value,
              categoryId: "",
            })}>
              <option value="">Choose department</option>
              {prioritizeShopCatalogueDepartments((data?.departments ?? []).filter((item) => item.is_active || item.id === subcategory.departmentId)).map((item) => <option value={item.id} key={item.id}>{shopCatalogueDepartmentLabel(item.name)}</option>)}
            </select>
          </label>
          <label>Category
            <select value={subcategory.categoryId} disabled={!subcategory.departmentId} onChange={(event) => setSubcategory({ ...subcategory, categoryId: event.target.value })}>
              <option value="">Choose category</option>
              {categoriesForDepartment(subcategory.departmentId).map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
            </select>
          </label>
          <input placeholder="Subcategory name" value={subcategory.name} onChange={(event) => setSubcategory({ ...subcategory, name: event.target.value })} />
          <input type="number" min="0" placeholder="Sort order" value={subcategory.sortOrder} onChange={(event) => setSubcategory({ ...subcategory, sortOrder: event.target.value })} />
          <label className="flex items-center gap-2"><input type="checkbox" checked={subcategory.isActive} onChange={(event) => setSubcategory({ ...subcategory, isActive: event.target.checked })} /> Active</label>
          <button className="btn btn-primary w-fit" disabled={busy || !subcategory.categoryId || !subcategory.name} onClick={() => void save("subcategory", {
            id: subcategory.id || undefined,
            categoryId: subcategory.categoryId,
            name: subcategory.name,
            sortOrder: Number(subcategory.sortOrder),
            isActive: subcategory.isActive,
          })}>{subcategory.id ? "Save subcategory" : "Add subcategory"}</button>
        </div>
      </div>
      <div className="admin-shopcatalogue-taxonomy">
        <nav className="admin-shopcatalogue-department-rail" aria-label="Catalogue departments" style={{ top: `${adminHeaderHeight}px` }}>
          {taxonomyDepartments.map((item) => <button
            type="button"
            key={item.id}
            className={taxonomyDepartment?.id === item.id ? "is-selected" : ""}
            aria-pressed={taxonomyDepartment?.id === item.id}
            onClick={() => {
              setTaxonomyDepartmentId(item.id);
              setDepartmentFilter(item.id);
              setCategoryFilter("");
              setSubcategoryFilter("");
            }}
          >
            <span>{shopCatalogueDepartmentLabel(item.name)}</span>
            <small>{categoriesForDepartment(item.id).length} categories</small>
          </button>)}
        </nav>
        <p className="text-sm text-[var(--text-2)]">Select a department to filter its products below. Use the product filters to narrow by category or subcategory.</p>
        <section className="admin-shopcatalogue-category-panel" aria-live="polite">
          <header className="admin-shopcatalogue-category-heading">
            <div>
              <p className="admin-eyebrow">Categories</p>
              <h3>{taxonomyDepartment ? shopCatalogueDepartmentLabel(taxonomyDepartment.name) : "Choose a department"}</h3>
              <p>{taxonomyCategories.length} categories in this department</p>
            </div>
            {taxonomyDepartment && <button type="button" className="btn btn-secondary" onClick={() => setDepartment({
              id: taxonomyDepartment.id,
              name: taxonomyDepartment.name,
              sortOrder: String(taxonomyDepartment.sort_order),
              isActive: taxonomyDepartment.is_active,
            })}>Edit department</button>}
          </header>
          {taxonomyCategories.length > 0
            ? <div className="admin-shopcatalogue-category-grid">{taxonomyCategories.map((entry) => <article key={entry.id}>
              <div>
                <strong>{entry.name}</strong>
                <small className={entry.is_active ? "is-active" : "is-inactive"}>{entry.is_active ? "Active" : "Inactive"}</small>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn btn-secondary" onClick={() => setCategory({
                  id: entry.id,
                  departmentId: entry.department_id,
                  name: entry.name,
                  sortOrder: String(entry.sort_order),
                  isActive: entry.is_active,
                })}>Edit category</button>
                {(data?.subcategories ?? []).filter((item) => item.category_id === entry.id).map((item) => <button
                  type="button"
                  className="btn btn-secondary"
                  key={item.id}
                  onClick={() => setSubcategory({
                    id: item.id,
                    departmentId: entry.department_id,
                    categoryId: item.category_id,
                    name: item.name,
                    sortOrder: String(item.sort_order),
                    isActive: item.is_active,
                  })}
                >Edit {displayProductName(item.name)}</button>)}
              </div>
            </article>)}</div>
            : <p className="admin-shopcatalogue-empty">No categories in this department yet.</p>}
        </section>
      </div>
    </section>

    <section ref={productFormRef} className="card mt-4 grid gap-4 p-5" style={{ scrollMarginTop: `${adminHeaderHeight}px` }}>
      <h2 className="text-xl font-bold">{product.id ? "Edit catalogue product" : "Add catalogue product"}</h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className="grid gap-1 text-sm font-semibold lg:col-span-2">Product name
          <input ref={productNameRef} placeholder="Product name" value={product.name} onChange={(event) => setProduct({ ...product, name: event.target.value })} />
        </label>
        <button type="button" className="btn btn-secondary self-end" disabled={busy || fillingFields || !product.name.trim()} onClick={() => void fillProductFields()}>
          {fillingFields ? "AI is filling…" : "Fill missing fields with AI"}
        </button>
        <input placeholder="Brand" value={product.brand} onChange={(event) => setProduct({ ...product, brand: event.target.value })} />
        <input placeholder="Size" value={product.sizeLabel} onChange={(event) => setProduct({ ...product, sizeLabel: event.target.value })} />
        <input placeholder="Price (rand)" inputMode="decimal" value={product.price} onChange={(event) => setProduct({ ...product, price: event.target.value })} />
        <input placeholder="Barcode" value={product.barcode} onChange={(event) => setProduct({ ...product, barcode: event.target.value })} />
        <input placeholder="External ID / SKU" value={product.externalId} onChange={(event) => setProduct({ ...product, externalId: event.target.value })} />
        <label className="grid gap-1 text-sm font-semibold">Department
          <select value={product.departmentId} onChange={(event) => setProduct({
            ...product,
            departmentId: event.target.value,
            categoryId: "",
            subcategoryId: "",
          })}>
            <option value="">Choose department</option>{activeDepartments.map((item) => <option value={item.id} key={item.id}>{shopCatalogueDepartmentLabel(item.name)}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm font-semibold">Category
          <select value={product.categoryId} disabled={!product.departmentId} onChange={(event) => setProduct({
            ...product,
            categoryId: event.target.value,
            subcategoryId: "",
          })}>
            <option value="">Choose category</option>{activeCategoriesForDepartment(product.departmentId).map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm font-semibold">Subcategory
          <select value={product.subcategoryId} disabled={!product.categoryId} onChange={(event) => setProduct({ ...product, subcategoryId: event.target.value })}>
            <option value="">Choose subcategory</option>
            {activeSubcategoriesForCategory(product.categoryId).map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
          </select>
        </label>
        <input placeholder="Image URL or path" value={product.imagePath} onChange={(event) => setProduct({ ...product, imagePath: event.target.value })} />
        <input className="sm:col-span-2" placeholder="Source URL" value={product.sourceUrl} onChange={(event) => setProduct({ ...product, sourceUrl: event.target.value })} />
        <textarea className="sm:col-span-3" placeholder="Description" value={product.description} onChange={(event) => setProduct({ ...product, description: event.target.value })} />
        {productAttributeFields.length > 0 && <fieldset className="grid gap-3 rounded-xl border border-[var(--line)] p-4 sm:col-span-2 lg:col-span-3">
          <legend className="px-1 text-sm font-bold">Product filters · {shopCatalogueDepartmentLabel(data?.departments.find((item) => item.id === product.departmentId)?.name ?? "Shop")}</legend>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {productAttributeFields.map((field) => <label className="grid gap-1 text-sm font-semibold" key={field.key}>{field.label}
              {field.options
                ? <select value={product.attributes[field.key] ?? ""} onChange={(event) => setProduct({
                  ...product,
                  attributes: { ...product.attributes, [field.key]: event.target.value },
                })}>
                  <option value="">Not specified</option>
                  {field.options.map((option) => <option key={option} value={option}>{option}</option>)}
                </select>
                : <input value={product.attributes[field.key] ?? ""} maxLength={100} onChange={(event) => setProduct({
                  ...product,
                  attributes: { ...product.attributes, [field.key]: event.target.value },
                })} />}
            </label>)}
          </div>
        </fieldset>}
      </div>
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-primary" disabled={busy || !product.name || !product.price} onClick={() => void save("product", {
          id: product.id || undefined, name: product.name, description: product.description || null, brand: product.brand || null,
          sizeLabel: product.sizeLabel || null, barcode: product.barcode || null, externalId: product.externalId || null,
          sourceUrl: product.sourceUrl || null, priceCents: cents(product.price), imagePath: product.imagePath || null,
          departmentId: product.departmentId || null, categoryId: product.categoryId || null, subcategoryId: product.subcategoryId || null,
          attributes: {
            ...product.attributes,
            ...(product.brand.trim() ? { brand: product.brand.trim() } : {}),
            ...(product.sizeLabel.trim() ? { size: product.sizeLabel.trim() } : {}),
          },
          isActive: product.isActive,
        })}>{product.id ? "Save product" : "Add product"}</button>
        {product.id && <button className="btn btn-secondary" type="button" disabled={busy} onClick={() => setProduct(emptyProduct)}>Cancel edit</button>}
      </div>
    </section>

    <section className="card mt-4 grid gap-3 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold">Catalogue products</h2>
        <span className="text-sm text-[var(--text-2)]">Showing {visibleProducts.length} of {data?.products.length ?? 0}</span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className="grid gap-1 text-sm font-semibold">Department
          <select value={departmentFilter} onChange={(event) => {
            const nextDepartmentId = event.target.value;
            setDepartmentFilter(nextDepartmentId);
            if (nextDepartmentId) setTaxonomyDepartmentId(nextDepartmentId);
            if (categoryFilter && nextDepartmentId && !categoriesForDepartment(nextDepartmentId).some((item) => item.id === categoryFilter)) {
              setCategoryFilter("");
              setSubcategoryFilter("");
            }
          }}>
            <option value="">All departments</option>
            {activeDepartments.map((item) => <option value={item.id} key={item.id}>{shopCatalogueDepartmentLabel(item.name)}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm font-semibold">Category
          <select value={categoryFilter} onChange={(event) => {
            const nextCategoryId = event.target.value;
            setCategoryFilter(nextCategoryId);
            setSubcategoryFilter("");
            const nextCategory = data?.categories.find((item) => item.id === nextCategoryId);
            if (nextCategory) {
              setDepartmentFilter(nextCategory.department_id);
              setTaxonomyDepartmentId(nextCategory.department_id);
            }
          }}>
            <option value="">All categories</option>
            {filterCategories.map((item) => {
              const department = data?.departments.find((candidate) => candidate.id === item.department_id);
              const label = departmentFilter ? item.name : `${department ? shopCatalogueDepartmentLabel(department.name) : "Department"} / ${item.name}`;
              return <option value={item.id} key={item.id}>{label}</option>;
            })}
          </select>
        </label>
        <label className="grid gap-1 text-sm font-semibold">Subcategory
          <select value={subcategoryFilter} onChange={(event) => {
            const nextSubcategoryId = event.target.value;
            setSubcategoryFilter(nextSubcategoryId);
            const nextSubcategory = data?.subcategories.find((item) => item.id === nextSubcategoryId);
            const nextCategory = nextSubcategory && data?.categories.find((item) => item.id === nextSubcategory.category_id);
            if (nextCategory) {
              setCategoryFilter(nextCategory.id);
              setDepartmentFilter(nextCategory.department_id);
              setTaxonomyDepartmentId(nextCategory.department_id);
            }
          }}>
            <option value="">All subcategories</option>
            {filterSubcategories.map((item) => {
              const category = data?.categories.find((candidate) => candidate.id === item.category_id);
              const department = category && data?.departments.find((candidate) => candidate.id === category.department_id);
              const label = categoryFilter
                ? item.name
                : [department ? shopCatalogueDepartmentLabel(department.name) : null, category?.name, item.name].filter(Boolean).join(" / ");
              return <option value={item.id} key={item.id}>{label}</option>;
            })}
          </select>
        </label>
        <label className="grid gap-1 text-sm font-semibold">Search catalogue
          <input placeholder="Name, brand, department, category, subcategory…" value={filter} onChange={(event) => setFilter(event.target.value)} />
        </label>
        <label className="grid gap-1 text-sm font-semibold">Sort by
          <select value={productSort} onChange={(event) => {
            const nextSort = productSortOptions.find((option) => option.value === event.target.value)?.value;
            if (nextSort) setProductSort(nextSort);
          }}>
            {productSortOptions.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}
          </select>
        </label>
      </div>
      {(filter || departmentFilter || categoryFilter || subcategoryFilter) && <button type="button" className="btn btn-secondary w-fit" onClick={() => {
        setFilter("");
        setDepartmentFilter("");
        setCategoryFilter("");
        setSubcategoryFilter("");
      }}>Clear filters</button>}
      {categoryFilter && <div className="flex flex-wrap items-center gap-2">
        <details className="relative">
          <summary className="btn btn-secondary w-fit cursor-pointer list-none">
            Brands{selectedBrands.length > 0 ? ` (${selectedBrands.length} selected)` : ""}
          </summary>
          <div className="absolute left-0 z-10 mt-2 grid max-h-64 w-72 gap-1 overflow-y-auto rounded-xl border border-[var(--line)] bg-white p-3 shadow-lg">
            {loadingBrands && <Loader size={28} label="Loading brands…" />}
            {!loadingBrands && categoryBrands.length === 0 && <span className="text-sm text-[var(--text-2)]">No active brands in this category.</span>}
            {!loadingBrands && categoryBrands.map((brand) => <label key={brand} className="flex cursor-pointer items-center justify-between gap-3 rounded-lg px-2 py-1 text-sm hover:bg-[var(--bg)]">
              <span>{brand}</span>
              <input
                type="checkbox"
                checked={selectedBrands.includes(brand)}
                onChange={(event) => setSelectedBrands((current) => event.target.checked
                  ? [...current, brand]
                  : current.filter((value) => value !== brand))}
              />
            </label>)}
          </div>
        </details>
        <button type="button" className="btn btn-secondary" disabled={busy || loadingBrands || selectedBrands.length === 0} onClick={() => void removeByBrandSelection("selected")}>
          Remove selected
        </button>
        <button type="button" className="btn btn-secondary" disabled={busy || loadingBrands || selectedBrands.length === 0} onClick={() => void removeByBrandSelection("unselected")}>
          Keep selected / remove unselected
        </button>
      </div>}
      <div className="grid gap-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-secondary" disabled={visibleProducts.length === 0}
            onClick={() => setSelectedProductIds((current) => {
              const next = new Set(current);
              visibleProducts.forEach((item) => next.add(item.id));
              return [...next];
            })}>Select all visible</button>
          {subcategoryFilter && <button type="button" className="btn btn-secondary"
            onClick={() => setSelectedProductIds((current) => {
              const next = new Set(current);
              data?.products.filter((item) => item.subcategory_id === subcategoryFilter).forEach((item) => next.add(item.id));
              return [...next];
            })}>Select all in this subcategory</button>}
          <button type="button" className="btn btn-secondary" disabled={selectedProductIds.length === 0}
            onClick={() => setSelectedProductIds([])}>Clear selection</button>
          <strong className="text-sm">{selectedProductIds.length} selected</strong>
        </div>
        {selectedProductIds.length > 0 && <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="grid gap-1 text-sm font-semibold">Department
            <select value={bulkDepartmentId} onChange={(event) => {
              setBulkDepartmentId(event.target.value);
              setBulkCategoryId("");
              setBulkSubcategoryId("");
            }}>
              <option value="">Choose department</option>
              {activeDepartments.map((item) => <option value={item.id} key={item.id}>{shopCatalogueDepartmentLabel(item.name)}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-sm font-semibold">Category
            <select value={bulkCategoryId} disabled={!bulkDepartmentId} onChange={(event) => {
              setBulkCategoryId(event.target.value);
              setBulkSubcategoryId("");
            }}>
              <option value="">Choose category</option>
              {activeCategoriesForDepartment(bulkDepartmentId).map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-sm font-semibold">Subcategory
            <select value={bulkSubcategoryId} disabled={!bulkCategoryId} onChange={(event) => setBulkSubcategoryId(event.target.value)}>
              <option value="">Choose subcategory</option>
              {activeSubcategoriesForCategory(bulkCategoryId).map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
            </select>
          </label>
          <button type="button" className="btn btn-primary self-end" disabled={busy || !bulkDepartmentId || !bulkCategoryId}
            onClick={() => void applyBulkCatalogueClassification()}>{busy ? "Updating…" : "Apply to selected"}</button>
        </div>}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="btn btn-primary w-fit"
          disabled={busy || fillingFields || visibleProducts.length === 0}
          aria-busy={fillingCatalogueFields}
          onClick={() => void fillVisibleCatalogueFields()}
        >{hasRunCatalogueBatch || fillingCatalogueFields ? "AI fill next batch" : "AI fill first batch"}</button>
        {fillingCatalogueFields && <p className="text-sm font-semibold text-[var(--text-2)]" role="status">AI filling the current batch. The next-batch button will be available when it finishes.</p>}
        <p className="text-sm text-[var(--text-2)]">Each click fills up to 16 products with missing, relevant fields from the current filtered and sorted list. Complete or irrelevant products are skipped to fill the batch.</p>
        {catalogueFillProgress && <p className="w-full text-sm text-[var(--text-2)]" role="status" aria-live="polite">{catalogueFillProgress}</p>}
      </div>
      <div className="admin-shopcatalogue-products">{visibleProducts.length === 0
        ? <p className="admin-shopcatalogue-empty">No products match these filters. Try changing or clearing them.</p>
        : visibleProducts.map((item) => <article key={item.id}>
        <label className="admin-shopcatalogue-product-select" title="Select for bulk editing">
          <input type="checkbox" checked={selectedProductIds.includes(item.id)} onChange={(event) => setSelectedProductIds((current) => event.target.checked
            ? [...current, item.id]
            : current.filter((id) => id !== item.id))} />
        </label>
        <div className="admin-shopcatalogue-product-image">
          {item.image_path
            ? <img src={item.image_path} alt="" referrerPolicy="no-referrer" onError={(event) => { event.currentTarget.style.display = "none"; }} />
            : <span aria-hidden="true">No image</span>}
        </div>
        <div className="admin-shopcatalogue-product-copy"><strong>{displayProductName(item.name)}</strong><small>{item.brand ?? "No brand"} · {item.size_label ?? "No size"} · R{(item.price_cents / 100).toFixed(2)} · {item.is_active ? "Active" : "Inactive"}</small>
          <small>{data?.departments.find((entry) => entry.id === item.department_id)?.name ?? "No department"} · {data?.categories.find((entry) => entry.id === item.category_id)?.name ?? "No category"} · {data?.subcategories.find((entry) => entry.id === item.subcategory_id)?.name ?? "No subcategory"}</small>
        </div>
        <div className="admin-shopcatalogue-product-actions">
          <button className="btn btn-secondary" type="button" onClick={() => editProduct(item)}>Edit</button>
          {item.is_active && <button
            className="btn btn-secondary"
            type="button"
            disabled={busy}
            aria-busy={removingProductId === item.id}
            onClick={() => void removeCatalogueProduct(item)}
          >{removingProductId === item.id ? "Removing…" : "Remove"}</button>}
        </div>
      </article>)}</div>
    </section>
  </main>;
}
