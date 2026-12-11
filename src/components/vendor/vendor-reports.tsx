"use client";

import Link from "next/link";
import { useState } from "react";

type ReportType = "statement" | "sales" | "payouts";

export function VendorReports() {
  const today = new Date().toISOString().slice(0, 10);
  const monthAgo = new Date(Date.now() - 30 * 24 * 60 * 60_000).toISOString().slice(0, 10);
  const [from, setFrom] = useState(monthAgo);
  const [to, setTo] = useState(today);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  async function download(type: ReportType, format: "csv" | "pdf") {
    setBusy(`${type}-${format}`);
    setError("");
    try {
      const response = await fetch(`/api/vendor/export?type=${type}&format=${format}&from=${from}&to=${to}`);
      if (!response.ok) {
        const result = await response.json() as { error?: string };
        throw new Error(result.error ?? "Could not create this report.");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `freshamade-${type}-${from}-to-${to}.${format}`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not create this report."); }
    finally { setBusy(""); }
  }

  return <main className="vendor-page vendor-reports-page mx-auto max-w-3xl px-4 py-6 pb-32">
    <Link href="/vendor" className="font-bold text-[var(--primary-700)]">{"<"} Vendor home</Link>
    <p className="vendor-page-kicker">Your records</p>
    <h1 className="my-5 text-3xl font-black">Reports</h1>
    <section className="card mb-5 grid gap-3 p-4 sm:grid-cols-2">
      <label className="text-sm font-semibold">From<input className="field mt-1" type="date" required value={from} max={to} onChange={(event) => setFrom(event.target.value)} /></label>
      <label className="text-sm font-semibold">To<input className="field mt-1" type="date" required value={to} min={from} max={today} onChange={(event) => setTo(event.target.value)} /></label>
    </section>
    {error && <p className="mb-4 rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]" role="alert">{error}</p>}
    <div className="vendor-report-list space-y-3">{([
      ["statement", "Statement", "Use this when you apply for credit."],
      ["sales", "Sales report", "Completed delivery and collection orders."],
      ["payouts", "Payout report", "Requested and processed payouts."],
    ] as [ReportType, string, string][]).map(([type, title, caption]) => <section key={type} className="vendor-report-card card p-4">
      <h2 className="font-bold">{title}</h2><p className="mt-1 text-sm text-[var(--muted)]">{caption}</p>
      <div className="mt-4 grid grid-cols-2 gap-3"><button className="btn btn-secondary" aria-busy={busy === `${type}-csv`} disabled={!!busy} onClick={() => void download(type, "csv")}>{busy === `${type}-csv` ? "Preparing..." : "Download CSV"}</button><button className="btn btn-primary" aria-busy={busy === `${type}-pdf`} disabled={!!busy} onClick={() => void download(type, "pdf")}>{busy === `${type}-pdf` ? "Preparing..." : "Download PDF"}</button></div>
    </section>)}</div>
  </main>;
}
