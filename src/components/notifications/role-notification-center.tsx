"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ROLE_NOTIFICATION_CHANGE_EVENT } from "./role-notification-bell";
import styles from "./role-notifications.module.css";
import { Loader } from "@/components/ui/loader";

type Notification = {
  id: string;
  title: string;
  body: string;
  url: string;
  read_at: string | null;
  created_at: string;
};

type Props = { role: "vendor" | "driver" };

export function RoleNotificationCenter({ role }: Props) {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const apiPath = `/api/${role}/notifications`;

  const load = useCallback(async () => {
    setError("");
    try {
      const response = await fetch(apiPath, { cache: "no-store" });
      const body = await response.json() as { notifications?: Notification[]; error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not load notifications.");
      setNotifications(body.notifications ?? []);
      window.dispatchEvent(new Event(ROLE_NOTIFICATION_CHANGE_EVENT));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load notifications.");
    } finally {
      setLoading(false);
    }
  }, [apiPath]);

  useEffect(() => { void load(); }, [load]);

  async function markRead(id?: string) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(apiPath, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(id ? { id } : { all: true }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not update notifications.");
      setNotifications((current) => current.map((notification) =>
        (!id || notification.id === id) && !notification.read_at
          ? { ...notification, read_at: new Date().toISOString() }
          : notification,
      ));
      window.dispatchEvent(new Event(ROLE_NOTIFICATION_CHANGE_EVENT));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update notifications.");
    } finally {
      setBusy(false);
    }
  }

  const unreadCount = notifications.filter((notification) => !notification.read_at).length;
  return <main className={`${role === "vendor" ? "vendor-page" : "driver-main"} ${styles.page}`}>
    <div className={styles.content}>
      <Link href={`/${role}`} className={styles.back}>‹ {role === "vendor" ? "Vendor home" : "Driver home"}</Link>
      <div className={styles.heading}>
        <div><p className={styles.eyebrow}>STAY IN THE LOOP</p><h1>Notifications</h1></div>
        {unreadCount > 0 && <button type="button" disabled={busy} onClick={() => void markRead()}>Mark all read</button>}
      </div>
      {error && <p className={styles.error} role="alert">{error}</p>}
      {loading ? <Loader size={48} label="Loading notifications…" className="fm-loader--block" />
        : notifications.length === 0 ? <p className={styles.empty}>You’re all caught up. New order and delivery updates will appear here.</p>
          : <div className={styles.list}>{notifications.map((notification) => <article className={`${styles.card} ${notification.read_at ? "" : styles.unread}`} key={notification.id}>
            <span className={styles.dot} aria-hidden="true" />
            <div className={styles.copy}>
              <h2>{notification.title}</h2>
              <p>{notification.body}</p>
              <time dateTime={notification.created_at}>{new Intl.DateTimeFormat("en-ZA", { dateStyle: "medium", timeStyle: "short" }).format(new Date(notification.created_at))}</time>
            </div>
            <div className={styles.actions}>
              {!notification.read_at && <button type="button" disabled={busy} onClick={() => void markRead(notification.id)}>Mark read</button>}
              <Link href={notification.url} onClick={() => !notification.read_at && void markRead(notification.id)}>View</Link>
            </div>
          </article>)}</div>}
    </div>
  </main>;
}
