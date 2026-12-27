"use client";

import { useEffect, useState } from "react";
import LandingHome from "@/components/landing-home";
import { landingDocumentTitle, resolveLandingRoute, type LandingRoute } from "@/components/landing-documents";

export default function LandingPage({ orderAppEnabled }: { orderAppEnabled: boolean }) {
  const [route, setRoute] = useState<LandingRoute | null>(null);
  const [pendingSection, setPendingSection] = useState<string | null>(null);

  useEffect(() => {
    function updateRoute() {
      const hash = window.location.hash;
      const nextRoute = resolveLandingRoute(hash);
      setRoute(nextRoute);
      setPendingSection(nextRoute ? null : hash.replace(/^#\/?/, "") || null);
    }

    window.addEventListener("hashchange", updateRoute);
    updateRoute();
    return () => window.removeEventListener("hashchange", updateRoute);
  }, []);

  useEffect(() => {
    document.body.classList.toggle("is-legal", route !== null);
    document.body.classList.toggle("is-landing", route === null);
    document.title = route ? landingDocumentTitle(route) : "Fetcha — Food, groceries, errands and parcels, delivered";
    if (route) window.scrollTo(0, 0);

    return () => {
      document.body.classList.remove("is-legal");
      document.body.classList.remove("is-landing");
    };
  }, [route]);

  useEffect(() => {
    if (route || !pendingSection) return;
    const frame = window.requestAnimationFrame(() => {
      document.getElementById(pendingSection)?.scrollIntoView({ behavior: "smooth", block: "start" });
      setPendingSection(null);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [pendingSection, route]);

  return <LandingHome route={route} orderAppEnabled={orderAppEnabled} />;
}
