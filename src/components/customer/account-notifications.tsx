"use client";

import { useEffect, useState } from "react";
import { PushSubscribe } from "./push-subscribe";
import { ensureCustomerSession } from "@/lib/customer-session";
import { CustomerHeader, CustomerPageBack } from "./customer-header";
import { LocationPermissionSettings } from "@/components/permissions/app-permissions";
import { supabaseBrowser } from "@/lib/supabase/browser";

type Preferences = { pushEnabled: boolean; whatsappLinked: boolean; whatsappUpdates: boolean };
type Attachment = { id: string; file_name: string; mime_type: string; size_bytes: number; url: string };
type Message = { id: string; author_role: string; body: string; created_at: string; attachments: Attachment[] };
type Notification = { id: string; subject: string; body: string; reply_allowed: boolean; closed_at: string | null; read_at: string | null; created_at: string; messages: Message[] };

export function AccountNotifications() {
  const [preferences, setPreferences] = useState<Preferences | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [replying, setReplying] = useState("");
  const [replyBody, setReplyBody] = useState("");
  const [replyFiles, setReplyFiles] = useState<File[]>([]);

  async function load() {
    await ensureCustomerSession();
    const response = await fetch("/api/account/notifications");
    const body = await response.json() as Preferences & { notifications?: Notification[]; error?: string };
    if (!response.ok) throw new Error(body.error ?? "Could not load notification settings.");
    setPreferences(body);
    setNotifications(body.notifications ?? []);
  }

  useEffect(() => {
    void load().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load notification settings."));
  }, []);

  async function toggleWhatsapp() {
    if (!preferences) return;
    setBusy(true);
    setError("");
    try {
      await ensureCustomerSession();
      const response = await fetch("/api/account/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ whatsappUpdates: !preferences.whatsappUpdates }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not update WhatsApp settings.");
      await load();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not update WhatsApp settings."); }
    finally { setBusy(false); }
  }

  async function reply(notificationId: string) {
    if (!replyBody.trim()) return;
    setBusy(true);
    setError("");
    try {
      const attachments = [];
      for (const file of replyFiles.slice(0, 4)) {
        const uploadResponse = await fetch("/api/account/messages/upload-url", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ fileName: file.name, sizeBytes: file.size }),
        });
        const upload = await uploadResponse.json() as { path?: string; token?: string; mime?: string; error?: string };
        if (!uploadResponse.ok || !upload.path || !upload.token || !upload.mime) throw new Error(upload.error ?? "Could not upload attachment.");
        const { error: uploadError } = await supabaseBrowser().storage.from("notification-files").uploadToSignedUrl(upload.path, upload.token, file);
        if (uploadError) throw uploadError;
        attachments.push({ path: upload.path, fileName: file.name, mimeType: upload.mime, sizeBytes: file.size });
      }
      const response = await fetch(`/api/account/messages/${notificationId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: replyBody.trim(), attachments }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not send reply.");
      setReplying("");
      setReplyBody("");
      setReplyFiles([]);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not send reply.");
    } finally {
      setBusy(false);
    }
  }

  return <div className="customer-app">
    <CustomerHeader />
    <main className="cm-page cm-settings-page">
      <CustomerPageBack />
      <div className="cm-page-heading"><p className="cm-eyebrow">STAY IN THE LOOP</p><h1>Notifications and location</h1></div>
      <LocationPermissionSettings app="customer" />
      <PushSubscribe app="customer" />
      <section className="cm-settings-card cm-settings-section">
        <h2>WhatsApp order updates</h2>
        <p>{preferences?.whatsappLinked ? "Your verified number can receive order updates." : "Link your WhatsApp from an order tracking page before managing updates."}</p>
        <button className="cm-button cm-button--secondary w-full" aria-busy={busy} disabled={!preferences?.whatsappLinked || busy} onClick={() => void toggleWhatsapp()}>{busy ? "Updating…" : preferences?.whatsappUpdates ? "Turn off WhatsApp updates" : "Turn on WhatsApp updates"}</button>
      </section>
      <section className="cm-settings-card cm-settings-section">
        <h2>Messages from FreshMade</h2>
        {!notifications.length ? <p>No new messages.</p> : <div className="cm-message-list">{notifications.map((notification) => <article className="cm-message-thread" key={notification.id}>
          <div><strong>{notification.subject}</strong><small>{new Date(notification.created_at).toLocaleString("en-ZA")}</small></div>
          <p>{notification.body}</p>
          {notification.messages.map((message) => <div className={`cm-message ${message.author_role}`} key={message.id}>
            <small>{message.author_role === "admin" ? "FreshMade" : "You"}</small>
            <p>{message.body}</p>
            {message.attachments.map((attachment) => <a key={attachment.id} href={attachment.url} target="_blank" rel="noreferrer">{attachment.file_name}</a>)}
          </div>)}
          {notification.reply_allowed && !notification.closed_at && <>
            {replying === notification.id ? <div className="cm-message-reply">
              <textarea className="cm-input" rows={3} maxLength={4000} value={replyBody} onChange={(event) => setReplyBody(event.target.value)} placeholder="Reply to FreshMade…" />
              <input type="file" accept=".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf" multiple onChange={(event) => setReplyFiles(Array.from(event.target.files ?? []).slice(0, 4))} />
              <button className="cm-button cm-button--small" disabled={busy || !replyBody.trim()} onClick={() => void reply(notification.id)}>{busy ? "Sending…" : "Send reply"}</button>
            </div> : <button className="cm-button cm-button--secondary cm-button--small" onClick={() => setReplying(notification.id)}>Reply</button>}
          </>}
        </article>)}</div>}
      </section>
      {error && <p className="cm-form-error" role="alert">{error}</p>}
    </main>
  </div>;
}
