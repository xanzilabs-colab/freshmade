import Link from "next/link";
import appConfig from "../../../config/fetcha-apps.json";

export default function Download() {
  return (
    <main className="mx-auto min-h-screen max-w-xl space-y-4 px-4 py-8">
      <Link className="font-bold text-[var(--primary-700)]" href="/">{"<"} Fetcha</Link>
      <h1 className="pt-4 text-3xl font-black">Take Fetcha with you</h1>
      <p className="leading-6 text-[var(--text-2)]">Download the Android app for your role, or keep using Fetcha on the web. iPhone apps are coming soon.</p>
      {appConfig.androidApps.map((app) => (
        <section key={app.role} id={app.role} className="card p-5">
          <h2 className="font-bold">{app.name}</h2>
          <div className="mt-4 flex flex-wrap gap-3">
            <a className="btn btn-primary inline-flex" href={app.downloadPath} download>Download Android app</a>
            <a className="btn btn-secondary inline-flex" href={`https://${app.host}${app.startPath}`}>Open on web</a>
          </div>
          <p className="mt-3 text-sm text-[var(--muted)]">iPhone app coming soon.</p>
        </section>
      ))}
    </main>
  );
}
