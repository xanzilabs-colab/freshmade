"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";

type BoostOption = {
  id: string;
  option_type: "hours" | "days" | "bundle" | "custom_per_day";
  label: string;
  duration_hours: number | null;
  duration_days: number | null;
  price_cents: number;
  discount_from_days: number | null;
  discount_percent: number;
};

export default function VendorBoostPage() {
  const [pricing, setPricing] = useState<BoostOption[]>([]);
  const [wallet, setWallet] = useState({ available_cents: 0 });
  const [customDays, setCustomDays] = useState(8);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    void fetch("/api/vendor/boosts", { cache: "no-store" })
      .then(async (response) => {
        const body = await response.json() as { pricing?: BoostOption[]; wallet?: { available_cents: number } };
        setPricing(body.pricing ?? []);
        setWallet(body.wallet ?? { available_cents: 0 });
      })
      .catch(() => setMessage("Could not load boost options."));
  }, []);

  const customOption = useMemo(() => pricing.find((option) => option.option_type === "custom_per_day"), [pricing]);

  const customPrice = useMemo(() => {
    if (!customOption) return 0;
    let total = customDays * customOption.price_cents;
    if (customOption.discount_from_days && customDays >= customOption.discount_from_days) {
      total = Math.round(total * (1 - customOption.discount_percent / 100));
    }
    return total;
  }, [customDays, customOption]);

  const purchase = async (option: BoostOption) => {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/vendor/boosts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pricingId: option.id,
          paymentMethod: "earnings",
          ...(option.option_type === "custom_per_day" ? { customDays } : {}),
        }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not purchase boost.");
      setMessage("Boost purchased.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not purchase boost.");
    } finally {
      setBusy(false);
    }
  };

  return <main className="vendor-page mx-auto max-w-xl px-4 py-6 pb-32">
    <Link href="/vendor/account" className="font-bold text-[var(--primary-700)]">{"<"} Account</Link>
    <p className="vendor-page-kicker">Routing preference</p>
    <h1 className="my-2 text-3xl font-black">Boost your store</h1>
    <p className="text-sm text-[var(--text-2)]">Boost is a capped routing preference within the platform radius. Customers are not shown boost or sponsor labels.</p>
    <p className="mt-3 font-bold">Available earnings: R {(wallet.available_cents / 100).toFixed(2)}</p>
    <div className="mt-5 grid gap-3">
      {pricing.filter((option) => option.option_type !== "custom_per_day").map((option) => <section className="card p-4" key={option.id}>
        <strong>{option.label}</strong>
        <p className="mt-1 text-lg font-black">R {(option.price_cents / 100).toFixed(2)}</p>
        <button type="button" className="btn mt-3" disabled={busy || wallet.available_cents < option.price_cents} onClick={() => void purchase(option)}>Pay from earnings</button>
      </section>)}
      {customOption && <section className="card p-4">
        <strong>Custom days</strong>
        <label className="mt-3 block text-sm">Days
          <input className="field mt-1" type="number" min={8} max={365} value={customDays} onChange={(event) => setCustomDays(Math.max(8, Number(event.target.value) || 8))} />
        </label>
        <p className="mt-2 text-lg font-black">R {(customPrice / 100).toFixed(2)}</p>
        <button type="button" className="btn mt-3" disabled={busy || wallet.available_cents < customPrice} onClick={() => void purchase(customOption)}>Pay from earnings</button>
      </section>}
    </div>
    {message && <p className="mt-4" role="status">{message}</p>}
  </main>;
}
