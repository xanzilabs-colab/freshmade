import { z } from "zod";
import { requireCustomer } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { deliveryFees, serviceFeeCents } from "@/lib/fees";
import { haversineM } from "@/lib/geo";
import { drivingDistances } from "@/lib/routing";
import { applyDiscountCode, priceLines, type Promo } from "@/lib/pricing";
import { getDiscountCodePromotions } from "@/lib/discount-codes";
import { normalizePhone } from "@/lib/phone";
import { getSettings } from "@/lib/settings";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { assertPaymentProviderReady, getPayments, paymentAccountingProvider } from "@/lib/payments";
import { demoVendorsEnabled } from "@/lib/env";
import { cartLineKey, resolveProductOptions, type ProductOptionGroup } from "@/lib/product-options";
import { supportsProductFulfilment } from "@/lib/product-fulfilment";
import { vendorOrderLoad } from "@/lib/vendor-order-load";
import { dispatchOutbox, processNewVendorOrder } from "@/lib/notify";
import { effectiveMinimumOrderCents, getMinimumOrderViolations } from "@/lib/minimum-order";
import { zar } from "@/lib/money";
import { decryptBankAccount } from "@/lib/crypto";
import { paymentOptionMatchesFulfilment, paymentOptionRoute, type PaymentOption } from "@/lib/payments/options";
import { createAutomaticMenuOptionLoader } from "@/lib/automatic-menu-options";
import { estimateShopOrderSchedule } from "@/lib/shop-schedule-service";
import { isSingleVendorEatsOrderAllowed } from "@/lib/order-vendor-rules";
import { enforce } from "@/lib/limits/rateLimit";
import { shouldCreateOrderAtCheckout } from "@/lib/checkout-order-policy";
import { isAlcoholicShopText } from "@/lib/shop/alcohol";
import { publicAppUrl } from "@/lib/public-app-url";
import { MAX_DRIVER_TIP_RAND, wholeRandTipCents } from "@/lib/driver-tips";
import { onlyPayShapEnabled } from "@/lib/env";

const PaymentOptionSchema = z.enum([
  "apple_pay", "google_pay", "card", "saved_card", "pay_online",
  "wallet", "cash_delivery", "payshap",
]);

const Body = z.object({
  idempotencyKey: z.string().uuid(),
  lines: z.array(z.object({
    productId: z.string().uuid(),
    qty: z.number().int().min(1).max(50),
    optionIds: z.array(z.string().trim().min(1).max(160)).max(160).default([]),
    noteToButcher: z.string().trim().max(240).optional(),
  })).min(1).max(40),
  fulfilment: z.enum(["delivery", "collection"]),
  paymentMethod: z.enum(["card", "eft", "cash"]),
  paymentOption: PaymentOptionSchema.default("card"),
  tipAmount: z.number().int().min(0).max(MAX_DRIVER_TIP_RAND).default(0),
  savedPaymentMethodId: z.string().uuid().optional(),
  saveCard: z.boolean().default(false),
  cardNickname: z.string().trim().max(40).optional(),
  contactName: z.string().trim().min(2).max(60),
  contactPhone: z.string().min(5).max(30),
  email: z.string().trim().email().max(254).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  deliveryDescription: z.string().trim().max(300).optional(),
  deliveryAccuracyM: z.number().int().min(0).max(100_000).optional(),
  pinConfirmed: z.boolean().optional(),
  note: z.string().trim().max(300).optional(),
  consent: z.literal(true),
  ageConfirmed: z.boolean().default(false),
  scheduledShop: z.boolean().default(false),
  ref: z.string().max(100).nullable().optional(),
  promoCode: z.string().trim().min(1).max(30).optional(),
}).superRefine((body, context) => {
  if (body.fulfilment !== "delivery") return;
  if (body.lat === undefined || body.lng === undefined) {
    context.addIssue({ code: "custom", path: ["lat"], message: "Set your delivery pin on the map." });
  }
  if (body.pinConfirmed !== true) {
    context.addIssue({ code: "custom", path: ["pinConfirmed"], message: "Confirm your delivery pin on the map." });
  }
});

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    const user = await requireCustomer();
    const blocked = await enforce("checkout", user.id);
    if (blocked) return blocked;
    if (user.is_anonymous) throw new HttpError(401, "Sign in or save your customer account before placing an order.", "customer_account_required");
    const body = Body.parse(await request.json());
    if (onlyPayShapEnabled()) {
      if (body.paymentOption !== "payshap" || body.paymentMethod !== "eft") {
        throw new HttpError(400, "Only PayShap is available for payment.", "payshap_only");
      }
    }
    if (body.fulfilment !== "delivery" && body.tipAmount > 0) {
      throw new HttpError(400, "A driver tip can only be added to a delivery order.");
    }
    const tipAmountCents = wholeRandTipCents(body.tipAmount);
    const headerKey = request.headers.get("Idempotency-Key");
    if (!headerKey || headerKey !== body.idempotencyKey) {
      throw new HttpError(400, "A valid payment request key is required. Try again.");
    }
    const admin = supabaseAdmin();
    const { data: priorAttempt, error: priorAttemptError } = await admin
      .from("checkout_groups")
      .select("id,payment_redirect_url")
      .eq("customer_id", user.id)
      .eq("idempotency_key", body.idempotencyKey)
      .maybeSingle();
    if (priorAttemptError) throw priorAttemptError;
    if (priorAttempt) {
      const { data: priorOrders, error: priorOrdersError } = await admin
        .from("orders")
        .select("id,total_cents,payshap_recipient_name,payshap_recipient_shap_id,payshap_reference,payshap_expires_at")
        .eq("group_id", priorAttempt.id);
      if (priorOrdersError) throw priorOrdersError;
      if (onlyPayShapEnabled()) {
        const recipients = (priorOrders ?? []).map((order) => ({
          orderId: order.id,
          recipientName: order.payshap_recipient_name,
          shapId: order.payshap_recipient_shap_id,
          amountCents: order.total_cents,
          reference: order.payshap_reference,
          expiresAt: order.payshap_expires_at,
        }));
        return Response.json({
          groupId: priorAttempt.id,
          orderIds: (priorOrders ?? []).map((order) => order.id),
          alreadyProcessed: true,
          payshap: {
            recipients,
            reference: recipients[0]?.reference ?? null,
            expiresAt: recipients[0]?.expiresAt ?? null,
          },
        });
      }
      return Response.json({
        groupId: priorAttempt.id,
        orderIds: (priorOrders ?? []).map((order) => order.id),
        alreadyProcessed: true,
        ...(priorAttempt.payment_redirect_url ? { redirectUrl: priorAttempt.payment_redirect_url } : {}),
      });
    }
    const phone = normalizePhone(body.contactPhone);
    if (!phone) throw new HttpError(400, "Enter a valid South African phone number.");
    const paymentRoute = paymentOptionRoute(body.paymentOption as PaymentOption);
    const manualPayment = paymentRoute.manual;
    const onlinePayment = paymentRoute.online;
    const walletPayment = paymentRoute.wallet;
    const actualPaymentMethod = paymentRoute.paymentMethod;
    if (manualPayment && !shouldCreateOrderAtCheckout(body.paymentOption, body.fulfilment)) {
      throw new HttpError(400, "Pay at collection is unavailable right now. Choose an online payment method.");
    }
    if (body.scheduledShop && manualPayment) {
      throw new HttpError(400, "Scheduled Shop orders must be paid online or with your Fetcha wallet.", "scheduled_payment_required");
    }
    if (!paymentOptionMatchesFulfilment(body.paymentOption as PaymentOption, body.fulfilment)) {
      throw new HttpError(400, "Choose a payment option that matches your fulfilment method.");
    }
    if (body.paymentOption === "saved_card" && !body.savedPaymentMethodId) {
      throw new HttpError(400, "Choose a saved card.");
    }

    const settings = await getSettings();
    const ids = [...new Set(body.lines.map((line) => line.productId))];
    const lineKeys = body.lines.map((line) => cartLineKey(line.productId, line.optionIds));
    if (new Set(lineKeys).size !== lineKeys.length) throw new HttpError(400, "Remove duplicate items from your cart and try again.");
    const quantities = new Map<string, number>();
    body.lines.forEach((line) => quantities.set(line.productId, (quantities.get(line.productId) ?? 0) + line.qty));
    if ([...quantities.values()].some((quantity) => quantity > 50)) throw new HttpError(400, "You can order up to 50 of each item.");
    const { data: products, error: productError } = await admin.from("products").select("id,vendor_id,vendor_business_category_id,name,catalogue_product_id,local_market_listing_id,menu_category,price_cents,is_available,available_for_delivery,available_for_collection,deleted_at").in("id", ids);
    if (productError) throw productError;
    if (!products || products.length !== ids.length || products.some((product) => product.deleted_at || !product.is_available)) {
      throw new HttpError(409, "An item is no longer available.", "unavailable");
    }

    const vendorIds = [...new Set(products.map((product) => product.vendor_id))];
    const { data: optionRows, error: optionError } = await admin.from("product_option_groups")
      .select("id,product_id,name,selection_type,is_required,max_selections,sort_order,product_options(id,name,price_delta_cents,sort_order)")
      .in("product_id", ids).order("sort_order");
    if (optionError) throw optionError;
    const groupsByProduct = new Map<string, ProductOptionGroup[]>();
    for (const row of optionRows ?? []) {
      const groups = groupsByProduct.get(row.product_id) ?? [];
      groups.push({
        id: row.id,
        name: row.name,
        selection_type: row.selection_type as "single" | "multiple",
        is_required: row.is_required,
        max_selections: row.max_selections,
        sort_order: row.sort_order,
        product_options: (row.product_options ?? []).slice().sort((a, b) => a.sort_order - b.sort_order),
      });
      groupsByProduct.set(row.product_id, groups);
    }
    const addAutomaticMenuOptions = createAutomaticMenuOptionLoader(admin);
    for (const product of products) {
      const menuOptions = await addAutomaticMenuOptions(product.vendor_id, product.id, groupsByProduct.get(product.id) ?? []);
      groupsByProduct.set(product.id, menuOptions.optionGroups);
    }
    const productById = new Map(products.map((product) => [product.id, product]));
    const selectedLines = body.lines.map((line) => {
      const product = productById.get(line.productId)!;
      try {
        const options = resolveProductOptions(groupsByProduct.get(line.productId) ?? [], line.optionIds);
        return {
          ...line,
          unitPrice: product.price_cents + options.priceDeltaCents,
          optionSnapshot: options.snapshot,
        };
      } catch (reason) {
        throw new HttpError(400, reason instanceof Error ? reason.message : "Choose valid options for each item.", "invalid_options");
      }
    });
    const [{ data: vendors, error: vendorError }, { data: categories, error: categoryError }] = await Promise.all([
      admin.from("vendors")
        .select("id,business_name,minimum_order_cents,status,is_checked_in,is_demo,department,default_prep_minutes,accepts_delivery,accepts_collection,category_id,compliance_documents_due_at,orders_paused,is_store_active,auto_accept_volume_limit,max_active_orders,products!inner(id)")
        .in("id", vendorIds),
      admin.from("categories").select("id,slug,parent_id,is_restricted"),
    ]);
    if (vendorError) throw vendorError;
    if (categoryError) throw categoryError;
    if (!vendors || vendors.length !== vendorIds.length) throw new HttpError(409, "A shop is no longer accepting orders.", "vendor_closed");
    const assignedCategoryIds = [...new Set(products.flatMap((product) => product.vendor_business_category_id ? [product.vendor_business_category_id] : []))];
    if (assignedCategoryIds.length) {
      const { data: memberships, error: membershipsError } = await admin.from("vendor_category_memberships")
        .select("vendor_id,category_id,status").in("vendor_id", vendorIds).in("category_id", assignedCategoryIds);
      if (membershipsError) throw membershipsError;
      const activeMemberships = new Set((memberships ?? [])
        .filter((membership) => membership.status === "active")
        .map((membership) => `${membership.vendor_id}:${membership.category_id}`));
      if (products.some((product) => product.vendor_business_category_id
        && !activeMemberships.has(`${product.vendor_id}:${product.vendor_business_category_id}`))) {
        throw new HttpError(409, "A restricted or inactive category item is no longer available.", "unavailable");
      }
    }
    const categoriesById = new Map((categories ?? []).map((category) => [category.id, category]));
    const liquorVendorCategoryIds = new Set((categories ?? [])
      .filter((category) => /liquor|alcohol/.test(category.slug))
      .map((category) => category.id));
    const hasAlcohol = products.some((product) => isAlcoholicShopText(`${product.name} ${product.menu_category ?? ""}`)
      || (product.vendor_business_category_id && categoriesById.get(product.vendor_business_category_id)?.is_restricted === true))
      || vendors.some((vendor) => liquorVendorCategoryIds.has(vendor.category_id));
    if (hasAlcohol && !body.ageConfirmed) {
      throw new HttpError(400, "Confirm that you are 18 or older to order restricted items. ID will be checked on delivery.", "age_confirmation_required");
    }
    const butcheryVendorIds = new Set(vendors.filter((vendor) =>
      ["butcheries", "butchery"].includes(vendor.category_id
        ? categoriesById.get(vendor.category_id)?.slug ?? ""
        : ""),
    ).map((vendor) => vendor.id));
    if (!isSingleVendorEatsOrderAllowed(vendors)) {
      throw new HttpError(409, "Place an Eats order from one shop at a time. Remove items from other shops to continue.", "single_eats_vendor_required");
    }
    const vendorsWithMinimums = vendors.map((vendor) => ({
      ...vendor,
      minimum_order_cents: products.some((product) => product.vendor_id === vendor.id && product.local_market_listing_id)
        ? 0
        : effectiveMinimumOrderCents(vendor.minimum_order_cents, vendor.category_id, categories ?? []),
    }));
    const vendorById = new Map(vendors.map((vendor) => [vendor.id, vendor]));
    const { data: activeOrderRows, error: activeOrdersError } = await admin.from("orders")
      .select("vendor_id").in("vendor_id", vendorIds).in("status", ["pending_payment", "confirmed", "awaiting_vendor", "preparing"]);
    if (activeOrdersError) throw activeOrdersError;
    const activeCountByVendor = new Map<string, number>();
    for (const order of activeOrderRows ?? []) activeCountByVendor.set(order.vendor_id, (activeCountByVendor.get(order.vendor_id) ?? 0) + 1);
    const hasDemoVendor = vendors.some((vendor) => vendor.is_demo);
    const isDemoOrder = vendors.every((vendor) => vendor.is_demo);
    if (hasDemoVendor && !isDemoOrder) throw new HttpError(400, "Place demo-shop items in a separate order.", "mixed_demo_cart");
    if (isDemoOrder && !demoVendorsEnabled()) throw new HttpError(409, "Demo shops are currently unavailable.", "demo_disabled");
    if (body.scheduledShop && vendors.some((vendor) => vendor.department !== "shop")) {
      throw new HttpError(400, "Scheduled checkout is available for Shop items only.", "scheduled_shop_only");
    }
    for (const vendor of vendors) {
      if (vendor.compliance_documents_due_at && Date.parse(vendor.compliance_documents_due_at) <= Date.now()) {
        throw new HttpError(409, "This shop needs to complete verification before accepting new orders.", "vendor_compliance_required");
      }
      if (vendor.orders_paused) throw new HttpError(409, "A shop has paused new orders. Please try again later.", "orders_paused");
      if (!vendor.is_store_active) throw new HttpError(409, "A shop's subscription is inactive.", "subscription_inactive");
      if (!body.scheduledShop && vendorOrderLoad(activeCountByVendor.get(vendor.id) ?? 0, vendor.auto_accept_volume_limit, vendor.max_active_orders).capacityReached) {
        throw new HttpError(409, "A shop has reached its active-order limit. Please try again when an order is marked ready.", "order_capacity_reached");
      }
      const { data: open, error } = await admin.rpc("vendor_is_open_now", { p_vendor: vendor.id });
      if (error) throw error;
      if (!body.scheduledShop && !open) {
        throw new HttpError(409, vendor.department === "shop" ? "Order unavailable. Outside delivery hours." : "A shop has just closed. Please update your cart.", "vendor_closed");
      }
      if (body.fulfilment === "delivery" && !vendor.accepts_delivery) throw new HttpError(409, "A shop does not offer delivery.", "no_delivery");
      if (body.fulfilment === "collection" && !vendor.accepts_collection) throw new HttpError(409, "A shop does not offer collection.", "no_collection");
    }
    if (products.some((product) => {
      const vendor = vendorById.get(product.vendor_id);
      return !vendor || !supportsProductFulfilment(product, vendor, body.fulfilment);
    })) {
      throw new HttpError(409, `An item in your cart does not offer ${body.fulfilment}.`, body.fulfilment === "delivery" ? "no_delivery" : "no_collection");
    }
    const shopSchedule = body.scheduledShop ? await estimateShopOrderSchedule(vendorIds) : null;
    if (body.scheduledShop && !shopSchedule) {
      throw new HttpError(409, "A shop in your cart has no upcoming opening hours for a scheduled order.", "schedule_unavailable");
    }

    let deliveryFeeByVendor: Record<string, number> = {};
    let deliveryDistances: Record<string, number | null> = {};
    if (body.fulfilment === "delivery") {
      const serviceArea = settings.service_area as { lat: number; lng: number; radius_m: number };
      if (haversineM({ lat: body.lat!, lng: body.lng! }, { lat: serviceArea.lat, lng: serviceArea.lng }) > serviceArea.radius_m) {
        throw new HttpError(400, "We do not deliver to this area yet.", "outside_service_area");
      }
      const { data: pins, error } = await admin.from("vendor_pin_v").select("vendor_id,lat,lng").in("vendor_id", vendorIds);
      if (error) throw error;
      deliveryDistances = await drivingDistances(
        { lat: body.lat!, lng: body.lng! },
        (pins ?? []).map((pin) => ({ id: pin.vendor_id, lat: pin.lat, lng: pin.lng })),
      );
      if (vendorIds.some((id) => deliveryDistances[id] === undefined)) throw new HttpError(409, "A shop needs to confirm its location before delivery.");
      const fees = deliveryFees(deliveryDistances);
      if (!fees) throw new HttpError(400, "Sorry, this address is outside our 10 km delivery zone.", "delivery_out_of_range");
      deliveryFeeByVendor = fees;
    }

    const { data: promos, error: promoError } = await admin.from("promotions")
      .select("id,type,percent_off,amount_off_cents,bundle_price_cents,promotion_items(product_id,quantity)")
      .in("vendor_id", vendorIds)
      .is("discount_campaign_id", null)
      .eq("is_active", true)
      .lte("starts_at", new Date().toISOString())
      .or(`ends_at.is.null,ends_at.gt.${new Date().toISOString()}`);
    if (promoError) throw promoError;
    const priceInputs = selectedLines.map((line) => ({
      productId: line.productId,
      qty: line.qty,
      unitPrice: line.unitPrice,
    }));
    const autoPriced = priceLines(priceInputs, ((promos ?? []) as unknown as (Promo & { promotion_items: Promo["items"] })[])
      .map((promo) => ({ ...promo, items: promo.promotion_items })));
    const codePromos = body.promoCode
      ? await getDiscountCodePromotions(body.promoCode, vendorIds, products.map((product) => ({
        id: product.id,
        vendor_id: product.vendor_id,
        menu_category: product.menu_category,
      })), user.id)
      : [];
    if (body.promoCode && !codePromos.length) throw new HttpError(400, "That discount code is invalid, expired, or not for this shop.", "invalid_discount_code");
    const priceList = body.promoCode ? applyDiscountCode(autoPriced, codePromos) : autoPriced;
    if (body.promoCode && priceList.every((line, index) => line.discount === autoPriced[index].discount)) {
      throw new HttpError(400, "That discount code does not apply to available items in your cart.", "discount_code_not_applicable");
    }
    const minimumOrderViolations = getMinimumOrderViolations(
      selectedLines.map((line) => ({
        vendorId: productById.get(line.productId)!.vendor_id,
        quantity: line.qty,
        unitPriceCents: line.unitPrice,
      })),
      vendorsWithMinimums,
    );
    if (minimumOrderViolations.length) {
      const message = minimumOrderViolations.map((violation) =>
        `Add ${zar(violation.shortfallCents)} more to ${violation.businessName} to reach its ${zar(violation.minimumOrderCents)} minimum order.`,
      ).join(" ");
      throw new HttpError(409, message, "minimum_order_not_met");
    }
    const itemsSubtotal = priceList.reduce((total, line) => total + line.unitPrice * line.qty - line.discount, 0);
    const calculatedServiceFeeCents = serviceFeeCents(itemsSubtotal);
    const calculatedDeliveryFeeCents = Object.values(deliveryFeeByVendor).reduce((sum, fee) => sum + fee, 0);
    const totalCustomerPayable = itemsSubtotal + calculatedServiceFeeCents + calculatedDeliveryFeeCents + tipAmountCents;
    if (totalCustomerPayable > 2_147_483_647) {
      throw new HttpError(400, "This order total exceeds the supported payment limit.");
    }

    if (walletPayment) {
      const { data: wallet, error: walletError } = await admin.from("customer_wallets")
        .select("balance_cents").eq("customer_id", user.id).maybeSingle();
      if (walletError) throw walletError;
      if (!wallet || wallet.balance_cents < totalCustomerPayable) {
        throw new HttpError(409, "Your Fetcha wallet balance is not enough for this order. Add funds or choose another payment method.", "wallet_insufficient");
      }
    }

    if (actualPaymentMethod === "cash") {
      if (body.fulfilment !== "delivery") throw new HttpError(400, "Cash payment is available for delivery orders only.");
      const { data: profile, error: profileError } = await admin.from("profiles")
        .select("phone_verified").eq("id", user.id).single();
      if (profileError) throw profileError;
      if (!profile.phone_verified) throw new HttpError(409, "Verify your phone number before choosing Cash on Delivery.", "cod_phone_unverified");
      if (totalCustomerPayable > 25_000) throw new HttpError(400, "Cash on Delivery orders are limited to R250.00.", "cod_limit_exceeded");
    }
    const customerEmail = body.email ?? user.email;
    if (onlinePayment && !customerEmail) throw new HttpError(400, "Enter an email address for your online payment.");
    if (onlinePayment) assertPaymentProviderReady({ demoOrder: isDemoOrder });

    const { error: contactError } = await admin.from("wa_contacts").upsert(
      { phone_e164: phone, opted_in: true },
      { onConflict: "phone_e164" },
    );
    if (contactError) throw contactError;

    const checkoutArgs = {
      p_customer: user.id,
      p_fulfilment: body.fulfilment,
      p_payment: actualPaymentMethod,
      p_contact_name: body.contactName,
      p_contact_phone: phone,
      p_lat: body.lat ?? 0,
      p_lng: body.lng ?? 0,
      p_landmark: body.fulfilment === "delivery" ? body.deliveryDescription ?? null : null,
      p_note: body.note ?? null,
      p_service_fee_cents: calculatedServiceFeeCents,
      p_vendor_delivery_fees: deliveryFeeByVendor,
      p_lines: priceList.map((line, index) => {
        const noteToButcher = body.lines[index].noteToButcher?.trim();
        const product = productById.get(line.productId)!;
        return {
          product_id: line.productId,
          quantity: line.qty,
          unit_price_cents: line.unitPrice,
          base_price_cents: product.price_cents,
          discount_cents: line.discount,
          promotion_id: line.promotionId,
          options_snapshot: [
            ...selectedLines[index].optionSnapshot,
            ...(noteToButcher && butcheryVendorIds.has(product.vendor_id)
              ? [{
                group_name: "Note to butcher",
                options: [{ name: noteToButcher, price_delta_cents: 0 }],
              }]
              : []),
          ],
        };
      }),
      p_expires_minutes: Number(settings.unpaid_expiry_minutes),
      p_idempotency_key: body.idempotencyKey,
      p_payment_option: body.paymentOption,
      p_ref: body.ref ?? null,
      p_delivery_distances: deliveryDistances,
      p_delivery_accuracy_m: body.deliveryAccuracyM ?? null,
      p_scheduled_release_at: body.scheduledShop ? shopSchedule!.releaseAt.toISOString() : null,
      p_scheduled_delivery_at: body.scheduledShop ? shopSchedule!.deliveryAt.toISOString() : null,
    };
    const { data: result, error: checkoutError } = await admin.rpc("place_checkout_attempt", checkoutArgs);
    if (checkoutError) {
      const code = checkoutError.message.split(":")[0];
      if (code === "livestock_order_limit") {
        const limit = Number(checkoutError.message.split(":")[1]);
        const maxBirds = Number.isSafeInteger(limit) && limit > 0 ? limit : null;
        throw new HttpError(409, maxBirds
          ? `This live chicken supplier allows up to ${maxBirds} birds per order.`
          : "This live chicken supplier's per-order bird limit was exceeded.", code);
      }
      const messages: Record<string, string> = {
        unavailable: "An item is no longer available.",
        price_changed: "An item's price has changed.",
        insufficient_stock: "There is not enough stock for an item.",
        vendor_closed: "A shop has just closed.",
        orders_paused: "A shop has paused new orders. Please try again later.",
        order_capacity_reached: "A shop has reached its active-order limit. Please try again when it has capacity.",
        no_delivery: "A shop or item in your cart does not offer delivery.",
        no_collection: "A shop or item in your cart does not offer collection.",
      };
      const message = messages[code];
      if (message) throw new HttpError(409, message, code);

      console.error("place_checkout RPC failed", {
        code: checkoutError.code,
        message: checkoutError.message,
        details: checkoutError.details,
        hint: checkoutError.hint,
      });
      throw new HttpError(500, "We couldn't create your order. Please try again. If this keeps happening, contact support.", "checkout_failed");
    }

    const { error: tipError } = await admin.rpc("set_checkout_tip", {
      p_group_id: result.group_id,
      p_customer_id: user.id,
      p_tip_amount: body.tipAmount,
    });
    if (tipError) {
      console.error("Could not apply the selected driver tip to checkout.", {
        groupId: result.group_id,
        code: tipError.code,
        message: tipError.message,
      });
      throw new HttpError(500, "We couldn't apply your driver tip. Please try checkout again.", "tip_application_failed");
    }

    if (onlyPayShapEnabled()) {
      const { data: payShapCreated, error: payShapError } = await admin.rpc("create_payshap_checkout_orders", {
        p_group: result.group_id,
      });
      if (payShapError) {
        const message = payShapError.message === "vendor_shapid_missing"
          ? "A shop in this order has not set a PayShap ID."
          : "Could not prepare PayShap payment.";
        throw new HttpError(409, message, payShapError.message);
      }
      const orderIds = (payShapCreated?.order_ids ?? []) as string[];
      const { data: payShapOrders, error: payShapOrdersError } = orderIds.length
        ? await admin.from("orders")
          .select("id,total_cents,payshap_recipient_name,payshap_recipient_shap_id,payshap_reference,payshap_expires_at")
          .in("id", orderIds)
        : { data: [], error: null };
      if (payShapOrdersError) throw payShapOrdersError;
      const recipients = (payShapOrders ?? []).map((order) => ({
        orderId: order.id,
        recipientName: order.payshap_recipient_name,
        shapId: order.payshap_recipient_shap_id,
        amountCents: order.total_cents,
        reference: order.payshap_reference,
        expiresAt: order.payshap_expires_at,
      }));
      await dispatchOutbox(5, { channel: "whatsapp", vendorOrdersOnly: true });
      return Response.json({
        groupId: result.group_id,
        orderIds,
        publicCode: result.code,
        payshap: {
          recipients,
          reference: payShapCreated?.reference ?? recipients[0]?.reference ?? null,
          expiresAt: payShapCreated?.expires_at ?? recipients[0]?.expiresAt ?? null,
        },
      });
    }

    if (walletPayment) {
      const { data: payment, error: walletPaymentError } = await admin.rpc("pay_checkout_with_wallet", {
        p_customer: user.id,
        p_group: result.group_id,
      });
      if (walletPaymentError) {
        console.error("Wallet checkout payment failed.", { code: walletPaymentError.code, message: walletPaymentError.message });
        const { error: failError } = await admin.rpc("fail_group_payment", {
          p_group: result.group_id,
          p_provider: "wallet",
          p_reference: `wallet-failed:${result.group_id}`,
        });
        if (failError) throw failError;
        throw new HttpError(409, "We couldn't complete the wallet payment. Your wallet was not charged; choose another payment method or try again.", "wallet_payment_failed");
      }
      if (payment?.status !== "paid" && payment?.status !== "already_paid") {
        const { error: failError } = await admin.rpc("fail_group_payment", {
          p_group: result.group_id,
          p_provider: "wallet",
          p_reference: `wallet-failed:${result.group_id}`,
        });
        if (failError) throw failError;
        throw new HttpError(409, "Your wallet balance changed before payment. No funds were taken; add funds or choose another payment method.", "wallet_insufficient");
      }
      const { data: paidOrders, error: paidOrdersError } = await admin.from("orders")
        .select("id").eq("group_id", result.group_id);
      if (paidOrdersError) throw paidOrdersError;
      for (const order of paidOrders ?? []) await processNewVendorOrder(order.id);
      await dispatchOutbox(5, { channel: "whatsapp", vendorOrdersOnly: true });
      return Response.json({ groupId: result.group_id, orderIds: (paidOrders ?? []).map((order) => order.id), publicCode: result.code });
    }

    if (manualPayment) {
      const { data: created, error: createOrdersError } = await admin.rpc("create_manual_delivery_orders", {
        p_group: result.group_id,
      });
      if (createOrdersError) throw createOrdersError;
      const orderIds = (created?.order_ids ?? []) as string[];
      for (const id of orderIds) await processNewVendorOrder(id);
      await dispatchOutbox(5, { channel: "whatsapp", vendorOrdersOnly: true });
      return Response.json({ groupId: result.group_id, orderIds, publicCode: result.code });
    }
    const requestOrigin = new URL(request.url).origin;
    const appUrl = process.env.NODE_ENV !== "production" && process.env.PAYMENT_PROVIDER === "mock"
      ? requestOrigin
      : publicAppUrl("/");
    const { data: group, error: groupError } = await admin.from("checkout_groups")
      .select("total_cents").eq("id", result.group_id).single();
    if (groupError) throw groupError;
    const provider = getPayments();
    const { data: transaction, error: transactionError } = await admin.from("payment_transactions").insert({
      reference: result.group_id,
      customer_id: user.id,
      group_id: result.group_id,
      payment_type: "order",
      amount_cents: group.total_cents,
      provider: "paystack",
      channel: body.paymentOption,
      save_card: body.saveCard,
      card_nickname: body.cardNickname ?? null,
    }).select("id").single();
    if (transactionError) throw transactionError;
    let savedAuthorizationCode: string | undefined;
    if (body.paymentOption === "saved_card") {
      const { data: savedMethod, error: savedMethodError } = await admin.from("payment_methods")
        .select("id,authorization_code_enc")
        .eq("id", body.savedPaymentMethodId!).eq("customer_id", user.id).maybeSingle();
      if (savedMethodError) throw savedMethodError;
      if (!savedMethod) throw new HttpError(404, "Saved card not found.");
      savedAuthorizationCode = decryptBankAccount(savedMethod.authorization_code_enc);
      const { error: transactionMethodError } = await admin.from("payment_transactions")
        .update({ payment_method_id: savedMethod.id }).eq("id", transaction.id);
      if (transactionMethodError) throw transactionMethodError;
    }
    let payment: { redirectUrl?: string; providerRef?: string };
    try {
      const checkoutInput = {
        groupId: result.group_id,
        reference: result.group_id,
        amountCents: group.total_cents,
        paymentMethod: actualPaymentMethod as "card" | "eft",
        paymentOption: body.paymentOption as "apple_pay" | "google_pay" | "card" | "saved_card" | "pay_online",
        savedAuthorizationCode,
        saveCard: body.saveCard,
        cardNickname: body.cardNickname,
        customer: { name: body.contactName, phone, email: customerEmail! },
        metadata: {
          transaction_id: transaction.id,
          transaction_type: "order",
          customer_id: user.id,
          save_card: body.saveCard,
        },
        returnUrl: `${appUrl}/api/payments/return?reference=${result.group_id}`,
        cancelUrl: `${appUrl}/cart`,
        notifyUrl: `${appUrl}/api/webhooks/payments`,
      };
      payment = body.paymentOption === "saved_card"
        ? await provider.chargeAuthorization!(checkoutInput)
        : await provider.createCheckout(checkoutInput);
    } catch (paymentError) {
      await admin.from("payment_transactions").update({ status: "failed" }).eq("id", transaction.id);
      const { error: failureError } = await admin.rpc("fail_group_payment", {
        p_group: result.group_id,
        p_provider: paymentAccountingProvider(provider.name),
        p_reference: result.group_id,
      });
      if (failureError) throw failureError;
      throw paymentError;
    }
    const { error: referenceError } = await admin.from("checkout_groups")
      .update({
        provider: paymentAccountingProvider(provider.name),
        provider_reference: payment.providerRef ?? result.group_id,
        payment_redirect_url: payment.redirectUrl ?? null,
      }).eq("id", result.group_id);
    if (referenceError) throw referenceError;
    const { error: transactionUpdateError } = await admin.from("payment_transactions")
      .update({ provider_reference: payment.providerRef ?? result.group_id, status: "pending" })
      .eq("id", transaction.id);
    if (transactionUpdateError) throw transactionUpdateError;
    return Response.json({
      groupId: result.group_id,
      publicCode: result.code,
      redirectUrl: payment.redirectUrl,
    });
  } catch (error) {
    return toResponse(error);
  }
}
