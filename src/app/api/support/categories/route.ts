import { z } from "zod";
import { HttpError, toResponse } from "@/lib/errors";
import { supportActor } from "@/lib/support";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Kind = z.enum(["general", "order"]);

export async function GET(request: Request) {
  try {
    const actor = await supportActor();
    const kind = Kind.safeParse(new URL(request.url).searchParams.get("kind"));
    if (!kind.success) throw new HttpError(400, "Choose a valid request type.");
    const { data, error } = await supabaseAdmin().from("support_categories")
      .select("id,slug,name,kind,priority,sort_order")
      .eq("is_active", true).eq("kind", kind.data).contains("roles", [actor.role])
      .neq("slug", "admin_request").order("sort_order");
    if (error) throw error;
    return Response.json({ categories: data ?? [] }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}
