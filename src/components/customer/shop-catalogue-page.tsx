"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useCart } from "./cart-store";
import { zar } from "@/lib/money";
import { matchesShopCatalogueCategory } from "@/lib/shop-catalogue-category";
import { displayProductName } from "@/lib/product-display";
import { MarketCategoryIllustration } from "@/components/category-icon";

type ShopProduct = {
  id: string;
  name: string;
  brand: string | null;
  sizeLabel: string | null;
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
  menuProductId: string;
  sponsored?: boolean;
  featured?: boolean;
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
type CatalogueCategory = { id: string; department_id: string; name: string; sort_order: number };
type CatalogueSubcategory = { id: string; category_id: string; name: string; sort_order: number };
type Density = "standard" | "compact" | "list";
type GridSort = "nearest" | "popular" | "price_low" | "price_high" | "stock";
type Section = { id: string; title: string; subtitle?: string; products: ShopProduct[]; variant: "hero" | "standard" | "compact" };

const maxCarouselItems = 15;
const pageSize = 24;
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
  onSelectedCategory,
  localMarketProductCards = [],
  poultryProductCards = [],
}: {
  selectedCategory: string;
  searchQuery: string;
  onSelectedCategory: (category: string) => void;
  localMarketProductCards?: ReactNode[];
  poultryProductCards?: ReactNode[];
}) {
  const cart = useCart();
  const [products, setProducts] = useState<ShopProduct[]>([]);
  const [departments, setDepartments] = useState<CatalogueDepartment[]>([]);
  const [catalogueCategories, setCatalogueCategories] = useState<CatalogueCategory[]>([]);
  const [catalogueSubcategories, setCatalogueSubcategories] = useState<CatalogueSubcategory[]>([]);
  const [selectedDepartmentId, setSelectedDepartmentId] = useState("");
  const [selectedCatalogueCategoryId, setSelectedCatalogueCategoryId] = useState("");
  const [selectedSubcategoryId, setSelectedSubcategoryId] = useState("");
  const [freshListings, setFreshListings] = useState<FreshListing[]>([]);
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
        const response = await fetch(`/api/shop/catalogue?page=${page}&pageSize=500`);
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
      fetch(`/api/fresh-market/listings${savedLocation}`, { cache: "no-store" }),
    ]).then(async ([catalogueResult, marketResult]) => {
      if (catalogueResult.status === "rejected") throw catalogueResult.reason;
      if (!active) return;
      setProducts(catalogueResult.value.allProducts);
      setDepartments(catalogueResult.value.hierarchy?.departments ?? []);
      setCatalogueCategories(catalogueResult.value.hierarchy?.categories ?? []);
      setCatalogueSubcategories(catalogueResult.value.hierarchy?.subcategories ?? []);
      try {
        if (marketResult.status === "rejected") throw marketResult.reason;
        const marketResponse = marketResult.value;
        const marketBody = await marketResponse.json() as { listings?: FreshListing[]; error?: string };
        if (!marketResponse.ok) throw new Error(marketBody.error ?? "Could not load fresh market listings.");
        setFreshListings(Array.isArray(marketBody.listings) ? marketBody.listings : []);
      } catch (reason) {
        if (!active) return;
        setFreshListings([]);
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
  const visibleProducts = filterResult.visibleProducts;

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

  useEffect(() => {
    const isLiquorGroup = /^(liquor|alcohol|liquor 18)$/.test(normalized(selectedCategory));
    const liquorDepartments = isLiquorGroup
      ? departments.filter((department) => matchesShopCatalogueCategory({
        name: "",
        departmentName: department.name,
        categoryName: null,
        subcategoryName: null,
      }, selectedCategory))
      : [];
    setSelectedDepartmentId(liquorDepartments.length === 1 ? liquorDepartments[0].id : "");
    setSelectedCatalogueCategoryId("");
    setSelectedSubcategoryId("");
  }, [departments, selectedCategory]);

  const visibleDepartments = useMemo(() => departments.filter((department) =>
    matchesShopCatalogueCategory({
      name: "",
      departmentName: department.name,
      categoryName: null,
      subcategoryName: null,
    }, selectedCategory),
  ), [departments, selectedCategory]);
  const selectedDepartment = departments.find((department) => department.id === selectedDepartmentId) ?? null;
  const visibleCatalogueCategories = catalogueCategories.filter((category) =>
    category.department_id === selectedDepartmentId);
  const selectedCatalogueCategory = catalogueCategories.find((category) => category.id === selectedCatalogueCategoryId) ?? null;
  const visibleCatalogueSubcategories = selectedCatalogueCategory
    ? catalogueSubcategories.filter((subcategory) => subcategory.category_id === selectedCatalogueCategory.id)
    : [];
  const popular = useMemo(() => visibleProducts.slice().sort((a, b) =>
    b.orderCount - a.orderCount || b.combinedStock - a.combinedStock || a.name.localeCompare(b.name),
  ).slice(0, maxCarouselItems), [visibleProducts]);
  const hasPopularityData = popular.some((product) => product.orderCount > 0);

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
    listing.stockQty > 0 && (!search || listingSearchText(listing).includes(search)),
  ), [freshListings, search]);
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

  const renderTaxonomyNavigation = () => <section className="cm-shop-catalogue-taxonomy" aria-label="Shop catalogue categories">
    <div className="cm-shop-taxonomy-level">
      <p>Departments</p>
      <div className="cm-shop-taxonomy-options">
        <button
          type="button"
          className={!selectedDepartmentId ? "is-active" : ""}
          aria-pressed={!selectedDepartmentId}
          onClick={() => {
            setSelectedDepartmentId("");
            setSelectedCatalogueCategoryId("");
            setSelectedSubcategoryId("");
          }}
        >All departments</button>
        {visibleDepartments.map((department) => <button
          type="button"
          key={department.id}
          className={selectedDepartmentId === department.id ? "is-active" : ""}
          aria-pressed={selectedDepartmentId === department.id}
          onClick={() => {
            setSelectedDepartmentId(selectedDepartmentId === department.id ? "" : department.id);
            setSelectedCatalogueCategoryId("");
            setSelectedSubcategoryId("");
          }}
        >
          <MarketCategoryIllustration name={department.name} />
          <span>{department.name}</span>
        </button>)}
      </div>
    </div>
    {selectedDepartment && <div className="cm-shop-taxonomy-level">
      <p>{selectedDepartment.name} categories</p>
      <div className="cm-shop-taxonomy-options">
        <button
          type="button"
          className={!selectedCatalogueCategoryId ? "is-active" : ""}
          aria-pressed={!selectedCatalogueCategoryId}
          onClick={() => {
            setSelectedCatalogueCategoryId("");
            setSelectedSubcategoryId("");
          }}
        >All categories</button>
        {visibleCatalogueCategories.map((category) => <button
          type="button"
          key={category.id}
          className={selectedCatalogueCategoryId === category.id ? "is-active" : ""}
          aria-pressed={selectedCatalogueCategoryId === category.id}
          onClick={() => {
            setSelectedCatalogueCategoryId(selectedCatalogueCategoryId === category.id ? "" : category.id);
            setSelectedSubcategoryId("");
          }}
        >{category.name}</button>)}
      </div>
    </div>}
    {selectedCatalogueCategory && visibleCatalogueSubcategories.length > 0 && <div className="cm-shop-taxonomy-level">
      <p>{selectedCatalogueCategory.name} subcategories</p>
      <div className="cm-shop-taxonomy-options">
        <button
          type="button"
          className={!selectedSubcategoryId ? "is-active" : ""}
          aria-pressed={!selectedSubcategoryId}
          onClick={() => setSelectedSubcategoryId("")}
        >All subcategories</button>
        {visibleCatalogueSubcategories.map((subcategory) => <button
          type="button"
          key={subcategory.id}
          className={selectedSubcategoryId === subcategory.id ? "is-active" : ""}
          aria-pressed={selectedSubcategoryId === subcategory.id}
          onClick={() => setSelectedSubcategoryId(selectedSubcategoryId === subcategory.id ? "" : subcategory.id)}
        >{subcategory.name}</button>)}
      </div>
    </div>}
  </section>;

  const addProduct = useCallback((product: ShopProduct) => {
    cart.add({
      productId: product.menuProductId,
      vendorId: product.vendorId,
      vendorSlug: product.vendorSlug,
      vendorName: "Shop",
      name: product.name,
      priceCents: product.priceCents,
      qty: 1,
      image: product.image,
      department: "shop",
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
  const categoryProducts = visibleProducts;
  const selectedSubcategory = catalogueSubcategories.find((subcategory) => subcategory.id === selectedSubcategoryId);
  const catalogueViewTitle = selectedSubcategory?.name
    ?? selectedCatalogueCategory?.name
    ?? selectedDepartment?.name
    ?? selectedCategory;
  const aisleForProduct = (product: ShopProduct): string => selectedSubcategoryId
    ? product.subcategoryName ?? product.categoryName ?? product.departmentName ?? "Other"
    : selectedDepartmentId
      ? product.categoryName ?? product.departmentName ?? "Other"
      : product.departmentName ?? "Other";
  const groupedAisles = [...new Set(categoryProducts.map(aisleForProduct))];
  const bestSellers = categoryProducts.slice().sort((a, b) => b.combinedStock - a.combinedStock || a.name.localeCompare(b.name)).slice(0, 10);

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
  const renderProductCard = ({ product, variant }: { product: ShopProduct; variant: Density | "hero" }) => {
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
          : <span aria-hidden="true">🛒</span>}
        {product.sponsored && <span className="cm-shop-sponsored">Sponsored</span>}
        {variant === "standard" && (quantity > 0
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
        {stock > 0 && <span className={stock <= 10 ? "cm-shop-redesign-stock is-low" : "cm-shop-redesign-stock"}>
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
    if (!showMarketBand) return null;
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

  if (sectionGrid) {
    return <>{renderTaxonomyNavigation()}<main className="cm-shop-section-grid-view" ref={gridRef} aria-label={`${sectionGrid.title} products`}>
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

  if (search) return <div className="cm-shop-catalogue-content">{renderTaxonomyNavigation()}{renderSearchResults()}</div>;

  if (selectedCategory !== "All items" || selectedDepartmentId || selectedCatalogueCategoryId || selectedSubcategoryId) return <div className="cm-shop-catalogue-content cm-shop-category-view">
    {renderTaxonomyNavigation()}
    <button className="cm-shop-category-back" type="button" onClick={() => {
      onSelectedCategory("All items");
      setSelectedDepartmentId("");
      setSelectedCatalogueCategoryId("");
      setSelectedSubcategoryId("");
    }}><span aria-hidden="true">←</span> Back to all Shop sections</button>
    {categoryIsGardens && renderFreshMarketBand(true)}
    {renderCarousel({ id: "best-sellers", title: "Best sellers", subtitle: `Popular ${catalogueViewTitle.toLowerCase()} products`, products: bestSellers, variant: "standard" })}
    {groupedAisles.map((aisle) => {
      const aisleProducts = categoryProducts.filter((product) => aisleForProduct(product) === aisle);
      return <section id={`aisle-${normalized(aisle)}`} className="cm-shop-category-aisle" key={aisle}>
        {aisleProducts.length >= 6
          ? renderCarousel({ id: `aisle-${normalized(aisle)}`, title: aisle, products: aisleProducts, variant: "standard" })
          : <><h2>{aisle}</h2><div className="cm-shop-category-grid">
            {aisleProducts.map((product) => renderProductCard({ product, variant: "standard" }))}
          </div></>}
      </section>;
    })}
    {!bestSellers.length && <p className="cm-shop-catalogue-status">No products are available for this category yet.</p>}
  </div>;

  return <div className="cm-shop-catalogue-content">
    {renderTaxonomyNavigation()}
    {renderPoultryBand()}
    {showMarketBand && renderFreshMarketBand()}
    {sections.map((section) => <div key={section.id}>{renderCarousel(section)}</div>)}
    {!sections.length && visibleProducts.length > 0 && <section className="cm-shop-category-grid" aria-label="All Shop products">
      {visibleProducts.map((product) => renderProductCard({ product, variant: "standard" }))}
    </section>}
    {!sections.length && !visibleProducts.length && !showMarketBand && <section className="cm-shop-catalogue-status">
      <p>No products are available in your area yet.</p>
    </section>}
    <footer className="cm-shop-redesign-footer">Fresh picks from local shops and markets.</footer>
  </div>;
}
