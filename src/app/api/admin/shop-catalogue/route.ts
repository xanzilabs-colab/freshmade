import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { normalizeCatalogueImport } from "@/lib/shop-catalogue-import";
import { getCatalogueProductIdsForBrandRemoval, getUniqueCatalogueBrands } from "@/lib/shop-catalogue-filter";
import { isCatalogueValueMissing } from "@/lib/shop-catalogue-enrichment";
import {
  isMissingShopCatalogueProductAttributesColumn,
  isMissingShopCatalogueProductSubcategoryColumn,
} from "@/lib/shop-catalogue-schema";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { fetchAllPages, isPostgrestCode } from "@/lib/supabase/paginate";

const Department = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(120),
  sortOrder: z.number().int().min(0).max(9999).default(0),
  isActive: z.boolean().default(true),
});

const Category = z.object({
  id: z.string().uuid().optional(),
  departmentId: z.string().uuid(),
  name: z.string().trim().min(1).max(120),
  sortOrder: z.number().int().min(0).max(9999).default(0),
  isActive: z.boolean().default(true),
});

const Subcategory = z.object({
  id: z.string().uuid().optional(),
  categoryId: z.string().uuid(),
  name: z.string().trim().min(1).max(160),
  sortOrder: z.number().int().min(0).max(9999).default(0),
  isActive: z.boolean().default(true),
});

const Product = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().max(1_000).nullable().default(null),
  brand: z.string().trim().max(100).nullable().default(null),
  sizeLabel: z.string().trim().max(80).nullable().default(null),
  barcode: z.string().trim().max(80).nullable().default(null),
  externalId: z.string().trim().max(120).nullable().default(null),
  sourceUrl: z.string().trim().max(1_000).nullable().default(null),
  priceCents: z.number().int().positive().max(2_147_483_647),
  imagePath: z.string().trim().max(1_000).nullable().default(null),
  departmentId: z.string().uuid().nullable().default(null),
  categoryId: z.string().uuid().nullable().default(null),
  subcategoryId: z.string().uuid().nullable().default(null),
  attributes: z.record(z.string(), z.string().trim().max(100)).default({}),
  isActive: z.boolean().default(true),
});

const BulkRemoveByBrand = z.object({
  action: z.literal("bulkRemoveByBrand"),
  categoryId: z.string().uuid(),
  brands: z.array(z.string().trim().min(1).max(100)).min(1).max(10_000),
  mode: z.enum(["selected", "unselected"]),
});

const BulkEditCatalogue = z.object({
  action: z.literal("bulkEditCatalogue"),
  productIds: z.array(z.string().uuid()).min(1).max(5000),
  departmentId: z.string().uuid().nullable(),
  categoryId: z.string().uuid().nullable(),
  subcategoryId: z.string().uuid().nullable(),
});

const ProductEnrichment = z.object({
  id: z.string().uuid(),
  brand: z.string().trim().min(1).max(100).optional(),
  sizeLabel: z.string().trim().min(1).max(80).optional(),
  departmentId: z.string().uuid().optional(),
  categoryId: z.string().uuid().optional(),
  subcategoryId: z.string().uuid().optional(),
  attributes: z.record(z.string().trim().min(1).max(50), z.string().trim().min(1).max(100)).optional(),
});

const Action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("department"), department: Department }),
  z.object({ action: z.literal("category"), category: Category }),
  z.object({ action: z.literal("subcategory"), subcategory: Subcategory }),
  z.object({ action: z.literal("product"), product: Product }),
  z.object({ action: z.literal("import"), data: z.unknown() }),
  z.object({ action: z.literal("bulkEnrich"), products: z.array(ProductEnrichment).min(1).max(16) })
    .superRefine((input, context) => {
      if (new Set(input.products.map((product) => product.id)).size !== input.products.length) {
        context.addIssue({ code: "custom", path: ["products"], message: "Product IDs must be unique." });
      }
    }),
  BulkRemoveByBrand,
  BulkEditCatalogue,
]);

async function getActiveProductsInCategory(admin: ReturnType<typeof supabaseAdmin>, categoryId: string) {
  const pageSize = 1_000;
  const products: { id: string; brand: string | null }[] = [];
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await admin.from("shop_catalogue_products")
      .select("id,brand")
      .eq("category_id", categoryId)
      .eq("is_active", true)
      .order("id")
      .range(offset, offset + pageSize - 1);
    if (error) throw error;
    products.push(...(data ?? []));
    if (!data || data.length < pageSize) break;
  }
  return products;
}

export async function GET(request: Request) {
  try {
    await requireRole("admin");
    const admin = supabaseAdmin();
    const categoryId = new URL(request.url).searchParams.get("categoryId");
    if (categoryId !== null) {
      if (!z.string().uuid().safeParse(categoryId).success) throw new HttpError(400, "A valid category is required.");
      const products = await getActiveProductsInCategory(admin, categoryId);
      return Response.json({ brands: getUniqueCatalogueBrands(products) }, {
        headers: { "Cache-Control": "private, no-store" },
      });
    }
    const [departmentResult, categoryResult, subcategoryResult, productResult] = await Promise.all([
      fetchAllPages((from, to) => admin.from("shop_catalogue_departments")
        .select("id,name,sort_order,is_active").order("sort_order").order("name").order("id").range(from, to)),
      fetchAllPages((from, to) => admin.from("shop_catalogue_categories")
        .select("id,department_id,name,sort_order,is_active").order("sort_order").order("name").order("id").range(from, to)),
      fetchAllPages((from, to) => admin.from("shop_catalogue_subcategories")
        .select("id,category_id,name,slug,sort_order,is_active").order("sort_order").order("name").order("id").range(from, to)),
      fetchAllPages((from, to) => admin.from("shop_catalogue_products")
        .select("id,name,description,brand,size_label,barcode,external_id,source_url,price_cents,image_path,department_id,category_id,subcategory_id,attributes,is_active")
        .order("name").order("id").range(from, to), { maxRows: 5_000 }),
    ]);
    if (departmentResult.error) throw departmentResult.error;
    if (categoryResult.error) throw categoryResult.error;
    const subcategories = isPostgrestCode(subcategoryResult.error, "PGRST205") ? [] : subcategoryResult.data;
    if (subcategoryResult.error && !isPostgrestCode(subcategoryResult.error, "PGRST205")) throw subcategoryResult.error;
    let catalogueProducts = productResult.data;
    if (isMissingShopCatalogueProductSubcategoryColumn(productResult.error)) {
      console.warn("shop_catalogue_products.subcategory_id is not installed; loading catalogue without subcategory assignments.");
      const legacyProductResult = await fetchAllPages((from, to) => admin.from("shop_catalogue_products")
        .select("id,name,description,brand,size_label,barcode,external_id,source_url,price_cents,image_path,department_id,category_id,attributes,is_active")
        .order("name").order("id").range(from, to), { maxRows: 5_000 });
      if (legacyProductResult.error && isMissingShopCatalogueProductAttributesColumn(legacyProductResult.error)) {
        const olderProductResult = await fetchAllPages((from, to) => admin.from("shop_catalogue_products")
          .select("id,name,description,brand,size_label,barcode,external_id,source_url,price_cents,image_path,department_id,category_id,is_active")
          .order("name").order("id").range(from, to), { maxRows: 5_000 });
        if (olderProductResult.error) throw olderProductResult.error;
        catalogueProducts = olderProductResult.data.map((product) => ({ ...product, subcategory_id: null, attributes: {} }));
      } else {
        if (legacyProductResult.error) throw legacyProductResult.error;
        catalogueProducts = legacyProductResult.data.map((product) => ({ ...product, subcategory_id: null }));
      }
    } else if (isMissingShopCatalogueProductAttributesColumn(productResult.error)) {
      const legacyProductResult = await fetchAllPages((from, to) => admin.from("shop_catalogue_products")
        .select("id,name,description,brand,size_label,barcode,external_id,source_url,price_cents,image_path,department_id,category_id,subcategory_id,is_active")
        .order("name").order("id").range(from, to), { maxRows: 5_000 });
      if (legacyProductResult.error) throw legacyProductResult.error;
      catalogueProducts = legacyProductResult.data.map((product) => ({ ...product, attributes: {} }));
    } else if (productResult.error) {
      throw productResult.error;
    }
    return Response.json({
      departments: departmentResult.data,
      categories: categoryResult.data,
      subcategories,
      products: catalogueProducts,
    }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    return toResponse(error);
  }
}

async function resolveHierarchy(admin: ReturnType<typeof supabaseAdmin>, departmentName: string | null, categoryName: string | null, subcategoryName: string | null = null) {
  let departmentId: string | null = null;
  let categoryId: string | null = null;
  let subcategoryId: string | null = null;
  if (departmentName) {
    const { data, error } = await admin.from("shop_catalogue_departments")
      .select("id").eq("name", departmentName).eq("is_active", true).maybeSingle();
    if (error) throw error;
    if (!data) throw new HttpError(400, `Choose an active catalogue department for "${departmentName}".`);
    departmentId = data.id;
  }
  if (categoryName && departmentId) {
    const { data, error } = await admin.from("shop_catalogue_categories")
      .select("id").eq("department_id", departmentId).eq("name", categoryName).eq("is_active", true).maybeSingle();
    if (error) throw error;
    if (!data) throw new HttpError(400, `Choose an active category under "${departmentName}" for "${categoryName}".`);
    categoryId = data.id;
  }
  if (categoryName && !departmentId) throw new HttpError(400, "Choose a department before assigning a category.");
  if (subcategoryName && categoryId) {
    const { data, error } = await admin.from("shop_catalogue_subcategories")
      .select("id").eq("category_id", categoryId).eq("name", subcategoryName).eq("is_active", true).maybeSingle();
    if (error?.code === "PGRST205") throw new HttpError(409, "Run the catalogue subcategory migration before importing subcategories.");
    if (error) throw error;
    if (!data) throw new HttpError(400, `Choose an active subcategory under "${categoryName}" for "${subcategoryName}".`);
    subcategoryId = data.id;
  }
  if (subcategoryName && !categoryId) throw new HttpError(400, "Choose a category before assigning a subcategory.");
  return { departmentId, categoryId, subcategoryId };
}

async function upsertImportedProduct(admin: ReturnType<typeof supabaseAdmin>, row: ReturnType<typeof normalizeCatalogueImport>[number]) {
  const hierarchy = await resolveHierarchy(admin, row.department, row.category, row.subcategory);
  const values = {
    name: row.name,
    description: row.description,
    brand: row.brand,
    size_label: row.sizeLabel,
    barcode: row.barcode,
    external_id: row.externalId,
    source_url: row.sourceUrl,
    price_cents: row.priceCents,
    image_path: row.imagePath,
    department_id: hierarchy.departmentId,
    category_id: hierarchy.categoryId,
    subcategory_id: hierarchy.subcategoryId,
    is_active: true,
  };
  let existing: { id: string } | null = null;
  if (row.externalId) {
    const { data, error } = await admin.from("shop_catalogue_products").select("id").eq("external_id", row.externalId).maybeSingle();
    if (error) throw error;
    existing = data;
  }
  if (!existing && row.barcode) {
    const { data, error } = await admin.from("shop_catalogue_products").select("id").eq("barcode", row.barcode).maybeSingle();
    if (error) throw error;
    existing = data;
  }
  if (!existing) {
    let exactQuery = admin.from("shop_catalogue_products").select("id")
      .eq("name", row.name).eq("size_label", row.sizeLabel ?? "");
    exactQuery = row.brand ? exactQuery.eq("brand", row.brand) : exactQuery.is("brand", null);
    const { data, error } = await exactQuery.maybeSingle();
    if (error) throw error;
    existing = data;
  }
  const query = existing
    ? admin.from("shop_catalogue_products").update(values).eq("id", existing.id)
    : admin.from("shop_catalogue_products").insert(values);
  const { error } = await query;
  if (error?.code === "23505") throw new HttpError(409, `A duplicate barcode or external ID was found for ${row.name}.`);
  if (error) throw error;
}

export async function POST(request: Request) {
  try {
    await requireRole("admin");
    const input = Action.parse(await request.json());
    const admin = supabaseAdmin();
    if (input.action === "department") {
      const values = { name: input.department.name, sort_order: input.department.sortOrder, is_active: input.department.isActive };
      const query = input.department.id
        ? admin.from("shop_catalogue_departments").update(values).eq("id", input.department.id)
        : admin.from("shop_catalogue_departments").insert(values);
      const { error } = await query;
      if (error?.code === "23505") throw new HttpError(409, "That department already exists.");
      if (error) throw error;
      return Response.json({ saved: true });
    }
    if (input.action === "category") {
      const values = { department_id: input.category.departmentId, name: input.category.name, sort_order: input.category.sortOrder, is_active: input.category.isActive };
      const query = input.category.id
        ? admin.from("shop_catalogue_categories").update(values).eq("id", input.category.id)
        : admin.from("shop_catalogue_categories").insert(values);
      const { error } = await query;
      if (error?.code === "23505") throw new HttpError(409, "That category already exists in this department.");
      if (error) throw error;
      return Response.json({ saved: true });
    }
    if (input.action === "subcategory") {
      const values = {
        category_id: input.subcategory.categoryId,
        name: input.subcategory.name,
        sort_order: input.subcategory.sortOrder,
        is_active: input.subcategory.isActive,
        slug: input.subcategory.name
          .normalize("NFKD")
          .replace(/[\u0300-\u036f]/g, "")
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, ""),
      };
      const query = input.subcategory.id
        ? admin.from("shop_catalogue_subcategories").update(values).eq("id", input.subcategory.id)
        : admin.from("shop_catalogue_subcategories").insert(values);
      const { error } = await query;
      if (error?.code === "PGRST205") throw new HttpError(409, "Run the catalogue subcategory migration before managing subcategories.");
      if (error?.code === "23505") throw new HttpError(409, "That subcategory already exists in this category.");
      if (error) throw error;
      return Response.json({ saved: true });
    }
    if (input.action === "product") {
      if (input.product.subcategoryId && !input.product.categoryId) {
        throw new HttpError(400, "Choose a category before choosing a subcategory.");
      }
      const categoryCheck = input.product.categoryId
        ? admin.from("shop_catalogue_categories").select("department_id").eq("id", input.product.categoryId).maybeSingle()
        : Promise.resolve({ data: null, error: null });
      const subcategoryCheck = input.product.subcategoryId
        ? admin.from("shop_catalogue_subcategories").select("category_id").eq("id", input.product.subcategoryId).maybeSingle()
        : Promise.resolve({ data: null, error: null });
      const [categoryResult, subcategoryResult] = await Promise.all([categoryCheck, subcategoryCheck]);
      if (categoryResult.error) throw categoryResult.error;
      if (subcategoryResult.error) throw subcategoryResult.error;
      if (input.product.categoryId && !categoryResult.data) throw new HttpError(400, "Choose a valid category.");
      if (categoryResult.data && categoryResult.data.department_id !== input.product.departmentId) {
        throw new HttpError(400, "The selected category must belong to the selected department.");
      }
      if (input.product.subcategoryId && !subcategoryResult.data) throw new HttpError(400, "Choose a valid subcategory.");
      if (subcategoryResult.data && subcategoryResult.data.category_id !== input.product.categoryId) {
        throw new HttpError(400, "The selected subcategory must belong to the selected category.");
      }
      const values = {
        name: input.product.name,
        description: input.product.description,
        brand: input.product.brand,
        size_label: input.product.sizeLabel,
        barcode: input.product.barcode,
        external_id: input.product.externalId,
        source_url: input.product.sourceUrl,
        price_cents: input.product.priceCents,
        image_path: input.product.imagePath,
        department_id: input.product.departmentId,
        category_id: input.product.categoryId,
        subcategory_id: input.product.subcategoryId,
        attributes: input.product.attributes,
        is_active: input.product.isActive,
      };
      const query = input.product.id
        ? admin.from("shop_catalogue_products").update(values).eq("id", input.product.id)
        : admin.from("shop_catalogue_products").insert(values);
      const { data: savedProduct, error } = await query
        .select("id,name,description,brand,size_label,barcode,external_id,source_url,price_cents,image_path,department_id,category_id,subcategory_id,attributes,is_active")
        .maybeSingle();
      if (error?.code === "23505") throw new HttpError(409, "That barcode or external ID is already assigned.");
      if (error) throw error;
      if (!savedProduct) throw new HttpError(404, "The catalogue product could not be found after saving.");
      return Response.json({ saved: true, product: savedProduct });
    }
    if (input.action === "bulkEnrich") {
      const ids = input.products.map((product) => product.id);
      const { data: existingProducts, error: productsError } = await admin.from("shop_catalogue_products")
        .select("id,brand,size_label,department_id,category_id,subcategory_id,attributes")
        .in("id", ids);
      if (productsError) throw productsError;
      if ((existingProducts ?? []).length !== ids.length) throw new HttpError(404, "One or more catalogue products no longer exist.");

      const categoryIds = [...new Set([
        ...existingProducts.map((product) => product.category_id),
        ...input.products.map((product) => product.categoryId ?? null),
      ].filter((id): id is string => Boolean(id)))];
      const subcategoryIds = [...new Set([
        ...existingProducts.map((product) => product.subcategory_id),
        ...input.products.map((product) => product.subcategoryId ?? null),
      ].filter((id): id is string => Boolean(id)))];
      const departmentIds = [...new Set(input.products.flatMap((product) => product.departmentId ? [product.departmentId] : []))];

      const categoryRows = categoryIds.length
        ? await admin.from("shop_catalogue_categories").select("id,department_id").in("id", categoryIds).eq("is_active", true)
        : { data: [], error: null };
      if (categoryRows.error) throw categoryRows.error;
      const subcategoryRows = subcategoryIds.length
        ? await admin.from("shop_catalogue_subcategories").select("id,category_id").in("id", subcategoryIds).eq("is_active", true)
        : { data: [], error: null };
      if (subcategoryRows.error) throw subcategoryRows.error;
      const departmentRows = departmentIds.length
        ? await admin.from("shop_catalogue_departments").select("id").in("id", departmentIds).eq("is_active", true)
        : { data: [], error: null };
      if (departmentRows.error) throw departmentRows.error;

      const currentById = new Map(existingProducts.map((product) => [product.id, product]));
      const categoriesById = new Map((categoryRows.data ?? []).map((category) => [category.id, category]));
      const subcategoriesById = new Map((subcategoryRows.data ?? []).map((subcategory) => [subcategory.id, subcategory]));
      const activeDepartmentIds = new Set((departmentRows.data ?? []).map((department) => department.id));
      let updated = 0;
      let fieldsFilled = 0;
      for (const product of input.products) {
        const current = currentById.get(product.id);
        if (!current) throw new HttpError(404, "A catalogue product no longer exists.");
        const values: {
          brand?: string;
          size_label?: string;
          department_id?: string;
          category_id?: string;
          subcategory_id?: string;
          attributes?: Record<string, string>;
        } = {};
        if (isCatalogueValueMissing(current.brand) && product.brand) values.brand = product.brand;
        if (isCatalogueValueMissing(current.size_label) && product.sizeLabel) values.size_label = product.sizeLabel;

        const categoryId = current.category_id ?? product.categoryId ?? null;
        const category = categoryId ? categoriesById.get(categoryId) : undefined;
        let departmentId = current.department_id ?? product.departmentId ?? null;
        if (!departmentId && category) departmentId = category.department_id;
        const validDepartment = !product.departmentId || current.department_id || activeDepartmentIds.has(product.departmentId);
        const validCategory = !categoryId || Boolean(category && category.department_id === departmentId);
        if (validDepartment && validCategory) {
          if (!current.department_id && departmentId
            && (category ? category.department_id === departmentId : activeDepartmentIds.has(departmentId))) {
            values.department_id = departmentId;
          }
          if (!current.category_id && product.categoryId && category?.department_id === departmentId) {
            values.category_id = product.categoryId;
          }
          const finalCategoryId = current.category_id ?? values.category_id ?? null;
          const subcategoryId = current.subcategory_id ?? product.subcategoryId ?? null;
          const subcategory = subcategoryId ? subcategoriesById.get(subcategoryId) : undefined;
          if (!current.subcategory_id && product.subcategoryId && subcategory?.category_id === finalCategoryId) {
            values.subcategory_id = product.subcategoryId;
          }
        }

        const attributes = { ...(current.attributes ?? {}) };
        let attributesChanged = false;
        for (const [key, value] of Object.entries(product.attributes ?? {})) {
          if (isCatalogueValueMissing(attributes[key])) {
            attributes[key] = value;
            attributesChanged = true;
          }
        }
        if (attributesChanged) values.attributes = attributes;
        if (Object.keys(values).length === 0) continue;
        const { error } = await admin.from("shop_catalogue_products").update(values).eq("id", product.id);
        if (error) throw error;
        updated += 1;
        fieldsFilled += Object.keys(values).filter((key) => key !== "attributes").length
          + Object.keys(product.attributes ?? {}).filter((key) => attributes[key] !== current.attributes?.[key]).length;
      }
      return Response.json({ updated, fieldsFilled });
    }
    if (input.action === "bulkRemoveByBrand") {
      const products = await getActiveProductsInCategory(admin, input.categoryId);
      const productIds = getCatalogueProductIdsForBrandRemoval(products, input.brands, input.mode);
      for (let offset = 0; offset < productIds.length; offset += 500) {
        const { error } = await admin.from("shop_catalogue_products")
          .update({ is_active: false })
          .eq("category_id", input.categoryId)
          .eq("is_active", true)
          .in("id", productIds.slice(offset, offset + 500));
        if (error) throw error;
      }
      return Response.json({ removed: productIds.length });
    }
    if (input.action === "bulkEditCatalogue") {
      if (input.subcategoryId && !input.categoryId) {
        throw new HttpError(400, "Choose a category before choosing a subcategory.");
      }
      const [departmentResult, categoryResult, subcategoryResult, productResult] = await Promise.all([
        input.departmentId
          ? admin.from("shop_catalogue_departments").select("id,name").eq("id", input.departmentId).eq("is_active", true).maybeSingle()
          : Promise.resolve({ data: null, error: null }),
        input.categoryId
          ? admin.from("shop_catalogue_categories").select("id,name,department_id").eq("id", input.categoryId).eq("is_active", true).maybeSingle()
          : Promise.resolve({ data: null, error: null }),
        input.subcategoryId
          ? admin.from("shop_catalogue_subcategories").select("id,name,category_id").eq("id", input.subcategoryId).eq("is_active", true).maybeSingle()
          : Promise.resolve({ data: null, error: null }),
        admin.from("shop_catalogue_products").select("id").in("id", input.productIds),
      ]);
      if (departmentResult.error) throw departmentResult.error;
      if (categoryResult.error) throw categoryResult.error;
      if (subcategoryResult.error) throw subcategoryResult.error;
      if (productResult.error) throw productResult.error;
      if (input.departmentId && !departmentResult.data) throw new HttpError(400, "Choose a valid active department.");
      if (input.categoryId && !categoryResult.data) throw new HttpError(400, "Choose a valid active category.");
      if (input.subcategoryId && !subcategoryResult.data) throw new HttpError(400, "Choose a valid active subcategory.");
      if (categoryResult.data && categoryResult.data.department_id !== input.departmentId) {
        throw new HttpError(400, "The selected category must belong to the selected department.");
      }
      if (subcategoryResult.data && subcategoryResult.data.category_id !== input.categoryId) {
        throw new HttpError(400, "The selected subcategory must belong to the selected category.");
      }
      if ((productResult.data ?? []).length !== input.productIds.length) {
        throw new HttpError(404, "One or more catalogue products no longer exist.");
      }

      const values = {
        department_id: input.departmentId,
        category_id: input.categoryId,
        subcategory_id: input.subcategoryId,
      };
      for (let offset = 0; offset < input.productIds.length; offset += 500) {
        const batch = input.productIds.slice(offset, offset + 500);
        const { error } = await admin.from("shop_catalogue_products").update(values).in("id", batch);
        if (error) throw error;

        const { data: linkedProducts, error: linkedError } = await admin.from("products")
          .select("id")
          .in("catalogue_product_id", batch)
          .is("deleted_at", null);
        if (linkedError) throw linkedError;
        const linkedIds = (linkedProducts ?? []).map((product) => ({ id: product.id }));
        if (linkedIds.length) {
          const menuCategory = categoryResult.data?.name
            ?? departmentResult.data?.name
            ?? "Other";
          const linkedValues = {
            department_id: input.departmentId,
            category_id: input.categoryId,
            subcategory_id: input.subcategoryId,
            menu_category: menuCategory,
          };
          const { error: linkedUpdateError } = await admin.from("products")
            .update(linkedValues)
            .in("id", linkedIds.map((product) => product.id));
          if (linkedUpdateError) throw linkedUpdateError;
        }
      }
      return Response.json({ updated: input.productIds.length });
    }
    const rows = normalizeCatalogueImport(input.data);
    for (const row of rows) await upsertImportedProduct(admin, row);
    return Response.json({ imported: rows.length, unique: rows.length });
  } catch (error) {
    return toResponse(error);
  }
}
