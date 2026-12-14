"use client";

import { useState } from "react";

export function CopyIdButton({ value, label = "Copy Fetcha ID" }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");

  async function copy() {
    setCopied(false);
    setError("");
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
    } catch {
      setError("Could not copy. Select and copy the ID manually.");
    }
  }

  return <span className="customer-copy-id">
    <button type="button" className="customer-copy-id-button" onClick={() => void copy()} aria-label={label} title={label}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="13" rx="2" /><path d="M16 8V5a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h2" /></svg>
    </button>
    {copied && <small role="status">Copied</small>}
    {error && <small role="alert">{error}</small>}
  </span>;
}
