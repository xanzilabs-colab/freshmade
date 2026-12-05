import Link from "next/link";

export default function Download() {
  return <main className="mx-auto min-h-screen max-w-xl px-4 py-8"><Link className="font-bold text-[var(--primary-700)]" href="/">← Freshamade</Link><h1 className="mt-8 text-3xl font-black">Take Freshamade with you</h1><section className="card mt-6 p-5"><h2 className="font-bold">Install on your phone</h2><p className="mt-2 text-sm leading-6 text-[var(--text-2)]">On Android, open your browser menu and tap “Install app” or “Add to Home screen”. On iPhone, tap Share, then Add to Home Screen.</p></section><p className="mt-4 text-sm text-[var(--muted)]">The Android app download will be available after the production build is published.</p></main>;
}
