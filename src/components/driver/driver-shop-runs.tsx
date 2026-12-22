"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { googleMapsNavigationUrl } from "@/lib/navigation";
import { supabaseBrowser } from "@/lib/supabase/browser";

type RunItem = {
  id: string;
  group_id: string | null;
  name: string;
  quantity: number;
  note: string | null;
  is_priority: boolean;
  status: string;
  found_qty: number | null;
  found_price_cents: number | null;
  skipped_at: string | null;
  alternative_status: string;
  catalogue_product_id: string | null;
  image_url: string | null;
  shop_catalogue_products: { name: string; brand: string | null; size_label: string | null; price_cents: number } | null;
};
type Group = { id: string; name: string; sort_order: number };
type Partner = { id: string; name: string; coveredCount: number; estimatedTotal: number };
type ShopList = {
  id: string;
  name: string;
  kind: string;
  budget_cents: number | null;
  subtotal_cents: number;
  payment_status: string;
  delivery_address_text: string | null;
  delivery_lat: number | null;
  delivery_lng: number | null;
  contact_name?: string | null;
  contact_phone_e164?: string | null;
  shop_list_groups: Group[];
  shop_list_items: RunItem[];
};
export type DriverShopRun = {
  id: string;
  mode: string | null;
  status: string;
  claim_expires_at: string | null;
  driver_arrived_at?: string | null;
  bag_count: number | null;
  shop_run_receipts?: { id: string; file_name: string | null; shop_name: string; total_cents: number; uploaded_at: string }[];
  shop_list: ShopList;
  suggestedPartners: Partner[];
  shop_run_carts?: {
    id: string;
    status: string;
    shop_run_cart_lines: { id: string; list_item_id: string | null; qty: number; unit_price_cents: number; barcode: string | null }[];
  }[];
};

type RunReceipt = NonNullable<DriverShopRun["shop_run_receipts"]>[number];

const money = (cents: number) => new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR" }).format(cents / 100);

export function DriverShopRuns({ board, active, onReload }: {
  board: DriverShopRun[];
  active: DriverShopRun[];
  onReload: () => Promise<void>;
}) {
  const [mode, setMode] = useState<"partner_pickup" | "in_store">("in_store");
  const [partnerId, setPartnerId] = useState("");
  const [busy, setBusy] = useState("");
  const [runErrors, setRunErrors] = useState<Record<string, string>>({});
  const [runMessages, setRunMessages] = useState<Record<string, string>>({});
  const [recentlyUploadedReceipts, setRecentlyUploadedReceipts] = useState<Record<string, RunReceipt[]>>({});
  const [receiptProgress, setReceiptProgress] = useState<Record<string, string>>({});
  const [fullscreen, setFullscreen] = useState<string | null>(null);
  const [bagCounts, setBagCounts] = useState<Record<string, number>>({});
  const [alternative, setAlternative] = useState<Record<string, { text: string; price: string }>>({});
  const [receipt, setReceipt] = useState<Record<string, { shop: string; total: string }>>({});
  const [foundPrices, setFoundPrices] = useState<Record<string, string>>({});
  const [foundQuantities, setFoundQuantities] = useState<Record<string, number>>({});
  const [barcodes, setBarcodes] = useState<Record<string, string>>({});
  const [deliveryPins, setDeliveryPins] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!fullscreen) return;
    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setFullscreen(null);
    };
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [fullscreen]);

  async function send(runId: string, body: Record<string, unknown>, endpoint = `/api/driver/shop-runs/${runId}`) {
    setBusy(`${runId}:${String(body.action ?? "claim")}`);
    setRunErrors((current) => ({ ...current, [runId]: "" }));
    try {
      const response = await fetch(endpoint, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not update this Shop Run.");
      await onReload();
    } catch (reason) {
      setRunErrors((current) => ({ ...current, [runId]: reason instanceof Error ? reason.message : "Could not update this Shop Run." }));
    } finally {
      setBusy("");
    }
  }

  async function claim(runId: string) {
    setBusy(`${runId}:claim`);
    setRunErrors((current) => ({ ...current, [runId]: "" }));
    try {
      const response = await fetch("/api/driver/shop-runs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ runId }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not claim this Shop Run.");
      await onReload();
    } catch (reason) {
      setRunErrors((current) => ({ ...current, [runId]: reason instanceof Error ? reason.message : "Could not claim this Shop Run." }));
    } finally {
      setBusy("");
    }
  }

  async function uploadReceipt(runId: string, file: File) {
    const values = receipt[runId] ?? { shop: "", total: "" };
    const total = Number(values.total);
    if (file.size > 8_388_608) {
      setRunErrors((current) => ({ ...current, [runId]: "Choose a receipt photo smaller than 8 MB." }));
      return;
    }
    if (!values.shop.trim() || !values.total.trim() || !Number.isFinite(total) || total < 0) {
      setRunErrors((current) => ({ ...current, [runId]: "Enter the shop name and a valid till total before uploading the receipt." }));
      return;
    }
    setBusy(`${runId}:receipt`);
    setRunErrors((current) => ({ ...current, [runId]: "" }));
    setRunMessages((current) => ({ ...current, [runId]: "" }));
    setReceiptProgress((current) => ({ ...current, [runId]: "Preparing receipt upload…" }));
    try {
      const response = await fetch(`/api/driver/shop-runs/${runId}/receipts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mimeType: file.type, sizeBytes: file.size }),
      });
      const upload = await response.json() as { path?: string; token?: string; mimeType?: string; error?: string };
      if (!response.ok || !upload.path || !upload.token || !upload.mimeType) throw new Error(upload.error ?? "Could not prepare receipt upload.");
      setReceiptProgress((current) => ({ ...current, [runId]: "Uploading till slip…" }));
      const { error: uploadError } = await supabaseBrowser().storage.from("shop-run-photos")
        .uploadToSignedUrl(upload.path, upload.token, file, { contentType: upload.mimeType, upsert: false });
      if (uploadError) throw new Error(`Till-slip photo upload failed: ${uploadError.message}`);
      setReceiptProgress((current) => ({ ...current, [runId]: "Saving receipt…" }));
      const saveResponse = await fetch(`/api/driver/shop-runs/${runId}/receipts`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: upload.path, fileName: file.name, shopName: values.shop.trim(), totalCents: Math.round(total * 100) }),
      });
      const saved = await saveResponse.json() as { receipt?: RunReceipt; error?: string };
      if (!saveResponse.ok || !saved.receipt) throw new Error(saved.error ?? "Could not save this receipt.");
      const uploadedReceipt = saved.receipt;
      setRecentlyUploadedReceipts((current) => ({
        ...current,
        [runId]: [...(current[runId] ?? []).filter((item) => item.id !== uploadedReceipt.id), uploadedReceipt],
      }));
      setRunMessages((current) => ({ ...current, [runId]: `${uploadedReceipt.file_name ?? file.name} uploaded successfully.` }));
    } catch (reason) {
      setRunErrors((current) => ({ ...current, [runId]: reason instanceof Error ? reason.message : "Could not upload this receipt." }));
    } finally {
      setBusy("");
      setReceiptProgress((current) => ({ ...current, [runId]: "" }));
    }
  }

  function runCard(run: DriverShopRun, isActive: boolean) {
    const list = run.shop_list;
    const items = list.shop_list_items.slice().sort((a, b) => Number(b.is_priority) - Number(a.is_priority));
    const done = items.filter((item) => ["found", "not_found", "substituted", "skipped"].includes(item.status)).length;
    const groupById = new Map(list.shop_list_groups.map((group) => [group.id, group.name]));
    const orderedGroups = list.shop_list_groups.slice().sort((a, b) => a.sort_order - b.sort_order);
    const itemGroups = orderedGroups.map((group) => ({
      id: group.id,
      name: group.name,
      items: items.filter((item) => item.group_id === group.id),
    })).filter((group) => group.items.length > 0);
    const groupedItemIds = new Set(itemGroups.flatMap((group) => group.items.map((item) => item.id)));
    const ungroupedItems = items.filter((item) => !groupedItemIds.has(item.id));
    const receiptsById = new Map((recentlyUploadedReceipts[run.id] ?? []).map((receipt) => [receipt.id, receipt]));
    for (const receipt of run.shop_run_receipts ?? []) receiptsById.set(receipt.id, receipt);
    const receipts = [...receiptsById.values()];
    const paymentWindowExpired = Boolean(run.claim_expires_at && Date.parse(run.claim_expires_at) <= Date.now());
    const isExpanded = fullscreen === run.id;
    const hasListContent = run.status === "shopping" ? isActive : !isActive || isExpanded;
    const deliveryMapUrl = list.delivery_lat !== null && list.delivery_lng !== null
      ? googleMapsNavigationUrl(list.delivery_lat, list.delivery_lng)
      : list.delivery_address_text
        ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(list.delivery_address_text)}`
        : null;
    return <article className={`driver-card driver-shop-run${fullscreen === run.id ? " driver-shop-run-fullscreen" : ""}`} key={run.id}>
      <header className="driver-shop-run-head">
        <div><span className="driver-shop-run-eyebrow">{list.kind === "stokvel" ? "Stokvel list" : list.kind === "errands" ? "Errands" : "Shopping list"}</span><h3>{list.name}</h3><span>{items.length} items · {list.budget_cents === null ? "No budget" : `Budget ${money(list.budget_cents)}`}</span></div>
        <button type="button" className="driver-button driver-button-small driver-button-green" aria-expanded={isExpanded} aria-controls={hasListContent ? `driver-shop-run-list-${run.id}` : undefined} onClick={() => setFullscreen(isExpanded ? null : run.id)}>{isExpanded ? "Close list" : "View full list"}</button>
      </header>
      {runErrors[run.id] && <p role="alert" className="driver-notice driver-notice-error">{runErrors[run.id]}</p>}
      {runMessages[run.id] && <p role="status" className="driver-notice">{runMessages[run.id]}</p>}
      {isExpanded && <section className="driver-shop-run-summary" aria-label="Shop List details">
        <div><span>Estimated items</span><strong>{money(list.subtotal_cents)}</strong></div>
        <div><span>Budget</span><strong>{list.budget_cents === null ? "Not set" : money(list.budget_cents)}</strong></div>
        <div><span>Progress</span><strong>{done} / {items.length}</strong></div>
      </section>}
      {!isActive && list.delivery_address_text && <p className="driver-sub">Deliver to {list.delivery_address_text}</p>}
      {isActive && (list.delivery_address_text || list.contact_phone_e164 || deliveryMapUrl) && <section className="driver-shop-run-destination" aria-label="Customer delivery destination">
        <div>
          <span className="driver-shop-run-eyebrow">Delivery destination</span>
          <strong>{list.contact_name || "Customer"}</strong>
          <p>{list.delivery_address_text || (deliveryMapUrl ? "Customer delivery pin" : "Delivery address unavailable")}</p>
        </div>
        <div className="driver-shop-run-destination-actions">
          {list.contact_phone_e164 && <a className="driver-button driver-button-small" href={`tel:${list.contact_phone_e164}`}>Call customer</a>}
          {deliveryMapUrl && <a className="driver-button driver-button-small driver-button-green" href={deliveryMapUrl} target="_blank" rel="noreferrer">Navigate in Google Maps</a>}
        </div>
      </section>}
      <div className="driver-shop-run-progress" aria-label={`${done} of ${items.length} items updated`}>
        <span style={{ width: `${items.length ? done / items.length * 100 : 0}%` }} />
      </div>
      <p className="driver-sub">{done} of {items.length} items updated · {items.filter((item) => item.status === "found").length} found · {items.filter((item) => item.status === "not_found").length} not found · {items.filter((item) => item.status === "skipped").length} skipped</p>
      {receipts.length > 0 && <section className="driver-shop-run-receipts" aria-label="Uploaded till slips" aria-live="polite">
        <h4>Uploaded till slips</h4>
        {receipts.map((receipt) => <div className="driver-shop-run-receipt" key={receipt.id}>
          <span className="driver-shop-run-receipt-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24"><path d="M7 3h7l4 4v14H7z" /><path d="M14 3v5h5M10 12h5M10 16h5" /></svg>
          </span>
          <span className="driver-shop-run-receipt-copy">
            <strong>{receipt.file_name || "Till slip"}</strong>
            <small>{receipt.shop_name} · {money(receipt.total_cents)} · Uploaded {new Date(receipt.uploaded_at).toLocaleString()}</small>
          </span>
          <span className="driver-shop-run-receipt-status">Uploaded</span>
        </div>)}
      </section>}
      {run.status !== "shopping" && (!isActive || isExpanded) && <section className="driver-shop-run-request" id={`driver-shop-run-list-${run.id}`} aria-label="Requested Shop List items">
        <div className="driver-shop-run-request-heading"><h4>Requested items</h4><span>{items.length} total</span></div>
        {itemGroups.map((group) => <div className="driver-shop-run-request-group" key={group.id}>
          <h5>{group.name}</h5>
          {group.items.map((item) => <article className="driver-shop-run-request-item" key={item.id}>
            <span className="driver-shop-run-item-image" aria-hidden="true">
              {item.image_url ? <Image src={item.image_url} alt="" width={52} height={52} unoptimized /> : <span>□</span>}
            </span>
            <div className="driver-shop-run-request-copy">
              <strong>{item.name}{item.is_priority && <span className="driver-shop-run-priority">Priority</span>}</strong>
              <span>Requested quantity: {item.quantity}</span>
              {item.note && <small>Note: {item.note}</small>}
              {item.shop_catalogue_products && <small>
                {[item.shop_catalogue_products.brand, item.shop_catalogue_products.size_label].filter(Boolean).join(" · ") || item.shop_catalogue_products.name}
                {item.shop_catalogue_products.price_cents > 0 ? ` · Est. ${money(item.shop_catalogue_products.price_cents)} each` : ""}
              </small>}
            </div>
            <span className="driver-shop-run-item-status">{item.status.replaceAll("_", " ")}</span>
          </article>)}
        </div>)}
        {ungroupedItems.length > 0 && <div className="driver-shop-run-request-group">
          <h5>{itemGroups.length ? "Other items" : "Items"}</h5>
          {ungroupedItems.map((item) => <article className="driver-shop-run-request-item" key={item.id}>
            <span className="driver-shop-run-item-image" aria-hidden="true">
              {item.image_url ? <Image src={item.image_url} alt="" width={52} height={52} unoptimized /> : <span>□</span>}
            </span>
            <div className="driver-shop-run-request-copy">
              <strong>{item.name}{item.is_priority && <span className="driver-shop-run-priority">Priority</span>}</strong>
              <span>Requested quantity: {item.quantity}</span>
              {item.note && <small>Note: {item.note}</small>}
              {item.shop_catalogue_products && <small>
                {[item.shop_catalogue_products.brand, item.shop_catalogue_products.size_label].filter(Boolean).join(" · ") || item.shop_catalogue_products.name}
                {item.shop_catalogue_products.price_cents > 0 ? ` · Est. ${money(item.shop_catalogue_products.price_cents)} each` : ""}
              </small>}
            </div>
            <span className="driver-shop-run-item-status">{item.status.replaceAll("_", " ")}</span>
          </article>)}
        </div>}
      </section>}
      {!isActive && <p className="driver-sub">The customer will pay after you accept. Shopping stays locked until payment clears; unpaid claims expire after 15 minutes.</p>}
      {isActive && run.status === "claimed" && list.payment_status !== "paid" && <p className="driver-sub" role="status">
        {paymentWindowExpired
          ? "The 15-minute payment window has expired. This request will reopen shortly."
          : `Waiting for customer payment${run.claim_expires_at ? ` by ${new Date(run.claim_expires_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : ""}. You cannot start shopping until payment clears.`}
      </p>}
      {isActive && run.status === "claimed" && list.payment_status === "paid" && <div className="driver-shop-run-controls">
        <label>Shopping mode
          <select value={mode} onChange={(event) => setMode(event.target.value as typeof mode)}>
            <option value="in_store">In-store</option>
            <option value="partner_pickup" disabled={!run.suggestedPartners.length}>Partner pickup</option>
          </select>
        </label>
        {mode === "partner_pickup" && <label>Partner
          <select value={partnerId} onChange={(event) => setPartnerId(event.target.value)}>
            <option value="">Choose a partner</option>
            {run.suggestedPartners.map((partner) => <option value={partner.id} key={partner.id}>{partner.name} · {partner.coveredCount} items · est. {money(partner.estimatedTotal)}</option>)}
          </select>
        </label>}
        {run.suggestedPartners.length > 1 && <small>Split across 2 shops if one partner does not cover enough items.</small>}
        <button className="driver-button" type="button" disabled={busy !== "" || (mode === "partner_pickup" && !partnerId)} onClick={() => void send(run.id, { action: "start", mode, partnerId: mode === "partner_pickup" ? partnerId : null })}>Start shopping</button>
      </div>}
      {isActive && run.status === "shopping" && <div className="driver-shop-run-items" id={`driver-shop-run-list-${run.id}`}>
        {run.mode === "partner_pickup" && <div className="driver-shop-run-cart">
          <strong>Partner cart · {run.shop_run_carts?.[0]?.shop_run_cart_lines.length ?? 0} items</strong>
          {(run.shop_run_carts?.[0]?.shop_run_cart_lines ?? []).map((line) => {
            const requested = list.shop_list_items.find((item) => item.id === line.list_item_id);
            return <small key={line.id}>
              {line.qty} × {requested?.name ?? line.barcode ?? "Catalogue item"} · {money(line.unit_price_cents * line.qty)}
            </small>;
          })}
          <button type="button" disabled={busy !== "" || run.shop_run_carts?.[0]?.status === "confirmed"} onClick={() => void send(run.id, { action: "confirm_cart" })}>
            {run.shop_run_carts?.[0]?.status === "confirmed" ? "Cart confirmed" : "Confirm partner cart"}
          </button>
        </div>}
        {itemGroups.map((group) => {
          return <section key={group.id}>
            <h4>{group.name}</h4>
            {group.items.map((item) => {
              const quantity = item.found_qty ?? 0;
              const quantityState = ["found", "substituted"].includes(item.status) && quantity >= item.quantity ? "met"
                : ["found", "substituted"].includes(item.status) ? "partial"
                  : ["not_found", "skipped"].includes(item.status) ? "missing" : "pending";
              const alt = alternative[item.id] ?? { text: "", price: "" };
              return <div className={`driver-shop-run-item is-${quantityState}`} key={item.id}>
                <span className="driver-shop-run-item-image" aria-hidden="true">
                  {item.image_url ? <Image src={item.image_url} alt="" width={52} height={52} unoptimized /> : <span>□</span>}
                </span>
                <div className="driver-shop-run-item-info"><b>{item.name}{item.is_priority ? " · Priority" : ""}</b><small>Requested {item.quantity} · {groupById.get(item.group_id ?? "")}</small>
                  {item.status !== "pending" && <small>Status: {item.status.replaceAll("_", " ")}{item.found_qty !== null ? ` · ${item.found_qty} found` : ""}</small>}
                  {item.alternative_status === "requested" && <small>Waiting for customer approval</small>}
                </div>
                <div className="driver-shop-run-item-actions">
                  {item.status === "pending" && <>
                    {run.mode === "partner_pickup" && <span className="driver-shop-run-cart-scan">
                      <input aria-label={`Barcode for ${item.name}`} placeholder={item.catalogue_product_id ? "Optional barcode" : "Required barcode"} value={barcodes[item.id] ?? ""} onChange={(event) => setBarcodes((current) => ({ ...current, [item.id]: event.target.value }))} />
                      <button type="button" disabled={busy !== ""} onClick={() => void send(run.id, { action: "cart", itemId: item.id, barcode: barcodes[item.id] || undefined, quantity: foundQuantities[item.id] ?? item.quantity })}>Add to cart</button>
                    </span>}
                    <label className="driver-shop-run-price">Unit price (rand)
                      <input inputMode="decimal" value={foundPrices[item.id] ?? (item.shop_catalogue_products?.price_cents ? (item.shop_catalogue_products.price_cents / 100).toFixed(2) : "")} onChange={(event) => setFoundPrices((current) => ({ ...current, [item.id]: event.target.value }))} />
                    </label>
                    <label className="driver-shop-run-price">Qty found
                      <input type="number" min="1" max={item.quantity} value={foundQuantities[item.id] ?? item.quantity} onChange={(event) => setFoundQuantities((current) => ({ ...current, [item.id]: Math.max(1, Math.min(item.quantity, Number(event.target.value) || 1)) }))} />
                    </label>
                    <button type="button" disabled={busy !== ""} onClick={() => void send(run.id, {
                      action: "item", itemId: item.id, operation: "found", quantity: foundQuantities[item.id] ?? item.quantity,
                      priceCents: Math.round(Number(foundPrices[item.id] ?? (item.shop_catalogue_products?.price_cents ?? 0) / 100) * 100),
                    })}>Found</button>
                    <button type="button" disabled={busy !== ""} onClick={() => void send(run.id, { action: "item", itemId: item.id, operation: "not_found" })}>Not found</button>
                    <button type="button" disabled={busy !== ""} onClick={() => void send(run.id, { action: "item", itemId: item.id, operation: "skip" })}>Skip</button>
                    <details><summary>Alternative</summary>
                      <input aria-label={`Alternative for ${item.name}`} placeholder="What was found instead?" value={alt.text} onChange={(event) => setAlternative((current) => ({ ...current, [item.id]: { ...alt, text: event.target.value } }))} />
                      <input aria-label={`Alternative price for ${item.name}`} type="number" min="0.01" step="0.01" placeholder="Price (rand)" value={alt.price} onChange={(event) => setAlternative((current) => ({ ...current, [item.id]: { ...alt, price: event.target.value } }))} />
                      <button type="button" disabled={busy !== ""} onClick={() => void send(run.id, { action: "item", itemId: item.id, operation: "alternative", text: alt.text, priceCents: Math.round(Number(alt.price) * 100) })}>Request approval</button>
                    </details>
                  </>}
                  {item.status === "skipped" && item.skipped_at && Date.now() - Date.parse(item.skipped_at) <= 60_000
                    && <button type="button" disabled={busy !== ""} onClick={() => void send(run.id, { action: "item", itemId: item.id, operation: "undo" })}>Undo</button>}
                </div>
              </div>;
            })}
          </section>;
        })}
        {ungroupedItems.length > 0 && <section>
          <h4>{itemGroups.length ? "Other items" : "Items"}</h4>
          {ungroupedItems.map((item) => <article className="driver-shop-run-item driver-shop-run-item-static" key={item.id}>
            <span className="driver-shop-run-item-image" aria-hidden="true">
              {item.image_url ? <Image src={item.image_url} alt="" width={52} height={52} unoptimized /> : <span>□</span>}
            </span>
            <div className="driver-shop-run-item-info"><b>{item.name}</b><small>Requested {item.quantity}</small></div>
          </article>)}
        </section>}
      </div>}
      {isActive && run.status === "shopping" && <div className="driver-shop-run-complete">
        {run.mode === "in_store" && <div className="driver-shop-run-controls">
          <label>Shop name<input value={receipt[run.id]?.shop ?? ""} onChange={(event) => setReceipt((current) => ({ ...current, [run.id]: { ...(current[run.id] ?? { shop: "", total: "" }), shop: event.target.value } }))} /></label>
          <label>Till total (rand)<input inputMode="decimal" value={receipt[run.id]?.total ?? ""} onChange={(event) => setReceipt((current) => ({ ...current, [run.id]: { ...(current[run.id] ?? { shop: "", total: "" }), total: event.target.value } }))} /></label>
          <label>Upload till slip<input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" disabled={busy !== ""} onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void uploadReceipt(run.id, file);
            event.currentTarget.value = "";
          }} /></label>
        </div>}
        <div className="driver-bag-stepper">
          <span>Brown bags</span>
          <div role="group" aria-label="Brown bag quantity">
            <button type="button" aria-label="Decrease brown bags" disabled={(bagCounts[run.id] ?? 0) <= 0 || busy !== ""} onClick={() => setBagCounts((current) => ({
              ...current,
              [run.id]: Math.max(0, (current[run.id] ?? 0) - 1),
            }))}>−</button>
            <input type="number" min="0" max="100" value={bagCounts[run.id] ?? 0} onChange={(event) => setBagCounts((current) => ({
              ...current,
              [run.id]: Math.max(0, Math.min(100, Number(event.target.value) || 0)),
            }))} />
            <button type="button" aria-label="Increase brown bags" disabled={(bagCounts[run.id] ?? 0) >= 100 || busy !== ""} onClick={() => setBagCounts((current) => ({
              ...current,
              [run.id]: Math.min(100, (current[run.id] ?? 0) + 1),
            }))}>+</button>
          </div>
        </div>
        <button type="button" className="driver-button" disabled={busy !== ""} onClick={() => void send(run.id, { action: "complete", bagCount: bagCounts[run.id] ?? 0 })}>
          {busy === `${run.id}:complete` ? "Packing and completing…" : "Pack and complete shopping"}
        </button>
      </div>}
      {isActive && run.status === "packed" && <button className="driver-button" type="button" disabled={busy !== ""} onClick={() => void send(run.id, { action: "transition", status: "out_for_delivery" })}>Start delivery</button>}
      {isActive && run.status === "out_for_delivery" && <>
        {run.driver_arrived_at
          ? <p className="driver-notice" role="status">You marked yourself outside. The customer has been notified.</p>
          : <button className="driver-button driver-button-green" type="button" disabled={busy !== ""} onClick={() => void send(run.id, { action: "driver_outside" })}>
            {busy === `${run.id}:driver_outside` ? "Notifying customer…" : "I'm outside"}
          </button>}
        <div className="driver-shop-run-delivery-pin">
          <label>Customer delivery PIN
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              value={deliveryPins[run.id] ?? ""}
              onChange={(event) => setDeliveryPins((current) => ({ ...current, [run.id]: event.target.value.replace(/\D/g, "").slice(0, 6) }))}
            />
          </label>
          <button className="driver-button" type="button" disabled={busy !== "" || (deliveryPins[run.id] ?? "").length !== 6} onClick={() => void send(run.id, {
            action: "transition", status: "delivered", pin: deliveryPins[run.id],
          })}>
            {busy === `${run.id}:transition` ? "Confirming delivery…" : "Confirm delivery"}
          </button>
        </div>
      </>}
      {isActive && run.status === "delivered" && <button className="driver-button" type="button" disabled={busy !== ""} onClick={() => void send(run.id, { action: "transition", status: "closed" })}>Close Shop Run</button>}
      {!isActive && <button type="button" className="driver-button driver-shop-run-accept" disabled={busy !== ""} onClick={() => void claim(run.id)}>
        {busy === `${run.id}:claim` ? "Accepting…" : "Accept request"}
      </button>}
      {busy.startsWith(`${run.id}:`) && <p role="status">{busy === `${run.id}:receipt` ? receiptProgress[run.id] || "Saving Shop Run…" : "Saving Shop Run…"}</p>}
    </article>;
  }

  return <section className="driver-section">
    <div className="driver-section-heading"><h2>{active.length ? "Your Shop Runs" : "Available Shop Runs"}</h2><span>{active.length} active</span></div>
    {active.length > 0 && active.map((run) => runCard(run, true))}
    {!active.length && board.map((run) => runCard(run, false))}
    {!active.length && !board.length && <div className="driver-card driver-empty"><h3>No Shop Runs available</h3><p>Submitted Shop Lists appear here for shoppers to accept.</p></div>}
  </section>;
}
