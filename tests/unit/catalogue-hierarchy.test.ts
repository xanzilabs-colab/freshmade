import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("new catalogue hierarchy source", () => {
  it("includes the generated migration and commented destructive step", () => {
    const migrationPath = path.resolve(process.cwd(), "supabase/migrations/20270121000003_catalogue_hierarchy_rebuild.sql");
    const rollbackPath = path.resolve(process.cwd(), "supabase/migrations/20270121000004_catalogue_hierarchy_rollback.sql");
    const migration = fs.readFileSync(migrationPath, "utf8");
    const rollback = fs.readFileSync(rollbackPath, "utf8");
    expect(migration).toContain("create table if not exists public.shop_catalogue_subcategories");
    expect(migration).toContain("alter table public.shop_catalogue_products");
    expect(migration).toContain("-- alter table public.shop_catalogue_products alter column subcategory_id set not null;");
    expect(migration).toContain("category_slug_conflicts");
    expect(migration).toContain("-legacy-");
    expect(migration).not.toContain("min(id)");
    expect(rollback).toContain("drop table if exists public.shop_catalogue_subcategories");
  });
});
