"use client";

import { useEffect, useRef, useState } from "react";
import { getRatingDisplay } from "@/lib/vendor-share-rating";
import { generateVendorShareQr } from "@/lib/vendor-share-qr";
import { vendorShareCardDownloadMode } from "@/lib/vendor-share-card-download";
import { SHARE_CARDS, ShareCard, type ShareCardFormat } from "./vendor-share-card";

type Props = {
  slug: string;
  businessName: string;
  storeUrl: string;
  logoSrc: string | null;
  ratingAverage: number | null;
  reviewCount: number | null;
};

type ExportSelection = { cardId: string; format: ShareCardFormat } | null;

const FORMATS: ShareCardFormat[] = ["r34", "r916"];

function nextPaint() {
  return new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });
}

function waitForImageLoad(image: HTMLImageElement) {
  if (image.complete) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      cleanUp();
      reject(new Error("An image took too long to load."));
    }, 30_000);
    const cleanUp = () => {
      window.clearTimeout(timer);
      image.removeEventListener("load", finish);
      image.removeEventListener("error", finish);
    };
    const finish = () => {
      cleanUp();
      resolve();
    };
    image.addEventListener("load", finish, { once: true });
    image.addEventListener("error", finish, { once: true });
  });
}

async function waitForCardImages(card: HTMLElement) {
  await Promise.all(Array.from(card.querySelectorAll("img"), waitForImageLoad));
  await nextPaint();
  const images = Array.from(card.querySelectorAll("img"));
  await Promise.all(images.map((image) => image.decode()));
  if (images.some((image) => image.naturalWidth === 0 || image.naturalHeight === 0)) {
    throw new Error("A card image could not be decoded.");
  }
}

function pngSize(dataUrl: string) {
  const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  const binary = atob(base64);
  if (binary.length < 24) throw new Error("The card renderer returned an invalid PNG.");
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  return { width: view.getUint32(16), height: view.getUint32(20), base64 };
}

function safeSlug(slug: string) {
  return slug.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "shop";
}

function CopyIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M8 8V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-3M5 8h9a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2Z" />
  </svg>;
}

export function VendorShare({ slug, businessName, storeUrl, logoSrc, ratingAverage, reviewCount }: Props) {
  const [format, setFormat] = useState<ShareCardFormat>("r34");
  const [selectedIds, setSelectedIds] = useState<string[]>(() => SHARE_CARDS.map((card) => card.id));
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [qrError, setQrError] = useState("");
  const [exportSelection, setExportSelection] = useState<ExportSelection>(null);
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [copyMessage, setCopyMessage] = useState("");
  const exportHostRef = useRef<HTMLDivElement>(null);
  const rating = getRatingDisplay({ average: ratingAverage, count: reviewCount });
  const selectedCards = SHARE_CARDS.filter((card) => selectedIds.includes(card.id));
  const message = `🍽 ${businessName} is on Fetcha! Order for delivery or collection 👉 ${storeUrl}`;
  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(message)}`;

  useEffect(() => {
    let active = true;
    setQrDataUrl(null);
    setQrError("");
    void generateVendorShareQr(storeUrl).then((dataUrl) => {
      if (active) setQrDataUrl(dataUrl);
    }).catch((error: unknown) => {
      console.error("Could not generate the vendor share-card QR code.", error);
      if (active) setQrError("Could not generate the store QR code. Please refresh and try again.");
    });
    return () => { active = false; };
  }, [storeUrl]);

  function toggleCard(cardId: string) {
    setSelectedIds((current) => current.includes(cardId)
      ? current.filter((id) => id !== cardId)
      : [...current, cardId]);
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(storeUrl);
      setCopyMessage("Store link copied.");
    } catch (error) {
      console.error("Could not copy the vendor storefront link.", error);
      setCopyMessage("Could not copy the link. Select and copy it below.");
    }
  }

  async function downloadCards() {
    if (!selectedCards.length || !qrDataUrl || downloading) return;
    const downloadMode = vendorShareCardDownloadMode(selectedCards.length);
    setDownloading(true);
    setErrorMessage("");
    setProgress("Preparing selected cards…");

    try {
      const [imageRenderer, zipModule] = await Promise.all([
        import("html-to-image"),
        downloadMode === "zip" ? import("jszip") : Promise.resolve(null),
      ]);
      const zip = zipModule ? new zipModule.default() : null;
      const total = selectedCards.length * FORMATS.length;
      let completed = 0;
      await document.fonts.ready;

      for (const card of selectedCards) {
        for (const exportFormat of FORMATS) {
          setProgress(`Rendering ${card.style} · ${exportFormat === "r34" ? "3:4" : "9:16"} (${completed + 1} of ${total})…`);
          setExportSelection({ cardId: card.id, format: exportFormat });
          await nextPaint();

          const element = exportHostRef.current?.querySelector<HTMLElement>(`[data-card-id="${card.id}"]`);
          if (!element) throw new Error(`Could not prepare the ${card.style} card for export.`);
          const width = 1080;
          const height = exportFormat === "r34" ? 1440 : 1920;
          const bounds = element.getBoundingClientRect();
          if (Math.round(bounds.width) !== width || Math.round(bounds.height) !== height) {
            throw new Error(`The ${card.style} card rendered at an unexpected size (${Math.round(bounds.width)}×${Math.round(bounds.height)}).`);
          }

          await waitForCardImages(element);
          const dataUrl = await imageRenderer.toPng(element, {
            width,
            height,
            canvasWidth: width,
            canvasHeight: height,
            pixelRatio: 1,
            cacheBust: true,
          });
          const image = pngSize(dataUrl);
          if (image.width !== width || image.height !== height) {
            throw new Error(`The ${card.style} export has the wrong pixel size (${image.width}×${image.height}).`);
          }
          const ratioName = exportFormat === "r34" ? "3x4" : "9x16";
          const filename = `${safeSlug(slug)}-${card.id}-${ratioName}.png`;
          if (zip) {
            zip.file(filename, image.base64, { base64: true });
          } else {
            const anchor = document.createElement("a");
            anchor.href = dataUrl;
            anchor.download = filename;
            anchor.click();
            await new Promise<void>((resolve) => window.setTimeout(resolve, 150));
          }
          completed += 1;
          setProgress(`Rendered ${completed} of ${total} card images.`);
        }
      }

      if (zip) {
        setProgress("Creating ZIP…");
        const archive = await zip.generateAsync({ type: "blob" }, ({ percent }) => {
          setProgress(`Creating ZIP… ${Math.round(percent)}%`);
        });
        const objectUrl = URL.createObjectURL(archive);
        const anchor = document.createElement("a");
        anchor.href = objectUrl;
        anchor.download = `${safeSlug(slug)}-share-cards.zip`;
        anchor.click();
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000);
        setProgress(`Downloaded a ZIP with ${total} share card images.`);
      } else {
        setProgress(`Downloaded ${total} individual PNG images.`);
      }
    } catch (error) {
      console.error("Could not export vendor share cards.", error);
      setErrorMessage(error instanceof Error ? error.message : "The share-card images could not be downloaded.");
      setProgress("");
    } finally {
      setExportSelection(null);
      setDownloading(false);
    }
  }

  return <main className="vendor-share-cards-page" data-theme="light">
    <div className="wrap">
      <header className="bar">
        <div className="grow">
          <h1>Share My Shop</h1>
          <p className="sub">Choose cards to share, then tap Download. More than four selected cards download as a ZIP.</p>
        </div>
        <div className="seg" role="group" aria-label="Preview format">
          <button type="button" aria-pressed={format === "r34"} onClick={() => setFormat("r34")}>3:4</button>
          <button type="button" aria-pressed={format === "r916"} onClick={() => setFormat("r916")}>9:16</button>
        </div>
      </header>

      <div className="selection-toolbar">
        <div className="selection-actions">
          <button type="button" className="btn btn-select-all" aria-pressed={selectedIds.length === SHARE_CARDS.length} onClick={() => setSelectedIds(SHARE_CARDS.map((card) => card.id))}>Select all</button>
          <button type="button" className="btn btn-clear" onClick={() => setSelectedIds([])} disabled={!selectedIds.length}>Clear</button>
        </div>
        <span className="selection-count" aria-live="polite">{selectedCards.length} selected</span>
        <button type="button" className="btn btn-primary" onClick={() => void downloadCards()} disabled={!selectedCards.length || !qrDataUrl || downloading}>
          {downloading ? "Preparing…" : "Download"}
        </button>
      </div>

      {qrError && <p className="export-status export-error" role="alert">{qrError}</p>}
      {errorMessage && <p className="export-status export-error" role="alert">{errorMessage}</p>}
      {(progress || copyMessage) && <p className="export-status" role="status">{progress || copyMessage}</p>}

      <div className="share-link-actions">
        <a className="btn btn-whatsapp" href={whatsappUrl} target="_blank" rel="noopener noreferrer">Share on WhatsApp</a>
      </div>
      <div className="storefront-link">
        <label htmlFor="vendor-storefront-url">Your storefront link</label>
        <div className="storefront-link-field">
          <input id="vendor-storefront-url" readOnly value={storeUrl} onFocus={(event) => event.currentTarget.select()} />
          <button className="storefront-link-copy" type="button" aria-label="Copy store link" title="Copy store link" onClick={() => void copyLink()}>
            <CopyIcon />
          </button>
        </div>
      </div>

      <section className="grid" aria-label="Share card templates">
        {SHARE_CARDS.map((card) => {
          const selected = selectedIds.includes(card.id);
          return <button
            key={card.id}
            type="button"
            className="thumb"
            aria-label={`${selected ? "Deselect" : "Select"} ${businessName} ${card.style} share card`}
            aria-pressed={selected}
            onClick={() => toggleCard(card.id)}
          >
            <ShareCard card={card} format={format} vendorName={businessName} logoSrc={logoSrc} rating={rating} qrDataUrl={qrDataUrl} />
            <div className="cap"><b>{businessName}</b><span>{selected ? "✓ Selected" : card.style}</span></div>
          </button>;
        })}
      </section>

      <div className="export-host" ref={exportHostRef} aria-hidden="true">
        {exportSelection && <ShareCard
          card={SHARE_CARDS.find((card) => card.id === exportSelection.cardId) ?? SHARE_CARDS[0]}
          format={exportSelection.format}
          vendorName={businessName}
          logoSrc={logoSrc}
          rating={rating}
          qrDataUrl={qrDataUrl}
        />}
      </div>
    </div>
  </main>;
}
