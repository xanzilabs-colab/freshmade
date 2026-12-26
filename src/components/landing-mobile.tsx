"use client";

import Image from "next/image";
import { useEffect, useState, type CSSProperties } from "react";
import appConfig from "../../config/fetcha-apps.json";
import { isIosDevice } from "@/lib/device-platform";

type Props = { img: Record<string, string> };

type MenuItemStyle = CSSProperties & { "--i": number };

type AppRole = (typeof appConfig.androidApps)[number]["role"];

function getAppDownloadPath(role: AppRole) {
  const app = appConfig.androidApps.find((entry) => entry.role === role);
  if (!app) throw new Error(`Missing app configuration for ${role}`);
  return app.downloadPath;
}

const APK = {
  customer: getAppDownloadPath("customer"),
  driver: getAppDownloadPath("driver"),
  vendor: getAppDownloadPath("vendor"),
};

function menuItemStyle(index: number): MenuItemStyle {
  return { "--i": index };
}

export function MobileLandingHeader() {
  return (
    <>
      <header className="mhead" id="mHead">
        <a className="brand" href="#/" aria-label="Fetcha home">
          <Image src="/fetcha-assets/logo-primary.png" alt="Fetcha" width={2314} height={584} priority />
        </a>
        <button className="burger" id="mBtn" type="button" aria-label="Open menu" aria-expanded="false" aria-controls="mMenu">
          <i /><i /><i />
        </button>
      </header>

      <div className="mmenu" id="mMenu" aria-hidden="true">
        <div className="mscrim" id="mScrim" />
        <aside className="mpanel" role="dialog" aria-modal="true" aria-label="Mobile navigation">
          <div className="mmenu-top">
            <a className="brand" href="#/" aria-label="Fetcha home">
              <Image src="/fetcha-assets/logo-primary.png" alt="Fetcha" width={2314} height={584} />
            </a>
            <button className="mclose" id="mClose" type="button" aria-label="Close menu"><i /><i /></button>
          </div>
          <nav aria-label="Mobile navigation">
            <a href="#m-market" style={menuItemStyle(0)}>The neighbourhood</a>
            <a href="#m-how" style={menuItemStyle(1)}>How it works</a>
            <a href="#m-story" style={menuItemStyle(2)}>Our story</a>
            <a href="#m-download" style={menuItemStyle(3)}>Get the app</a>
          </nav>
          <div className="msub">
            <h4>Support</h4>
            <a href="#/support/customers" style={menuItemStyle(4)}>Customers</a>
            <a href="#/support/vendors" style={menuItemStyle(5)}>Vendors</a>
            <a href="#/support/riders" style={menuItemStyle(6)}>Drivers</a>
            <h4>Legal</h4>
            <a href="#/privacy/customers" style={menuItemStyle(7)}>Privacy notices</a>
            <a href="#/terms" style={menuItemStyle(8)}>Terms of service</a>
            <a href="#/data-rights" style={menuItemStyle(9)}>Your data rights</a>
            <a href="#/compliance" style={menuItemStyle(10)}>Trust &amp; compliance</a>
          </div>
          <a className="m-btn" href="#m-download">Get the app</a>
          <small>Made in South Africa.</small>
        </aside>
      </div>
    </>
  );
}

export default function MobileLanding({ img }: Props) {
  const [isIos, setIsIos] = useState(false);

  useEffect(() => {
    setIsIos(isIosDevice());
  }, []);

  return (
    <div className="mv">
      {/* HERO */}
      <section className="m-hero">
        <div className="m-hero-h"><h1>Good food<br /><span>lives<br />closer.</span></h1></div>
        <div className="m-photo">
          <div className="m-pimg"><img src={img.hero} alt="A smiling South African street-food vendor holding a board of boerewors, kotas and hot dogs" style={{ objectPosition: "50% 76%" }} /></div>
          <div className="m-sticker">Made with a little love<small>Always local</small></div>
        </div>
        <div className="m-hero-c">
          <p>Meet the home cooks, independent bakers and local growers making your neighbourhood taste better.</p>
          <a className="m-btn" href="#m-market">Explore your neighbourhood</a>
          <div className="m-steps">
            <div><b>1</b>Find your people</div>
            <div><b>2</b>Order something lovely</div>
            <div><b>3</b>Keep it local</div>
          </div>
        </div>
      </section>

      {/* NEIGHBOURHOOD */}
      <section className="m-sec m-nb" id="m-market">
        <div className="m-pad m-nb-head">
          <h2 className="m-h2">Your next favourite is around the corner.</h2>
          <span className="m-count">1/3</span>
        </div>
        <p className="m-pad m-lede">A pot of Sunday stew or a box of still-warm pastries. Swipe through what your neighbours are making.</p>
        <div className="m-snap">
          <a className="m-slide" href="#m-download">
            <img src={img.kitchen} alt="A vendor serving pap and mince into a bunny chow at a food market" style={{ objectPosition: "50% 35%" }} loading="lazy" />
            <div><small>Home kitchens</small><h3>Comfort food. Made from the heart.</h3><p>Proper plates, generous portions and recipes worth sharing.</p><span>Find home cooks</span></div>
          </a>
          <a className="m-slide" href="#m-download">
            <img src={img.bakery} alt="A loaded kota: bread stuffed with chips, egg, cheese, polony and sausage" style={{ objectPosition: "50% 45%" }} loading="lazy" />
            <div><small>Independent bakers</small><h3>A little something freshly baked.</h3><p>Small batches. Big weekend energy.</p><span>Discover the bakers</span></div>
          </a>
          <a className="m-slide" href="#m-download">
            <img src={img.grow} alt="Vendors and shoppers at a busy fresh produce market" style={{ objectPosition: "50% 50%" }} loading="lazy" />
            <div><small>Local growers</small><h3>Good things grow close to home.</h3><p>Seasonal produce, grown with care.</p><span>Meet the growers</span></div>
          </a>
        </div>
        <div className="m-prog"><i className="on" /><i /><i /></div>
        <p className="m-pad m-note">Example listings shown for illustration.</p>
      </section>

      {/* STORY */}
      <section className="m-sec m-story" id="m-story">
        <div className="m-pad">
          <h2 className="m-h2">There&apos;s more to your neighbourhood <span>than you know.</span></h2>
          <p>Behind the gate down the road, someone is making the best ginger biscuits you&apos;ve ever tasted. Around the corner, a home cook is turning a family recipe into a little business. Somewhere nearby, a grower has just picked this week&apos;s harvest.</p>
          <p>But finding these people, and making a living from what they make, hasn&apos;t always been easy. Fetcha brings the neighbourhood to one place: a simpler way to discover, order, sell and deliver the good things being made around you.</p>
        </div>
        <div className="m-sign">Good food. Good neighbours. That&apos;s the whole idea.</div>
      </section>

      {/* ROLES */}
      <section className="m-sec m-roles" id="m-join" data-r="0">
        <div className="m-pad">
          <h2 className="m-h2">One neighbourhood. Three ways in.</h2>
          <p className="m-lede">Hungry, making something wonderful, or out and about? Pick your seat.</p>
        </div>
        <div className="m-tabs" role="tablist">
          <button className="m-tab" role="tab" data-i="0" aria-selected="true">Eat</button>
          <button className="m-tab" role="tab" data-i="1" aria-selected="false">Sell</button>
          <button className="m-tab" role="tab" data-i="2" aria-selected="false">Ride</button>
        </div>
        <div className="m-panel" role="tabpanel">
          <span className="m-ghost">Yum</span><small>For the hungry</small>
          <h3>Find your next favourite.</h3>
          <p>Discover home-cooked meals, fresh bakes and local produce. Order for delivery or collect nearby.</p>
          <a className="m-btn" href="#m-download">I&apos;m here to eat</a>
        </div>
        <div className="m-panel" role="tabpanel" hidden>
          <span className="m-ghost">Fresh</span><small>For the makers</small>
          <h3>Put your good food out there.</h3>
          <p>Give your kitchen or small food business a place to shine. Manage orders, your menu and payouts from your phone.</p>
          <a className="m-btn" href="#m-download">I&apos;m here to sell</a>
        </div>
        <div className="m-panel" role="tabpanel" hidden>
          <span className="m-ghost">Go!</span><small>For the movers</small>
          <h3>Make a little move. Earn along the way.</h3>
          <p>Deliver local orders on your own schedule. See the job and earnings before you accept.</p>
          <a className="m-btn" href="#m-download">I&apos;m here to ride</a>
        </div>
      </section>

      {/* HOW */}
      <section className="m-sec m-how" id="m-how">
        <div className="m-pad">
          <h2 className="m-h2">Good things happen locally.</h2>
          <div className="m-how-list">
            <div className="m-step"><b>1</b><div><small>Discover</small><h3>See what&apos;s cooking.</h3><p>Browse nearby home kitchens, bakeries and growers. Find something that feels like you.</p></div></div>
            <div className="m-step"><b>2</b><div><small>Order</small><h3>Make it yours.</h3><p>Choose delivery or collection, place your order and pay using the available options.</p></div></div>
            <div className="m-step"><b>3</b><div><small>Enjoy</small><h3>Good food, good feeling.</h3><p>Follow your order and confirm handover with a simple code. Then tuck in.</p></div></div>
          </div>
        </div>
      </section>

      {/* DOWNLOAD */}
      <section className="m-dl" id="m-download">
        <div className="m-dl-body">
          <h2>Come hungry. Leave happy.</h2>
          <p>Find the good food being made around you. Fetcha is on Android now, with iPhone coming soon.</p>
          <div className="m-apps">
            {isIos ? (
              <>
                <a className="off" href="#m-download" aria-disabled="true">Customer app<span>iPhone · Coming soon</span></a>
                <a className="off" href="#m-download" aria-disabled="true">Vendor app<span>iPhone · Coming soon</span></a>
                <a className="off" href="#m-download" aria-disabled="true">Driver app<span>iPhone · Coming soon</span></a>
              </>
            ) : (
              <>
                <a href={APK.customer} download>Customer app<span>Download Android app</span></a>
                <a href={APK.vendor} download>Vendor app<span>Download Android app</span></a>
                <a href={APK.driver} download>Driver app<span>Download Android app</span></a>
                <a className="off" href="#m-download">iPhone<span>Coming soon</span></a>
              </>
            )}
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section className="m-sec m-faq">
        <div className="m-pad">
          <h2 className="m-h2">Before you dig in.</h2>
          <div className="m-faq-list">
            <details><summary>Is Fetcha only for restaurants?</summary><p>Not at all. Fetcha is built for home kitchens, small bakeries, market stalls and growers, as well as established food businesses.</p></details>
            <details><summary>Which areas do you serve?</summary><p>We&apos;re launching neighbourhood by neighbourhood. Open the app and enter your suburb to see who&apos;s cooking near you.</p></details>
            <details><summary>How can I pay?</summary><p>Pay online, or choose cash or pay-at-collection where the vendor offers it. Full card details are handled by the payment provider.</p></details>
            <details><summary>How do vendors get paid?</summary><p>Completed online orders are added to the vendor wallet. Vendors can request a payout to their verified bank account; payouts are processed in 1–2 business days.</p></details>
            <details><summary>Is my data safe?</summary><p>Fetcha is designed with South Africa&apos;s Protection of Personal Information Act (POPIA) in mind. See the privacy notices and data-rights information for details.</p></details>
          </div>
        </div>
      </section>
    </div>
  );
}