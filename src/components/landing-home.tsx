"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { geocode, reverseGeocode } from "@/lib/maps/tomtom";
import { LandingDocument, type LandingRoute } from "./landing-documents";

const examples = [
  ["kota and chips", "Food"],
  ["2 L of milk and bread", "Groceries"],
  ["a burger meal for two", "Food"],
  ["ice and a case of cider", "Alcohol, 18+"],
  ["my charger from Thabo", "Errand"],
  ["a box to my sister", "Parcel"],
] as const;

const appLinks = [
  { title: "Customer account", hint: "Sign up on web", href: "/account/sign-in" },
  { title: "Vendor account", hint: "Open vendor portal", href: "/vendor/login" },
  { title: "Rider account", hint: "Apply to ride", href: "/driver/apply" },
] as const;

function PinIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12Z" /><circle cx="12" cy="10" r="2.5" /></svg>;
}

function ArrowIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>;
}

function LandingHeader({ onLegalLink }: { onLegalLink?: () => void }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = () => setMenuOpen(false);

  function legalLink() {
    closeMenu();
    onLegalLink?.();
  }

  return <header className="lv-header">
    <div className="lv-wrap lv-header-inner">
      <a className="lv-brand" href="#/" aria-label="Fetcha home">
        <Image src="/fetcha-assets/logo-teal.png" alt="Fetcha" width={2314} height={584} priority />
      </a>
      <button className="lv-menu-button" type="button" aria-label={menuOpen ? "Close menu" : "Open menu"} aria-expanded={menuOpen} aria-controls="lv-nav" onClick={() => setMenuOpen((open) => !open)}>
        <span /><span />
      </button>
      <nav className={`lv-nav${menuOpen ? " is-open" : ""}`} id="lv-nav" aria-label="Main navigation">
        <a href="#what" onClick={closeMenu}>Food &amp; shop</a>
        <a href="#errands" onClick={closeMenu}>Errands</a>
        <a href="#parcels" onClick={closeMenu}>Parcels</a>
        <a href="#join" onClick={closeMenu}>Sell or ride</a>
        <a className="lv-nav-cta" href="#apps" onClick={closeMenu}>Get started</a>
        <div className="lv-nav-sub">
          <strong>Support</strong>
          <a href="#/support/customers" onClick={legalLink}>Customers</a>
          <a href="#/support/vendors" onClick={legalLink}>Vendors</a>
          <a href="#/support/riders" onClick={legalLink}>Riders</a>
          <strong>Legal</strong>
          <a href="#/privacy/customers" onClick={legalLink}>Privacy</a>
          <a href="#/terms" onClick={legalLink}>Terms</a>
          <a href="#/data-rights" onClick={legalLink}>Your data rights</a>
          <a href="#/compliance" onClick={legalLink}>Trust &amp; compliance</a>
        </div>
      </nav>
    </div>
  </header>;
}

function LandingFooter({ onLegalLink }: { onLegalLink: () => void }) {
  return <footer className="lv-footer">
    <div className="lv-wrap">
      <div className="lv-footer-grid">
        <div className="lv-footer-brand">
          <a href="#/" aria-label="Fetcha home"><Image src="/fetcha-assets/logo-white.png" alt="Fetcha" width={2314} height={584} /></a>
          <p>Whatever it is, we&apos;ll fetcha.</p>
        </div>
        <div><h2>Get started</h2>
          <a href="/account/sign-in">Customer sign up</a><a href="/vendor/login">Vendor portal</a><a href="/driver/apply">Ride with Fetcha</a>
        </div>
        <div><h2>Support</h2>
          <a href="#/support/customers" onClick={onLegalLink}>Customers</a><a href="#/support/vendors" onClick={onLegalLink}>Vendors</a><a href="#/support/riders" onClick={onLegalLink}>Riders</a>
        </div>
        <div><h2>Privacy</h2>
          <a href="#/privacy/customers" onClick={onLegalLink}>Customers</a><a href="#/privacy/vendors" onClick={onLegalLink}>Vendors</a><a href="#/privacy/riders" onClick={onLegalLink}>Riders</a><a href="#/data-rights" onClick={onLegalLink}>Your data rights</a>
        </div>
        <div><h2>Company</h2>
          <a href="#/terms" onClick={onLegalLink}>Terms of service</a><a href="#/compliance" onClick={onLegalLink}>Trust &amp; compliance</a><a href="mailto:support@freshamade.app">Contact us</a>
        </div>
      </div>
      <div className="lv-footer-bottom"><span>© 2026 Fetcha (Pty) Ltd. Made in South Africa.</span><span>Food, groceries, errands and parcels — close to home.</span></div>
    </div>
  </footer>;
}

function AddressSlip() {
  const addressInput = useRef<HTMLInputElement | null>(null);
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [messageBad, setMessageBad] = useState(false);
  const [selectedAddress, setSelectedAddress] = useState("");
  const [exampleIndex, setExampleIndex] = useState(0);
  const [typedExample, setTypedExample] = useState<string>(examples[0][0]);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let index = 0;
    let character = examples[0][0].length;
    let deleting = true;
    let timer: number;
    const typeNext = () => {
      const current = examples[index][0];
      character += deleting ? -1 : 1;
      setTypedExample(current.slice(0, character));
      if (character <= 0) {
        index = (index + 1) % examples.length;
        setExampleIndex(index);
        deleting = false;
        timer = window.setTimeout(typeNext, 350);
        return;
      }
      if (character === current.length) {
        deleting = true;
        timer = window.setTimeout(typeNext, 1700);
        return;
      }
      timer = window.setTimeout(typeNext, deleting ? 28 : 60);
    };
    timer = window.setTimeout(typeNext, 1700);
    return () => window.clearTimeout(timer);
  }, []);

  function report(text: string, isError = false) {
    setMessage(text);
    setMessageBad(isError);
  }

  function saveAddress(label: string, lat: number, lng: number, currentLocation = false) {
    const location = { lat, lng, label, isCurrentLocation: currentLocation };
    try {
      localStorage.setItem("freshamade-location", JSON.stringify(location));
    } catch (reason) {
      console.error("Could not save your delivery address.", reason);
      report("We couldn’t save that address. Check your browser storage settings and try again.", true);
      setBusy(false);
      return;
    }
    window.dispatchEvent(new CustomEvent("freshmade:location-updated", { detail: location }));
    setSelectedAddress(label);
    setAddress(label);
    report("");
    setBusy(false);
  }

  async function submitAddress(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = address.trim();
    if (query.length < 4) {
      report("Enter your street, suburb or town.", true);
      addressInput.current?.focus();
      return;
    }
    setBusy(true);
    report("Checking your address…");
    try {
      const result = await geocode(query);
      if (!result) {
        report("We couldn’t verify that address. Add your suburb or town and try again.", true);
        addressInput.current?.focus();
        setBusy(false);
        return;
      }
      saveAddress(result.formattedAddress, result.lat, result.lng);
    } catch (reason) {
      console.error("Could not check the landing page address.", reason);
      report("Address lookup is unavailable right now. Please try again, or enter your address in the app.", true);
      setBusy(false);
    }
  }

  async function findCurrentLocation() {
    if (!navigator.geolocation) {
      report("Your browser can’t share your location. Type your address instead.", true);
      return;
    }
    if (!window.isSecureContext) {
      report("Current location requires a secure connection. Type your address instead.", true);
      return;
    }
    setBusy(true);
    report("Finding your location…");
    navigator.geolocation.getCurrentPosition(async (position) => {
      try {
        const { latitude, longitude } = position.coords;
        const result = await reverseGeocode(latitude, longitude);
        if (!result) {
          report("We couldn’t resolve that location to a South African address. Enter your street or suburb instead.", true);
          setBusy(false);
          return;
        }
        saveAddress(result.formattedAddress, result.lat, result.lng, true);
      } catch (reason) {
        console.error("Could not resolve the current location.", reason);
        report("We couldn’t look up that location. Enter your street or suburb instead.", true);
        setBusy(false);
      }
    }, (reason) => {
      report(reason.code === reason.PERMISSION_DENIED
        ? "Location access is blocked. Allow it in your browser settings, or type your address."
        : "We couldn’t get your location. Type your address instead.", true);
      setBusy(false);
    }, { enableHighAccuracy: false, timeout: 12000, maximumAge: 600000 });
  }

  return <div className="lv-slip-wrap">
    <div className="lv-slip">
      <div className="lv-slip-head" aria-hidden="true">fetch slip<span>{examples[exampleIndex][1]}</span></div>
      <form className="lv-slip-body" onSubmit={(event) => void submitAddress(event)} noValidate>
        <div className="lv-fetch-line" aria-hidden="true">
          <span>Fetch</span>          <strong>{typedExample}<i /></strong>
        </div>
        <label className="lv-address-label" htmlFor="lv-address">To</label>
        <div className="lv-address-input"><PinIcon /><input ref={addressInput} id="lv-address" name="address" type="text" autoComplete="street-address" placeholder="Enter your address" value={address} onChange={(event) => {
          setAddress(event.target.value);
          setSelectedAddress("");
          report("");
        }} disabled={busy} /></div>
        <div className="lv-slip-stub">
          <button className="lv-button lv-fetch-button" type="submit" disabled={busy}>{busy ? "Checking…" : "Fetch it"}<span><ArrowIcon /></span></button>
          <button className="lv-location-button" type="button" onClick={() => void findCurrentLocation()} disabled={busy}>Use my current location</button>
          <p className={`lv-address-message${messageBad ? " is-error" : ""}`} role="status" aria-live="polite">{message}</p>
          {selectedAddress && <div className="lv-address-result">
            <span className="lv-address-stamp" aria-hidden="true">got it</span><div><small>Delivering to</small><strong>{selectedAddress}</strong></div>
            <Link className="lv-button" href="/account/sign-in">Create your account to order</Link>
          </div>}
        </div>
      </form>
    </div>
  </div>;
}

function LandingSections() {
  return <>
    <section className="lv-hero">
      <div className="lv-wrap lv-hero-grid">
        <div className="lv-hero-copy">
          <h1>hungry?<br />we&apos;ll fetcha.</h1>
          <p>Food and groceries at your door, fast. Need something picked up or sent? We do that too. Enter your address to see what&apos;s near you.</p>
          <div className="lv-route" aria-hidden="true"><span className="lv-route-line" /><Image className="lv-rider" src="/fetcha-assets/runner-teal.png" alt="" width={320} height={274} /><div className="lv-route-pin"><span>your door</span><PinIcon /></div></div>
        </div>
        <AddressSlip />
        <Image className="lv-hero-ghost" src="/fetcha-assets/runner-teal.png" alt="" width={500} height={428} aria-hidden="true" />
      </div>
    </section>
    <section className="lv-services" id="what">
      <div className="lv-wrap lv-service-grid">
        <article className="lv-service-card is-sun"><h2>food</h2><p>Kotas, burgers, chicken and pizza from places near you.</p></article>
        <article className="lv-service-card is-ink"><h2>shop</h2><p>Groceries, alcohol (18+ only) and household stuff.</p></article>
        <article className="lv-service-card is-mint" id="errands"><h2>errands</h2><p>Not on the app? Send a list. A rider finds it, buys it and delivers it.</p><Link href="/shop-lists/new?kind=errands">Make an errand list <ArrowIcon /></Link></article>
        <article className="lv-service-card is-teal" id="parcels"><h2>parcels</h2><p>Small R30, medium R45, large R70, plus a R6 service fee. Tracked live.</p><Link href="/parcels">Send a parcel <ArrowIcon /></Link></article>
      </div>
    </section>
    <section className="lv-join" id="join">
      <div className="lv-wrap">
        <div className="lv-role-row"><h2>order</h2><p>Food, groceries, errands and parcels. Create your account on the web in minutes, no download needed.</p><Link href="/account/sign-in">Sign up as a customer <ArrowIcon /></Link></div>
        <div className="lv-role-row"><h2>sell</h2><p>Run your menu, orders and payouts. Register your shop on the web, no download needed.</p><Link href="/vendor/login">Sign up as a vendor <ArrowIcon /></Link></div>
        <div className="lv-role-row"><h2>ride</h2><p>Deliver on your schedule. See what a job pays before you accept.</p><Link href="/driver/apply">Get started as a rider <ArrowIcon /></Link></div>
      </div>
    </section>
    <section className="lv-apps" id="apps">
      <div className="lv-wrap lv-apps-grid">
        <div><h2>get fetcha.</h2><p>Create your account on the web, no download needed. Prefer an app? Open Fetcha on your phone and add it to your home screen.</p></div>
        <div className="lv-app-links">{appLinks.map((app) => <Link key={app.title} href={app.href}>{app.title}<span>{app.hint}</span></Link>)}<a className="is-unavailable" href="#apps" aria-disabled="true" onClick={(event) => event.preventDefault()}>iPhone<span>Coming soon</span></a></div>
      </div>
    </section>
    <section className="lv-faq" id="faq">
      <div className="lv-wrap lv-faq-grid"><h2>questions?</h2><div>
        <details><summary>Do I need to download the app?</summary><p>No. Customers and vendors can create an account on the web. The Android apps are optional; riders use the Rider app.</p></details>
        <details><summary>What can I order on Fetcha?</summary><p>Fast food and takeaways, groceries, alcohol (18+ only) and other things from local shops. You can also send an errand or a parcel.</p></details>
        <details><summary>What if it isn&apos;t on the app?</summary><p>Send an errand. Give us your list and a rider goes to find it, buys it and delivers it to you.</p></details>
        <details><summary>Which areas do you serve?</summary><p>We are growing area by area. Enter your address to see what is available nearby.</p></details>
        <details><summary>How can I pay?</summary><p>Pay online, or choose cash or pay-at-collection where the vendor offers it. Card details are handled by our payment provider.</p></details>
      </div></div>
    </section>
  </>;
}

export default function LandingHome({ route }: { route: LandingRoute | null }) {
  const [hideMobileCta, setHideMobileCta] = useState(false);
  const onLegalLink = () => window.scrollTo(0, 0);

  useEffect(() => {
    if (route) {
      setHideMobileCta(true);
      return;
    }
    const observed = [document.getElementById("apps"), document.querySelector(".lv-footer")]
      .filter((element): element is Element => element !== null);
    const visible = new Set<Element>();
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) visible.add(entry.target);
        else visible.delete(entry.target);
      });
      setHideMobileCta(visible.size > 0);
    }, { threshold: 0.2 });
    observed.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [route]);

  return <div className="landing-v2">
    <LandingHeader onLegalLink={onLegalLink} />
    <main className="lv-main">
      {route ? <LandingDocument route={route} /> : <LandingSections />}
    </main>
    <LandingFooter onLegalLink={onLegalLink} />
    {!route && <a className="lv-mobile-cta" href="#apps" hidden={hideMobileCta}>Get started<span>Web or Android</span></a>}
  </div>;
}
