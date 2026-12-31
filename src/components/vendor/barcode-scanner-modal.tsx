"use client";

import { useEffect, useRef, useState } from "react";
import { BarcodeFormat, DecodeHintType } from "@zxing/library";
import { BrowserMultiFormatReader } from "@zxing/browser";
import { isSupportedBarcode, normalizeBarcode } from "@/lib/barcode-lookup";

const supportedBarcodeFormats: BarcodeFormat[] = [
  BarcodeFormat.EAN_13,
  BarcodeFormat.EAN_8,
  BarcodeFormat.UPC_A,
  BarcodeFormat.UPC_E,
];

function createBarcodeReader() {
  const hints = new Map<DecodeHintType, unknown>();
  hints.set(DecodeHintType.POSSIBLE_FORMATS, supportedBarcodeFormats);
  hints.set(DecodeHintType.TRY_HARDER, true);
  return new BrowserMultiFormatReader(hints);
}

export function BarcodeScannerModal({
  onDetected,
  onClose,
}: {
  onDetected: (barcode: string) => void;
  onClose: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const controlsRef = useRef<{ stop: () => void } | null>(null);
  const handledRef = useRef(false);
  const imageScanBusyRef = useRef(false);
  const [message, setMessage] = useState("");
  const [imageScanBusy, setImageScanBusy] = useState(false);

  async function scanBarcodeImage(file?: File) {
    if (!file) return;
    if (file.size > 12 * 1024 * 1024) {
      setMessage("Choose a barcode image smaller than 12 MB.");
      return;
    }
    imageScanBusyRef.current = true;
    setImageScanBusy(true);
    setMessage("Scanning image for an EAN/UPC barcode…");
    const imageUrl = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = imageUrl;
      await image.decode();
      const result = await createBarcodeReader().decodeFromImageElement(image);
      const decodedBarcode = result.getText();
      const barcode = normalizeBarcode(decodedBarcode);
      if (!supportedBarcodeFormats.includes(result.getBarcodeFormat()) || !isSupportedBarcode(barcode)) {
        setMessage("The image did not contain a valid EAN/UPC barcode. Printed text is ignored.");
        return;
      }
      if (handledRef.current) return;
      handledRef.current = true;
      controlsRef.current?.stop();
      onDetected(decodedBarcode);
    } catch (reason) {
      if (!handledRef.current) {
        setMessage(reason instanceof Error && reason.name !== "NotFoundException"
          ? `Could not decode this image: ${reason.message}`
          : "No EAN/UPC barcode was detected. Try a clear, close-up barcode image; printed text is ignored.");
      }
    } finally {
      URL.revokeObjectURL(imageUrl);
      imageScanBusyRef.current = false;
      setImageScanBusy(false);
    }
  }

  useEffect(() => {
    let active = true;
    let stopWhenReady = false;
    const reader = createBarcodeReader();

    void reader.decodeFromConstraints(
      { audio: false, video: { facingMode: { ideal: "environment" } } },
      videoRef.current ?? undefined,
      (result, error) => {
        if (!active || handledRef.current || imageScanBusyRef.current) return;
        if (result) {
          const decodedBarcode = result.getText();
          const barcode = normalizeBarcode(decodedBarcode);
          if (!supportedBarcodeFormats.includes(result.getBarcodeFormat()) || !isSupportedBarcode(barcode)) return;
          handledRef.current = true;
          stopWhenReady = true;
          controlsRef.current?.stop();
          onDetected(decodedBarcode);
          return;
        }
        if (error && error.name !== "NotFoundException") {
          setMessage("The camera could not read a barcode. Adjust the lighting and try again.");
        }
      },
    ).then((controls) => {
      controlsRef.current = controls;
      if (stopWhenReady || !active) controls.stop();
    }).catch((error: unknown) => {
      if (!active) return;
      setMessage(error instanceof Error
        ? `Could not open the camera: ${error.message}`
        : "Could not open the camera. Check camera permission and try again.");
    });

    return () => {
      active = false;
      controlsRef.current?.stop();
      controlsRef.current = null;
    };
  }, [onDetected]);

  return <div className="cm-electronics-scanner-backdrop" role="presentation" onMouseDown={(event) => {
    if (event.target === event.currentTarget) onClose();
  }}>
    <section className="cm-electronics-scanner" role="dialog" aria-modal="true" aria-labelledby="electronics-scanner-title">
      <header>
        <h2 id="electronics-scanner-title">Scan product barcode</h2>
        <button type="button" onClick={onClose} aria-label="Close barcode scanner">×</button>
      </header>
      <video ref={videoRef} autoPlay muted playsInline aria-label="Rear camera barcode preview" />
      <p className="cm-electronics-scanner-help">Only EAN-13, EAN-8, UPC-A, and UPC-E barcode patterns are read. Printed text is ignored.</p>
      {message && <p className="cm-electronics-scanner-error" role="alert">{message}</p>}
      <label className="cm-button cm-button--secondary w-full">
        {imageScanBusy ? "Scanning barcode image…" : "Scan barcode from image"}
        <input
          className="sr-only"
          type="file"
          accept="image/*"
          capture="environment"
          disabled={imageScanBusy}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            void scanBarcodeImage(file);
          }}
        />
      </label>
      <button type="button" className="cm-button cm-button--secondary w-full" onClick={onClose}>Enter barcode manually</button>
    </section>
  </div>;
}
