"use client";

import { APILoadingStatus, useApiLoadingStatus, useMapsLibrary } from "@vis.gl/react-google-maps";
import { useEffect, useRef, useState } from "react";

export type GooglePlaceSuggestion = {
  placeId: string;
  label: string;
  prediction: google.maps.places.PlacePrediction;
};

export type GooglePlaceDetails = {
  placeId: string;
  formattedAddress: string;
  street: string;
  suburb: string;
  city: string;
  postalCode: string;
  lat: number;
  lng: number;
};

const DEFAULT_BIAS = { lat: -24.305, lng: 29.465 };
const hasGoogleMapsKey = Boolean(process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY?.trim());

export function useGooglePlacesAutocomplete(
  input: string,
  locationBias?: { lat: number; lng: number } | null,
) {
  const places = useMapsLibrary("places");
  const apiStatus = useApiLoadingStatus();
  const biasLat = locationBias?.lat ?? DEFAULT_BIAS.lat;
  const biasLng = locationBias?.lng ?? DEFAULT_BIAS.lng;
  const tokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const requestId = useRef(0);
  const [suggestions, setSuggestions] = useState<GooglePlaceSuggestion[]>([]);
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
      tokenRef.current = null;
      return;
    }

    if (!places) {
      if (apiStatus === APILoadingStatus.FAILED || apiStatus === APILoadingStatus.AUTH_FAILURE) {
        setSuggestions([]);
        setSearching(false);
        setHasSearched(true);
        setError("Address search is unavailable. Continue with the map pin.");
        return;
      }
      setSearching(hasGoogleMapsKey);
      setHasSearched(!hasGoogleMapsKey);
      setError(hasGoogleMapsKey ? "" : "Google Maps is not configured for this deployment.");
      if (!hasGoogleMapsKey) return;
      const timer = window.setTimeout(() => {
        setSearching(false);
        setHasSearched(true);
        setError("Address search is unavailable. Continue with the map pin.");
      }, 5_000);
      return () => window.clearTimeout(timer);
    }

    setHasSearched(false);
    setSuggestions([]);
    const timer = window.setTimeout(() => {
      setSearching(true);
      setError("");
      tokenRef.current ??= new places.AutocompleteSessionToken();
      const requestTimeout = window.setTimeout(() => {
        if (requestId.current !== currentRequest) return;
        requestId.current += 1;
        setSuggestions([]);
        setSearching(false);
        setHasSearched(true);
        setError("Address search timed out. Continue with the map pin.");
      }, 5_000);
      void places.AutocompleteSuggestion.fetchAutocompleteSuggestions({
        input: query,
        sessionToken: tokenRef.current,
        includedRegionCodes: ["za"],
        locationBias: { center: { lat: biasLat, lng: biasLng }, radius: 50_000 },
      }).then(({ suggestions: results }) => {
        if (requestId.current !== currentRequest) return;
        setHasSearched(true);
        setSuggestions(results.flatMap((result) => {
          const prediction = result.placePrediction;
          if (!prediction?.placeId) return [];
          return [{ placeId: prediction.placeId, label: prediction.text.toString(), prediction }];
        }));
      }).catch(() => {
        if (requestId.current !== currentRequest) return;
        setSuggestions([]);
        setHasSearched(true);
        setError("Address search is unavailable. Continue with the map pin.");
      }).finally(() => {
        window.clearTimeout(requestTimeout);
        if (requestId.current === currentRequest) setSearching(false);
      });
    }, 300);

    return () => {
      window.clearTimeout(timer);
      requestId.current += 1;
    };
  }, [apiStatus, biasLat, biasLng, input, places]);

  async function fetchPlaceDetails(suggestion: GooglePlaceSuggestion): Promise<GooglePlaceDetails> {
    if (!places) throw new Error("Google address search is still loading. Please try again.");
    const place = suggestion.prediction.toPlace();
    try {
      await place.fetchFields({
        fields: ["id", "displayName", "formattedAddress", "location", "addressComponents"],
      });
    } finally {
      tokenRef.current = new places.AutocompleteSessionToken();
    }

    const location = place.location;
    const lat = location?.lat();
    const lng = location?.lng();
    if (lat === undefined || lng === undefined || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      throw new Error("Google did not return map coordinates for that address. Choose the location on the map.");
    }

    const component = (...types: string[]) => place.addressComponents?.find((item) =>
      types.some((type) => item.types.includes(type)),
    )?.longText ?? "";
    const street = [component("street_number"), component("route")].filter(Boolean).join(" ");
    const suburb = component("sublocality_level_1", "sublocality", "neighborhood");
    const city = component("locality", "postal_town", "administrative_area_level_2");
    const postalCode = component("postal_code");

    return {
      placeId: place.id ?? suggestion.placeId,
      formattedAddress: place.formattedAddress ?? place.displayName ?? suggestion.label,
      street,
      suburb,
      city,
      postalCode,
      lat,
      lng,
    };
  }

  return { suggestions, searching, error, hasSearched, fetchPlaceDetails };
}
