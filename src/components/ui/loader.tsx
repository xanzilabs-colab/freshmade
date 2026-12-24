"use client";

import { useEffect, useState } from "react";

type LoaderProps = {
  size?: number;
  label?: string;
  fullScreen?: boolean;
  className?: string;
  delay?: number;
};

export function Loader({
  size = 160,
  label = "Fetching your order...",
  fullScreen = false,
  className = "",
  delay = 200,
}: LoaderProps) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(true), delay);
    return () => window.clearTimeout(timer);
  }, [delay]);

  if (!visible) return null;

  return <span
    className={`fm-loader${fullScreen ? " fm-loader--fullscreen" : ""}${className ? ` ${className}` : ""}`}
    role="status"
    aria-live="polite"
  >
    <span className="fm-loader-content">
      <picture>
        <source srcSet="/assets/loader/fetcha-runner-static-brand.svg" media="(prefers-reduced-motion: reduce)" />
        <img src="/assets/loader/fetcha-runner-loader-brand.svg" alt="Loading" style={{ width: size, height: "auto" }} />
      </picture>
      {label && <span className="fm-loader-label">{label}</span>}
    </span>
  </span>;
}
