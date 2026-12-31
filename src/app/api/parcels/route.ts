import { createHash, randomBytes, randomInt } from "node:crypto";
import { z } from "zod";
import { requireCustomer } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { parcelQuote } from "@/lib/parcel-pricing";
import { normalizePhone } from "@/lib/phone";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { notifyParcelEvent } from "@/lib/notify";
import { decryptBankAccount, encryptParcelDropoffPin, encryptParcelPickupPin } from "@/lib/crypto";
import { assertPaymentProviderReady, getPayments, paymentAccountingProvider } from "@/lib/payments";
import { paymentOptionRoute, type PaymentOption } from "@/lib/payments/options";
import { markParcelOnlinePaymentFailed, markParcelOnlinePaymentPaid } from "@/lib/payments/parcel";
import { publicAppUrl } from "@/lib/public-app-url";
import { MAX_DRIVER_TIP_RAND, wholeRandTipCents } from "@/lib/driver-tips";
import { onlyPayShapEnabled } from "@/lib/env";

const PaymentOptionSchema = z.enum([
  "apple_pay", "google_pay", "card", "saved_card", "pay_online", "cash_delivery",
  "payshap",
]);

const Input = z.object({
  parcelSize: z.enum(["small", "medium", "large"]),
  description: z.string().trim().min(3).max(240),
  pickupAddress: z.string().trim().min(5).max(240),
  pickupLandmark: z.string().trim().max(160).optional(),
  pickupLat: z.number().min(-90).max(90),
  pickupLng: z.number().min(-180).max(180),
  senderName: z.string().trim().min(2).max(100),
  senderPhone: z.string().trim().min(7).max(32),
  dropoffAddress: z.string().trim().min(5).max(240),
  dropoffLandmark: z.string().trim().max(160).optional(),
  dropoffLat: z.number().min(-90).max(90),
  dropoffLng: z.number().min(-180).max(180),
  recipientName: z.string().trim().min(2).max(100),
  recipientPhone: z.string().trim().min(7).max(32),
  payer: z.enum(["sender", "recipient"]),
  tipAmount: z.number().int().min(0).max(MAX_DRIVER_TIP_RAND).default(0),
  paymentOption: PaymentOptionSchema.default("card"),
  savedPaymentMethodId: z.string().uuid().optional(),
  saveCard: z.boolean().default(false),
  cardNickname: z.string().trim().max(40).optional(),
  email: z.string().trim().email().max(254).optional(),
  imagePaths: z.array(z.string().min(1).max(300)).max(5).default([]),
  whatsappUpdatesEnabled: z.boolean().default(false),
}).superRefine((input, context) => {
  if (new Set(input.imagePaths).size !== input.imagePaths.length) {
    context.addIssue({ code: "custom", path: ["imagePaths"], message: "Remove duplicate parcel photos." });
  }
});

const pinHash = (pin: string) => createHash("sha256").update(pin).digest("hex");

export async function GET() {
  try {
    const user = await requireCustomer();
    const { data, error } = await supabaseAdmin().from("parcel_deliveries")
      .select("id,service_number,status,parcel_size,description,pickup_address,pickup_landmark,dropoff_address,dropoff_landmark,recipient_name,payer,fare_cents,tip_amount,payment_option,payment_status,requested_at,assigned_at,picked_up_at,out_for_delivery_at,driver_arrived_at,delivered_at")
      .eq("customer_id", user.id)
      .order("requested_at", { ascending: false });
    if (error) throw error;
    return Response.json({ parcels: data ?? [] }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireCustomer();
    if (user.is_anonymous) throw new HttpError(401, "Sign in or save your customer account before requesting a parcel.");
    const input = Input.parse(await request.json());
    const senderPhone = normalizePhone(input.senderPhone);
    const recipientPhone = normalizePhone(input.recipientPhone);
    if (!senderPhone || !recipientPhone) throw new HttpError(400, "Enter valid South African phone numbers for both people.");

    const paymentOption = input.paymentOption as PaymentOption;
    const paymentRoute = paymentOptionRoute(paymentOption);
    if (onlyPayShapEnabled() && paymentOption !== "payshap") {
      throw new HttpError(400, "Only PayShap is available for payment.", "payshap_only");
    }
    const quote = parcelQuote(input.parcelSize);
    const tipAmountCents = wholeRandTipCents(input.tipAmount);
    const totalCents = quote.totalCents + tipAmountCents;
    if (totalCents > 2_147_483_647) throw new HttpError(400, "This parcel total exceeds the supported payment limit.");
    const admin = supabaseAdmin();
    const paymentProvider = paymentRoute.online ? getPayments() : null;
    const customerEmail = input.email ?? user.email;
    if (paymentRoute.online) {
      assertPaymentProviderReady();
      if (!customerEmail) throw new HttpError(400, "Enter an email address for your online payment.");
    }
    if (paymentOption === "saved_card" && !input.savedPaymentMethodId) {
      throw new HttpError(400, "Choose a saved card.");
    }
    if (paymentOption === "cash_delivery") {
      const { data: profile, error: profileError } = await admin.from("profiles").select("phone_verified").eq("id", user.id).single();
      if (profileError) throw profileError;
      if (!profile.phone_verified) throw new HttpError(409, "Verify your phone number before choosing cash payment.", "cod_phone_unverified");
      if (totalCents > 25_000) throw new HttpError(400, "Cash payments are limited to R250.00.", "cod_limit_exceeded");
    }

    let savedAuthorizationCode: string | undefined;
    let savedMethodId: string | undefined;
    if (paymentOption === "saved_card") {
      const { data: savedMethod, error: savedMethodError } = await admin.from("payment_methods")
        .select("id,authorization_code_enc").eq("id", input.savedPaymentMethodId!).eq("customer_id", user.id).maybeSingle();
      if (savedMethodError) throw savedMethodError;
      if (!savedMethod) throw new HttpError(404, "Saved card not found.");
      savedMethodId = savedMethod.id;
      savedAuthorizationCode = decryptBankAccount(savedMethod.authorization_code_enc);
    }

    const imagePaths = input.imagePaths.map((path) => {
      if (!path.startsWith(`${user.id}/`) || path.includes("..") || !/\.(jpe?g|png|webp)$/i.test(path)) {
        throw new HttpError(400, "A parcel photo upload is invalid.");
      }
      return path;
    });
    for (const path of imagePaths) {
      const { error: imageError } = await admin.storage.from("parcel-images").createSignedUrl(path, 60);
      if (imageError) throw new HttpError(400, "A parcel photo has not finished uploading. Please try again.");
    }

    const pickupPin = String(randomInt(100000, 1000000));
    const dropoffPin = String(randomInt(100000, 1000000));
    const trackingToken = randomBytes(32).toString("hex");
    const paymentStatus = paymentRoute.online ? "pending" : "unpaid";
    const providerName = paymentProvider ? paymentAccountingProvider(paymentProvider.name) : null;
    let payshapRecipientName: string | null = null;
    let payshapRecipientShapId: string | null = null;
    let payshapReference: string | null = null;
    let payshapExpiresAt: string | null = null;
    if (onlyPayShapEnabled()) {
      const { data: setting, error: settingError } = await admin.from("payshap_settings")
        .select("recipient_name,shap_id").eq("id", true).maybeSingle();
      if (settingError) throw settingError;
      if (!setting?.recipient_name || !setting.shap_id) {
        throw new HttpError(409, "PayShap is not configured. The parcel cannot be submitted.", "payshap_not_configured");
      }
      payshapRecipientName = setting.recipient_name;
      payshapRecipientShapId = setting.shap_id;
      payshapReference = `PS-${randomBytes(4).toString("hex").toUpperCase()}`;
      payshapExpiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
    }
    const { data, error } = await admin.from("parcel_deliveries").insert({
      customer_id: user.id,
      parcel_size: input.parcelSize,
      description: input.description,
      pickup_address: input.pickupAddress,
      pickup_landmark: input.pickupLandmark || null,
      pickup_lat: input.pickupLat,
      pickup_lng: input.pickupLng,
      sender_name: input.senderName,
      sender_phone_e164: senderPhone,
      dropoff_address: input.dropoffAddress,
      dropoff_landmark: input.dropoffLandmark || null,
      dropoff_lat: input.dropoffLat,
      dropoff_lng: input.dropoffLng,
      recipient_name: input.recipientName,
      recipient_phone_e164: recipientPhone,
      payer: paymentRoute.manual ? input.payer : "sender",
      whatsapp_updates_enabled: input.whatsappUpdatesEnabled,
      whatsapp_updates_consented_at: input.whatsappUpdatesEnabled ? new Date().toISOString() : null,
      parcel_price_cents: quote.parcelPriceCents,
      fare_cents: totalCents,
      service_fee_cents: quote.serviceFeeCents,
      tip_amount: input.tipAmount,
      pickup_pin_hash: pinHash(pickupPin),
      pickup_pin_encrypted: encryptParcelPickupPin(pickupPin),
      dropoff_pin_hash: pinHash(dropoffPin),
      dropoff_pin_encrypted: encryptParcelDropoffPin(dropoffPin),
      tracking_token: trackingToken,
      image_paths: imagePaths,
      payment_option: paymentOption,
      payment_method: paymentRoute.paymentMethod,
      payment_status: paymentStatus,
      payment_provider: providerName,
      ...(onlyPayShapEnabled() ? {
        payshap_recipient_name: payshapRecipientName,
        payshap_recipient_shap_id: payshapRecipientShapId,
        payshap_reference: payshapReference,
        payshap_expires_at: payshapExpiresAt,
      } : {}),
    }).select("id,service_number,status,parcel_size,description,pickup_address,pickup_landmark,dropoff_address,dropoff_landmark,recipient_name,payer,fare_cents,tip_amount,payment_status,requested_at").single();
    if (error) throw error;
    const appUrl = process.env.NODE_ENV !== "production" && paymentProvider?.name === "mock"
      ? new URL(request.url).origin
      : publicAppUrl("/");
    const trackingUrl = new URL(`/parcels/track/${trackingToken}`, appUrl).toString();
    let notificationWarning: string | undefined;

    if (!paymentProvider) {
      try {
        await notifyParcelEvent(data.id, "requested", { pickupPin });
      } catch (reason) {
        console.error("Parcel status notifications could not be queued.", { parcelId: data.id, error: String(reason) });
        notificationWarning = "Parcel created, but WhatsApp updates could not be queued. You can still share tracking details from the tracking page.";
      }
      return Response.json({
        parcel: data,
        pickupPin,
        trackingUrl,
        notificationWarning,
        ...(onlyPayShapEnabled() ? {
          payshap: {
            recipientName: payshapRecipientName,
            shapId: payshapRecipientShapId,
            amountCents: totalCents,
            reference: payshapReference,
            expiresAt: payshapExpiresAt,
          },
        } : {}),
      }, { status: 201, headers: { "Cache-Control": "no-store" } });
    }

    const { data: transaction, error: transactionError } = await admin.from("payment_transactions").insert({
      reference: data.id,
      customer_id: user.id,
      payment_type: "parcel",
      amount_cents: totalCents,
      provider: "paystack",
      channel: paymentOption,
      save_card: paymentOption === "card" && input.saveCard,
      card_nickname: paymentOption === "card" ? input.cardNickname ?? null : null,
      ...(savedMethodId ? { payment_method_id: savedMethodId } : {}),
    }).select("id").single();
    if (transactionError) {
      const { error: cancelError } = await admin.from("parcel_deliveries")
        .update({ status: "cancelled", payment_status: "failed" }).eq("id", data.id);
      if (cancelError) throw cancelError;
      throw transactionError;
    }

    let payment: { redirectUrl?: string; providerRef?: string };
    try {
      const checkoutInput = {
        groupId: data.id,
        reference: data.id,
        amountCents: totalCents,
        paymentMethod: paymentRoute.paymentMethod as "card" | "eft",
        paymentOption: paymentOption as "apple_pay" | "google_pay" | "card" | "saved_card" | "pay_online",
        savedAuthorizationCode,
        saveCard: paymentOption === "card" && input.saveCard,
        cardNickname: input.cardNickname,
        customer: { name: input.senderName, phone: senderPhone, email: customerEmail! },
        metadata: { transaction_id: transaction.id, transaction_type: "parcel", parcel_id: data.id, customer_id: user.id },
        returnUrl: `${appUrl}/api/payments/return?reference=${data.id}`,
        cancelUrl: `${appUrl}/parcels/${data.id}?payment=cancelled`,
        notifyUrl: `${appUrl}/api/webhooks/payments`,
      };
      if (paymentOption === "saved_card") {
        if (!paymentProvider.chargeAuthorization) throw new HttpError(503, "Saved-card payments are not available with this provider.");
        payment = await paymentProvider.chargeAuthorization(checkoutInput);
      } else {
        payment = await paymentProvider.createCheckout(checkoutInput);
      }
    } catch (paymentError) {
      const { error: transactionFailureError } = await admin.from("payment_transactions")
        .update({ status: "failed" }).eq("id", transaction.id);
      if (transactionFailureError) throw transactionFailureError;
      const { error: parcelFailureError } = await admin.from("parcel_deliveries")
        .update({ status: "cancelled", payment_status: "failed" }).eq("id", data.id);
      if (parcelFailureError) throw parcelFailureError;
      throw paymentError;
    }

    const { error: transactionUpdateError } = await admin.from("payment_transactions")
      .update({ provider_reference: payment.providerRef ?? data.id, status: "pending" })
      .eq("id", transaction.id).eq("status", "initialized");
    if (transactionUpdateError) throw transactionUpdateError;
    const { error: providerReferenceError } = await admin.from("parcel_deliveries")
      .update({ provider_reference: payment.providerRef ?? data.id }).eq("id", data.id);
    if (providerReferenceError) throw providerReferenceError;

    if (payment.redirectUrl) {
      return Response.json({ parcel: data, trackingUrl, redirectUrl: payment.redirectUrl }, { status: 201, headers: { "Cache-Control": "no-store" } });
    }

    if (!paymentProvider.verifyTransaction) {
      return Response.json({ parcel: data, trackingUrl, paymentPending: true }, { status: 201, headers: { "Cache-Control": "no-store" } });
    }
    const event = await paymentProvider.verifyTransaction(data.id);
    if (event.reference !== data.id || event.amountCents !== totalCents || (event.currency && event.currency !== "ZAR")) {
      throw new HttpError(409, "We could not verify this parcel payment. Its status will update when the provider confirms it.");
    }
    if (event.status === "paid") {
      const { error: paidError } = await admin.from("payment_transactions")
        .update({ status: "paid", provider_reference: event.providerRef ?? data.id }).eq("id", transaction.id);
      if (paidError) throw paidError;
      try {
        await markParcelOnlinePaymentPaid(data.id, providerName!, event.providerRef ?? data.id);
      } catch (reason) {
        console.error("Parcel payment succeeded but its notification could not be queued.", { parcelId: data.id, error: String(reason) });
        notificationWarning = "Payment received. Parcel tracking is available, but a status notification could not be sent.";
      }
      return Response.json({
        parcel: data,
        pickupPin,
        trackingUrl,
        notificationWarning,
      }, { status: 201, headers: { "Cache-Control": "no-store" } });
    }
    if (event.status === "failed") {
      const { error: failedTransactionError } = await admin.from("payment_transactions")
        .update({ status: "failed", provider_reference: event.providerRef ?? data.id }).eq("id", transaction.id);
      if (failedTransactionError) throw failedTransactionError;
      await markParcelOnlinePaymentFailed(data.id, providerName!, event.providerRef ?? data.id);
      throw new HttpError(402, "Parcel payment was not completed. Try another payment method.");
    }
    return Response.json({ parcel: data, trackingUrl, paymentPending: true }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}
