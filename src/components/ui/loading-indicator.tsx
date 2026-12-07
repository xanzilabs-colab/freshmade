export function LoadingIndicator({ label, className }: { label: string; className?: string }) {
  return <span className={`fm-loading-indicator${className ? ` ${className}` : ""}`} role="status">
    <span className="fm-loading-spinner" aria-hidden="true" />
    <span>{label}</span>
  </span>;
}
