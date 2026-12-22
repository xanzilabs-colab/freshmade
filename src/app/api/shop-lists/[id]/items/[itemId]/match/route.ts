import { requireCustomer } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

export async function PATCH(_request: Request, { params }: { params: Promise<{ id: string; itemId: string }> }) {
  try {
    const user = await requireCustomer();
    const { id, itemId } = await params;
    const admin = supabaseAdmin();
    const { data: list, error: listError } = await admin.from("shop_lists")
      .select("id,status").eq("id", id).eq("owner_id", user.id).maybeSingle();
    if (listError) throw listError;
    if (!list) throw new HttpError(404, "Shop List not found.");
    if (list.status !== "draft") throw new HttpError(409, "Catalogue matches can only be changed on a draft Shop List.");
    const { data, error } = await admin.from("shop_list_items").update({
      catalogue_product_id: null,
      match_method: "customer_rejected",
      match_confidence: 0,
      image_path: null,
    }).eq("id", itemId).eq("list_id", id).select("id").maybeSingle();
    if (error) throw error;
    if (!data) throw new HttpError(404, "List item not found.");
    return Response.json({ rejected: true });
  } catch (error) {
    return toResponse(error);
  }
}

export async function POST(_request: Request, { params }: { params: Promise<{ id: string; itemId: string }> }) {
    try {
      const user = await requireCustomer();
      const { id, itemId } = await params;
      const admin = supabaseAdmin();
      const { data: list, error: listError } = await admin.from("shop_lists")
        .select("id,status").eq("id", id).eq("owner_id", user.id).maybeSingle();
      if (listError) throw listError;
      if (!list) throw new HttpError(404, "Shop List not found.");
      if (list.status !== "draft") throw new HttpError(409, "Catalogue matches can only be changed on a draft Shop List.");

      const { data: item, error: itemError } = await admin.from("shop_list_items")
        .select("id,list_id,name,brand_first,brand_second,match_method")
        .eq("id", itemId).eq("list_id", id).maybeSingle();
      if (itemError) throw itemError;
      if (!item) throw new HttpError(404, "List item not found.");
      if (item.match_method === "customer_rejected") {
        return Response.json({ match: null, method: "customer_rejected", confidence: 0 });
      }

      const query = [item.name, item.brand_first, item.brand_second].filter(Boolean).join(" ");
      const { data: candidates, error: searchError } = await admin.rpc("shop_catalogue_search", {
        p_query: query,
        p_limit: 5,
      });
      if (searchError) throw searchError;
      const ranked = (candidates ?? []) as {
        product_id: string;
        name: string;
        brand: string | null;
        size_label: string | null;
        image_path: string | null;
        similarity: number;
      }[];
      const fuzzy = ranked.find((candidate) => candidate.similarity > 0.8);
      const selected = fuzzy ?? ranked[0];
      const method = selected ? "fuzzy" : "none";
      const confidence = selected?.similarity ?? 0;

      const { error: saveError } = await admin.from("shop_list_items").update({
        catalogue_product_id: selected?.product_id ?? null,
        match_method: method,
        match_confidence: confidence,
        image_path: selected?.image_path ?? null,
      }).eq("id", itemId).eq("list_id", id);
      if (saveError) throw saveError;

      return Response.json({
        match: selected ? {
          id: selected.product_id,
          name: selected.name,
          brand: selected.brand,
          size: selected.size_label,
          imagePath: selected.image_path,
        } : null,
        method,
        confidence,
      });
  } catch (error) {
    return toResponse(error);
  }
}
