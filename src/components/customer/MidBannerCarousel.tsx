"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";
import { useSelectedDeliveryLocation } from "@/hooks/useSelectedDeliveryLocation";
import { adCampaignHref, trackAdCampaignClick } from "@/lib/ad-campaign-destination";
import { MAX_AD_CAMPAIGNS_PER_PLACEMENT } from "@/lib/ad-templates";
import { derivePromoBadge, derivePromoCode, type PromoBadge } from "@/lib/promotion-badge";

/* ------------------------------------------------------------------ */
/* PLATFORM SLIDE: always shown, always last. Edit the copy / route here. */
/* ------------------------------------------------------------------ */
const PARCEL_HREF = "/parcel"; // TODO: point this at your parcel page route
const PARCEL = {
  eyebrow: "Fetcha Parcel",
  headline: "Need it across town?",
  sub: "Send keys, documents or a package with a Fetcha rider.",
  cta: "Send a parcel",
};

type MidCampaign = {
  id: string;
  headline: string | null;
  subtext: string | null;
  cta_label: string;
  image_url: string | null;
  target_type: "store" | "menu_item";
  target_item_id: string | null;
  vendors?: { slug?: string; business_name?: string; is_open?: boolean; next_open_at?: string | null }
    | { slug?: string; business_name?: string; is_open?: boolean; next_open_at?: string | null }[];
};

type MidSlide = {
  id: string;
  kind: "ad" | "parcel";
  eyebrow: string;
  headline: string;
  words: string[];
  size: "lg" | "md";
  sub: string;
  cta: string;
  href: string;
  adCampaignId?: string;
  imageUrl: string | null;
  badge: PromoBadge | null;
  code: string | null;
};

const VARIANTS = 5; // 0 teal · 1 yellow · 2 cream · 3 deep teal gingham · 4 mint (same family as the hero cards)
const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

function variantFor(index: number, count: number) {
  const v = index % VARIANTS;
  return count > VARIANTS && index === count - 1 && v === 0 ? 2 : v;
}

function toAdSlide(campaign: MidCampaign): MidSlide {
  const vendor = Array.isArray(campaign.vendors) ? campaign.vendors[0] : campaign.vendors;
  const headline = campaign.headline || vendor?.business_name || "Featured local shop";
  const closed = vendor?.is_open === false
    ? vendor.next_open_at
      ? `Closed · Opens at ${new Date(vendor.next_open_at).toLocaleTimeString("en-ZA", { hour: "numeric", minute: "2-digit", timeZone: "Africa/Johannesburg" })}`
      : "Closed · Browse the menu"
    : null;
  const sub = closed ?? campaign.subtext ?? "";
  return {
    id: `ad-${campaign.id}`,
    kind: "ad",
    eyebrow: "Sponsored",
    headline,
    words: headline.split(/\s+/).filter(Boolean),
    size: headline.length > 22 ? "md" : "lg",
    sub,
    cta: campaign.cta_label || "View deal",
    href: adCampaignHref(campaign),
    adCampaignId: campaign.id,
    imageUrl: campaign.image_url,
    badge: derivePromoBadge(headline, campaign.subtext),
    code: derivePromoCode(`${headline} ${campaign.subtext ?? ""}`),
  };
}

const PARCEL_SLIDE: MidSlide = {
  id: "platform-parcel",
  kind: "parcel",
  eyebrow: PARCEL.eyebrow,
  headline: PARCEL.headline,
  words: PARCEL.headline.split(/\s+/),
  size: "lg",
  sub: PARCEL.sub,
  cta: PARCEL.cta,
  href: PARCEL_HREF,
  imageUrl: null,
  badge: null,
  code: null,
};

/* ---------- brand illustrations (inline, no assets needed) ---------- */
function ParcelArt() {
  return <svg viewBox="0 0 160 130" aria-hidden="true">
    <path d="M24 50 56 28h96l-32 22z" fill="#FFD87A" />
    <path d="M120 50 152 28v70l-32 22z" fill="#E5A82E" />
    <path d="M24 50h96v70H24z" fill="#FFC149" />
    <path d="M64 50h16v70H64z" fill="#F7F1E6" />
    <path d="M64 50h16l32-22H96z" fill="#E5C382" />
    <circle cx="42" cy="88" r="4" fill="#004F50" />
    <circle cx="102" cy="88" r="4" fill="#004F50" />
    <path d="M52 102q22 14 44 0" fill="none" stroke="#004F50" strokeWidth="4" strokeLinecap="round" />
  </svg>;
}

function BagArt() {
  return <svg viewBox="0 0 120 150" aria-hidden="true">
    <g transform="rotate(6 60 95)">
      <path d="M46 36c-6-8 6-12 0-20M66 38c-6-8 6-12 0-20M86 36c-6-8 6-12 0-20" fill="none" stroke="#F7F1E6" strokeWidth="4" strokeLinecap="round" opacity=".75" />
      <path d="M14 46h92l-6 98H20z" fill="#FFC149" />
      <path d="M14 46h92l-1.2 18H15.2z" fill="#F7F1E6" />
      <path d="M88 64l-3 80" stroke="#E5C382" strokeWidth="5" />
      <circle cx="44" cy="97" r="4" fill="#004F50" /><circle cx="68" cy="97" r="4" fill="#004F50" />
      <path d="M46 110q11 11 22 0" fill="none" stroke="#004F50" strokeWidth="4" strokeLinecap="round" />
    </g>
  </svg>;
}

const TagIcon = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 5 5 19" /><circle cx="7" cy="7" r="2.3" /><circle cx="17" cy="17" r="2.3" /></svg>;
const BoxIcon = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m3.5 7.5 8.5-4.5 8.5 4.5v9L12 21l-8.5-4.5z" /><path d="m3.5 7.5 8.5 4.5 8.5-4.5M12 12v9" /></svg>;
const BagIcon = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 8h12l1.2 11a1 1 0 0 1-1 1.1H5.8a1 1 0 0 1-1-1.1L6 8Z" /><path d="M9 8V6.5a3 3 0 0 1 6 0V8" /></svg>;

export function MidBannerCarousel() {
  const selectedLocation = useSelectedDeliveryLocation();
  const selectedLat = selectedLocation?.lat;
  const selectedLng = selectedLocation?.lng;
  const [campaigns, setCampaigns] = useState<MidCampaign[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [rotationSeconds, setRotationSeconds] = useState(5);
  const [cur, setCur] = useState(0);
  const [prev, setPrev] = useState(-1);
  const [broken, setBroken] = useState<Set<string>>(() => new Set());
  const [copied, setCopied] = useState<string | null>(null);

  const boxRef = useRef<HTMLDivElement | null>(null);
  const trkRef = useRef<SVGPathElement | null>(null);
  const prgRef = useRef<SVGPathElement | null>(null);
  const riderRef = useRef<HTMLDivElement | null>(null);
  const slideRefs = useRef<(HTMLElement | null)[]>([]);
  const nodeRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const nodePos = useRef<{ x: number; y: number }[]>([]);
  const jumpRef = useRef<((to: number) => void) | undefined>(undefined);
  const tracked = useRef(new Set<string>());
  const copyTimer = useRef<number | null>(null);
  const eng = useRef({
    cur: 0, elapsed: 0, riderPos: 0, busy: false, hold: false, hover: false, focus: false, visible: true,
    tween: 0, len: 1, w: 0, h: 0, down: false, dragging: false, sx: 0, sy: 0, dx: 0, moved: false,
  });

  // paid campaigns first, the parcel service is always the last stop
  const slides = useMemo<MidSlide[]>(() => [...campaigns.map(toAdSlide), PARCEL_SLIDE], [campaigns]);
  const N = slides.length;
  const carouselKey = slides.map((slide) => slide.id).join("|");
  const dwell = Math.max(3000, rotationSeconds * 1000);

  /* ---------------- data ---------------- */
  useEffect(() => {
    let alive = true;
    const controller = new AbortController();
    const params = new URLSearchParams({ placement: "mid_banner" });
    if (selectedLat !== undefined && selectedLng !== undefined) {
      params.set("lat", String(selectedLat));
      params.set("lng", String(selectedLng));
    }
    void fetch(`/api/ad-campaigns?${params}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const body = await response.json() as { campaigns?: MidCampaign[]; rotationSeconds?: number; error?: string };
        if (!response.ok) throw new Error(body.error ?? "Could not load sponsored campaigns.");
        if (!alive) return;
        setCampaigns((body.campaigns ?? []).slice(0, MAX_AD_CAMPAIGNS_PER_PLACEMENT));
        const configured = Number(body.rotationSeconds);
        setRotationSeconds(Number.isFinite(configured) && configured > 0 ? configured : 5);
        setLoaded(true);
      })
      .catch((error: unknown) => {
        if (!alive || (error instanceof DOMException && error.name === "AbortError")) return;
        console.error("Could not load sponsored campaigns.", error);
        setLoaded(true); // the parcel slide still shows
      });
    return () => { alive = false; controller.abort(); };
  }, [selectedLat, selectedLng]);

  useEffect(() => {
    for (const slide of slides) {
      if (!slide.adCampaignId || tracked.current.has(slide.adCampaignId)) continue;
      tracked.current.add(slide.adCampaignId);
      void fetch(`/api/ad-campaigns/${slide.adCampaignId}/track`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "impression" }),
      }).catch((error: unknown) => console.error("Could not track campaign impression.", error));
    }
  }, [slides]);

  /* ---------------- route + courier engine ---------------- */
  useIsoLayoutEffect(() => {
    if (!loaded) return;
    const m = eng.current;
    m.cur = 0; m.elapsed = 0; m.riderPos = 0; m.busy = false; m.tween += 1;
    setCur(0);
    setPrev(-1);
    const box = boxRef.current, trk = trkRef.current, prg = prgRef.current, rider = riderRef.current;
    if (!box || !trk || !prg || !rider || N < 2) { jumpRef.current = undefined; return; }
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const dwellLast = dwell;

    const placeRider = () => {
      const t = Math.max(0, Math.min(1, m.riderPos / (N - 1)));
      const p = prg.getPointAtLength(m.len * t);
      const q = prg.getPointAtLength(Math.min(m.len, m.len * t + 2));
      const ang = (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI;
      rider.style.transform = `translate3d(${p.x}px,${p.y}px,0) rotate(${(ang * 0.6).toFixed(1)}deg)`;
      prg.style.strokeDashoffset = String(m.len * (1 - t));
    };

    const build = () => {
      const w = box.clientWidth, h = box.clientHeight;
      if (!w || !h) return;
      m.w = w; m.h = h;
      const x0 = 30, x1 = w - 30, amp = 7, base = h - 28, pts: string[] = [];
      for (let i = 0; i <= 90; i += 1) {
        const t = i / 90;
        pts.push(`${(x0 + (x1 - x0) * t).toFixed(1)},${(base - amp * Math.sin(2 * Math.PI * t)).toFixed(1)}`);
      }
      const d = `M${pts.join(" L")}`;
      trk.setAttribute("d", d);
      prg.setAttribute("d", d);
      m.len = prg.getTotalLength();
      prg.style.strokeDasharray = String(m.len);
      nodePos.current = [];
      for (let i = 0; i < N; i += 1) {
        const p = prg.getPointAtLength((m.len * i) / (N - 1));
        nodePos.current[i] = { x: p.x, y: p.y };
        const node = nodeRefs.current[i];
        if (node) { node.style.left = `${p.x}px`; node.style.top = `${p.y}px`; }
      }
      placeRider();
    };

    const commit = (to: number, from: number) => {
      m.cur = to; m.elapsed = 0; m.riderPos = to; m.busy = false;
      placeRider();
      rider.classList.toggle("is-idle", to === N - 1);
      setPrev(from);
      setCur(to);
    };

    const jumpTo = (to: number) => {
      if (to === m.cur || m.busy || to < 0 || to >= N) return;
      m.busy = true;
      rider.classList.remove("is-idle");
      const from = m.riderPos, dist = Math.abs(to - from), from0 = m.cur;
      const dur = reduce ? 1 : Math.min(1100, 380 + dist * 320);
      const id = (m.tween += 1), t0 = performance.now();
      const ease = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
      const step = (now: number) => {
        if (id !== m.tween) return;
        const k = Math.min(1, (now - t0) / dur);
        m.riderPos = from + (to - from) * ease(k);
        placeRider();
        if (k < 1) { window.requestAnimationFrame(step); return; }
        commit(to, from0);
      };
      window.requestAnimationFrame(step);
    };
    jumpRef.current = jumpTo;

    build();
    const resizeObserver = typeof ResizeObserver !== "undefined" ? new ResizeObserver(build) : null;
    resizeObserver?.observe(box);
    const visibilityObserver = typeof IntersectionObserver !== "undefined"
      ? new IntersectionObserver(([entry]) => { m.visible = entry.isIntersecting; })
      : null;
    visibilityObserver?.observe(box);

    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(64, now - last);
      last = now;
      const paused = m.hold || m.hover || m.focus || !m.visible || document.hidden;
      if (!m.busy && !paused) {
        m.elapsed += dt;
        if (m.cur < N - 1) {
          m.riderPos = m.cur + Math.min(1, m.elapsed / dwell);
          placeRider();
          if (m.elapsed >= dwell) commit(m.cur + 1, m.cur);
        } else if (m.elapsed >= dwellLast) {
          jumpTo(0);
        }
      }
      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(raf);
      resizeObserver?.disconnect();
      visibilityObserver?.disconnect();
      m.tween += 1;
      jumpRef.current = undefined;
    };
  }, [loaded, carouselKey, N, dwell]);

  /* ---------------- circular wipe from the stop the courier arrived at ---------------- */
  useIsoLayoutEffect(() => {
    if (!loaded || N < 2) return;
    const el = slideRefs.current[cur];
    const origin = nodePos.current[cur];
    if (!el || !origin || typeof el.animate !== "function") return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const radius = Math.hypot(eng.current.w, eng.current.h) + 40;
    const anim = el.animate(
      [{ clipPath: `circle(0px at ${origin.x}px ${origin.y}px)` }, { clipPath: `circle(${radius}px at ${origin.x}px ${origin.y}px)` }],
      { duration: reduce ? 1 : 900, easing: "cubic-bezier(.65,0,.2,1)" },
    );
    anim.onfinish = () => setPrev(-1);
    return () => anim.cancel();
  }, [cur, loaded, N]);

  useEffect(() => () => { if (copyTimer.current) window.clearTimeout(copyTimer.current); }, []);

  /* ---------------- gestures ---------------- */
  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    const m = eng.current;
    if (N < 2 || !event.isPrimary || (event.pointerType === "mouse" && event.button !== 0)) return;
    if ((event.target as HTMLElement).closest(".cm-mb-node")) return;
    m.down = true; m.dragging = false; m.moved = false; m.hold = true;
    m.sx = event.clientX; m.sy = event.clientY; m.dx = 0;
  }
  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const m = eng.current;
    if (!m.down) return;
    const dx = event.clientX - m.sx, dy = event.clientY - m.sy;
    if (!m.dragging) {
      if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) {
        m.dragging = true;
        event.currentTarget.setPointerCapture(event.pointerId);
      } else if (Math.abs(dy) > 10) { m.down = false; m.hold = false; return; }
      else return;
    }
    m.dx = dx;
    m.moved = true;
  }
  function onPointerUp(event: ReactPointerEvent<HTMLDivElement>, cancelled = false) {
    const m = eng.current;
    if (!m.down) return;
    m.down = false; m.hold = false;
    if (m.dragging) {
      m.dragging = false;
      if (!cancelled && Math.abs(m.dx) > 45) jumpRef.current?.((m.cur + (m.dx < 0 ? 1 : N - 1)) % N);
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }
  function onClickCapture(event: ReactMouseEvent<HTMLDivElement>) {
    const m = eng.current;
    if (!m.moved) return;
    event.preventDefault();
    event.stopPropagation();
    m.moved = false;
  }
  function onKeyDown(event: ReactKeyboardEvent<HTMLElement>) {
    if (N < 2) return;
    const m = eng.current;
    if (event.key === "ArrowRight") jumpRef.current?.((m.cur + 1) % N);
    if (event.key === "ArrowLeft") jumpRef.current?.((m.cur + N - 1) % N);
  }
  function copyCode(event: ReactMouseEvent<HTMLButtonElement>, code: string) {
    event.preventDefault();
    event.stopPropagation();
    try { void navigator.clipboard?.writeText(code).catch(() => undefined); } catch { /* clipboard is optional */ }
    setCopied(code);
    if (copyTimer.current) window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopied(null), 1400);
  }

  if (!loaded) return null;

  return <section
    className="cm-mb"
    data-rv={variantFor(Math.min(cur, N - 1), N)}
    data-dense={N > 6 ? "" : undefined}
    style={{ "--ns": N > 6 ? "18px" : "28px" } as CSSProperties}
    aria-roledescription="carousel"
    aria-label="Offers"
    onMouseEnter={() => { eng.current.hover = true; }}
    onMouseLeave={() => { eng.current.hover = false; }}
    onFocusCapture={() => { eng.current.focus = true; }}
    onBlurCapture={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) eng.current.focus = false;
    }}
    onKeyDown={onKeyDown}
  >
    <div
      ref={boxRef}
      className="cm-mb-stage"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(event) => onPointerUp(event)}
      onPointerCancel={(event) => onPointerUp(event, true)}
      onClickCapture={onClickCapture}
    >
      {slides.map((slide, i) => {
        const isCur = i === cur;
        const isPrev = i === prev && !isCur;
        const photo = slide.kind === "ad" && Boolean(slide.imageUrl) && !broken.has(slide.id);
        const onLink = () => { if (slide.adCampaignId) trackAdCampaignClick(slide.adCampaignId); };
        const bl = slide.badge ? Math.max(slide.badge.top.length, slide.badge.bottom.length) : 0;
        return <article
          key={slide.id}
          ref={(el) => { slideRefs.current[i] = el; }}
          className={`cm-mb-slide${isCur || isPrev ? " vis" : ""}${isCur ? " active" : ""}${isPrev ? " leaving" : ""}`}
          data-v={variantFor(i, N)}
          style={{ zIndex: isCur ? 3 : isPrev ? 2 : 1 }}
          role="group"
          aria-roledescription="slide"
          aria-label={`${i + 1} of ${N}`}
          aria-hidden={!isCur}
        >
          <div className="cm-mb-circ" />
          <div className="cm-mb-deco" />
          <Link className="cm-mb-cover" href={slide.href} tabIndex={-1} aria-hidden="true" draggable={false} onClick={onLink} />

          <div className="cm-mb-art" aria-hidden="true">
            <div className="cm-mb-ring" />
            <div className="cm-mb-pin">
              <div className="cm-mb-fl">
                {slide.kind === "parcel" ? <ParcelArt />
                  : photo ? <div className="cm-mb-photo">
                    <Image
                      src={slide.imageUrl as string}
                      alt=""
                      fill
                      sizes="(max-width: 640px) 40vw, 150px"
                      draggable={false}
                      unoptimized
                      onError={() => setBroken((current) => new Set(current).add(slide.id))}
                    />
                  </div>
                    : <BagArt />}
              </div>
              {slide.badge && <div className={`cm-mb-badge${bl > 7 ? " sm" : bl > 5 ? " md" : ""}`}>
                <span>{slide.badge.top}{slide.badge.bottom && <><br />{slide.badge.bottom}</>}</span>
              </div>}
            </div>
          </div>

          <div className="cm-mb-txt">
            <span className="cm-mb-eyebrow">{slide.eyebrow}</span>
            <h2 className={`cm-mb-title cm-mb-title--${slide.size}`} aria-label={slide.headline}>
              {slide.words.map((word, k) => <span className="cm-mb-w" key={k} aria-hidden="true">
                <span style={{ "--i": k } as CSSProperties}>{word}</span>
              </span>)}
            </h2>
            {slide.sub && <p className="cm-mb-sub">{slide.sub}</p>}
            <div className="cm-mb-acts">
              <Link className="cm-mb-cta" href={slide.href} tabIndex={isCur ? 0 : -1} draggable={false} onClick={onLink}>
                <span>{slide.cta}</span>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
              </Link>
              {slide.code && <button type="button" className="cm-mb-code" tabIndex={isCur ? 0 : -1} onClick={(event) => copyCode(event, slide.code as string)}>
                {copied === slide.code ? "Copied ✓" : <>Code <b>{slide.code}</b></>}
              </button>}
            </div>
          </div>
        </article>;
      })}

      {N > 1 && <>
        <svg className="cm-mb-route" aria-hidden="true">
          <path ref={trkRef} className="cm-mb-trk" />
          <path ref={prgRef} className="cm-mb-prg" />
        </svg>
        {slides.map((slide, i) => <button
          key={slide.id}
          ref={(el) => { nodeRefs.current[i] = el; }}
          type="button"
          className={`cm-mb-node${i <= cur ? " reached" : ""}${i === cur ? " here" : ""}`}
          aria-label={`Show offer ${i + 1} of ${N}`}
          aria-current={i === cur ? "true" : undefined}
          onClick={(event) => { event.stopPropagation(); jumpRef.current?.(i); }}
        >
          {slide.kind === "parcel" ? <BoxIcon /> : <TagIcon />}
        </button>)}
        <div ref={riderRef} className="cm-mb-rider" aria-hidden="true"><BagIcon /></div>
      </>}
    </div>
  </section>;
}