import { z } from "zod";
import { requireCustomer } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Id = z.string().uuid();

export async function GET(request: Request) {
  try {
    const user = await requireCustomer();
    const id = Id.safeParse(new URL(request.url).searchParams.get("id"));
    if (!id.success) throw new HttpError(400, "Invalid WhatsApp login session.");
    const { data, error } = await supabaseAdmin().from("pending_logins")
      .select("id,status,expires_at")
      .eq("id", id.data)
      .eq("requested_by_user_id", user.id)
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new HttpError(404, "WhatsApp login session not found.");
    const status = Date.parse(data.expires_at) <= Date.now() && data.status !== "completed"
      ? "expired"
      : data.status;
    return Response.json({ status, expiresAt: data.expires_at }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    return toResponse(error);
  }
}
