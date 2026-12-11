"use client";

import Link from "next/link";
import Image from "next/image";
import { useEffect, useState } from "react";

export function VendorShare({ slug, businessName }: { slug: string; businessName: string }) {
  const [format, setFormat] = useState<"portrait" | "landscape">("portrait");
  const [message, setMessage] = useState("");
  const [copying, setCopying] = useState(false);
  const [origin, setOrigin] = useState(process.env.NEXT_PUBLIC_APP_URL ?? "");
  useEffect(() => setOrigin(window.location.origin), []);
  const link = `${origin}/v/${slug}?ref=poster`;
  const image = `/api/vendors/${slug}/poster?format=${format}&output=png`;
  const qr = `/api/vendors/${slug}/poster?format=${format}&output=qr`;
  const encoded = encodeURIComponent(`🍽 ${businessName} is on FreshMade! Order for delivery or collection 👉 ${link}`);

  async function copyLink() {
    if (copying) return;
    setCopying(true);
    try {
      await navigator.clipboard.writeText(link);
      setMessage("Link copied.");
    } catch { setMessage("Could not copy the link. Select and copy it below."); }
    finally { setCopying(false); }
  }

  function download() {
    const anchor = document.createElement("a");
    anchor.href = image;
    anchor.download = `${slug}-freshamade-poster.png`;
    anchor.click();
  }

  return <main className="vendor-page mx-auto max-w-xl px-4 py-6 pb-32">
    <Link href="/vendor" className="font-bold text-[var(--primary-700)]">{"<"} Vendor home</Link>
    <p className="vendor-page-kicker">Tell your neighbours</p>
    <h1 className="my-5 text-3xl font-black">Share your business</h1>
    <div className="mb-4 grid grid-cols-2 gap-2">{(["portrait", "landscape"] as const).map((value) => <button key={value} className={`btn ${format === value ? "btn-primary" : "btn-secondary"}`} onClick={() => setFormat(value)}>{value === "portrait" ? "Portrait" : "Landscape"}</button>)}</div>
    <figure className={`vendor-share-poster vendor-share-poster--${format}`} aria-label={`${businessName} shop poster`}>
      <div className="vendor-share-brand">
        <span className="vendor-share-brand-mark" aria-hidden><svg viewBox="0 0 24 24"><path d="M5 19C5 10 10 5 20 4c0 10-4 15-13 15z" /><path d="m5 19 7-7" /></svg></span>
        <span><strong>FreshMade</strong><small>LOCAL FOOD, MADE CLOSE</small></span>
      </div>
      <div className="vendor-share-copy">
        <span className="vendor-share-eyebrow">YOUR NEIGHBOURHOOD FAVOURITE</span>
        <h2>{businessName}</h2>
        <p>Good food, made with care and found close to home.</p>
        <div className="vendor-share-tags"><span>LOCAL SHOP</span><span>ON FRESHMADE</span></div>
      </div>
      <div className="vendor-share-illustration" aria-hidden>
        <svg viewBox="0 0 180 140">
          <circle cx="92" cy="73" r="61" fill="#d2e4aa" />
          <ellipse cx="92" cy="81" rx="47" ry="34" fill="#fff" />
          <ellipse cx="92" cy="81" rx="34" ry="23" fill="#f3a712" />
          <path d="M67 82c10-18 25-18 35-2 8-11 17-11 25-2-2 16-14 26-35 26-12 0-21-7-25-22Z" fill="#71a43f" />
          <circle cx="81" cy="76" r="5" fill="#c8532b" />
          <circle cx="105" cy="89" r="4" fill="#c8532b" />
          <path d="M65 36c12 7 19 17 20 29M122 37c-9 8-14 18-13 29" fill="none" stroke="#4a7324" strokeWidth="5" strokeLinecap="round" />
        </svg>
      </div>
      <div className="vendor-share-qr-card">
        <div className="vendor-share-qr">
          <Image src={qr} alt={`QR code to open ${businessName}'s FreshMade menu`} fill sizes="(max-width: 480px) 108px, 132px" unoptimized />
        </div>
        <span><strong>SCAN TO OPEN THE MENU</strong><small>Order on FreshMade</small></span>
      </div>
      <figcaption className="vendor-share-footer">{link.replace(/^https?:\/\//, "")}</figcaption>
    </figure>
    <div className="mt-4 grid grid-cols-2 gap-3"><a className="btn btn-secondary" href={`https://wa.me/?text=${encoded}`} target="_blank" rel="noreferrer">Share on WhatsApp</a><button type="button" className="btn btn-primary" onClick={download}>Download image</button><button type="button" className="btn btn-secondary" aria-busy={copying} disabled={copying} onClick={() => void copyLink()}>{copying ? "Copying…" : "Copy link"}</button><a className="btn btn-secondary" href={`/api/vendors/${slug}/poster/pdf`} download>Print A5 PDF</a></div>
    <label className="mt-4 block text-sm font-semibold">Your storefront link<input className="field mt-1" readOnly value={link} onFocus={(event) => event.currentTarget.select()} /></label>
    {message && <p className="mt-3 text-sm text-[var(--primary-700)]" role="status">{message}</p>}
  </main>;
}
