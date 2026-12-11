import Link from "next/link";

export default function Download() {
  return (
    <main className="mx-auto min-h-screen max-w-xl space-y-4 px-4 py-8">
      <Link className="font-bold text-[var(--primary-700)]" href="/">{"<"} FreshMade</Link>
      <h1 className="pt-4 text-3xl font-black">Take FreshMade with you</h1>
      <p className="leading-6 text-[var(--text-2)]">Choose an app to continue. You can add it to your phone’s home screen from your browser menu.</p>
      <section id="customer" className="card p-5">
        <h2 className="font-bold">Customer app</h2>
        <Link className="btn btn-primary mt-4 inline-flex" href="/order">Open customer ordering</Link>
      </section>
      <section id="vendor" className="card p-5">
        <h2 className="font-bold">Vendor app</h2>
        <Link className="btn btn-primary mt-4 inline-flex" href="/vendor/login">Open the vendor portal</Link>
      </section>
      <section id="driver" className="card p-5">
        <h2 className="font-bold">Driver app</h2>
        <Link className="btn btn-primary mt-4 inline-flex" href="/driver/login">Open the driver portal</Link>
      </section>
      <p className="text-sm leading-6 text-[var(--muted)]">Standalone Android APK downloads are not included in this repository yet. These links open the corresponding web apps instead.</p>
    </main>
  );
}
