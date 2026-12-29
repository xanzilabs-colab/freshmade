import "server-only";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { HttpError } from "@/lib/errors";
import { geoPointWkt } from "@/lib/geo";
import { notifyOrderEvent, notifyParcelEvent } from "@/lib/notify";
import { transitionOrder } from "@/lib/orders";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { getDriverOnboardingStatus, requireDriverOnboardingComplete } from "@/lib/driver-onboarding";
import { setWhatsAppNotificationPreference } from "@/lib/whatsapp-notification-preferences";
import { zernioProvider } from "../zernio";
import type { WaIn, WaOut } from "../types";

type Session = { phone_e164: string; state: string; ctx: Record<string, unknown>; vendor_id: string | null };
type Reply = (message: WaOut, idempotencyKey?: string) => Promise<void>;
type SaveState = (session: Session, state: string, ctx?: Record<string, unknown>) => Promise<void>;
type Driver = {
  is_demo: boolean;
  is_on_duty: boolean;
  is_livestock_courier: boolean;
  vehicle_type: string;
  is_cod_enabled: boolean;
  unremitted_cash_debt: number;
};

const hint = "\n\nType *MENU* for driver actions or *EXIT* to stop.";
const rand = (cents: number) => `R${(cents / 100).toFixed(2)}`;

function driverMenu(isOnDuty: boolean, alertsEnabled: boolean): WaOut {
  return {
    type: "list",
    body: `Fetcha Driver${isOnDuty ? "\nYou are on duty." : "\nYou are off duty."}${hint}`,
    button: "Driver actions",
    sections: [
      { title: "Deliveries", rows: [
        { id: "d:available", title: "Available deliveries" },
        { id: "d:active", title: "My active deliveries" },
        { id: "d:parcels", title: "Available parcels" },
        { id: "d:active_parcels", title: "My active parcels" },
      ] },
      { title: "Driver settings", rows: [
        { id: isOnDuty ? "d:duty:off" : "d:duty:on", title: isOnDuty ? "Go off duty" : "Go on duty" },
        { id: alertsEnabled ? "d:alerts:off" : "d:alerts:on", title: alertsEnabled ? "Turn off delivery alerts" : "Opt in to delivery alerts" },
      ] },
      { title: "Help", rows: [{ id: "d:help", title: "Driver help" }] },
    ],
  };
}

async function showOrderList(driverId: string, driver: Driver, reply: Reply, active: boolean) {
  const admin = supabaseAdmin();
  const query = admin.from("orders")
    .select("id,number,service_number,status,total_cents,delivery_fee_cents,driver_payout,ready_eta,is_livestock_order,payment_option,vendors(business_name)")
    .eq("is_demo", driver.is_demo).eq("fulfilment", "delivery")
    .in("status", active ? ["preparing", "ready", "picked_up", "out_for_delivery"] : ["preparing", "ready"])
    .order("ready_eta", { ascending: true }).limit(20);
  const { data: orders, error } = active
    ? await query.eq("driver_id", driverId)
    : await query.is("driver_id", null);
  if (error) throw error;
  const available = active ? orders ?? [] : (orders ?? []).filter((order) => {
    const livestockAllowed = !order.is_livestock_order || (driver.is_livestock_courier && driver.vehicle_type === "van");
    const cashAllowed = order.payment_option !== "cash_delivery"
      || (driver.is_cod_enabled && driver.unremitted_cash_debt < 500);
    return livestockAllowed && cashAllowed;
  });
  if (!available.length) {
    return reply({ type: "text", body: active ? `You have no active deliveries.${hint}` : `There are no available deliveries right now.${hint}` });
  }
  return reply({
    type: "list",
    body: `${active ? "Your active deliveries" : "Available deliveries"}. Choose one to view details.${hint}`,
    button: active ? "Active deliveries" : "Available deliveries",
    sections: [{
      title: active ? "Assigned to you" : "Ready for drivers",
      rows: available.slice(0, 10).map((order) => ({
        id: `d:order:view:${order.id}`,
        title: `#${order.service_number ?? order.number} · ${order.status.replaceAll("_", " ")}`,
        description: `${rand(order.total_cents)} · delivery payout ${rand(Math.round(Number(order.driver_payout ?? 0) * 100))}`,
      })),
    }],
  });
}

async function showParcelList(driverId: string, driver: Driver, reply: Reply, active: boolean) {
  if (driver.is_demo) return reply({ type: "text", body: `Parcel deliveries are not available to demo drivers.${hint}` });
  const admin = supabaseAdmin();
  const query = admin.from("parcel_deliveries")
    .select("id,service_number,status,parcel_size,description,fare_cents,payment_option,payment_status,pickup_address,dropoff_address")
    .in("status", active ? ["assigned", "picked_up", "out_for_delivery"] : ["requested"])
    .order("requested_at", { ascending: true }).limit(50);
  const { data: parcels, error } = active
    ? await query.eq("driver_id", driverId)
    : await query.is("driver_id", null);
  if (error) throw error;
  const eligible = active ? parcels ?? [] : (parcels ?? []).filter((parcel) =>
    (["cash_delivery", "card_delivery"].includes(parcel.payment_option) || parcel.payment_status === "paid")
    && (parcel.payment_option !== "cash_delivery" || (driver.is_cod_enabled && driver.unremitted_cash_debt < 500)),
  );
  if (!eligible.length) {
    return reply({ type: "text", body: active ? `You have no active parcels.${hint}` : `There are no available parcels right now.${hint}` });
  }
  return reply({
    type: "list",
    body: `${active ? "Your active parcels" : "Available parcels"}. Choose one to view details.${hint}`,
    button: active ? "Active parcels" : "Available parcels",
    sections: [{
      title: active ? "Assigned to you" : "Ready for drivers",
      rows: eligible.slice(0, 10).map((parcel) => ({
        id: `d:parcel:view:${parcel.id}`,
        title: `${parcel.service_number} · ${parcel.status.replaceAll("_", " ")}`,
        description: `${parcel.parcel_size} · ${rand(parcel.fare_cents)}`,
      })),
    }],
  });
}

async function showOrder(orderId: string, driverId: string, driver: Driver, reply: Reply) {
  const admin = supabaseAdmin();
  const { data: order, error } = await admin.from("orders")
    .select("id,number,service_number,status,fulfilment,total_cents,delivery_fee_cents,driver_payout,driver_id,group_id,vendor_id,is_demo,is_livestock_order,payment_option,vendors(business_name),order_items(name_snapshot,quantity)")
    .eq("id", orderId).maybeSingle();
  if (error) throw error;
  if (!order) return reply({ type: "text", body: `That delivery could not be found.${hint}` });
  const active = order.driver_id === driverId;
  if (!active && order.driver_id !== null) return reply({ type: "text", body: `That delivery has already been accepted by another driver.${hint}` });
  if (!active && (
    order.is_demo !== driver.is_demo
    || order.fulfilment !== "delivery"
    || !["preparing", "ready"].includes(order.status)
    || (order.is_livestock_order && (!driver.is_livestock_courier || driver.vehicle_type !== "van"))
    || (order.payment_option === "cash_delivery" && (!driver.is_cod_enabled || driver.unremitted_cash_debt >= 500))
  )) {
    return reply({ type: "text", body: `That delivery is no longer available to your driver account.${hint}` });
  }
  const vendor = Array.isArray(order.vendors) ? order.vendors[0] : order.vendors;
  const itemLines = (order.order_items ?? []).map((item) => `${item.quantity}× ${item.name_snapshot}`).join("\n");
  const summary = `Delivery #${order.service_number ?? order.number}\nShop: ${vendor?.business_name ?? "Fetcha vendor"}\n${itemLines}\nOrder total: ${rand(order.total_cents)}\nYour payout: ${rand(Math.round(Number(order.driver_payout ?? 0) * 100))}`;
  if (!active) {
    return reply({
      type: "buttons",
      body: `${summary}\n\nAccept this delivery?${hint}`,
      buttons: [{ id: `d:order:claim:${order.id}`, title: "Accept delivery" }, { id: "d:menu", title: "Back to menu" }],
    });
  }
  const actions = order.status === "ready"
    ? [{ id: `d:order:pickup:${order.id}`, title: "Confirm pickup" }]
    : order.status === "picked_up"
      ? [{ id: `d:order:way:${order.id}`, title: "Start delivery" }]
      : order.status === "out_for_delivery"
        ? [
          { id: `d:order:outside:${order.id}`, title: "I'm outside" },
          { id: `d:order:delivered:${order.id}`, title: "Mark delivered" },
        ]
        : [];
  return reply({
    type: "buttons",
    body: `${summary}\nStatus: ${order.status.replaceAll("_", " ")}${hint}`,
    buttons: [...actions, { id: "d:active", title: "Active deliveries" }].slice(0, 3),
  });
}

async function showParcel(parcelId: string, driverId: string, driver: Driver, reply: Reply) {
  if (driver.is_demo) return reply({ type: "text", body: `Parcel deliveries are not available to demo drivers.${hint}` });
  const admin = supabaseAdmin();
  const { data: parcel, error } = await admin.from("parcel_deliveries")
    .select("id,service_number,status,parcel_size,description,fare_cents,payment_option,payment_status,driver_id,pickup_address,pickup_landmark,dropoff_address,dropoff_landmark,sender_name,recipient_name,payer")
    .eq("id", parcelId).maybeSingle();
  if (error) throw error;
  if (!parcel) return reply({ type: "text", body: `That parcel could not be found.${hint}` });
  const active = parcel.driver_id === driverId;
  if (!active && parcel.driver_id !== null) return reply({ type: "text", body: `That parcel has already been accepted by another driver.${hint}` });
  if (!active && (
    parcel.status !== "requested"
    || (!["cash_delivery", "card_delivery"].includes(parcel.payment_option) && parcel.payment_status !== "paid")
    || (parcel.payment_option === "cash_delivery" && (!driver.is_cod_enabled || driver.unremitted_cash_debt >= 500))
  )) {
    return reply({ type: "text", body: `That parcel is no longer available to your driver account.${hint}` });
  }
  const summary = `Parcel ${parcel.service_number}\n${parcel.parcel_size} · ${parcel.description}\nPickup: ${parcel.pickup_address}${parcel.pickup_landmark ? ` · ${parcel.pickup_landmark}` : ""}\nDrop-off: ${parcel.dropoff_address}${parcel.dropoff_landmark ? ` · ${parcel.dropoff_landmark}` : ""}\nFare: ${rand(parcel.fare_cents)}\nPayment: ${parcel.payment_status}`;
  if (!active) {
    return reply({
      type: "buttons",
      body: `${summary}\n\nAccept this parcel?${hint}`,
      buttons: [{ id: `d:parcel:claim:${parcel.id}`, title: "Accept parcel" }, { id: "d:menu", title: "Back to menu" }],
    });
  }
  let action: { id: string; title: string } | undefined;
  if (parcel.status === "assigned") {
    action = { id: `d:parcel:pickup:${parcel.id}`, title: "Confirm pickup" };
  } else if (parcel.status === "picked_up") {
    action = { id: `d:parcel:way:${parcel.id}`, title: "Start delivery" };
  } else if (parcel.status === "out_for_delivery") {
    action = { id: `d:parcel:delivered:${parcel.id}`, title: "Mark delivered" };
  }
  const paymentAction = parcel.status === "assigned" && parcel.payment_status !== "paid"
    ? parcel.payment_option === "cash_delivery"
      ? { id: `d:parcel:collect_cash:${parcel.id}`, title: "Confirm cash fare" }
      : parcel.payment_option === "card_delivery"
        ? { id: `d:parcel:collect_card:${parcel.id}`, title: "Confirm card fare" }
        : undefined
    : undefined;
  const outsideAction = parcel.status === "out_for_delivery"
    ? { id: `d:parcel:outside:${parcel.id}`, title: "I'm outside" }
    : undefined;
  return reply({
    type: "buttons",
    body: `${summary}\nStatus: ${parcel.status.replaceAll("_", " ")}${hint}`,
    buttons: [...(paymentAction ? [paymentAction] : []), ...(outsideAction ? [outsideAction] : []), ...(action ? [action] : []), { id: "d:active_parcels", title: "Active parcels" }].slice(0, 3),
  });
}

async function claimOrder(orderId: string, driverId: string, reply: Reply) {
  const admin = supabaseAdmin();
  const { data: driver, error: driverError } = await admin.from("driver_profiles")
    .select("is_demo").eq("user_id", driverId).single();
  if (driverError) throw driverError;
  const { data, error } = await admin.rpc("claim_delivery_order", { p_order_id: orderId, p_driver_id: driverId });
  if (error?.message.includes("cod_unavailable")) throw new HttpError(409, "Cash on Delivery is paused until your unremitted cash debt drops below R500.");
  if (error?.message.includes("delivery_unavailable")) throw new HttpError(409, "Another driver has claimed this delivery or it is no longer available. Refresh the list.");
  if (error?.message.includes("livestock_van_required")) throw new HttpError(403, "Live Stock deliveries require Fetcha's dedicated logistics van.");
  if (error?.message.includes("livestock_direct_delivery_only")) throw new HttpError(409, "Complete your current delivery before accepting a Live Stock delivery.");
  if (error) throw error;
  const order = data as { id: string; status: string; delivery_fee_cents: number };
  const { error: eventError } = await admin.from("order_events").insert({
    order_id: orderId,
    actor_id: driverId,
    actor_role: "driver",
    from_status: order.status,
    to_status: order.status,
    note: "claimed on WhatsApp",
  });
  if (eventError) throw eventError;
  if (driver.is_demo) {
    const { error: walletError } = await admin.from("driver_demo_wallet_entries").upsert({
      driver_id: driverId,
      order_id: orderId,
      amount_cents: order.delivery_fee_cents,
      status: "pending",
      memo: "Fictional demo delivery estimate; not withdrawable.",
    }, { onConflict: "driver_id,order_id", ignoreDuplicates: true });
    if (walletError) throw walletError;
  } else {
    await notifyOrderEvent(orderId, "driver_claimed");
  }
  return reply({ type: "text", body: `Delivery accepted. Message ACTIVE to view it and the next step.${hint}` });
}

async function claimParcel(parcelId: string, driverId: string, reply: Reply) {
  const { data, error } = await supabaseAdmin().rpc("claim_parcel_delivery", { p_parcel_id: parcelId, p_driver_id: driverId });
  if (error?.message.includes("cod_unavailable")) throw new HttpError(409, "Parcel cash collection is paused until your unremitted cash debt drops below R500.");
  if (error?.message.includes("parcel_unavailable")) throw new HttpError(409, "Another driver has claimed this parcel. Refresh the list.");
  if (error?.message.includes("parcel_driver_required")) throw new HttpError(403, "Parcel deliveries are not available to demo drivers.");
  if (error) throw error;
  const parcel = data as { id: string; status: string };
  await notifyParcelEvent(parcel.id, "assigned");
  return reply({ type: "text", body: `Parcel accepted. Message ACTIVE PARCELS to view pickup details.${hint}` });
}

async function transitionParcel(parcelId: string, driverId: string, action: "on_the_way" | "driver_outside" | "delivered", pin?: string) {
  const { data, error } = await supabaseAdmin().rpc("transition_parcel_delivery", {
    p_parcel_id: parcelId,
    p_driver_id: driverId,
    p_action: action,
    p_pin: pin ?? null,
    p_pickup_image_paths: [],
  });
  if (error?.message.includes("parcel_driver_mismatch")) throw new HttpError(403, "This parcel is not assigned to you.");
  if (error?.message.includes("parcel_pin_locked")) throw new HttpError(429, "PIN verification is locked. Contact support.");
  if (error?.message.includes("parcel_transition_invalid")) throw new HttpError(409, "This parcel has moved to another step. Refresh your active parcels.");
  if (error) throw error;
  const parcel = data as { id: string; status: string };
  const expectedStatus = action === "on_the_way" ? "out_for_delivery" : action;
  if (parcel.status !== expectedStatus) throw new HttpError(400, "The parcel update could not be confirmed. Refresh your active parcels.");
  return parcel;
}

async function collectParcelPayment(parcelId: string, driverId: string, action: "collect_cash" | "collect_card") {
  const { error } = await supabaseAdmin().rpc("transition_parcel_delivery", {
    p_parcel_id: parcelId,
    p_driver_id: driverId,
    p_action: action,
    p_pin: null,
    p_pickup_image_paths: [],
  });
  if (error?.message.includes("parcel_driver_mismatch")) throw new HttpError(403, "This parcel is not assigned to you.");
  if (error?.message.includes("parcel_transition_invalid")) throw new HttpError(409, "This parcel has moved to another step. Refresh your active parcels.");
  if (error) throw error;
}

async function savePickupPhoto(input: WaIn, parcelId: string, driverId: string) {
  if (input.kind !== "image" || !input.mediaUrl) throw new HttpError(400, "Send a parcel pickup photo as an image.");
  const raw = await zernioProvider.downloadMedia(input);
  if (!["image/jpeg", "image/png", "image/webp"].includes(raw.mime)) throw new HttpError(400, "Pickup photos must be JPEG, PNG or WebP images.");
  const buffer = await sharp(raw.buffer).rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 82 }).toBuffer();
  if (buffer.byteLength > 5_242_880) throw new HttpError(413, "That pickup photo is too large. Send a smaller image.");
  const path = `${driverId}/${parcelId}/pickup/${randomUUID()}.jpg`;
  const { error } = await supabaseAdmin().storage.from("parcel-images").upload(path, buffer, {
    contentType: "image/jpeg",
    upsert: false,
  });
  if (error) throw error;
  return path;
}

async function completeParcelPickup(parcelId: string, driverId: string, paths: string[], pin: string) {
  const { data, error } = await supabaseAdmin().rpc("transition_parcel_delivery", {
    p_parcel_id: parcelId,
    p_driver_id: driverId,
    p_action: "picked_up",
    p_pin: pin,
    p_pickup_image_paths: paths,
  });
  if (error?.message.includes("parcel_driver_mismatch")) throw new HttpError(403, "This parcel is not assigned to you.");
  if (error?.message.includes("parcel_pin_locked")) throw new HttpError(429, "PIN verification is locked. Contact support.");
  if (error?.message.includes("parcel_pin_invalid")) throw new HttpError(400, "That pickup PIN is incorrect. Check it with the sender and try again.");
  if (error?.message.includes("parcel_pickup_photos_required")) throw new HttpError(400, "Send at least one pickup photo before confirming collection.");
  if (error?.message.includes("parcel_transition_invalid")) throw new HttpError(409, "This parcel has moved to another step. Refresh your active parcels.");
  if (error) throw error;
  await notifyParcelEvent(parcelId, "picked_up");
  return data as { id: string; status: string };
}

async function updateDriverTracking(input: WaIn, driverId: string, reply: Reply) {
  const location = input.location;
  if (!location || !Number.isFinite(location.lat) || !Number.isFinite(location.lng)) {
    return reply({ type: "text", body: `Share your current WhatsApp location while an active delivery is underway.${hint}` });
  }
  const admin = supabaseAdmin();
  const { data: orders, error: orderError } = await admin.from("orders")
    .select("id,customer_id").eq("driver_id", driverId).eq("status", "out_for_delivery");
  if (orderError) throw orderError;
  const { error: profileError } = await admin.from("driver_profiles").update({
    last_location: geoPointWkt(location),
    last_seen_at: new Date().toISOString(),
  }).eq("user_id", driverId);
  if (profileError) throw profileError;
  for (const order of orders ?? []) {
    const { error } = await admin.from("order_tracking_locations").upsert({
      order_id: order.id,
      customer_id: order.customer_id,
      driver_id: driverId,
      lat: location.lat,
      lng: location.lng,
      updated_at: new Date(input.timestamp * 1000).toISOString(),
    }, { onConflict: "order_id" });
    if (error) throw error;
  }
  return reply({ type: "text", body: `Your location was shared with customers on ${orders?.length ?? 0} active delivery${orders?.length === 1 ? "" : "ies"}.${hint}` });
}

export async function handleDriverMessage(
  input: WaIn,
  driverId: string,
  session: Session,
  reply: Reply,
  saveState: SaveState,
) {
  const admin = supabaseAdmin();
  const [{ data: driver, error: driverError }, { data: profile, error: profileError }, { data: contact, error: contactError }] = await Promise.all([
    admin.from("driver_profiles").select("is_demo,is_on_duty,is_livestock_courier,vehicle_type,is_cod_enabled,unremitted_cash_debt").eq("user_id", driverId).single(),
    admin.from("profiles").select("phone_e164,phone_verified").eq("id", driverId).single(),
    admin.from("wa_contacts").select("opted_in").eq("phone_e164", input.from).maybeSingle(),
  ]);
  if (driverError) throw driverError;
  if (profileError) throw profileError;
  if (contactError) throw contactError;
  const text = (input.text ?? input.caption ?? "").trim();
  const command = text.toLowerCase();
  const action = input.replyId ?? "";
  const onboarding = await getDriverOnboardingStatus(driverId);
  if (onboarding && !onboarding.complete) {
    const appUrl = process.env.NEXT_PUBLIC_APP_URL;
    const link = appUrl ? new URL("/driver/account", appUrl).toString() : "the Fetcha Driver app";
    return reply({ type: "text", body: `Complete your driver checklist before accepting deliveries. Open ${link}.${hint}` });
  }

  if (session.state === "driver_order_pin") {
    const orderId = session.ctx.orderId;
    if (typeof orderId !== "string" || !/^\d{6}$/.test(text)) return reply({ type: "text", body: `Enter the six-digit customer delivery PIN.${hint}` });
    await transitionOrder({ orderId, to: "delivered", actor: { role: "driver", userId: driverId }, pin: text });
    await saveState(session, "idle", {});
    return reply({ type: "text", body: `Delivery completed. The customer has been notified.${hint}` });
  }
  if (session.state === "driver_parcel_pin") {
    const parcelId = session.ctx.parcelId;
    if (typeof parcelId !== "string" || !/^\d{6}$/.test(text)) return reply({ type: "text", body: `Enter the six-digit recipient delivery PIN.${hint}` });
    await transitionParcel(parcelId, driverId, "delivered", text);
    await notifyParcelEvent(parcelId, "delivered");
    await saveState(session, "idle", {});
    return reply({ type: "text", body: `Parcel delivered. The sender and recipient have been notified.${hint}` });
  }
  if (session.state === "driver_parcel_pickup_pin") {
    const parcelId = session.ctx.parcelId;
    if (typeof parcelId !== "string" || !/^\d{6}$/.test(text)) return reply({ type: "text", body: `Enter the six-digit pickup PIN provided by the sender.${hint}` });
    const pickupImagePaths = Array.isArray(session.ctx.pickupImagePaths)
      ? session.ctx.pickupImagePaths.filter((path): path is string => typeof path === "string")
      : [];
    await saveState(session, "driver_parcel_pickup_photos", { parcelId, pickupPin: text, pickupImagePaths });
    return reply({ type: "text", body: `${pickupImagePaths.length ? "New pickup PIN received. Type DONE to retry." : "Pickup PIN received. Send at least one clear photo showing the parcel at pickup, then type DONE."}${hint}` });
  }
  if (session.state === "driver_parcel_pickup_photos") {
    const parcelId = session.ctx.parcelId;
    const pickupPin = session.ctx.pickupPin;
    const paths = Array.isArray(session.ctx.pickupImagePaths)
      ? session.ctx.pickupImagePaths.filter((path): path is string => typeof path === "string")
      : [];
    if (input.kind === "image") {
      if (typeof parcelId !== "string") throw new Error("Parcel pickup photo session has no parcel ID.");
      if (paths.length >= 5) return reply({ type: "text", body: `You have reached the five-photo limit. Type DONE to confirm pickup.${hint}` });
      const path = await savePickupPhoto(input, parcelId, driverId);
      await saveState(session, "driver_parcel_pickup_photos", { parcelId, pickupImagePaths: [...paths, path] });
      return reply({ type: "text", body: `Pickup photo ${paths.length + 1} saved. Send another or type DONE to confirm pickup.${hint}` });
    }
    if (command !== "done" || typeof parcelId !== "string" || typeof pickupPin !== "string" || paths.length === 0) {
      return reply({ type: "text", body: `Send at least one clear pickup photo, then type DONE.${hint}` });
    }
    try {
      await completeParcelPickup(parcelId, driverId, paths, pickupPin);
    } catch (error) {
      if (error instanceof HttpError && error.message.includes("pickup PIN is incorrect")) {
        await saveState(session, "driver_parcel_pickup_pin", { parcelId, pickupImagePaths: paths });
        return reply({ type: "text", body: `That pickup PIN was incorrect. Check it with the sender and enter the six-digit PIN again. Your photos are saved.${hint}` });
      }
      throw error;
    }
    await saveState(session, "idle", {});
    return reply({ type: "text", body: `Parcel pickup confirmed. Message ACTIVE PARCELS for the next step.${hint}` });
  }

  if (input.kind === "location" && input.location) return updateDriverTracking(input, driverId, reply);
  if (action === "d:menu" || command === "menu") return reply(driverMenu(driver.is_on_duty, Boolean(contact?.opted_in)));
  if (action === "d:help" || command === "help") {
    return reply({ type: "text", body: `Driver WhatsApp actions\n\nAVAILABLE: show available deliveries.\nACTIVE: show your active deliveries.\nPARCELS: show available parcels.\nACTIVE PARCELS: show assigned parcels.\nMENU: show driver settings and alerts.\nShare your current location during a delivery to update tracking. You need to be on duty and opt in to WhatsApp alerts to receive new offers.${hint}` });
  }
  if (action === "d:duty:on" || action === "d:duty:off") {
    const isOnDuty = action === "d:duty:on";
    if (isOnDuty) await requireDriverOnboardingComplete(driverId);
    const { error } = await admin.from("driver_profiles").update({ is_on_duty: isOnDuty }).eq("user_id", driverId);
    if (error) throw error;
    return reply(driverMenu(isOnDuty, Boolean(contact?.opted_in)));
  }
  if (action === "d:alerts:on" || action === "d:alerts:off") {
    await setWhatsAppNotificationPreference({
      userId: driverId,
      phone: profile.phone_e164,
      phoneVerified: profile.phone_verified,
      optedIn: action === "d:alerts:on",
    });
    return reply(driverMenu(driver.is_on_duty, action === "d:alerts:on"));
  }
  if (action === "d:available" || command === "available") return showOrderList(driverId, driver, reply, false);
  if (action === "d:active" || command === "active") return showOrderList(driverId, driver, reply, true);
  if (action === "d:parcels" || command === "parcels") {
    return showParcelList(driverId, driver, reply, false);
  }
  if (action === "d:active_parcels" || command === "active parcels") return showParcelList(driverId, driver, reply, true);
  if (action.startsWith("d:order:view:")) return showOrder(action.slice("d:order:view:".length), driverId, driver, reply);
  if (action.startsWith("d:parcel:view:")) return showParcel(action.slice("d:parcel:view:".length), driverId, driver, reply);
  if (action.startsWith("d:order:claim:")) return claimOrder(action.slice("d:order:claim:".length), driverId, reply);
  if (action.startsWith("d:parcel:claim:")) return claimParcel(action.slice("d:parcel:claim:".length), driverId, reply);
  if (action.startsWith("d:order:pickup:")) {
    const orderId = action.slice("d:order:pickup:".length);
    await transitionOrder({ orderId, to: "picked_up", actor: { role: "driver", userId: driverId } });
    return reply({ type: "text", body: `Pickup confirmed. Message ACTIVE to start the delivery when you are ready.${hint}` });
  }
  if (action.startsWith("d:order:way:")) {
    const orderId = action.slice("d:order:way:".length);
    await transitionOrder({ orderId, to: "out_for_delivery", actor: { role: "driver", userId: driverId } });
    return reply({ type: "text", body: `Delivery started. Share your WhatsApp location to update customer tracking.${hint}` });
  }
  if (action.startsWith("d:order:delivered:")) {
    const orderId = action.slice("d:order:delivered:".length);
    await saveState(session, "driver_order_pin", { orderId });
    return reply({ type: "text", body: `Enter the six-digit customer delivery PIN to complete the delivery.${hint}` });
  }
  if (action.startsWith("d:order:outside:")) {
    const orderId = action.slice("d:order:outside:".length);
    const { error } = await admin.rpc("mark_order_driver_outside", { p_order_id: orderId, p_driver_id: driverId });
    if (error?.message.includes("order_driver_mismatch")) throw new HttpError(403, "This delivery is not assigned to you.");
    if (error?.message.includes("order_transition_invalid")) throw new HttpError(409, "Start the delivery before marking yourself outside.");
    if (error) throw error;
    await notifyOrderEvent(orderId, "driver_outside");
    return reply({ type: "text", body: `You are marked outside. The customer has been notified.${hint}` });
  }
  if (action.startsWith("d:parcel:pickup:")) {
    const parcelId = action.slice("d:parcel:pickup:".length);
    await saveState(session, "driver_parcel_pickup_pin", { parcelId });
    return reply({ type: "text", body: `Ask the sender for the six-digit pickup PIN and enter it here. Then send a pickup photo.${hint}` });
  }
  if (action.startsWith("d:parcel:way:")) {
    const parcelId = action.slice("d:parcel:way:".length);
    await transitionParcel(parcelId, driverId, "on_the_way");
    await notifyParcelEvent(parcelId, "out_for_delivery");
    return reply({ type: "text", body: `Parcel delivery started. Message ACTIVE PARCELS to view it.${hint}` });
  }
  if (action.startsWith("d:parcel:delivered:")) {
    const parcelId = action.slice("d:parcel:delivered:".length);
    await saveState(session, "driver_parcel_pin", { parcelId });
    return reply({ type: "text", body: `Enter the six-digit recipient PIN to complete the parcel delivery.${hint}` });
  }
  if (action.startsWith("d:parcel:collect_cash:") || action.startsWith("d:parcel:collect_card:")) {
    const isCash = action.startsWith("d:parcel:collect_cash:");
    const parcelId = action.slice(isCash ? "d:parcel:collect_cash:".length : "d:parcel:collect_card:".length);
    await collectParcelPayment(parcelId, driverId, isCash ? "collect_cash" : "collect_card");
    await notifyParcelEvent(parcelId, isCash ? "cash_collected" : "card_collected");
    return reply({ type: "text", body: `Parcel fare recorded. Open ACTIVE PARCELS for the next step.${hint}` });
  }
  if (action.startsWith("d:parcel:outside:")) {
    const parcelId = action.slice("d:parcel:outside:".length);
    const { error } = await admin.rpc("mark_parcel_driver_outside", { p_parcel_id: parcelId, p_driver_id: driverId });
    if (error?.message.includes("parcel_driver_mismatch")) throw new HttpError(403, "This parcel is not assigned to you.");
    if (error?.message.includes("parcel_transition_invalid")) throw new HttpError(409, "Start the parcel delivery before marking yourself outside.");
    if (error) throw error;
    await notifyParcelEvent(parcelId, "driver_outside");
    return reply({ type: "text", body: `You are marked outside. The recipient has been notified.${hint}` });
  }
  if (/^(?:menu|help|available|active|parcels|active parcels)$/i.test(command)) {
    return reply(driverMenu(driver.is_on_duty, Boolean(contact?.opted_in)));
  }
  return reply(driverMenu(driver.is_on_duty, Boolean(contact?.opted_in)));
}
