"use client";

import type { ReactNode } from "react";
import { useEffect } from "react";
import { initTomTom } from "@/lib/maps/tomtom";

export function TomTomProvider({ children }: { children: ReactNode }) {
  useEffect(() => {
    initTomTom();
  }, []);

  return <>{children}</>;
}
