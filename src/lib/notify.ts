import "server-only";
import { randomUUID } from "node:crypto";
import { sendNotification, setVapidDetails } from "web-push";
import { isInvalidFcmToken, sendFcmNotification } from "@/lib/fcm";
import { supabaseAdmin } from "./supabase/admin";
import { sendWa } from "./wa/send";
import { outboxRetry } from "./notification-retry";
import { oneRelation } from "./supabase/relations";
import { getVapidConfig } from "./vapid";
import { getZernioWhatsAppAccountId, zernioRequest } from "./wa/zernio-client";
import { parcelNotificationContent, type ParcelNotificationEvent } from "./parcel-notifications";
import { decryptParcelDropoffPin, decryptParcelPickupPin } from "./crypto";
import { orderNotificationContent } from "./role-notification-content";
import { formatOrderNumber } from "./order-number";
import { sendPush } from "./send-push";
import { publicAppUrl } from "./public-app-url";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function enqueue(phone: string, event: string, payload: Record<string, unknown>, dedupeKey?: string) {
  const row = { channel: "whatsapp", phone_e164: phone, event, payload, ...(dedupeKey ? { dedupe_key: dedupeKey } : {}) };
  const { error } = dedupeKey
    ? await supabaseAdmin().from("notification_outbox").upsert(row, { onConflict: "dedupe_key", ignoreDuplicates: true })
    : await supabaseAdmin().from("notification_outbox").insert(row);
  if (error) throw error;
}

export async function notifyWalletTransfer(input: {
  transferId: string;
  recipientPhone: string;
  recipientName: string;
  senderName: string;
  amountCents: number;
}) {
  const amount = (input.amountCents / 100).toFixed(2);
  await enqueue(
    input.recipientPhone,
    "wallet_transfer_received",
    {
      transferId: input.transferId,
      text: `Hi ${input.recipientName}, R${amount} has been credited to your Fetcha wallet from ${input.senderName}.`,
    },
    `wa:wallet-transfer:${input.transferId}`,
  );
  await dispatchOutbox(1, { channel: "whatsapp", walletTransferId: input.transferId });
}

export async function notifyWalletPinChanged(input: {
  customerId: string;
  phone: string;
  name: string;
  changedExistingPin: boolean;
}) {
  const changeId = randomUUID();
  const dedupeKey = `wa:wallet-pin:${input.customerId}:${changeId}`;
  await enqueue(
    input.phone,
    "wallet_pin_changed",
    {
      changeId,
      text: `Hi ${input.name || "there"}, your Fetcha wallet PIN was ${input.changedExistingPin ? "changed" : "set"}. If you did not do this, contact Fetcha support. We will never ask for or send your PIN on WhatsApp.`,
    },
    dedupeKey,
  );
  await dispatchOutbox(1, { channel: "whatsapp", walletPinChangeId: changeId });
  const { data, error } = await supabaseAdmin().from("notification_outbox")
    .select("status").eq("dedupe_key", dedupeKey).maybeSingle();
  if (error) throw error;
  return data?.status ?? "pending";
}

async function enqueuePush(userId: string, event: string, payload: Record<string, unknown>, dedupeKey: string) {
  const { error } = await supabaseAdmin().from("notification_outbox").upsert({
    channel: "push",
    user_id: userId,
    event,
    payload,
    dedupe_key: dedupeKey,
  }, { onConflict: "dedupe_key", ignoreDuplicates: true });
  if (error) throw error;
}

export async function enqueueAppNotification(input: {
  userId: string;
  role: "vendor" | "driver";
  event: string;
  title: string;
  body: string;
  url: string;
  dedupeKey: string;
  vendorId?: string;
  orderId?: string;
  parcelId?: string;
  ticketId?: string;
}) {
  const { error } = await supabaseAdmin().from("app_notifications").upsert({
    recipient_user_id: input.userId,
    recipient_role: input.role,
    vendor_id: input.vendorId ?? null,
    order_id: input.orderId ?? null,
    parcel_id: input.parcelId ?? null,
    ticket_id: input.ticketId ?? null,
    event: input.event,
    title: input.title,
    body: input.body,
    url: input.url,
    dedupe_key: input.dedupeKey,
  }, { onConflict: "dedupe_key", ignoreDuplicates: true });
  if (error) throw error;
}

export async function notifyOrderEvent(orderId: string, event: string, options: { dispatch?: boolean } = {}) {
  const { data: order, error } = await supabaseAdmin().from("orders")
    .select("id,number,service_number,status,fulfilment,total_cents,customer_id,vendor_id,driver_id,is_demo,delivery_mode,group_id,prep_minutes,vendors(business_name,whatsapp_e164,owner_id,platform_managed),checkout_groups(contact_name,contact_phone_e164,public_code,service_number),order_items(name_snapshot,quantity)")
    .eq("id", orderId).single();
  if (error || !order) throw error ?? new Error("Order notification target was not found.");
  const vendor = oneRelation(order.vendors);
  const group = oneRelation(order.checkout_groups);
  if (!vendor || !group) throw new Error("Order notification details are incomplete.");
  const orderItems = order.order_items as { name_snapshot: string; quantity: number }[];
  const orderNumber = formatOrderNumber(order);
  const items = orderItems.map((item) => `${item.quantity}× ${item.name_snapshot}`).join(", ");
  const itemCount = orderItems.reduce((count, item) => count + item.quantity, 0);
  if (vendor.platform_managed) {
    const { data: admins, error: adminsError } = await supabaseAdmin().from("profiles").select("id").eq("role", "admin");
    if (adminsError) throw adminsError;
    const title = event === "awaiting_vendor" ? "New managed-shop order" : `Managed order ${event.replaceAll("_", " ")}`;
    for (const admin of admins ?? []) {
      await enqueuePush(admin.id, event, {
        title,
        body: `#${orderNumber} · ${vendor.business_name} · ${items}`,
        url: "/admin/managed-orders",
      }, `push:${orderId}:admin:${admin.id}:${event}`);
    }
  }
  if (event === "awaiting_vendor") {
    const autoAccepted = order.status !== "awaiting_vendor" && order.status !== "confirmed";
    if (vendor.whatsapp_e164) {
      await enqueue(vendor.whatsapp_e164, event, { kind: "vendor_new_order", autoAccepted, orderId, number: orderNumber, items, itemCount, total: order.total_cents }, `wa:${orderId}:vendor:${event}`);
    }
    await enqueue(group.contact_phone_e164, event, { orderId, text: `${vendor.business_name} received your order #${orderNumber}. We’ll keep you updated.`, template: "customer_order_confirmed", vars: [group.contact_name, `#${orderNumber}`] }, `wa:${orderId}:customer:${event}`);
    if (vendor.owner_id) {
      await enqueuePush(vendor.owner_id, event, { title: autoAccepted ? "Order auto-accepted" : "New order", body: `Order #${orderNumber} · ${items}`, url: "/vendor/orders" }, `push:${orderId}:vendor:${event}`);
      const content = orderNotificationContent({ role: "vendor", event, orderNumber, autoAccepted });
      if (content) await enqueueAppNotification({
        userId: vendor.owner_id, role: "vendor", event, ...content, vendorId: order.vendor_id, orderId,
        dedupeKey: `app:${orderId}:vendor:${event}`,
      });
    }
    await enqueuePush(order.customer_id, event, { title: "Order received", body: `${vendor.business_name} received order #${orderNumber}.`, url: `/orders/${orderId}` }, `push:${orderId}:customer:${event}`);
    if (order.fulfilment === "delivery") {
      const { data: drivers, error: driversError } = await supabaseAdmin().from("driver_profiles")
        .select("user_id").eq("is_on_duty", true).eq("is_demo", order.is_demo);
      if (driversError) throw driversError;
      let eligibleDrivers = drivers ?? [];
      if (order.delivery_mode === "own") {
        const { data: memberships, error: membershipsError } = await supabaseAdmin().from("store_drivers")
          .select("driver_id")
          .eq("vendor_id", order.vendor_id)
          .eq("status", "approved");
        if (membershipsError) throw membershipsError;
        const approvedIds = new Set((memberships ?? []).map((membership) => membership.driver_id));
        eligibleDrivers = eligibleDrivers.filter((driver) => approvedIds.has(driver.user_id));
      } else {
        const { data: approved, error: approvedError } = await supabaseAdmin().from("store_drivers")
          .select("driver_id").eq("status", "approved");
        if (approvedError) throw approvedError;
        const approvedIds = new Set((approved ?? []).map((membership) => membership.driver_id));
        eligibleDrivers = eligibleDrivers.filter((driver) => !approvedIds.has(driver.user_id));
      }
      const driverIds = eligibleDrivers.map((driver) => driver.user_id);
      const [profilesResult, contactsResult] = driverIds.length
        ? await Promise.all([
            supabaseAdmin().from("profiles").select("id,phone_e164,phone_verified").in("id", driverIds),
            supabaseAdmin().from("wa_contacts").select("user_id,opted_in").in("user_id", driverIds),
          ])
        : [{ data: [], error: null }, { data: [], error: null }];
      if (profilesResult.error) throw profilesResult.error;
      if (contactsResult.error) throw contactsResult.error;
      const driverProfiles = new Map((profilesResult.data ?? []).map((profile) => [profile.id, profile]));
      const whatsappPreferences = new Map((contactsResult.data ?? []).map((contact) => [contact.user_id, contact.opted_in]));
      for (const driver of eligibleDrivers) {
        await enqueuePush(driver.user_id, "delivery_available", {
          title: "Delivery available",
          body: `Order #${orderNumber} from ${vendor.business_name} is ready for a driver.`,
          url: "/driver",
        }, `push:${orderId}:driver:${driver.user_id}:ready`);
        const content = orderNotificationContent({ role: "driver", event: "delivery_available", orderNumber, vendorName: vendor.business_name });
        if (content) await enqueueAppNotification({
          userId: driver.user_id, role: "driver", event: "delivery_available", ...content, orderId,
          dedupeKey: `app:${orderId}:driver:${driver.user_id}:delivery_available`,
        });
        const profile = driverProfiles.get(driver.user_id);
        if (profile?.phone_verified && profile.phone_e164 && whatsappPreferences.get(driver.user_id) === true) {
          await enqueue(profile.phone_e164, "delivery_available", {
            orderId,
            text: `A delivery from ${vendor.business_name} is available. Open Fetcha Driver to view and accept it.`,
            template: "driver_delivery_available",
            vars: [`#${orderNumber}`, vendor.business_name],
          }, `wa:${orderId}:driver:${driver.user_id}:delivery_available`);
        }
      }
    }
  } else if (event === "vendor_reminder") {
    if (vendor.whatsapp_e164) {
      await enqueue(vendor.whatsapp_e164, event, { kind: "vendor_new_order", orderId, number: orderNumber, items, itemCount, total: order.total_cents }, `wa:${orderId}:vendor_reminder`);
    }
    if (vendor.owner_id) {
      await enqueuePush(vendor.owner_id, event, { title: "Order needs your response", body: `Order #${orderNumber} is waiting.`, url: "/vendor/orders" }, `push:${orderId}:vendor_reminder`);
      const content = orderNotificationContent({ role: "vendor", event, orderNumber });
      if (content) await enqueueAppNotification({
        userId: vendor.owner_id, role: "vendor", event, ...content, vendorId: order.vendor_id, orderId,
        dedupeKey: `app:${orderId}:vendor:${event}`,
      });
    }
  } else if (event === "ready") {
    const { data: pin, error: pinError } = await supabaseAdmin().from("order_pins").select("pin").eq("order_id", orderId).eq("kind", "customer").single();
    if (pinError) throw pinError;
    if (order.fulfilment === "delivery") {
      const { data: pickupPin, error: pickupPinError } = await supabaseAdmin().from("order_pins")
        .select("pin").eq("order_id", orderId).eq("kind", "pickup").single();
      if (pickupPinError) throw pickupPinError;
      if (vendor.whatsapp_e164) {
        await enqueue(vendor.whatsapp_e164, event, {
          orderId,
          text: `Order #${orderNumber} is ready for driver pickup. Before handing over the order, ask the driver to show their Fetcha app and match this pickup code: ${pickupPin.pin}.`,
          template: "vendor_driver_pickup",
          vars: [`#${orderNumber}`, pickupPin.pin],
        }, `wa:${orderId}:vendor:${event}:pickup-code`);
      }
    }
    await enqueue(group.contact_phone_e164, event, {
      orderId,
      text: order.fulfilment === "collection"
        ? `Your order #${orderNumber} is ready at ${vendor.business_name}. Your collection code is ${pin.pin}. Show it to the vendor.`
        : `Your order #${orderNumber} is ready. Your delivery code is ${pin.pin}. Give it to the driver only when your food arrives.`,
      template: "customer_order_ready",
      vars: [group.contact_name, `#${orderNumber}`, pin.pin],
    }, `wa:${orderId}:customer:${event}`);
    await enqueuePush(order.customer_id, event, { title: "Your food is ready", body: `${vendor.business_name} has your order ready.`, url: `/orders/${orderId}` }, `push:${orderId}:customer:${event}`);
  } else if (event === "preparing") {
    await enqueue(group.contact_phone_e164, event, {
      orderId,
      text: `${vendor.business_name} accepted your order #${orderNumber}${order.prep_minutes ? ` (about ${order.prep_minutes} minutes)` : ""}.`,
      template: "customer_order_accepted",
      vars: [group.contact_name, `#${orderNumber}`],
    }, `wa:${orderId}:customer:${event}`);
    await enqueuePush(order.customer_id, event, { title: "Order accepted", body: `${vendor.business_name} is preparing order #${orderNumber}.`, url: `/orders/${orderId}` }, `push:${orderId}:customer:${event}`);
  } else if (event === "picked_up") {
    await enqueue(group.contact_phone_e164, event, {
      orderId,
      text: `Your driver has picked up order #${orderNumber}.`,
      template: "customer_order_picked_up",
      vars: [group.contact_name, `#${orderNumber}`],
    }, `wa:${orderId}:customer:${event}`);
    await enqueuePush(order.customer_id, event, { title: "Your driver picked up the order", body: `Your driver has picked up order #${orderNumber}.`, url: `/orders/${orderId}` }, `push:${orderId}:customer:${event}`);
  } else if (event === "out_for_delivery") {
    await enqueue(group.contact_phone_e164, event, { orderId, text: `Your driver is on the way with order #${orderNumber}.`, template: "customer_on_the_way", vars: [group.contact_name, `#${orderNumber}`] }, `wa:${orderId}:customer:${event}`);
    await enqueuePush(order.customer_id, event, { title: "Your driver is on the way", body: `Order #${orderNumber} is on its way.`, url: `/orders/${orderId}` }, `push:${orderId}:customer:${event}`);
  } else if (event === "driver_outside") {
    const text = `Your driver is outside with order #${orderNumber}. Please meet them now.`;
    await enqueue(group.contact_phone_e164, event, {
      orderId,
      text,
      template: "customer_driver_outside",
      vars: [group.contact_name, `#${orderNumber}`],
    }, `wa:${orderId}:customer:${event}`);
    await enqueuePush(order.customer_id, event, { title: "Your driver is outside", body: text, url: `/orders/${orderId}` }, `push:${orderId}:customer:${event}`);
  } else if (["delivered", "collected", "declined", "cancelled", "expired", "no_show"].includes(event)) {
    const unsuccessful = ["declined", "cancelled", "expired"].includes(event);
    const text = unsuccessful
      ? `${vendor.business_name} could not fulfil order #${orderNumber}. Any payment will be refunded.`
      : event === "no_show"
        ? `Order #${orderNumber} was marked as not collected.`
      : `Order #${orderNumber} has been ${event}. Thanks for ordering with Fetcha.`;
    await enqueue(group.contact_phone_e164, event, {
      orderId,
      text,
      template: unsuccessful ? "customer_order_declined" : event === "no_show" ? "customer_order_not_collected" : "customer_order_completed",
      vars: unsuccessful || event === "no_show"
        ? [group.contact_name, `#${orderNumber}`]
        : [group.contact_name, `#${orderNumber}`, event],
    }, `wa:${orderId}:customer:${event}`);
    await enqueuePush(order.customer_id, event, { title: "Order update", body: text, url: `/orders/${orderId}` }, `push:${orderId}:customer:${event}`);
  } else if (event === "driver_claimed") {
    if (vendor.owner_id) {
      await enqueuePush(vendor.owner_id, event, { title: "Driver claimed delivery", body: `A driver has claimed order #${orderNumber}.`, url: "/vendor/orders" }, `push:${orderId}:vendor:${event}`);
      const content = orderNotificationContent({ role: "vendor", event, orderNumber });
      if (content) await enqueueAppNotification({
        userId: vendor.owner_id, role: "vendor", event, ...content, vendorId: order.vendor_id, orderId,
        dedupeKey: `app:${orderId}:vendor:${event}`,
      });
    }
    if (order.driver_id) {
      const content = orderNotificationContent({ role: "driver", event, orderNumber });
      if (content) {
        await enqueuePush(order.driver_id, event, content, `push:${orderId}:driver:${event}`);
        await enqueueAppNotification({
          userId: order.driver_id, role: "driver", event, ...content, orderId,
          dedupeKey: `app:${orderId}:driver:${order.driver_id}:${event}`,
        });
      }
    }
  }
  if (options.dispatch !== false) {
    await dispatchOutbox(10, { channel: "whatsapp", orderId });
    await dispatchOutbox(50, { channel: "push", orderId });
  }
}

export async function notifyParcelEvent(
  parcelId: string,
  event: ParcelNotificationEvent,
  pins: { pickupPin?: string; dropoffPin?: string } = {},
  options: { dispatch?: boolean } = {},
) {
  const { data: parcel, error } = await supabaseAdmin().from("parcel_deliveries")
    .select("id,service_number,customer_id,driver_id,status,payer,sender_name,sender_phone_e164,recipient_name,recipient_phone_e164,whatsapp_updates_enabled,tracking_token,pickup_pin_encrypted,dropoff_pin_encrypted")
    .eq("id", parcelId).single();
  if (error || !parcel) throw error ?? new Error("Parcel notification target was not found.");

  const trackingUrl = publicAppUrl(`/parcels/track/${parcel.tracking_token}`);
  const eventPins = { ...pins, dropoffPin: event === "requested" ? undefined : pins.dropoffPin };
  if (event === "assigned" && parcel.driver_id) {
    await enqueueAppNotification({
      userId: parcel.driver_id,
      role: "driver",
      event,
      title: "Parcel assigned",
      body: "A new parcel delivery has been assigned to you.",
      url: "/driver/active",
      parcelId,
      dedupeKey: `app:parcel:${parcelId}:driver:assigned`,
    });
  }
  if (!eventPins.pickupPin && event === "requested" && parcel.pickup_pin_encrypted) {
    eventPins.pickupPin = decryptParcelPickupPin(parcel.pickup_pin_encrypted);
  }
  if (!eventPins.dropoffPin && ["picked_up", "out_for_delivery", "driver_outside"].includes(event) && parcel.dropoff_pin_encrypted) {
    eventPins.dropoffPin = decryptParcelDropoffPin(parcel.dropoff_pin_encrypted);
  }
  const recipients = [
    { party: "sender" as const, name: parcel.sender_name, phone: parcel.sender_phone_e164 },
    { party: "recipient" as const, name: parcel.recipient_name, phone: parcel.recipient_phone_e164 },
  ];
  const queuedPhones = new Set<string>();
  const senderUpdate = parcelNotificationContent({
    event,
    party: "sender",
    name: parcel.sender_name,
    parcelId,
    serviceNumber: parcel.service_number,
    trackingUrl,
    ...eventPins,
    payer: parcel.payer,
  });

  if (parcel.whatsapp_updates_enabled) {
    for (const recipient of recipients) {
      if (queuedPhones.has(recipient.phone)) continue;
      queuedPhones.add(recipient.phone);
      const content = parcelNotificationContent({
        event,
        party: recipient.party,
        name: recipient.name,
        parcelId,
        serviceNumber: parcel.service_number,
        trackingUrl,
        ...eventPins,
        payer: parcel.payer,
      });
      await enqueue(recipient.phone, event, { parcelId, ...content }, `wa:parcel:${parcelId}:${recipient.party}:${event}`);
    }
  }

  const pushTitle = event === "requested"
    ? "Parcel requested"
    : event === "assigned"
      ? "Parcel driver found"
      : event === "cash_collected" || event === "card_collected"
        ? "Parcel fare collected"
        : event === "picked_up"
          ? "Parcel picked up"
          : event === "driver_outside"
            ? "The parcel driver is outside"
            : event === "delivered"
              ? "Parcel delivered"
              : event === "out_for_delivery"
                ? "Parcel on the way"
                : "Parcel update";
  await enqueuePush(parcel.customer_id, event, {
    parcelId,
    title: pushTitle,
    body: senderUpdate.text,
    url: `/parcels/${parcelId}`,
  }, `push:parcel:${parcelId}:${event}`);
  if (options.dispatch !== false) {
    await dispatchOutbox(10, { channel: "whatsapp", parcelId });
    await dispatchOutbox(10, { channel: "push", parcelId });
  }
}

export async function processNewVendorOrder(orderId: string, alreadyAccepted = false) {
  const { data: order, error: orderError } = await supabaseAdmin().from("orders")
    .select("id,status,vendor_id,vendors(platform_managed)").eq("id", orderId).single();
  if (orderError) throw orderError;
  if (order.status === "scheduled") return;
  const vendor = oneRelation(order.vendors);
  let result: { accepted?: boolean; status?: string } | null = null;
  if (!alreadyAccepted && !vendor?.platform_managed) {
    const { data, error } = await supabaseAdmin().rpc("auto_accept_vendor_order", { p_order: orderId });
    if (error) throw error;
    result = data as { accepted?: boolean; status?: string } | null;
  }
  await notifyOrderEvent(orderId, "awaiting_vendor");
  if (result?.accepted || alreadyAccepted) {
    const { data: order, error } = await supabaseAdmin().from("orders").select("status").eq("id", orderId).single();
    if (error) throw error;
    if (order.status === "preparing" || order.status === "ready") await notifyOrderEvent(orderId, order.status);
  }
}

export async function advanceVendorOrderQueue(vendorId: string) {
  const { data: vendor, error: vendorError } = await supabaseAdmin().from("vendors")
    .select("platform_managed").eq("id", vendorId).single();
  if (vendorError) throw vendorError;
  if (vendor.platform_managed) return 0;
  const { data: waiting, error } = await supabaseAdmin().from("orders")
    .select("id").eq("vendor_id", vendorId).in("status", ["confirmed", "awaiting_vendor"])
    .order("awaiting_since", { ascending: true, nullsFirst: false }).order("created_at", { ascending: true });
  if (error) throw error;
  let advanced = 0;
  for (const order of waiting ?? []) {
    const { data, error: acceptError } = await supabaseAdmin().rpc("auto_accept_vendor_order", { p_order: order.id });
    if (acceptError) throw acceptError;
    const result = data as { accepted?: boolean } | null;
    if (!result?.accepted) break;
    await processNewVendorOrder(order.id, true);
    advanced += 1;
  }
  return advanced;
}

export async function recoverVendorOrderNotifications() {
  const admin = supabaseAdmin();
  const { data: failed, error } = await admin.from("notification_outbox")
    .select("id,payload")
    .eq("channel", "whatsapp")
    .eq("event", "awaiting_vendor")
    .eq("status", "failed")
    .ilike("error", "%vendor_new_order%was not found%")
    .contains("payload", { kind: "vendor_new_order" })
    .order("created_at", { ascending: true })
    .limit(100);
  if (error) throw error;
  if (!failed?.length) return 0;

  const accountId = await getZernioWhatsAppAccountId();
  const result = await zernioRequest(`/whatsapp/templates?accountId=${encodeURIComponent(accountId)}&name=vendor_new_order&language=en`);
  if (!isRecord(result) || !Array.isArray(result.templates)) {
    throw new Error("Zernio returned an invalid vendor order template list.");
  }
  const isApproved = result.templates.some((template) =>
    isRecord(template) && template.name === "vendor_new_order" && template.language === "en" && template.status === "APPROVED",
  );
  if (!isApproved) return 0;

  const messages = failed.flatMap((message) => {
    const orderId = isRecord(message.payload) ? message.payload.orderId : null;
    return typeof orderId === "string" ? [{ id: message.id, orderId }] : [];
  });
  const orderIds = [...new Set(messages.map((message) => message.orderId))];
  if (!orderIds.length) return 0;
  const { data: waitingOrders, error: waitingError } = await admin.from("orders")
    .select("id").in("id", orderIds).in("status", ["confirmed", "awaiting_vendor"]);
  if (waitingError) throw waitingError;
  const waitingIds = new Set((waitingOrders ?? []).map((order) => order.id));
  const messageIds = messages.filter((message) => waitingIds.has(message.orderId)).map((message) => message.id);
  if (!messageIds.length) return 0;

  const { data: recovered, error: recoveryError } = await admin.from("notification_outbox")
    .update({ status: "pending", attempts: 0, error: null, next_attempt_at: new Date().toISOString() })
    .in("id", messageIds).eq("status", "failed").select("id");
  if (recoveryError) throw recoveryError;
  return recovered?.length ?? 0;
}

export async function dispatchShopListNotifications(shopListId: string) {
  try {
    await Promise.all([
      dispatchOutbox(20, { channel: "push", shopListId }),
      dispatchOutbox(20, { channel: "whatsapp", shopListId }),
    ]);
  } catch (error) {
    console.error("Could not immediately dispatch Shop List notifications; the outbox will retry them.", {
      shopListId,
      error,
    });
  }
}

export async function notifyShopRunDriverOutside(runId: string) {
  const admin = supabaseAdmin();
  const { data: run, error: runError } = await admin.from("shop_runs")
    .select("id,list_id,shop_lists(id,name,owner_id,delivery_phone_e164)")
    .eq("id", runId).single();
  if (runError) throw runError;
  const list = oneRelation(run.shop_lists);
  if (!list) throw new Error("Shop Run notification is missing its Shop List.");
  const { data: customer, error: customerError } = await admin.from("profiles")
    .select("id,full_name,phone_e164").eq("id", list.owner_id).single();
  if (customerError) throw customerError;

  const text = `Your shopper is outside with "${list.name}". Please meet them now.`;
  const dedupeKey = `shop-run:${runId}:driver-outside`;
  const payload = { text, shopListId: list.id };
  const phone = list.delivery_phone_e164 ?? customer.phone_e164;
  if (phone) {
    await enqueue(phone, "shop_list_driver_outside", payload, `wa:${dedupeKey}`);
  }
  await enqueuePush(customer.id, "shop_list_driver_outside", {
    title: "Your shopper is outside",
    body: text,
    url: `/shop-lists/${list.id}`,
    shopListId: list.id,
  }, `push:${dedupeKey}`);
  await dispatchShopListNotifications(list.id);
}

export async function dispatchOutbox(limit = 50, options: { channel?: "push" | "whatsapp"; vendorOrdersOnly?: boolean; orderId?: string; parcelId?: string; shopListId?: string; walletTransferId?: string; walletPinChangeId?: string } = {}) {
  const admin = supabaseAdmin();
  let query = admin.from("notification_outbox").select("*").eq("status", "pending")
    .lte("next_attempt_at", new Date().toISOString()).order("created_at");
  if (options.channel) query = query.eq("channel", options.channel);
  if (options.vendorOrdersOnly) query = query.contains("payload", { kind: "vendor_new_order" });
  if (options.orderId) {
    query = options.channel === "push"
      ? query.like("dedupe_key", `push:${options.orderId}:%`)
      : query.contains("payload", { orderId: options.orderId });
  }
  if (options.parcelId) query = query.contains("payload", { parcelId: options.parcelId });
  if (options.shopListId) query = query.contains("payload", { shopListId: options.shopListId });
  if (options.walletTransferId) query = query.contains("payload", { transferId: options.walletTransferId });
  if (options.walletPinChangeId) query = query.contains("payload", { changeId: options.walletPinChangeId });
  const { data: messages, error } = await query.limit(limit);
  if (error) throw error;
  for (const message of messages ?? []) {
    try {
      const payload = message.payload as { text?: string; template?: string; vars?: string[]; kind?: string; autoAccepted?: boolean; orderId?: string; number?: number | string; items?: string; itemCount?: number; total?: number; shopListId?: string; title?: string; body?: string; url?: string };
      if (message.channel === "push") {
        if (!message.user_id) throw new Error("Push notification is missing its recipient.");
        const { data: subscriptions, error: subscriptionsError } = await admin.from("push_subscriptions")
          .select("id,kind,endpoint,keys").eq("user_id", message.user_id);
        if (subscriptionsError) throw subscriptionsError;
        const payload = message.payload as { title?: string; body?: string; url?: string };
        try {
          const result = await sendPush(message.user_id, {
            title: payload.title ?? "Fetcha update",
            body: payload.body ?? "You have a new update from Fetcha.",
            url: payload.url ?? "/",
          });
          if (result.failed > 0) {
            console.warn("Some Firebase web push notifications could not be delivered.", {
              userId: message.user_id,
              failed: result.failed,
            });
          }
        } catch (pushError) {
          console.error("Firebase web push delivery failed; continuing with existing push channels.", {
            userId: message.user_id,
            error: pushError instanceof Error ? pushError.message : String(pushError),
          });
        }
        if (!subscriptions?.length) {
          const { error: sentError } = await admin.from("notification_outbox").update({
            status: "sent",
            sent_at: new Date().toISOString(),
            attempts: message.attempts + 1,
          }).eq("id", message.id);
          if (sentError) throw sentError;
          continue;
        }
        const webSubscriptions = subscriptions.filter((subscription) => subscription.kind === "webpush");
        const fcmSubscriptions = subscriptions.filter((subscription) => subscription.kind === "fcm");
        let webPushSent = 0;
        let fcmSent = 0;
        let expiredSubscriptionsRemoved = 0;
        if (webSubscriptions.length) {
          const { publicKey, privateKey, subject } = getVapidConfig();
          if (!publicKey || !privateKey) throw new Error("Web Push VAPID keys are not configured.");
          setVapidDetails(subject, publicKey, privateKey);
          for (const subscription of webSubscriptions) {
            try {
              await sendNotification(
                { endpoint: subscription.endpoint, keys: subscription.keys as { p256dh: string; auth: string } },
                JSON.stringify(payload),
              );
              webPushSent += 1;
            } catch (sendError) {
              const statusCode = sendError instanceof Error && "statusCode" in sendError ? sendError.statusCode : undefined;
              if (statusCode === 404 || statusCode === 410) {
                const { error: deleteError } = await admin.from("push_subscriptions").delete().eq("id", subscription.id);
                if (deleteError) throw deleteError;
                expiredSubscriptionsRemoved += 1;
                continue;
              }
              throw sendError;
            }
          }
        }
        for (const subscription of fcmSubscriptions) {
          try {
            await sendFcmNotification(subscription.endpoint, {
              title: payload.title ?? "Fetcha update",
              body: payload.body ?? "You have a new update from Fetcha.",
              url: payload.url ?? "/",
            });
            fcmSent += 1;
          } catch (sendError) {
            if (isInvalidFcmToken(sendError)) {
              const { error: deleteError } = await admin.from("push_subscriptions").delete().eq("id", subscription.id);
              if (deleteError) throw deleteError;
              expiredSubscriptionsRemoved += 1;
              continue;
            }
            throw sendError;
          }
        }
        const pushDevices = webSubscriptions.length + fcmSubscriptions.length;
        const pushDelivered = webPushSent + fcmSent;
        console.info("Push notification delivery completed.", {
          userId: message.user_id,
          status: pushDelivered > 0 ? "success" : pushDevices === 0 ? "no_subscriptions" : "no_delivery",
          pushDevices,
          pushDelivered,
          webPushSent,
          fcmSent,
          expiredSubscriptionsRemoved,
        });
      } else {
        const { data: contact, error: contactError } = await admin.from("wa_contacts")
          .select("opted_in").eq("phone_e164", message.phone_e164).maybeSingle();
        if (contactError) throw contactError;
        if (contact && !contact.opted_in) {
          const { error: skippedError } = await admin.from("notification_outbox").update({ status: "skipped" }).eq("id", message.id);
          if (skippedError) throw skippedError;
          continue;
        }
        if (payload.kind === "vendor_new_order") {
          const template = { name: "vendor_new_order", vars: [String(payload.number), String(payload.itemCount ?? payload.items?.split(",").length ?? 0), (Number(payload.total) / 100).toFixed(2)] };
          if (payload.autoAccepted) {
            await sendWa(message.phone_e164!, {
              type: "text",
              body: `Fetcha order #${payload.number} was automatically accepted and is ready to prepare.\n${payload.items}\nTotal: R${(Number(payload.total) / 100).toFixed(2)}\nOpen the vendor app to update its status.`,
            }, template, message.id);
          } else {
            await sendWa(message.phone_e164!, {
              type: "buttons",
              body: `New Fetcha order #${payload.number}\n${payload.items}\nTotal: R${(Number(payload.total) / 100).toFixed(2)}\nChoose an action or reply ORDERS to view all orders.`,
              buttons: [
                { id: `ord:acc:${payload.orderId}`, title: "Accept" },
                { id: `ord:dec:${payload.orderId}`, title: "Decline" },
              ],
            }, template, message.id, { fallbackOnAnySendError: true });
          }
        } else {
          let text = payload.text ?? "Fetcha has an update for your order.";
          if (message.event === "shop_list_claimed") {
            if (!payload.shopListId) throw new Error("Shop List acceptance notification is missing its list ID.");
            const path = `/shop-lists/${payload.shopListId}`;
            const link = publicAppUrl(path);
            text = text.includes(path)
              ? text.replace(path, link)
              : `${text}\nOpen your Shop List: ${link}`;
          }
          await sendWa(message.phone_e164!, { type: "text", body: text }, payload.template ? { name: payload.template, vars: payload.vars ?? [] } : undefined, message.id);
        }
      }
      const { error: updateError } = await admin.from("notification_outbox").update({ status: "sent", sent_at: new Date().toISOString(), attempts: message.attempts + 1 }).eq("id", message.id);
      if (updateError) throw updateError;
    } catch (sendError) {
      if (/whatsapp_template_unavailable|Approved WhatsApp template|template_lookup|template.{0,30}(?:not found|unavailable)/i.test(String(sendError))) {
        const { error: updateError } = await admin.from("notification_outbox").update({
          attempts: message.attempts + 1,
          error: String(sendError).slice(0, 500),
          status: "skipped",
          sent_at: null,
        }).eq("id", message.id);
        if (updateError) throw updateError;
        continue;
      }
      const attempt = message.attempts + 1;
      const retry = outboxRetry(attempt);
      const { error: updateError } = await admin.from("notification_outbox").update({
        attempts: attempt,
        error: String(sendError).slice(0, 500),
        status: retry.status,
        ...(retry.nextAttemptAt ? { next_attempt_at: retry.nextAttemptAt } : {}),
      }).eq("id", message.id);
      if (updateError) throw updateError;
      console.error("Notification outbox delivery failed.", { messageId: message.id, channel: message.channel, attempt, error: String(sendError) });
    }
  }
}
