import "server-only";
import { z } from "zod";
import { currentUser, requireRole } from "@/lib/auth";
import { HttpError } from "@/lib/errors";
import { getSettings } from "@/lib/settings";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { oneRelation } from "@/lib/supabase/relations";
import { enqueueAppNotification } from "@/lib/notify";
import { supportNotificationContent } from "@/lib/role-notification-content";
import { formatOrderNumber } from "@/lib/order-number";

export const SupportRoleSchema = z.enum(["customer", "vendor", "driver"]);
export type SupportRole = z.infer<typeof SupportRoleSchema>;
export type SupportActor = {
  userId: string;
  role: SupportRole;
  vendorId: string | null;
  name: string | null;
  phone: string | null;
};

export const SupportMessageSchema = z.string().trim().min(1).max(2000)
  .refine((value) => !/<\/?[a-z][^>]*>/i.test(value), "Messages must be plain text.");
const PartyRequestMessageSchema = z.string().trim().min(5).max(2000)
  .refine((value) => !/<\/?[a-z][^>]*>/i.test(value), "Messages must be plain text.");

export const CreateTicketInput = z.object({
  kind: z.enum(["general", "order"]),
  categoryId: z.string().uuid(),
  orderId: z.string().uuid().optional(),
  message: SupportMessageSchema.min(10, "Please tell us a bit more (at least 10 characters)."),
  attachmentPaths: z.array(z.string().max(260)).max(4).default([]),
});

export const AttachmentPathsSchema = z.array(z.string().max(260)).max(4).default([]);
export const AttachmentMime = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  pdf: "application/pdf",
} as const;
export type VerifiedAttachment = { path: string; mime: string; sizeBytes: number; fileName: string };

export function supportSettingNumber(settings: Record<string, unknown>, key: string, fallback: number) {
  const raw = settings[key];
  const value = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : Number.NaN;
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

export async function supportActor(): Promise<SupportActor> {
  const user = await currentUser();
  if (!user) throw new HttpError(401, "Please sign in first.");
  const admin = supabaseAdmin();
  const { data: profile, error } = await admin.from("profiles")
    .select("role,full_name,phone_e164").eq("id", user.id).maybeSingle();
  if (error) throw error;
  if (!profile || !SupportRoleSchema.safeParse(profile.role).success) throw new HttpError(403, "Not allowed.");
  const vendorId = profile.role === "vendor"
    ? (await admin.from("vendors").select("id").eq("owner_id", user.id).maybeSingle())
    : null;
  if (vendorId?.error) throw vendorId.error;
  if (profile.role === "vendor" && !vendorId?.data?.id) throw new HttpError(403, "This account has no vendor profile.");
  return {
    userId: user.id,
    role: profile.role,
    vendorId: vendorId?.data?.id ?? null,
    name: profile.full_name,
    phone: profile.phone_e164,
  };
}

function hasSignature(bytes: Buffer, mime: string) {
  if (mime === "image/jpeg") return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (mime === "image/png") return bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (mime === "image/webp") return bytes.subarray(0, 4).toString("latin1") === "RIFF" && bytes.subarray(8, 12).toString("latin1") === "WEBP";
  if (mime === "application/pdf") return bytes.subarray(0, 5).toString("latin1") === "%PDF-";
  return false;
}

export async function validateAttachments(userId: string, rawPaths: string[]): Promise<VerifiedAttachment[]> {
  const paths = AttachmentPathsSchema.parse(rawPaths);
  if (new Set(paths).size !== paths.length) throw new HttpError(400, "Remove duplicate attachments.");
  const settings = await getSettings();
  const maxFileBytes = supportSettingNumber(settings, "support_max_file_mb", 5) * 1024 * 1024;
  const maxTotalBytes = supportSettingNumber(settings, "support_max_total_mb", 15) * 1024 * 1024;
  const bucket = supabaseAdmin().storage.from("support-files");
  const pathPattern = new RegExp(`^${userId}/[0-9a-f-]{36}\\.(jpg|jpeg|png|webp|pdf)$`, "i");
  const verified: VerifiedAttachment[] = [];
  let total = 0;
  for (const path of paths) {
    if (!pathPattern.test(path)) throw new HttpError(400, "An attachment is invalid or does not belong to you.");
    const extension = path.split(".").pop()?.toLowerCase() as keyof typeof AttachmentMime | undefined;
    const mime = extension ? AttachmentMime[extension] : undefined;
    if (!mime) throw new HttpError(400, "Only JPEG, PNG, WebP and PDF files are allowed.");
    const { data, error } = await bucket.download(path);
    if (error || !data) throw new HttpError(400, "An attachment did not upload. Please try again.");
    const bytes = Buffer.from(await data.arrayBuffer());
    if (bytes.length > maxFileBytes || !hasSignature(bytes, mime)) {
      const { error: cleanupError } = await bucket.remove([path]);
      if (cleanupError) throw cleanupError;
      throw new HttpError(400, bytes.length > maxFileBytes ? "Each file must be 5 MB or smaller." : "An attachment does not match its file type.");
    }
    total += bytes.length;
    verified.push({ path, mime, sizeBytes: bytes.length, fileName: path.split("/").pop() ?? "attachment" });
  }
  if (total > maxTotalBytes) {
    const { error } = await bucket.remove(paths);
    if (error) throw error;
    throw new HttpError(400, "Attachments together must be 15 MB or smaller.");
  }
  return verified;
}

async function writeEvent(input: { ticketId: string; actorId: string | null; actorRole: string; event: string; data?: Record<string, unknown> }) {
  const { error } = await supabaseAdmin().from("ticket_events").insert({
    ticket_id: input.ticketId,
    actor_id: input.actorId,
    actor_role: input.actorRole,
    event: input.event,
    data: input.data ?? null,
  });
  if (error) throw error;
}

async function writeAttachments(ticketId: string, messageId: string, uploaderId: string, files: VerifiedAttachment[]) {
  if (!files.length) return;
  const { error } = await supabaseAdmin().from("ticket_attachments").insert(files.map((file) => ({
    ticket_id: ticketId,
    message_id: messageId,
    uploader_id: uploaderId,
    path: file.path,
    file_name: file.fileName,
    mime: file.mime,
    size_bytes: file.sizeBytes,
  })));
  if (error) throw error;
}

async function enqueuePush(userId: string, event: string, title: string, body: string, url: string, dedupeKey: string) {
  const { error } = await supabaseAdmin().from("notification_outbox").upsert({
    channel: "push",
    user_id: userId,
    event,
    payload: { title, body, url },
    dedupe_key: dedupeKey,
  }, { onConflict: "dedupe_key", ignoreDuplicates: true });
  if (error) throw error;
}

async function enqueueWhatsApp(phone: string, event: string, text: string, number: number, dedupeKey: string) {
  const { error } = await supabaseAdmin().from("notification_outbox").upsert({
    channel: "whatsapp",
    phone_e164: phone,
    event,
    payload: { text, template: "support_update", vars: ["there", `T-${number}`] },
    dedupe_key: dedupeKey,
  }, { onConflict: "dedupe_key", ignoreDuplicates: true });
  if (error) throw error;
}

async function notifyAdmins(ticketId: string, number: number, role: SupportRole, category: string, urgent: boolean, event: string) {
  const admin = supabaseAdmin();
  const { data: admins, error } = await admin.from("profiles").select("id").eq("role", "admin");
  if (error) throw error;
  for (const profile of admins ?? []) {
    await enqueuePush(
      profile.id,
      event,
      `${urgent ? "URGENT · " : ""}New ${role} request T-${number}`,
      category,
      `${process.env.NEXT_PUBLIC_APP_URL ?? ""}/admin/support/${ticketId}`,
      `support:${ticketId}:${event}:${profile.id}`,
    );
  }
  const adminIds = (admins ?? []).map((profile) => profile.id);
  if (!adminIds.length) return;
  const { data: contacts, error: contactError } = await admin.from("wa_contacts")
    .select("user_id,phone_e164").in("user_id", adminIds).eq("opted_in", true);
  if (contactError) throw contactError;
  const text = `${urgent ? "URGENT · " : ""}Fetcha support: ${role} request T-${number} · ${category}.\nOpen: ${process.env.NEXT_PUBLIC_APP_URL ?? ""}/admin/support/${ticketId}`;
  for (const contact of contacts ?? []) {
    await enqueueWhatsApp(contact.phone_e164, event, text, number, `support:${ticketId}:${event}:${contact.user_id}:whatsapp`);
  }
}

export async function notifyReporter(ticketId: string, kind: "reply" | "resolved", eventId: string) {
  const { data: ticket, error } = await supabaseAdmin().from("tickets")
    .select("number,reporter_id,reporter_role,contact_phone_e164").eq("id", ticketId).single();
  if (error) throw error;
  const role = ticket.reporter_role as SupportRole;
  const path = role === "customer" ? `/account/help/${ticketId}` : `/${role}/help/${ticketId}`;
  const title = kind === "resolved" ? `Request T-${ticket.number} resolved` : `Reply on request T-${ticket.number}`;
  const key = `support:${ticketId}:${eventId}`;
  await enqueuePush(ticket.reporter_id, `ticket_${kind}`, title, "Tap to read your support request.", `${process.env.NEXT_PUBLIC_APP_URL ?? ""}${path}`, `${key}:push`);

  if (role === "vendor" || role === "driver") {
    let vendorId: string | undefined;
    if (role === "vendor") {
      const { data: vendor, error: vendorError } = await supabaseAdmin().from("vendors")
        .select("id").eq("owner_id", ticket.reporter_id).maybeSingle();
      if (vendorError) throw vendorError;
      if (vendor) vendorId = vendor.id;
    }
    const content = supportNotificationContent(kind, ticket.number, role, ticketId);
    await enqueueAppNotification({
      userId: ticket.reporter_id,
      role,
      event: `ticket_${kind}`,
      ...content,
      ...(vendorId ? { vendorId } : {}),
      ticketId,
      dedupeKey: `app:support:${ticketId}:${eventId}`,
    });
  }

  let phone = ticket.contact_phone_e164 as string | null;
  if (role === "vendor") {
    const { data: vendor, error: vendorError } = await supabaseAdmin().from("vendors")
      .select("whatsapp_e164").eq("owner_id", ticket.reporter_id).maybeSingle();
    if (vendorError) throw vendorError;
    phone = vendor?.whatsapp_e164 ?? phone;
  }
  if (!phone) return;
  const { error: waError } = await supabaseAdmin().from("notification_outbox").insert({
    channel: "whatsapp",
    phone_e164: phone,
    event: `ticket_${kind}`,
    payload: { text: `${title}. Open Fetcha to read it.`, template: "support_update", vars: ["there", `T-${ticket.number}`] },
  });
  if (waError) throw waError;
}

async function orderContext(actor: SupportActor, orderId: string) {
  const admin = supabaseAdmin();
  const { data: order, error } = await admin.from("orders")
    .select("id,number,service_number,status,fulfilment,customer_id,vendor_id,driver_id,is_demo,subtotal_cents,discount_cents,delivery_fee_cents,total_cents,created_at,accepted_at,ready_at,picked_up_at,delivered_at,vendors(id,business_name),order_items(name_snapshot,quantity,line_total_cents),checkout_groups(payment_method,payment_status)")
    .eq("id", orderId).maybeSingle();
  if (error) throw error;
  if (!order) throw new HttpError(404, "Order not found.");
  const belongsToActor = (actor.role === "customer" && order.customer_id === actor.userId)
    || (actor.role === "vendor" && actor.vendorId === order.vendor_id)
    || (actor.role === "driver" && order.driver_id === actor.userId);
  if (!belongsToActor) throw new HttpError(403, "That is not your order.");
  const settings = await getSettings();
  const orderWindow = supportSettingNumber(settings, "support_order_window_days", 14);
  if (Date.now() - new Date(order.created_at).getTime() > orderWindow * 86_400_000) {
    throw new HttpError(400, `You can report a problem within ${orderWindow} days of the order.`);
  }
  if (order.status === "pending_payment") throw new HttpError(400, "Finish the payment first.");

  const vendor = oneRelation(order.vendors);
  const group = oneRelation(order.checkout_groups);
  if (!vendor || !group) throw new Error("Order support context is incomplete.");
  let driverFirstName: string | null = null;
  if (order.driver_id) {
    const { data: driver, error: driverError } = await admin.from("driver_profiles")
      .select("display_name").eq("user_id", order.driver_id).maybeSingle();
    if (driverError) throw driverError;
    driverFirstName = driver?.display_name?.split(/\s+/)[0] ?? null;
  }
  return {
    refs: { customer: order.customer_id, vendor: order.vendor_id, driver: order.driver_id },
    snapshot: {
      number: formatOrderNumber(order),
      status: order.status,
      fulfilment: order.fulfilment,
      payment_method: group.payment_method,
      payment_status: group.payment_status,
      subtotal_cents: order.subtotal_cents,
      discount_cents: order.discount_cents,
      delivery_fee_cents: order.delivery_fee_cents,
      total_cents: order.total_cents,
      placed_at: order.created_at,
      accepted_at: order.accepted_at,
      ready_at: order.ready_at,
      picked_up_at: order.picked_up_at,
      delivered_at: order.delivered_at,
      vendor: { id: vendor.id, name: vendor.business_name },
      driver: order.driver_id ? { id: order.driver_id, first_name: driverFirstName } : null,
      items: order.order_items.map((item) => ({ name: item.name_snapshot, qty: item.quantity, total_cents: item.line_total_cents })),
    },
  };
}

export async function createTicket(actor: SupportActor, raw: unknown) {
  const input = CreateTicketInput.parse(raw);
  if ((input.kind === "order") !== Boolean(input.orderId)) throw new HttpError(400, "Choose an order for an order report.");
  const admin = supabaseAdmin();
  const settings = await getSettings();
  const { data: category, error: categoryError } = await admin.from("support_categories")
    .select("id,slug,name,kind,roles,priority").eq("id", input.categoryId).eq("is_active", true).maybeSingle();
  if (categoryError) throw categoryError;
  if (!category || category.kind !== input.kind || !(category.roles as string[]).includes(actor.role) || category.slug === "admin_request") {
    throw new HttpError(400, "Choose a valid reason.");
  }
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const { count, error: countError } = await admin.from("tickets").select("id", { count: "exact", head: true })
    .eq("reporter_id", actor.userId).eq("opened_by_admin", false).gte("created_at", since);
  if (countError) throw countError;
  const ticketLimit = supportSettingNumber(settings, "support_tickets_per_day", 5);
  if ((count ?? 0) >= ticketLimit) throw new HttpError(429, "You have sent a lot of requests today. We will get back to you soon.");

  const context = input.orderId ? await orderContext(actor, input.orderId) : null;
  if (input.orderId) {
    const { data: existing, error: duplicateError } = await admin.from("tickets").select("id,number")
      .eq("order_id", input.orderId).eq("reporter_id", actor.userId).eq("kind", "order")
      .eq("opened_by_admin", false).in("status", ["open", "in_progress", "waiting_on_user"]).maybeSingle();
    if (duplicateError) throw duplicateError;
    if (existing) return { ticketId: existing.id, number: existing.number, duplicate: true };
  }
  const files = await validateAttachments(actor.userId, input.attachmentPaths);
  const { data: ticket, error: insertError } = await admin.from("tickets").insert({
    kind: input.kind,
    reporter_id: actor.userId,
    reporter_role: actor.role,
    category_id: category.id,
    subject: category.name,
    priority: category.priority,
    order_id: input.orderId ?? null,
    order_snapshot: context?.snapshot ?? null,
    ref_customer_id: context?.refs.customer ?? null,
    ref_vendor_id: context?.refs.vendor ?? null,
    ref_driver_id: context?.refs.driver ?? null,
    contact_phone_e164: actor.phone,
  }).select("id,number").single();
  if (insertError || !ticket) {
    if (input.orderId && insertError?.code === "23505") {
      const { data: duplicate, error: duplicateError } = await admin.from("tickets").select("id,number")
        .eq("order_id", input.orderId).eq("reporter_id", actor.userId).eq("kind", "order")
        .eq("opened_by_admin", false).in("status", ["open", "in_progress", "waiting_on_user"]).maybeSingle();
      if (duplicateError) throw duplicateError;
      if (duplicate) return { ticketId: duplicate.id, number: duplicate.number, duplicate: true };
    }
    throw insertError ?? new Error("Could not create support request.");
  }
  try {
    const { data: message, error: messageError } = await admin.from("ticket_messages")
      .insert({ ticket_id: ticket.id, author_id: actor.userId, author_role: actor.role, body: input.message })
      .select("id").single();
    if (messageError || !message) throw messageError ?? new Error("Could not save your message.");
    await writeAttachments(ticket.id, message.id, actor.userId, files);
    const ackHours = supportSettingNumber(settings, "support_first_response_hours", 24);
    const { error: ackError } = await admin.from("ticket_messages").insert({
      ticket_id: ticket.id,
      author_role: "system",
      body: `We received your request. Reference T-${ticket.number}. We usually reply within ${ackHours} hours.`,
    });
    if (ackError) throw ackError;
    await writeEvent({ ticketId: ticket.id, actorId: actor.userId, actorRole: actor.role, event: "created", data: { category: category.slug } });
    await notifyAdmins(ticket.id, ticket.number, actor.role, category.name, category.priority === "urgent", "ticket_created");
  } catch (reason) {
    const { error: cleanupError } = await admin.from("tickets").delete().eq("id", ticket.id);
    if (cleanupError) throw new Error(`Request setup failed and cleanup failed: ${cleanupError.message}`);
    throw reason;
  }
  return { ticketId: ticket.id, number: ticket.number, duplicate: false };
}

export async function reporterReply(actor: SupportActor, ticketId: string, rawMessage: unknown, rawPaths: unknown) {
  const messageBody = SupportMessageSchema.parse(rawMessage);
  const attachmentPaths = AttachmentPathsSchema.parse(rawPaths);
  const admin = supabaseAdmin();
  const { data: ticket, error } = await admin.from("tickets").select("id,number,status,reporter_id,resolved_at").eq("id", ticketId).maybeSingle();
  if (error) throw error;
  if (!ticket || ticket.reporter_id !== actor.userId) throw new HttpError(404, "Request not found.");
  if (ticket.status === "closed") throw new HttpError(409, "This request is closed. Start a new request.");
  if (ticket.status === "resolved") {
    const settings = await getSettings();
    const reopenDays = supportSettingNumber(settings, "support_reopen_days", 7);
    if (ticket.resolved_at && Date.now() - new Date(ticket.resolved_at).getTime() > reopenDays * 86_400_000) {
      throw new HttpError(409, "This request is closed. Start a new request.");
    }
  }
  const files = await validateAttachments(actor.userId, attachmentPaths);
  const { data: message, error: messageError } = await admin.from("ticket_messages")
    .insert({ ticket_id: ticketId, author_id: actor.userId, author_role: actor.role, body: messageBody })
    .select("id").single();
  if (messageError || !message) throw messageError ?? new Error("Could not save your reply.");
  await writeAttachments(ticketId, message.id, actor.userId, files);
  if (ticket.status === "resolved") await writeEvent({ ticketId, actorId: actor.userId, actorRole: actor.role, event: "reopened" });
  await notifyAdmins(ticketId, ticket.number, actor.role, "New reply on a support request", false, `ticket_reply_${message.id}`);
}

export async function requireSupportAdmin() {
  return requireRole("admin");
}

export async function writeSupportEvent(ticketId: string, actorId: string | null, event: string, data?: Record<string, unknown>) {
  return writeEvent({ ticketId, actorId, actorRole: "admin", event, data });
}

export async function supportAdminMessage(ticketId: string, rawBody: unknown, input: { internal: boolean; attachmentPaths?: unknown; setStatus?: string }, adminId: string) {
  const body = SupportMessageSchema.parse(rawBody);
  const paths = AttachmentPathsSchema.parse(input.attachmentPaths ?? []);
  const { data: ticket, error } = await supabaseAdmin().from("tickets").select("id,reporter_id,status").eq("id", ticketId).maybeSingle();
  if (error) throw error;
  if (!ticket) throw new HttpError(404, "Request not found.");
  const files = await validateAttachments(adminId, paths);
  const { data: message, error: messageError } = await supabaseAdmin().from("ticket_messages")
    .insert({ ticket_id: ticketId, author_id: adminId, author_role: "admin", body, internal: input.internal })
    .select("id").single();
  if (messageError || !message) throw messageError ?? new Error("Could not save the reply.");
  await writeAttachments(ticketId, message.id, adminId, files);
  if (input.setStatus) {
    const status = z.enum(["open", "in_progress", "waiting_on_user", "resolved", "closed"]).parse(input.setStatus);
    const patch = {
      status,
      ...(status === "resolved" ? { resolved_at: new Date().toISOString() } : {}),
      ...(status === "closed" ? { closed_at: new Date().toISOString() } : {}),
    };
    const { error: statusError } = await supabaseAdmin().from("tickets").update(patch).eq("id", ticketId);
    if (statusError) throw statusError;
  } else if (!input.internal) {
    const { error: statusError } = await supabaseAdmin().from("tickets").update({ status: "waiting_on_user" }).eq("id", ticketId);
    if (statusError) throw statusError;
  }
  await writeEvent({ ticketId, actorId: adminId, actorRole: "admin", event: input.internal ? "internal_note" : "reply" });
  if (!input.internal) await notifyReporter(ticketId, "reply", message.id);
}

export async function supportAdminSetStatus(ticketId: string, rawStatus: unknown, adminId: string) {
  const status = z.enum(["open", "in_progress", "waiting_on_user", "resolved", "closed"]).parse(rawStatus);
  const patch = {
    status,
    ...(status === "resolved" ? { resolved_at: new Date().toISOString() } : {}),
    ...(status === "closed" ? { closed_at: new Date().toISOString() } : {}),
  };
  const { error } = await supabaseAdmin().from("tickets").update(patch).eq("id", ticketId);
  if (error) throw error;
  await writeEvent({ ticketId, actorId: adminId, actorRole: "admin", event: "status_changed", data: { status } });
}

export async function supportAdminResolve(ticketId: string, rawResolution: unknown, adminId: string) {
  const resolution = z.string().trim().min(5).max(1000).refine((value) => !/<\/?[a-z][^>]*>/i.test(value)).parse(rawResolution);
  const { data: ticket, error } = await supabaseAdmin().from("tickets").select("id").eq("id", ticketId).maybeSingle();
  if (error) throw error;
  if (!ticket) throw new HttpError(404, "Request not found.");
  const now = new Date().toISOString();
  const { error: updateError } = await supabaseAdmin().from("tickets").update({ status: "resolved", resolution, resolved_at: now }).eq("id", ticketId);
  if (updateError) throw updateError;
  const { data: message, error: messageError } = await supabaseAdmin().from("ticket_messages").insert({
    ticket_id: ticketId, author_id: adminId, author_role: "admin", body: `Resolved: ${resolution}`,
  }).select("id").single();
  if (messageError || !message) throw messageError ?? new Error("Could not save the resolution message.");
  await writeEvent({ ticketId, actorId: adminId, actorRole: "admin", event: "status_changed", data: { status: "resolved", resolution } });
  await notifyReporter(ticketId, "resolved", message.id);
}

export async function supportAdminSetPriority(ticketId: string, rawPriority: unknown, adminId: string) {
  const priority = z.enum(["low", "normal", "high", "urgent"]).parse(rawPriority);
  const { error } = await supabaseAdmin().from("tickets").update({ priority }).eq("id", ticketId);
  if (error) throw error;
  await writeEvent({ ticketId, actorId: adminId, actorRole: "admin", event: "priority_changed", data: { priority } });
}

export async function supportAdminAssign(ticketId: string, rawAdminId: unknown, actorId: string) {
  const adminId = rawAdminId === null ? null : z.string().uuid().parse(rawAdminId);
  if (adminId) {
    const { data: profile, error: profileError } = await supabaseAdmin().from("profiles").select("role").eq("id", adminId).maybeSingle();
    if (profileError) throw profileError;
    if (profile?.role !== "admin") throw new HttpError(400, "Choose an administrator.");
  }
  const { error } = await supabaseAdmin().from("tickets").update({ assigned_to: adminId }).eq("id", ticketId);
  if (error) throw error;
  await writeEvent({ ticketId, actorId, actorRole: "admin", event: "assigned", data: { assigned_to: adminId } });
}

export async function supportAdminRequestParty(sourceTicketId: string, party: "vendor" | "driver", messageBody: unknown, adminId: string) {
  const body = PartyRequestMessageSchema.parse(messageBody);
  const admin = supabaseAdmin();
  const { data: source, error } = await admin.from("tickets")
    .select("id,number,order_id,order_snapshot,ref_vendor_id,ref_driver_id").eq("id", sourceTicketId).maybeSingle();
  if (error) throw error;
  if (!source?.order_id) throw new HttpError(400, "A party request requires an order ticket.");
  const reporterId = party === "vendor"
    ? (await admin.from("vendors").select("owner_id").eq("id", source.ref_vendor_id).maybeSingle())
    : (source.ref_driver_id ? { data: { owner_id: source.ref_driver_id }, error: null } : { data: null, error: null });
  if (reporterId.error) throw reporterId.error;
  const recipientId = reporterId.data?.owner_id;
  if (!recipientId) throw new HttpError(400, `This order has no ${party} to contact.`);
  const category = await admin.from("support_categories").select("id").eq("slug", "admin_request").single();
  if (category.error) throw category.error;
  const { data: linked, error: insertError } = await admin.from("tickets").insert({
    kind: "order",
    reporter_id: recipientId,
    reporter_role: party,
    category_id: category.data.id,
    subject: "Request from Fetcha",
    priority: "normal",
    order_id: source.order_id,
    order_snapshot: source.order_snapshot,
    ref_vendor_id: source.ref_vendor_id,
    ref_driver_id: source.ref_driver_id,
    opened_by_admin: true,
    related_ticket_id: sourceTicketId,
  }).select("id,number").single();
  if (insertError || !linked) throw insertError ?? new Error("Could not create the linked request.");
  const { error: messageError } = await admin.from("ticket_messages").insert({
    ticket_id: linked.id, author_id: adminId, author_role: "admin", body,
  });
  if (messageError) throw messageError;
  await writeEvent({ ticketId: sourceTicketId, actorId: adminId, actorRole: "admin", event: "party_request", data: { party, related_ticket_id: linked.id } });
  await writeEvent({ ticketId: linked.id, actorId: adminId, actorRole: "admin", event: "party_request", data: { source_ticket_id: sourceTicketId } });
  await enqueuePush(recipientId, "ticket_party_request", "Fetcha needs a response", `Please reply to request T-${linked.number}.`, `${process.env.NEXT_PUBLIC_APP_URL ?? ""}/${party}/help/${linked.id}`, `support:party:${linked.id}`);
  return { ticketId: linked.id, number: linked.number };
}

export async function markReporterRead(ticketId: string, actorId: string) {
  const { error } = await supabaseAdmin().from("tickets").update({ reporter_last_read_at: new Date().toISOString() })
    .eq("id", ticketId).eq("reporter_id", actorId);
  if (error) throw error;
}

export async function markAdminRead(ticketId: string) {
  const { error } = await supabaseAdmin().from("tickets").update({ admin_last_read_at: new Date().toISOString() }).eq("id", ticketId);
  if (error) throw error;
}

export async function ticketMessagesWithAttachments(ticketId: string, includeInternal: boolean) {
  let query = supabaseAdmin().from("ticket_messages")
    .select("id,ticket_id,author_id,author_role,body,internal,created_at")
    .eq("ticket_id", ticketId).order("created_at");
  if (!includeInternal) query = query.eq("internal", false);
  const { data: messages, error } = await query;
  if (error) throw error;
  const messageIds = (messages ?? []).map((message) => message.id);
  const { data: attachments, error: attachmentError } = messageIds.length
    ? await supabaseAdmin().from("ticket_attachments")
      .select("id,message_id,file_name,mime,size_bytes,path").in("message_id", messageIds)
    : { data: [], error: null };
  if (attachmentError) throw attachmentError;
  const attachmentsByMessage = new Map<string, Array<Record<string, unknown>>>();
  for (const attachment of attachments ?? []) {
    const { data, error: signedUrlError } = await supabaseAdmin().storage.from("support-files").createSignedUrl(attachment.path, 300);
    if (signedUrlError) throw signedUrlError;
    const items = attachmentsByMessage.get(attachment.message_id) ?? [];
    items.push({
      id: attachment.id,
      fileName: attachment.file_name,
      mime: attachment.mime,
      sizeBytes: attachment.size_bytes,
      url: data.signedUrl,
    });
    attachmentsByMessage.set(attachment.message_id, items);
  }
  return (messages ?? []).map((message) => ({
    ...message,
    attachments: attachmentsByMessage.get(message.id) ?? [],
  }));
}
