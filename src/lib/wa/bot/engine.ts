import "server-only";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { createClaimLink } from "@/lib/claim";
import { geoPointWkt } from "@/lib/geo";
import { parseItemCaption, parsePrice, parseVendorOrderCommand, HOURS_PRESETS } from "./parse";
import { uniqueVendorSlug } from "@/lib/slug";
import { supabaseAdmin } from "@/lib/supabase/admin";
import type { WaIn, WaOut } from "../types";
import { zernioProvider } from "../zernio";
import { vendorAccept, transitionOrder } from "@/lib/orders";
import { replaceVendorPrivateDocument } from "@/lib/vendor-private-documents";
import { HttpError } from "@/lib/errors";
import { supportAdminMessage } from "@/lib/support";
import { formatOrderNumber } from "@/lib/order-number";
import { VENDOR_SHARE_CARD_IDS, type VendorShareImageFormat } from "@/lib/vendor-share-image";
import {
  ensureWhatsAppCustomer,
  removeWhatsAppDriverDocuments,
  saveWhatsAppDriverDocument,
  submitWhatsAppDriverApplication,
} from "./accounts";
import { handleDriverMessage } from "./driver";
import { createCustomerWalletDeposit } from "@/lib/customer-wallet-deposits";
import { geocode, reverseGeocode } from "@/lib/maps/tomtom";
import { parcelQuote } from "@/lib/parcel-pricing";
import { createWhatsAppParcel, saveWhatsAppParcelPhoto } from "./customer-parcel";
import { normalizePhone } from "@/lib/phone";

type Session = { phone_e164: string; state: string; ctx: Record<string, unknown>; vendor_id: string | null };
type Reply = (message: WaOut, idempotencyKey?: string) => Promise<void>;
const hint = "\n\nType *exit* any time to stop.";
const VENDOR_APP_URL = "https://vendor.getfetcha.co.za";
const REQUIRED_SUBCATEGORY_SLUGS = new Set(["butchery", "butcheries", "electronics-accessories"]);

async function setState(session: Session, state: string, ctx = session.ctx) {
  session.state = state;
  session.ctx = ctx;
  const { error } = await supabaseAdmin().from("wa_sessions").upsert({ phone_e164: session.phone_e164, state, ctx, vendor_id: session.vendor_id, updated_at: new Date().toISOString() }, { onConflict: "phone_e164" });
  if (error) throw error;
}

async function replyWithLog(message: WaOut, input: WaIn, idempotencyKey = input.messageId) {
  const sent = await zernioProvider.send(input.from, message, idempotencyKey);
  const { error } = await supabaseAdmin().from("wa_messages").insert({ direction: "out", phone_e164: input.from, provider_message_id: sent.id || randomUUID(), type: message.type, body: message });
  if (error && error.code !== "23505") throw error;
}

function buttons(body: string, list: { id: string; title: string }[]): WaOut {
  return { type: "buttons", body: `${body}${hint}`, buttons: list.slice(0, 3) };
}

function adminPageUrl(path: string) {
  return `${process.env.NEXT_PUBLIC_APP_URL ?? ""}${path}`;
}

async function showAdminTicket(number: number, reply: Reply) {
  const admin = supabaseAdmin();
  const { data: ticket, error } = await admin.from("tickets")
    .select("id,number,reporter_role,subject,status,order_snapshot,created_at")
    .eq("number", number).maybeSingle();
  if (error) throw error;
  if (!ticket) return reply({ type: "text", body: `Support request T-${number} was not found.` });
  const { data: messages, error: messagesError } = await admin.from("ticket_messages")
    .select("author_role,body,created_at").eq("ticket_id", ticket.id).eq("internal", false)
    .order("created_at", { ascending: false }).limit(5);
  if (messagesError) throw messagesError;
  const { error: readError } = await admin.from("tickets")
    .update({ admin_last_read_at: new Date().toISOString() }).eq("id", ticket.id);
  if (readError) throw readError;
  const snapshot = ticket.order_snapshot as Record<string, unknown> | null;
  const orderNumber = snapshot?.number;
  const orderLine = orderNumber ? `\nOrder: ${String(orderNumber)}` : "";
  const conversation = (messages ?? []).reverse()
    .map((message) => `${message.author_role}: ${message.body}`).join("\n");
  return reply({
    type: "text",
    body: `T-${ticket.number} · ${ticket.reporter_role} · ${ticket.status}\n${ticket.subject}${orderLine}\n\n${conversation || "No messages yet."}\n\nReply with: REPLY ${ticket.number} <message>`,
  });
}

async function handleAdminMessage(input: WaIn, reply: Reply, adminId: string) {
  const admin = supabaseAdmin();
  const text = (input.text ?? input.caption ?? "").trim();
  const command = text.toLowerCase();
  const replyId = input.replyId ?? "";
  if (command === "menu" || replyId === "ad:menu") {
    return reply({
      type: "list",
      body: `Fetcha admin tools${hint}`,
      button: "Admin menu",
      sections: [
        { title: "Operations", rows: [
          { id: "ad:dashboard", title: "Admin dashboard" },
          { id: "ad:orders", title: "Orders" },
          { id: "ad:vendors", title: "Vendors" },
          { id: "ad:drivers", title: "Drivers" },
          { id: "ad:payouts", title: "Payouts" },
        ] },
        { title: "Support", rows: [
          { id: "ad:support", title: "Open support requests" },
          { id: "ad:help", title: "WhatsApp commands" },
        ] },
      ],
    });
  }
  const pages: Record<string, { label: string; path: string }> = {
    "ad:dashboard": { label: "Admin dashboard", path: "/admin" },
    "ad:orders": { label: "Orders", path: "/admin/orders" },
    "ad:vendors": { label: "Vendors", path: "/admin/vendors" },
    "ad:drivers": { label: "Drivers", path: "/admin/drivers" },
    "ad:payouts": { label: "Payouts", path: "/admin/payouts" },
  };
  const page = pages[replyId];
  if (page) return reply({ type: "text", body: `${page.label}: ${adminPageUrl(page.path)}` });
  if (command === "help" || replyId === "ad:help") {
    return reply({ type: "text", body: `Admin WhatsApp commands\n\nMENU: show admin links.\nSUPPORT: list open support requests.\nTICKET <number>: view a request and its latest messages.\nREPLY <number> <message>: reply to the reporter.\n\nMessages sent here are recorded in the admin support thread.${hint}` });
  }
  if (command === "support" || command === "tickets" || replyId === "ad:support") {
    const { data: tickets, error } = await admin.from("tickets")
      .select("number,reporter_role,subject,status,order_snapshot")
      .in("status", ["open", "in_progress", "waiting_on_user"])
      .order("last_activity_at", { ascending: false }).limit(8);
    if (error) throw error;
    if (!tickets?.length) return reply({ type: "text", body: "There are no open support requests." });
    const summary = tickets.map((ticket) => {
      const snapshot = ticket.order_snapshot as Record<string, unknown> | null;
      const orderNumber = snapshot?.number ? ` · Order ${String(snapshot.number)}` : "";
      return `T-${ticket.number} · ${ticket.reporter_role} · ${ticket.status}${orderNumber}\n${ticket.subject}`;
    }).join("\n\n");
    return reply({ type: "text", body: `Open support requests\n\n${summary}\n\nUse TICKET <number> to view a request.` });
  }
  const replyMatch = text.match(/^reply\s+(?:t-)?(\d+)\s+([\s\S]+)$/i);
  if (replyMatch) {
    const number = Number(replyMatch[1]);
    if (!Number.isSafeInteger(number) || number < 1) {
      return reply({ type: "text", body: "Use REPLY <valid request number> <message>." });
    }
    const { data: ticket, error } = await admin.from("tickets").select("id,number")
      .eq("number", number).maybeSingle();
    if (error) throw error;
    if (!ticket) return reply({ type: "text", body: `Support request T-${number} was not found.` });
    await supportAdminMessage(ticket.id, replyMatch[2], { internal: false }, adminId);
    return reply({ type: "text", body: `Your reply was added to support request T-${ticket.number}.` });
  }
  const ticketMatch = text.match(/^(?:ticket\s+)?(?:t-)?(\d+)$/i);
  if (ticketMatch) {
    const number = Number(ticketMatch[1]);
    if (!Number.isSafeInteger(number) || number < 1) {
      return reply({ type: "text", body: "Enter a valid support request number." });
    }
    return showAdminTicket(number, reply);
  }
  if (replyId.startsWith("ad:ticket:")) {
    const number = Number(replyId.slice("ad:ticket:".length));
    if (Number.isSafeInteger(number) && number > 0) return showAdminTicket(number, reply);
  }
  return reply({ type: "text", body: "Message MENU for admin links or SUPPORT to review open requests." });
}

async function askCategories(reply: Reply, page = 0) {
  const { data, error } = await supabaseAdmin().from("categories").select("id,name,emoji").eq("is_active", true).is("parent_id", null).order("sort_order");
  if (error) throw error;
  const categories = data ?? [];
  const pageSize = 7;
  const pageCount = Math.max(1, Math.ceil(categories.length / pageSize));
  const currentPage = Math.min(Math.max(0, page), pageCount - 1);
  const rows = categories.slice(currentPage * pageSize, (currentPage + 1) * pageSize)
    .map((item) => ({ id: `ob:cat:${item.id}`, title: `${item.emoji ?? ""} ${item.name}`.trim() }));
  if (currentPage > 0) rows.push({ id: `ob:catpage:${currentPage - 1}`, title: "Previous categories" });
  if (currentPage < pageCount - 1) rows.push({ id: `ob:catpage:${currentPage + 1}`, title: "More categories" });
  return reply({
    type: "list",
    body: `What do you sell? Choose your main category.${pageCount > 1 ? ` (Page ${currentPage + 1} of ${pageCount})` : ""}${hint}`,
    button: "Choose category",
    sections: [{ title: "Categories", rows }],
  });
}

async function continueOnboardingAfterCategory(
  session: Session,
  category: { id: string; slug: string },
  subcategoryIds: string[],
  reply: Reply,
) {
  const admin = supabaseAdmin();
  const { error: vendorError } = await admin.from("vendors").update({ category_id: category.id }).eq("id", session.vendor_id);
  if (vendorError) throw vendorError;
  const { error: clearAssignmentsError } = await admin.from("vendor_category_assignments")
    .delete().eq("vendor_id", session.vendor_id);
  if (clearAssignmentsError) throw clearAssignmentsError;
  const { error: assignmentError } = await admin.from("vendor_category_assignments")
    .insert([{ vendor_id: session.vendor_id, category_id: category.id }, ...subcategoryIds.map((categoryId) => ({
      vendor_id: session.vendor_id,
      category_id: categoryId,
    }))]);
  if (assignmentError) throw assignmentError;
  await setState(session, "ob_location", {
    ...session.ctx,
    categorySlug: category.slug,
    menuCategory: category.slug === "livestock" || category.slug === "live-chicken" ? "Chickens" : "Other",
    selectedSubcategoryIds: subcategoryIds,
  });
  return reply(buttons("Where do you usually sell from? Send your WhatsApp location or tell me your area.", [{ id: "ob:loc:skip", title: "Set it later" }, { id: "ob:loc:away", title: "Type my area" }]));
}

async function askCategorySubcategories(
  session: Session,
  category: { id: string; slug: string },
  selectedIds: string[],
  page: number,
  reply: Reply,
) {
  const { data, error } = await supabaseAdmin().from("categories")
    .select("id,name").eq("is_active", true).eq("parent_id", category.id).order("sort_order");
  if (error) throw error;
  const subcategories = data ?? [];
  if (!subcategories.length) return continueOnboardingAfterCategory(session, category, [], reply);
  const pageSize = 7;
  const pageCount = Math.max(1, Math.ceil(subcategories.length / pageSize));
  const currentPage = Math.min(Math.max(0, page), pageCount - 1);
  const rows = subcategories.slice(currentPage * pageSize, (currentPage + 1) * pageSize)
    .map((item) => ({
      id: `ob:subcat:${item.id}`,
      title: `${selectedIds.includes(item.id) ? "✓ " : ""}${item.name}`.slice(0, 24),
    }));
  if (currentPage > 0) rows.push({ id: `ob:subpage:${currentPage - 1}`, title: "Previous categories" });
  if (currentPage < pageCount - 1) rows.push({ id: `ob:subpage:${currentPage + 1}`, title: "More categories" });
  rows.push({ id: "ob:subcat:done", title: "Done choosing" });
  await setState(session, "ob_subcategories", {
    ...session.ctx,
    categoryId: category.id,
    categorySlug: category.slug,
    selectedSubcategoryIds: selectedIds,
    subcategoryPage: currentPage,
  });
  return reply({
    type: "list",
    body: `Choose all the categories that apply to your shop. Tap each one to select it${pageCount > 1 ? ` (Page ${currentPage + 1} of ${pageCount})` : ""}, then choose Done.${hint}`,
    button: "Shop categories",
    sections: [{ title: "Choose all that apply", rows }],
  });
}

function onboardingMenuCategory(session: Session) {
  return session.ctx.menuCategory === "Chickens" ? "Chickens" : "Other";
}

function onboardingItemType(session: Session) {
  return onboardingMenuCategory(session) === "Chickens" ? "chicken product" : "menu item";
}

async function createVendor(session: Session, input: WaIn, text: string, reply: Reply) {
  if (text.length < 2 || text.length > 60) return reply({ type: "text", body: `Type a business name between 2 and 60 characters.${hint}` });
  const slug = await uniqueVendorSlug(text);
  const { data: vendor, error } = await supabaseAdmin().from("vendors").insert({ business_name: text, slug, whatsapp_e164: input.from, status: "draft" }).select("id").single();
  if (error) throw error;
  session.vendor_id = vendor.id;
  await setState(session, "ob_category", { businessName: text });
  const { error: contactError } = await supabaseAdmin().from("wa_contacts").update({ vendor_id: vendor.id }).eq("phone_e164", input.from);
  if (contactError) throw contactError;
  return askCategories(reply);
}

async function addItemPhoto(session: Session, input: WaIn, reply: Reply) {
  if (input.kind !== "image") return reply({ type: "text", body: `Send a clear photo of one ${onboardingItemType(session)}. You can add a caption with the item and price.${hint}` });
  const { buffer, mime } = await zernioProvider.downloadMedia(input);
  if (!mime.startsWith("image/")) return reply({ type: "text", body: `Please send an image file.${hint}` });
  const image = await sharp(buffer).rotate().resize({ width: 1200, height: 1200, fit: "inside", withoutEnlargement: true }).webp({ quality: 78 }).toBuffer();
  const path = `${session.vendor_id}/${randomUUID()}.webp`;
  const { error } = await supabaseAdmin().storage.from("product-images").upload(path, image, { contentType: "image/webp", upsert: false });
  if (error) throw error;
  const parsed = parseItemCaption(input.caption ?? input.text);
  await setState(session, parsed ? "ob_item_confirm" : "ob_item_name", { ...session.ctx, draft: { path, name: parsed?.name, priceCents: parsed?.priceCents } });
  if (parsed) {
    const { data } = supabaseAdmin().storage.from("product-images").getPublicUrl(path);
    return reply({ type: "buttons", body: `Item: ${parsed.name}\nPrice: R${(parsed.priceCents / 100).toFixed(2)}\nSave this item?`, headerImageUrl: data.publicUrl, buttons: [{ id: "ob:item:save", title: "Save item" }, { id: "ob:item:edit", title: "Edit details" }] });
  }
  return reply({ type: "text", body: `What is this item called?${hint}` });
}

async function saveOnboardingDocument(session: Session, input: WaIn, kind: "id_document" | "selfie", reply: Reply) {
  const acceptedKind = kind === "selfie" ? input.kind === "image" : input.kind === "image" || input.kind === "document";
  if (!acceptedKind) {
    const prompt = kind === "selfie" ? "Send a clear front-facing selfie as an image." : "Send your ID as a PDF or image.";
    return reply({ type: "text", body: `${prompt} You can also choose “Upload later”.${hint}` });
  }
  try {
    const { buffer, mime } = await zernioProvider.downloadMedia(input);
    await replaceVendorPrivateDocument(session.vendor_id!, kind, buffer, mime);
  } catch (error) {
    if (error instanceof HttpError) return reply({ type: "text", body: `${error.message} Please try again or choose “Upload later”.${hint}` });
    if (error instanceof Error && error.message === "Zernio media file exceeds the 8 MB limit.") {
      return reply({ type: "text", body: `That file is larger than 8 MB. Please send a smaller file or choose “Upload later”.${hint}` });
    }
    throw error;
  }
  return true;
}

async function finishOnboarding(session: Session, reply: Reply) {
  const { data: vendor, error } = await supabaseAdmin().from("vendors").select("business_name,whatsapp_e164").eq("id", session.vendor_id).single();
  if (error) throw error;
  if (!vendor.whatsapp_e164) throw new HttpError(409, "Link a WhatsApp number to this shop before claiming it.");
  const link = await createClaimLink(session.vendor_id!, vendor.whatsapp_e164);
  await setState(session, "idle", {});
  return reply({ type: "text", body: `Your business profile is saved. Claim it with this private link (valid for 24 hours):\n${link}\n\nIf you lose the link, type *CLAIM* here to get a fresh one. Then use your vendor app to upload any documents you skipped, add bank details and proof of account, confirm your location, and submit for approval. Your shop cannot become active until your ID, front-facing selfie, and proof of account are on file. Type *menu* for vendor commands.` });
}

async function handleOnboarding(input: WaIn, session: Session, reply: Reply) {
  const text = (input.text ?? input.caption ?? "").trim();
  const id = input.replyId ?? "";
  const admin = supabaseAdmin();
  switch (session.state) {
    case "ob_name":
      return createVendor(session, input, text, reply);
    case "ob_category": {
      if (id.startsWith("ob:catpage:")) {
        const page = Number(id.slice("ob:catpage:".length));
        return askCategories(reply, Number.isInteger(page) ? page : 0);
      }
      if (!id.startsWith("ob:cat:")) return askCategories(reply);
      const categoryId = id.slice("ob:cat:".length);
      const { data: category, error: categoryError } = await admin.from("categories")
        .select("id,slug").eq("id", categoryId).is("parent_id", null).eq("is_active", true).maybeSingle();
      if (categoryError) throw categoryError;
      if (!category) return askCategories(reply);
      return askCategorySubcategories(session, category, [], 0, reply);
    }
    case "ob_subcategories": {
      const categoryId = typeof session.ctx.categoryId === "string" ? session.ctx.categoryId : "";
      const categorySlug = typeof session.ctx.categorySlug === "string" ? session.ctx.categorySlug : "";
      const { data: category, error: categoryError } = await admin.from("categories")
        .select("id,slug").eq("id", categoryId).is("parent_id", null).eq("is_active", true).maybeSingle();
      if (categoryError) throw categoryError;
      if (!category || category.slug !== categorySlug) return askCategories(reply);
      const selectedIds = Array.isArray(session.ctx.selectedSubcategoryIds)
        ? session.ctx.selectedSubcategoryIds.filter((value): value is string => typeof value === "string")
        : [];
      if (id.startsWith("ob:subpage:")) {
        const page = Number(id.slice("ob:subpage:".length));
        return askCategorySubcategories(session, category, selectedIds, Number.isInteger(page) ? page : 0, reply);
      }
      if (id === "ob:subcat:done") {
        if (REQUIRED_SUBCATEGORY_SLUGS.has(category.slug) && selectedIds.length === 0) {
          return reply({ type: "text", body: `Choose at least one ${category.slug === "electronics-accessories" ? "product group" : "Butchery category"} before continuing.${hint}` });
        }
        return continueOnboardingAfterCategory(session, category, selectedIds, reply);
      }
      if (!id.startsWith("ob:subcat:")) {
        return askCategorySubcategories(session, category, selectedIds, Number(session.ctx.subcategoryPage ?? 0), reply);
      }
      const subcategoryId = id.slice("ob:subcat:".length);
      const { data: subcategory, error: subcategoryError } = await admin.from("categories")
        .select("id").eq("id", subcategoryId).eq("parent_id", category.id).eq("is_active", true).maybeSingle();
      if (subcategoryError) throw subcategoryError;
      if (!subcategory) return askCategorySubcategories(session, category, selectedIds, Number(session.ctx.subcategoryPage ?? 0), reply);
      const nextSelectedIds = selectedIds.includes(subcategory.id)
        ? selectedIds.filter((selectedId) => selectedId !== subcategory.id)
        : [...selectedIds, subcategory.id];
      return askCategorySubcategories(session, category, nextSelectedIds, Number(session.ctx.subcategoryPage ?? 0), reply);
    }
    case "ob_location":
      if (input.kind === "location" && input.location && Number.isFinite(input.location.lat) && Number.isFinite(input.location.lng)) {
        const { error } = await admin.from("vendor_private").upsert({ vendor_id: session.vendor_id, location: geoPointWkt(input.location), location_source: "whatsapp_shared", location_note: input.location.address ?? null }, { onConflict: "vendor_id" });
        if (error) throw error;
        await setState(session, "ob_hours");
        return askHours(reply, "Thanks, I saved a rough location. You can confirm the exact pin in your dashboard later.");
      }
      if (id === "ob:loc:away") { await setState(session, "ob_area"); return reply({ type: "text", body: `Type your area or a nearby landmark.${hint}` }); }
      if (id === "ob:loc:skip") {
        const { error } = await admin.from("vendor_private").upsert({ vendor_id: session.vendor_id }, { onConflict: "vendor_id" });
        if (error) throw error;
        await setState(session, "ob_hours");
        return askHours(reply, "No problem. You can add your location in the dashboard.");
      }
      return reply({ type: "text", body: `To share a location, open the attachment menu and choose Location. Or choose an option below.${hint}` });
    case "ob_area": {
      if (text.length < 2 || text.length > 200) return reply({ type: "text", body: `Type an area or landmark (2–200 characters).${hint}` });
      const { error } = await admin.from("vendor_private").upsert({ vendor_id: session.vendor_id, location_source: "whatsapp_area", location_note: text }, { onConflict: "vendor_id" });
      if (error) throw error;
      const { error: labelError } = await admin.from("vendors").update({ public_area_label: text.slice(0, 60) }).eq("id", session.vendor_id);
      if (labelError) throw labelError;
      await setState(session, "ob_hours");
      return askHours(reply);
    }
    case "ob_hours": {
      const key = id.replace("ob:hrs:", "") as keyof typeof HOURS_PRESETS;
      const preset = HOURS_PRESETS[key];
      if (!preset) return askHours(reply);
      const { error: deleteError } = await admin.from("vendor_hours").delete().eq("vendor_id", session.vendor_id);
      if (deleteError) throw deleteError;
      const { error } = await admin.from("vendor_hours").insert(preset.days.map((dow) => ({ vendor_id: session.vendor_id, dow, open_time: preset.open, close_time: preset.close })));
      if (error) throw error;
      await setState(session, "ob_prep");
      return reply(buttons("How long do you usually need to prepare an order?", [{ id: "ob:prep:0", title: "Ready now" }, { id: "ob:prep:20", title: "15–20 min" }, { id: "ob:prep:35", title: "30+ min" }]));
    }
    case "ob_prep": {
      if (!id.startsWith("ob:prep:")) return reply({ type: "text", body: "Choose one of the preparation-time buttons above." });
      const prep = Number(id.split(":")[2]);
      const { error } = await admin.from("vendors").update({ default_prep_minutes: prep }).eq("id", session.vendor_id);
      if (error) throw error;
      await setState(session, "ob_item_photo", { menuCategory: onboardingMenuCategory(session), readyNow: prep === 0 });
      return reply({ type: "text", body: `Let's add at least one ${onboardingItemType(session)}. Send a photo with an optional caption like “Scones 35”.${hint}` });
    }
    case "ob_item_photo":
      return addItemPhoto(session, input, reply);
    case "ob_item_name": {
      if (text.length < 2 || text.length > 80) return reply({ type: "text", body: `Type an item name between 2 and 80 characters.${hint}` });
      await setState(session, "ob_item_price", { ...session.ctx, draft: { ...(session.ctx.draft as object), name: text } });
      return reply({ type: "text", body: `What is the price in Rand? Type an amount like 45 or 45.50.` });
    }
    case "ob_item_price": {
      const priceCents = parsePrice(text);
      if (!priceCents) return reply({ type: "text", body: "Enter a valid price, for example 45 or 45.50." });
      const currentDraft = session.ctx.draft as Record<string, unknown>;
      const name = currentDraft.name;
      if (typeof name !== "string" || !name) return reply({ type: "text", body: `Please enter the item name again.${hint}` });
      const draft = { ...currentDraft, name, priceCents };
      await setState(session, "ob_item_confirm", { ...session.ctx, draft });
      return reply(buttons(`Save “${draft.name}” for R${(priceCents / 100).toFixed(2)}?`, [{ id: "ob:item:save", title: "Save item" }, { id: "ob:item:edit", title: "Edit details" }]));
    }
    case "ob_item_confirm": {
      const draft = session.ctx.draft as { path: string; name: string; priceCents: number };
      if (id === "ob:item:edit") {
        await setState(session, "ob_item_name", session.ctx);
        return reply({ type: "text", body: `Type the item name.${hint}` });
      }
      if (id !== "ob:item:save") return reply(buttons(`Save “${draft.name}” for R${(draft.priceCents / 100).toFixed(2)}?`, [{ id: "ob:item:save", title: "Save item" }, { id: "ob:item:edit", title: "Edit details" }]));
      const { data: product, error } = await admin.from("products").insert({
        vendor_id: session.vendor_id,
        name: draft.name,
        price_cents: draft.priceCents,
        menu_category: onboardingMenuCategory(session),
        ready_now: Boolean(session.ctx.readyNow),
      }).select("id").single();
      if (error) throw error;
      const { error: imageError } = await admin.from("product_images").insert({ product_id: product.id, path: draft.path, sort_order: 0 });
      if (imageError) throw imageError;
      await setState(session, "ob_item_more", {
        menuCategory: onboardingMenuCategory(session),
        readyNow: session.ctx.readyNow,
      });
      return reply(buttons("Menu item saved. Add another?", [{ id: "ob:item:more", title: "Add another" }, { id: "ob:item:done", title: "I'm done" }]));
    }
    case "ob_item_more":
      if (id === "ob:item:more") {
        await setState(session, "ob_item_photo", session.ctx);
        return reply({ type: "text", body: `Send a photo of your next ${onboardingItemType(session)}.${hint}` });
      }
      await setState(session, "ob_email");
      return reply(buttons("Do you have an email address for statements? You can type one or skip.", [{ id: "ob:email:skip", title: "No email" }]));
    case "ob_email": {
      const email = text.toLowerCase();
      if (id !== "ob:email:skip" && !/^\S+@\S+\.\S+$/.test(email)) return reply({ type: "text", body: `That email does not look right. Type it again or tap “No email”.${hint}` });
      if (id !== "ob:email:skip") {
        const { error } = await admin.from("vendors").update({ email }).eq("id", session.vendor_id);
        if (error) throw error;
      }
      await setState(session, "ob_id_document");
      return reply(buttons("Upload your government ID as a PDF or JPEG, PNG, or WebP image. It is stored privately for vendor verification. You may upload it later in your vendor app.", [{ id: "ob:id:skip", title: "Upload later" }]));
    }
    case "ob_id_document": {
      if (id === "ob:id:skip") {
        await setState(session, "ob_selfie");
        return reply(buttons("Please send a clear, front-facing selfie as an image. You may upload it later in your vendor app.", [{ id: "ob:selfie:skip", title: "Upload later" }]));
      }
      const saved = await saveOnboardingDocument(session, input, "id_document", reply);
      if (saved !== true) return;
      await setState(session, "ob_selfie");
      return reply(buttons("ID saved privately. Now send a clear, front-facing selfie as an image. You may upload it later in your vendor app.", [{ id: "ob:selfie:skip", title: "Upload later" }]));
    }
    case "ob_selfie": {
      if (id === "ob:selfie:skip") return finishOnboarding(session, reply);
      const saved = await saveOnboardingDocument(session, input, "selfie", reply);
      if (saved !== true) return;
      return finishOnboarding(session, reply);
    }
  }
  return reply({ type: "text", body: `Let's continue your Fetcha setup. Type *exit* to stop.${hint}` });
}

async function askHours(reply: Reply, intro?: string) {
  return reply({
    type: "list",
    body: `${intro ? `${intro}\n\n` : ""}When are you usually open? You can fine-tune your hours in the dashboard.${hint}`,
    button: "Choose hours",
    sections: [{ title: "Opening hours", rows: Object.entries(HOURS_PRESETS).map(([key, value]) => ({ id: `ob:hrs:${key}`, title: value.label })) }],
  });
}

async function listVendorOrders(vendorId: string, reply: Reply) {
  const { data: orders, error } = await supabaseAdmin().from("orders")
    .select("id,number,service_number,status,fulfilment,total_cents,order_items(name_snapshot,quantity)")
    .eq("vendor_id", vendorId)
    .in("status", ["confirmed", "awaiting_vendor", "preparing", "ready"])
    .order("created_at", { ascending: false })
    .limit(10);
  if (error) throw error;
  if (!orders?.length) return reply({ type: "text", body: "There are no active orders to manage right now. I’ll message you when a new order arrives. Type MENU to manage your shop or HELP for WhatsApp commands." });
  const newCount = orders.filter((order) => order.status === "confirmed" || order.status === "awaiting_vendor").length;
  const preparingCount = orders.filter((order) => order.status === "preparing").length;
  const readyCount = orders.filter((order) => order.status === "ready").length;
  return reply({
    type: "list",
    body: `${orders.length} active order${orders.length === 1 ? "" : "s"}\n${newCount} new · ${preparingCount} preparing · ${readyCount} ready\nSelect an order to view details and its next action.${hint}`,
    button: "Choose an order",
    sections: [{
      title: "Active orders",
      rows: orders.map((order) => ({
        id: `ord:open:${order.id}`,
        title: `#${formatOrderNumber(order)} · ${order.status === "confirmed" || order.status === "awaiting_vendor" ? "New" : order.status === "preparing" ? "Preparing" : "Ready"}`,
        description: `${order.order_items.length} item${order.order_items.length === 1 ? "" : "s"} · R${(order.total_cents / 100).toFixed(2)}`,
      })),
    }],
  });
}

async function handleOrderButton(input: WaIn, reply: Reply, vendor: { id: string; default_prep_minutes: number }) {
  const parts = (input.replyId ?? "").split(":");
  const action = parts[1];
  const orderId = parts[2];
  if (!orderId) return reply({ type: "text", body: "That order action is missing its order reference. Open the vendor dashboard." });
  const { data: order, error } = await supabaseAdmin().from("orders")
    .select("id,number,service_number,vendor_id,status,fulfilment,is_immediate,total_cents,order_items(name_snapshot,quantity)")
    .eq("id", orderId).eq("vendor_id", vendor.id).maybeSingle();
  if (error) throw error;
  if (!order) return reply({ type: "text", body: "Order not found." });
  const itemLines = order.order_items.map((item) => `${item.quantity}× ${item.name_snapshot}`).join("\n");
  const orderNumber = formatOrderNumber(order);
  const summary = `Order #${orderNumber}\n${itemLines}\nTotal: R${(order.total_cents / 100).toFixed(2)}`;
  if (action === "open") {
    if (order.status === "confirmed" || order.status === "awaiting_vendor") {
      return reply(buttons(`${summary}\n\nWould you like to accept this order?`, [
        { id: `ord:acc:${order.id}`, title: "Accept" },
        { id: `ord:dec:${order.id}`, title: "Decline" },
      ]));
    }
    if (order.status === "preparing") {
      return reply(buttons(`${summary}\n\nMark it ready when preparation is complete.`, [
        { id: `ord:rdy:${order.id}`, title: "Mark ready" },
      ]));
    }
    if (order.status === "ready" && order.fulfilment === "collection") {
      return reply(buttons(`${summary}\n\nMark collected after handing it to the customer.`, [
        { id: `ord:col:${order.id}`, title: "Mark collected" },
      ]));
    }
    return reply({ type: "text", body: `${summary}\n\nThis order is waiting for its driver. No vendor action is needed.` });
  }
  if (action === "acc" && (order.status === "confirmed" || order.status === "awaiting_vendor")) {
    const updated = await vendorAccept(order.id, vendor.id);
    if (updated.status === "preparing") {
      return reply(buttons(`${summary}\n\nOrder accepted. Mark it ready when preparation is complete.`, [
        { id: `ord:rdy:${order.id}`, title: "Mark ready" },
      ]));
    }
    return reply({ type: "text", body: `Order #${orderNumber} accepted and marked ready. Check the vendor app for its handover code.` });
  }
  if (action === "dec" && (order.status === "confirmed" || order.status === "awaiting_vendor")) {
    await transitionOrder({ orderId: order.id, to: "declined", actor: { role: "vendor", vendorId: vendor.id }, note: "Declined on WhatsApp" });
    return reply({ type: "text", body: `Order #${orderNumber} declined. The customer will be notified.` });
  }
  if (action === "rdy" && order.status === "preparing") {
    await transitionOrder({ orderId: order.id, to: "ready", actor: { role: "vendor", vendorId: vendor.id } });
    if (order.fulfilment === "collection") {
      return reply(buttons(`Order #${orderNumber} is ready.`, [
        { id: `ord:col:${order.id}`, title: "Mark collected" },
      ]));
    }
    return reply({ type: "text", body: `Order #${orderNumber} is ready. The driver will collect it.` });
  }
  if (action === "col" && order.status === "ready" && order.fulfilment === "collection") {
    await transitionOrder({ orderId: order.id, to: "collected", actor: { role: "vendor", vendorId: vendor.id } });
    return reply({ type: "text", body: `Order #${orderNumber} marked collected. The customer will be notified.` });
  }
  return reply({ type: "text", body: "This order has already been handled or the action is no longer available." });
}

async function handleVendorOrderCommand(
  input: NonNullable<ReturnType<typeof parseVendorOrderCommand>>,
  reply: Reply,
  vendor: { id: string; default_prep_minutes: number },
) {
  const orderQuery = supabaseAdmin().from("orders")
    .select("id,number,service_number,status,fulfilment")
    .eq("vendor_id", vendor.id);
  const { data: order, error } = typeof input.orderNumber === "number"
    ? await orderQuery.eq("number", input.orderNumber).maybeSingle()
    : await orderQuery.eq("service_number", input.orderNumber).maybeSingle();
  if (error) throw error;
  if (!order) return reply({ type: "text", body: `I couldn't find order #${input.orderNumber} for your shop. Reply ORDERS to see your open orders.` });

  const orderNumber = formatOrderNumber(order);
  if (input.action === "accept" && (order.status === "confirmed" || order.status === "awaiting_vendor")) {
    const updated = await vendorAccept(order.id, vendor.id);
    return reply({ type: "text", body: updated.status === "preparing"
      ? `Order #${orderNumber} accepted. It is now being prepared. Reply READY ${orderNumber} when it is finished.`
      : `Order #${orderNumber} accepted and marked ready. The driver will collect it.` });
  }
  if (input.action === "decline" && (order.status === "confirmed" || order.status === "awaiting_vendor")) {
    await transitionOrder({ orderId: order.id, to: "declined", actor: { role: "vendor", vendorId: vendor.id }, note: "Declined on WhatsApp" });
    return reply({ type: "text", body: `Order #${orderNumber} declined. The customer will be notified.` });
  }
  if (input.action === "ready" && order.status === "preparing") {
    await transitionOrder({ orderId: order.id, to: "ready", actor: { role: "vendor", vendorId: vendor.id } });
    return reply({ type: "text", body: order.fulfilment === "collection"
      ? `Order #${orderNumber} is ready. Reply COLLECTED ${orderNumber} after handing it to the customer.`
      : `Order #${orderNumber} is ready. The driver will collect it.` });
  }
  if (input.action === "collected" && order.status === "ready" && order.fulfilment === "collection") {
    await transitionOrder({ orderId: order.id, to: "collected", actor: { role: "vendor", vendorId: vendor.id } });
    return reply({ type: "text", body: `Order #${orderNumber} marked collected. The customer will be notified.` });
  }
  return reply({ type: "text", body: `Order #${orderNumber} is currently ${order.status.replaceAll("_", " ")}. Reply ORDERS to see the actions available.` });
}

async function linkCustomer(input: WaIn, code: string, reply: Reply) {
  const admin = supabaseAdmin();
  const { data: group, error } = await admin.from("checkout_groups").select("id,customer_id,contact_name,contact_phone_e164").eq("public_code", code).maybeSingle();
  if (error) throw error;
  if (!group) return reply({ type: "text", body: `I couldn't find order code ${code}. Check the code and try again.` });
  if (group.contact_phone_e164 !== input.from) return reply({ type: "text", body: "This order code was created for a different WhatsApp number. Please contact support if you entered the wrong number at checkout." });
  const { data: existing, error: existingError } = await admin.from("profiles").select("id").eq("phone_e164", input.from).maybeSingle();
  if (existingError) throw existingError;
  if (existing && existing.id !== group.customer_id) {
    const { error: mergeError } = await admin.rpc("merge_customers", { p_from: group.customer_id, p_to: existing.id });
    if (mergeError) throw mergeError;
  } else {
    const { error: profileError } = await admin.from("profiles").update({ phone_e164: input.from, phone_verified: true }).eq("id", group.customer_id);
    if (profileError) throw profileError;
  }
  const { error: contactError } = await admin.from("wa_contacts").upsert({ phone_e164: input.from, user_id: existing?.id ?? group.customer_id, last_inbound_at: new Date().toISOString() }, { onConflict: "phone_e164" });
  if (contactError) throw contactError;
  const customerId = existing?.id ?? group.customer_id;
  const { data: authUser, error: authError } = await admin.auth.admin.getUserById(customerId);
  if (authError) throw authError;
  if (authUser.user && !authUser.user.email) {
    const { error: updateError } = await admin.auth.admin.updateUserById(customerId, { email: `c${input.from.replace(/\D/g, "")}@customers.freshamade.co.za`, email_confirm: true });
    if (updateError) throw updateError;
  }
  return reply({ type: "text", body: `Thanks ${group.contact_name}. Your WhatsApp number is verified and we'll send your order updates here.` });
}

async function showFirstContactMenu(reply: Reply) {
  return reply(buttons(
    "Welcome to Fetcha. Choose what you want to do:",
    [
      { id: "role:customer", title: "Customer sign-up" },
      { id: "role:driver", title: "Driver sign-up" },
      { id: "role:business", title: "Register a business" },
    ],
  ));
}

async function showCustomerMenu(reply: Reply) {
  return reply({
    type: "list",
    body: `Fetcha customer account${hint}`,
    button: "Customer menu",
    sections: [
      { title: "Account", rows: [
        { id: "c:account", title: "Account information" },
        { id: "c:wallet", title: "Wallet balance" },
        { id: "c:fund", title: "Fund wallet" },
      ] },
      { title: "Orders and delivery", rows: [
        { id: "c:orders", title: "Completed orders" },
        { id: "c:parcel", title: "Send a parcel" },
      ] },
      { title: "Help", rows: [{ id: "c:help", title: "How it works" }] },
    ],
  });
}

function objectValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

async function handleCustomerParcelMessage(input: WaIn, customerId: string, session: Session, reply: Reply) {
  const action = input.replyId ?? "";
  const text = (input.text ?? input.caption ?? "").trim();
  const command = text.toLowerCase();
  const savedDraft = objectValue(session.ctx.draft);
  const keepDraft = (values: Record<string, unknown>) => ({ draft: { ...savedDraft, ...values } });
  const startAddress = async (state: "pickup" | "dropoff") => {
    await setState(session, state === "pickup" ? "wa_parcel_pickup_address" : "wa_parcel_dropoff_address", { draft: savedDraft });
    const label = state === "pickup" ? "pickup" : "delivery";
    return reply({ type: "text", body: `Type the ${label} street address, or share the location pin using WhatsApp's attachment menu. I'll look up and show the formatted address for you to confirm.${hint}` });
  };
  const showSummary = async (draft: Record<string, unknown>) => {
    const option = draft.paymentOption;
    const size = draft.parcelSize;
    if (size !== "small" && size !== "medium" && size !== "large") {
      throw new Error("Parcel draft is missing its size.");
    }
    const optionLabel = option === "wallet" ? "Fetcha wallet"
      : option === "cash_delivery" ? "Cash on delivery"
        : "Pay online by card";
    const quote = parcelQuote(size);
    await setState(session, "wa_parcel_confirm", { draft });
    return reply(buttons(
      `Review your parcel request:\n${String(draft.parcelSize).toUpperCase()} · R${(quote.totalCents / 100).toFixed(2)}\nFrom: ${String(draft.pickupAddress)}\nTo: ${String(draft.dropoffAddress)}\nRecipient: ${String(draft.recipientName)} · ${String(draft.recipientPhone)}\nPayment: ${optionLabel}\nPhotos: ${Array.isArray(draft.imagePaths) ? draft.imagePaths.length : 0}\n\nSubmit this parcel?`,
      [{ id: "parcel:submit", title: "Submit parcel" }, { id: "parcel:cancel", title: "Cancel" }],
    ));
  };

  if (command === "exit" || action === "parcel:cancel") {
    await setState(session, "wa_customer_menu", {});
    return reply({ type: "text", body: `Parcel request cancelled. Send MENU to return to your account.${hint}` });
  }
  if (session.state === "wa_parcel_pickup_address" || session.state === "wa_parcel_dropoff_address") {
    const place = session.state === "wa_parcel_pickup_address" ? "pickup" : "dropoff";
    let result;
    if (input.kind === "location" && input.location
      && Number.isFinite(input.location.lat) && Number.isFinite(input.location.lng)) {
      result = await reverseGeocode(input.location.lat, input.location.lng);
      if (!result && input.location.address?.trim()) {
        result = { formattedAddress: input.location.address.trim(), lat: input.location.lat, lng: input.location.lng };
      }
    } else if (text.length >= 5 && text.length <= 240) {
      result = await geocode(text);
    }
    if (!result) {
      return reply({ type: "text", body: `I couldn't verify that ${place} location. Type a full street address or share your WhatsApp location pin, then I'll show the address for confirmation.${hint}` });
    }
    const addressFields = place === "pickup"
      ? { pickupAddress: result.formattedAddress, pickupLat: result.lat, pickupLng: result.lng }
      : { dropoffAddress: result.formattedAddress, dropoffLat: result.lat, dropoffLng: result.lng };
    await setState(session, place === "pickup" ? "wa_parcel_pickup_confirm" : "wa_parcel_dropoff_confirm", keepDraft(addressFields));
    return reply(buttons(
      `I found this ${place} address:\n${result.formattedAddress}\n\nIs it correct?`,
      [{ id: `parcel:${place}:yes`, title: "Yes, correct" }, { id: `parcel:${place}:no`, title: "Change address" }],
    ));
  }
  if (session.state === "wa_parcel_pickup_confirm") {
    if (action !== "parcel:pickup:yes") return startAddress("pickup");
    return startAddress("dropoff");
  }
  if (session.state === "wa_parcel_dropoff_confirm") {
    if (action !== "parcel:dropoff:yes") return startAddress("dropoff");
    await setState(session, "wa_parcel_recipient_name", { draft: savedDraft });
    return reply({ type: "text", body: `What is the recipient's full name?${hint}` });
  }
  if (session.state === "wa_parcel_recipient_name") {
    if (text.length < 2 || text.length > 100) return reply({ type: "text", body: `Enter the recipient's name (2–100 characters).${hint}` });
    await setState(session, "wa_parcel_recipient_phone", keepDraft({ recipientName: text }));
    return reply({ type: "text", body: `What is the recipient's South African WhatsApp number? Include the country code, for example +27821234567.${hint}` });
  }
  if (session.state === "wa_parcel_recipient_phone") {
    if (!normalizePhone(text)) return reply({ type: "text", body: `That number doesn't look valid. Enter a South African number with its country code, for example +27821234567.${hint}` });
    await setState(session, "wa_parcel_size", keepDraft({ recipientPhone: text }));
    return reply(buttons("Choose the parcel size:", [
      { id: "parcel:size:small", title: "Small" },
      { id: "parcel:size:medium", title: "Medium" },
      { id: "parcel:size:large", title: "Large" },
    ]));
  }
  if (session.state === "wa_parcel_size") {
    const size = action.replace("parcel:size:", "");
    if (!["small", "medium", "large"].includes(size)) return reply({ type: "text", body: `Choose Small, Medium or Large using the buttons above.${hint}` });
    await setState(session, "wa_parcel_photos", keepDraft({ parcelSize: size, imagePaths: [] }));
    return reply({ type: "text", body: `Send at least one clear photo of the parcel. When you're finished, type DONE.${hint}` });
  }
  if (session.state === "wa_parcel_photos") {
    const photos = Array.isArray(savedDraft.imagePaths) ? savedDraft.imagePaths.filter((path): path is string => typeof path === "string") : [];
    if (input.kind === "image" && input.mediaUrl) {
      if (photos.length >= 5) return reply({ type: "text", body: `You can attach up to five parcel photos. Type DONE to continue.${hint}` });
      try {
        const path = await saveWhatsAppParcelPhoto(input, customerId);
        await setState(session, "wa_parcel_photos", keepDraft({ imagePaths: [...photos, path] }));
        return reply({ type: "text", body: `Photo ${photos.length + 1} saved. Send another photo or type DONE.${hint}` });
      } catch (error) {
        if (error instanceof HttpError) return reply({ type: "text", body: `${error.message}${hint}` });
        throw error;
      }
    }
    if (command !== "done") return reply({ type: "text", body: `Send a parcel photo, or type DONE after you've attached at least one.${hint}` });
    if (photos.length === 0) return reply({ type: "text", body: `Please send at least one parcel photo before continuing.${hint}` });
    await setState(session, "wa_parcel_description", { draft: savedDraft });
    return reply({ type: "text", body: `Describe the parcel contents (3–240 characters). Do not send prohibited items.${hint}` });
  }
  if (session.state === "wa_parcel_description") {
    if (text.length < 3 || text.length > 240) return reply({ type: "text", body: `Enter a short description (3–240 characters).${hint}` });
    await setState(session, "wa_parcel_consent", keepDraft({ description: text }));
    return reply(buttons(
      "Confirm that your parcel contains no weapons, illegal drugs, cash, hazardous materials, or other prohibited goods. You also agree that Fetcha may send parcel status updates to you and the recipient on WhatsApp.",
      [{ id: "parcel:consent:yes", title: "I agree and continue" }, { id: "parcel:consent:no", title: "Cancel" }],
    ));
  }
  if (session.state === "wa_parcel_consent") {
    if (action !== "parcel:consent:yes") {
      await setState(session, "wa_customer_menu", {});
      return reply({ type: "text", body: `Parcel request cancelled. Send MENU to return to your account.${hint}` });
    }
    await setState(session, "wa_parcel_payment", { draft: savedDraft });
    return reply(buttons("Choose how to pay the parcel delivery fee:", [
      { id: "parcel:payment:cash", title: "Cash on delivery" },
      { id: "parcel:payment:wallet", title: "Fetcha wallet" },
      { id: "parcel:payment:online", title: "Pay online" },
    ]));
  }
  if (session.state === "wa_parcel_payment") {
    if (action === "parcel:payment:cash") return showSummary({ ...savedDraft, paymentOption: "cash_delivery" });
    if (action === "parcel:payment:wallet") return showSummary({ ...savedDraft, paymentOption: "wallet" });
    if (action === "parcel:payment:online") {
      await setState(session, "wa_parcel_email", { draft: { ...savedDraft, paymentOption: "card" } });
      return reply({ type: "text", body: `Enter an email address for your Paystack payment receipt and link.${hint}` });
    }
    return reply({ type: "text", body: `Choose Cash on delivery, Fetcha wallet or Pay online.${hint}` });
  }
  if (session.state === "wa_parcel_email") {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) return reply({ type: "text", body: `That email address doesn't look valid. Enter it again to continue.${hint}` });
    return showSummary({ ...savedDraft, email: text });
  }
  if (session.state === "wa_parcel_confirm") {
    if (action !== "parcel:submit") return reply({ type: "text", body: `Choose Submit parcel or Cancel.${hint}` });
    const appUrl = process.env.NEXT_PUBLIC_APP_URL;
    if (!appUrl) throw new Error("NEXT_PUBLIC_APP_URL is required for WhatsApp parcel creation.");
    try {
      const result = await createWhatsAppParcel(customerId, appUrl, savedDraft);
      await setState(session, "wa_customer_menu", {});
      if (result.redirectUrl) {
        return reply({ type: "text", body: `Parcel ${result.parcel.service_number} is created. Complete payment securely here:\n${result.redirectUrl}\n\nTrack it: ${result.trackingUrl}${hint}` });
      }
      return reply({
        type: "text",
        body: `Parcel ${result.parcel.service_number} is requested. Give pickup PIN ${result.pickupPin} to the driver when they collect it.\nTrack it: ${result.trackingUrl}\n\nWe'll send parcel updates here and to the recipient.${result.notificationWarning ? `\n\n${result.notificationWarning}` : ""}${hint}`,
      });
    } catch (error) {
      if (error instanceof HttpError) {
        if (error.status === 409 && savedDraft.paymentOption === "wallet") {
          await setState(session, "wa_parcel_payment", { draft: savedDraft });
          return reply(buttons(`${error.message}\nChoose another way to pay:`, [
            { id: "parcel:payment:cash", title: "Cash on delivery" },
            { id: "parcel:payment:wallet", title: "Try wallet again" },
            { id: "parcel:payment:online", title: "Pay online" },
          ]));
        }
        return reply({ type: "text", body: `${error.message}${hint}` });
      }
      throw error;
    }
  }
  if (action === "c:parcel" || command === "parcel") return startAddress("pickup");
  return showCustomerMenu(reply);
}

async function handleCustomerMessage(input: WaIn, customerId: string, session: Session, reply: Reply) {
  const admin = supabaseAdmin();
  const action = input.replyId ?? "";
  const text = (input.text ?? input.caption ?? "").trim();
  const command = text.toLowerCase();
  if (session.state.startsWith("wa_parcel_")) return handleCustomerParcelMessage(input, customerId, session, reply);
  if (session.state === "wa_customer_fund_amount") {
    const match = text.match(/^(?:R|r)?\s*(\d{1,5})(?:[.,](\d{1,2}))?$/);
    const amountCents = match ? Math.round(Number(`${match[1]}.${(match[2] ?? "0").padEnd(2, "0")}`) * 100) : 0;
    if (amountCents < 1_000 || amountCents > 5_000_000) {
      return reply({ type: "text", body: `Enter a wallet deposit between R10 and R50,000, for example 250 or 250.50.${hint}` });
    }
    await setState(session, "wa_customer_fund_email", { amountCents });
    return reply({ type: "text", body: `Enter an email address for your Paystack receipt and payment link.${hint}` });
  }
  if (session.state === "wa_customer_fund_email") {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) {
      return reply({ type: "text", body: `That email address does not look valid. Enter it again to continue to Paystack.${hint}` });
    }
    const amountCents = session.ctx.amountCents;
    if (typeof amountCents !== "number") throw new Error("Wallet funding session is missing its amount.");
    const appUrl = process.env.NEXT_PUBLIC_APP_URL;
    if (!appUrl) throw new Error("NEXT_PUBLIC_APP_URL is required to send the Paystack payment link.");
    const payment = await createCustomerWalletDeposit({ customerId, amountCents, email: text, appUrl });
    await setState(session, "wa_customer_menu", {});
    return reply({ type: "text", body: `Pay your Fetcha wallet deposit of R${(amountCents / 100).toFixed(2)} securely with Paystack:\n${payment.redirectUrl}\n\nYour wallet will update after Paystack confirms payment.${hint}` });
  }
  if (action === "c:menu" || command === "menu") return showCustomerMenu(reply);
  if (action === "c:help" || command === "help") {
    return reply({ type: "text", body: `Use MENU to open your customer account. You can view your wallet, past completed orders and parcel options there.${hint}` });
  }
  if (action === "c:account" || command === "account") {
    const [{ data: profile, error: profileError }, { data: wallet, error: walletError }] = await Promise.all([
      admin.from("profiles").select("full_name,phone_e164,fetcha_id").eq("id", customerId).single(),
      admin.from("customer_wallets").select("wallet_id,balance_cents").eq("customer_id", customerId).maybeSingle(),
    ]);
    if (profileError) throw profileError;
    if (walletError) throw walletError;
    return reply({
      type: "text",
      body: `Fetcha customer account\nName: ${profile.full_name ?? "Not set"}\nWhatsApp: ${profile.phone_e164 ?? input.from}\nFetcha ID: ${profile.fetcha_id ?? "Not assigned"}\nWallet: R${((wallet?.balance_cents ?? 0) / 100).toFixed(2)}${hint}`,
    });
  }
  if (action === "c:wallet" || command === "wallet" || command === "balance") {
    const { data: wallet, error } = await admin.from("customer_wallets")
      .select("wallet_id,balance_cents").eq("customer_id", customerId).maybeSingle();
    if (error) throw error;
    if (!wallet) return reply({ type: "text", body: `Your Fetcha wallet is not available. Contact support.${hint}` });
    return reply({ type: "text", body: `Wallet ${wallet.wallet_id}\nAvailable balance: R${(wallet.balance_cents / 100).toFixed(2)}${hint}` });
  }
  if (action === "c:fund" || command === "fund") {
    await setState(session, "wa_customer_fund_amount", {});
    return reply({ type: "text", body: `How much would you like to add? Enter an amount from R10 to R50,000.${hint}` });
  }
  if (action === "c:orders" || command === "orders") {
    const { data: orders, error } = await admin.from("orders")
      .select("id,number,service_number,status,created_at,total_cents")
      .eq("customer_id", customerId).in("status", ["delivered", "collected"])
      .order("created_at", { ascending: false }).limit(10);
    if (error) throw error;
    if (!orders?.length) return reply({ type: "text", body: `You have no completed orders yet.${hint}` });
    return reply({
      type: "list",
      body: `Your latest completed orders. Choose one to open its order page and reorder.${hint}`,
      button: "Completed orders",
      sections: [{
        title: "Completed",
        rows: orders.map((order) => ({
          id: `c:order:${order.id}`,
          title: `Order #${formatOrderNumber(order)}`,
          description: `R${(order.total_cents / 100).toFixed(2)} · ${new Date(order.created_at).toLocaleDateString("en-ZA")}`,
        })),
      }],
    });
  }
  if (action.startsWith("c:order:")) {
    const orderId = action.slice("c:order:".length);
    const { data: order, error } = await admin.from("orders").select("id,number,service_number,status")
      .eq("id", orderId).eq("customer_id", customerId).in("status", ["delivered", "collected"]).maybeSingle();
    if (error) throw error;
    if (!order) return reply({ type: "text", body: `That completed order was not found.${hint}` });
    const appUrl = process.env.NEXT_PUBLIC_APP_URL;
    if (!appUrl) throw new Error("NEXT_PUBLIC_APP_URL is required to send the order link.");
    return reply({
      type: "text",
      body: `Order #${formatOrderNumber(order)} is ready to reorder. Open it and choose Reorder:\n${new URL(`/orders/${order.id}`, appUrl).toString()}${hint}`,
    });
  }
  if (action === "c:parcel" || command === "parcel") {
    await setState(session, "wa_parcel_pickup_address", { draft: {} });
    return reply({ type: "text", body: `Type the pickup street address, or share the location pin using WhatsApp's attachment menu. I'll look up and show the formatted address for you to confirm.${hint}` });
  }
  return showCustomerMenu(reply);
}

async function sendVendorShareCards(
  input: WaIn,
  reply: Reply,
  vendor: { slug: string; business_name: string },
) {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL;
  if (!appUrl) throw new Error("NEXT_PUBLIC_APP_URL is required to send vendor share cards.");
  const endpoint = new URL(`/api/vendors/${encodeURIComponent(vendor.slug)}/share-card`, appUrl);
  let sent = 0;
  try {
    for (const cardId of VENDOR_SHARE_CARD_IDS) {
      for (const format of ["r34", "r916"] as const satisfies readonly VendorShareImageFormat[]) {
        const imageUrl = new URL(endpoint);
        imageUrl.searchParams.set("card", cardId);
        imageUrl.searchParams.set("format", format);
        await reply({
          type: "image",
          url: imageUrl.toString(),
          caption: `${vendor.business_name} · ${cardId.replaceAll("-", " ")} · ${format === "r34" ? "3:4" : "9:16"}`,
        }, `${input.messageId}:share:${cardId}:${format}`);
        sent += 1;
      }
    }
  } catch (error) {
    await reply({
      type: "text",
      body: `I sent ${sent} of 14 shop cards before a delivery error. Send *SHARE* again to retry the full set.`,
    }, `${input.messageId}:share:delivery-error`);
    throw error;
  }
  return reply({
    type: "text",
    body: `Sent all 14 shop cards: seven designs in 3:4 and 9:16. You can also download them from ${VENDOR_APP_URL}/vendor/share.`,
  }, `${input.messageId}:share:complete`);
}

const VENDOR_MANAGEMENT_PAGES: Record<string, { label: string; path: string }> = {
  "m:catalogue": { label: "Menu and catalogue", path: "/vendor/menu" },
  "m:inventory": { label: "Inventory", path: "/vendor/inventory" },
  "m:profile": { label: "Business profile", path: "/vendor/settings/profile" },
  "m:hours": { label: "Opening hours", path: "/vendor/settings/hours" },
  "m:location": { label: "Shop location", path: "/vendor/settings/location" },
  "m:promotions": { label: "Promotions and ads", path: "/vendor/promotions" },
  "m:banners": { label: "Homepage banners", path: "/vendor/promotion-banners" },
  "m:earnings": { label: "Earnings and payouts", path: "/vendor/wallet" },
};

async function processInbound(input: WaIn) {
  const admin = supabaseAdmin();
  const loggedInput = input.mediaUrl ? { ...input, mediaUrl: undefined } : input;
  const { error: insertError } = await admin.from("wa_messages").insert({ direction: "in", phone_e164: input.from, provider_message_id: input.messageId, type: input.kind, body: loggedInput });
  if (insertError?.code === "23505") return;
  if (insertError) throw insertError;
  const { error: contactError } = await admin.from("wa_contacts").upsert({ phone_e164: input.from, last_inbound_at: new Date(input.timestamp * 1000).toISOString(), ...(input.conversationId ? { conversation_id: input.conversationId } : {}) }, { onConflict: "phone_e164" });
  if (contactError) throw contactError;
  const reply: Reply = async (message, idempotencyKey) => { await replyWithLog(message, input, idempotencyKey); };
  const text = (input.text ?? input.caption ?? "").trim();
  const command = text.toLowerCase();
  if (command === "exit" || command === "stop") {
    await admin.from("wa_sessions").upsert({ phone_e164: input.from, state: "idle", ctx: {} }, { onConflict: "phone_e164" });
    return reply({ type: "text", body: "Okay, stopped. Message us any time to continue." });
  }
  const { data: linkedContact, error: linkedContactError } = await admin.from("wa_contacts")
    .select("user_id").eq("phone_e164", input.from).maybeSingle();
  if (linkedContactError) throw linkedContactError;
  if (linkedContact?.user_id) {
    const { data: profile, error: profileError } = await admin.from("profiles")
      .select("id,role,phone_e164,phone_verified").eq("id", linkedContact.user_id).maybeSingle();
    if (profileError) throw profileError;
    if (profile?.role === "admin" && profile.phone_verified && profile.phone_e164 === input.from) {
      return handleAdminMessage(input, reply, profile.id);
    }
  }
  const orderCode = text.match(/\bFM-[A-Z0-9]{6}\b/i)?.[0].toUpperCase();
  if (orderCode) return linkCustomer(input, orderCode, reply);
  const { data: vendor, error: vendorError } = await admin.from("vendors").select("id,owner_id,slug,status,is_checked_in,business_name,compliance_documents_due_at,proxy_approved_at,default_prep_minutes").eq("whatsapp_e164", input.from).maybeSingle();
  if (vendorError) throw vendorError;
  if (vendor && !vendor.owner_id) {
    if ((input.replyId ?? "") === "v:claim" || command === "claim" || command === "login" || command === "code") {
      const link = await createClaimLink(vendor.id, input.from);
      return reply({ type: "text", body: `Your business is onboarded, but the vendor account has not been claimed yet. Open this fresh private claim link (valid for 24 hours):\n${link}` });
    }
    return reply(buttons(
      `${vendor.business_name} is already onboarded. Claim this business to create your vendor account.`,
      [{ id: "v:claim", title: "Claim this business" }],
    ));
  }
  if (vendor && (input.replyId ?? "").startsWith("ord:")) return handleOrderButton(input, reply, vendor);
  const vendorOrderCommand = parseVendorOrderCommand(text);
  if (vendor && vendorOrderCommand) return handleVendorOrderCommand(vendorOrderCommand, reply, vendor);
  if (vendor && /^(accept|decline|ready|collected)\b/i.test(command)) {
    return reply({ type: "text", body: "Use ACCEPT <order number>, DECLINE <order number>, READY <order number>, or COLLECTED <order number>. Reply ORDERS to see open orders." });
  }
  if (vendor && (command === "orders" || command === "waiting" || (input.replyId ?? "") === "m:orders")) return listVendorOrders(vendor.id, reply);
  if (vendor && (command === "more" || (input.replyId ?? "") === "m:more")) {
    return reply({
      type: "list",
      body: `More shop tools for ${vendor.business_name}.${hint}`,
      button: "More shop tools",
      sections: [{
        title: "Management",
        rows: [
          { id: "m:promotions", title: "Promotions and ads" },
          { id: "m:banners", title: "Homepage banners" },
          { id: "m:earnings", title: "Earnings and payouts" },
          { id: "m:help", title: "WhatsApp commands" },
        ],
      }],
    });
  }
  if (vendor && (command === "share" || command === "share shop" || command === "share cards" || (input.replyId ?? "") === "m:share")) {
    return sendVendorShareCards(input, reply, vendor);
  }
  const managementPage = VENDOR_MANAGEMENT_PAGES[input.replyId ?? ""];
  if (vendor && managementPage) {
    return reply({ type: "text", body: `${managementPage.label}: ${new URL(managementPage.path, VENDOR_APP_URL).toString()}` });
  }
  if (vendor && (command === "menu" || (input.replyId ?? "") === "m:menu")) {
    const shopCanOpen = ["active", "proxy_approved"].includes(vendor.status);
    const shopActions = shopCanOpen
      ? [{ id: vendor.is_checked_in ? "m:closed" : "m:open", title: vendor.is_checked_in ? "Pause orders" : "Open for orders" }]
      : [];
    const statusText = vendor.status === "proxy_approved"
      ? vendor.is_checked_in ? "temporarily open for orders while Fetcha reviews your shop" : "temporarily approved, paused while Fetcha reviews your shop"
      : vendor.status === "active"
        ? vendor.is_checked_in ? "open for orders" : "paused"
        : "awaiting approval";
    return reply({
      type: "list",
      body: `${vendor.business_name}\nShop status: ${statusText}.\nChoose an action.${hint}`,
      button: "Vendor actions",
      sections: [
        { title: "Orders", rows: [{ id: "m:orders", title: "View active orders" }] },
        { title: "Shop", rows: [
          ...shopActions,
          { id: "m:share", title: "Share all shop cards" },
        ] },
        { title: "Manage your shop", rows: [
          { id: "m:catalogue", title: "Menu and catalogue" },
          { id: "m:inventory", title: "Inventory" },
          { id: "m:profile", title: "Business profile" },
          { id: "m:hours", title: "Opening hours" },
          { id: "m:location", title: "Shop location" },
        ] },
        { title: "More", rows: [{ id: "m:more", title: "More shop tools" }] },
        { title: "Help", rows: [{ id: "m:help", title: "WhatsApp commands" }] },
      ],
    });
  }
  if (vendor && (command === "help" || (input.replyId ?? "") === "m:help")) {
    return reply({ type: "text", body: `WhatsApp vendor commands\n\nORDERS (or WAITING): view new, preparing, and ready orders.\nACCEPT <number>: accept a new order.\nDECLINE <number>: decline a new order.\nREADY <number>: mark a preparing order ready.\nCOLLECTED <number>: confirm a collection handover.\nOPEN / CLOSED: start or pause taking orders.\nSHARE: send all seven shop-card designs in 3:4 and 9:16.\nMENU: show shop actions and management links.\nLOGIN: send a vendor sign-in code.\n\nSelect an order in ORDERS to see its items and available next step.${hint}` });
  }
  if (command === "open" || command === "closed" || (input.replyId ?? "") === "m:open" || (input.replyId ?? "") === "m:closed") {
    if (!vendor || (command === "open" && !["active", "proxy_approved"].includes(vendor.status))) return reply({ type: "text", body: "Your shop must be approved before you can open it." });
    const isOpen = command === "open" || (input.replyId ?? "") === "m:open";
    if (isOpen && vendor.status === "proxy_approved" && (
      !vendor.proxy_approved_at
      || Date.parse(vendor.proxy_approved_at) <= Date.now() - 7 * 24 * 60 * 60 * 1000
    )) {
      return reply({ type: "text", body: "Your temporary approval has ended. Your shop is paused while Fetcha reviews your account." });
    }
    if (isOpen && vendor.compliance_documents_due_at && Date.parse(vendor.compliance_documents_due_at) <= Date.now()) {
      return reply({ type: "text", body: "Your verification documents are overdue. Upload your ID, front-facing selfie, and proof of account in the vendor app before opening your shop." });
    }
    if (isOpen && !["active", "proxy_approved"].includes(vendor.status)) return reply({ type: "text", body: "Your shop must be approved before you can open it." });
    const { error } = await admin.from("vendors").update({ is_checked_in: isOpen, checked_in_at: isOpen ? new Date().toISOString() : null }).eq("id", vendor.id);
    if (error?.message.includes("livestock_stock_update_required")) {
      return reply({ type: "text", body: "Update today's live chicken stock counts in the vendor app before opening your shop." });
    }
    if (error) throw error;
    return reply({ type: "text", body: isOpen ? "You are open for orders." : "Your shop is closed for today." });
  }
  const { data: identity, error: identityError } = await admin.from("profiles")
    .select("id,role,phone_verified,full_name").eq("phone_e164", input.from).maybeSingle();
  if (identityError) throw identityError;
  if (identity?.phone_verified) {
    const { error: contactError } = await admin.from("wa_contacts").upsert(
      { phone_e164: input.from, user_id: identity.id, ...(input.conversationId ? { conversation_id: input.conversationId } : {}) },
      { onConflict: "phone_e164" },
    );
    if (contactError) throw contactError;
    if (identity.role === "admin") return handleAdminMessage(input, reply, identity.id);
  }
  const { data: sessionData, error: sessionError } = await admin.from("wa_sessions").select("*").eq("phone_e164", input.from).maybeSingle();
  if (sessionError) throw sessionError;
  const session: Session = sessionData ?? { phone_e164: input.from, state: vendor ? "idle" : "ob_welcome", ctx: {}, vendor_id: vendor?.id ?? null };
  if (!sessionData) await setState(session, session.state);
  if (session.state.startsWith("ob_") && session.state !== "ob_welcome" && vendor) return handleOnboarding(input, session, reply);
  const sessionAction = input.replyId ?? "";
  const sessionText = (input.text ?? input.caption ?? "").trim();
  if (session.state === "wa_customer_name") {
    if (sessionText.length < 2 || sessionText.length > 80) {
      return reply({ type: "text", body: `Please type your full name (2–80 characters).${hint}` });
    }
    const userId = await ensureWhatsAppCustomer(input.from, sessionText);
    await setState(session, "wa_customer_menu", {});
    await reply({ type: "text", body: `Welcome to Fetcha, ${sessionText}. Your customer account is ready and this WhatsApp number is linked.${hint}` });
    return handleCustomerMessage(input, userId, session, reply);
  }
  if (session.state === "wa_driver_name") {
    if (sessionText.length < 2 || sessionText.length > 80) {
      return reply({ type: "text", body: `Please type your full name (2–80 characters).${hint}` });
    }
    await setState(session, "wa_driver_vehicle", { fullName: sessionText });
    return reply(buttons("What vehicle will you use for deliveries?", [
      { id: "reg:driver:vehicle:car", title: "Car" },
      { id: "reg:driver:vehicle:motorcycle", title: "Motorcycle" },
      { id: "reg:driver:vehicle:bike", title: "Bicycle" },
    ]));
  }
  if (session.state === "wa_driver_vehicle") {
    const vehicleType = sessionAction.replace("reg:driver:vehicle:", "");
    if (!["car", "motorcycle", "bike"].includes(vehicleType)) {
      return reply({ type: "text", body: `Choose Car, Motorcycle or Bicycle using the buttons above.${hint}` });
    }
    const fullName = session.ctx.fullName;
    if (typeof fullName !== "string") throw new Error("Driver application is missing the applicant name.");
    await setState(session, "wa_driver_consent", { fullName, vehicleType });
    const appUrl = process.env.NEXT_PUBLIC_APP_URL;
    if (!appUrl) throw new Error("NEXT_PUBLIC_APP_URL is required for driver application terms.");
    return reply(buttons(
      `Before applying, review the Driver Terms (${new URL("/terms", appUrl).toString()}) and Privacy Policy (${new URL("/privacy", appUrl).toString()}). By tapping Agree, you consent to these terms and opt in to WhatsApp delivery alerts. Fetcha must approve your application before you can accept deliveries.`,
      [{ id: "reg:driver:agree", title: "Agree and apply" }, { id: "reg:driver:cancel", title: "Cancel" }],
    ));
  }
  if (session.state === "wa_driver_consent") {
    if (sessionAction === "reg:driver:cancel") {
      await setState(session, "ob_welcome", {});
      return showFirstContactMenu(reply);
    }
    if (sessionAction !== "reg:driver:agree") {
      return reply({ type: "text", body: `Review the driver terms and privacy policy, then choose Agree and apply or Cancel.${hint}` });
    }
    const fullName = session.ctx.fullName;
    const vehicleType = session.ctx.vehicleType;
    if (typeof fullName !== "string" || (vehicleType !== "car" && vehicleType !== "motorcycle" && vehicleType !== "bike")) {
      throw new Error("Driver application is missing applicant details.");
    }
    const userId = await ensureWhatsAppCustomer(input.from, fullName);
    await setState(session, "wa_driver_id_document", { userId, fullName, vehicleType });
    return reply({ type: "text", body: `Upload a clear photo or PDF of your South African ID document. Send it as an image or document attachment. It will be stored privately for Fetcha's application review.${hint}` });
  }
  if (session.state === "wa_driver_id_document" || session.state === "wa_driver_license_document") {
    const userId = session.ctx.userId;
    const fullName = session.ctx.fullName;
    const vehicleType = session.ctx.vehicleType;
    const idDocumentPath = session.ctx.idDocumentPath;
    const driverLicensePath = session.ctx.driverLicensePath;
    if (typeof userId !== "string" || typeof fullName !== "string"
      || (vehicleType !== "car" && vehicleType !== "motorcycle" && vehicleType !== "bike")) {
      throw new Error("Driver document session is missing applicant details.");
    }
    if (command === "exit" || command === "cancel") {
      await removeWhatsAppDriverDocuments(userId, [
        ...(typeof idDocumentPath === "string" ? [idDocumentPath] : []),
        ...(typeof driverLicensePath === "string" ? [driverLicensePath] : []),
      ]);
      await setState(session, "ob_welcome", {});
      return showFirstContactMenu(reply);
    }
    if (session.state === "wa_driver_id_document") {
      if ((input.kind !== "image" && input.kind !== "document") || !input.mediaUrl) {
        return reply({ type: "text", body: `Send your South African ID as a clear image or PDF attachment.${hint}` });
      }
      try {
        const path = await saveWhatsAppDriverDocument(userId, "id_document", input);
        await setState(session, "wa_driver_license_document", { userId, fullName, vehicleType, idDocumentPath: path });
        return reply({ type: "text", body: `ID document saved securely. Now send a clear photo or PDF of your valid driver's licence.${hint}` });
      } catch (error) {
        if (error instanceof HttpError) return reply({ type: "text", body: `${error.message}${hint}` });
        console.error("Could not save WhatsApp driver identity document.", { userId, error: String(error) });
        return reply({ type: "text", body: `I couldn't retrieve that ID file. Please resend it as an image or PDF (maximum 8 MB).${hint}` });
      }
    }
    if (typeof driverLicensePath !== "string" && ((input.kind !== "image" && input.kind !== "document") || !input.mediaUrl)) {
      return reply({ type: "text", body: `Send your valid driver's licence as a clear image or PDF attachment. Type EXIT to cancel.${hint}` });
    }
    let savedLicensePath = driverLicensePath;
    if ((input.kind === "image" || input.kind === "document") && input.mediaUrl) {
      try {
        savedLicensePath = await saveWhatsAppDriverDocument(userId, "driver_license", input);
      } catch (error) {
        if (error instanceof HttpError) return reply({ type: "text", body: `${error.message}${hint}` });
        console.error("Could not save WhatsApp driver licence.", { userId, error: String(error) });
        return reply({ type: "text", body: `I couldn't retrieve that licence file. Please resend it as an image or PDF (maximum 8 MB).${hint}` });
      }
    }
    if (typeof idDocumentPath !== "string" || typeof savedLicensePath !== "string") {
      return reply({ type: "text", body: `Both your South African ID and driver's licence are required. Send the licence file to continue.${hint}` });
    }
    if (typeof driverLicensePath === "string" && savedLicensePath !== driverLicensePath) {
      await removeWhatsAppDriverDocuments(userId, [driverLicensePath]);
    }
    await setState(session, "wa_driver_license_document", {
      userId, fullName, vehicleType, idDocumentPath, driverLicensePath: savedLicensePath,
    });
    try {
      const status = await submitWhatsAppDriverApplication(
        input.from, fullName, vehicleType, userId, idDocumentPath, savedLicensePath,
      );
      await setState(session, status === "approved" ? "wa_customer_menu" : "wa_driver_pending", {});
      return reply({
        type: "text",
        body: status === "approved"
          ? "Your driver application is already approved. Sign in to the Fetcha Driver app with this WhatsApp number."
          : `Your driver application and both required documents were submitted for review. We’ll message this WhatsApp number when a decision is made.${hint}`,
      });
    } catch (error) {
      if (error instanceof HttpError) return reply({ type: "text", body: `${error.message}\nYour documents are saved. Type DONE to retry submission.${hint}` });
      throw error;
    }
  }
  if (identity?.phone_verified && identity.role === "customer") {
    if (command === "driver" || command === "driver sign-up" || command === "driver status") {
      const { data: application, error } = await admin.from("driver_applications")
        .select("status,admin_note,full_name,vehicle_type,application_source,id_document_path,driver_license_path")
        .eq("user_id", identity.id).maybeSingle();
      if (error) throw error;
      if (application?.status === "pending") {
        if (application.application_source === "whatsapp"
          && (!application.id_document_path || !application.driver_license_path)) {
          const context = {
            userId: identity.id,
            fullName: application.full_name,
            vehicleType: application.vehicle_type,
            ...(application.id_document_path ? { idDocumentPath: application.id_document_path } : {}),
            ...(application.driver_license_path ? { driverLicensePath: application.driver_license_path } : {}),
          };
          if (!application.id_document_path) {
            await setState(session, "wa_driver_id_document", context);
            return reply({ type: "text", body: `Your application needs a clear image or PDF of your South African ID. Send it here to continue.${hint}` });
          }
          await setState(session, "wa_driver_license_document", context);
          return reply({ type: "text", body: `Your application needs a clear image or PDF of your valid driver's licence. Send it here to continue.${hint}` });
        }
        return reply({ type: "text", body: `Your driver application is being reviewed.${hint}` });
      }
      if (application?.status === "approved") {
        return reply({ type: "text", body: `Your driver application is approved. Sign in to the Fetcha Driver app with this WhatsApp number.${hint}` });
      }
      await setState(session, "wa_driver_name", {});
      return reply({ type: "text", body: `Let’s start your driver application. Driver accounts are reviewed before they can accept deliveries. What is your full name?${hint}` });
    }
    if (session.state.startsWith("ob_")) await setState(session, "wa_customer_menu", {});
    return handleCustomerMessage(input, identity.id, session, reply);
  }
  if (identity?.phone_verified && identity.role === "driver") {
    return handleDriverMessage(input, identity.id, session, reply, setState);
  }
  if (!vendor) {
    if (sessionAction === "role:customer" || command === "customer" || command === "customer sign-up") {
      await setState(session, "wa_customer_name", {});
      return reply({ type: "text", body: `Let’s create your Fetcha customer account. What is your full name? We’ll use this WhatsApp number for your account.${hint}` });
    }
    if (sessionAction === "role:driver" || command === "driver" || command === "driver sign-up") {
      await setState(session, "wa_driver_name", {});
      return reply({ type: "text", body: `Let’s start your driver application. Driver accounts are reviewed before they can accept deliveries. What is your full name?${hint}` });
    }
    if (sessionAction === "role:business" || command === "business" || command === "vendor") {
      await setState(session, "ob_welcome", {});
      return reply(buttons(
        "I’ll guide you through your business name, shop categories, selling area, hours, menu, contact details, and optional verification uploads.",
        [{ id: "ob:start", title: "Register my business" }, { id: "ob:help", title: "How it works" }],
      ));
    }
    if (command === "register" || (input.replyId ?? "") === "ob:start") {
      await setState(session, "ob_name", {});
      return reply({ type: "text", body: `Welcome to Fetcha. What is the name of your business?${hint}` });
    }
    if (session.state === "wa_driver_pending" || command === "driver") {
      const { data: profile, error: profileError } = await admin.from("profiles")
        .select("id").eq("phone_e164", input.from).maybeSingle();
      if (profileError) throw profileError;
      if (profile) {
        const { data: application, error } = await admin.from("driver_applications")
          .select("status,admin_note").eq("user_id", profile.id).maybeSingle();
        if (error) throw error;
        if (application) return reply({ type: "text", body: `Driver application status: ${application.status}.${application.admin_note ? ` Review note: ${application.admin_note}` : ""}${hint}` });
      }
    }
    if (command === "help" || command === "menu" || command === "register" || (input.replyId ?? "") === "ob:help") {
      await setState(session, "ob_welcome", {});
      return showFirstContactMenu(reply);
    }
    await setState(session, "ob_welcome", {});
    return showFirstContactMenu(reply);
  }
  if ((command === "login" || command === "code") && vendor?.owner_id) {
    const { sendLoginCode } = await import("@/lib/otp");
    await sendLoginCode(input.from, "vendor");
    return reply({ type: "text", body: "If this number is linked to a vendor account, a sign-in code has been sent to this chat." });
  }
  return reply({ type: "text", body: "Message *menu* for vendor actions or *help* for support." });
}

export async function handleInbound(message: WaIn) {
  await processInbound(message);
}
