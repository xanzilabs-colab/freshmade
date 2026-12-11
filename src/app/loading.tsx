export default function Loading() {
  return <main className="app-route-loading" role="status" aria-label="Loading page">
    <div className="app-route-progress-card">
      <span className="fm-loading-spinner" aria-hidden="true" />
      <span>Loading page…</span>
    </div>
  </main>;
}
