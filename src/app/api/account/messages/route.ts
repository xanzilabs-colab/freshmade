import { requireCustomer } from "@/lib/auth";
import { toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

export async function GET() {
  try {
    const user = await requireCustomer();
    const admin = supabaseAdmin();
    const { data: notifications, error } = await admin.from("customer_notifications")
      .select("id,subject,body,reply_allowed,closed_at,read_at,created_at")
      .eq("customer_id", user.id).order("created_at", { ascending: false }).limit(100);
    if (error) throw error;
    const ids = (notifications ?? []).map((notification) => notification.id);
    const { data: messages, error: messagesError } = ids.length
      ? await admin.from("notification_messages")
        .select("id,notification_id,author_role,body,created_at")
        .in("notification_id", ids).order("created_at", { ascending: true })
      : { data: [], error: null };
    if (messagesError) throw messagesError;
    const messageIds = (messages ?? []).map((message) => message.id);
    const { data: attachments, error: attachmentsError } = messageIds.length
      ? await admin.from("notification_attachments")
        .select("id,message_id,file_name,mime_type,size_bytes,storage_path")
        .in("message_id", messageIds)
      : { data: [], error: null };
    if (attachmentsError) throw attachmentsError;
    const signed = await Promise.all((attachments ?? []).map(async (attachment) => {
      const { data, error } = await admin.storage.from("notification-files").createSignedUrl(attachment.storage_path, 300);
      if (error) throw error;
      return { ...attachment, url: data.signedUrl };
    }));
    const attachmentsByMessage = new Map<string, typeof signed>();
    for (const attachment of signed) attachmentsByMessage.set(attachment.message_id, [...(attachmentsByMessage.get(attachment.message_id) ?? []), attachment]);
    const messagesByNotification = new Map<string, Array<(typeof messages)[number] & { attachments: typeof signed }>>();
    for (const message of messages ?? []) {
      messagesByNotification.set(message.notification_id, [
        ...(messagesByNotification.get(message.notification_id) ?? []),
        { ...message, attachments: attachmentsByMessage.get(message.id) ?? [] },
      ]);
    }
    return Response.json({
      notifications: (notifications ?? []).map((notification) => ({
        ...notification,
        messages: messagesByNotification.get(notification.id) ?? [],
      })),
      unreadCount: (notifications ?? []).filter((notification) => !notification.read_at).length,
    });
  } catch (error) {
    return toResponse(error);
  }
}
