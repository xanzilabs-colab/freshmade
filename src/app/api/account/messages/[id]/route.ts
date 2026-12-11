import { z } from "zod";
import { requireCustomer } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Reply = z.object({
  body: z.string().trim().min(1).max(4000),
  attachments: z.array(z.object({
    path: z.string().max(260),
    fileName: z.string().trim().min(1).max(200),
    mimeType: z.enum(["image/jpeg", "image/png", "image/webp", "application/pdf"]),
    sizeBytes: z.number().int().min(1).max(5_242_880),
  })).max(4).default([]),
});

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireCustomer();
    const { id } = await params;
    const input = Reply.parse(await request.json());
    const admin = supabaseAdmin();
    const { data: notification, error } = await admin.from("customer_notifications")
      .select("id,customer_id,reply_allowed,closed_at")
      .eq("id", id).eq("customer_id", user.id).maybeSingle();
    if (error) throw error;
    if (!notification) throw new HttpError(404, "Notification not found.");
    if (!notification.reply_allowed || notification.closed_at) throw new HttpError(409, "Replies are not allowed for this notification.");
    const { data: message, error: messageError } = await admin.from("notification_messages").insert({
      notification_id: id,
      author_id: user.id,
      author_role: "customer",
      body: input.body,
    }).select("id").single();
    if (messageError) throw messageError;
    if (input.attachments.length) {
      if (input.attachments.some((attachment) => !attachment.path.startsWith(`${user.id}/`))) {
        throw new HttpError(400, "An attachment does not belong to this account.");
      }
      const { error: attachmentError } = await admin.from("notification_attachments").insert(
        input.attachments.map((attachment) => ({
          notification_id: id,
          message_id: message.id,
          uploaded_by: user.id,
          storage_path: attachment.path,
          file_name: attachment.fileName,
          mime_type: attachment.mimeType,
          size_bytes: attachment.sizeBytes,
        })),
      );
      if (attachmentError) throw attachmentError;
    }
    await admin.from("customer_notifications").update({ read_at: new Date().toISOString() }).eq("id", id);
    return Response.json({ messageId: message.id });
  } catch (error) {
    return toResponse(error);
  }
}

export async function PATCH(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireCustomer();
    const { id } = await params;
    const { error } = await supabaseAdmin().from("customer_notifications")
      .update({ read_at: new Date().toISOString() }).eq("id", id).eq("customer_id", user.id);
    if (error) throw error;
    return Response.json({ read: true });
  } catch (error) {
    return toResponse(error);
  }
}
