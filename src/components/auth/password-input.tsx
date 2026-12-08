"use client";

import { useState, type InputHTMLAttributes } from "react";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "className"> & {
  className: string;
  wrapperClassName?: string;
};

export function PasswordInput({ className, wrapperClassName = "", ...props }: Props) {
  const [visible, setVisible] = useState(false);

  return <div className={`relative ${wrapperClassName}`}>
    <input {...props} className={`${className} pr-12`} type={visible ? "text" : "password"} />
    <button
      type="button"
      className="absolute right-3 top-1/2 -translate-y-1/2 rounded p-1 text-[var(--muted)] hover:text-[var(--text)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary-600)]"
      aria-label={visible ? "Hide password" : "Show password"}
      aria-pressed={visible}
      onClick={() => setVisible((current) => !current)}
    >
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {visible
          ? <><path d="M3 3 21 21" /><path d="M10.6 10.6a2 2 0 0 0 2.8 2.8" /><path d="M9.9 5.2A10.7 10.7 0 0 1 12 5c5.5 0 9 7 9 7a15.7 15.7 0 0 1-3.1 3.8" /><path d="M6.2 6.2A16.3 16.3 0 0 0 3 12s3.5 7 9 7a10.5 10.5 0 0 0 4-.8" /></>
          : <><path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z" /><circle cx="12" cy="12" r="2.5" /></>}
      </svg>
    </button>
  </div>;
}
