"use client";

import { useCallback, useEffect, useState } from "react";

type LivestockProduct = {
  id: string;
  name: string;
  track_stock: boolean;
  stock_count: number | null;
};
type LivestockResponse = {
  isLivestock: boolean;
  stockUpdatedToday?: boolean;
  lastStockUpdateTimestamp?: string | null;
  maxLivestockPerOrder?: number | null;
  products?: LivestockProduct[];
  error?: string;
};

function updatedLabel(value: string) {
  return new Intl.DateTimeFormat("en-ZA", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Johannesburg",
  }).format(new Date(value));
}

export function LivestockControls({
  onDailyStatus,
}: {
  onDailyStatus: (status: { isLivestock: boolean; stockUpdatedToday: boolean }) => void;
}) {
  const [data, setData] = useState<LivestockResponse | null>(null);
  const [stockCounts, setStockCounts] = useState<Record<string, string>>({});
  const [capEnabled, setCapEnabled] = useState(false);
  const [cap, setCap] = useState("");
  const [busy, setBusy] = useState<"stock" | "cap" | "">("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    const response = await fetch("/api/vendor/livestock", { cache: "no-store" });
    const result = await response.json() as LivestockResponse;
    if (!response.ok) throw new Error(result.error ?? "Could not load live stock settings.");
    setData(result);
    onDailyStatus({
      isLivestock: result.isLivestock,
      stockUpdatedToday: result.stockUpdatedToday ?? false,
    });
    if (result.isLivestock) {
      setStockCounts(Object.fromEntries((result.products ?? []).map((product) => [
        product.id,
        String(product.stock_count ?? 0),
      ])));
      const max = result.maxLivestockPerOrder ?? null;
      setCapEnabled(max !== null);
      setCap(max === null ? "" : String(max));
    }
  }, [onDailyStatus]);

  useEffect(() => {
    void load().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load live stock settings."));
  }, [load]);

  async function submit(action: "update_stock" | "set_order_cap") {
    setBusy(action === "update_stock" ? "stock" : "cap");
    setError("");
    setMessage("");
    try {
      const payload = action === "update_stock"
        ? {
          action,
          items: (data?.products ?? []).map((product) => ({
            productId: product.id,
            stockCount: Number(stockCounts[product.id]),
          })),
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
      if (action === "set_order_cap" && capEnabled && (!Number.isInteger(Number(cap)) || Number(cap) < 1 || Number(cap) > 10000)) {
        throw new Error("Enter a maximum order quantity between 1 and 10,000.");
      }

      const response = await fetch("/api/vendor/livestock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = await response.json() as LivestockResponse;
      if (!response.ok) throw new Error(result.error ?? "Could not save live stock settings.");
      setData(result);
      onDailyStatus({
        isLivestock: result.isLivestock,
        stockUpdatedToday: result.stockUpdatedToday ?? false,
      });
      if (result.isLivestock) {
        setStockCounts(Object.fromEntries((result.products ?? []).map((product) => [
          product.id,
          String(product.stock_count ?? 0),
        ])));
        const max = result.maxLivestockPerOrder ?? null;
        setCapEnabled(max !== null);
        setCap(max === null ? "" : String(max));
      }
      setMessage(action === "update_stock"
        ? "Today's live stock counts are saved. Open your shop when you're ready."
        : "Maximum order setting saved.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save live stock settings.");
    } finally {
      setBusy("");
    }
  }

  if (data && !data.isLivestock) return null;

  return <section className="card space-y-5 p-5" aria-labelledby="livestock-controls-heading">
    {!data && <p className="text-sm text-[var(--text-2)]">{error || "Checking Live Stock settings…"}</p>}
    {data?.isLivestock && <>
    <div>
      <h2 id="livestock-controls-heading" className="font-bold">Live Chicken stock tracker</h2>
      <p className="mt-1 text-sm text-[var(--text-2)]">Update every live chicken menu item with its available bird count each morning before opening.</p>
      {data.stockUpdatedToday
        ? <p className="mt-2 text-sm font-semibold text-[var(--success)]">Stock updated today{data.lastStockUpdateTimestamp ? ` at ${updatedLabel(data.lastStockUpdateTimestamp)}` : ""}.</p>
        : <p className="mt-2 text-sm font-semibold text-[var(--danger)]">Shop opening is locked until the daily stock counts are saved.</p>}
    </div>
    {(data.products ?? []).length ? <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); void submit("update_stock"); }}>
      {(data.products ?? []).map((product) => <label key={product.id} className="flex items-center justify-between gap-4 text-sm font-semibold">
        <span className="min-w-0">{product.name}</span>
        <span className="flex shrink-0 items-center gap-2">
          <input
            aria-label={`${product.name} live stock count`}
            className="field w-24"
            type="number"
            min="0"
            max="10000"
            step="1"
            required
            value={stockCounts[product.id] ?? ""}
            onChange={(event) => setStockCounts((current) => ({ ...current, [product.id]: event.target.value }))}
          />
          <span className="text-[var(--text-2)]">birds</span>
        </span>
      </label>)}
      <button className="btn btn-primary w-full" type="submit" disabled={busy !== ""} aria-busy={busy === "stock"}>
        {busy === "stock" ? "Saving stock…" : "Save today's stock counts"}
      </button>
    </form> : <p className="rounded-lg bg-[var(--bg)] p-3 text-sm text-[var(--text-2)]">Add at least one Live Chicken menu item before recording stock.</p>}

    <form className="space-y-3 border-t border-[var(--line)] pt-4" onSubmit={(event) => { event.preventDefault(); void submit("set_order_cap"); }}>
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
    </form>

    {error && <p role="alert" className="text-sm text-[var(--danger)]">{error}</p>}
    {message && <p role="status" className="text-sm text-[var(--success)]">{message}</p>}
    </>}
  </section>;
}
