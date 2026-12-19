"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { CustomerHeader } from "./customer-header";
import { ensureCustomerSession } from "@/lib/customer-session";
import { zar } from "@/lib/money";
import { Loader } from "@/components/ui/loader";

type ShopList = {
  id: string;
  name: string;
  kind: "shopping" | "stokvel" | "errands";
  status: string;
  payment_status: string;
  budget_cents: number | null;
  total_cents: number;
  created_at: string;
  shop_list_items: { id: string }[];
  shop_runs: { claim_expires_at: string | null }[];
};
type Tab = "active" | "drafts" | "completed";

const kindLabel: Record<ShopList["kind"], string> = {
  shopping: "Shopping list",
  stokvel: "Stokvel list",
  errands: "Errands",
};

function tabForStatus(status: string): Tab {
  if (status === "draft") return "drafts";
  if (status === "closed" || status === "cancelled") return "completed";
  return "active";
}

function statusLabel(list: ShopList) {
  if (list.status === "claimed" && list.payment_status !== "paid") {
    const claimExpiry = list.shop_runs?.[0]?.claim_expires_at;
    if (claimExpiry && Date.parse(claimExpiry) <= Date.now()) return "Payment window ended";
    return "Payment due · tap to pay";
  }
  if (list.status === "claimed" && list.payment_status === "paid") return "Paid · shopper starting";
  return list.status.replaceAll("_", " ");
}

export function ShopListsHome() {
  const [lists, setLists] = useState<ShopList[]>([]);
  const [tab, setTab] = useState<Tab>("active");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void ensureCustomerSession().then(() => fetch("/api/shop-lists", { cache: "no-store" }))
      .then(async (response) => {
        const body = await response.json() as { lists?: ShopList[]; error?: string };
        if (!response.ok) throw new Error(body.error ?? "Could not load your Shop Lists.");
        if (active) setLists(body.lists ?? []);
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : "Could not load your Shop Lists.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const visibleLists = useMemo(() => lists.filter((list) => tabForStatus(list.status) === tab), [lists, tab]);

  return <div className="customer-app cm-shoplist-app">
    <CustomerHeader />
    <main className="cm-page">
      <div className="cm-shoplist-page">
        <Link className="cm-page-back" href="/browse"><span aria-hidden>{"<"}</span> Shop</Link>
        <p className="cm-profile-eyebrow">Plan, shop and track</p>
        <h1>Shop Lists</h1>
        <p className="cm-account-subtitle">Create a list, set your budget and follow your Shop Run from start to finish.</p>
        <div className="cm-shoplist-toolbar">
          <div className="cm-shoplist-tabs" role="group" aria-label="Filter Shop Lists">
            {(["active", "drafts", "completed"] as const).map((value) => <button
              key={value}
              type="button"
              aria-pressed={tab === value}
              onClick={() => setTab(value)}
            >{value[0].toUpperCase() + value.slice(1)}</button>)}
          </div>
          <Link className="cm-button cm-button--small" href="/shop-lists/new">New list</Link>
        </div>
        {error && <p className="fm-snackbar fm-snackbar--error" role="alert">{error}</p>}
        {loading ? <Loader size={48} label="Loading your lists…" className="fm-loader--block" /> : visibleLists.length ? <div className="cm-shoplist-list">
          {visibleLists.map((list) => <Link className="cm-shoplist-card-row" href={`/shop-lists/${list.id}`} key={list.id}>
            <span className="cm-cart-circle-icon" aria-hidden="true">☷</span>
            <span className="cm-shoplist-card-row-copy">
              <strong>{list.name}</strong>
              <small>{kindLabel[list.kind]} · {list.shop_list_items?.length ?? 0} items · {new Date(list.created_at).toLocaleDateString()}</small>
              {list.total_cents > 0 && <small>{zar(list.total_cents)}</small>}
            </span>
            <span className="cm-shoplist-status">{statusLabel(list)}</span>
          </Link>)}
        </div> : <section className="cm-shoplist-empty">
          <span className="cm-cart-circle-icon" aria-hidden="true">☷</span>
          <h2>{tab === "drafts" ? "No drafts yet" : tab === "completed" ? "No completed lists yet" : "Start your first Shop List"}</h2>
          <p>{tab === "active" ? "Add the items you need, then choose when you are ready to place your Shop Run." : "Your lists will appear here when they reach this stage."}</p>
          {tab === "active" && <Link className="cm-button cm-button--small" href="/shop-lists/new">Create a list</Link>}
        </section>}
      </div>
    </main>
    <Link className="cm-shoplist-fab" href="/shop-lists/new"><span aria-hidden="true">+</span> New list</Link>
  </div>;
}
