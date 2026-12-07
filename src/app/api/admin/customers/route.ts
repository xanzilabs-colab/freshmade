import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Query = z.object({
  search: z.string().trim().max(100).default(""),
  sort: z.enum(["orders", "spend", "recent", "name"]).default("recent"),
  filter: z.enum(["all", "with_orders", "no_orders", "verified", "unverified"]).default("all"),
  page: z.coerce.number().int().min(1).max(10000).default(1),
});

export async function GET(request: Request) {
  try {
    await requireRole("admin");
    const params = new URL(request.url).searchParams;
    const input = Query.parse({
      search: params.get("search") ?? "",
      sort: params.get("sort") ?? "recent",
      filter: params.get("filter") ?? "all",
      page: params.get("page") ?? "1",
    });
    const { data, error } = await supabaseAdmin().rpc("admin_customer_metrics", {
      p_search: input.search || null,
      p_sort: input.sort,
      p_filter: input.filter,
      p_limit: 50,
      p_offset: (input.page - 1) * 50,
    });
    if (error) throw error;
    const customers = data ?? [];
    return Response.json({
      customers,
      total: customers[0]?.total_count ?? 0,
      page: input.page,
      pageSize: 50,
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}
