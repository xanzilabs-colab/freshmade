import Link from "next/link";

const benefits = [
  { icon: "🥘", title: "Made nearby", description: "Find meals and treats from cooks, bakers, and growers in your community." },
  { icon: "🛍️", title: "Easy to order", description: "Browse local menus, add your favourites, and choose delivery or collection." },
  { icon: "💬", title: "Helpful updates", description: "Get clear updates as your order moves from the kitchen to you." },
];

export default function Home() {
  return <main className="min-h-screen bg-[#fffdf7] text-[var(--ink)]">
    <header className="mx-auto flex h-20 max-w-7xl items-center justify-between px-5 sm:px-8">
      <Link href="/" className="flex items-center gap-2 text-xl font-black tracking-tight text-[var(--primary-900)]" aria-label="Freshamade home">
        <span className="grid h-10 w-10 place-items-center rounded-2xl bg-[var(--primary-100)] text-xl" aria-hidden>🌿</span>
        Freshamade
      </Link>
      <nav className="flex items-center gap-3 sm:gap-6" aria-label="Main navigation">
        <a className="hidden text-sm font-bold text-[var(--text-2)] hover:text-[var(--primary-700)] sm:inline" href="#how-it-works">How it works</a>
        <Link className="hidden text-sm font-bold text-[var(--text-2)] hover:text-[var(--primary-700)] sm:inline" href="/vendor/login">Vendor portal</Link>
        <Link className="btn btn-primary min-h-11 px-4 text-sm" href="/order">Start ordering <span className="ml-2" aria-hidden>→</span></Link>
      </nav>
    </header>

    <section className="relative isolate overflow-hidden bg-[var(--primary-900)] text-white">
      <div className="pointer-events-none absolute -right-32 -top-40 -z-10 h-[30rem] w-[30rem] rounded-full bg-[#61a46a]/25 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-48 left-1/4 -z-10 h-[28rem] w-[28rem] rounded-full bg-[#e6a342]/20 blur-3xl" />
      <div className="mx-auto grid min-h-[570px] max-w-7xl items-center gap-12 px-5 py-16 sm:px-8 md:grid-cols-[1.05fr_.95fr] md:py-20">
        <div className="max-w-2xl">
          <p className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-4 py-2 text-xs font-extrabold uppercase tracking-[.16em] text-[#c8f2cd]">
            <span className="h-2 w-2 rounded-full bg-[#f7c66a]" /> Lebowakgomo&apos;s local food marketplace
          </p>
          <h1 className="mt-6 text-5xl font-black leading-[1.03] tracking-tight sm:text-6xl lg:text-7xl">Good food.<br /><span className="text-[#f6c875]">Made close</span><br />to home.</h1>
          <p className="mt-6 max-w-xl text-lg leading-8 text-white/75">Discover local cooks, bakers, and growers. Order something delicious for delivery or collection, and support the people who make your neighbourhood special.</p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Link href="/order" className="btn min-h-14 bg-[#f6c875] px-6 text-base font-extrabold text-[#19372a] hover:brightness-105">Explore local food <span className="ml-3 text-xl" aria-hidden>→</span></Link>
            <Link href="/vendor/login" className="btn min-h-14 border border-white/30 bg-white/5 px-6 text-base font-bold text-white hover:bg-white/10">I&apos;m a local vendor</Link>
          </div>
          <p className="mt-5 text-sm text-white/55">A simple way to find the good stuff, right around the corner.</p>
        </div>

        <div className="relative mx-auto w-full max-w-[500px]">
          <div className="absolute -left-7 top-8 h-24 w-24 rounded-full bg-[#f6c875] sm:-left-10 sm:h-32 sm:w-32" />
          <div className="absolute -bottom-8 -right-3 h-28 w-28 rounded-full bg-[#7bbd81] sm:-right-8 sm:h-36 sm:w-36" />
          <div className="relative rounded-[2rem] border border-white/15 bg-white/10 p-3 shadow-2xl backdrop-blur">
            <div className="rounded-[1.5rem] bg-[#fffdf7] p-5 text-[var(--ink)] sm:p-7">
              <div className="flex items-center justify-between">
                <div><p className="text-xs font-extrabold uppercase tracking-[.14em] text-[var(--primary-700)]">Fresh from nearby</p><p className="mt-1 text-2xl font-black">Something good?</p></div>
                <span className="grid h-12 w-12 place-items-center rounded-2xl bg-[var(--primary-100)] text-2xl" aria-hidden>🌱</span>
              </div>
              <div className="mt-6 grid grid-cols-2 gap-3">
                <div className="rounded-2xl bg-[#fff0d9] p-4"><span className="text-4xl" aria-hidden>🍲</span><p className="mt-4 text-sm font-extrabold">Home-cooked</p><p className="mt-1 text-xs text-[var(--muted)]">Made with care</p></div>
                <div className="rounded-2xl bg-[#e8f4e4] p-4"><span className="text-4xl" aria-hidden>🥐</span><p className="mt-4 text-sm font-extrabold">Freshly baked</p><p className="mt-1 text-xs text-[var(--muted)]">From local bakers</p></div>
                <div className="rounded-2xl bg-[#f7e9e1] p-4"><span className="text-4xl" aria-hidden>🥬</span><p className="mt-4 text-sm font-extrabold">Garden fresh</p><p className="mt-1 text-xs text-[var(--muted)]">Grown close by</p></div>
                <div className="rounded-2xl bg-[#e9edf8] p-4"><span className="text-4xl" aria-hidden>🥤</span><p className="mt-4 text-sm font-extrabold">Local favourites</p><p className="mt-1 text-xs text-[var(--muted)]">A little something extra</p></div>
              </div>
              <Link href="/order" className="btn btn-primary mt-5 w-full">Find your next favourite <span className="ml-2" aria-hidden>→</span></Link>
            </div>
          </div>
          <div className="absolute -right-2 top-1/2 rounded-2xl bg-white px-4 py-3 text-sm font-extrabold text-[var(--primary-900)] shadow-xl sm:-right-12">
            <span className="mr-2" aria-hidden>📍</span>Made in your neighbourhood
          </div>
        </div>
      </div>
    </section>

    <section id="how-it-works" className="mx-auto max-w-7xl px-5 py-16 sm:px-8 sm:py-20">
      <div className="mx-auto max-w-2xl text-center">
        <p className="text-sm font-extrabold uppercase tracking-[.16em] text-[var(--primary-700)]">Local is closer than you think</p>
        <h2 className="mt-3 text-3xl font-black tracking-tight sm:text-4xl">Your next great meal starts here.</h2>
        <p className="mt-4 leading-7 text-[var(--text-2)]">Shop the menus of independent food businesses around Lebowakgomo—all in one place.</p>
      </div>
      <div className="mt-10 grid gap-4 md:grid-cols-3">
        {benefits.map((benefit, index) => <article key={benefit.title} className="rounded-3xl border border-[#e9e7dc] bg-white p-6 sm:p-8">
          <div className="flex items-center justify-between"><span className="grid h-14 w-14 place-items-center rounded-2xl bg-[var(--primary-50)] text-3xl" aria-hidden>{benefit.icon}</span><span className="text-sm font-black text-[var(--primary-700)]">0{index + 1}</span></div>
          <h3 className="mt-6 text-xl font-extrabold">{benefit.title}</h3>
          <p className="mt-2 leading-7 text-[var(--text-2)]">{benefit.description}</p>
        </article>)}
      </div>
    </section>

    <section className="mx-5 mb-12 overflow-hidden rounded-[2rem] bg-[#f3ead7] sm:mx-8">
      <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-6 px-6 py-10 sm:px-10 md:flex-row md:items-center md:py-12">
        <div className="max-w-2xl"><p className="text-sm font-extrabold uppercase tracking-[.14em] text-[var(--primary-700)]">For the people behind the good food</p><h2 className="mt-2 text-3xl font-black tracking-tight">Cook, bake, or grow? Bring your business to Freshamade.</h2><p className="mt-3 leading-7 text-[var(--text-2)]">Manage your menu, receive orders, and connect with customers in your area.</p></div>
        <Link href="/vendor/login" className="btn btn-primary shrink-0 px-6">Open vendor portal <span className="ml-2" aria-hidden>→</span></Link>
      </div>
    </section>

    <footer className="mx-auto flex max-w-7xl flex-col gap-4 px-5 pb-8 text-sm text-[var(--muted)] sm:flex-row sm:items-center sm:justify-between sm:px-8">
      <p>© {new Date().getFullYear()} Freshamade · Lebowakgomo</p>
      <nav className="flex flex-wrap gap-x-5 gap-y-2" aria-label="Footer navigation">
        <Link className="underline underline-offset-4" href="/privacy">Privacy</Link>
        <Link className="underline underline-offset-4" href="/order">Order food</Link>
        <Link className="underline underline-offset-4" href="/vendor/login">Vendor portal</Link>
        <Link className="underline underline-offset-4" href="/driver/login">Rider portal</Link>
      </nav>
    </footer>
  </main>;
}
