"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { geocode, reverseGeocode } from "@/lib/maps/tomtom";
import { isIosDevice } from "@/lib/device-platform";
import appConfig from "../../config/fetcha-apps.json";
import { LandingDocument, type LandingRoute } from "./landing-documents";
import "./landing-home.css";

/* Replace this before launch. It is shown in the footer exactly like the HTML reference. */
const COMPANY_NO = "[add registration number]";
const SUPPORT_EMAIL = "support@getfetcha.co.za";

const examples = [
  ["kota and chips", "Food"],
  ["2 L of milk and bread", "Groceries"],
  ["a burger meal for two", "Food"],
  ["ice and a case of cider", "Alcohol, 18+"],
  ["my charger from Thabo", "Errand"],
  ["a box to my sister", "Parcel"],
] as const;

type AppRole = (typeof appConfig.androidApps)[number]["role"];

function getApp(role: AppRole) {
  const app = appConfig.androidApps.find((entry) => entry.role === role);
  if (!app) throw new Error(`Missing app configuration for ${role}`);
  return app;
}

const APPS = {
  customer: getApp("customer"),
  driver: getApp("driver"),
  vendor: getApp("vendor"),
};
const APK = {
  customer: APPS.customer.downloadPath,
  driver: APPS.driver.downloadPath,
  vendor: APPS.vendor.downloadPath,
};
const WEB_URL = {
  customer: `https://${APPS.customer.host}`,
  driver: `https://${APPS.driver.host}`,
  vendor: `https://${APPS.vendor.host}`,
};

function Header({ open, setOpen, onLegalLink }: { open: boolean; setOpen: (value: boolean) => void; onLegalLink: () => void }) {
  const close = () => setOpen(false);
  const legal = () => {
    close();
    onLegalLink();
  };
  return <header>
    <div className="w">
      <a className="logo" href="#/" aria-label="Fetcha home" onClick={close}><i className="runner-mark" aria-hidden="true" /><i className="wm" aria-hidden="true" /></a>
      <button className="bg" id="bg" type="button" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} aria-controls="nav" onClick={() => setOpen(!open)}><i /><i /></button>
      <button className="nav-scrim" type="button" aria-label="Close menu" aria-hidden={!open} tabIndex={open ? 0 : -1} onClick={close} />
      <nav id="nav">
        <a href="#what" onClick={close}>food &amp; shop</a>
        <a href="#errands" onClick={close}>errands</a>
        <a href="#parcels" onClick={close}>parcels</a>
        <a href="#join" onClick={close}>sell or ride</a>
        <a className="btn" href="#apps" onClick={close}>Get started</a>
        <div className="sub">
          <b>Support</b>
          <a href="#/support/customers" onClick={legal}>Customers</a>
          <a href="#/support/vendors" onClick={legal}>Vendors</a>
          <a href="#/support/riders" onClick={legal}>Riders</a>
          <b>Legal</b>
          <a href="#/privacy/customers" onClick={legal}>Privacy</a>
          <a href="#/terms" onClick={legal}>Terms</a>
          <a href="#/data-rights" onClick={legal}>Your data rights</a>
          <a href="#/compliance" onClick={legal}>Trust &amp; compliance</a>
        </div>
      </nav>
    </div>
  </header>;
}

function Footer({ onLegalLink, isIos, orderAppEnabled }: { onLegalLink: () => void; isIos: boolean; orderAppEnabled: boolean }) {
  return <footer>
    <div className="w">
      <div className="ft">
        <div>
          <a className="logo" href="#/" aria-label="Fetcha home"><i className="runner-mark" aria-hidden="true" /><i className="wm" aria-hidden="true" /></a>
          <p className="tag">Whatever it is, we&apos;ll fetcha.</p>
        </div>
        <div>
          <h4>Get started</h4>
          {orderAppEnabled && <a href={`${WEB_URL.customer}/account/sign-up`}>Customer sign up (web)</a>}
          <a href={`${WEB_URL.vendor}/vendor/login`}>Vendor sign up (web)</a>
          <a href={`${WEB_URL.driver}/driver/apply`}>Driver application (web)</a>
          {orderAppEnabled && !isIos && <a href={APK.customer} download>Customer app</a>}
          {!isIos && <a href={APK.vendor} download>Vendor app</a>}
          {!isIos && <a href={APK.driver} download>Driver app</a>}
          {orderAppEnabled && <a href="#apps">iPhone, coming soon</a>}
        </div>
        <div>
          <h4>Support</h4>
          <a href="#/support/customers" onClick={onLegalLink}>Customers</a>
          <a href="#/support/vendors" onClick={onLegalLink}>Vendors</a>
          <a href="#/support/riders" onClick={onLegalLink}>Riders</a>
        </div>
        <div>
          <h4>Privacy</h4>
          <a href="#/privacy/customers" onClick={onLegalLink}>Customers</a>
          <a href="#/privacy/vendors" onClick={onLegalLink}>Vendors</a>
          <a href="#/privacy/riders" onClick={onLegalLink}>Riders</a>
          <a href="#/data-rights" onClick={onLegalLink}>Your data rights</a>
        </div>
        <div>
          <h4>Company</h4>
          <a href="#/terms" onClick={onLegalLink}>Terms of service</a>
          <a href="#/compliance" onClick={onLegalLink}>Trust &amp; compliance</a>
          <a href={`mailto:${SUPPORT_EMAIL}`}>Contact us</a>
        </div>
      </div>
      <div className="fb"><span>© 2026 Fetcha (Pty) Ltd. Made in South Africa.</span><span>Registered in South Africa · Company no. {COMPANY_NO}</span></div>
    </div>
  </footer>;
}

function Hero({ orderAppEnabled }: { orderAppEnabled: boolean }) {
  const input = useRef<HTMLInputElement | null>(null);
  const routeEl = useRef<HTMLDivElement | null>(null);
  const typed = useRef<HTMLSpanElement | null>(null);
  const tag = useRef<HTMLSpanElement | null>(null);
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [bad, setBad] = useState(false);
  const [result, setResult] = useState("");

  /* the slip types out what Fetcha brings */
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let n = 0;
    let c = examples[0][0].length;
    let deleting = true;
    let timer = 0;
    const tick = () => {
      const word: string = examples[n][0];
      if (!deleting) {
        c += 1;
        if (typed.current) typed.current.textContent = word.slice(0, c);
        if (c === word.length) {
          deleting = true;
          timer = window.setTimeout(tick, 1700);
          return;
        }
        timer = window.setTimeout(tick, 60);
        return;
      }
      c -= 1;
      if (typed.current) typed.current.textContent = word.slice(0, c);
      if (c <= 0) {
        deleting = false;
        n = (n + 1) % examples.length;
        if (tag.current) tag.current.textContent = examples[n][1];
        timer = window.setTimeout(tick, 350);
        return;
      }
      timer = window.setTimeout(tick, 28);
    };
    timer = window.setTimeout(tick, 2200);
    return () => window.clearTimeout(timer);
  }, []);

  /* remember the last address */
  useEffect(() => {
    try {
      const saved = localStorage.getItem("freshamade-location");
      if (saved) {
        const label = (JSON.parse(saved) as { label?: string }).label;
        if (label) setAddress(label);
      }
    } catch {
      /* storage unavailable */
    }
  }, []);

  function say(text: string, isBad = false) {
    setMessage(text);
    setBad(isBad);
  }

  function resetRun() {
    setResult("");
    routeEl.current?.classList.remove("on", "go");
  }

  /* the run: rider sprints along the route to your door */
  function run() {
    return new Promise<void>((done) => {
      resetRun();
      const route = routeEl.current;
      if (!route) return done();
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        route.classList.add("on");
        return done();
      }
      void route.offsetWidth;
      route.classList.add("on", "go");
      window.setTimeout(() => {
        route.classList.remove("go");
        done();
      }, 1900);
    });
  }

  async function reveal(label: string, lat: number, lng: number, isCurrentLocation: boolean) {
    const location = { lat, lng, label, isCurrentLocation };
    try {
      localStorage.setItem("freshamade-location", JSON.stringify(location));
    } catch (reason) {
      console.error("Could not save your delivery address.", reason);
      say("We couldn’t save that address. Check your browser storage settings and try again.", true);
      setBusy(false);
      return;
    }
    window.dispatchEvent(new CustomEvent("freshmade:location-updated", { detail: location }));
    setAddress(label);
    say("");
    await run();
    setResult(label);
    setBusy(false);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = address.trim();
    resetRun();
    if (query.length < 4) {
      say("Enter your street, suburb or town.", true);
      input.current?.focus();
      return;
    }
    say("Checking your address…");
    setBusy(true);
    try {
      const found = await geocode(query);
      if (!found) {
        say("We couldn't find that address. Add your suburb or town and try again.", true);
        input.current?.focus();
        setBusy(false);
        return;
      }
      await reveal(found.formattedAddress, found.lat, found.lng, false);
    } catch (reason) {
      console.error("Could not check the landing page address.", reason);
      say("Address lookup is unavailable right now. Please try again, or enter your address in the app.", true);
      setBusy(false);
    }
  }

  function findCurrentLocation() {
    if (!navigator.geolocation) {
      say("Your browser can't share your location. Type your address instead.", true);
      return;
    }
    if (!window.isSecureContext) {
      say("Location only works on a secure (https) page. Open the live site, or type your address.", true);
      return;
    }
    say("Finding you…");
    setBusy(true);
    resetRun();

    const state = { best: null as GeolocationPosition | null, done: false, watch: null as number | null, timer: 0 };
    const stop = () => {
      state.done = true;
      window.clearTimeout(state.timer);
      if (state.watch !== null) navigator.geolocation.clearWatch(state.watch);
    };

    /* last resort: the device refused to give a position, so use the approximate area from the connection */
    const approximate = async (why: string) => {
      try {
        const response = await fetch("https://ipwho.is/");
        const data = (await response.json()) as { success?: boolean; latitude?: number; longitude?: number };
        if (data && data.success !== false && typeof data.latitude === "number" && typeof data.longitude === "number") {
          const found = await reverseGeocode(data.latitude, data.longitude);
          if (found) {
            await reveal(found.formattedAddress, found.lat, found.lng, false);
            say(`Your device would not share its exact location (${why}), so this is only your approximate area. Add your street to the address.`, true);
            return;
          }
        }
      } catch {
        /* fall through */
      }
      setBusy(false);
      say(`We couldn't get your location (${why}). Type your address instead.`, true);
    };

    const fail = (error?: GeolocationPositionError) => {
      stop();
      if (error && error.code === 1) {
        setBusy(false);
        say("Location is blocked. Click the lock icon next to the web address, allow Location, then try again. Or type your address.", true);
      } else {
        void approximate((error && error.message) || "no position");
      }
    };

    const finish = async () => {
      if (state.done) return;
      stop();
      const best = state.best;
      if (!best) return approximate("no position");
      const accuracy = Math.round(best.coords.accuracy);
      say(`Found you (within about ${accuracy} m). Getting the address…`);
      try {
        const found = await reverseGeocode(best.coords.latitude, best.coords.longitude);
        if (!found) {
          say("We couldn't resolve that location to a South African address. Enter your street or suburb instead.", true);
          setBusy(false);
          return;
        }
        await reveal(found.formattedAddress, found.lat, found.lng, true);
        if (accuracy > 100) say(`Your device only gave an approximate spot (about ${accuracy} m). Check the address and edit it if it is off.`, true);
      } catch (reason) {
        console.error("Could not resolve the current location.", reason);
        say("We couldn't look up that location. Enter your street or suburb instead.", true);
        setBusy(false);
      }
    };

    const take = (position: GeolocationPosition) => {
      if (state.done) return;
      if (!state.best || position.coords.accuracy < state.best.coords.accuracy) state.best = position;
      say(`Locating you… accuracy about ${Math.round(state.best.coords.accuracy)} m`);
      if (position.coords.accuracy <= 30) void finish();
    };

    /* step 1: a normal fix (works on wifi/IP, no GPS needed). step 2: listen a few seconds for a better one */
    navigator.geolocation.getCurrentPosition(
      (position) => {
        state.best = position;
        state.timer = window.setTimeout(() => void finish(), 8000);
        state.watch = navigator.geolocation.watchPosition(take, () => {
          if (!state.done) void finish();
        }, { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 });
      },
      (error) => fail(error),
      { enableHighAccuracy: false, timeout: 12000, maximumAge: 600000 },
    );
  }

  return <section className="hero">
    <div className="w">
      <i className="ghost" aria-hidden="true" />
      <div>
        <h1 className="d">hungry?<br />we&apos;ll fetcha.</h1>
        <p className="sub">Food and groceries at your door, fast. Need something picked up or sent? We do that too. Enter your address to see what&apos;s near you.</p>
        <div className="route" ref={routeEl} aria-hidden="true">
          <i className="rl" /><i className="rider" />
          <div className="pin"><span>your door</span><svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z" /></svg></div>
        </div>
      </div>
      <div className="slipw">
        <div className="slip">
          <div className="sh" aria-hidden="true">fetch slip<span ref={tag}>Food</span></div>
          <form className="addr" onSubmit={(event) => void submit(event)} noValidate>
            <div className="ln f" aria-hidden="true"><span className="k">Fetch</span><span className="it"><span ref={typed}>kota and chips</span><i className="car" /></span></div>
            <div className="ln">
              <label className="k" htmlFor="fl-address">To</label>
              <input ref={input} id="fl-address" name="address" type="text" autoComplete="street-address" placeholder="Enter your address" enterKeyHint="search" value={address} disabled={busy} onChange={(event) => {
                setAddress(event.target.value);
                resetRun();
                say("");
              }} />
            </div>
            <div className="stub">
              <button className="btn go" type="submit" disabled={busy}>Fetch it</button>
              <button className="loc" type="button" disabled={busy} onClick={findCurrentLocation}>Use my current location</button>
              <p className="msg" role="status" aria-live="polite" data-bad={bad ? "1" : ""}>{message}</p>
              <div className="res" hidden={!result}>
                <div className="stamp" aria-hidden="true">got it</div>
                <div><small>Delivering to</small><strong>{result}</strong></div>
                {orderAppEnabled
                  ? <a className="btn" href={`${WEB_URL.customer}/account/sign-up`}>Create your account to order</a>
                  : <p role="status">Customer ordering is temporarily unavailable.</p>}
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  </section>;
}

function Sections({ isIos, orderAppEnabled }: { isIos: boolean; orderAppEnabled: boolean }) {
  return <>
    <Hero orderAppEnabled={orderAppEnabled} />
    <section className="sec" id="what">
      <div className="w">
        <div className="fetch">
          <div className="t f"><h2 className="d">food</h2><p>Kotas, burgers, chicken and pizza from places near you.</p></div>
          <div className="t s"><h2 className="d">shop</h2><p>Groceries, alcohol (18+ only) and household stuff.</p></div>
          <div className="t e" id="errands"><h2 className="d">errands</h2><p>Not on the app? Send a list. A rider finds it, buys it and delivers it.</p></div>
          <div className="t p" id="parcels"><h2 className="d">parcels</h2><p>Small R30, medium R45, large R70, plus a R6 service fee. Tracked live.</p></div>
        </div>
      </div>
    </section>
    <section className="sec" id="join" style={{ paddingTop: 0 }}>
      <div className="w">
        <div className="row"><h2 className="d">order</h2><p>{orderAppEnabled
          ? "Food, groceries, errands and parcels. Create your account on the web in minutes, no download needed."
          : "Customer ordering is temporarily unavailable."}</p>{orderAppEnabled && <a className="go" href={`${WEB_URL.customer}/account/sign-up`}>Sign up as a customer</a>}</div>
        <div className="row"><h2 className="d">sell</h2><p>Run your menu, orders and payouts. Register your shop on the web, no download needed.</p><a className="go" href={`${WEB_URL.vendor}/vendor/login`}>Sign up as a vendor</a></div>
        <div className="row"><h2 className="d">ride</h2><p>Deliver on your schedule. See what a job pays before you accept.</p><a className="go" href={`${WEB_URL.driver}/driver/apply`}>Apply as a driver</a></div>
      </div>
    </section>
    <section className="sec ap" id="apps">
      <div className="w">
        <div>
          <h2 className="d">get fetcha.</h2>
          <p className="lede">{orderAppEnabled
            ? "Create your account on the web, no download needed. Prefer an app? Android is ready now, iPhone coming soon."
            : "Customer ordering is temporarily unavailable. Vendor and driver sign-ups are still open."}</p>
        </div>
        <div className="apps">
          {orderAppEnabled && <a href={`${WEB_URL.customer}/account/sign-up`}>Customer account<span>Sign up on web</span></a>}
          <a href={`${WEB_URL.vendor}/vendor/login`}>Vendor account<span>Sign up on web</span></a>
          <a href={`${WEB_URL.driver}/driver/apply`}>Driver application<span>Apply on web</span></a>
          {isIos ? (
            <>
              {orderAppEnabled && <a className="off" href="#apps" aria-disabled="true">Customer app<span>iPhone · Coming soon</span></a>}
              <a className="off" href="#apps" aria-disabled="true">Vendor app<span>iPhone · Coming soon</span></a>
              <a className="off" href="#apps" aria-disabled="true">Driver app<span>iPhone · Coming soon</span></a>
            </>
          ) : (
            <>
              {orderAppEnabled && <a href={APK.customer} download>Customer app<span>Download Android app</span></a>}
              <a href={APK.vendor} download>Vendor app<span>Download Android app</span></a>
              <a href={APK.driver} download>Driver app<span>Download Android app</span></a>
            </>
          )}
          {orderAppEnabled && !isIos && <a className="off" href="#apps" aria-disabled="true">iPhone<span>Coming soon</span></a>}
        </div>
      </div>
    </section>
    <section className="sec fq" id="faq">
      <div className="w">
        <h2 className="d">questions?</h2>
        <div>
          <details><summary>Do I need to download the app?</summary><p>{orderAppEnabled
            ? <>No. Customers can create an account at <a href={`${WEB_URL.customer}/account/sign-up`}><b>our web account page</b></a> and vendors can register at <a href={`${WEB_URL.vendor}/vendor/login`}><b>our vendor page</b></a>. The Android apps are optional, and drivers can apply on the <a href={`${WEB_URL.driver}/driver/apply`}><b>driver website</b></a>.</>
            : <>Customer account sign-ups are temporarily unavailable. Vendors can register at <a href={`${WEB_URL.vendor}/vendor/login`}><b>our vendor page</b></a>, and drivers can apply on the <a href={`${WEB_URL.driver}/driver/apply`}><b>driver website</b></a>.</>}</p></details>
          <details><summary>What can I order on Fetcha?</summary><p>Fast food and takeaways, groceries, alcohol (18+ only) and other things from local shops. You can also send an errand or a parcel.</p></details>
          <details><summary>What if it isn&apos;t on the app?</summary><p>Send an errand. Give us your list and a rider goes to find it, buys it and delivers it to you.</p></details>
          <details><summary>Which areas do you serve?</summary><p>We are growing area by area. Enter your address in the app to see what is available near you.</p></details>
          <details><summary>How can I pay?</summary><p>Pay online, or choose cash or pay-at-collection where the vendor offers it. Card details are handled by our payment provider.</p></details>
        </div>
      </div>
    </section>
  </>;
}

export default function LandingHome({ route, orderAppEnabled }: { route: LandingRoute | null; orderAppEnabled: boolean }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [hideCta, setHideCta] = useState(false);
  const [isIos, setIsIos] = useState(false);
  const onLegalLink = () => window.scrollTo(0, 0);

  useEffect(() => {
    setIsIos(isIosDevice());
  }, []);

  useEffect(() => {
    document.body.style.overflow = menuOpen ? "hidden" : "";
    if (!menuOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [menuOpen]);

  useEffect(() => {
    if (route) {
      setHideCta(true);
      return;
    }
    const targets = [document.getElementById("apps"), document.querySelector(".fl footer")].filter((element): element is Element => element !== null);
    const visible = new Set<Element>();
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) visible.add(entry.target);
        else visible.delete(entry.target);
      });
      setHideCta(visible.size > 0);
    }, { threshold: 0.3 });
    targets.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [route]);

  return <div className={`fl${menuOpen ? " mo" : ""}`}>
    <Header open={menuOpen} setOpen={setMenuOpen} onLegalLink={onLegalLink} />
    <main id="app">{route ? <LandingDocument route={route} /> : <Sections isIos={isIos} orderAppEnabled={orderAppEnabled} />}</main>
    <Footer onLegalLink={onLegalLink} isIos={isIos} orderAppEnabled={orderAppEnabled} />
    {!route && <a className={`mb${hideCta ? " off" : ""}`} href="#apps">Get started<span>Web or Android</span></a>}
  </div>;
}