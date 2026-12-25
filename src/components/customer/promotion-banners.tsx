// "use client";

// import Image from "next/image";
// import Link from "next/link";
// import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
// import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";
// import { adCampaignHref, trackAdCampaignClick } from "@/lib/ad-campaign-destination";
// import { normalizeAdCampaignAccentColor } from "@/lib/ad-templates";
// import { useSelectedDeliveryLocation } from "@/hooks/useSelectedDeliveryLocation";
// import {
//   type PromotionBannerCampaign,
//   type PromotionBannerTemplateKey,
// } from "@/lib/promotion-banner-templates";
// import {
//   derivePromoBadge,
//   derivePromoCode,
//   derivePromoIcon,
//   gradientFromAccent,
//   parseBadgeText,
//   splitHeadline,
//   type PromoBadge,
//   type PromoIcon,
// } from "@/lib/promotion-badge";

// type BannerContent = {
//   id: string;
//   templateKey: PromotionBannerTemplateKey;
//   eyebrow: string;
//   title: string;
//   description: string;
//   imageUrl: string;
//   href: string;
//   ctaLabel: string;
//   adCampaignId?: string;
//   accentColor?: string;
//   badgeText?: string | null;
//   promoCode?: string | null;
// };

// type AdCampaign = {
//   id: string;
//   headline: string | null;
//   subtext: string | null;
//   cta_label: string;
//   image_url: string | null;
//   accent_color: string;
//   target_type: "store" | "menu_item";
//   target_item_id: string | null;
//   vendors?: { slug?: string; business_name?: string; is_open?: boolean; next_open_at?: string | null } | { slug?: string; business_name?: string; is_open?: boolean; next_open_at?: string | null }[];
// };

// type Slide = BannerContent & {
//   lines: string[];
//   size: "lg" | "md" | "sm";
//   badge: PromoBadge | null;
//   code: string | null;
//   icon: PromoIcon;
//   g1: string;
//   g2: string;
//   dark: boolean;
// };

// const PROMOTION_TABLES = ["marketplace_promotion_banners", "ad_campaigns"] as const;
// const AUTO_MS = 5500;
// const TILT = 3; // degrees of fan per card
// const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

// const wrap = (o: number, n: number) => ((((o + n / 2) % n) + n) % n) - n / 2;
// const mod = (v: number, n: number) => ((v % n) + n) % n;

// function toBanner(campaign: PromotionBannerCampaign): BannerContent {
//   const extra = campaign as unknown as { badgeText?: unknown; promoCode?: unknown };
//   return {
//     id: campaign.id,
//     templateKey: campaign.templateKey,
//     eyebrow: campaign.eyebrow,
//     title: campaign.title,
//     description: campaign.description,
//     imageUrl: campaign.imageUrl,
//     href: campaign.href,
//     ctaLabel: campaign.ctaLabel,
//     badgeText: typeof extra.badgeText === "string" ? extra.badgeText : null,
//     promoCode: typeof extra.promoCode === "string" ? extra.promoCode : null,
//   };
// }

// function toAdBanner(campaign: AdCampaign): BannerContent {
//   const vendor = Array.isArray(campaign.vendors) ? campaign.vendors[0] : campaign.vendors;
//   const opensAt = vendor?.next_open_at;
//   return {
//     id: `ad-${campaign.id}`,
//     templateKey: "green",
//     eyebrow: "SPONSORED",
//     title: campaign.headline || vendor?.business_name || "Featured local shop",
//     description: vendor?.is_open === false
//       ? opensAt
//         ? `Closed · Opens at ${new Date(opensAt).toLocaleTimeString("en-ZA", { hour: "numeric", minute: "2-digit", timeZone: "Africa/Johannesburg" })}`
//         : "Closed · Browse the menu"
//       : campaign.subtext || "Explore this featured local menu.",
//     imageUrl: campaign.image_url || "/assets/categories/Wings.webp",
//     href: adCampaignHref(campaign),
//     ctaLabel: campaign.cta_label,
//     adCampaignId: campaign.id,
//     accentColor: normalizeAdCampaignAccentColor(campaign.accent_color),
//   };
// }

// function platformTheme(key: string) {
//   const k = String(key).toLowerCase();
//   if (/orange|payday|combo/.test(k)) return { g1: "#E27A12", g2: "#B8520A", dark: true };
//   if (/feast|red|hero/.test(k)) return { g1: "#B3243A", g2: "#6E1224", dark: false };
//   if (/flash|strip|dark|teal/.test(k)) return { g1: "#004F50", g2: "#0F2D2D", dark: false };
//   return { g1: "#004F50", g2: "#0F2D2D", dark: false };
// }

// function toSlide(banner: BannerContent): Slide {
//   const lines = splitHeadline(banner.title);
//   const longest = Math.max(...lines.map((line) => line.length));
//   const theme = banner.accentColor ? gradientFromAccent(banner.accentColor) : platformTheme(banner.templateKey);
//   return {
//     ...banner,
//     lines,
//     size: longest > 18 ? "sm" : longest > 15 ? "md" : "lg",
//     // Sticker + code come from the real promo copy (admin override wins)
//     badge: parseBadgeText(banner.badgeText) ?? derivePromoBadge(banner.title, banner.description),
//     code: banner.promoCode?.trim().toUpperCase() || derivePromoCode(`${banner.title} ${banner.description}`),
//     icon: derivePromoIcon(`${banner.title} ${banner.description}`),
//     ...theme,
//   };
// }

// function PromoIconSvg({ kind }: { kind: PromoIcon }) {
//   switch (kind) {
//     case "bird": return <path d="M16 7h.01M3.4 18H12a8 8 0 0 0 8-8V7a4 4 0 0 0-7.28-2.3L2 20M20 7l2 .5-2 .5M10 18v3M14 17.75V21M7 18a6 6 0 0 0 3.84-10.61" />;
//     case "truck": return <><path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2M15 18H9M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.62l-3.48-4.35A1 1 0 0 0 17.52 8H14" /><circle cx="17" cy="18" r="2" /><circle cx="7" cy="18" r="2" /></>;
//     case "basket": return <path d="m5 11 4-7M19 11l-4-7M2 11h20M4 11l1.7 8.1a2 2 0 0 0 2 1.6h8.6a2 2 0 0 0 2-1.6L20 11" />;
//     case "cup": return <path d="M5 8h14l-1.5 13h-11zM7 8l1-4h8l1 4M12 4V2h3" />;
//     default: return <path d="M3 2v7a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2V2M7 2v20M21 15V2a5 5 0 0 0-5 5v6a2 2 0 0 0 2 2h3Zm0 0v7" />;
//   }
// }

// export function PromotionBanners() {
//   const selectedLocation = useSelectedDeliveryLocation();
//   const selectedLat = selectedLocation?.lat;
//   const selectedLng = selectedLocation?.lng;
//   const [campaigns, setCampaigns] = useState<BannerContent[]>([]);
//   const [activeIdx, setActiveIdx] = useState(0);
//   const [broken, setBroken] = useState<Set<string>>(() => new Set());
//   const [copied, setCopied] = useState<string | null>(null);
//   const requestRef = useRef<AbortController | null>(null);
//   const requestIdRef = useRef(0);
//   const trackedAds = useRef(new Set<string>());
//   const stageRef = useRef<HTMLDivElement | null>(null);
//   const cardRefs = useRef<(HTMLElement | null)[]>([]);
//   const mediaRefs = useRef<(HTMLDivElement | null)[]>([]);
//   const copyTimer = useRef<number | null>(null);
//   const motion = useRef({
//     target: 0, cur: -1.4, painted: Number.NaN, idx: -1, progress: 0, spacing: 340,
//     down: false, dragging: false, startX: 0, startY: 0, startT: 0, lastX: 0, lastTime: 0, dragV: 0, moved: 0,
//     paused: false, visible: true,
//   });

//   const slides = useMemo(() => campaigns.map(toSlide), [campaigns]);
//   const N = slides.length;
//   const carouselKey = slides.map((slide) => slide.id).join("|");

//   const load = useCallback(async () => {
//     requestRef.current?.abort();
//     const controller = new AbortController();
//     requestRef.current = controller;
//     const requestId = ++requestIdRef.current;
//     const timeout = window.setTimeout(() => controller.abort(), 10_000);
//     try {
//       const adParams = new URLSearchParams({ placement: "hero_carousel" });
//       if (selectedLat !== undefined && selectedLng !== undefined) {
//         adParams.set("lat", String(selectedLat));
//         adParams.set("lng", String(selectedLng));
//       }
//       const [bannerResult, adResult] = await Promise.allSettled([
//         fetch("/api/promotion-banners", { cache: "no-store", signal: controller.signal })
//           .then(async (response) => {
//             if (!response.ok) throw new Error("Could not load promotional banners.");
//             const body = await response.json() as { banners?: PromotionBannerCampaign[] };
//             if (!Array.isArray(body.banners)) throw new Error("Promotional banners response was invalid.");
//             return body.banners.map(toBanner);
//           }),
//         fetch(`/api/ad-campaigns?${adParams}`, { cache: "no-store", signal: controller.signal })
//           .then(async (response) => {
//             if (!response.ok) throw new Error("Could not load sponsored banners.");
//             const body = await response.json() as { campaigns: AdCampaign[]; rotationSeconds?: number };
//             if (!Array.isArray(body.campaigns)) throw new Error("Sponsored banners response was invalid.");
//             return body;
//           }),
//       ]);
//       if (controller.signal.aborted || requestId !== requestIdRef.current) return;
//       if (bannerResult.status === "rejected") console.error("Could not load promotional banners.", bannerResult.reason);
//       if (adResult.status === "rejected") console.error("Could not load sponsored banners.", adResult.reason);
//       const platformBanners = bannerResult.status === "fulfilled" ? bannerResult.value : [];
//       const paidBanners = adResult.status === "fulfilled" ? adResult.value.campaigns.map(toAdBanner) : [];
//       if (bannerResult.status === "fulfilled" || adResult.status === "fulfilled") setCampaigns([...platformBanners, ...paidBanners]);
//     } finally {
//       window.clearTimeout(timeout);
//       if (requestRef.current === controller) requestRef.current = null;
//     }
//   }, [selectedLat, selectedLng]);

//   useEffect(() => {
//     void load().catch((error: unknown) => {
//       if (error instanceof DOMException && error.name === "AbortError") return;
//       console.error("Could not refresh promotional banners.", error);
//     });
//     return () => requestRef.current?.abort();
//   }, [load]);

//   useEffect(() => {
//     for (const slide of slides) {
//       if (!slide.adCampaignId || trackedAds.current.has(slide.adCampaignId)) continue;
//       trackedAds.current.add(slide.adCampaignId);
//       void fetch(`/api/ad-campaigns/${slide.adCampaignId}/track`, {
//         method: "POST",
//         headers: { "Content-Type": "application/json" },
//         body: JSON.stringify({ type: "impression" }),
//       }).catch(() => undefined);
//     }
//   }, [slides]);

//   /* ---------------- fan carousel engine ---------------- */
//   useIsoLayoutEffect(() => {
//     const stage = stageRef.current;
//     if (!stage || N === 0) return;
//     const m = motion.current;
//     const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
//     m.target = 0;
//     m.cur = N > 1 ? -1.4 : 0; // intro swoosh into place
//     m.painted = Number.NaN;
//     m.idx = -1;
//     m.progress = 0;

//     const paint = (force = false) => {
//       if (force || m.cur !== m.painted) {
//         m.painted = m.cur;
//         for (let i = 0; i < N; i += 1) {
//           const card = cardRefs.current[i];
//           if (!card) continue;
//           const o = wrap(i - m.cur, N);
//           const ao = Math.abs(o);
//           const scale = 1 - Math.min(ao, 1) * 0.06;
//           card.style.transform = `translate3d(calc(-50% + ${(o * m.spacing).toFixed(2)}px),0,0) rotate(${(o * TILT).toFixed(2)}deg) scale(${scale.toFixed(4)})`;
//           card.style.zIndex = String(50 - Math.round(ao * 10));
//           card.style.visibility = ao > 2.2 ? "hidden" : "visible";
//           const media = mediaRefs.current[i];
//           if (media) media.style.transform = `translate3d(${(-o * 38).toFixed(1)}px,0,0)`;
//         }
//       }
//       const idx = mod(Math.round(m.cur), N);
//       if (idx !== m.idx) {
//         m.idx = idx;
//         m.progress = 0;
//         setActiveIdx(idx);
//       }
//     };

//     const measure = () => {
//       const width = stage.clientWidth || 390;
//       const cw = Math.max(240, Math.min(340, width - 64));
//       stage.style.setProperty("--cw", `${cw}px`);
//       stage.style.setProperty("--ch", `${Math.round(cw * 0.65)}px`);
//       m.spacing = cw + 12;
//       paint(true);
//     };

//     let raf = 0;
//     let last = performance.now();
//     const tick = (now: number) => {
//       const dt = Math.min(64, now - last);
//       last = now;
//       if (m.visible) {
//         const ease = 1 - Math.pow(1 - (m.dragging ? 0.3 : 0.1), dt / 16.67);
//         m.cur += (m.target - m.cur) * ease;
//         if (Math.abs(m.target - m.cur) < 0.0004) m.cur = m.target;
//         paint();
//         if (N > 1 && !m.dragging && !m.paused && !reduce && !document.hidden && Math.abs(m.target - m.cur) < 0.02) {
//           m.progress += dt / AUTO_MS;
//           if (m.progress >= 1) {
//             m.target = Math.round(m.target) + 1;
//             m.progress = 0;
//           }
//         }
//       }
//       raf = window.requestAnimationFrame(tick);
//     };

//     measure();
//     const resizeObserver = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
//     resizeObserver?.observe(stage);
//     const visibilityObserver = typeof IntersectionObserver !== "undefined"
//       ? new IntersectionObserver(([entry]) => { m.visible = entry.isIntersecting; if (entry.isIntersecting) paint(true); })
//       : null;
//     visibilityObserver?.observe(stage);

//     let snapTimer = 0;
//     const onWheel = (event: WheelEvent) => {
//       if (N < 2 || Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
//       event.preventDefault();
//       m.target += event.deltaX / 360;
//       m.progress = 0;
//       window.clearTimeout(snapTimer);
//       snapTimer = window.setTimeout(() => { m.target = Math.round(m.target); }, 140);
//     };
//     stage.addEventListener("wheel", onWheel, { passive: false });
//     raf = window.requestAnimationFrame(tick);

//     return () => {
//       window.cancelAnimationFrame(raf);
//       window.clearTimeout(snapTimer);
//       resizeObserver?.disconnect();
//       visibilityObserver?.disconnect();
//       stage.removeEventListener("wheel", onWheel);
//     };
//   }, [carouselKey, N]);

//   useEffect(() => () => { if (copyTimer.current) window.clearTimeout(copyTimer.current); }, []);

//   const goTo = (index: number) => {
//     const m = motion.current;
//     const base = Math.round(m.target);
//     m.target = base + wrap(index - base, N);
//     m.progress = 0;
//   };

//   function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
//     if (N < 2 || !event.isPrimary || (event.pointerType === "mouse" && event.button !== 0)) return;
//     const m = motion.current;
//     m.down = true;
//     m.dragging = false;
//     m.moved = 0;
//     m.startX = m.lastX = event.clientX;
//     m.startY = event.clientY;
//     m.startT = m.target;
//     m.lastTime = performance.now();
//     m.dragV = 0;
//   }

//   function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
//     const m = motion.current;
//     if (!m.down) return;
//     const dx = event.clientX - m.startX;
//     const dy = event.clientY - m.startY;
//     if (!m.dragging) {
//       if (Math.abs(dx) > 6 && Math.abs(dx) > Math.abs(dy)) {
//         m.dragging = true;
//         // capture only once it is a real drag, so taps on the CTA still click
//         event.currentTarget.setPointerCapture(event.pointerId);
//         stageRef.current?.classList.add("is-drag");
//       } else if (Math.abs(dy) > 8) {
//         m.down = false;
//         return;
//       } else return;
//     }
//     m.moved = Math.max(m.moved, Math.abs(dx));
//     m.target = m.startT - dx / m.spacing;
//     const now = performance.now();
//     const dt = Math.max(1, now - m.lastTime);
//     m.dragV = 0.8 * m.dragV + 0.2 * ((event.clientX - m.lastX) / dt);
//     m.lastX = event.clientX;
//     m.lastTime = now;
//   }

//   function onPointerUp(event: ReactPointerEvent<HTMLDivElement>) {
//     const m = motion.current;
//     if (!m.down) return;
//     m.down = false;
//     if (m.dragging) {
//       m.dragging = false;
//       stageRef.current?.classList.remove("is-drag");
//       m.target = Math.round(m.target - (m.dragV * 240) / m.spacing);
//       m.progress = 0;
//       if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
//     }
//   }

//   // a drag is not a tap; tapping a side card brings it to the centre
//   function onClickCapture(event: ReactMouseEvent<HTMLDivElement>) {
//     const m = motion.current;
//     if (m.moved > 6) {
//       event.preventDefault();
//       event.stopPropagation();
//       m.moved = 0;
//       return;
//     }
//     const card = (event.target as HTMLElement).closest<HTMLElement>("[data-slide]");
//     if (!card) return;
//     const index = Number(card.dataset.slide);
//     if (Math.abs(wrap(index - m.cur, N)) > 0.5) {
//       event.preventDefault();
//       event.stopPropagation();
//       goTo(index);
//     }
//   }

//   function onKeyDown(event: ReactKeyboardEvent<HTMLElement>) {
//     if (N < 2) return;
//     const m = motion.current;
//     if (event.key === "ArrowRight") { m.target = Math.round(m.target) + 1; m.progress = 0; }
//     if (event.key === "ArrowLeft") { m.target = Math.round(m.target) - 1; m.progress = 0; }
//   }

//   function copyCode(event: ReactMouseEvent<HTMLButtonElement>, code: string) {
//     event.preventDefault();
//     event.stopPropagation();
//     try { void navigator.clipboard?.writeText(code).catch(() => undefined); } catch { /* clipboard is optional */ }
//     setCopied(code);
//     if (copyTimer.current) window.clearTimeout(copyTimer.current);
//     copyTimer.current = window.setTimeout(() => setCopied(null), 1400);
//   }

//   if (!N) return null;

//   return <section
//     className="cm-hc"
//     aria-roledescription="carousel"
//     aria-label="Fetcha highlights"
//     onMouseEnter={() => { motion.current.paused = true; }}
//     onMouseLeave={() => { motion.current.paused = false; }}
//     onFocusCapture={() => { motion.current.paused = true; }}
//     onBlurCapture={(event) => {
//       if (!event.currentTarget.contains(event.relatedTarget as Node | null)) motion.current.paused = false;
//     }}
//     onKeyDown={onKeyDown}
//   >
//     <div
//       ref={stageRef}
//       className="cm-hc-stage"
//       onPointerDown={onPointerDown}
//       onPointerMove={onPointerMove}
//       onPointerUp={onPointerUp}
//       onPointerCancel={onPointerUp}
//       onClickCapture={onClickCapture}
//     >
//       {slides.map((slide, i) => {
//         const on = i === activeIdx;
//         const hasPhoto = Boolean(slide.imageUrl) && !broken.has(slide.id);
//         const onLink = () => { if (slide.adCampaignId) trackAdCampaignClick(slide.adCampaignId); };
//         const cta = slide.ctaLabel || "View deal";
//         return <article
//           key={slide.id}
//           ref={(el) => { cardRefs.current[i] = el; }}
//           data-slide={i}
//           className={`cm-hc-card${on ? " on" : ""}${hasPhoto ? "" : " nophoto"}`}
//           style={{ "--g1": slide.g1, "--g2": slide.g2 } as CSSProperties}
//           role="group"
//           aria-roledescription="slide"
//           aria-label={`${i + 1} of ${N}`}
//           aria-hidden={!on}
//         >
//           <div className="cm-hc-deco" />
//           {hasPhoto
//             ? <>
//               <div className="cm-hc-media" ref={(el) => { mediaRefs.current[i] = el; }}>
//                 <Image
//                   src={slide.imageUrl}
//                   alt=""
//                   fill
//                   sizes="(max-width: 640px) 90vw, 340px"
//                   draggable={false}
//                   unoptimized
//                   onError={() => setBroken((current) => new Set(current).add(slide.id))}
//                 />
//               </div>
//               <div className="cm-hc-shade" />
//             </>
//             : <div className="cm-hc-wm"><svg viewBox="0 0 24 24" aria-hidden="true"><PromoIconSvg kind={slide.icon} /></svg></div>}

//           <Link className="cm-hc-cover" href={slide.href} tabIndex={-1} aria-hidden="true" draggable={false} onClick={onLink} />

//           <span className="cm-hc-eyebrow">{slide.eyebrow || "Sponsored"}</span>
//           {slide.badge && <div className={`cm-hc-badge${slide.dark ? " dark" : ""}${Math.max(slide.badge.top.length, slide.badge.bottom.length) > 7 ? " sm" : Math.max(slide.badge.top.length, slide.badge.bottom.length) > 5 ? " md" : ""}`} aria-hidden="true">
//             <span>{slide.badge.top}{slide.badge.bottom && <><br />{slide.badge.bottom}</>}</span>
//           </div>}

//           <div className="cm-hc-txt">
//             <h2 className={`cm-hc-title cm-hc-title--${slide.size}`} aria-label={slide.title}>
//               {slide.lines.map((line, k) => <span className="cm-hc-ln" key={k}>
//                 <span style={{ "--d": `${(0.08 + k * 0.09).toFixed(2)}s` } as CSSProperties}>{line}</span>
//               </span>)}
//             </h2>
//             {slide.description && <p className="cm-hc-sub">{slide.description}</p>}
//             <div className="cm-hc-acts">
//               <Link className="cm-hc-cta" href={slide.href} tabIndex={on ? 0 : -1} draggable={false} onClick={onLink}>
//                 {cta}
//                 <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
//               </Link>
//               {slide.code && <button type="button" className="cm-hc-code" tabIndex={on ? 0 : -1} onClick={(event) => copyCode(event, slide.code!)}>
//                 {copied === slide.code ? "Copied ✓" : <>Code <b>{slide.code}</b></>}
//               </button>}
//             </div>
//           </div>
//         </article>;
//       })}
//     </div>
//   </section>;
// }



"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";
import { adCampaignHref, trackAdCampaignClick } from "@/lib/ad-campaign-destination";
import { useSelectedDeliveryLocation } from "@/hooks/useSelectedDeliveryLocation";
import { cachedFetch, peekCachedJson } from "@/lib/client-read-cache";
import {
  initialPromotionBannerIndex,
  type PromotionBannerCampaign,
  type PromotionBannerMode,
  type PromotionBannerTemplateKey,
} from "@/lib/promotion-banner-templates";
import {
  derivePromoBadge,
  derivePromoCode,
  parseBadgeText,
  splitHeadline,
  type PromoBadge,
} from "@/lib/promotion-badge";

type BannerContent = {
  id: string;
  bannerMode: PromotionBannerMode;
  templateKey: PromotionBannerTemplateKey;
  eyebrow: string;
  title: string;
  description: string;
  imageUrl: string;
  href: string;
  ctaLabel: string;
  adCampaignId?: string;
  badgeText?: string | null;
  promoCode?: string | null;
};

type AdCampaign = {
  id: string;
  headline: string | null;
  subtext: string | null;
  cta_label: string;
  image_url: string | null;
  accent_color: string;
  target_type: "store" | "menu_item";
  target_item_id: string | null;
  vendors?: { slug?: string; business_name?: string; is_open?: boolean; next_open_at?: string | null } | { slug?: string; business_name?: string; is_open?: boolean; next_open_at?: string | null }[];
};

type Slide = BannerContent & {
  lines: string[];
  size: "lg" | "md" | "sm";
  badge: PromoBadge | null;
  code: string | null;
};

const BANNER_CACHE_POLICY = { maxAgeMs: 60_000, staleWhileRevalidateMs: 300_000, browserCache: true };
const AD_CAMPAIGN_CACHE_POLICY = { maxAgeMs: 60_000, staleWhileRevalidateMs: 300_000, browserCache: true };
const AUTO_MS = 5500;
const TILT = 3; // degrees of fan per card
const VARIANTS = 5; // 0 teal · 1 yellow · 2 cream · 3 deep teal · 4 mint
const PHOTO_VARIANTS = new Set([2, 4]); // layouts that carry a clean (no overlay) photo panel
const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

const wrap = (o: number, n: number) => ((((o + n / 2) % n) + n) % n) - n / 2;
const mod = (v: number, n: number) => ((v % n) + n) % n;

/**
 * Card position -> brand preset. The first 5 cards each get a different preset/layout,
 * then the sequence repeats. If the loop would put two identical presets side by side
 * (when the count is 6, 11, 16…), the last card swaps to the cream preset.
 */
function variantFor(index: number, count: number) {
  const v = index % VARIANTS;
  return count > VARIANTS && index === count - 1 && v === 0 ? 2 : v;
}

function toBanner(campaign: PromotionBannerCampaign): BannerContent {
  const extra = campaign as unknown as { badgeText?: unknown; promoCode?: unknown };
  return {
    id: campaign.id,
    bannerMode: campaign.bannerMode,
    templateKey: campaign.templateKey,
    eyebrow: campaign.eyebrow,
    title: campaign.title,
    description: campaign.description,
    imageUrl: campaign.imageUrl,
    href: campaign.href,
    ctaLabel: campaign.ctaLabel,
    badgeText: typeof extra.badgeText === "string" ? extra.badgeText : null,
    promoCode: typeof extra.promoCode === "string" ? extra.promoCode : null,
  };
}

function toAdBanner(campaign: AdCampaign): BannerContent {
  const vendor = Array.isArray(campaign.vendors) ? campaign.vendors[0] : campaign.vendors;
  const opensAt = vendor?.next_open_at;
  return {
    id: `ad-${campaign.id}`,
    bannerMode: "template",
    templateKey: "green",
    eyebrow: "SPONSORED",
    title: campaign.headline || vendor?.business_name || "Featured local shop",
    description: vendor?.is_open === false
      ? opensAt
        ? `Closed · Opens at ${new Date(opensAt).toLocaleTimeString("en-ZA", { hour: "numeric", minute: "2-digit", timeZone: "Africa/Johannesburg" })}`
        : "Closed · Browse the menu"
      : campaign.subtext || "Explore this featured local menu.",
    imageUrl: campaign.image_url || "/assets/categories/Wings.webp",
    href: adCampaignHref(campaign),
    ctaLabel: campaign.cta_label,
    adCampaignId: campaign.id,
  };
}

function toSlide(banner: BannerContent): Slide {
  const lines = splitHeadline(banner.title);
  const longest = Math.max(...lines.map((line) => line.length));
  return {
    ...banner,
    lines,
    size: longest > 18 ? "sm" : longest > 15 ? "md" : "lg",
    // Sticker + code come from the real promo copy (admin override wins)
    badge: parseBadgeText(banner.badgeText) ?? derivePromoBadge(banner.title, banner.description),
    code: banner.promoCode?.trim().toUpperCase() || derivePromoCode(`${banner.title} ${banner.description}`),
  };
}

export function PromotionBanners() {
  const selectedLocation = useSelectedDeliveryLocation();
  const selectedLat = selectedLocation?.lat;
  const selectedLng = selectedLocation?.lng;
  const [campaigns, setCampaigns] = useState<BannerContent[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [broken, setBroken] = useState<Set<string>>(() => new Set());
  const [copied, setCopied] = useState<string | null>(null);
  const requestRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);
  const trackedAds = useRef(new Set<string>());
  const stageRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<(HTMLElement | null)[]>([]);
  const mediaRefs = useRef<(HTMLDivElement | null)[]>([]);
  const copyTimer = useRef<number | null>(null);
  const motion = useRef({
    target: 0, cur: -1.4, painted: Number.NaN, idx: -1, progress: 0, spacing: 354,
    down: false, dragging: false, startX: 0, startY: 0, startT: 0, lastX: 0, lastTime: 0, dragV: 0, moved: 0,
    paused: false, visible: true,
  });

  const slides = useMemo(() => campaigns.map(toSlide), [campaigns]);
  const N = slides.length;
  const initialIndex = initialPromotionBannerIndex(slides);
  const carouselKey = slides.map((slide) => slide.id).join("|");

  const load = useCallback(async () => {
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    const requestId = ++requestIdRef.current;
    const timeout = window.setTimeout(() => controller.abort(), 10_000);
    try {
      const adParams = new URLSearchParams({ placement: "hero_carousel" });
      if (selectedLat !== undefined && selectedLng !== undefined) {
        adParams.set("lat", String(selectedLat));
        adParams.set("lng", String(selectedLng));
      }
      const bannerUrl = "/api/promotion-banners";
      const adUrl = `/api/ad-campaigns?${adParams}`;
      const cachedBanners = peekCachedJson<{ banners?: PromotionBannerCampaign[] }>(bannerUrl, BANNER_CACHE_POLICY);
      const cachedAds = peekCachedJson<{ campaigns?: AdCampaign[] }>(adUrl, AD_CAMPAIGN_CACHE_POLICY);
      if (cachedBanners || cachedAds) {
        setCampaigns([
          ...(cachedBanners?.banners ?? []).map(toBanner),
          ...(cachedAds?.campaigns ?? []).map(toAdBanner),
        ]);
      }
      const [bannerResult, adResult] = await Promise.allSettled([
        cachedFetch(bannerUrl, { signal: controller.signal }, BANNER_CACHE_POLICY)
          .then(async (response) => {
            if (!response.ok) throw new Error("Could not load promotional banners.");
            const body = await response.json() as { banners?: PromotionBannerCampaign[] };
            if (!Array.isArray(body.banners)) throw new Error("Promotional banners response was invalid.");
            return body.banners.map(toBanner);
          }),
        cachedFetch(adUrl, { signal: controller.signal }, AD_CAMPAIGN_CACHE_POLICY)
          .then(async (response) => {
            if (!response.ok) throw new Error("Could not load sponsored banners.");
            const body = await response.json() as { campaigns: AdCampaign[]; rotationSeconds?: number };
            if (!Array.isArray(body.campaigns)) throw new Error("Sponsored banners response was invalid.");
            return body;
          }),
      ]);
      if (controller.signal.aborted || requestId !== requestIdRef.current) return;
      if (bannerResult.status === "rejected") console.error("Could not load promotional banners.", bannerResult.reason);
      if (adResult.status === "rejected") console.error("Could not load sponsored banners.", adResult.reason);
      const platformBanners = bannerResult.status === "fulfilled" ? bannerResult.value : [];
      const paidBanners = adResult.status === "fulfilled" ? adResult.value.campaigns.map(toAdBanner) : [];
      if (bannerResult.status === "fulfilled" || adResult.status === "fulfilled") setCampaigns([...platformBanners, ...paidBanners]);
    } finally {
      window.clearTimeout(timeout);
      if (requestRef.current === controller) requestRef.current = null;
    }
  }, [selectedLat, selectedLng]);

  useEffect(() => {
    void load().catch((error: unknown) => {
      if (error instanceof DOMException && error.name === "AbortError") return;
      console.error("Could not refresh promotional banners.", error);
    });
    return () => requestRef.current?.abort();
  }, [load]);
  useEffect(() => {
    for (const slide of slides) {
      if (!slide.adCampaignId || trackedAds.current.has(slide.adCampaignId)) continue;
      trackedAds.current.add(slide.adCampaignId);
      void fetch(`/api/ad-campaigns/${slide.adCampaignId}/track`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "impression" }),
      }).catch(() => undefined);
    }
  }, [slides]);

  /* ---------------- fan carousel engine ---------------- */
  useIsoLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage || N === 0) return;
    const m = motion.current;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    m.target = initialIndex;
    m.cur = N > 1 ? initialIndex - 1.4 : initialIndex; // intro swoosh into place
    m.painted = Number.NaN;
    m.idx = -1;
    m.progress = 0;

    const paint = (force = false) => {
      if (force || m.cur !== m.painted) {
        m.painted = m.cur;
        for (let i = 0; i < N; i += 1) {
          const card = cardRefs.current[i];
          if (!card) continue;
          const o = wrap(i - m.cur, N);
          const ao = Math.abs(o);
          const scale = 1 - Math.min(ao, 1) * 0.06;
          card.style.transform = `translate3d(calc(-50% + ${(o * m.spacing).toFixed(2)}px),0,0) rotate(${(o * TILT).toFixed(2)}deg) scale(${scale.toFixed(4)})`;
          card.style.zIndex = String(50 - Math.round(ao * 10));
          card.style.visibility = ao > 2.2 ? "hidden" : "visible";
          const media = mediaRefs.current[i];
          if (media) media.style.transform = `translate3d(${(-o * 30).toFixed(1)}px,0,0)`;
        }
      }
      const idx = mod(Math.round(m.cur), N);
      if (idx !== m.idx) {
        m.idx = idx;
        m.progress = 0;
        setActiveIdx(idx);
      }
    };

    const measure = () => {
      const width = stage.clientWidth || 390;
      // wider + thinner than before: up to 360 wide, about half as tall
      const cw = Math.max(260, Math.min(360, width - 56));
      const ch = Math.round(Math.max(160, cw * 0.5));
      stage.style.setProperty("--cw", `${cw}px`);
      stage.style.setProperty("--ch", `${ch}px`);
      m.spacing = cw + 12;
      paint(true);
    };

    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(64, now - last);
      last = now;
      if (m.visible) {
        const ease = 1 - Math.pow(1 - (m.dragging ? 0.3 : 0.1), dt / 16.67);
        m.cur += (m.target - m.cur) * ease;
        if (Math.abs(m.target - m.cur) < 0.0004) m.cur = m.target;
        paint();
        if (N > 1 && !m.dragging && !m.paused && !reduce && !document.hidden && Math.abs(m.target - m.cur) < 0.02) {
          m.progress += dt / AUTO_MS;
          if (m.progress >= 1) {
            m.target = Math.round(m.target) + 1;
            m.progress = 0;
          }
        }
      }
      raf = window.requestAnimationFrame(tick);
    };

    measure();
    const resizeObserver = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    resizeObserver?.observe(stage);
    const visibilityObserver = typeof IntersectionObserver !== "undefined"
      ? new IntersectionObserver(([entry]) => { m.visible = entry.isIntersecting; if (entry.isIntersecting) paint(true); })
      : null;
    visibilityObserver?.observe(stage);

    let snapTimer = 0;
    const onWheel = (event: WheelEvent) => {
      if (N < 2 || Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
      event.preventDefault();
      m.target += event.deltaX / 360;
      m.progress = 0;
      window.clearTimeout(snapTimer);
      snapTimer = window.setTimeout(() => { m.target = Math.round(m.target); }, 140);
    };
    stage.addEventListener("wheel", onWheel, { passive: false });
    raf = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(snapTimer);
      resizeObserver?.disconnect();
      visibilityObserver?.disconnect();
      stage.removeEventListener("wheel", onWheel);
    };
  }, [carouselKey, initialIndex, N]);

  useEffect(() => () => { if (copyTimer.current) window.clearTimeout(copyTimer.current); }, []);

  const goTo = (index: number) => {
    const m = motion.current;
    const base = Math.round(m.target);
    m.target = base + wrap(index - base, N);
    m.progress = 0;
  };

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (N < 2 || !event.isPrimary || (event.pointerType === "mouse" && event.button !== 0)) return;
    const m = motion.current;
    m.down = true;
    m.dragging = false;
    m.moved = 0;
    m.startX = m.lastX = event.clientX;
    m.startY = event.clientY;
    m.startT = m.target;
    m.lastTime = performance.now();
    m.dragV = 0;
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const m = motion.current;
    if (!m.down) return;
    const dx = event.clientX - m.startX;
    const dy = event.clientY - m.startY;
    if (!m.dragging) {
      if (Math.abs(dx) > 6 && Math.abs(dx) > Math.abs(dy)) {
        m.dragging = true;
        // capture only once it is a real drag, so taps on the CTA still click
        event.currentTarget.setPointerCapture(event.pointerId);
        stageRef.current?.classList.add("is-drag");
      } else if (Math.abs(dy) > 8) {
        m.down = false;
        return;
      } else return;
    }
    m.moved = Math.max(m.moved, Math.abs(dx));
    m.target = m.startT - dx / m.spacing;
    const now = performance.now();
    const dt = Math.max(1, now - m.lastTime);
    m.dragV = 0.8 * m.dragV + 0.2 * ((event.clientX - m.lastX) / dt);
    m.lastX = event.clientX;
    m.lastTime = now;
  }

  function onPointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    const m = motion.current;
    if (!m.down) return;
    m.down = false;
    if (m.dragging) {
      m.dragging = false;
      stageRef.current?.classList.remove("is-drag");
      m.target = Math.round(m.target - (m.dragV * 240) / m.spacing);
      m.progress = 0;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  // a drag is not a tap; tapping a side card brings it to the centre
  function onClickCapture(event: ReactMouseEvent<HTMLDivElement>) {
    const m = motion.current;
    if (m.moved > 6) {
      event.preventDefault();
      event.stopPropagation();
      m.moved = 0;
      return;
    }
    const card = (event.target as HTMLElement).closest<HTMLElement>("[data-slide]");
    if (!card) return;
    const index = Number(card.dataset.slide);
    if (Math.abs(wrap(index - m.cur, N)) > 0.5) {
      event.preventDefault();
      event.stopPropagation();
      goTo(index);
    }
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLElement>) {
    if (N < 2) return;
    const m = motion.current;
    if (event.key === "ArrowRight") { m.target = Math.round(m.target) + 1; m.progress = 0; }
    if (event.key === "ArrowLeft") { m.target = Math.round(m.target) - 1; m.progress = 0; }
  }

  function copyCode(event: ReactMouseEvent<HTMLButtonElement>, code: string) {
    event.preventDefault();
    event.stopPropagation();
    try { void navigator.clipboard?.writeText(code).catch(() => undefined); } catch { /* clipboard is optional */ }
    setCopied(code);
    if (copyTimer.current) window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopied(null), 1400);
  }

  if (!N) return null;

  return <section
    className="cm-hc"
    aria-roledescription="carousel"
    aria-label="Fetcha highlights"
    onMouseEnter={() => { motion.current.paused = true; }}
    onMouseLeave={() => { motion.current.paused = false; }}
    onFocusCapture={() => { motion.current.paused = true; }}
    onBlurCapture={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) motion.current.paused = false;
    }}
    onKeyDown={onKeyDown}
  >
    <div
      ref={stageRef}
      className="cm-hc-stage"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onClickCapture={onClickCapture}
    >
      {slides.map((slide, i) => {
        const on = i === activeIdx;
        const variant = variantFor(i, N);
        // photo only sits in a clean panel on layouts 2 and 4 (no dark overlay)
        const imageOnly = slide.bannerMode === "image";
        const hasPhoto = (imageOnly || PHOTO_VARIANTS.has(variant)) && Boolean(slide.imageUrl) && !broken.has(slide.id);
        const onLink = () => { if (slide.adCampaignId) trackAdCampaignClick(slide.adCampaignId); };
        const cta = slide.ctaLabel || "View deal";
        return <article
          key={slide.id}
          ref={(el) => { cardRefs.current[i] = el; }}
          data-slide={i}
          data-v={variant}
          className={`cm-hc-card${on ? " on" : ""}${hasPhoto ? " has-photo" : ""}${imageOnly ? " cm-hc-card--image-only" : ""}`}
          role="group"
          aria-roledescription="slide"
          aria-label={`${i + 1} of ${N}`}
          aria-hidden={!on}
        >
          <div className="cm-hc-deco" />
          {hasPhoto && <div className="cm-hc-media">
            <div className="cm-hc-pimg" ref={(el) => { mediaRefs.current[i] = el; }}>
              <Image
                src={slide.imageUrl}
                alt=""
                fill
                sizes={imageOnly ? "(max-width: 700px) 90vw, 640px" : "(max-width: 640px) 40vw, 140px"}
                loading={imageOnly && i === initialIndex ? "eager" : "lazy"}
                draggable={false}
                unoptimized
                onError={() => setBroken((current) => new Set(current).add(slide.id))}
              />
            </div>
          </div>}

          <Link
            className="cm-hc-cover"
            href={slide.href}
            tabIndex={imageOnly ? (on ? 0 : -1) : -1}
            aria-hidden={imageOnly ? undefined : "true"}
            aria-label={imageOnly ? slide.title : undefined}
            draggable={false}
            onClick={onLink}
          />

          {!imageOnly && <>
            <span className="cm-hc-eyebrow">{slide.eyebrow || "Sponsored"}</span>
            {slide.badge && <div className={`cm-hc-badge${Math.max(slide.badge.top.length, slide.badge.bottom.length) > 7 ? " sm" : Math.max(slide.badge.top.length, slide.badge.bottom.length) > 5 ? " md" : ""}`} aria-hidden="true">
              <span>{slide.badge.top}{slide.badge.bottom && <><br />{slide.badge.bottom}</>}</span>
            </div>}

            <div className="cm-hc-txt">
              <h2 className={`cm-hc-title cm-hc-title--${slide.size}`} aria-label={slide.title}>
                {slide.lines.map((line, k) => <span className="cm-hc-ln" key={k}>
                  <span style={{ "--d": `${(0.08 + k * 0.09).toFixed(2)}s` } as CSSProperties}>{line}</span>
                </span>)}
              </h2>
              {slide.description && <p className="cm-hc-sub">{slide.description}</p>}
              <div className="cm-hc-acts">
                <Link className="cm-hc-cta" href={slide.href} tabIndex={on ? 0 : -1} draggable={false} onClick={onLink}>
                  {cta}
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
                </Link>
                {slide.code && <button type="button" className="cm-hc-code" tabIndex={on ? 0 : -1} onClick={(event) => copyCode(event, slide.code!)}>
                  {copied === slide.code ? "Copied ✓" : <>Code <b>{slide.code}</b></>}
                </button>}
              </div>
            </div>
          </>}
        </article>;
      })}
    </div>
  </section>;
}