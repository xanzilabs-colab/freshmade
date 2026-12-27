"use client";

import { useEffect, useRef, useState } from "react";
import { BarcodeFormat, DecodeHintType } from "@zxing/library";
import { BrowserMultiFormatReader } from "@zxing/browser";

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
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    let stopWhenReady = false;
    const hints = new Map<DecodeHintType, unknown>();
    hints.set(DecodeHintType.POSSIBLE_FORMATS, [
      BarcodeFormat.EAN_13,
      BarcodeFormat.EAN_8,
      BarcodeFormat.UPC_A,
      BarcodeFormat.UPC_E,
    ]);
    const reader = new BrowserMultiFormatReader(hints);

    void reader.decodeFromConstraints(
      { audio: false, video: { facingMode: { ideal: "environment" } } },
      videoRef.current ?? undefined,
      (result, error) => {
        if (!active || handledRef.current) return;
        if (result) {
          handledRef.current = true;
          stopWhenReady = true;
          controlsRef.current?.stop();
          onDetected(result.getText());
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
      <p className="cm-electronics-scanner-help">Hold an EAN-13, EAN-8, UPC-A, or UPC-E barcode inside the camera view.</p>
      {message && <p className="cm-electronics-scanner-error" role="alert">{message}</p>}
      <button type="button" className="cm-button cm-button--secondary w-full" onClick={onClose}>Enter barcode manually</button>
    </section>
  </div>;
}
