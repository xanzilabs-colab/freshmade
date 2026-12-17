"use client";

import { useEffect, useRef, useState } from "react";
import { autocomplete, isTomTomAvailable, type MapPoint, type TomTomSuggestion } from "@/lib/maps/tomtom";

export function useTomTomAutocomplete(input: string, locationBias?: MapPoint | null) {
  const biasLat = locationBias?.lat ?? -24.315768;
  const biasLng = locationBias?.lng ?? 29.466304;
  const requestId = useRef(0);
  const [suggestions, setSuggestions] = useState<TomTomSuggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState("");
  const [hasSearched, setHasSearched] = useState(false);

  useEffect(() => {
    const query = input.trim();
    const currentRequest = ++requestId.current;
    if (query.length < 3) {
      setSuggestions([]);
      setSearching(false);
      setError("");
      setHasSearched(false);
      return;
    }

    if (!isTomTomAvailable()) {
      setSuggestions([]);
      setSearching(false);
      setHasSearched(true);
      setError("Address suggestions are unavailable. Type the address or choose a pin on the map.");
      return;
    }

    const controller = new AbortController();
    setSuggestions([]);
    setSearching(true);
    setError("");
    setHasSearched(false);
    const timer = window.setTimeout(() => {
      void autocomplete(query, { lat: biasLat, lng: biasLng }, controller.signal, setError).then((results) => {
        if (requestId.current !== currentRequest || controller.signal.aborted) return;
        setSuggestions(results ?? []);
        setHasSearched(true);
      }).finally(() => {
        if (requestId.current === currentRequest && !controller.signal.aborted) setSearching(false);
      });
    }, 300);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
      requestId.current += 1;
    };
  }, [biasLat, biasLng, input]);

  return { suggestions, searching, error, hasSearched };
}
