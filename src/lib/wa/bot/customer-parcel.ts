import "server-only";
import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import sharp from "sharp";
import { z } from "zod";
import { HttpError } from "@/lib/errors";
import { encryptParcelDropoffPin, encryptParcelPickupPin } from "@/lib/crypto";
import { normalizePhone } from "@/lib/phone";
import { assertPaymentProviderReady, getPayments, paymentAccountingProvider } from "@/lib/payments";
import { paymentOptionRoute } from "@/lib/payments/options";
import { parcelQuote } from "@/lib/parcel-pricing";
import { notifyParcelEvent } from "@/lib/notify";
import { supabaseAdmin } from "@/lib/supabase/admin";
import type { WaIn } from "../types";
import { zernioProvider } from "../zernio";

const pinHash = (pin: string) => createHash("sha256").update(pin).digest("hex");

export const WhatsAppParcelDraft = z.object({
  parcelSize: z.enum(["small", "medium", "large"]),
  description: z.string().trim().min(3).max(240),
  pickupAddress: z.string().trim().min(5).max(240),
  pickupLat: z.number().min(-90).max(90),
  pickupLng: z.number().min(-180).max(180),
  dropoffAddress: z.string().trim().min(5).max(240),
  dropoffLat: z.number().min(-90).max(90),
  dropoffLng: z.number().min(-180).max(180),
  recipientName: z.string().trim().min(2).max(100),
  recipientPhone: z.string().trim().min(7).max(32),
  imagePaths: z.array(z.string().min(1).max(300)).min(1).max(5),
  paymentOption: z.enum(["cash_delivery", "wallet", "card"]),
  email: z.string().trim().email().max(254).optional(),
});

export type WhatsAppParcelDraft = z.infer<typeof WhatsAppParcelDraft>;

async function queueParcelRequestUpdate(parcelId: string, pickupPin: string) {
  try {
    await notifyParcelEvent(parcelId, "requested", { pickupPin });
    return undefined;
  } catch (error) {
    console.error("WhatsApp parcel updates could not be queued.", { parcelId, error: String(error) });
    return "The parcel was created, but WhatsApp updates could not be queued. You can still share the tracking link.";
  }
}

export async function saveWhatsAppParcelPhoto(input: WaIn, customerId: string) {
  if (input.kind !== "image" || !input.mediaUrl) throw new HttpError(400, "Send the parcel photo as an image.");
  const raw = await zernioProvider.downloadMedia(input);
  if (!["image/jpeg", "image/png", "image/webp"].includes(raw.mime)) {
    throw new HttpError(400, "Parcel photos must be JPEG, PNG or WebP images.");
  }
  const buffer = await sharp(raw.buffer).rotate()
    .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 82 }).toBuffer();
  if (buffer.byteLength > 5_242_880) throw new HttpError(413, "That parcel photo is too large. Send a smaller image.");
  const path = `${customerId}/whatsapp/${randomUUID()}.jpg`;
  const { error } = await supabaseAdmin().storage.from("parcel-images").upload(path, buffer, {
    contentType: "image/jpeg",
    upsert: false,
  });
  if (error) throw error;
  return path;
}

export async function createWhatsAppParcel(customerId: string, appUrl: string, untrustedDraft: unknown) {
  const draft = WhatsAppParcelDraft.parse(untrustedDraft);
  const { data: sender, error: senderError } = await supabaseAdmin().from("profiles")
    .select("full_name,phone_e164").eq("id", customerId).single();
  if (senderError) throw senderError;
  const normalizedSender = normalizePhone(sender.phone_e164 ?? "");
  const normalizedRecipient = normalizePhone(draft.recipientPhone);
  if (!normalizedSender || !normalizedRecipient) {
    throw new HttpError(400, "Enter valid South African WhatsApp numbers for the sender and recipient.");
  }

  const admin = supabaseAdmin();
  const quote = parcelQuote(draft.parcelSize);
  const appBaseUrl = new URL(appUrl).origin;
  const route = paymentOptionRoute(draft.paymentOption);
  const trackingToken = randomBytes(32).toString("hex");
  const pickupPin = String(randomInt(100000, 1000000));
  const dropoffPin = String(randomInt(100000, 1000000));
  const isOnline = route.online;
  const paymentOption = draft.paymentOption;
  const provider = route.online ? getPayments() : null;
  if (provider) {
    assertPaymentProviderReady();
    if (provider.name !== "mock" && provider.name !== "paystack") {
      throw new HttpError(503, "Online parcel payments are not available with the configured provider.");
    }
    if (provider.name === "paystack" && !draft.email) {
      throw new HttpError(400, "Enter an email address for your Paystack payment.");
    }
  }
  const accountingProvider = provider ? paymentAccountingProvider(provider.name) : paymentOption === "wallet" ? "wallet" : null;
  const imagePaths = draft.imagePaths.map((path) => {
    if (!path.startsWith(`${customerId}/`) || path.includes("..") || !/\.jpe?g$/i.test(path)) {
      throw new HttpError(400, "A parcel photo upload is invalid.");
    }
    return path;
  });
  for (const path of imagePaths) {
    const { error } = await admin.storage.from("parcel-images").createSignedUrl(path, 60);
    if (error) throw new HttpError(400, "A parcel photo has not finished uploading. Please send it again.");
  }

  const { data: parcel, error: parcelError } = await admin.from("parcel_deliveries").insert({
    customer_id: customerId,
    parcel_size: draft.parcelSize,
    description: draft.description,
    pickup_address: draft.pickupAddress,
    pickup_lat: draft.pickupLat,
    pickup_lng: draft.pickupLng,
    sender_name: sender.full_name ?? "Fetcha customer",
    sender_phone_e164: normalizedSender,
    dropoff_address: draft.dropoffAddress,
    dropoff_lat: draft.dropoffLat,
    dropoff_lng: draft.dropoffLng,
    recipient_name: draft.recipientName,
    recipient_phone_e164: normalizedRecipient,
    payer: "sender",
    whatsapp_updates_enabled: true,
    whatsapp_updates_consented_at: new Date().toISOString(),
    parcel_price_cents: quote.parcelPriceCents,
    fare_cents: quote.totalCents,
    service_fee_cents: quote.serviceFeeCents,
    pickup_pin_hash: pinHash(pickupPin),
    pickup_pin_encrypted: encryptParcelPickupPin(pickupPin),
    dropoff_pin_hash: pinHash(dropoffPin),
    dropoff_pin_encrypted: encryptParcelDropoffPin(dropoffPin),
    tracking_token: trackingToken,
    image_paths: imagePaths,
    payment_option: paymentOption,
    payment_method: route.paymentMethod,
    payment_status: isOnline || paymentOption === "wallet" ? "pending" : "unpaid",
    payment_provider: accountingProvider,
  }).select("id,service_number,status,fare_cents,payment_status").single();
  if (parcelError) throw parcelError;
  const trackingUrl = new URL(`/parcels/track/${trackingToken}`, appBaseUrl).toString();

  if (paymentOption === "cash_delivery") {
    const notificationWarning = await queueParcelRequestUpdate(parcel.id, pickupPin);
    return { parcel, pickupPin, trackingUrl, notificationWarning };
  }
  if (paymentOption === "wallet") {
    const { error } = await admin.rpc("pay_parcel_with_wallet", { p_customer: customerId, p_parcel: parcel.id });
    if (error) {
      const { error: cancelError } = await admin.from("parcel_deliveries")
        .update({ status: "cancelled", payment_status: "failed" }).eq("id", parcel.id);
      if (cancelError) throw cancelError;
      if (error.message.includes("wallet_insufficient_funds")) {
        throw new HttpError(409, "Your wallet balance is too low for this parcel. Add funds or choose another payment method.");
      }
      if (error.message.includes("wallet_not_found")) throw new HttpError(409, "Your Fetcha wallet could not be found.");
      throw error;
    }
    const notificationWarning = await queueParcelRequestUpdate(parcel.id, pickupPin);
    return { parcel, pickupPin, trackingUrl, notificationWarning };
  }

  const reference = parcel.id;
  const { data: transaction, error: transactionError } = await admin.from("payment_transactions").insert({
    reference,
    customer_id: customerId,
    payment_type: "parcel",
    amount_cents: quote.totalCents,
    provider: provider!.name,
    channel: paymentOption,
    save_card: false,
  }).select("id").single();
  if (transactionError) {
    const { error } = await admin.from("parcel_deliveries")
      .update({ status: "cancelled", payment_status: "failed" }).eq("id", parcel.id);
    if (error) throw error;
    throw transactionError;
  }
  try {
    const payment = await provider!.createCheckout({
      groupId: parcel.id,
      reference,
      amountCents: quote.totalCents,
      paymentMethod: "card",
      paymentOption: "card",
      customer: {
        name: sender.full_name ?? "Fetcha customer",
        phone: normalizedSender,
        email: draft.email,
      },
      metadata: { transaction_type: "parcel", parcel_id: parcel.id, customer_id: customerId, transaction_id: transaction.id },
      returnUrl: `${appBaseUrl}/api/payments/return?reference=${reference}`,
      cancelUrl: `${appBaseUrl}/parcels/${parcel.id}?payment=cancelled`,
      notifyUrl: `${appBaseUrl}/api/webhooks/payments`,
    });
    if (!payment.redirectUrl) {
      throw new HttpError(503, "Paystack did not return a parcel payment link. The parcel request was cancelled.");
    }
    const providerReference = payment.providerRef ?? parcel.id;
    const [{ error: transactionUpdateError }, { error: parcelUpdateError }] = await Promise.all([
      admin.from("payment_transactions").update({ provider_reference: providerReference, status: "pending" })
        .eq("id", transaction.id).eq("status", "initialized"),
      admin.from("parcel_deliveries").update({ provider_reference: providerReference }).eq("id", parcel.id),
    ]);
    if (transactionUpdateError) throw transactionUpdateError;
    if (parcelUpdateError) throw parcelUpdateError;
    return { parcel, trackingUrl, redirectUrl: payment.redirectUrl };
  } catch (paymentError) {
    const [{ error: transactionFailureError }, { error: parcelFailureError }] = await Promise.all([
      admin.from("payment_transactions").update({ status: "failed" }).eq("id", transaction.id),
      admin.from("parcel_deliveries").update({ status: "cancelled", payment_status: "failed" }).eq("id", parcel.id),
    ]);
    if (transactionFailureError) throw transactionFailureError;
    if (parcelFailureError) throw parcelFailureError;
    throw paymentError;
  }
}
