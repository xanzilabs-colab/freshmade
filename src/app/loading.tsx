import Image from "next/image";

export default function Loading() {
  return <main className="app-route-loading" role="status" aria-label="Loading page">
    <div className="app-route-progress-card">
      <Image src="/fetcha-assets/runner-teal.png" alt="" width={1134} height={968} priority />
      <span>Loading page…</span>
    </div>
  </main>;
}
