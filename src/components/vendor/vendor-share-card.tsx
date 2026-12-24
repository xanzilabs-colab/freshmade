"use client";

/* eslint-disable @next/next/no-img-element -- Native img markup preserves the prototype card structure and exact export sizing. */
import { useLayoutEffect, useRef, useState } from "react";
import type { RatingDisplay } from "@/lib/vendor-share-rating";

const ASSETS = "/assets/share-cards-assets";

export type ShareCardFormat = "r34" | "r916";

export const SHARE_CARDS = [
  { id: "spot-split", className: "c1", style: "Split diagonal", photo: "Grilled chicken", badge: "w", fallback: "logo-primary.webp", countLabel: "ratings", yellowStar: false, maxNameLines: 2 },
  { id: "spot-burger", className: "c2", style: "Burger and sparks", photo: "Burger", badge: "t", fallback: "logo-white.webp", countLabel: "ratings", yellowStar: false, maxNameLines: 2 },
  { id: "spot-kota", className: "c3", style: "Burger on teal leaf", photo: "Burger", badge: "t", fallback: "logo-white.webp", countLabel: "ratings", yellowStar: false, maxNameLines: 2 },
  { id: "fork-dark", className: "c4", style: "Dark photo poster", photo: "Grilled chicken", badge: "w", fallback: "logo-primary.webp", countLabel: "", yellowStar: false, maxNameLines: 2 },
  { id: "fork-light", className: "c5", style: "Light editorial", photo: "Kota", badge: "t", fallback: "logo-white.webp", countLabel: "reviews", yellowStar: true, maxNameLines: 1 },
  { id: "house-teal", className: "c6", style: "Teal header share", photo: "Street braai malana", badge: "t", fallback: "logo-white.webp", countLabel: "ratings", yellowStar: true, maxNameLines: 2 },
  { id: "house-dark", className: "c7", style: "Dark share card", photo: "Burger and fries", badge: "w", fallback: "logo-primary.webp", countLabel: "ratings", yellowStar: true, maxNameLines: 1 },
] as const;

export type ShareCardDefinition = (typeof SHARE_CARDS)[number];

type Props = {
  card: ShareCardDefinition;
  format: ShareCardFormat;
  vendorName: string;
  logoSrc: string | null;
  rating: RatingDisplay;
  qrDataUrl: string | null;
};

function Star({ yellow }: { yellow: boolean }) {
  return <svg className={yellow ? "y" : undefined} viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 2l3 6.9 7.5.7-5.7 5 1.7 7.4L12 18l-6.5 4 1.7-7.4-5.7-5 7.5-.7z" />
  </svg>;
}

function RatingRow({ rating, label, yellowStar }: { rating: RatingDisplay; label: string; yellowStar: boolean }) {
  if (rating.tier === "new") return <div className="rating"><em>New on Fetcha</em></div>;

  return <div className="rating">
    <Star yellow={yellowStar} />
    <span>{rating.average}</span>
    <s />
    <em>{rating.tier === "few" ? "New on Fetcha" : `(${rating.countLabel}${label ? ` ${label}` : ""})`}</em>
  </div>;
}

function ShopBadge({ name, card, logoSrc }: { name: string; card: ShareCardDefinition; logoSrc: string | null }) {
  const fallbackSrc = `${ASSETS}/${card.fallback}`;
  const [imageSrc, setImageSrc] = useState(logoSrc || fallbackSrc);
  const [usingFallback, setUsingFallback] = useState(!logoSrc);

  useLayoutEffect(() => {
    setImageSrc(logoSrc || fallbackSrc);
    setUsingFallback(!logoSrc);
  }, [fallbackSrc, logoSrc]);

  return <div className={`shop ${card.badge}${usingFallback ? "" : " shop--real-logo"}`}>
    <img
      src={imageSrc}
      alt={`${name} logo`}
      onError={() => {
        if (imageSrc !== fallbackSrc) {
          setImageSrc(fallbackSrc);
          setUsingFallback(true);
        }
      }}
    />
  </div>;
}

function VendorName({ name, maxLines, singleLine }: { name: string; maxLines: number; singleLine: boolean }) {
  const ref = useRef<HTMLHeadingElement>(null);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;

    let disposed = false;
    const fit = () => {
      if (disposed) return;
      element.style.removeProperty("font-size");
      const baseSize = Number.parseFloat(window.getComputedStyle(element).fontSize);
      if (!Number.isFinite(baseSize) || baseSize <= 0) return;

      element.style.display = "block";
      element.style.overflow = "visible";
      element.style.whiteSpace = singleLine ? "nowrap" : "normal";
      element.style.setProperty("-webkit-line-clamp", "unset");

      const lineCount = () => {
        const range = document.createRange();
        range.selectNodeContents(element);
        const lineTops: number[] = [];
        for (const rect of Array.from(range.getClientRects())) {
          if (!lineTops.some((top) => Math.abs(top - rect.top) < 1)) lineTops.push(rect.top);
        }
        return lineTops.length;
      };
      const overflows = () => singleLine
        ? element.scrollWidth > element.clientWidth
        : lineCount() > maxLines;

      for (let step = 0; step <= 6; step += 1) {
        element.style.fontSize = `${baseSize * (1 - step * 0.05)}px`;
        if (!overflows()) break;
      }

      element.style.removeProperty("display");
      element.style.removeProperty("overflow");
      element.style.removeProperty("white-space");
      element.style.removeProperty("-webkit-line-clamp");
    };

    const observer = new ResizeObserver(fit);
    observer.observe(element.closest(".card") ?? element);
    void document.fonts.ready.then(fit);
    fit();
    return () => {
      disposed = true;
      observer.disconnect();
    };
  }, [maxLines, name, singleLine]);

  return <h3 ref={ref} className={`name${singleLine ? " name--single" : ""}`}>{name}</h3>;
}

function ShareChip() {
  return <div className="chip">
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M18 16.1c-.8 0-1.5.3-2 .8l-7-4.1c.1-.3.1-.5.1-.8s0-.5-.1-.8l6.9-4.1c.5.5 1.3.9 2.1.9 1.7 0 3-1.3 3-3s-1.3-3-3-3-3 1.3-3 3c0 .2 0 .5.1.7L8.1 9.8C7.5 9.3 6.8 9 6 9c-1.7 0-3 1.3-3 3s1.3 3 3 3c.8 0 1.5-.3 2.1-.8l7.1 4.2c0 .2-.1.4-.1.6 0 1.6 1.3 2.9 2.9 2.9s2.9-1.3 2.9-2.9-1.2-2.9-2.9-2.9z" />
    </svg>
    Share My Shop
  </div>;
}

function ShareUpIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 15V3m0 0L7.5 7.5M12 3l4.5 4.5M5 12v7a2 2 0 002 2h10a2 2 0 002-2v-7" />
  </svg>;
}

function Spark() {
  return <svg className="spark" viewBox="0 0 90 150" fill="none" stroke="#006060" strokeWidth="15" strokeLinecap="round" aria-hidden="true">
    <path d="M38 10 L82 42" />
    <path d="M8 78 L70 83" />
    <path d="M20 140 L72 114" />
  </svg>;
}

function QrImage({ url, className }: { url: string | null; className?: string }) {
  return url ? <img className={className} src={url} alt="QR code" /> : null;
}

export function ShareCard({ card, format, vendorName, logoSrc, rating, qrDataUrl }: Props) {
  const name = <VendorName name={vendorName} maxLines={card.maxNameLines} singleLine={card.maxNameLines === 1} />;
  const badge = <ShopBadge name={vendorName} card={card} logoSrc={logoSrc} />;
  const ratingRow = <RatingRow rating={rating} label={card.countLabel} yellowStar={card.yellowStar} />;

  let contents;
  switch (card.id) {
    case "spot-split":
      contents = <>
        <img className="bg" src={`${ASSETS}/grilled-chicken.webp`} alt="Grilled chicken" />
        <div className="shade" />
        <div className="dark" />
        <img className="logo" src={`${ASSETS}/logo-primary.png`} alt="Fetcha" />
        <ShareChip />
        {badge}{name}{ratingRow}
        <p className="tag">Flame-grilled. Good Vibes. Great Food.</p>
        <div className="qrbox"><QrImage url={qrDataUrl} /></div>
        <p className="scan">Scan to order from {vendorName} on Fetcha</p>
        <div className="foot"><i /><img src={`${ASSETS}/logo-white.png`} alt="Fetcha" /><i /></div>
      </>;
      break;
    case "spot-burger":
      contents = <>
        <svg className="dark shape" viewBox="0 0 100 100" preserveAspectRatio="none"><path fill="#111" d="M0 38 C 8 30, 22 22, 42 14 C 66 7, 86 2, 100 0 L100 100 L0 100 Z" /></svg>
        <svg className="teal shape" viewBox="0 0 100 100" preserveAspectRatio="none"><path fill="#006060" d="M0 100 C 3 66, 22 28, 52 12 C 74 3, 90 1, 100 0 L100 100 Z" /></svg>
        <img className="logo" src={`${ASSETS}/logo-primary.png`} alt="Fetcha" />
        <ShareChip />
        <img className="burger" src={`${ASSETS}/burger.webp`} alt="Cheeseburger" />
        {badge}{name}{ratingRow}
        <p className="tag">Burgers. Good Vibes. Great Food.</p>
        <div className="qrbox"><QrImage url={qrDataUrl} /></div>
        <Spark />
        <div className="scanrow">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8V5a2 2 0 012-2h3M16 3h3a2 2 0 012 2v3M21 16v3a2 2 0 01-2 2h-3M8 21H5a2 2 0 01-2-2v-3" /></svg>
          <i />
          <p>Scan to order from<b>{vendorName}</b></p>
        </div>
        <div className="foot"><img src={`${ASSETS}/logo-white.png`} alt="Fetcha" /><span>Great food.<br />Delivered.</span></div>
      </>;
      break;
    case "spot-kota":
      contents = <>
        <svg className="dark shape" viewBox="0 0 100 100" preserveAspectRatio="none"><path fill="#111" d="M0 38 C 8 30, 22 22, 42 14 C 66 7, 86 2, 100 0 L100 100 L0 100 Z" /></svg>
        <svg className="blob shape" viewBox="0 0 45 75" preserveAspectRatio="none"><path fill="#006060" d="M33.7 0 L45 0 L45 72 C 30 72, 14 68, 8 62 C 2.5 57, 1 50, 4 44 C 9 35, 14 29, 20 20 C 25 13, 30 6, 33.7 0 Z" /></svg>
        <img className="burger" src={`${ASSETS}/burger.webp`} alt="Cheeseburger" />
        <img className="logo" src={`${ASSETS}/logo-primary.png`} alt="Fetcha" />
        <ShareChip />
        {badge}{name}{ratingRow}
        <p className="tag">Burgers. Good Vibes. Great Food.</p>
        <div className="qrbox"><QrImage url={qrDataUrl} /></div>
        <Spark />
        <p className="scan"><span>Scan to order from</span><b>{vendorName} on <u>Fetcha</u></b></p>
      </>;
      break;
    case "fork-dark":
      contents = <>
        <img className="bg" src={`${ASSETS}/kota-cola.webp`} alt="Grilled chicken" />
        <div className="shade" />
        <img className="logo" src={`${ASSETS}/logo-primary.png`} alt="Fetcha" />
        {ratingRow}
        {badge}{name}
        <p className="cuisine">Grilled chicken &middot; Sides &middot; Good vibes</p>
        <div className="rule" />
        <p className="headline">Great food.<br />Delivered.</p>
        <div className="qrcard"><QrImage url={qrDataUrl} /><b>Scan to order</b><span>Find us on Fetcha</span></div>
        <div className="band" />
        <div className="band-in"><img src={`${ASSETS}/logo-white.png`} alt="Fetcha" /><i /><span>Good food. Right around the corner.</span></div>
      </>;
      break;
    case "fork-light":
      contents = <>
        <img className="photo" src={`${ASSETS}/kota.webp`} alt="Kota" />
        <div className="scrim" />
        <img className="logo" src={`${ASSETS}/logo-white.png`} alt="Fetcha" />
        {badge}{name}
        <p className="cuisine">Kota &middot; Chips &middot; Good vibes</p>
        {ratingRow}
        <div className="hr" />
        <p className="headline">Great food. Delivered.</p>
        <p className="sub">Order now on Fetcha.</p>
        <div className="qrbox"><QrImage url={qrDataUrl} /></div>
        <div className="vr" />
        <p className="scan">Scan to order<span>Find us on Fetcha</span></p>
        <div className="band" />
        <div className="band-in"><img src={`${ASSETS}/logo-white.png`} alt="Fetcha" /><i /><span>Good food. Right around the corner.</span></div>
      </>;
      break;
    case "house-teal":
      contents = <>
        <div className="head" />
        <div className="head2" />
        <img className="mascot" src={`${ASSETS}/mascot-white.png`} alt="Fetcha courier" />
        <img className="malana" src={`${ASSETS}/malana.webp`} alt="South African street braai malana plate" />
        <div className="panel" />
        {badge}{name}{ratingRow}
        <p className="tag">Street braai malana. Delivered.</p>
        <h4 className="check">Check out<br />our restaurant!</h4>
        <p className="sub">Scan the QR code or share our shop.</p>
        <QrImage className="qr" url={qrDataUrl} />
        <div className="btn2"><ShareUpIcon />Share My Shop</div>
      </>;
      break;
    case "house-dark":
      contents = <>
        <img className="photo" src={`${ASSETS}/kota-fries.webp`} alt="Burger and fries" />
        <div className="fade" />
        <img className="logo" src={`${ASSETS}/logo-white.png`} alt="Fetcha" />
        {badge}{name}{ratingRow}
        <div className="hr" />
        <div className="meta"><div><img src={`${ASSETS}/mascot-teal.png`} alt="" />On Fetcha</div></div>
        <div className="qrbox"><QrImage url={qrDataUrl} /></div>
        <p className="share">Share our restaurant</p>
        <p className="share-sub">Scan the QR code or share this card<br />to support our store on Fetcha.</p>
        <div className="corner" />
        <div className="order">Order now on <img src={`${ASSETS}/logo-primary.png`} alt="Fetcha" /></div>
      </>;
      break;
  }

  return <div className={`card ${card.className} ${format}`} data-card-id={card.id}>{contents}</div>;
}
