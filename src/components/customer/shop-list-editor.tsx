"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader } from "@/components/ui/loader";
import { CustomerHeader } from "./customer-header";
import { ensureCustomerSession } from "@/lib/customer-session";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { parseShopListBudget, type ShopListKind } from "@/lib/shop-lists";
import { ShopListStepper } from "./shop-list-stepper";
import { ShopListIcon } from "./shop-list-icon";

type DraftItem = {
  key: string;
  name: string;
  quantity: number;
  brandFirst: string;
  brandSecond: string;
  note: string;
  isPriority: boolean;
  parseConfidence: number | null;
};

type ParsedItem = { name: string; quantity: number; brand_hint: string | null; note: string | null; confidence: number };
type ListRecord = { id: string; name: string; kind: ShopListKind; budget_cents: number | null };
type UploadResult = { path: string; token: string; mimeType: string; error?: string };
type EdgeFunctionError = { message?: string; context?: Response };

const typeCopy: Record<ShopListKind, { label: string; defaultName: string; intro: string }> = {
  shopping: { label: "Shopping list", defaultName: "My list", intro: "Build a personal list and set your budget." },
  stokvel: { label: "Stokvel", defaultName: "Stokvel - ", intro: "The appointed organiser creates and follows one Shop Run for the group." },
  errands: { label: "Errands", defaultName: "My errands", intro: "Add typed requests that are not in the catalogue." },
};

function draftItems(items: ParsedItem[]): DraftItem[] {
  return items.map((item) => ({
    key: crypto.randomUUID(),
    name: item.name,
    quantity: item.quantity,
    brandFirst: item.brand_hint ?? "",
    brandSecond: "",
    note: item.note ?? "",
    isPriority: false,
    parseConfidence: item.confidence,
  }));
}

function localParsePastedList(text: string): ParsedItem[] {
  const numberWords: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
  const lines = text
    .split(/\n|[;,]/)
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
    .filter(Boolean)
    .slice(0, 100);
  return lines.map((line) => {
    const quantityMatch = line.match(/^(?:(\d+)\s*[x×]\s*|(\d+)\s+|([a-z]+)\s+)/i);
    let quantity = 1;
    let name = line;
    if (quantityMatch) {
      const count = quantityMatch[1] ?? quantityMatch[2] ?? quantityMatch[3];
      const parsed = count ? (/^\d+$/.test(count) ? Number(count) : numberWords[count.toLowerCase()] ?? 1) : 1;
      if (parsed > 0 && parsed <= 999) {
        quantity = parsed;
        name = line.slice(quantityMatch[0].length).trim();
      }
    }
    name = name.replace(/\s*(?:x|×)\s*\d+\s*$/i, "").trim();
    return { name: name.slice(0, 120), quantity, brand_hint: null, note: null, confidence: 0.55 };
  }).filter((item) => item.name);
}

async function parseWithGemini(body: { listId: string; text?: string; uploadPath?: string; mimeType?: string }) {
  const { data, error } = await supabaseBrowser().functions.invoke("shop-list-parse", { body });
  if (!error) return data as { items?: ParsedItem[]; error?: string };
  const edgeError = error as EdgeFunctionError;
  let detail = "";
  if (edgeError.context instanceof Response) {
    try {
      const responseBody = await edgeError.context.clone().json() as { error?: string };
      detail = responseBody.error ?? "";
    } catch {
      detail = "";
    }
  }
  throw new Error(detail || edgeError.message || "Could not read this list. You can enter items manually.");
}

export function ShopListEditor({ kind = "shopping" }: { kind?: ShopListKind }) {
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement | null>(null);
  const [name, setName] = useState(typeCopy[kind].defaultName);
  const [budget, setBudget] = useState("");
  const [address, setAddress] = useState("");
  const [deliveryPhone, setDeliveryPhone] = useState("");
  const [location, setLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [pastedText, setPastedText] = useState("");
  const [items, setItems] = useState<DraftItem[]>([]);
  const [step, setStep] = useState<0 | 1>(0);
  const [listId, setListId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    function onLocationUpdated(event: Event) {
      const detail = (event as CustomEvent<{ lat?: number; lng?: number; label?: string }>).detail;
      if (!detail || !Number.isFinite(detail.lat) || !Number.isFinite(detail.lng)) return;
      setLocation({ lat: detail.lat as number, lng: detail.lng as number });
      setAddress(detail.label ?? "Selected delivery address");
    }
    readLocation();
    window.addEventListener("freshmade:location-updated", onLocationUpdated);
    return () => window.removeEventListener("freshmade:location-updated", onLocationUpdated);
  }, []);

  function readLocation() {
    try {
      const saved = JSON.parse(localStorage.getItem("freshamade-location") ?? "null") as { lat?: number; lng?: number; label?: string } | null;
      if (saved && Number.isFinite(saved.lat) && Number.isFinite(saved.lng)) {
        setLocation({ lat: saved.lat as number, lng: saved.lng as number });
        setAddress(saved.label ?? "Selected delivery address");
      }
    } catch {
      setError("Could not read the selected delivery address.");
    }
  }

  async function createDraft(source: "manual" | "upload" | "paste") {
    if (listId) return listId;
    const budgetCents = parseShopListBudget(budget);
    const response = await fetch("/api/shop-lists", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: name.trim() || typeCopy[kind].defaultName, kind, budgetCents, source, deliveryPhone: deliveryPhone.trim() || undefined }),
    });
    const body = await response.json() as { list?: ListRecord; error?: string };
    if (!response.ok || !body.list) throw new Error(body.error ?? "Could not start your Shop List.");
    setListId(body.list.id);
    return body.list.id;
  }

  async function parseText() {
    if (!pastedText.trim()) throw new Error("Paste your list text first.");
    setBusy(true);
    setError("");
    setNotice("Reading your list…");
    try {
      await ensureCustomerSession();
      const id = await createDraft("paste");
      let parsedItems: ParsedItem[];
      try {
        const parsed = await parseWithGemini({ listId: id, text: pastedText });
        parsedItems = parsed.items ?? [];
      } catch {
        parsedItems = localParsePastedList(pastedText);
        if (!parsedItems.length) throw new Error("Could not read this list. Enter the items manually.");
        setNotice("AI reading is unavailable. Review the automatically separated items before continuing.");
      }
      setItems(draftItems(parsedItems));
      setStep(1);
      setNotice(`Found ${parsedItems.length} items. Review them before continuing.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not read this list. You can enter the items manually.");
      setNotice("");
    } finally {
      setBusy(false);
    }
  }

  async function uploadFile(file: File) {
    setBusy(true);
    setError("");
    setNotice("Uploading your list…");
    try {
      await ensureCustomerSession();
      const id = await createDraft("upload");
      const uploadResponse = await fetch(`/api/shop-lists/${id}/upload`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileName: file.name, sizeBytes: file.size, mimeType: file.type }),
      });
      const upload = await uploadResponse.json() as UploadResult;
      if (!uploadResponse.ok) throw new Error(upload.error ?? "Could not prepare your upload.");
      const { error: storageError } = await supabaseBrowser().storage.from("shop-list-uploads")
        .uploadToSignedUrl(upload.path, upload.token, file, { contentType: upload.mimeType, upsert: false });
      if (storageError) throw storageError;
      setNotice("Reading your list…");
      const parsed = await parseWithGemini({ listId: id, uploadPath: upload.path, mimeType: file.type });
      if (!parsed.items) throw new Error(parsed.error ?? "Could not read this list. You can enter the items manually.");
      setItems(draftItems(parsed.items));
      setStep(1);
      setNotice(`Found ${parsed.items.length} items. Review them before continuing.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not upload this list. You can still type it manually.");
      setNotice("");
    } finally {
      setBusy(false);
    }
  }

  function addItem() {
    setItems((current) => [...current, {
      key: crypto.randomUUID(), name: "", quantity: 1, brandFirst: "", brandSecond: "", note: "", isPriority: false, parseConfidence: null,
    }]);
    setStep(1);
  }

  function updateItem(key: string, changes: Partial<DraftItem>) {
    setItems((current) => current.map((item) => item.key === key ? { ...item, ...changes } : item));
  }

  async function finishEditing() {
    if (!items.length || items.some((item) => !item.name.trim())) {
      setError("Add a name for each item before finishing your list.");
      return;
    }
    if (items.length > 100) {
      setError("A Shop List can contain up to 100 items.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("Saving your list…");
    try {
      await ensureCustomerSession();
      const id = await createDraft("manual");
      const budgetCents = parseShopListBudget(budget);
      const metadataResponse = await fetch(`/api/shop-lists/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim() || typeCopy[kind].defaultName,
          kind,
          budgetCents,
          deliveryLat: location?.lat ?? null,
          deliveryLng: location?.lng ?? null,
          deliveryAddressText: address || null,
          ...(deliveryPhone.trim() ? { deliveryPhone: deliveryPhone.trim() } : {}),
        }),
      });
      const metadata = await metadataResponse.json() as { error?: string };
      if (!metadataResponse.ok) throw new Error(metadata.error ?? "Could not save your Shop List details.");
      const itemsResponse = await fetch(`/api/shop-lists/${id}/items`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: items.map((item, index) => ({
          name: item.name.trim(),
          quantity: item.quantity,
          brandFirst: item.brandFirst.trim() || null,
          brandSecond: item.brandSecond.trim() || null,
          note: item.note.trim() || null,
          isPriority: item.isPriority,
          sortOrder: index,
          parseConfidence: item.parseConfidence,
        })) }),
      });
      const saved = await itemsResponse.json() as { items?: { id: string; name: string }[]; error?: string };
      if (!itemsResponse.ok || !saved.items) throw new Error(saved.error ?? "Could not save your Shop List items.");
      let groupingError = "";
      try {
        const { error: invokeError } = await supabaseBrowser().functions.invoke("shop-list-group", {
          body: { listId: id, items: saved.items.map((item) => ({ id: item.id, name: item.name })) },
        });
        if (invokeError) throw invokeError;
      } catch (reason) {
        groupingError = reason instanceof Error ? reason.message : "Automatic grouping is unavailable.";
        const fallbackResponse = await fetch(`/api/shop-lists/${id}/groups`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ groups: [{ name: "Other", itemIds: saved.items.map((item) => item.id) }] }),
        });
        const fallback = await fallbackResponse.json() as { error?: string };
        if (!fallbackResponse.ok) throw new Error(fallback.error ?? groupingError);
      }
      if (kind !== "errands") {
        for (const item of saved.items) {
          try {
            const response = await fetch(`/api/shop-lists/${id}/items/${item.id}/match`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
            });
            const body = await response.json() as { error?: string };
            if (!response.ok) throw new Error(body.error ?? "Could not load this catalogue match.");
          } catch (reason) {
            groupingError = groupingError || `Some catalogue matches could not load: ${reason instanceof Error ? reason.message : "Matching service unavailable."}`;
          }
        }
      }
      router.push(`/shop-lists/${id}${groupingError ? `?warning=${encodeURIComponent(groupingError)}` : ""}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save your Shop List.");
      setNotice("");
    } finally {
      setBusy(false);
    }
  }

    return (
    <div className="customer-app cm-shoplist-app">
      <CustomerHeader />
      <ShopListStepper currentStep={step} />
      <main className="cm-page">
        <div className="cm-shoplist-page">
          {step === 0 ? (
            <>
              <Link className="cm-page-back" href="/shop-lists">
                <ShopListIcon name="chevronLeft" size={18} /> Shop Lists
              </Link>
              <p className="cm-profile-eyebrow">{typeCopy[kind].label}</p>
              <h1>Create a shop list</h1>
              <p className="cm-account-subtitle">{typeCopy[kind].intro}</p>

              <section className="cm-shoplist-editor">
                <label className="cm-shoplist-field">
                  List name
                  <input maxLength={60} value={name} onChange={(event) => setName(event.target.value)} />
                </label>

                <label className="cm-shoplist-field">
                  Budget <small>(optional)</small>
                  <span className="cm-shoplist-money">
                    <b>R</b>
                    <input
                      inputMode="decimal"
                      placeholder="e.g. 500.00"
                      value={budget}
                      onChange={(event) => setBudget(event.target.value)}
                    />
                  </span>
                </label>

                <div className="cm-shoplist-field">
                  Delivery address
                  <button
                    type="button"
                    className="cm-shoplist-address"
                    onClick={() => window.dispatchEvent(new CustomEvent("freshmade:open-addresses"))}
                  >
                    <span className="cm-shoplist-icon-tile" aria-hidden="true">
                      <ShopListIcon name="pin" />
                    </span>
                    <span>{address || "Choose saved address or current location"}</span>
                  </button>
                </div>

                <label className="cm-shoplist-field">
                  WhatsApp number for updates <small>(optional)</small>
                  <input
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    maxLength={32}
                    value={deliveryPhone}
                    onChange={(event) => setDeliveryPhone(event.target.value)}
                    placeholder="082 123 4567"
                  />
                  <small>If blank, we use your registered number.</small>
                </label>

                <p className="cm-shoplist-note">
                  You’ll confirm item prices at checkout. Prices aren’t captured while building the list.
                </p>

                {kind !== "errands" && (
                  <section className="cm-shoplist-start">
                    <h2>Start your list</h2>
                    <label className="cm-shoplist-field">
                      Paste a text list
                      <textarea
                        value={pastedText}
                        onChange={(event) => setPastedText(event.target.value)}
                        placeholder={"One item per line\nMilk 2L x2\nSasko brown bread x2"}
                      />
                    </label>
                    <div className="cm-shoplist-action-row">
                      <button
                        type="button"
                        className="cm-button cm-button--small"
                        aria-busy={busy}
                        data-loader={busy ? "true" : undefined}
                        disabled={busy || !pastedText.trim()}
                        onClick={() => void parseText()}
                      >
                        {busy ? (
                          <Loader size={22} label="Reading…" className="fm-loader--button" />
                        ) : (
                          <>
                            <ShopListIcon name="list" size={17} /> Read pasted list
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        className="cm-button cm-button--secondary cm-button--small"
                        aria-busy={busy}
                        data-loader={busy ? "true" : undefined}
                        disabled={busy}
                        onClick={() => fileInput.current?.click()}
                      >
                        {busy ? (
                          <Loader size={22} label="Working…" className="fm-loader--button" />
                        ) : (
                          <>
                            <ShopListIcon name="upload" size={17} /> Upload photo or PDF
                          </>
                        )}
                      </button>
                      <input
                        ref={fileInput}
                        hidden
                        type="file"
                        accept="image/jpeg,image/png,image/webp,application/pdf"
                        onChange={(event) => {
                          const file = event.target.files?.[0];
                          if (file) void uploadFile(file);
                          event.currentTarget.value = "";
                        }}
                      />
                    </div>
                    <p className="cm-shoplist-fine">
                      Photos, screenshots, PDFs and pasted text are parsed privately. You can edit every suggestion.
                    </p>
                  </section>
                )}

                {kind === "errands" && (
                  <button type="button" className="cm-button cm-button--secondary" onClick={addItem}>
                    <ShopListIcon name="plus" size={17} /> Add your first request
                  </button>
                )}

                {notice && <p className="fm-snackbar fm-snackbar--info" role="status">{notice}</p>}
                {error && <p className="fm-snackbar fm-snackbar--error" role="alert">{error}</p>}

                {kind !== "errands" && (
                  <button type="button" className="cm-shoplist-manual-card" onClick={addItem}>
                    <span className="cm-shoplist-manual-icon" aria-hidden="true">
                      <ShopListIcon name="plus" size={20} />
                    </span>
                    <span>
                      <strong>Add items manually</strong>
                      <small>Type names and quantities yourself</small>
                    </span>
                    <span className="cm-shoplist-manual-arrow" aria-hidden="true">
                      <ShopListIcon name="chevronRight" size={18} />
                    </span>
                  </button>
                )}
              </section>
            </>
          ) : (
            <>
              <button className="cm-page-back" type="button" onClick={() => setStep(0)}>
                <ShopListIcon name="chevronLeft" size={18} /> Edit list details
              </button>
              <p className="cm-profile-eyebrow">{typeCopy[kind].label}</p>
              <h1>Review your items</h1>
              <p className="cm-account-subtitle">
                Found {items.length} items. Check names, quantities and brands, then continue. You can edit every suggestion.
              </p>

              <section className="cm-shoplist-editor cm-shoplist-review">
                <div className="cm-shoplist-group-heading">
                  <h2>Items</h2>
                  <button className="cm-button cm-button--secondary cm-button--small" type="button" onClick={addItem}>
                    <ShopListIcon name="plus" size={16} /> Add item
                  </button>
                </div>

                {items.map((item, index) => (
                  <article
                    className={`cm-shoplist-item-editor${item.parseConfidence !== null && item.parseConfidence < 0.5 ? " cm-shoplist-low-confidence" : ""}`}
                    key={item.key}
                  >
                    <div className="cm-shoplist-item-editor-main">
                      <div className="cm-shoplist-edit-top">
                        <span className="cm-shoplist-item-number">{index + 1}</span>
                        <label className="cm-shoplist-field">
                          Item name
                          <input
                            value={item.name}
                            maxLength={120}
                            onChange={(event) => updateItem(item.key, { name: event.target.value })}
                          />
                        </label>
                        <button
                          type="button"
                          className="cm-shoplist-remove"
                          aria-label={`Remove ${item.name || "item"}`}
                          onClick={() => setItems((current) => current.filter((entry) => entry.key !== item.key))}
                        >
                          <ShopListIcon name="trash" size={17} />
                        </button>
                      </div>

                      <div className="cm-shoplist-edit-grid">
                        <div className="cm-shoplist-field">
                          Quantity
                          <span className="cm-shoplist-qty">
                            <button
                              type="button"
                              aria-label={`Decrease ${item.name || "item"} quantity`}
                              disabled={item.quantity <= 1}
                              onClick={() => updateItem(item.key, { quantity: Math.max(1, item.quantity - 1) })}
                            >
                              −
                            </button>
                            <input
                              aria-label={`${item.name || "Item"} quantity`}
                              type="number"
                              min={1}
                              max={999}
                              value={item.quantity}
                              onChange={(event) =>
                                updateItem(item.key, { quantity: Math.max(1, Number(event.target.value) || 1) })
                              }
                            />
                            <button
                              type="button"
                              aria-label={`Increase ${item.name || "item"} quantity`}
                              disabled={item.quantity >= 999}
                              onClick={() => updateItem(item.key, { quantity: Math.min(999, item.quantity + 1) })}
                            >
                              +
                            </button>
                          </span>
                        </div>

                        {kind !== "errands" && (
                          <>
                            <label className="cm-shoplist-field">
                              First brand
                              <input
                                maxLength={80}
                                placeholder="Optional"
                                value={item.brandFirst}
                                onChange={(event) => updateItem(item.key, { brandFirst: event.target.value })}
                              />
                            </label>
                            <label className="cm-shoplist-field">
                              Second brand
                              <input
                                maxLength={80}
                                placeholder="Optional"
                                value={item.brandSecond}
                                onChange={(event) => updateItem(item.key, { brandSecond: event.target.value })}
                              />
                            </label>
                          </>
                        )}

                        <label className="cm-shoplist-field">
                          Note
                          <input
                            maxLength={300}
                            placeholder="Optional"
                            value={item.note}
                            onChange={(event) => updateItem(item.key, { note: event.target.value })}
                          />
                        </label>
                      </div>

                      {item.parseConfidence !== null && item.parseConfidence < 0.5 && (
                        <small className="cm-shoplist-low-flag" role="status">
                          <ShopListIcon name="alert" size={14} /> Low confidence. Please check this item.
                        </small>
                      )}

                      <label className="cm-shoplist-priority-toggle">
                        <input
                          type="checkbox"
                          checked={item.isPriority}
                          onChange={(event) => updateItem(item.key, { isPriority: event.target.checked })}
                        />
                        Priority item
                      </label>
                    </div>
                  </article>
                ))}

                {notice && <p className="fm-snackbar fm-snackbar--info" role="status">{notice}</p>}
                {error && <p className="fm-snackbar fm-snackbar--error" role="alert">{error}</p>}
              </section>

              <div className="cm-shoplist-cta">
                <div>
                  <span>{items.length} item{items.length === 1 ? "" : "s"}</span>
                  <span>Budget {budget ? `R ${budget}` : "not set"}</span>
                </div>
                <button
                  type="button"
                  className="cm-button cm-button--block"
                  disabled={busy || items.length === 0}
                  onClick={() => void finishEditing()}
                >
                  {busy ? (
                    "Saving…"
                  ) : (
                    <>
                      Done — group and match items <ShopListIcon name="check" size={18} />
                    </>
                  )}
                </button>
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
