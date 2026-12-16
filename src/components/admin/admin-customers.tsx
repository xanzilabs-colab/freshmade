"use client";

import { useCallback, useEffect, useState } from "react";
import { zar } from "@/lib/money";
import { Loader } from "@/components/ui/loader";

type Customer = {
  id: string;
  full_name: string | null;
  phone_e164: string | null;
  phone_verified: boolean;
  created_at: string;
  order_count: number;
  completed_order_count: number;
  completed_spend_cents: number;
  completion_rate: number;
  last_order_at: string | null;
};
type Sort = "orders" | "spend" | "recent" | "name";
type Filter = "all" | "with_orders" | "no_orders" | "verified" | "unverified";

export function AdminCustomers() {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<Sort>("recent");
  const [filter, setFilter] = useState<Filter>("all");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ search, sort, filter, page: String(page) });
      const response = await fetch(`/api/admin/customers?${params}`, { cache: "no-store" });
      const body = await response.json() as { customers?: Customer[]; total?: number; error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not load customers.");
      setCustomers(body.customers ?? []);
      setTotal(body.total ?? 0);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load customers.");
    } finally {
      setLoading(false);
    }
  }, [search, sort, filter, page]);

  useEffect(() => { void reload(); }, [reload]);

  const pageSize = 50;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  return <section>
    <div className="card mb-5 grid gap-3 p-4 sm:grid-cols-3">
      <label className="text-sm font-bold">Search name or phone
        <input className="field mt-1" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Customer name or phone number" />
      </label>
      <label className="text-sm font-bold">Filter
        <select className="field mt-1" value={filter} onChange={(event) => { setFilter(event.target.value as Filter); setPage(1); }}>
          <option value="all">All customers</option>
          <option value="with_orders">Has orders</option>
          <option value="no_orders">No orders yet</option>
          <option value="verified">Phone verified</option>
          <option value="unverified">Phone not verified</option>
        </select>
      </label>
      <label className="text-sm font-bold">Sort by
        <select className="field mt-1" value={sort} onChange={(event) => { setSort(event.target.value as Sort); setPage(1); }}>
          <option value="orders">Most orders</option>
          <option value="spend">Highest completed spend</option>
          <option value="recent">Most recent order</option>
          <option value="name">Name</option>
        </select>
      </label>
    </div>
    <p className="mb-3 text-sm text-[var(--text-2)]">{total.toLocaleString()} customer{total === 1 ? "" : "s"}</p>
    {error && <p role="alert" className="mb-4 rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]">{error}</p>}
    {loading ? <div className="card p-5"><Loader size={48} label="Loading customers…" className="fm-loader--block" /></div> : customers.length === 0 ? <p className="card p-5 text-[var(--text-2)]">No customers match these filters.</p> :
      <div className="space-y-3">{customers.map((customer) => <article key={customer.id} className="card grid gap-3 p-4 sm:grid-cols-[1fr_auto] sm:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-bold">{customer.full_name || "Customer"}</h2>
            <span className="rounded-full bg-[var(--bg)] px-3 py-1 text-xs font-bold">{customer.phone_verified ? "Phone verified" : "Phone not verified"}</span>
          </div>
          <p className="mt-1 text-sm text-[var(--text-2)]">{customer.phone_e164 ?? "No phone number"}</p>
          <p className="mt-1 text-xs text-[var(--muted)]">Joined {new Date(customer.created_at).toLocaleDateString()} · Last order {customer.last_order_at ? new Date(customer.last_order_at).toLocaleDateString() : "none"}</p>
        </div>
        <div className="grid grid-cols-2 gap-3 text-sm sm:text-right">
          <p><strong className="block text-lg">{customer.order_count}</strong>All-time orders</p>
          <p><strong className="block text-lg">{customer.completion_rate}%</strong>Completion rate</p>
          <p><strong className="block text-lg">{customer.completed_order_count}</strong>Completed orders</p>
          <p><strong className="block text-lg">{zar(customer.completed_spend_cents)}</strong>Completed spend*</p>
        </div>
      </article>)}</div>}
    <div className="mt-5 flex items-center justify-between gap-3">
      <button className="btn btn-secondary" disabled={page <= 1 || loading} onClick={() => setPage((current) => current - 1)}>Previous</button>
      <span className="text-sm text-[var(--text-2)]">Page {page} of {pageCount}</span>
      <button className="btn btn-secondary" disabled={page >= pageCount || loading} onClick={() => setPage((current) => current + 1)}>Next</button>
    </div>
    <p className="mt-3 text-xs text-[var(--muted)]">*Completed order item totals after discounts; excludes delivery and service fees.</p>
  </section>;
}
