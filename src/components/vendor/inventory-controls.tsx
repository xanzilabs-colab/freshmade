"use client";

import { useCallback, useEffect, useState } from "react";
import { DAILY_STOCK_RESET_TIME, isDailyStockConfirmationCurrent } from "@/lib/daily-stock";
import { displayProductName } from "@/lib/product-display";

type InventoryProduct = {
  id: string;
  name: string;
  track_stock: boolean;
  stock_count: number | null;
};
type InventoryResponse = {
  requiresDailyStock: boolean;
  isLivestock?: boolean;
  stockConfirmedForCurrentCycle?: boolean;
  lastStockUpdateTimestamp?: string | null;
  products?: InventoryProduct[];
  error?: string;
};
type LivestockResponse = {
  maxLivestockPerOrder?: number | null;
  error?: string;
};

function updatedLabel(value: string) {
  return new Intl.DateTimeFormat("en-ZA", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Johannesburg",
  }).format(new Date(value));
}

export function VendorInventoryControls() {
  const [data, setData] = useState<InventoryResponse | null>(null);
  const [stockCounts, setStockCounts] = useState<Record<string, string>>({});
  const [capEnabled, setCapEnabled] = useState(false);
  const [cap, setCap] = useState("");
  const [busy, setBusy] = useState<"stock" | "item" | "cap" | "">("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [clock, setClock] = useState(() => Date.now());
  const stockConfirmedForCurrentCycle = Boolean(
    data?.requiresDailyStock
      && isDailyStockConfirmationCurrent(data.lastStockUpdateTimestamp ?? null, new Date(clock)),
  );

  const load = useCallback(async () => {
    const response = await fetch("/api/vendor/inventory", { cache: "no-store" });
    const result = await response.json() as InventoryResponse;
    if (!response.ok) throw new Error(result.error ?? "Could not load stock settings.");
    setData(result);
    if (result.requiresDailyStock) {
      setStockCounts(Object.fromEntries((result.products ?? []).map((product) => [
        product.id,
        String(product.stock_count ?? 0),
      ])));
    }
    if (result.isLivestock) {
      const capResponse = await fetch("/api/vendor/livestock", { cache: "no-store" });
      const capResult = await capResponse.json() as LivestockResponse;
      if (!capResponse.ok) throw new Error(capResult.error ?? "Could not load livestock order settings.");
      const max = capResult.maxLivestockPerOrder ?? null;
      setCapEnabled(max !== null);
      setCap(max === null ? "" : String(max));
    } else {
      setCapEnabled(false);
      setCap("");
    }
  }, []);

  useEffect(() => {
    void load().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load stock settings."));
  }, [load]);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  async function submit(action: "update_stock" | "update_item_stock" | "set_order_cap", product?: InventoryProduct) {
    setBusy(action === "set_order_cap" ? "cap" : action === "update_item_stock" ? "item" : "stock");
    setError("");
    setMessage("");
    try {
      const payload = action === "update_stock"
        ? {
          items: (data?.products ?? []).map((product) => ({
            productId: product.id,
            stockCount: Number(stockCounts[product.id]),
          })),
        }
        : action === "update_item_stock"
          ? {
            productId: product?.id,
            stockCount: Number(product ? stockCounts[product.id] : NaN),
          }
        : {
          action,
          maxLivestockPerOrder: capEnabled ? Number(cap) : null,
        };
      if (action === "update_stock" && (data?.products ?? []).some((product) => (
        !Number.isInteger(Number(stockCounts[product.id]))
        || Number(stockCounts[product.id]) < 0
        || Number(stockCounts[product.id]) > 10000
      ))) {
        throw new Error("Enter a valid stock count for every menu item.");
      }
      if (action === "update_item_stock" && (
        !product
        || !Number.isInteger(Number(stockCounts[product.id]))
        || Number(stockCounts[product.id]) < 0
        || Number(stockCounts[product.id]) > 10000
      )) {
        throw new Error("Enter a valid stock count between 0 and 10,000.");
      }
      if (action === "set_order_cap" && capEnabled && (!Number.isInteger(Number(cap)) || Number(cap) < 1 || Number(cap) > 10000)) {
        throw new Error("Enter a maximum order quantity between 1 and 10,000.");
      }

      const stockAction = action === "update_stock" ? "update_daily_stock" : action;
      const response = await fetch(action === "set_order_cap" ? "/api/vendor/livestock" : "/api/vendor/inventory", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action === "set_order_cap" ? payload : { action: stockAction, ...payload }),
      });
      const result = await response.json() as InventoryResponse & LivestockResponse;
      if (!response.ok) throw new Error(result.error ?? "Could not save stock settings.");
      if (action !== "set_order_cap") {
        setData(result);
        if (action === "update_stock") {
          setStockCounts(Object.fromEntries((result.products ?? []).map((product) => [
            product.id,
            String(product.stock_count ?? 0),
          ])));
        } else if (product) {
          setStockCounts((current) => ({ ...current, [product.id]: String(stockCounts[product.id]) }));
        }
      } else {
        const max = result.maxLivestockPerOrder ?? null;
        setCapEnabled(max !== null);
        setCap(max === null ? "" : String(max));
      }
      setMessage(action === "update_stock"
        ? "Stock counts are confirmed for this daily cycle. You can reopen your shop from Home if it is closed."
        : action === "update_item_stock"
          ? `${product?.name ?? "Item"} stock updated. Your daily stock confirmation is unchanged.`
        : "Maximum order setting saved.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save stock settings.");
    } finally {
      setBusy("");
    }
  }

  if (data && !data.requiresDailyStock) {
    return <section className="card mt-4 p-5"><p className="text-sm text-[var(--text-2)]">Daily stock confirmation is not required for this shop.</p></section>;
  }

  return <section id="vendor-inventory-controls" className="card mt-4 space-y-5 p-5" aria-labelledby="vendor-inventory-heading">
    {!data && <p className="text-sm text-[var(--text-2)]">{error || "Checking stock settings…"}</p>}
    {data?.requiresDailyStock && <>
    <div>
      <h2 id="vendor-inventory-heading" className="font-bold">{data.isLivestock ? "Live chicken stock tracker" : "Daily stock tracker"}</h2>
      <p className="mt-1 text-sm text-[var(--text-2)]">Confirm every menu item from {DAILY_STOCK_RESET_TIME} SAST each day. Orders automatically reduce stock. You can also update counts any time you restock or sell in-store.</p>
      {stockConfirmedForCurrentCycle
        ? <p className="mt-2 text-sm font-semibold text-[var(--success)]">Stock confirmed for this cycle{data.lastStockUpdateTimestamp ? ` at ${updatedLabel(data.lastStockUpdateTimestamp)}` : ""}.</p>
        : <p className="mt-2 text-sm font-semibold text-[var(--danger)]">Your shop stays closed until you save this cycle’s stock counts.</p>}
    </div>
    {(data.products ?? []).length ? <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); void submit("update_stock"); }}>
      <div className="sticky top-2 z-10 rounded-xl bg-white/95 p-1 shadow-sm backdrop-blur">
        <button className="btn btn-primary w-full" type="submit" disabled={busy !== ""} aria-busy={busy === "stock"}>
          {busy === "stock"
            ? "Saving stock…"
            : stockConfirmedForCurrentCycle
              ? "Save all stock counts"
              : `Confirm all ${data.products?.length ?? 0} stock counts for this cycle`}
        </button>
      </div>
      {(data.products ?? []).map((product) => <div key={product.id} className="flex items-center justify-between gap-3 text-sm font-semibold">
        <label className="flex min-w-0 flex-1 items-center justify-between gap-3">
          <span className="min-w-0">{displayProductName(product.name)}</span>
          <span className="flex shrink-0 items-center gap-2">
            <input
              aria-label={`${displayProductName(product.name)} ${data.isLivestock ? "live stock" : "stock"} count`}
              className="field w-24"
              type="number"
              min="0"
              max="10000"
              step="1"
              required
              value={stockCounts[product.id] ?? ""}
              onChange={(event) => setStockCounts((current) => ({ ...current, [product.id]: event.target.value }))}
            />
            <span className="text-[var(--text-2)]">{data.isLivestock ? "birds" : "units"}</span>
          </span>
        </label>
        {stockConfirmedForCurrentCycle && <button className="btn btn-light" type="button" disabled={busy !== ""} onClick={() => void submit("update_item_stock", product)} aria-busy={busy === "item"}>
          Save
        </button>}
      </div>)}
    </form> : <p className="rounded-lg bg-[var(--bg)] p-3 text-sm text-[var(--text-2)]">Add at least one menu item before recording stock.</p>}

    {data.isLivestock && <form className="space-y-3 border-t border-[var(--line)] pt-4" onSubmit={(event) => { event.preventDefault(); void submit("set_order_cap"); }}>
      <h3 className="font-bold">Per-order bird limit</h3>
      <label className="flex items-center gap-3 text-sm font-semibold">
        <input type="checkbox" checked={capEnabled} onChange={(event) => setCapEnabled(event.target.checked)} />
        Set a maximum number of live birds per customer order
      </label>
      {capEnabled && <label className="block text-sm font-semibold">Maximum birds per order
        <input className="field mt-1" type="number" min="1" max="10000" step="1" required value={cap} onChange={(event) => setCap(event.target.value)} />
      </label>}
      <button className="btn btn-light w-full" type="submit" disabled={busy !== ""} aria-busy={busy === "cap"}>
        {busy === "cap" ? "Saving limit…" : "Save order limit"}
      </button>
    </form>}

    {error && <p role="alert" className="text-sm text-[var(--danger)]">{error}</p>}
    {message && <p role="status" className="text-sm text-[var(--success)]">{message}</p>}
    </>}
  </section>;
}
