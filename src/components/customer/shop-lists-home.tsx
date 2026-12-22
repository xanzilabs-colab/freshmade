"use client";

import Link from "next/link";
import { useCallback, useMemo, useState } from "react";
import { CustomerHeader } from "./customer-header";
import { ensureCustomerSession } from "@/lib/customer-session";
import { zar } from "@/lib/money";
import { Loader } from "@/components/ui/loader";
import { usePolling } from "@/lib/polling/usePolling";
import { shopListTracking } from "@/lib/shop-list-tracking";
import { shopListHomeTab, type ShopListHomeTab } from "@/lib/shop-lists";
import { ShopListIcon } from "./shop-list-icon";

type ShopList = {
  id: string;
  name: string;
  kind: "shopping" | "stokvel" | "errands";
  status: string;
  payment_status: string;
  paid_at: string | null;
  budget_cents: number | null;
  total_cents: number;
  created_at: string;
  shop_list_items: { id: string }[];
  shop_runs: { status: string; claim_expires_at: string | null }[];
};
const kindLabel: Record<ShopList["kind"], string> = {
  shopping: "Shopping list",
  stokvel: "Stokvel list",
  errands: "Errands",
};

const tabs: { value: ShopListHomeTab; label: string }[] = [
  { value: "active", label: "Active" },
  { value: "drafts", label: "Drafts" },
  { value: "completed", label: "Completed" },
];

const emptyCopy: Record<ShopListHomeTab, { title: string; body: string }> = {
  active: {
    title: "Start your first Shop List",
    body: "Add the items you need, then choose when you are ready to place your Shop Run.",
  },
  drafts: { title: "No drafts yet", body: "Lists you have started but not finished will appear here." },
  completed: { title: "No completed lists yet", body: "Your lists will appear here when they reach this stage." },
};

function statusLabel(list: ShopList) {
  const run = list.shop_runs?.find((item) => item.status !== "open") ?? list.shop_runs?.[0];
  const tracking = shopListTracking({
    listStatus: list.status,
    paymentStatus: list.payment_status,
    runStatus: run?.status,
    claimExpiresAt: run?.claim_expires_at,
  });
  if (tracking.status === "draft") return "Draft";
  if (tracking.status === "submitted") return list.payment_status === "paid" ? "Paid" : "Submitted";
  if (tracking.status === "claimed") return tracking.claimExpired ? "Expired" : list.payment_status === "paid" ? "Ready to shop" : "Pay now";
  if (tracking.status === "shopping") return "Shopping";
  if (tracking.status === "packed") return "Packed";
  if (tracking.status === "out_for_delivery") return "On the way";
  if (tracking.status === "delivered" || tracking.status === "closed") return "Delivered";
  return tracking.label;
}

export function ShopListsHome() {
  const [lists, setLists] = useState<ShopList[]>([]);
  const [tab, setTab] = useState<ShopListHomeTab>("active");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const reload = useCallback(async (signal?: AbortSignal) => {
    try {
      let response = await fetch("/api/shop-lists", { cache: "no-store", signal });
      if (response.status === 401) {
        await ensureCustomerSession();
        if (signal?.aborted) return;
        response = await fetch("/api/shop-lists", { cache: "no-store", signal });
      }
      const body = await response.json() as { lists?: ShopList[]; error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not load your Shop Lists.");
      setLists(body.lists ?? []);
      setError("");
    } catch (reason) {
      if (signal?.aborted) return;
      setError(reason instanceof Error ? reason.message : "Could not load your Shop Lists.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  usePolling(reload, 30_000);

  const visibleLists = useMemo(() => lists.filter((list) => shopListHomeTab(list.status) === tab), [lists, tab]);
  const empty = emptyCopy[tab];

  return (
    <div className="customer-app cm-shoplist-app">
      <CustomerHeader />
      <main className="cm-page">
        <div className="cm-shoplist-page">
          <Link className="cm-page-back" href="/browse">
            <ShopListIcon name="chevronLeft" size={18} /> Shop
          </Link>

          <p className="cm-profile-eyebrow">Plan, shop and track</p>
          <h1>Shop Lists</h1>
          <p className="cm-account-subtitle">Create a list, set your budget and follow your Shop Run from start to finish.</p>

          <div className="cm-shoplist-toolbar">
            <div className="cm-shoplist-tabs" role="group" aria-label="Filter Shop Lists">
              {tabs.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  aria-pressed={tab === item.value}
                  onClick={() => setTab(item.value)}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <Link className="cm-button cm-button--small cm-shoplist-new-button" href="/shop-lists/new">
              <ShopListIcon name="plus" size={16} /> New list
            </Link>
          </div>

          {error && <div className="fm-snackbar fm-snackbar--error" role="alert">
            <p>{error}</p>
            <button type="button" onClick={() => { setLoading(true); void reload(); }}>Try again</button>
            <Link href="/account/sign-in">Sign in</Link>
          </div>}

          {loading ? (
            <Loader size={48} label="Loading your lists…" className="fm-loader--block" />
          ) : visibleLists.length ? (
            <div className="cm-shoplist-list">
              {visibleLists.map((list) => (
                <Link className="cm-shoplist-card-row" href={`/shop-lists/${list.id}`} key={list.id}>
                  <span className="cm-shoplist-icon-tile" aria-hidden="true">
                    <ShopListIcon name={list.kind === "errands" ? "pin" : "list"} />
                  </span>
                  <span className="cm-shoplist-card-row-copy">
                    <strong>{list.name}</strong>
                    <small>
                      {kindLabel[list.kind]} · {list.shop_list_items?.length ?? 0} items · {new Date(list.created_at).toLocaleDateString()}
                    </small>
                    {list.total_cents > 0 && <small className="cm-shoplist-card-row-total">{zar(list.total_cents)}</small>}
                  </span>
                  <span className="cm-shoplist-row-end">
                    <span className="cm-shoplist-status">{statusLabel(list)}</span>
                    <span className="cm-shoplist-row-chevron" aria-hidden="true">
                      <ShopListIcon name="chevronRight" size={18} />
                    </span>
                  </span>
                </Link>
              ))}
            </div>
          ) : (
            <section className="cm-shoplist-empty">
              <span className="cm-shoplist-empty-icon" aria-hidden="true">
                <ShopListIcon name="list" size={28} />
              </span>
              <h2>{empty.title}</h2>
              <p>{empty.body}</p>
              {tab === "active" && (
                <Link className="cm-button cm-button--small" href="/shop-lists/new">
                  <ShopListIcon name="plus" size={16} /> Create a list
                </Link>
              )}
            </section>
          )}
        </div>
      </main>
    </div>
  );
}