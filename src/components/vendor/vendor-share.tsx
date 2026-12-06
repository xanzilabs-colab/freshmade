"use client";

import Link from "next/link";
import Image from "next/image";
import { useEffect, useState } from "react";

export function VendorShare({ slug, businessName }: { slug: string; businessName: string }) {
  const [format, setFormat] = useState<"portrait" | "landscape">("portrait");
  const [message, setMessage] = useState("");
  const [origin, setOrigin] = useState(process.env.NEXT_PUBLIC_APP_URL ?? "");
  useEffect(() => setOrigin(window.location.origin), []);
  const link = `${origin}/v/${slug}?ref=poster`;
  const image = `/api/vendors/${slug}/poster?format=${format}&output=png`;
  const encoded = encodeURIComponent(`🍽 ${businessName} is on Freshamade! Order for delivery or collection 👉 ${link}`);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link);
      setMessage("Link copied.");
    } catch { setMessage("Could not copy the link. Select and copy it below."); }
  }

  function download() {
    const anchor = document.createElement("a");
    anchor.href = image;
    anchor.download = `${slug}-freshamade-poster.png`;
    anchor.click();
  }

  return <main className="vendor-page mx-auto max-w-xl px-4 py-6 pb-32">
    <Link href="/vendor" className="font-bold text-[var(--primary-700)]">← Vendor home</Link>
    <p className="vendor-page-kicker">Tell your neighbours</p>
    <h1 className="my-5 text-3xl font-black">Share your business</h1>
    <div className="mb-4 grid grid-cols-2 gap-2">{(["portrait", "landscape"] as const).map((value) => <button key={value} className={`btn ${format === value ? "btn-primary" : "btn-secondary"}`} onClick={() => setFormat(value)}>{value === "portrait" ? "Portrait" : "Landscape"}</button>)}</div>
    <div className="card relative mx-auto max-h-[60vh] overflow-hidden p-3" style={{ aspectRatio: format === "portrait" ? "4 / 5" : "16 / 9" }}><Image className="rounded-xl object-contain" src={image} alt={`${businessName} Freshamade poster`} fill sizes="(max-width: 480px) 100vw, 480px" unoptimized /></div>
    <div className="mt-4 grid grid-cols-2 gap-3"><a className="btn btn-secondary" href={`https://wa.me/?text=${encoded}`} target="_blank" rel="noreferrer">Share on WhatsApp</a><button className="btn btn-primary" onClick={download}>Download image</button><button className="btn btn-secondary" onClick={() => void copyLink()}>Copy link</button><a className="btn btn-secondary" href={`/api/vendors/${slug}/poster/pdf`} download>Print A5 PDF</a></div>
    <label className="mt-4 block text-sm font-semibold">Your storefront link<input className="field mt-1" readOnly value={link} onFocus={(event) => event.currentTarget.select()} /></label>
    {message && <p className="mt-3 text-sm text-[var(--primary-700)]" role="status">{message}</p>}
  </main>;
}
