"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Loader } from "@/components/ui/loader";

type Role = "customer" | "vendor" | "driver";
type Category = {
  id: string;
  name: string;
  roles: Role[];
  kind: "general" | "order";
  priority: "low" | "normal" | "high" | "urgent";
  sort_order: number;
  is_active: boolean;
};
type ConfigKey =
  | "support_max_files"
  | "support_max_file_mb"
  | "support_max_total_mb"
  | "support_tickets_per_day"
  | "support_uploads_per_day"
  | "support_order_window_days"
  | "support_reopen_days"
  | "support_first_response_hours"
  | "support_attachment_retention_days";
type Config = Record<ConfigKey, number>;

const defaults: Config = {
  support_max_files: 4,
  support_max_file_mb: 5,
  support_max_total_mb: 15,
  support_tickets_per_day: 5,
  support_uploads_per_day: 30,
  support_order_window_days: 14,
  support_reopen_days: 7,
  support_first_response_hours: 24,
  support_attachment_retention_days: 365,
};
const fields: { key: ConfigKey; label: string; min: number; max: number }[] = [
  { key: "support_max_files", label: "Files per message", min: 1, max: 4 },
  { key: "support_max_file_mb", label: "Maximum file size (MB)", min: 1, max: 5 },
  { key: "support_max_total_mb", label: "Maximum combined upload (MB)", min: 1, max: 15 },
  { key: "support_tickets_per_day", label: "Tickets per reporter per day", min: 1, max: 50 },
  { key: "support_uploads_per_day", label: "Uploads per reporter per day", min: 1, max: 200 },
  { key: "support_order_window_days", label: "Order issue reporting window (days)", min: 1, max: 90 },
  { key: "support_reopen_days", label: "Resolved ticket reopen window (days)", min: 1, max: 30 },
  { key: "support_first_response_hours", label: "First response target (hours)", min: 1, max: 168 },
  { key: "support_attachment_retention_days", label: "Attachment retention (days)", min: 30, max: 3650 },
];
const roleOptions: Role[] = ["customer", "vendor", "driver"];

function responseError(body: { error?: string }, fallback: string) {
  return body.error || fallback;
}

export function AdminSupportSettings() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [config, setConfig] = useState<Config>(defaults);
  const [supportWhatsapp, setSupportWhatsapp] = useState("");
  const [loading, setLoading] = useState(true);
  const [savingCategory, setSavingCategory] = useState("");
  const [savingConfig, setSavingConfig] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    let active = true;
    void fetch("/api/admin/support/settings", { cache: "no-store" }).then(async (response) => {
      const body = await response.json() as { categories?: Category[]; settings?: Record<string, unknown>; error?: string };
      if (!response.ok) throw new Error(responseError(body, "Could not load support settings."));
      if (!active) return;
      setCategories(body.categories ?? []);
      if (typeof body.settings?.support_whatsapp_e164 === "string") setSupportWhatsapp(body.settings.support_whatsapp_e164);
      const next = { ...defaults };
      for (const field of fields) {
        const value = Number(body.settings?.[field.key]);
        if (Number.isFinite(value)) next[field.key] = value;
      }
      setConfig(next);
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : "Could not load support settings.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);

  async function saveCategory(category: Category) {
    setSavingCategory(category.id);
    setError("");
    setSuccess("");
    try {
      const response = await fetch("/api/admin/support/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(responseError(body, "Could not save this category."));
      setSuccess(`Saved “${category.name}”.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save this category.");
    } finally {
      setSavingCategory("");
    }
  }

  async function saveConfig(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingConfig(true);
    setError("");
    setSuccess("");
    try {
      const response = await fetch("/api/admin/support/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ settings: { ...config, support_whatsapp_e164: supportWhatsapp } }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(responseError(body, "Could not save support limits."));
      setSuccess("Support limits saved.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save support limits.");
    } finally {
      setSavingConfig(false);
    }
  }

  function updateCategory(id: string, patch: Partial<Category>) {
    setCategories((current) => current.map((category) => category.id === id ? { ...category, ...patch } : category));
  }

  return <section>
    <Link href="/admin/support" className="mb-4 inline-block text-sm font-bold text-[var(--primary-700)]">{"<"} Support inbox</Link>
    {error && <p role="alert" className="mb-4 rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]">{error}</p>}
    {success && <p role="status" className="mb-4 rounded-xl bg-[var(--success-bg)] p-3 text-sm text-[var(--success)]">{success}</p>}
    {loading ? <div className="card p-5"><Loader size={48} label="Loading support settings…" className="fm-loader--block" /></div> : <>
      <form className="card mb-5 p-4" onSubmit={(event) => void saveConfig(event)}>
        <h2 className="mb-4 text-lg font-extrabold">Limits and response targets</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {fields.map((field) => <label key={field.key} className="text-sm font-bold">{field.label}
            <input className="field mt-1" type="number" min={field.min} max={field.max} required value={config[field.key]}
              onChange={(event) => setConfig((current) => ({ ...current, [field.key]: event.target.valueAsNumber }))} />
          </label>)}
        </div>
        <label className="mt-3 block max-w-sm text-sm font-bold">Support WhatsApp number (international format)
          <input className="field mt-1" type="tel" value={supportWhatsapp} onChange={(event) => setSupportWhatsapp(event.target.value.trim())} placeholder="+27821234567" />
        </label>
        <button className="btn btn-primary mt-4" type="submit" disabled={savingConfig}>{savingConfig ? "Saving…" : "Save limits"}</button>
      </form>

      <div className="space-y-3">
        <h2 className="text-lg font-extrabold">Request categories</h2>
        {categories.map((category) => <article key={category.id} className="card grid gap-3 p-4 lg:grid-cols-[minmax(180px,1fr)_140px_130px_120px_auto] lg:items-end">
          <label className="text-sm font-bold">Name
            <input className="field mt-1" maxLength={80} value={category.name} onChange={(event) => updateCategory(category.id, { name: event.target.value })} />
          </label>
          <label className="text-sm font-bold">Request type
            <select className="field mt-1" value={category.kind} onChange={(event) => updateCategory(category.id, { kind: event.target.value as Category["kind"] })}>
              <option value="general">General</option><option value="order">Order</option>
            </select>
          </label>
          <label className="text-sm font-bold">Default priority
            <select className="field mt-1" value={category.priority} onChange={(event) => updateCategory(category.id, { priority: event.target.value as Category["priority"] })}>
              {["low", "normal", "high", "urgent"].map((priority) => <option key={priority} value={priority}>{priority}</option>)}
            </select>
          </label>
          <label className="text-sm font-bold">Sort order
            <input className="field mt-1" type="number" min={0} max={10000} value={category.sort_order} onChange={(event) => updateCategory(category.id, { sort_order: event.target.valueAsNumber })} />
          </label>
          <div className="flex flex-wrap items-center gap-3 lg:justify-end">
            <label className="flex items-center gap-2 text-sm font-bold">
              <input type="checkbox" checked={category.is_active} onChange={(event) => updateCategory(category.id, { is_active: event.target.checked })} />
              Active
            </label>
            <button type="button" className="btn btn-secondary" disabled={savingCategory === category.id || category.roles.length === 0 || !category.name.trim()}
              onClick={() => void saveCategory(category)}>{savingCategory === category.id ? "Saving…" : "Save"}</button>
          </div>
          <fieldset className="flex flex-wrap gap-3 text-sm lg:col-span-5">
            <legend className="mb-1 font-bold">Visible to</legend>
            {roleOptions.map((role) => <label key={role} className="flex items-center gap-1.5 capitalize">
              <input type="checkbox" checked={category.roles.includes(role)} onChange={(event) => {
                const roles = event.target.checked
                  ? [...category.roles, role]
                  : category.roles.filter((item) => item !== role);
                updateCategory(category.id, { roles });
              }} />
              {role}
            </label>)}
          </fieldset>
        </article>)}
      </div>
    </>}
  </section>;
}
