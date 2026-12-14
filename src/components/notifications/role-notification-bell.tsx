"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import styles from "./role-notifications.module.css";

export const ROLE_NOTIFICATION_CHANGE_EVENT = "fetcha:role-notifications-changed";

type Props = { role: "vendor" | "driver" };

export function RoleNotificationBell({ role }: Props) {
  const [unreadCount, setUnreadCount] = useState(0);
  const apiPath = `/api/${role}/notifications`;
  const pagePath = `/${role}/notifications`;

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const response = await fetch(apiPath, { cache: "no-store" });
        if (!response.ok) return;
        const body = await response.json() as { unreadCount?: number };
        if (active) setUnreadCount(Math.max(0, body.unreadCount ?? 0));
      } catch {
        // Keep the last known count if connectivity is temporarily unavailable.
      }
    };
    const refresh = () => void load();
    void load();
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener(ROLE_NOTIFICATION_CHANGE_EVENT, refresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener(ROLE_NOTIFICATION_CHANGE_EVENT, refresh);
    };
  }, [apiPath]);

  return <Link className={styles.bell} href={pagePath} aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ""}`} title="Notifications">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
      <path d="M10 21h4" />
    </svg>
    {unreadCount > 0 && <span className={styles.badge} aria-hidden="true">{unreadCount > 99 ? "99+" : unreadCount}</span>}
  </Link>;
}
