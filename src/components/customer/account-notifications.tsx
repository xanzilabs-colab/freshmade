"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PushSubscribe } from "./push-subscribe";
import { ensureCustomerSession } from "@/lib/customer-session";
import { CustomerHeader } from "./customer-header";
import { LocationPermissionSettings } from "@/components/permissions/app-permissions";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { AccountBack, Icon, Switch } from "./account-ui";

type Preferences = { pushEnabled: boolean; whatsappLinked: boolean; whatsappUpdates: boolean };
type Attachment = { id: string; file_name: string; mime_type: string; size_bytes: number; url: string };
type Message = { id: string; author_role: string; body: string; created_at: string; attachments: Attachment[] };
type Notification = { id: string; subject: string; body: string; reply_allowed: boolean; closed_at: string | null; read_at: string | null; created_at: string; messages: Message[] };

export function AccountNotifications() {
  const [preferences, setPreferences] = useState<Preferences | null>(null);
  const [channel, setChannel] = useState<"wa" | "push">("wa");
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

  const linked = Boolean(preferences?.whatsappLinked);
  const waOn = Boolean(preferences?.whatsappUpdates);

  return <div className="customer-app ar">
    <CustomerHeader />
    <main className="ar-page">
      <AccountBack />
      <h1>Notifications and location</h1>
      <p className="ar-sub">Control what Fetcha messages you about, and where.</p>

      <h2>Channel</h2>
      <div className="ar-seg" role="tablist" aria-label="Notification channel">
        <button type="button" role="tab" aria-selected={channel === "wa"} className={channel === "wa" ? "on" : ""} onClick={() => setChannel("wa")}>WhatsApp</button>
        <button type="button" role="tab" aria-selected={channel === "push"} className={channel === "push" ? "on" : ""} onClick={() => setChannel("push")}>Push</button>
      </div>
      <div className="ar-grp">
        {channel === "wa"
          ? <>
            <div className="ar-row">
              <span className="ar-ic" style={waOn ? { background: "var(--a-tsoft)", color: "var(--a-teal-d)" } : undefined}><Icon name="chat" size={18} /></span>
              <span className="ar-tx"><b>WhatsApp alerts</b><small>{linked ? `${waOn ? "On" : "Off"} · Verified WhatsApp` : "Link and verify WhatsApp to enable updates"}</small></span>
              <Switch checked={waOn} label="WhatsApp order updates" busy={busy} disabled={!linked || busy} onChange={() => void toggleWhatsapp()} />
            </div>
            {!linked && <div className="ar-row"><Link className="ar-btn soft full sm" href="/account/sign-in?link=whatsapp">Link and verify WhatsApp</Link></div>}
          </>
          : <div className="ar-embed"><PushSubscribe app="customer" appearance="account-switch" /></div>}
      </div>

      <h2>Location</h2>
      <div className="ar-grp">
        <div className="ar-embed"><LocationPermissionSettings app="customer" embedded /></div>
      </div>

      <h2>Messages from Fetcha</h2>
      <div className="ar-grp">
        {!notifications.length
          ? <div className="ar-empty"><div className="ar-ic"><Icon name="chat" size={24} /></div><b>No messages yet</b>Important updates and replies from Fetcha will appear here.</div>
          : notifications.map((notification) => <article className="ar-mcard" key={notification.id}>
            <header><strong>{notification.subject}</strong><small>{new Date(notification.created_at).toLocaleString("en-ZA")}</small></header>
            <p>{notification.body}</p>
            {notification.messages.map((message) => <div className={`ar-msgb ${message.author_role === "admin" ? "t" : ""}`} key={message.id} style={{ maxWidth: "100%" }}>
              <strong>{message.author_role === "admin" ? "Fetcha" : "You"}</strong>
              <span>{message.body}</span>
              {message.attachments.map((attachment) => <a key={attachment.id} href={attachment.url} target="_blank" rel="noreferrer">{attachment.file_name}</a>)}
            </div>)}
            {notification.reply_allowed && !notification.closed_at && (replying === notification.id
              ? <div style={{ display: "grid", gap: 8 }}>
                <textarea rows={3} maxLength={4000} value={replyBody} onChange={(event) => setReplyBody(event.target.value)} placeholder="Reply to Fetcha…" />
                <input type="file" accept=".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf" multiple onChange={(event) => setReplyFiles(Array.from(event.target.files ?? []).slice(0, 4))} />
                <button type="button" className="ar-btn sm" disabled={busy || !replyBody.trim()} onClick={() => void reply(notification.id)}>{busy ? "Sending…" : "Send reply"}</button>
              </div>
              : <button type="button" className="ar-btn soft sm" style={{ justifySelf: "start" }} onClick={() => setReplying(notification.id)}>Reply</button>)}
          </article>)}
      </div>
      {error && <p className="ar-msg err" role="alert">{error}</p>}
    </main>
  </div>;
}
