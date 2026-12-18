"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";

/* Icon paths copied from the design reference. */
const P = {
  back: '<path d="m15 6-6 6 6 6"/>',
  chev: '<path d="m9 6 6 6-6 6"/>',
  pin: '<path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  heart: '<path d="M12 20s-8-4.8-8-10.5A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8 2.5C20 15.2 12 20 12 20z"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4.5 4-6 8-6s7 1.5 8 6"/>',
  card: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M3 10h18"/>',
  bell: '<path d="M6 17V11a6 6 0 0 1 12 0v6l2 2H4zM10 21h4"/>',
  shield: '<path d="M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6z"/><path d="m9 12 2 2 4-4"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7M12 17v.1"/>',
  wallet: '<path d="M4 7a2 2 0 0 1 2-2h11v3"/><rect x="3" y="7" width="18" height="13" rx="3"/><circle cx="16.5" cy="13.5" r="1.2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  store: '<path d="M3 10h18l-1-5H4zM5 10v10h14V10M9 20v-5h6v5"/>',
  bike: '<circle cx="6" cy="17" r="3"/><circle cx="18" cy="17" r="3"/><path d="M9 17h6l-3-8H9M15 9h3l1 5"/>',
  down: '<path d="M12 4v12M6 11l6 6 6-6M5 20h14"/>',
  up: '<path d="M12 20V8M6 13l6-6 6 6"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  check: '<path d="m5 13 4 4L19 7"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v12H4z"/><circle cx="12" cy="13" r="3.5"/>',
  send: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  gift: '<rect x="3" y="9" width="18" height="12" rx="2"/><path d="M12 9v12M3 13h18M12 9c-3 0-4-4-1.5-4S12 9 12 9zm0 0c3 0 4-4 1.5-4S12 9 12 9z"/>',
  box: '<path d="m12 3 8 4v10l-8 4-8-4V7zM4 7l8 4 8-4M12 11v10"/>',
  receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
  home: '<path d="m3 11 9-7 9 7v9H3z"/>',
  more: '<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/>',
  refund: '<path d="M4 12a8 8 0 1 1 3 6.2M4 19v-5h5"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
} as const;

export type IconName = keyof typeof P;

export function Icon({ name, size = 20, style, strokeWidth }: { name: IconName; size?: number; style?: CSSProperties; strokeWidth?: number }) {
  return <svg className="ar-svg" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" style={style} strokeWidth={strokeWidth} dangerouslySetInnerHTML={{ __html: P[name] }} />;
}

export function AccountBack({ href = "/account", label = "Account" }: { href?: string; label?: string }) {
  return <Link className="ar-bk" href={href} aria-label={`Back to ${label}`}><Icon name="back" /></Link>;
}

/** A tappable list row that navigates (design: row()). */
export function NavRow({ href, icon, title, sub, right, dot, dotLabel }: {
  href: string; icon: IconName; title: string; sub?: string; right?: ReactNode; dot?: boolean; dotLabel?: string;
}) {
  return <Link className="ar-row" href={href}>
    <span className="ar-ic"><Icon name={icon} size={19} /></span>
    <span className="ar-tx"><b>{title}</b>{sub ? <small>{sub}</small> : null}</span>
    {right}
    {dot ? <i className="ar-dot" role="img" aria-label={dotLabel ?? "New"} /> : null}
    <span className="ar-ch"><Icon name="chev" size={18} /></span>
  </Link>;
}

export function Switch({ checked, label, onChange, disabled, busy }: { checked: boolean; label: string; onChange: () => void; disabled?: boolean; busy?: boolean }) {
  return <button type="button" className="ar-sw" role="switch" aria-label={label} aria-checked={checked} aria-busy={busy} disabled={disabled} onClick={onChange} />;
}

export function CopyBtn({ value, label, variant = "light", onCopied }: { value: string; label: string; variant?: "light" | "dark"; onCopied?: (message: string) => void }) {
  async function copy() {
    try { await navigator.clipboard.writeText(value); } catch { /* clipboard may be blocked */ }
    onCopied?.(`Copied ${value}`);
  }
  return <button type="button" className={variant === "dark" ? "ar-cp" : "ar-cpb"} aria-label={label} onClick={() => void copy()}>
    <Icon name="copy" size={variant === "dark" ? 16 : 20} />
  </button>;
}

export function useToast() {
  const [text, setText] = useState("");
  const [on, setOn] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const show = useCallback((message: string) => {
    setText(message);
    setOn(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOn(false), 2200);
  }, []);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const toast = <div className={`ar-toast ${on ? "on" : ""}`} role="status" aria-live="polite">{text}</div>;
  return { show, toast };
}

/** Bottom sheet (design: .ov + .sheet). */
export function Sheet({ open, onClose, label, children }: { open: boolean; onClose: () => void; label: string; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => { document.body.style.overflow = previous; window.removeEventListener("keydown", onKey); };
  }, [open, onClose]);
  if (!open) return null;
  return <div className="ar-ov" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="ar-sheet" role="dialog" aria-modal="true" aria-label={label}>{children}</section>
  </div>;
}
