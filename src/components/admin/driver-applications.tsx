"use client";

import { useEffect, useState } from "react";

type Application = {
  id: string;
  full_name: string;
  email: string;
  phone_e164: string;
  application_source: "web" | "whatsapp";
  idDocumentUrl: string | null;
  driverLicenseUrl: string | null;
  vehicle_type: "car" | "motorcycle" | "bike" | "van";
  is_livestock_courier: boolean;
  status: "pending" | "approved" | "rejected";
  admin_note: string | null;
  created_at: string;
};

const dateLabel = (value: string) => new Intl.DateTimeFormat("en-ZA", {
  dateStyle: "medium",
  timeStyle: "short",
}).format(new Date(value));

export function DriverApplications() {
  const [applications, setApplications] = useState<Application[]>([]);
  const [note, setNote] = useState("");
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [reviewMessage, setReviewMessage] = useState("");

  async function load() {
    const response = await fetch("/api/admin/driver-applications", { cache: "no-store" });
    const result = await response.json() as { applications?: Application[]; error?: string };
    if (!response.ok) throw new Error(result.error ?? "Could not load driver applications.");
    setApplications(result.applications ?? []);
  }

  useEffect(() => {
    void load().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load driver applications."));
  }, []);

  async function review(application: Application, decision: "approve" | "reject") {
    setBusyId(application.id);
    setError("");
    setReviewMessage("");
    try {
      const response = await fetch(`/api/admin/driver-applications/${application.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision, note, isLivestockCourier: application.is_livestock_courier }),
      });
      const result = await response.json() as { error?: string; notificationWarnings?: string[] };
      if (!response.ok) throw new Error(result.error ?? "Could not update this application.");
      setNote("");
      await load();
      setReviewMessage(result.notificationWarnings?.length
        ? `Decision saved. ${result.notificationWarnings.join(" ")}`
        : decision === "approve"
          ? "Application approved. The driver was notified and sent a fresh sign-in code."
          : "Application rejected. The driver was notified on WhatsApp.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update this application.");
    } finally {
      setBusyId("");
    }
  }

  async function resendDecisionMessage(application: Application) {
    setBusyId(application.id);
    setError("");
    setReviewMessage("");
    try {
      const response = await fetch(`/api/admin/driver-applications/${application.id}`, { method: "POST" });
      const result = await response.json() as { error?: string; notificationWarnings?: string[] };
      if (!response.ok) throw new Error(result.error ?? "Could not resend the application update.");
      setReviewMessage(result.notificationWarnings?.length
        ? result.notificationWarnings.join(" ")
        : application.status === "approved"
          ? "Approval update and a fresh sign-in code were sent."
          : "Application decision update was sent.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not resend the application update.");
    } finally {
      setBusyId("");
    }
  }

  return <section className="mt-6">
    {error && <p role="alert" className="mb-4 rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]">{error}</p>}
    {reviewMessage && <p role="status" className="mb-4 rounded-xl bg-[var(--primary-50)] p-3 text-sm text-[var(--primary-800)]">{reviewMessage}</p>}
    {applications.length === 0
      ? <article className="card p-6 text-[var(--text-2)]">No driver applications have been submitted.</article>
      : <div className="grid gap-4">
        {applications.map((application) => {
          const documentsRequired = application.application_source === "whatsapp";
          const documentsComplete = Boolean(application.idDocumentUrl && application.driverLicenseUrl);
          return <article key={application.id} className="card p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold">{application.full_name}</h2>
              <p className="text-sm text-[var(--text-2)]">{application.email} · {application.phone_e164}</p>
            </div>
            <span className="rounded-full bg-[var(--primary-50)] px-3 py-1 text-xs font-bold uppercase text-[var(--primary-800)]">{application.status}</span>
          </div>
          <dl className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
            <div><dt className="text-[var(--text-2)]">Vehicle</dt><dd className="font-semibold">{application.is_livestock_courier ? "Dedicated platform logistics van" : application.vehicle_type === "motorcycle" ? "Motorbike / Motorcycle" : application.vehicle_type === "bike" ? "Bicycle" : "Car"}</dd></div>
            <div><dt className="text-[var(--text-2)]">Applied</dt><dd className="font-semibold">{dateLabel(application.created_at)}</dd></div>
            {documentsRequired && <div className="sm:col-span-2">
              <dt className="text-[var(--text-2)]">Required WhatsApp application documents</dt>
              <dd className="mt-1 flex flex-wrap gap-4 font-semibold">
                {application.idDocumentUrl
                  ? <a className="text-[var(--primary-700)] underline" href={application.idDocumentUrl} target="_blank" rel="noopener noreferrer">View ID document</a>
                  : <span className="text-[var(--danger)]">ID document missing</span>}
                {application.driverLicenseUrl
                  ? <a className="text-[var(--primary-700)] underline" href={application.driverLicenseUrl} target="_blank" rel="noopener noreferrer">View driver’s licence</a>
                  : <span className="text-[var(--danger)]">Driver’s licence missing</span>}
              </dd>
            </div>}
            {application.admin_note && <div className="sm:col-span-2"><dt className="text-[var(--text-2)]">Review note</dt><dd>{application.admin_note}</dd></div>}
          </dl>
          {application.status === "pending" && <div className="mt-4 grid gap-3">
            <label className="flex items-start gap-3 text-sm font-semibold">
              <input
                type="checkbox"
                checked={application.is_livestock_courier}
                onChange={(event) => setApplications((current) => current.map((item) => item.id === application.id
                  ? { ...item, is_livestock_courier: event.target.checked }
                  : item))}
              />
              <span>Assign the dedicated platform logistics van for Live Stock deliveries</span>
            </label>
            <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto]">
            <input aria-label="Optional review note" className="field" maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Optional review note" />
            <button type="button" className="btn btn-primary" aria-busy={busyId === application.id} disabled={busyId === application.id || (documentsRequired && !documentsComplete)} onClick={() => void review(application, "approve")}>{busyId === application.id ? "Saving…" : "Approve driver"}</button>
            <button type="button" className="btn btn-light" aria-busy={busyId === application.id} disabled={busyId === application.id} onClick={() => void review(application, "reject")}>{busyId === application.id ? "Saving…" : "Reject"}</button>
            </div>
          </div>}
          {application.status !== "pending" && <button
            type="button"
            className="btn btn-light mt-4"
            aria-busy={busyId === application.id}
            disabled={busyId === application.id}
            onClick={() => void resendDecisionMessage(application)}
          >{busyId === application.id ? "Sending…" : "Resend WhatsApp update"}</button>}
          </article>;
        })}
      </div>}
  </section>;
}
