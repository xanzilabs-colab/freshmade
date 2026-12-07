export default function Loading() {
  return <main className="app-route-loading" role="status" aria-label="Loading page">
    <span className="app-route-loading-brand">FreshMade</span>
    <div className="app-route-loading-line app-route-loading-line--wide" />
    <div className="app-route-loading-line" />
    <div className="app-route-loading-grid">
      <div className="app-route-loading-card" />
      <div className="app-route-loading-card" />
      <div className="app-route-loading-card" />
    </div>
    <span className="sr-only">Loading your page…</span>
  </main>;
}
