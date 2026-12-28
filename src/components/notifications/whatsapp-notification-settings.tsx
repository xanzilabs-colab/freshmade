"use client";

import { useEffect, useState } from "react";

type Props = { role: "vendor" | "driver" };
type Preference = { phone: string | null; phoneVerified: boolean; whatsappUpdates: boolean };

export function WhatsAppNotificationSettings({ role }: Props) {
  const [preference, setPreference] = useState<Preference | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const apiPath = `/api/${role}/whatsapp-notifications`;

  useEffect(() => {
    let active = true;
    void fetch(apiPath, { cache: "no-store" })
      .then(async (response) => {
        const body = await response.json() as Preference & { error?: string };
        if (!response.ok) throw new Error(body.error ?? "Could not load WhatsApp notification settings.");
        if (active) setPreference(body);
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : "Could not load WhatsApp notification settings.");
      });
    return () => { active = false; };
  }, [apiPath]);

  async function toggle() {
    if (!preference || !preference.phoneVerified || busy) return;
    setBusy(true);
    setError("");
    const optedIn = !preference.whatsappUpdates;
    try {
      const response = await fetch(apiPath, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ optedIn }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not save WhatsApp notification settings.");
      setPreference({ ...preference, whatsappUpdates: optedIn });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save WhatsApp notification settings.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="cm-push-settings cm-whatsapp-settings">
    <h2>WhatsApp notifications</h2>
    <p>
      {preference?.phoneVerified
        ? `Order and delivery alerts will go to ${preference.phone}.`
        : "Verify your WhatsApp number first to receive order and delivery alerts."}
    </p>
    {preference && !preference.phoneVerified && <a
      className="text-sm font-bold text-[var(--primary-700)]"
      href={role === "vendor" ? "/vendor/settings/security" : "/driver/account#driver-whatsapp-number"}
    >
      Link and verify WhatsApp number
    </a>}
    {preference?.phoneVerified && <button
      className="cm-button cm-button--secondary w-full"
      type="button"
      role="switch"
      aria-checked={preference.whatsappUpdates}
      aria-busy={busy}
      disabled={busy}
      onClick={() => void toggle()}
    >
      {busy ? "Saving…" : preference.whatsappUpdates ? "WhatsApp alerts on" : "Enable WhatsApp alerts"}
    </button>}
    {error && <p className="fm-snackbar fm-snackbar--error" role="alert">{error}</p>}
  </section>;
}
