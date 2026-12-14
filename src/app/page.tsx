"use client";
import Image from "next/image";
import { useEffect, useState } from "react";
import { LandingDocument, landingDocumentTitle, resolveLandingRoute, type LandingRoute } from "@/components/landing-documents";
import MobileLanding, { MobileLandingHeader } from "@/components/landing-mobile";

const IMG = {
  hero: "/assets/A-woman-vendor-holding-a,food-platter.jpg",
  kitchen: "/assets/diverse-african-vendors-cooking-serving-various-bread-based-street-food-outdoor-festival-soweto-south-africa-september-185174786.jpg",
  bakery: "/assets/A-kota-ono-a-table.jpg",
  grow: "/assets/street-food-markets-in-south-africa-how-to-eat-like-a-local-veges.jpg",
  dl: "/assets/A-Kota-on-a-plate.jpg",
};

export default function Page() {
  const [route, setRoute] = useState<LandingRoute | null>(null);
  const [pendingSection, setPendingSection] = useState<string | null>(null);

  useEffect(() => {
    const updateRoute = () => {
      const hash = window.location.hash;
      const nextRoute = resolveLandingRoute(hash);
      setRoute(nextRoute);
      const targetId = nextRoute ? null : hash.replace(/^#\/?/, "") || null;
      setPendingSection(targetId);
    };
    window.addEventListener("hashchange", updateRoute);
    updateRoute();
    return () => window.removeEventListener("hashchange", updateRoute);
  }, []);

  useEffect(() => {
    document.body.classList.toggle("is-legal", route !== null);
    document.body.classList.toggle("is-landing", route === null);
    document.title = route ? landingDocumentTitle(route) : "Fetcha | Good food, made close to home";
    if (route) window.scrollTo(0, 0);

    return () => {
      document.body.classList.remove("is-legal");
      document.body.classList.remove("is-landing");
    };
  }, [route]);

  useEffect(() => {
    if (route || !pendingSection) return;

    const frame = window.requestAnimationFrame(() => {
      document.getElementById(pendingSection)?.scrollIntoView({ behavior: "smooth", block: "start" });
      setPendingSection(null);
    });

    return () => window.cancelAnimationFrame(frame);
  }, [pendingSection, route]);

  useEffect(() => {
    // header scrolled state
    const header = document.getElementById("header");
    const mobileHeader = document.getElementById("mHead");
    const mobileHeroImage = document.querySelector<HTMLElement>(".m-pimg img");
    let mobileScrollFrame = 0;
    const onScroll = () => {
      const scrollY = window.scrollY;
      header?.classList.toggle("scrolled", scrollY > 20);
      if (mobileScrollFrame) return;
      mobileScrollFrame = window.requestAnimationFrame(() => {
        const currentScrollY = window.scrollY;
        const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
        mobileHeader?.style.setProperty("--p", String(maxScroll > 0 ? Math.min(1, currentScrollY / maxScroll) : 0));
        mobileHeader?.classList.toggle("scrolled", currentScrollY > 8);
        if (mobileHeroImage && currentScrollY < window.innerHeight * 1.3) {
          mobileHeroImage.style.transform = `translate3d(0, ${Math.min(currentScrollY * 0.12, 34)}px, 0) scale(1.15)`;
        }
        mobileScrollFrame = 0;
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();

    // scroll reveals
    const io = new IntersectionObserver(
      (entries) => entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("in");
          io.unobserve(entry.target);
        }
      }),
      { threshold: 0.12 }
    );
    document.querySelectorAll(".reveal, .image-reveal").forEach((el) => io.observe(el));

    const mobileRevealObserver = new IntersectionObserver(
      (entries) => entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("in");
          mobileRevealObserver.unobserve(entry.target);
        }
      }),
      { threshold: 0.12, rootMargin: "0px 0px -30px 0px" }
    );
    const addMobileReveal = (selector: string, effect = "", delayStep = 0.09) => {
      document.querySelectorAll<HTMLElement>(selector).forEach((element, index) => {
        element.classList.add(effect === "mw" ? "mw" : "mr");
        if (effect && effect !== "mw") element.classList.add(effect);
        element.style.setProperty("--d", `${(index % 4) * delayStep}s`);
        mobileRevealObserver.observe(element);
      });
    };
    addMobileReveal(".m-nb .m-h2, .m-nb .m-lede, .m-prog, .m-note");
    addMobileReveal(".m-slide", "mx", 0.1);
    addMobileReveal(".m-story .m-h2, .m-story p");
    addMobileReveal(".m-sign", "mz");
    addMobileReveal(".m-roles .m-h2, .m-roles .m-lede");
    addMobileReveal(".m-tabs", "mz");
    addMobileReveal(".m-how .m-h2");
    addMobileReveal(".m-step", "", 0.12);
    addMobileReveal(".m-dl-body > *");
    addMobileReveal(".m-apps a", "mx", 0.08);
    addMobileReveal(".m-faq .m-h2");
    addMobileReveal(".m-faq details", "", 0.07);

    // desktop mobile-menu toggle
    const toggle = document.getElementById("menuToggle");
    const close = document.getElementById("menuClose");
    const open = () => { document.body.classList.add("menu-open"); };
    const shut = () => { document.body.classList.remove("menu-open"); };
    toggle?.addEventListener("click", open);
    close?.addEventListener("click", shut);

    // mobile drawer / bottom bar
    const mBtn = document.getElementById("mBtn");
    const mClose = document.getElementById("mClose");
    const mScrim = document.getElementById("mScrim");
    const mMenu = document.getElementById("mMenu");
    const mMenuLinks = Array.from(mMenu?.querySelectorAll<HTMLAnchorElement>("a") ?? []);
    let mobileMenuScrollTimeout: number | undefined;
    const openM = () => {
      document.body.classList.add("mopen");
      mBtn?.setAttribute("aria-expanded", "true");
      mMenu?.setAttribute("aria-hidden", "false");
      mMenu?.querySelector<HTMLElement>("nav a")?.focus({ preventScroll: true });
    };
    const shutM = () => {
      document.body.classList.remove("mopen");
      mBtn?.setAttribute("aria-expanded", "false");
      mMenu?.setAttribute("aria-hidden", "true");
      mBtn?.focus();
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") shutM();
    };
    const onMobileMenuLinkClick = (event: Event) => {
      const link = event.currentTarget;
      if (!(link instanceof HTMLAnchorElement)) return;

      const href = link.getAttribute("href");
      const wasLegalPage = document.body.classList.contains("is-legal");
      shutM();
      if (!href?.startsWith("#m-")) return;

      event.preventDefault();
      if (wasLegalPage) {
        setRoute(null);
        document.body.classList.remove("is-legal");
      }
      if (mobileMenuScrollTimeout) window.clearTimeout(mobileMenuScrollTimeout);
      mobileMenuScrollTimeout = window.setTimeout(() => {
        if (wasLegalPage) window.location.hash = href;
        else setPendingSection(href.slice(1));
      }, 650);
    };
    mBtn?.addEventListener("click", openM);
    mClose?.addEventListener("click", shutM);
    mScrim?.addEventListener("click", shutM);
    mMenuLinks.forEach((link) => link.addEventListener("click", onMobileMenuLinkClick));
    window.addEventListener("keydown", closeOnEscape);

    // mobile role tabs
    const tabs = Array.from(document.querySelectorAll<HTMLButtonElement>(".m-tab"));
    const panels = Array.from(document.querySelectorAll<HTMLElement>(".m-panel"));
    const roles = document.querySelector<HTMLElement>(".m-roles");
    tabs.forEach((tab, i) =>
      tab.addEventListener("click", () => {
        tabs.forEach((t, j) => t.setAttribute("aria-selected", String(i === j)));
        panels.forEach((p, j) => (p.hidden = i !== j));
        roles?.setAttribute("data-r", String(i));
      })
    );

    // mobile carousel progress
    const snap = document.querySelector<HTMLElement>(".m-snap");
    const prog = Array.from(document.querySelectorAll<HTMLElement>(".m-prog i"));
    const slides = Array.from(document.querySelectorAll<HTMLElement>(".m-slide"));
    const count = document.querySelector<HTMLElement>(".m-count");
    slides[0]?.classList.add("act");
    const updateCarousel = () => {
      if (!snap || slides.length === 0) return;
      const slideWidth = snap.firstElementChild?.getBoundingClientRect().width ?? 0;
      const idx = slideWidth > 0 ? Math.min(slides.length - 1, Math.round(snap.scrollLeft / (slideWidth + 10))) : 0;
      prog.forEach((p, i) => p.classList.toggle("on", i === idx));
      slides.forEach((s, i) => s.classList.toggle("act", i === idx));
      if (count) count.textContent = `${idx + 1}/${slides.length}`;
    };
    snap?.addEventListener("scroll", updateCarousel, { passive: true });

    const bar = document.getElementById("mBar");
    const observedBarSections = [
      document.querySelector(".m-hero .m-btn"),
      document.getElementById("m-download"),
      document.querySelector(".mfoot"),
    ].filter((element): element is Element => element !== null);
    const visibleBarSections = new Set<Element>();
    const barObserver = bar
      ? new IntersectionObserver((entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) visibleBarSections.add(entry.target);
            else visibleBarSections.delete(entry.target);
          });
          bar.classList.toggle("off", visibleBarSections.size > 0);
        })
      : null;
    observedBarSections.forEach((element) => barObserver?.observe(element));

    return () => {
      window.removeEventListener("scroll", onScroll);
      if (mobileScrollFrame) window.cancelAnimationFrame(mobileScrollFrame);
      io.disconnect();
      mobileRevealObserver.disconnect();
      barObserver?.disconnect();
      toggle?.removeEventListener("click", open);
      close?.removeEventListener("click", shut);
      mBtn?.removeEventListener("click", openM);
      mClose?.removeEventListener("click", shutM);
      mScrim?.removeEventListener("click", shutM);
      mMenuLinks.forEach((link) => link.removeEventListener("click", onMobileMenuLinkClick));
      if (mobileMenuScrollTimeout) window.clearTimeout(mobileMenuScrollTimeout);
      window.removeEventListener("keydown", closeOnEscape);
      snap?.removeEventListener("scroll", updateCarousel);
    };
  }, []);

  return (
    <>
      {/* ===== DESKTOP ===== */}
      <header id="header">
        <div className="wrap nav">
          <a className="brand" href="#/" aria-label="Fetcha home"><Image src="/fetcha-assets/logo-teal.png" alt="Fetcha" width={2314} height={584} /></a>
          <nav className="navlinks">
            <a href="#market">The neighbourhood</a>
            <a href="#how">How it works</a>
            <a href="#story">Our story</a>
            <a href="#download">Get the app</a>
          </nav>
          <div className="navright">
            <span className="nav-note">Made close to home.</span>
            <a className="button" href="#download">Find your flavour</a>
          </div>
          <button className="menu-toggle" id="menuToggle" aria-label="Open menu">☰</button>
        </div>
      </header>

      <aside className="mobile-menu" id="mobileMenu">
        <button className="close" id="menuClose" aria-label="Close menu">×</button>
        <a href="#market">The neighbourhood</a>
        <a href="#how">How it works</a>
        <a href="#story">Our story</a>
        <a href="#download">Get the app</a>
        <div className="mm-sub">
          <h4>Support</h4>
          <a className="s" href="#/support/customers">Customers</a>
          <a className="s" href="#/support/vendors">Vendors</a>
          <a className="s" href="#/support/riders">Drivers</a>
          <h4>Legal</h4>
          <a className="s" href="#/privacy/customers">Privacy notices</a>
          <a className="s" href="#/terms">Terms of service</a>
          <a className="s" href="#/data-rights">Your data rights</a>
          <a className="s" href="#/compliance">Trust &amp; compliance</a>
        </div>
      </aside>

      <MobileLandingHeader />

      <main id="app">
        <LandingDocument route={route} />
        <div className="dv" hidden={route !== null} style={route ? { display: "none" } : undefined}>
          {/* HERO */}
          <section className="hero">
            <div className="wrap hero-grid">
              <div className="hero-copy">
                <Image className="hero-logo-runner" src="/fetcha-assets/logo-runner-teal.png" alt="Fetcha" width={2738} height={654} priority />
                <span className="eyebrow reveal">A little closer to home</span>
                <h1 className="reveal" data-delay="1">Good food<br />lives <em>closer.</em></h1>
                <p className="hero-intro reveal" data-delay="2">The best thing on your plate might be coming from just around the corner. Meet the home cooks, independent bakers and local growers making your neighbourhood taste better.</p>
                <div className="hero-actions reveal" data-delay="3">
                  <a className="button" href="#market">Explore your neighbourhood</a>
                  <a className="text-link" href="#how">See how Fetcha works</a>
                </div>
                <div className="hero-meta reveal" data-delay="3">
                  <div><b>01</b>Find your people</div>
                  <div><b>02</b>Order something lovely</div>
                  <div><b>03</b>Keep it local</div>
                </div>
              </div>
              <div className="hero-art reveal" data-delay="2">
                <div className="hero-photo image-reveal">
                  <img src={IMG.hero} alt="A smiling South African street-food vendor holding a board of boerewors, kotas and hot dogs" style={{ objectPosition: "50% 76%" }} />
                </div>
                <div className="photo-label">Made with<br />a little love<small>Always local</small></div>
                <div className="hero-stamp">
                  <div><strong>Real people. Real good food.</strong><span>From kitchens just around the corner</span></div>
                </div>
                <span className="vertical-note">South African neighbourhood marketplace · Est. 2026</span>
              </div>
            </div>
          </section>

          <div className="ticker" aria-label="Fetcha food marketplace">
            <div className="ticker-track">
              {Array(2).fill(null).map((_, k) => (
                <span key={k}>
                  {["Home-cooked happiness","Fresh from the garden","Small-batch, big love","Your neighbourhood, on a plate"].map((t, i) => (
                    <span key={i}>{t} <b>✳</b></span>
                  ))}
                </span>
              ))}
            </div>
          </div>

          {/* MARKET */}
          <section className="section market" id="market">
            <div className="wrap">
              <div className="section-head reveal">
                <div>
                  <span className="eyebrow">A taste of what&apos;s nearby</span>
                  <h2>Your next favourite<br />is <em>around the corner.</em></h2>
                </div>
                <p>From a pot of Sunday stew to a box of still-warm pastries. Find the good stuff made by people in your community.</p>
              </div>
              <div className="market-grid">
                <a className="market-feature reveal" href="#download">
                  <img src={IMG.kitchen} alt="A vendor serving pap and mince into a bunny chow at a food market" style={{ objectPosition: "50% 35%" }} loading="lazy" />
                  <div className="market-feature-copy">
                    <small>01 / Home kitchens</small>
                    <h3>Comfort food.<br />Made from the heart.</h3>
                    <p>Proper plates, generous portions and recipes worth sharing.</p>
                    <span className="round-arrow">Find home cooks</span>
                  </div>
                </a>
                <div className="market-side">
                  <a className="market-mini reveal" data-delay="1" href="#download">
                    <div className="mini-img"><img src={IMG.bakery} alt="A loaded kota: bread stuffed with chips, egg, cheese, polony and sausage" style={{ objectPosition: "50% 45%" }} loading="lazy" /></div>
                    <div className="mini-copy">
                      <div><small>02 / Independent bakers</small><h3>A little<br />something<br />freshly baked.</h3><p>Small batches. Big weekend energy.</p></div>
                      <span>Discover the bakers</span>
                    </div>
                  </a>
                  <a className="market-mini reveal" data-delay="2" href="#download">
                    <div className="mini-img"><img src={IMG.grow} alt="Vendors and shoppers at a busy fresh produce market" style={{ objectPosition: "50% 50%" }} loading="lazy" /></div>
                    <div className="mini-copy">
                      <div><small>03 / Local growers</small><h3>Good things<br />grow close<br />to home.</h3><p>Seasonal produce, grown with care.</p></div>
                      <span>Meet the growers</span>
                    </div>
                  </a>
                </div>
              </div>
              <div className="market-foot reveal">
                <span><strong>THE GOOD FOOD DIRECTORY</strong> · A neighbourhood at a time</span>
                <span>Example listings shown for illustration</span>
              </div>
            </div>
          </section>

          {/* MANIFESTO */}
          <section className="section manifesto" id="story">
            <div className="wrap manifesto-grid">
              <div className="reveal">
                <span className="eyebrow">Why we exist</span>
                <h2>There&apos;s more to<br />your neighbourhood<br />than <em>you know.</em></h2>
              </div>
              <div className="manifesto-copy reveal" data-delay="2">
                <p>Behind the gate down the road, someone is making the best ginger biscuits you&apos;ve ever tasted. Around the corner, a home cook is turning a family recipe into a little business. Somewhere nearby, a grower has just picked this week&apos;s harvest.</p>
                <p>But finding these people — and making a living from what they make — hasn&apos;t always been easy. Fetcha brings the neighbourhood to one place. A simpler way to discover, order, sell and deliver the good things being made around you.</p>
                <div className="manifesto-sign">Good food. Good neighbours. That&apos;s the whole idea.</div>
              </div>
            </div>
          </section>

          {/* ROLES */}
          <section className="section roles" id="join">
            <div className="wrap">
              <div className="section-head reveal">
                <div>
                  <span className="eyebrow">There&apos;s a place for you here</span>
                  <h2>One neighbourhood.<br /><em>Three ways in.</em></h2>
                </div>
                <p>Whether you&apos;re hungry, making something wonderful or out and about — there&apos;s room at this table.</p>
              </div>
              <div className="role-grid">
                <article className="role-card reveal">
                  <span className="role-no">01 — For the hungry</span>
                  <span className="role-doodle">Yum</span>
                  <div>
                    <h3>Find your next favourite.</h3>
                    <p>Discover home-cooked meals, fresh bakes and local produce. Order for delivery or collect nearby.</p>
                    <a className="button" href="#download">I&apos;m here to eat</a>
                  </div>
                </article>
                <article className="role-card reveal" data-delay="1">
                  <span className="role-no">02 — For the makers</span>
                  <span className="role-doodle">Fresh</span>
                  <div>
                    <h3>Put your good food out there.</h3>
                    <p>Give your kitchen or small food business a place to shine. Manage orders, your menu and payouts from your phone.</p>
                    <a className="button" href="#download">I&apos;m here to sell</a>
                  </div>
                </article>
                <article className="role-card reveal" data-delay="2">
                  <span className="role-no">03 — For the movers</span>
                  <span className="role-doodle">Go!</span>
                  <div>
                    <h3>Make a little move. Earn along the way.</h3>
                    <p>Deliver local orders on your own schedule. See the job and earnings before you accept.</p>
                    <a className="button" href="#download">I&apos;m here to ride</a>
                  </div>
                </article>
              </div>
            </div>
          </section>

          {/* STEPS */}
          <section className="section steps" id="how">
            <div className="wrap">
              <div className="section-head reveal">
                <div>
                  <span className="eyebrow">Easy as one, two, three</span>
                  <h2>Good things<br />happen <em>locally.</em></h2>
                </div>
                <p>We&apos;ve made it simple to bring neighbours together, one order at a time.</p>
              </div>
              <div className="steps-grid">
                <article className="step reveal"><span>01 / Discover</span><h3>See what&apos;s cooking.</h3><p>Browse nearby home kitchens, bakeries and growers. Find something that feels like you.</p></article>
                <article className="step reveal" data-delay="1"><span>02 / Order</span><h3>Make it yours.</h3><p>Choose delivery or collection, place your order and pay using the available options.</p></article>
                <article className="step reveal" data-delay="2"><span>03 / Enjoy</span><h3>Good food, good feeling.</h3><p>Follow your order and confirm handover with a simple code. Then tuck in.</p></article>
              </div>
            </div>
          </section>

          {/* DOWNLOAD */}
          <section className="download" id="download">
            <div className="wrap download-grid">
              <div className="reveal">
                <span className="eyebrow">Your neighbourhood, in your pocket</span>
                <h2>Come hungry.<br />Leave <em>happy.</em></h2>
                <p>Find the good food being made around you. Fetcha is available on Android, with iPhone coming soon.</p>
                <a className="button" href="/order">Get the customer app</a>
                <p style={{ fontSize: 12, marginTop: 14 }}>Also making food or delivering? Vendor and driver apps are below.</p>
              </div>
              <div className="download-art reveal" data-delay="2">
                <img src={IMG.dl} alt="A kota on paper at a spaza shop, with a menu board behind" style={{ objectPosition: "50% 55%" }} loading="lazy" />
              </div>
            </div>
          </section>

          {/* FAQ */}
          <section className="section faq">
            <div className="wrap faq-grid">
              <div className="faq-intro reveal">
                <span className="eyebrow">A few good questions</span>
                <h2>Before you<br />dig in.</h2>
                <p>Something on your mind? Here&apos;s a little more about how Fetcha works.</p>
              </div>
              <div className="faq-list reveal" data-delay="1">
                <details><summary>Is Fetcha only for restaurants?</summary><p>Not at all. Fetcha is built for home kitchens, small bakeries, market stalls and growers, as well as established food businesses.</p></details>
                <details><summary>Which areas do you serve?</summary><p>We&apos;re launching neighbourhood by neighbourhood. Open the app and enter your suburb to see who&apos;s cooking near you.</p></details>
                <details><summary>How can I pay?</summary><p>Pay online, or choose cash or pay-at-collection where the vendor offers it. Full card details are handled by the payment provider.</p></details>
                <details><summary>How do vendors get paid?</summary><p>Completed online orders are added to the vendor wallet. Vendors can request a payout to their verified bank account; payouts are processed in 1–2 business days.</p></details>
                <details><summary>Is my data safe?</summary><p>Fetcha is designed with South Africa&apos;s Protection of Personal Information Act (POPIA) in mind. See the privacy notices and data-rights information for details.</p></details>
              </div>
            </div>
          </section>
        </div>

        {/* ===== MOBILE ===== */}
        <div hidden={route !== null} style={route ? { display: "none" } : undefined}>
          <MobileLanding img={IMG} />
        </div>
      </main>

      {/* DESKTOP FOOTER */}
      <footer className="dfoot">
        <div className="wrap">
          <div className="footer-top">
            <div className="footer-brand">
              <a className="brand" href="#/" aria-label="Fetcha"><Image src="/fetcha-assets/logo-white.png" alt="Fetcha" width={2314} height={584} /></a>
              <p>Real food from real people, close to home.</p>
            </div>
            <div className="footer-links">
              <div><h4>Get the app</h4><a href="/order">Customer app</a><a href="/vendor/login">Vendor app</a><a href="/driver/login">Driver app</a><a href="#download">iPhone · Coming soon</a></div>
              <div><h4>Support</h4><a href="#/support/customers">Customers</a><a href="#/support/vendors">Vendors</a><a href="#/support/riders">Drivers</a></div>
              <div><h4>Privacy</h4><a href="#/privacy/customers">Customers</a><a href="#/privacy/vendors">Vendors</a><a href="#/privacy/riders">Drivers</a><a href="#/data-rights">Your data rights</a></div>
              <div><h4>Company</h4><a href="#/terms">Terms of service</a><a href="#/compliance">Trust &amp; compliance</a><a href="mailto:support@freshamade.app">Contact us</a></div>
            </div>
          </div>
          <div className="footer-bottom">
            <span>© 2026 Fetcha (Pty) Ltd. Made in South Africa.</span>
            <span>Registered in South Africa · Company no. [add registration number]</span>
          </div>
        </div>
      </footer>

      {/* MOBILE FOOTER */}
      <footer className="mfoot">
        <a className="brand" href="#/" aria-label="Fetcha"><Image src="/fetcha-assets/logo-white.png" alt="Fetcha" width={2314} height={584} /></a>
        <p className="tag">Real food from real people, close to home.</p>
        <a className="m-btn" href="#m-download">Get the app</a>
        <div className="mf-grid">
          <div><h4>Get the app</h4><a href="/order">Customer app</a><a href="/vendor/login">Vendor app</a><a href="/driver/login">Driver app</a><a href="#m-download">iPhone · Soon</a></div>
          <div><h4>Support</h4><a href="#/support/customers">Customers</a><a href="#/support/vendors">Vendors</a><a href="#/support/riders">Drivers</a></div>
          <div><h4>Privacy</h4><a href="#/privacy/customers">Customers</a><a href="#/privacy/vendors">Vendors</a><a href="#/privacy/riders">Drivers</a><a href="#/data-rights">Your data rights</a></div>
          <div><h4>Company</h4><a href="#/terms">Terms of service</a><a href="#/compliance">Trust &amp; compliance</a><a href="mailto:support@freshamade.app">Contact us</a></div>
        </div>
        <div className="mf-bot">
          <small>© 2026 Fetcha (Pty) Ltd. Made in South Africa.</small>
          <small>Registered in South Africa · Company no. [add registration number]</small>
        </div>
      </footer>

      {/* MOBILE BOTTOM BAR */}
      <div className="mbar" id="mBar">
        <a href="#m-download">Get the app<span>Android now, iPhone soon</span></a>
      </div>
    </>
  );
}