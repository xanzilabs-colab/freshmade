export function HighVolumeNotice({ detail = false }: { detail?: boolean }) {
  return <span className={`cm-high-volume-notice ${detail ? "is-detailed" : ""}`} role="status">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2.8 20h18.4L12 3Z" /><path d="M12 9v5m0 3h.01" /></svg>
    {detail
      ? "This shop is experiencing high order volume. Your order may take some time to prepare. Thanks for your patience."
      : "High order volume"}
  </span>;
}
