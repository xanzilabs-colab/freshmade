"use client";

import { useCallback, useEffect, useState } from "react";

type Checklist = { bank: boolean; idDocument: boolean; driverLicense: boolean; agreements: boolean; selfie: boolean };
type Driver = {
  user_id: string;
  display_name: string;
  vehicle_type: string;
  home_address: string | null;
  phone: string | null;
  email: string | null;
  manually_vetted_at: string | null;
  checklist: Checklist;
};
type HistoryEntry = {
  id: string;
  actor_id: string | null;
  event: string;
  details: Record<string, unknown>;
  created_at: string;
};
type EditForm = { firstName: string; lastName: string; address: string; phone: string; vehicleType: "car" | "motorcycle" | "bike" | "van" };
type DriverForm = {
  firstName: string;
  lastName: string;
  address: string;
  phone: string;
  email: string;
  password: string;
  vehicleType: "car" | "motorcycle" | "bike";
};

const blankForm: DriverForm = {
  firstName: "",
  lastName: "",
  address: "",
  phone: "",
  email: "",
  password: "",
  vehicleType: "car",
};
const labels: Record<string, string> = {
  manual_driver_created: "Manually vetted driver account created",
  email_changed: "Sign-in email changed",
  whatsapp_changed: "Verified WhatsApp number changed",
  password_updated: "Password updated",
  id_document_uploaded: "Identity document uploaded",
  driver_license_uploaded: "Driver’s licence uploaded",
  driver_agreements_accepted: "Driver terms accepted and selfie recorded",
  driver_bank_details_updated: "Payout bank details updated",
  manual_driver_details_updated: "Driver profile details updated",
};
const dateLabel = (value: string) => new Intl.DateTimeFormat("en-ZA", {
  dateStyle: "medium",
  timeStyle: "short",
}).format(new Date(value));

function historyDetails(details: Record<string, unknown>) {
  return Object.entries(details).flatMap(([key, value]) => {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      return Object.entries(value as Record<string, unknown>).map(([childKey, childValue]) => [`${key}.${childKey}`, childValue] as const);
    }
    return [[key, value] as const];
  }).filter(([key]) => !/password|secret|otp|hash/i.test(key));
}

export function ManualDriverManagement() {
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [form, setForm] = useState(blankForm);
  const [historyByDriver, setHistoryByDriver] = useState<Record<string, HistoryEntry[]>>({});
  const [expandedDriver, setExpandedDriver] = useState("");
  const [editingDriver, setEditingDriver] = useState("");
  const [editForm, setEditForm] = useState<EditForm | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [resendingDriver, setResendingDriver] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/admin/drivers", { cache: "no-store" });
      const body = await response.json() as { drivers?: Driver[]; error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not load manually vetted drivers.");
      setDrivers(body.drivers ?? []);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load manually vetted drivers.");
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function createDriver(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/drivers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const body = await response.json() as {
        error?: string;
        whatsapp?: { codeSent: boolean; welcomeSent: boolean; issue: "code_delivery_failed" | "message_window_closed" | "welcome_template_unavailable" | "welcome_delivery_failed" | null };
      };
      if (!response.ok) throw new Error(body.error ?? "Could not create the driver account.");
      setForm(blankForm);
      await load();
      if (body.whatsapp?.codeSent) {
        setMessage(body.whatsapp.welcomeSent
          ? "Driver account created. The WhatsApp sign-in code and driver profile link were sent."
          : "Driver account created. The WhatsApp sign-in code was sent.");
        if (body.whatsapp.issue === "message_window_closed") {
          setError("The driver profile invite could not be delivered. Check that the approved Marketing template is available, then resend the onboarding message.");
        } else if (body.whatsapp.issue === "welcome_template_unavailable") {
          setError("The sign-in code was sent, but the driver onboarding Marketing template is unavailable. Approve manual_driver_onboarding_v3 with the driver name and profile URL parameters, then resend onboarding below.");
        } else if (body.whatsapp.issue === "welcome_delivery_failed") {
          setError("The WhatsApp sign-in code was sent, but the onboarding message could not be delivered. You can retry it below.");
        }
      } else {
        setMessage("Driver account created and marked as manually vetted.");
        setError("The WhatsApp sign-in code could not be sent. The driver can request a code from the driver sign-in page.");
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not create the driver account.");
    } finally { setBusy(false); }
  }

  async function resendOnboarding(driver: Driver) {
    setResendingDriver(driver.user_id);
    setError("");
    setMessage("");
    try {
      const response = await fetch(`/api/admin/drivers/${driver.user_id}/onboarding`, { method: "POST" });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not resend the onboarding message.");
      setMessage(`The WhatsApp onboarding link was sent to ${driver.display_name}.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not resend the onboarding message.");
    } finally { setResendingDriver(""); }
  }

  async function toggleHistory(driverId: string) {
    setError("");
    if (expandedDriver === driverId) {
      setExpandedDriver("");
      return;
    }
    setExpandedDriver(driverId);
    if (historyByDriver[driverId]) return;
    try {
      const response = await fetch(`/api/admin/drivers/${driverId}/history`, { cache: "no-store" });
      const body = await response.json() as { history?: HistoryEntry[]; error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not load driver history.");
      setHistoryByDriver((current) => ({ ...current, [driverId]: body.history ?? [] }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load driver history.");
      setExpandedDriver("");
    }
  }

  function startEdit(driver: Driver) {
    const [firstName = "", ...lastNames] = driver.display_name.split(/\s+/);
    setEditForm({
      firstName,
      lastName: lastNames.join(" "),
      address: driver.home_address ?? "",
      phone: driver.phone ?? "",
      vehicleType: driver.vehicle_type === "bike" || driver.vehicle_type === "motorcycle" || driver.vehicle_type === "van" ? driver.vehicle_type : "car",
    });
    setEditingDriver(driver.user_id);
    setError("");
  }

  async function saveEdit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingDriver || !editForm) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(`/api/admin/drivers/${editingDriver}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editForm),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not update driver details.");
      setEditingDriver("");
      setEditForm(null);
      setMessage("Driver details updated and recorded in the change history.");
      await load();
      if (historyByDriver[editingDriver]) {
        const historyResponse = await fetch(`/api/admin/drivers/${editingDriver}/history`, { cache: "no-store" });
        const historyBody = await historyResponse.json() as { history?: HistoryEntry[]; error?: string };
        if (!historyResponse.ok) throw new Error(historyBody.error ?? "Driver updated, but history could not be refreshed.");
        setHistoryByDriver((current) => ({ ...current, [editingDriver]: historyBody.history ?? [] }));
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update driver details.");
    } finally { setBusy(false); }
  }

  return <section className="manual-driver-management">
    <article className="card manual-driver-create">
      <div>
        <h2 className="text-xl font-black">Add manually vetted driver</h2>
        <p className="mt-1 text-sm text-[var(--text-2)]">Create a driver login and send a WhatsApp sign-in code and onboarding link. Email and password are optional; drivers can add them after signing in with WhatsApp.</p>
      </div>
      <form className="manual-driver-form" onSubmit={(event) => void createDriver(event)}>
        <label>First name<input className="field" required autoComplete="given-name" maxLength={60} value={form.firstName} onChange={(event) => setForm({ ...form, firstName: event.target.value })} /></label>
        <label>Last name<input className="field" required autoComplete="family-name" maxLength={60} value={form.lastName} onChange={(event) => setForm({ ...form, lastName: event.target.value })} /></label>
        <label>Vehicle type<select className="field" value={form.vehicleType} onChange={(event) => setForm({ ...form, vehicleType: event.target.value as DriverForm["vehicleType"] })}><option value="car">Car</option><option value="motorcycle">Motorbike / Motorcycle</option><option value="bike">Bicycle</option></select></label>
        <label>WhatsApp number<input className="field" required type="tel" inputMode="tel" autoComplete="tel" maxLength={30} placeholder="082 123 4567" value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} /></label>
        <label className="manual-driver-wide">Residential address<input className="field" required autoComplete="street-address" minLength={5} maxLength={300} value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} /></label>
        <label>Email address <span>(optional)</span><input className="field" required={Boolean(form.password)} type="email" autoComplete="email" maxLength={254} value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} /></label>
        <label>Initial password <span>(optional)</span><input className="field" required={Boolean(form.email)} type="password" autoComplete="new-password" minLength={10} maxLength={128} value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} /><small>Enter both email and password, or leave both blank for WhatsApp-code sign-in.</small></label>
        <button className="btn btn-primary manual-driver-wide" type="submit" aria-busy={busy} disabled={busy}>{busy ? "Creating account…" : "Create driver and send WhatsApp onboarding"}</button>
      </form>
    </article>
    {error && <p className="mb-4 rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]" role="alert">{error}</p>}
    {message && <p className="mb-4 rounded-xl bg-[var(--primary-50)] p-3 text-sm text-[var(--primary-800)]" role="status">{message}</p>}
    <div className="manual-driver-list-heading"><h2 className="text-xl font-black">Manually vetted drivers</h2><button className="btn btn-light" type="button" onClick={() => void load()} disabled={loading}>{loading ? "Refreshing…" : "Refresh list"}</button></div>
    {loading
      ? <p className="card p-5 text-[var(--text-2)]">Loading drivers…</p>
      : drivers.length === 0
        ? <p className="card p-5 text-[var(--text-2)]">No manually vetted drivers yet.</p>
        : <div className="manual-driver-cards">{drivers.map((driver) => {
          const history = historyByDriver[driver.user_id];
          return <article className="card manual-driver-card" key={driver.user_id}>
            <header>
              <div><h3>{driver.display_name}</h3><p>{driver.email ?? "No email"} · {driver.phone ?? "No WhatsApp number"}</p><p>Email/password and verified WhatsApp sign-in enabled</p></div>
              <span className="manual-driver-vetted">Manually vetted</span>
            </header>
            <dl>
              <div><dt>Vehicle</dt><dd>{driver.vehicle_type === "bike" ? "Bicycle" : driver.vehicle_type === "motorcycle" ? "Motorbike / Motorcycle" : driver.vehicle_type === "van" ? "Van (logistics)" : "Car"}</dd></div>
              <div><dt>Address</dt><dd>{driver.home_address ?? "Not recorded"}</dd></div>
              <div><dt>Added</dt><dd>{driver.manually_vetted_at ? dateLabel(driver.manually_vetted_at) : "—"}</dd></div>
            </dl>
            <div className="manual-driver-checklist" aria-label="Onboarding progress">
              <span className={driver.checklist.bank ? "complete" : ""}>Bank</span>
              <span className={driver.checklist.idDocument ? "complete" : ""}>ID</span>
              <span className={driver.checklist.driverLicense ? "complete" : ""}>Licence</span>
              <span className={driver.checklist.agreements ? "complete" : ""}>Agreements</span>
              <span className={driver.checklist.selfie ? "complete" : ""}>Selfie</span>
            </div>
            <button type="button" className="manual-driver-history-toggle" onClick={() => void resendOnboarding(driver)} disabled={busy || Boolean(resendingDriver) || !driver.phone}>
              {resendingDriver === driver.user_id ? "Sending onboarding…" : "Resend WhatsApp onboarding link"}
            </button>
            <button type="button" className="manual-driver-history-toggle" onClick={() => startEdit(driver)} aria-expanded={editingDriver === driver.user_id}>
              {editingDriver === driver.user_id ? "Cancel profile edit" : "Edit driver details"}
            </button>
            {editingDriver === driver.user_id && editForm && <form className="manual-driver-edit" onSubmit={(event) => void saveEdit(event)}>
              <label>First name<input className="field" required maxLength={60} value={editForm.firstName} onChange={(event) => setEditForm({ ...editForm, firstName: event.target.value })} /></label>
              <label>Last name<input className="field" required maxLength={60} value={editForm.lastName} onChange={(event) => setEditForm({ ...editForm, lastName: event.target.value })} /></label>
              <label>WhatsApp number<input className="field" required type="tel" maxLength={30} value={editForm.phone} onChange={(event) => setEditForm({ ...editForm, phone: event.target.value })} /></label>
              {editForm.vehicleType === "van"
                ? <label>Vehicle<input className="field" value="Van (existing logistics vehicle)" readOnly /></label>
                : <label>Vehicle<select className="field" value={editForm.vehicleType} onChange={(event) => setEditForm({ ...editForm, vehicleType: event.target.value as EditForm["vehicleType"] })}><option value="car">Car</option><option value="motorcycle">Motorbike / Motorcycle</option><option value="bike">Bicycle</option></select></label>}
              <label className="manual-driver-wide">Residential address<input className="field" required minLength={5} maxLength={300} value={editForm.address} onChange={(event) => setEditForm({ ...editForm, address: event.target.value })} /></label>
              <button className="btn btn-primary manual-driver-wide" type="submit" disabled={busy}>{busy ? "Saving…" : "Save changes"}</button>
            </form>}
            <button type="button" className="manual-driver-history-toggle" onClick={() => void toggleHistory(driver.user_id)} aria-expanded={expandedDriver === driver.user_id}>
              {expandedDriver === driver.user_id ? "Hide change history" : "View change history"}
            </button>
            {expandedDriver === driver.user_id && <div className="manual-driver-history">
              {!history ? <p>Loading history…</p> : history.length === 0
                ? <p>No history events recorded.</p>
                : history.map((entry) => <div key={entry.id}>
                  <strong>{labels[entry.event] ?? entry.event.replaceAll("_", " ")}</strong>
                  <small>{dateLabel(entry.created_at)} · {entry.actor_id === driver.user_id ? "Driver" : entry.actor_id ? "Admin" : "System"}</small>
                  {historyDetails(entry.details).map(([key, value]) => <small key={key}>{key.replace(/[A-Z.]/g, (letter) => letter === "." ? " · " : ` ${letter.toLowerCase()}`)}: {String(value ?? "—")}</small>)}
                </div>)}
            </div>}
          </article>;
        })}</div>}
  </section>;
}
