import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Input = z.discriminatedUnion("action", [
  z.object({ action: z.literal("reply"), body: z.string().trim().min(1).max(4000) }),
  z.object({ action: z.literal("reply_allowed"), replyAllowed: z.boolean() }),
  z.object({ action: z.literal("close") }),
]);

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireRole("admin");
    const { id } = await params;
    const input = Input.parse(await request.json());
    const admin = supabaseAdmin();
    const { data: notification, error } = await admin.from("customer_notifications")
      .select("id").eq("id", id).maybeSingle();
    if (error) throw error;
    if (!notification) throw new HttpError(404, "Notification not found.");
    if (input.action === "reply") {
      const { error: messageError } = await admin.from("notification_messages").insert({
        notification_id: id,
        author_id: user.id,
        author_role: "admin",
        body: input.body,
      });
      if (messageError) throw messageError;
    } else if (input.action === "reply_allowed") {
      const { error: updateError } = await admin.from("customer_notifications")
        .update({ reply_allowed: input.replyAllowed, closed_at: null }).eq("id", id);
      if (updateError) throw updateError;
    } else {
      const { error: closeError } = await admin.from("customer_notifications")
        .update({ closed_at: new Date().toISOString(), reply_allowed: false }).eq("id", id);
      if (closeError) throw closeError;
    }
    return Response.json({ saved: true });
  } catch (error) {
    return toResponse(error);
  }
}
