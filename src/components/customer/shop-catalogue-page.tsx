"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useCart } from "./cart-store";
import { zar } from "@/lib/money";
import { matchesShopCatalogueCategory } from "@/lib/shop-catalogue-category";
import { displayProductName } from "@/lib/product-display";
import { DepartmentHeader } from "./DepartmentHeader";
import { availableOptions, applyFilters, FILTERS, type Selected } from "@/lib/shop/filters";
import type { GroupKey } from "@/lib/shop/types";
import { useShopNav } from "@/lib/shop/useShopNav";
import { isAlcoholicShopText } from "@/lib/shop/alcohol";
import { browseChildren } from "@/lib/shop/tree";
import type { Node } from "@/lib/shop/types";
import { cachedFetch } from "@/lib/client-read-cache";
import { MarketCategoryIllustration } from "@/components/category-icon";
import { ELECTRONICS_ACCESSORY_GROUPS } from "@/lib/electronics-taxonomy";

type ShopProduct = {
  id: string;
  name: string;
  brand: string | null;
  sizeLabel: string | null;
  barcode?: string | null;
  priceCents: number;
  image: string | null;
  departmentId: string | null;
  departmentName: string | null;
  categoryId: string | null;
  categoryName: string | null;
  subcategoryId: string | null;
  subcategoryName: string | null;
  combinedStock: number;
  orderCount: number;
  partnerCount: number;
  selectedVendorStock: number;
  availableNow: boolean;
  businessOpenNow: boolean;
  scheduledReleaseAt: string | null;
  estimatedDeliveryAt: string | null;
  vendorId: string;
  vendorSlug: string;
  vendorName?: string;
  stockTracked?: boolean;
  menuProductId: string;
  sponsored?: boolean;
  featured?: boolean;
  isButchery?: boolean;
  isAlcoholic?: boolean;
  attributes?: Record<string, string | string[] | undefined>;
};

type FreshListing = {
  id: string;
  categoryName: string;
  listingType: "single" | "weight" | "pieces";
  unit: "each" | "per kg" | null;
  weightValue: number | null;
  weightUnit: "g" | "kg" | null;
  pieces: number | null;
  packing: string;
  packingOtherText: string | null;
  priceCents: number;
  stockQty: number;
  image: string;
  amountLabel: string;
  packingLabel: string | null;
  weightNote: string | null;
  distanceMeters?: number | null;
};

type CataloguePayload = {
  products?: ShopProduct[];
  departments?: CatalogueDepartment[];
  categories?: CatalogueCategory[];
  subcategories?: CatalogueSubcategory[];
  hasMore?: boolean;
};
type CatalogueDepartment = { id: string; name: string; sort_order: number };
type CatalogueCategory = { id: string; department_id: string; slug: string; name: string; sort_order: number };
type CatalogueSubcategory = { id: string; category_id: string; name: string; sort_order: number };
type Density = "standard" | "compact" | "list";
type GridSort = "nearest" | "popular" | "price_low" | "price_high" | "stock";
type Section = { id: string; title: string; subtitle?: string; products: ShopProduct[]; variant: "hero" | "standard" | "compact" };

const maxCarouselItems = 15;
const pageSize = 24;
const SHOP_LISTINGS_CACHE_POLICY = {
  maxAgeMs: 30_000,
  staleWhileRevalidateMs: 6 * 60 * 60_000,
  browserCache: true,
  cacheNoStore: true,
  persist: true,
  scope: "public",
};
const cardText = (product: ShopProduct) =>
  `${product.name} ${product.brand ?? ""} ${product.sizeLabel ?? ""} ${product.departmentName ?? ""} ${product.categoryName ?? ""}`.toLowerCase();
const normalized = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const freshMarketPageSize = 10;

function listingSearchText(listing: FreshListing) {
  return `${listing.categoryName} ${listing.amountLabel} ${listing.packingLabel ?? ""}`.toLowerCase();
}

export function ShopCataloguePage({
  selectedCategory,
  searchQuery,
  localMarketProductCards = [],
  poultryProductCards = [],
  onDepartmentSelected,
  onAvailableGroups,
  onBackToBrowse,
}: {
  selectedCategory: string;
  searchQuery: string;
  localMarketProductCards?: ReactNode[];
  poultryProductCards?: ReactNode[];
  onDepartmentSelected?: (selected: boolean) => void;
  onAvailableGroups?: (groups: string[]) => void;
  onBackToBrowse?: () => void;
}) {
  const cart = useCart();
  const nav = useShopNav();
  const [products, setProducts] = useState<ShopProduct[]>([]);
  const [departments, setDepartments] = useState<CatalogueDepartment[]>([]);
  const [catalogueCategories, setCatalogueCategories] = useState<CatalogueCategory[]>([]);
  const [catalogueSubcategories, setCatalogueSubcategories] = useState<CatalogueSubcategory[]>([]);
  const [selectedDepartmentId, setSelectedDepartmentId] = useState("");
  const [selectedCatalogueCategoryId, setSelectedCatalogueCategoryId] = useState("");
  const [selectedSubcategoryId, setSelectedSubcategoryId] = useState("");
  const [allDepartmentsOpen, setAllDepartmentsOpen] = useState(false);
  const [selectedFilters, setSelectedFilters] = useState<Selected>({});
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [electronicsGroupId, setElectronicsGroupId] = useState("");
  const [electronicsFilterOpen, setElectronicsFilterOpen] = useState(false);
  const [electronicsSelectedTypes, setElectronicsSelectedTypes] = useState<string[]>([]);
  const [electronicsSelectedBrands, setElectronicsSelectedBrands] = useState<string[]>([]);
  const [electronicsPriceRange, setElectronicsPriceRange] = useState<[number, number] | null>(null);
  const [filterSheetSection, setFilterSheetSection] = useState("");
  const [openSellersOnly, setOpenSellersOnly] = useState(false);
  const [minimumPrice, setMinimumPrice] = useState("");
  const [maximumPrice, setMaximumPrice] = useState("");
  const [freshListings, setFreshListings] = useState<FreshListing[]>([]);
  const [freshMarketError, setFreshMarketError] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [sectionGrid, setSectionGrid] = useState<Section | null>(null);
  const [density, setDensity] = useState<Density>("standard");
  const [sort, setSort] = useState<GridSort>("nearest");
  const [visibleCount, setVisibleCount] = useState(pageSize);
  const [viewport, setViewport] = useState({ top: 0, height: 900, width: 1200 });
  const gridRef = useRef<HTMLElement>(null);
  const loadMoreRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSelectedDepartmentId(nav.department ?? "");
    setSelectedCatalogueCategoryId(nav.category ?? "");
    setSelectedSubcategoryId(nav.type ?? "");
  }, [nav.category, nav.department, nav.type]);

  useEffect(() => {
    setSelectedFilters(nav.filters);
  }, [nav.filters]);

  useEffect(() => {
    onDepartmentSelected?.(Boolean(nav.department));
  }, [nav.department, onDepartmentSelected]);

  useEffect(() => {
    if (!filterSheetOpen || !filterSheetSection) return;
    const frame = window.requestAnimationFrame(() => {
      document.getElementById(`filter-${filterSheetSection}`)?.scrollIntoView({ block: "start", behavior: "smooth" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [filterSheetOpen, filterSheetSection]);

  useEffect(() => {
    if (!allDepartmentsOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setAllDepartmentsOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [allDepartmentsOpen]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("freshamade-shop-grid-density");
      if (saved === "standard" || saved === "compact" || saved === "list") setDensity(saved);
    } catch { /* The default density is available when storage is disabled. */ }
  }, []);

  useEffect(() => {
    try { localStorage.setItem("freshamade-shop-grid-density", density); } catch { /* Density remains usable for this visit. */ }
  }, [density]);

  useEffect(() => {
    let active = true;
    const savedLocation = (() => {
      try {
        const saved = JSON.parse(localStorage.getItem("freshamade-location") ?? "null") as { lat?: number; lng?: number } | null;
        if (saved && Number.isFinite(saved.lat) && Number.isFinite(saved.lng)) return `?lat=${saved.lat}&lng=${saved.lng}`;
      } catch { /* Nearby listings can load without an optional saved location. */ }
      return "";
    })();
    const loadCatalogue = async () => {
      const allProducts: ShopProduct[] = [];
      let page = 0;
      let hasMore = true;
      let hierarchy: CataloguePayload | null = null;
      while (hasMore) {
        const response = await cachedFetch(`/api/shop/catalogue?page=${page}&pageSize=500`, undefined, SHOP_LISTINGS_CACHE_POLICY);
        const result = await response.json() as CataloguePayload & { error?: string };
        if (!response.ok) throw new Error(result.error ?? "Could not load shop products. Please try again.");
        if (!hierarchy) hierarchy = result;
        allProducts.push(...(result.products ?? []));
        hasMore = result.hasMore === true;
        page += 1;
      }
      return { allProducts, hierarchy };
    };
    void Promise.allSettled([
      loadCatalogue(),
      cachedFetch("/api/shop/butchery", { cache: "no-store" }, SHOP_LISTINGS_CACHE_POLICY),
      cachedFetch(`/api/fresh-market/listings${savedLocation}`, { cache: "no-store" }, SHOP_LISTINGS_CACHE_POLICY),
    ]).then(async ([catalogueResult, butcheryResult, marketResult]) => {
      if (catalogueResult.status === "rejected") throw catalogueResult.reason;
      if (butcheryResult.status === "rejected") throw butcheryResult.reason;
      if (!active) return;
      const butcheryResponse = butcheryResult.value;
      const butcheryBody = await butcheryResponse.json() as { products?: ShopProduct[]; error?: string };
      if (!butcheryResponse.ok) throw new Error(butcheryBody.error ?? "Could not load Butchery products.");
      setProducts([...catalogueResult.value.allProducts, ...(butcheryBody.products ?? [])]);
      setDepartments(catalogueResult.value.hierarchy?.departments ?? []);
      setCatalogueCategories(catalogueResult.value.hierarchy?.categories ?? []);
      setCatalogueSubcategories(catalogueResult.value.hierarchy?.subcategories ?? []);
      try {
        if (marketResult.status === "rejected") throw marketResult.reason;
        const marketResponse = marketResult.value;
        const marketBody = await marketResponse.json() as { listings?: FreshListing[]; error?: string };
        if (!marketResponse.ok) throw new Error(marketBody.error ?? "Could not load fresh market listings.");
        setFreshListings(Array.isArray(marketBody.listings) ? marketBody.listings : []);
        setFreshMarketError("");
      } catch (reason) {
        if (!active) return;
        setFreshListings([]);
        setFreshMarketError(reason instanceof Error ? reason.message : "Could not load fresh market listings.");
        console.error("Could not load Fresh Market listings.", reason);
      }
    }).catch((reason: unknown) => {
      if (!active) return;
      setProducts([]);
      setLoadError(reason instanceof Error ? reason.message : "Could not load Shop products.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);

  const search = searchQuery.trim().toLowerCase();
  const filterResult = useMemo(() => {
    const counts = {
      inStock: 0,
      serviceCategory: 0,
      department: 0,
      catalogueCategory: 0,
      subcategory: 0,
      search: 0,
    };
    const visibleProducts: ShopProduct[] = [];
    for (const product of products) {
      if (product.combinedStock <= 0) continue;
      counts.inStock += 1;
      if (!matchesShopCatalogueCategory(product, selectedCategory)) continue;
      counts.serviceCategory += 1;
      if (selectedDepartmentId && product.departmentId !== selectedDepartmentId) continue;
      counts.department += 1;
      if (selectedCatalogueCategoryId && product.categoryId !== selectedCatalogueCategoryId) continue;
      counts.catalogueCategory += 1;
      if (selectedSubcategoryId && product.subcategoryId !== selectedSubcategoryId) continue;
      counts.subcategory += 1;
      if (search && !cardText(product).includes(search)) continue;
      counts.search += 1;
      visibleProducts.push(product);
    }
    return { visibleProducts, counts };
  }, [products, search, selectedCategory, selectedDepartmentId, selectedCatalogueCategoryId, selectedSubcategoryId]);
  const groupKey: GroupKey = selectedCategory === "Groceries" ? "groceries"
    : selectedCategory === "Butchery" ? "butchery"
      : selectedCategory === "Drinks" ? "drinks"
        : selectedCategory.toLocaleLowerCase().startsWith("liquor") ? "liquor"
          : selectedCategory === "Hubbly" ? "hubbly"
            : selectedCategory === "Live Stock" ? "livestock"
              : selectedCategory === "Fresh from local markets" ? "markets"
                : selectedCategory === "Motor Care" ? "motor-care" : "all";
  const filterDefinitions = FILTERS[groupKey];
  const baseVisibleProducts = filterResult.visibleProducts;
  const visibleProducts = applyFilters(baseVisibleProducts, selectedFilters).filter((product) => {
    const price = product.priceCents / 100;
    return (!minimumPrice || price >= Number(minimumPrice))
      && (!maximumPrice || price <= Number(maximumPrice))
      && (!openSellersOnly || product.businessOpenNow);
  });
  const hasActiveFilters = Object.values(selectedFilters).some((values) => values.length > 0)
    || Boolean(minimumPrice || maximumPrice || openSellersOnly);

  const openFilterSheet = (section = "") => {
    setFilterSheetSection(section);
    setFilterSheetOpen(true);
  };

  const noMatchFilterLogKey = useRef("");
  useEffect(() => {
    if (loading || !selectedSubcategoryId || visibleProducts.length > 0) return;
    const diagnostic = {
      category: selectedCategory,
      departmentId: selectedDepartmentId || null,
      catalogueCategoryId: selectedCatalogueCategoryId || null,
      subcategoryId: selectedSubcategoryId,
      loadedProductCount: products.length,
      filterCounts: filterResult.counts,
    };
    const key = JSON.stringify(diagnostic);
    if (noMatchFilterLogKey.current === key) return;
    noMatchFilterLogKey.current = key;
    console.warn("[Shop Browse] No products matched the selected subcategory.", diagnostic);
  }, [
    filterResult.counts,
    loading,
    products.length,
    selectedCategory,
    selectedCatalogueCategoryId,
    selectedDepartmentId,
    selectedSubcategoryId,
    visibleProducts.length,
  ]);

  const visibleDepartments = useMemo(() => departments.filter((department) =>
    visibleProducts.some((product) => product.departmentId === department.id),
  ), [departments, visibleProducts]);
  const selectedDepartment = departments.find((department) => department.id === selectedDepartmentId) ?? null;
  const visibleCatalogueCategories = catalogueCategories.filter((category) =>
    category.department_id === selectedDepartmentId && visibleProducts.some((product) => product.categoryId === category.id));
  const selectedCatalogueCategory = catalogueCategories.find((category) => category.id === selectedCatalogueCategoryId) ?? null;
  const visibleCatalogueSubcategories = selectedCatalogueCategory
    ? catalogueSubcategories.filter((subcategory) => subcategory.category_id === selectedCatalogueCategory.id)
    : [];
  const departmentTiles = useMemo(() => {
    const categoryParents = new Map(catalogueCategories.map((category) => [category.id, category.department_id]));
    const subcategoryParents = new Map(catalogueSubcategories.map((subcategory) => [subcategory.id, subcategory.category_id]));
    const nodes: Node[] = visibleDepartments.map((department) => ({
      id: department.id,
      name: department.name,
      productCount: visibleProducts.filter((product) => product.departmentId === department.id).length,
      children: catalogueCategories.filter((category) => category.department_id === department.id).map((category) => ({
        id: category.id,
        name: category.name,
        productCount: visibleProducts.filter((product) => product.categoryId === category.id).length,
        children: catalogueSubcategories.filter((subcategory) => subcategory.category_id === category.id).map((subcategory) => ({
          id: subcategory.id,
          name: subcategory.name,
          productCount: visibleProducts.filter((product) => product.subcategoryId === subcategory.id).length,
          children: [],
        })),
      })),
    }));
    return browseChildren(nodes).map((node) => {
      const parentCategoryId = subcategoryParents.get(node.id);
      const departmentId = parentCategoryId
        ? categoryParents.get(parentCategoryId) ?? ""
        : categoryParents.get(node.id) ?? node.id;
      return {
        id: node.id,
        name: node.name,
        departmentId,
        categoryId: parentCategoryId ?? (categoryParents.has(node.id) ? node.id : null),
        typeId: parentCategoryId ? node.id : null,
      };
    });
  }, [catalogueCategories, catalogueSubcategories, visibleDepartments, visibleProducts]);
  const skippedDepartmentLevel = visibleDepartments.length === 1
    && departmentTiles.some((tile) => tile.categoryId !== null);
  const chooseDepartment = (tile: (typeof departmentTiles)[number]) => {
    setSelectedDepartmentId(tile.departmentId);
    setSelectedCatalogueCategoryId(tile.categoryId ?? "");
    setSelectedSubcategoryId(tile.typeId ?? "");
    setAllDepartmentsOpen(false);
    nav.set({ d: tile.departmentId, c: tile.categoryId, t: tile.typeId });
  };
  const renderDepartmentTile = (tile: (typeof departmentTiles)[number]) => (
    <button key={tile.id} type="button" className="cm-shop-department-tile" onClick={() => chooseDepartment(tile)}>
      <MarketCategoryIllustration name={tile.name} />
      <strong>{tile.name === "Electronics & Accessories" ? "Electronics" : tile.name}</strong>
    </button>
  );
  const popular = useMemo(() => visibleProducts.slice().sort((a, b) =>
    b.orderCount - a.orderCount || b.combinedStock - a.combinedStock || a.name.localeCompare(b.name),
  ).slice(0, maxCarouselItems), [visibleProducts]);
  const hasPopularityData = popular.some((product) => product.orderCount > 0);
  const availableGroups = useMemo(() => {
    const groups = new Set<string>();
    if (products.some((product) => product.combinedStock > 0) || freshListings.some((listing) => listing.stockQty > 0)
      || localMarketProductCards.length || poultryProductCards.length) groups.add("all");
    const definitions: [string, string][] = [
      ["groceries", "Groceries"], ["butchery", "Butchery"], ["drinks", "Drinks"],
      ["liquor", "Liquor (18+)"], ["hubbly", "Hubbly"], ["livestock", "Live Stock"],
      ["motor-care", "Motor Care"], ["electronics", "Electronics & Accessories"],
    ];
    for (const [key, label] of definitions) {
      if (products.some((product) => product.combinedStock > 0 && matchesShopCatalogueCategory(product, label))) groups.add(key);
    }
    if (products.some((product) => matchesShopCatalogueCategory(product, "Live Stock")) || poultryProductCards.length) groups.add("livestock");
    if (freshListings.some((listing) => listing.stockQty > 0) || localMarketProductCards.length) groups.add("markets");
    return [...groups];
  }, [freshListings, localMarketProductCards.length, products, poultryProductCards.length]);

  useEffect(() => {
    if (!loading) onAvailableGroups?.(availableGroups);
  }, [availableGroups, loading, onAvailableGroups]);

  const sections = useMemo<Section[]>(() => {
    if (selectedCategory !== "All items" || search) return [];
    const departmentSections = departments.flatMap((department) => {
      const departmentProducts = visibleProducts.filter((product) => product.departmentId === department.id);
      return departmentProducts.length
        ? [{ id: `department-${department.id}`, title: department.name, products: departmentProducts, variant: "standard" as const }]
        : [];
    });
    const uncategorizedProducts = visibleProducts.filter((product) => !product.departmentId);
    if (uncategorizedProducts.length) {
      departmentSections.push({ id: "department-other", title: "Other", products: uncategorizedProducts, variant: "standard" as const });
    }
    const productSections: Section[] = [
      { id: "popular", title: "Most bought items", subtitle: hasPopularityData ? "Top sellers from completed orders" : "Popular products from nearby shops", products: popular, variant: "standard" },
      ...departmentSections,
      { id: "all-products", title: "All products", subtitle: "Browse everything available in Shop", products: visibleProducts, variant: "standard" },
    ];
    return productSections.filter((section) => section.products.length > 0)
      .map((section) => ({
        ...section,
        products: section.id === "all-products" ? section.products : section.products.slice(0, maxCarouselItems),
      }));
  }, [departments, hasPopularityData, popular, visibleProducts, selectedCategory, search]);

  const marketResults = useMemo(() => freshListings.filter((listing) =>
    listing.stockQty > 0
      && (selectedCategory === "All items" || selectedCategory === "Fresh from local markets")
      && (!search || listingSearchText(listing).includes(search)),
  ), [freshListings, search, selectedCategory]);
  const showMarketBand = marketResults.length > 0 || localMarketProductCards.length > 0;

  const filteredGrid = useMemo(() => {
    const source = sectionGrid?.id === "fresh-market" ? marketResults : sectionGrid?.products ?? visibleProducts;
    return source.slice().sort((a, b) => {
      if (sort === "price_low") return a.priceCents - b.priceCents;
      if (sort === "price_high") return b.priceCents - a.priceCents;
      if (sort === "stock" && "combinedStock" in a && "combinedStock" in b) return b.combinedStock - a.combinedStock;
      if (sort === "stock" && "stockQty" in a && "stockQty" in b) return b.stockQty - a.stockQty;
      if (sort === "popular" && "orderCount" in a && "orderCount" in b) {
        return b.orderCount - a.orderCount || b.combinedStock - a.combinedStock;
      }
      if (sort === "nearest" && "distanceMeters" in a && "distanceMeters" in b) {
        return (a.distanceMeters ?? Number.POSITIVE_INFINITY) - (b.distanceMeters ?? Number.POSITIVE_INFINITY);
      }
      if ("combinedStock" in a && "combinedStock" in b) return b.combinedStock - a.combinedStock || a.name.localeCompare(b.name);
      if ("stockQty" in a && "stockQty" in b) return a.categoryName.localeCompare(b.categoryName) || a.priceCents - b.priceCents;
      return 0;
    });
  }, [marketResults, sectionGrid, sort, visibleProducts]);

  useEffect(() => {
    setVisibleCount(pageSize);
  }, [sectionGrid, selectedCategory, search, sort]);

  useEffect(() => {
    setSectionGrid(null);
  }, [selectedCategory, search]);

  useEffect(() => {
    if (!sectionGrid) return;
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setViewport({ top: window.scrollY, height: window.innerHeight, width: window.innerWidth }));
    };
    measure();
    window.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
    };
  }, [sectionGrid]);

  useEffect(() => {
    if (!sectionGrid || visibleCount >= filteredGrid.length || !loadMoreRef.current) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setVisibleCount((count) => Math.min(count + pageSize, filteredGrid.length));
    }, { rootMargin: "500px" });
    observer.observe(loadMoreRef.current);
    return () => observer.disconnect();
  }, [filteredGrid.length, sectionGrid, visibleCount]);

  const openGrid = (section: Section) => {
    setSectionGrid(section);
    setSort(section.id === "popular" ? "popular" : "nearest");
    window.setTimeout(() => gridRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 0);
  };
  const closeGrid = () => {
    setSectionGrid(null);
    setVisibleCount(pageSize);
  };
  const clearFilters = () => {
    setSelectedFilters({});
    setMinimumPrice("");
    setMaximumPrice("");
    setOpenSellersOnly(false);
    setSort("popular");
    nav.set(Object.fromEntries(Object.keys(nav.filters).map((key) => [`f_${key}`, null])), "replace");
  };
  const sortedCategoryProducts = visibleProducts.slice().sort((a, b) => {
    if (sort === "price_low") return a.priceCents - b.priceCents;
    if (sort === "price_high") return b.priceCents - a.priceCents;
    return b.orderCount - a.orderCount || b.combinedStock - a.combinedStock || a.name.localeCompare(b.name);
  });
  const renderFilterSheet = () => filterSheetOpen ? <div className="cm-shop-filter-backdrop" onMouseDown={(event) => {
    if (event.target === event.currentTarget) setFilterSheetOpen(false);
  }}>
    <section className="cm-shop-filter-sheet" role="dialog" aria-modal="true" aria-labelledby="cm-shop-filter-title">
      <header><h2 id="cm-shop-filter-title">Filter &amp; sort</h2><button type="button" onClick={() => setFilterSheetOpen(false)} aria-label="Close filters">×</button></header>
      <div className="cm-shop-filter-sheet-content">
        <fieldset id="filter-sort"><legend>Sort</legend>
          {[
            ["popular", "Recommended"],
            ["price_low", "Price low to high"],
            ["price_high", "Price high to low"],
          ].map(([value, label]) => <label key={value}>
            <input type="radio" name="shop-sort" checked={sort === value || (value === "popular" && sort === "nearest")} onChange={() => setSort(value as GridSort)} />
            <span>{label}</span>
          </label>)}
        </fieldset>
        <fieldset id="filter-price"><legend>Price range</legend>
          <div className="cm-shop-filter-price-range">
            <label>From (R)<input inputMode="decimal" type="number" min="0" value={minimumPrice} onChange={(event) => setMinimumPrice(event.target.value)} /></label>
            <label>To (R)<input inputMode="decimal" type="number" min="0" value={maximumPrice} onChange={(event) => setMaximumPrice(event.target.value)} /></label>
          </div>
        </fieldset>
        <label className="cm-shop-filter-open"><input type="checkbox" checked={openSellersOnly} onChange={(event) => setOpenSellersOnly(event.target.checked)} /><span>Open sellers only</span></label>
        {filterDefinitions.map((filter) => {
          const options = availableOptions(baseVisibleProducts, filter);
          if (!options.length) return null;
          const selected = selectedFilters[filter.key] ?? [];
          return <fieldset id={`filter-${filter.key}`} key={filter.key}><legend>{filter.label}</legend>
            {options.map((option) => <label key={option}>
              <input type="checkbox" checked={selected.includes(option)} onChange={() => {
                const nextValues = selected.includes(option)
                  ? selected.filter((value) => value !== option)
                  : [...selected, option];
                setSelectedFilters((current) => ({ ...current, [filter.key]: nextValues }));
                nav.set({ [`f_${filter.key}`]: nextValues.length ? nextValues.join(",") : null }, "replace");
              }} />
              <span>{option}</span>
            </label>)}
          </fieldset>;
        })}
      </div>
      <footer><button type="button" onClick={clearFilters}>Clear</button>
        <button type="button" onClick={() => setFilterSheetOpen(false)}>Show {visibleProducts.length} results</button></footer>
    </section>
  </div> : null;

  const renderTaxonomyNavigation = () => {
    if (selectedCategory === "All items") return null;
    if (selectedDepartment && (selectedCatalogueCategoryId || selectedDepartmentId)) {
      const categoryChips = selectedCatalogueCategory
        ? visibleCatalogueSubcategories.map((subcategory) => ({ id: subcategory.id, name: subcategory.name }))
        : visibleCatalogueCategories.map((category) => ({ id: category.id, name: category.name }));
      const activeChip = selectedCatalogueCategory ? selectedSubcategoryId : selectedCatalogueCategoryId;
      return <DepartmentHeader
        title={selectedCatalogueCategory?.name ?? selectedDepartment.name}
        categories={categoryChips}
        activeId={activeChip || null}
        onFilter={() => openFilterSheet()}
        onCategory={(id) => {
          if (selectedCatalogueCategory) {
            setSelectedSubcategoryId(id ?? "");
            nav.set({ t: id });
          } else {
            setSelectedCatalogueCategoryId(id ?? "");
            setSelectedSubcategoryId("");
            nav.set({ c: id, t: null });
          }
        }}
        onBack={() => {
          if (selectedSubcategoryId) {
            setSelectedSubcategoryId("");
            nav.set({ t: null });
          } else if (selectedCatalogueCategoryId && skippedDepartmentLevel) {
            setSelectedDepartmentId("");
            setSelectedCatalogueCategoryId("");
            nav.set({ d: null, c: null, t: null });
          } else if (selectedCatalogueCategoryId) {
            setSelectedCatalogueCategoryId("");
            nav.set({ c: null, t: null });
          } else {
            setSelectedDepartmentId("");
            nav.set({ d: null, c: null, t: null });
          }
        }}
      />;
    }
    return <>
      <header className="cm-shop-department-grid-heading">
        <h2>Departments</h2>
        {departmentTiles.length > 6 && <button type="button" onClick={() => setAllDepartmentsOpen(true)}>
          View all <span aria-hidden="true">({departmentTiles.length})</span>
        </button>}
      </header>
      <section className="cm-shop-department-grid" aria-label="Shop departments">
        {departmentTiles.slice(0, 6).map(renderDepartmentTile)}
      </section>
    </>;
  };

  const renderAllDepartmentsSheet = () => allDepartmentsOpen ? <div
    className="cm-shop-departments-backdrop"
    role="presentation"
    onMouseDown={(event) => {
      if (event.target === event.currentTarget) setAllDepartmentsOpen(false);
    }}
  >
    <section className="cm-shop-departments-sheet" role="dialog" aria-modal="true" aria-labelledby="cm-shop-departments-title">
      <header>
        <button type="button" aria-label="Close all departments" onClick={() => setAllDepartmentsOpen(false)}>←</button>
        <h2 id="cm-shop-departments-title">All departments</h2>
        <span>{departmentTiles.length}</span>
      </header>
      <p>Choose a department to browse</p>
      <div className="cm-shop-departments-sheet-grid">
        {departmentTiles.map(renderDepartmentTile)}
      </div>
    </section>
  </div> : null;

  const addProduct = useCallback((product: ShopProduct) => {
    cart.add({
      productId: product.menuProductId,
      vendorId: product.vendorId,
      vendorSlug: product.vendorSlug,
      vendorName: product.vendorName ?? "Shop",
      name: product.name,
      priceCents: product.priceCents,
      qty: 1,
      image: product.image,
      department: "shop",
      isButchery: product.isButchery,
      isAlcoholic: product.isAlcoholic === true
        || isAlcoholicShopText(`${product.name} ${product.departmentName ?? ""} ${product.categoryName ?? ""}`),
      scheduleWhenClosed: !product.businessOpenNow,
      scheduledReleaseAt: product.scheduledReleaseAt,
      estimatedDeliveryAt: product.estimatedDeliveryAt,
      optionIds: [],
      optionSnapshot: [],
    });
  }, [cart]);

  const addMarketListing = useCallback((listing: FreshListing) => {
    const perKg = listing.listingType === "single" && listing.unit === "per kg";
    cart.add({
      productId: listing.id,
      vendorId: "fresh-market",
      vendorSlug: "fresh-from-local-markets",
      vendorName: "Fresh from local markets",
      name: listing.categoryName,
      priceCents: perKg ? Math.round(listing.priceCents / 2) : listing.priceCents,
      qty: perKg ? Math.min(2, listing.stockQty) : 1,
      image: listing.image,
      department: "shop",
      isFreshMarketListing: true,
      freshMarketAmount: listing.amountLabel,
      freshMarketUnit: perKg ? "kg" : null,
      freshMarketQtyScale: perKg ? 0.5 : 1,
      freshMarketMaxQty: listing.stockQty,
      optionIds: [],
      optionSnapshot: [],
    });
  }, [cart]);

  const quantityFor = (productId: string) => cart.lines
    .filter((line) => line.productId === productId)
    .reduce((sum, line) => sum + line.qty, 0);
  const setQuantity = (productId: string, quantity: number, max: number, add: () => void) => {
    const line = cart.lines.find((item) => item.productId === productId);
    if (!line) {
      if (quantity > 0) add();
      return;
    }
    if (quantity < 1) cart.remove(line.lineKey);
    else cart.setQty(line.lineKey, Math.min(quantity, max, 50));
  };

  const categoryIsGardens = /gardens and local market|fresh from local markets/.test(normalized(selectedCategory))
    || /fresh produce|garden|plant/.test(normalized(selectedDepartment?.name ?? ""));
  const bestSellers = visibleProducts.slice().sort((a, b) =>
    b.orderCount - a.orderCount || b.combinedStock - a.combinedStock || a.name.localeCompare(b.name),
  ).slice(0, 10);

  const gridItems = filteredGrid.slice(0, visibleCount);
  const cols = density === "list" ? 1 : density === "compact" ? (viewport.width < 640 ? 4 : 8) : (viewport.width < 640 ? 2 : 6);
  const gridTop = gridRef.current
    ? gridRef.current.getBoundingClientRect().top + window.scrollY
    : 0;
  const rowHeight = density === "list" ? 96 : density === "compact" ? 150 : 330;
  const rowCount = Math.ceil(gridItems.length / cols);
  const firstRow = Math.min(rowCount, Math.max(0, Math.floor((viewport.top - gridTop) / rowHeight) - 2));
  const lastRow = Math.max(firstRow, Math.min(rowCount, Math.ceil((viewport.top + viewport.height - gridTop) / rowHeight) + 2));
  const firstIndex = firstRow * cols;
  const lastIndex = Math.min(gridItems.length, lastRow * cols);
  const virtualItems = gridItems.slice(firstIndex, lastIndex);
  const featureProduct = sectionGrid?.products.find((product) => product.featured);

  // Keep these as render helpers so cart updates do not remount scroll-snap rails.
  const renderProductCard = ({ product, variant }: { product: ShopProduct; variant: Density | "hero" | "electronics" }) => {
    const quantity = quantityFor(product.menuProductId);
    const productName = displayProductName(product.name);
    const stock = product.combinedStock;
    const maxQuantity = Math.min(50, product.selectedVendorStock);
    const canSchedule = !product.businessOpenNow && Boolean(product.scheduledReleaseAt && product.estimatedDeliveryAt);
    return <article
      className={`cm-shop-redesign-card cm-shop-redesign-card--${variant}`}
      key={product.id}
      data-market-listing-view=""
      data-market-listing-tap=""
      data-market-listing-type="product"
      data-market-listing-id={product.menuProductId}
    >
      <div className="cm-shop-redesign-media">
        {product.image
          ? <Image src={product.image} alt={productName} fill sizes="(max-width: 639px) 42vw, 220px" unoptimized loading="lazy" decoding="async" />
          : <span className="cm-shop-product-image-placeholder" aria-hidden="true">🛍</span>}
        {product.sponsored && <span className="cm-shop-sponsored">Sponsored</span>}
        {(variant === "standard" || variant === "electronics") && (quantity > 0
          ? <div className="cm-shop-redesign-stepper">
            <button type="button" aria-label={`Remove one ${productName}`} onClick={() => setQuantity(product.menuProductId, quantity - 1, maxQuantity, () => addProduct(product))}>−</button>
            <span>{quantity}</span>
            <button type="button" aria-label={`Add one ${productName}`} disabled={quantity >= maxQuantity} onClick={() => setQuantity(product.menuProductId, quantity + 1, maxQuantity, () => addProduct(product))}>+</button>
          </div>
          : <button className={`cm-shop-redesign-add${canSchedule ? " cm-shop-redesign-add--schedule" : ""}`} type="button" aria-label={`${canSchedule ? "Schedule" : "Add"} ${productName}`} disabled={!product.availableNow && !canSchedule} onClick={() => addProduct(product)}>
            {canSchedule
              ? "Schedule"
              : <Image src="/assets/icons-more/plus.png" alt="" width={24} height={24} unoptimized />}
          </button>)}
        {variant === "compact" && <>
          <span className="cm-shop-compact-price">{zar(product.priceCents)}</span>
          {stock <= 10 && <i className="cm-shop-low-stock-dot" aria-label="Low stock" />}
          {quantity > 0
            ? <div className="cm-shop-compact-stepper" role="group" aria-label={`Quantity of ${productName}`}>
              <button type="button" aria-label={`Remove one ${productName}`} onClick={() => setQuantity(product.menuProductId, quantity - 1, maxQuantity, () => addProduct(product))}>−</button>
              <span aria-live="polite">{quantity}</span>
              <button type="button" aria-label={`Add one ${productName}`} disabled={quantity >= maxQuantity} onClick={() => setQuantity(product.menuProductId, quantity + 1, maxQuantity, () => addProduct(product))}>+</button>
            </div>
            : <button className={`cm-shop-compact-add${canSchedule ? " cm-shop-compact-add--schedule" : ""}`} type="button" aria-label={`${canSchedule ? "Schedule" : "Add"} ${productName}`} disabled={(!product.availableNow && !canSchedule) || maxQuantity === 0} onClick={() => addProduct(product)}>{canSchedule ? "Schedule" : "+"}</button>}
        </>}
      </div>
      {variant === "list" && <div className="cm-shop-redesign-list-action">
        {quantity > 0
          ? <div className="cm-shop-redesign-stepper" role="group" aria-label={`Quantity of ${productName}`}>
            <button type="button" aria-label={`Remove one ${productName}`} onClick={() => setQuantity(product.menuProductId, quantity - 1, maxQuantity, () => addProduct(product))}>−</button>
            <span aria-live="polite">{quantity}</span>
            <button type="button" aria-label={`Add one ${productName}`} disabled={quantity >= maxQuantity} onClick={() => setQuantity(product.menuProductId, quantity + 1, maxQuantity, () => addProduct(product))}>+</button>
          </div>
          : <button className={`cm-shop-redesign-add cm-shop-redesign-list-add${canSchedule ? " cm-shop-redesign-add--schedule" : ""}`} type="button" aria-label={`${canSchedule ? "Schedule" : "Add"} ${productName}`} disabled={!product.availableNow && !canSchedule} onClick={() => addProduct(product)}>
            {canSchedule
              ? "Schedule"
              : <Image src="/assets/icons-more/plus.png" alt="" width={24} height={24} unoptimized />}
          </button>}
      </div>}
      {variant !== "compact" && <div className="cm-shop-redesign-copy">
        <strong title={productName}>{productName}</strong>
        <small>{product.sizeLabel ?? "Standard"}</small>
        <b>{zar(product.priceCents)}</b>
        {product.barcode && product.attributes?.barcodeSource === "open-products-facts"
          && <a className="cm-electronics-attribution" href={`https://world.openproductsfacts.org/product/${encodeURIComponent(product.barcode)}`} target="_blank" rel="noreferrer">
            Product data: Open Products Facts (ODbL)
          </a>}
        {product.barcode && product.attributes?.barcodeSource === "open-food-facts"
          && <a className="cm-electronics-attribution" href={`https://world.openfoodfacts.org/product/${encodeURIComponent(product.barcode)}`} target="_blank" rel="noreferrer">
            Product data: Open Food Facts (ODbL)
          </a>}
        {product.vendorName && variant === "electronics" && <span className="cm-electronics-seller-badge">{product.vendorName}</span>}
        {product.stockTracked !== false && stock > 0 && <span className={stock <= 10 ? "cm-shop-redesign-stock is-low" : "cm-shop-redesign-stock"}>
          {stock > 10 ? `${stock} in stock` : `Only ${stock} left`}
        </span>}
      </div>}
      {variant === "hero" && <button className="cm-shop-hero-action" type="button" onClick={() => openGrid({
        id: "popular", title: "Popular near you", products: popular, variant: "hero",
      })}>
        <span>Popular near you</span><strong>{productName}</strong><small>Explore this popular collection</small>
      </button>}
    </article>;
  };

  const electronicsDepartment = departments.find((department) => department.name === "Electronics & Accessories");
  const electronicsCategories = ELECTRONICS_ACCESSORY_GROUPS.map((group) => ({
    ...group,
    category: catalogueCategories.find((category) => category.department_id === electronicsDepartment?.id && category.slug === group.slug),
  }));
  const electronicsListings = products.filter((product) =>
    product.departmentId === electronicsDepartment?.id
      && product.combinedStock > 0
      && (!search || cardText(product).includes(search)),
  );
  const electronicsBrands = [...new Set(electronicsListings
    .map((product) => product.brand ?? product.attributes?.brand)
    .filter((brand): brand is string => typeof brand === "string" && Boolean(brand.trim())))].sort();
  const electronicsAvailableTypes = [...new Set(electronicsListings
    .map((product) => product.subcategoryName)
    .filter((type): type is string => Boolean(type)))];
  const electronicsTypeOptions = ELECTRONICS_ACCESSORY_GROUPS
    .filter((group) => !electronicsGroupId || electronicsCategories.find((entry) => entry.category?.id === electronicsGroupId)?.slug === group.slug)
    .flatMap((group) => group.productTypes)
    .filter((type) => electronicsAvailableTypes.includes(type));
  const electronicsPrices = electronicsListings.map((product) => product.priceCents);
  const electronicsMinPrice = electronicsPrices.reduce((minimum, price) => Math.min(minimum, price), Number.POSITIVE_INFINITY);
  const electronicsMaxPrice = electronicsPrices.reduce((maximum, price) => Math.max(maximum, price), 0);
  const resolvedElectronicsMinPrice = Number.isFinite(electronicsMinPrice) ? electronicsMinPrice : 0;
  const electronicsFiltered = electronicsListings.filter((product) => {
    if (electronicsGroupId && product.categoryId !== electronicsGroupId) return false;
    const productType = product.subcategoryName ?? "";
    if (electronicsSelectedTypes.length && !electronicsSelectedTypes.includes(productType)) return false;
    const brand = product.brand ?? product.attributes?.brand;
    if (electronicsSelectedBrands.length && (typeof brand !== "string" || !electronicsSelectedBrands.includes(brand))) return false;
    if (electronicsPriceRange && (product.priceCents < electronicsPriceRange[0] || product.priceCents > electronicsPriceRange[1])) return false;
    return true;
  });

  useEffect(() => {
    if (selectedCategory !== "Electronics & Accessories") {
      setElectronicsFilterOpen(false);
      setElectronicsGroupId("");
      setElectronicsSelectedTypes([]);
      setElectronicsSelectedBrands([]);
      setElectronicsPriceRange(null);
      return;
    }
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setElectronicsFilterOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [selectedCategory]);

  const renderElectronicsView = () => {
    const toggleSelection = (items: string[], value: string, update: (next: string[]) => void) => {
      update(items.includes(value) ? items.filter((item) => item !== value) : [...items, value]);
    };
    const renderProduct = (product: ShopProduct) => renderProductCard({ product, variant: "electronics" });
    const clearElectronicsFilters = () => {
      setElectronicsSelectedTypes([]);
      setElectronicsSelectedBrands([]);
      setElectronicsPriceRange(null);
    };
    return <section className="cm-electronics-view" aria-label="Electronics">
      <header className="cm-electronics-header">
        <button type="button" onClick={() => onBackToBrowse?.()} aria-label="Back to Shop">←</button>
        <div><h1>Electronics</h1><p>Browse tech essentials from local shops.</p></div>
        <button type="button" className="cm-electronics-filter-button" onClick={() => setElectronicsFilterOpen(true)}>Filter</button>
      </header>
      <div className="cm-electronics-content">
        <section className="cm-electronics-groups" aria-label="Electronics categories">
          {electronicsCategories.map(({ slug, name, category }) => (
            <button
              type="button"
              key={slug}
              className={`cm-electronics-group-card${electronicsGroupId === category?.id ? " is-active" : ""}`}
              aria-pressed={electronicsGroupId === category?.id}
              onClick={() => {
                setElectronicsGroupId(electronicsGroupId === category?.id ? "" : category?.id ?? "");
                setElectronicsSelectedTypes([]);
              }}
            >
              <strong>{name}</strong>
            </button>
          ))}
        </section>
        {electronicsGroupId ? <section className="cm-electronics-results" aria-live="polite">
          <header className="cm-electronics-section-heading">
            <h2>{electronicsCategories.find((group) => group.category?.id === electronicsGroupId)?.name}</h2>
            <button type="button" onClick={() => setElectronicsGroupId("")}>Show all groups</button>
          </header>
          {electronicsFiltered.length
            ? <div className="cm-electronics-product-grid">{electronicsFiltered.map(renderProduct)}</div>
            : <p className="cm-shop-catalogue-status">No products match this category and filter selection.</p>}
        </section> : <div className="cm-electronics-sections">
          {electronicsCategories.map(({ slug, name, category }) => {
            const groupProducts = electronicsFiltered
              .filter((product) => product.categoryId === category?.id)
              .slice(0, 10);
            return <section className="cm-electronics-group-section" key={slug} aria-label={name}>
              <header className="cm-electronics-section-heading">
                <h2>{name}</h2>
                <button type="button" onClick={() => {
                  setElectronicsGroupId(category?.id ?? "");
                  setElectronicsSelectedTypes([]);
                }}>See all</button>
              </header>
              {groupProducts.length
                ? <div className="cm-electronics-section-products">{groupProducts.map(renderProduct)}</div>
                : <p className="cm-electronics-empty">No listings yet.</p>}
            </section>;
          })}
        </div>}
        {!electronicsListings.length && <p className="cm-shop-catalogue-status">No Electronics &amp; Accessories listings are available right now.</p>}
      </div>
      {electronicsFilterOpen && <div className="cm-electronics-filter-backdrop" onMouseDown={(event) => {
        if (event.target === event.currentTarget) setElectronicsFilterOpen(false);
      }}>
        <section className="cm-electronics-filter-sheet" role="dialog" aria-modal="true" aria-labelledby="cm-electronics-filter-title">
          <header><h2 id="cm-electronics-filter-title">Filter products</h2><button type="button" onClick={() => setElectronicsFilterOpen(false)} aria-label="Close filters">×</button></header>
          <div className="cm-electronics-filter-content">
            <fieldset><legend>Product Type</legend>
              {electronicsTypeOptions.length
                ? electronicsTypeOptions.map((type) => <label key={type}>
                  <input type="checkbox" checked={electronicsSelectedTypes.includes(type)} onChange={() => toggleSelection(electronicsSelectedTypes, type, setElectronicsSelectedTypes)} />
                  <span>{type}</span>
                </label>)
                : <p>No product types are currently listed.</p>}
            </fieldset>
            <fieldset><legend>Brand</legend>
              {electronicsBrands.length
                ? electronicsBrands.map((brand) => <label key={brand}>
                  <input type="checkbox" checked={electronicsSelectedBrands.includes(brand)} onChange={() => toggleSelection(electronicsSelectedBrands, brand, setElectronicsSelectedBrands)} />
                  <span>{brand}</span>
                </label>)
                : <p>No brands are currently listed.</p>}
            </fieldset>
            <fieldset><legend>Price range</legend>
              <div className="cm-electronics-price-labels">
                <span>{zar(electronicsPriceRange?.[0] ?? resolvedElectronicsMinPrice)}</span>
                <span>{zar(electronicsPriceRange?.[1] ?? electronicsMaxPrice)}</span>
              </div>
              <div className="cm-electronics-range">
                  <input aria-label="Minimum price" type="range" min={resolvedElectronicsMinPrice} max={Math.max(resolvedElectronicsMinPrice, electronicsMaxPrice)} step="100" value={electronicsPriceRange?.[0] ?? resolvedElectronicsMinPrice} onChange={(event) => {
                  const low = Math.min(Number(event.target.value), electronicsPriceRange?.[1] ?? electronicsMaxPrice);
                  setElectronicsPriceRange([low, electronicsPriceRange?.[1] ?? electronicsMaxPrice]);
                }} />
                  <input aria-label="Maximum price" type="range" min={resolvedElectronicsMinPrice} max={Math.max(resolvedElectronicsMinPrice, electronicsMaxPrice)} step="100" value={electronicsPriceRange?.[1] ?? electronicsMaxPrice} onChange={(event) => {
                    const high = Math.max(Number(event.target.value), electronicsPriceRange?.[0] ?? resolvedElectronicsMinPrice);
                    setElectronicsPriceRange([electronicsPriceRange?.[0] ?? resolvedElectronicsMinPrice, high]);
                }} />
              </div>
              <p>Prices range from {zar(resolvedElectronicsMinPrice)} to {zar(electronicsMaxPrice)}.</p>
            </fieldset>
          </div>
          <footer>
            <button type="button" onClick={clearElectronicsFilters}>Clear</button>
            <button type="button" onClick={() => setElectronicsFilterOpen(false)}>Show {electronicsFiltered.length} results</button>
          </footer>
        </section>
      </div>}
    </section>;
  };

  const renderFreshMarketCard = ({ listing, compact = false }: { listing: FreshListing; compact?: boolean }) => {
    const perKg = listing.listingType === "single" && listing.unit === "per kg";
    const quantity = quantityFor(listing.id);
    const line = cart.lines.find((item) => item.productId === listing.id);
    const maximum = Math.min(50, listing.stockQty);
    return <article key={`fresh-market-${listing.id}`} className={`cm-fresh-market-card${compact ? " is-compact" : ""}`}>
      <div className="cm-fresh-market-image">
        <Image src={listing.image} alt={`${listing.categoryName}, ${listing.amountLabel}`} fill sizes="(max-width: 639px) 42vw, 200px" unoptimized loading="lazy" decoding="async" />
        {listing.stockQty <= 10 && <i className="cm-shop-low-stock-dot" aria-label="Low stock" />}
        {quantity > 0
          ? <div className="cm-shop-redesign-stepper">
            <button type="button" aria-label={`Remove one ${listing.categoryName}`} onClick={() => setQuantity(listing.id, quantity - 1, maximum, () => addMarketListing(listing))}>−</button>
            <span>{perKg ? `${(quantity * 0.5).toFixed(1)} kg` : quantity}</span>
            <button type="button" aria-label={`Add one ${listing.categoryName}`} disabled={quantity >= maximum} onClick={() => setQuantity(listing.id, quantity + 1, maximum, () => addMarketListing(listing))}>+</button>
          </div>
          : <button className="cm-shop-redesign-add" type="button" aria-label={`Add ${listing.categoryName}`} onClick={() => addMarketListing(listing)}>
            <Image src="/assets/icons-more/plus.png" alt="" width={24} height={24} unoptimized />
          </button>}
      </div>
      <div className="cm-shop-redesign-copy">
        <strong>{listing.categoryName}</strong>
        <small>{listing.amountLabel}</small>
        {listing.packingLabel && <small>{listing.packingLabel}</small>}
        <b>{zar(listing.priceCents)}{perKg ? " / kg" : ""}</b>
        {listing.weightNote && <small className="cm-fresh-market-weight-note">{listing.weightNote}</small>}
        {listing.stockQty > 0 && <span className={listing.stockQty <= 10 ? "cm-shop-redesign-stock is-low" : "cm-shop-redesign-stock"}>
          {perKg
            ? `${(listing.stockQty * 0.5).toFixed(1)} kg available`
            : listing.stockQty > 10 ? `${listing.stockQty} available` : `Only ${listing.stockQty} left`}
        </span>}
      </div>
      {line?.freshMarketAmount && <span className="sr-only">Added to cart</span>}
    </article>;
  };

  const scrollCarousel = (rail: HTMLDivElement | null, direction: -1 | 1) => {
    if (rail) rail.scrollBy({ left: direction * Math.max(240, rail.clientWidth * 0.8), behavior: "smooth" });
  };

  const renderCarousel = (section: Section) => {
    if (!section.products.length) return null;
    const threeUp = section.id === "groceries" || section.id === "drinks" || section.id === "liquor" || section.id === "all-products";
    return <section className={`cm-shop-redesign-section cm-shop-section--${section.variant}${section.id === "quick-grab" ? " cm-shop-section--quick-grab" : ""}${threeUp ? " cm-shop-section--three-up" : ""}`} aria-label={section.title}>
      <header className="cm-shop-redesign-section-heading">
        <div><h2>{section.title}</h2>{section.subtitle && <p>{section.subtitle}</p>}</div>
        <button type="button" onClick={() => openGrid(section)}>See all</button>
      </header>
      <button className="cm-shop-carousel-arrow cm-shop-carousel-arrow--left" type="button" aria-label={`Scroll ${section.title} left`} onClick={(event) => scrollCarousel(event.currentTarget.parentElement?.querySelector<HTMLDivElement>(".cm-shop-redesign-carousel") ?? null, -1)}>‹</button>
      <div className={`cm-shop-redesign-carousel cm-shop-redesign-carousel--${section.variant}${section.id === "popular" ? " cm-shop-redesign-carousel--most-bought" : ""}`} aria-label={`${section.title} products`} tabIndex={0} onKeyDown={(event) => {
        if (event.key === "ArrowRight") { event.preventDefault(); scrollCarousel(event.currentTarget, 1); }
        if (event.key === "ArrowLeft") { event.preventDefault(); scrollCarousel(event.currentTarget, -1); }
      }}>
        {section.products.slice(0, maxCarouselItems).map((product) => renderProductCard({ product, variant: section.variant === "hero" ? "hero" : section.variant }))}
      </div>
      <button className="cm-shop-carousel-arrow cm-shop-carousel-arrow--right" type="button" aria-label={`Scroll ${section.title} right`} onClick={(event) => scrollCarousel(event.currentTarget.parentElement?.querySelector<HTMLDivElement>(".cm-shop-redesign-carousel") ?? null, 1)}>›</button>
    </section>;
  };

  const renderPoultryBand = () => {
    if (!poultryProductCards.length) return null;
    return <section className="cm-fresh-poultry-band" aria-label="Fresh Poultry">
      <header className="cm-shop-redesign-section-heading">
        <div><h2>Fresh Poultry</h2><p>Live chickens from nearby sellers.</p></div>
        <span>{poultryProductCards.length} listings</span>
      </header>
      <div className="cm-dish-rail cm-live-stock-rail" aria-label="Fresh poultry listings">
        {poultryProductCards.slice(0, 20)}
      </div>
    </section>;
  };

  const renderFreshMarketBand = (asGrid = false) => {
    if (!showMarketBand && selectedCategory !== "Fresh from local markets") return null;
    const section: Section = { id: "fresh-market", title: "Fresh from local markets", subtitle: "Fresh produce from local markets near you. Choose the pack and price that suits you.", products: [], variant: "standard" };
    return <section className="cm-fresh-market-band" aria-label="Fresh from local markets">
      <header className="cm-shop-redesign-section-heading">
        <div><h2>Fresh from local markets</h2><p>Fresh produce from local markets near you. Choose the pack and price that suits you.</p></div>
        {marketResults.length > freshMarketPageSize && <button type="button" onClick={() => openGrid({ ...section, products: [] })}>See all</button>}
      </header>
      {localMarketProductCards.length > 0 && <div className="cm-dish-rail cm-local-market-rail" aria-label="Local market menu listings">
        {localMarketProductCards.slice(0, freshMarketPageSize)}
        {localMarketProductCards.length > freshMarketPageSize && <Link className="cm-local-market-view-all" href="/browse?category=local-markets&service=local-markets">
          <span>Explore all</span>
          <small>{localMarketProductCards.length} produce listings</small>
          <span aria-hidden="true">→</span>
        </Link>}
      </div>}
      {marketResults.length > 0 && (asGrid
        ? <div className="cm-fresh-market-grid">{marketResults.map((listing) => renderFreshMarketCard({ listing }))}</div>
        : <div className="cm-fresh-market-carousel-wrap">
          <button className="cm-shop-carousel-arrow cm-shop-carousel-arrow--left" type="button" aria-label="Scroll fresh produce left" onClick={(event) => scrollCarousel(event.currentTarget.parentElement?.querySelector<HTMLDivElement>(".cm-fresh-market-carousel") ?? null, -1)}>‹</button>
          <div className="cm-fresh-market-carousel" aria-label="Fresh market produce" tabIndex={0} onKeyDown={(event) => {
            if (event.key === "ArrowRight") { event.preventDefault(); scrollCarousel(event.currentTarget, 1); }
            if (event.key === "ArrowLeft") { event.preventDefault(); scrollCarousel(event.currentTarget, -1); }
          }}>
            {marketResults.slice(0, freshMarketPageSize).map((listing) => renderFreshMarketCard({ listing }))}
          </div>
          <button className="cm-shop-carousel-arrow cm-shop-carousel-arrow--right" type="button" aria-label="Scroll fresh produce right" onClick={(event) => scrollCarousel(event.currentTarget.parentElement?.querySelector<HTMLDivElement>(".cm-fresh-market-carousel") ?? null, 1)}>›</button>
        </div>)}
      {!localMarketProductCards.length && !marketResults.length && <p
        className="cm-shop-catalogue-status"
        role={freshMarketError ? "alert" : "status"}
      >
        {freshMarketError
          ? `Fresh market listings could not load: ${freshMarketError}`
          : "No active fresh market listings are available right now. Sellers need to publish an approved listing with available stock."}
      </p>}
    </section>;
  };

  const renderSearchResults = () => {
    const listingResults = marketResults;
    return <section className="cm-shop-search-results">
      <h2>Search results</h2>
      {!visibleProducts.length && !listingResults.length
        ? <p className="cm-shop-catalogue-status">No items match. Try another search or clear the search field.</p>
        : <div className="cm-shop-search-list">
          {visibleProducts.map((product) => renderProductCard({ product, variant: "list" }))}
          {listingResults.map((listing) => renderFreshMarketCard({ listing }))}
        </div>}
    </section>;
  };

  if (loading) return <div className="cm-shop-catalogue-content" aria-busy="true">
    {Array.from({ length: 4 }, (_, index) => <section className="cm-shop-redesign-section" key={index}>
      <div className="cm-shop-redesign-section-heading"><span className="cm-shop-skeleton cm-shop-skeleton-heading" /></div>
      <div className="cm-shop-redesign-carousel">{Array.from({ length: 4 }, (_, card) => <div className="cm-shop-skeleton-card" key={card}><span className="cm-shop-skeleton" /><i className="cm-shop-skeleton" /><i className="cm-shop-skeleton" /></div>)}</div>
    </section>)}
  </div>;
  if (loadError) return <div className="cm-shop-catalogue-status" role="alert">{loadError}</div>;

  if (selectedCategory === "Electronics & Accessories") return renderElectronicsView();

  if (sectionGrid) {
    return <>{renderFilterSheet()}{renderTaxonomyNavigation()}<main className="cm-shop-section-grid-view" ref={gridRef} aria-label={`${sectionGrid.title} products`}>
      <header className="cm-shop-grid-title">
        <button type="button" onClick={closeGrid} aria-label="Back to Shop sections">← Back to Shop</button>
        <h1>{sectionGrid.title}</h1>
      </header>
      <div className="cm-shop-grid-toolbar">
        <div className="cm-shop-grid-toolbar-view">
          <span className="cm-shop-grid-toolbar-caption">View</span>
          <div className="cm-shop-density-toggle" role="group" aria-label="Product density">
            {(["standard", "compact", "list"] as const).map((value) => <button key={value} type="button" aria-pressed={density === value} className={density === value ? "is-active" : ""} onClick={() => setDensity(value)}>{value === "standard" ? "Standard" : value === "compact" ? "Compact" : "List"}</button>)}
          </div>
        </div>
        <label className="cm-shop-grid-sort"><span>Sort by</span>
          <select aria-label="Sort products" value={sort} onChange={(event) => setSort(event.target.value as GridSort)}>
            {sectionGrid.id === "popular" && <option value="popular">Most bought</option>}
            <option value="nearest">Nearest</option><option value="price_low">Price: low to high</option>
            <option value="price_high">Price: high to low</option><option value="stock">Most in stock</option>
          </select>
        </label>
      </div>
      {!filteredGrid.length ? <section className="cm-shop-catalogue-status">
        <p>No products are available in this section.</p>
      </section> : <div className={`cm-shop-virtual-grid is-${density}`} style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        <div aria-hidden="true" style={{ gridColumn: "1 / -1", height: firstRow * rowHeight }} />
        {virtualItems.map((item, index) => {
          const absoluteIndex = firstIndex + index;
          const isFeature = "combinedStock" in item && item.id === featureProduct?.id && absoluteIndex % 12 === 11;
          return <div className={`${isFeature ? "is-featured " : ""}cm-shop-grid-cell`} key={item.id}>
            {"stockQty" in item
              ? renderFreshMarketCard({ listing: item })
              : renderProductCard({ product: item, variant: isFeature ? "hero" : density })}
          </div>;
        })}
        <div aria-hidden="true" style={{ gridColumn: "1 / -1", height: Math.max(0, (rowCount - lastRow) * rowHeight) }} />
      </div>}
      {visibleCount < filteredGrid.length && <div ref={loadMoreRef} className="cm-shop-grid-loading" role="status">Loading more products…</div>}
    </main></>;
  }

  if (search) return <div className="cm-shop-catalogue-content">{renderFilterSheet()}{renderTaxonomyNavigation()}{renderSearchResults()}</div>;

  if (selectedCategory !== "All items" && !selectedDepartmentId) return <div className="cm-shop-catalogue-content cm-shop-group-view">
    {renderFilterSheet()}
    {renderAllDepartmentsSheet()}
    {renderTaxonomyNavigation()}
    <button type="button" className="cm-shop-filter-trigger" onClick={() => openFilterSheet()}>
      Filter &amp; sort
    </button>
    {hasActiveFilters && !visibleProducts.length && <section className="cm-shop-catalogue-status"><p>No matches</p><button type="button" onClick={clearFilters}>Clear filters</button></section>}
    {groupKey === "livestock" && renderPoultryBand()}
    {groupKey === "markets" && renderFreshMarketBand(true)}
    {groupKey === "butchery"
      ? <section className="cm-shop-department-products" aria-label="Butchery listings">
        <header className="cm-shop-redesign-section-heading">
          <div><h2>Butchery listings</h2><p>Available cuts and products from nearby butchers.</p></div>
          <span>{visibleProducts.length} listings</span>
        </header>
        {visibleProducts.length
          ? <div className="cm-shop-category-grid">{visibleProducts.map((product) => renderProductCard({ product, variant: "standard" }))}</div>
          : <p className="cm-shop-catalogue-status" role="status">
            {hasActiveFilters ? "No butchery listings match these filters." : "No active butchery listings are available near you right now."}
          </p>}
      </section>
      : groupKey !== "markets" && renderCarousel({ id: "best-sellers", title: "Best sellers", subtitle: "Popular items in this section", products: bestSellers, variant: "standard" })}
    {groupKey !== "markets" && groupKey !== "butchery" && !bestSellers.length && !departmentTiles.length && !poultryProductCards.length && !showMarketBand
      && <p className="cm-shop-catalogue-status">No products are available in this section.</p>}
  </div>;

  if (selectedDepartmentId) return <div className="cm-shop-catalogue-content cm-shop-category-view">
    {renderFilterSheet()}
    {renderTaxonomyNavigation()}
    <div className="cm-shop-filter-result-bar">
      <span>{visibleProducts.length} results</span>
      <button type="button" onClick={() => openFilterSheet()}>Filter &amp; sort</button>
    </div>
    {categoryIsGardens && renderFreshMarketBand(true)}
    {!visibleProducts.length
      ? <section className="cm-shop-catalogue-status"><p>No matches</p><button type="button" onClick={clearFilters}>Clear filters</button></section>
      : <div className="cm-shop-category-grid cm-shop-department-products">
        {sortedCategoryProducts.map((product) => renderProductCard({ product, variant: "standard" }))}
      </div>}
  </div>;

  return <div className="cm-shop-catalogue-content">
    {renderFilterSheet()}
    {renderTaxonomyNavigation()}
    {renderPoultryBand()}
    {showMarketBand && renderFreshMarketBand()}
    {sections.map((section) => <div key={section.id}>{renderCarousel(section)}</div>)}
    {hasActiveFilters && !visibleProducts.length && <section className="cm-shop-catalogue-status"><p>No matches</p><button type="button" onClick={clearFilters}>Clear filters</button></section>}
    {!sections.length && visibleProducts.length > 0 && <section className="cm-shop-category-grid" aria-label="All Shop products">
      {visibleProducts.map((product) => renderProductCard({ product, variant: "standard" }))}
    </section>}
    {!sections.length && !visibleProducts.length && !showMarketBand && <section className="cm-shop-catalogue-status">
      <p>No products are available in your area yet.</p>
    </section>}
    <footer className="cm-shop-redesign-footer">Fresh picks from local shops and markets.</footer>
  </div>;
}
