import { TomTomConfig } from "@tomtom-org/maps-sdk/core";
import type { TomTomMap } from "@tomtom-org/maps-sdk/map";
import { loadMapLibre } from "./maplibre-worker";

export type MapPoint = { lat: number; lng: number };
export type MapBounds = { south: number; west: number; north: number; east: number };
export type TomTomSuggestion = {
  id: string;
  label: string;
  formattedAddress: string;
  street: string;
  suburb: string;
  city: string;
  postalCode: string;
  lat: number;
  lng: number;
};
export type TomTomGeocodeResult = Omit<TomTomSuggestion, "id"> & { id: string };
export type TomTomRouteResult = {
  distanceKm: number;
  durationMinutes: number;
  coordinates: [number, number][];
};
export type TomTomStyle = "streetLight" | "streetSatellite";
export type TomTomMapHandle = {
  getCenter: () => MapPoint;
  getZoom: () => number;
  setCenter: (point: MapPoint, zoom?: number) => void;
  setZoom: (zoom: number) => void;
  setStyle: (style: TomTomStyle) => void;
  fitBounds: (bounds: MapBounds) => void;
  setInteractive: (interactive: boolean) => void;
  onMoveEnd: (listener: (point: MapPoint) => void) => () => void;
  onClick: (listener: (point: MapPoint) => void) => () => void;
  addMarker: (point: MapPoint, label: string, title: string, listener?: () => void) => () => void;
  setArea: (bounds: MapBounds | null) => void;
  setRoute: (coordinates: [number, number][] | null) => void;
  resize: () => void;
  destroy: () => void;
};

type TomTomFailure = (message: string) => void;
type TomTomPosition = { lat: number; lon: number };
type TomTomAddress = {
  freeformAddress?: string;
  streetNumber?: string;
  streetName?: string;
  municipalitySubdivision?: string;
  municipality?: string;
  postalCode?: string;
};
type TomTomSearchResult = {
  id?: string;
  type?: string;
  poi?: { name?: string };
  position?: TomTomPosition;
  address?: TomTomAddress;
};
type TomTomSearchResponse = { results?: TomTomSearchResult[] };
type TomTomReverseResponse = { addresses?: { address?: TomTomAddress }[] };
type TomTomRouteResponse = {
  routes?: {
    summary?: { lengthInMeters?: number; travelTimeInSeconds?: number };
    legs?: { points?: { latitude?: number; longitude?: number }[] }[];
  }[];
};
type MapError = { status?: number; statusCode?: number; message?: string; response?: { status?: number } };

const defaultBias: MapPoint = { lat: -24.315768, lng: 29.466304 };
const southAfricaBounds = { south: -35, west: 16, north: -22, east: 33 };
const requestTimeoutMs = 5_000;
let initialized = false;
let missingKeyLogged = false;

function apiKey() {
  return process.env.NEXT_PUBLIC_TOMTOM_API_KEY?.trim() ?? "";
}

export function initTomTom() {
  const key = apiKey();
  if (!key) {
    if (!missingKeyLogged) {
      console.error("NEXT_PUBLIC_TOMTOM_API_KEY is missing. TomTom maps and address search are hidden; manual location entry remains available.");
      missingKeyLogged = true;
    }
    return false;
  }
  if (!initialized) {
    TomTomConfig.instance.put({ apiKey: key, language: "en-GB" });
    initialized = true;
  }
  return true;
}

export function isTomTomAvailable() {
  return initTomTom();
}

function statusFrom(error: unknown) {
  if (typeof error !== "object" || error === null) return undefined;
  const value = error as MapError;
  return value.status ?? value.statusCode ?? value.response?.status;
}

function failureMessage(status?: number) {
  if (status === 401 || status === 403) return "TomTom access is unavailable. Check the map key and continue with manual location entry.";
  if (status === 429) return "TomTom is busy. Please wait a moment or continue with manual location entry.";
  return "TomTom could not load this location. You can continue with the map pin or manual entry.";
}

function reportFailure(status: number | undefined, reason: unknown, onFailure?: TomTomFailure) {
  const message = failureMessage(status);
  console.error("TomTom request failed.", {
    status: status ?? null,
    reason: reason instanceof Error ? reason.message : String(reason),
  });
  onFailure?.(message);
  return message;
}

async function fetchJson<T>(
  path: string,
  params: URLSearchParams,
  signal?: AbortSignal,
  onFailure?: TomTomFailure,
): Promise<T | null> {
  if (!initTomTom()) return null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), requestTimeoutMs);
  const abortFromCaller = () => controller.abort();
  signal?.addEventListener("abort", abortFromCaller, { once: true });

  try {
    params.set("key", apiKey());
    const response = await fetch(`https://api.tomtom.com${path}?${params.toString()}`, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal,
      cache: "no-store",
    });
    if (!response.ok) {
      const reason = `HTTP ${response.status}`;
      reportFailure(response.status, reason, onFailure);
      return null;
    }
    return await response.json() as T;
  } catch (reason) {
    if (signal?.aborted) return null;
    reportFailure(undefined, reason, onFailure);
    return null;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", abortFromCaller);
  }
}

function validSouthAfricanPoint(point: MapPoint) {
  return Number.isFinite(point.lat)
    && Number.isFinite(point.lng)
    && point.lat >= southAfricaBounds.south
    && point.lat <= southAfricaBounds.north
    && point.lng >= southAfricaBounds.west
    && point.lng <= southAfricaBounds.east;
}

function searchResult(result: TomTomSearchResult): TomTomSuggestion | null {
  const lat = result.position?.lat;
  const lng = result.position?.lon;
  if (typeof lat !== "number" || typeof lng !== "number" || !validSouthAfricanPoint({ lat, lng })) return null;
  const address = result.address;
  const street = [address?.streetNumber, address?.streetName].filter(Boolean).join(" ");
  const formattedAddress = address?.freeformAddress ?? result.poi?.name ?? "";
  return {
    id: result.id ?? `${lat},${lng}`,
    label: formattedAddress || result.poi?.name || "Selected location",
    formattedAddress,
    street,
    suburb: address?.municipalitySubdivision ?? "",
    city: address?.municipality ?? "",
    postalCode: address?.postalCode ?? "",
    lat,
    lng,
  };
}

function biasParams(params: URLSearchParams, nearPosition?: MapPoint | null) {
  const bias = nearPosition && validSouthAfricanPoint(nearPosition) ? nearPosition : defaultBias;
  params.set("lat", String(bias.lat));
  params.set("lon", String(bias.lng));
}

export async function autocomplete(
  query: string,
  nearPosition?: MapPoint | null,
  signal?: AbortSignal,
  onFailure?: TomTomFailure,
): Promise<TomTomSuggestion[] | null> {
  const value = query.trim();
  if (value.length < 3 || !initTomTom()) return [];
  const params = new URLSearchParams({
    typeahead: "true",
    limit: "5",
    countrySet: "ZA",
    language: "en-GB",
  });
  biasParams(params, nearPosition);
  const response = await fetchJson<TomTomSearchResponse>(
    `/search/2/search/${encodeURIComponent(value)}.json`,
    params,
    signal,
    onFailure,
  );
  if (!response?.results) return response ? [] : null;
  return response.results.flatMap((result) => {
    const parsed = searchResult(result);
    return parsed ? [parsed] : [];
  });
}

export async function geocode(
  address: string,
  nearPosition?: MapPoint | null,
  onFailure?: TomTomFailure,
): Promise<TomTomGeocodeResult | null> {
  const query = address.trim();
  if (!query || !initTomTom()) return null;
  const params = new URLSearchParams({ countrySet: "ZA", language: "en-GB", limit: "1" });
  biasParams(params, nearPosition);
  const response = await fetchJson<TomTomSearchResponse>(
    `/search/2/geocode/${encodeURIComponent(query)}.json`,
    params,
    undefined,
    onFailure,
  );
  const result = response?.results?.[0];
  return result ? searchResult(result) : null;
}

export async function reverseGeocode(
  lat: number,
  lng: number,
  signal?: AbortSignal,
  onFailure?: TomTomFailure,
): Promise<TomTomGeocodeResult | null> {
  const point = { lat, lng };
  if (!validSouthAfricanPoint(point) || !initTomTom()) return null;
  const params = new URLSearchParams({ language: "en-GB" });
  const response = await fetchJson<TomTomReverseResponse>(
    `/search/2/reverseGeocode/${lat},${lng}.json`,
    params,
    signal,
    onFailure,
  );
  const address = response?.addresses?.[0]?.address;
  const formattedAddress = address?.freeformAddress;
  if (!formattedAddress) return null;
  const street = [address.streetNumber, address.streetName].filter(Boolean).join(" ");
  return {
    id: `${lat},${lng}`,
    label: formattedAddress,
    formattedAddress,
    street,
    suburb: address.municipalitySubdivision ?? "",
    city: address.municipality ?? "",
    postalCode: address.postalCode ?? "",
    lat,
    lng,
  };
}

export async function route(
  from: MapPoint,
  to: MapPoint,
  onFailure?: TomTomFailure,
  signal?: AbortSignal,
): Promise<TomTomRouteResult | null> {
  if (!validSouthAfricanPoint(from) || !validSouthAfricanPoint(to) || !initTomTom()) return null;
  const params = new URLSearchParams({ travelMode: "car", routeType: "fastest", language: "en-GB" });
  const response = await fetchJson<TomTomRouteResponse>(
    `/routing/1/calculateRoute/${from.lat},${from.lng}:${to.lat},${to.lng}/json`,
    params,
    signal,
    onFailure,
  );
  const result = response?.routes?.[0];
  const distanceMeters = result?.summary?.lengthInMeters;
  const durationSeconds = result?.summary?.travelTimeInSeconds;
  if (typeof distanceMeters !== "number" || typeof durationSeconds !== "number") return null;
  const coordinates = (result?.legs ?? []).flatMap((leg) => leg.points ?? []).flatMap((point) => {
    if (typeof point.latitude !== "number" || typeof point.longitude !== "number") return [];
    return [[point.longitude, point.latitude] as [number, number]];
  });
  return { distanceKm: distanceMeters / 1_000, durationMinutes: Math.round(durationSeconds / 60), coordinates };
}

export async function createTomTomMap(
  container: HTMLElement,
  options: {
    center: MapPoint;
    zoom: number;
    style?: TomTomStyle;
    onError?: TomTomFailure;
  },
): Promise<TomTomMapHandle | null> {
  if (!initTomTom()) return null;

  try {
    const { TomTomMap: TomTomMapConstructor } = await import("@tomtom-org/maps-sdk/map");
    const { Marker } = await loadMapLibre();
    const map: TomTomMap = new TomTomMapConstructor({
      style: options.style ?? "streetLight",
      mapLibre: {
        container,
        center: [options.center.lng, options.center.lat],
        zoom: options.zoom,
        maxZoom: 21,
        minZoom: 3,
      },
    });
    const mapLibre = map.mapLibreMap;
    let activeArea: MapBounds | null = null;
    let areaCounter = 0;
    let areaIds: string[] = [];
    let activeRoute: [number, number][] | null = null;
    let routeCounter = 0;
    let routeIds: string[] = [];

    const restoreArea = () => {
      if (!activeArea || !map.mapReady) return;
      const sourceId = `tomtom-operating-area-${areaCounter}`;
      const fillId = `${sourceId}-fill`;
      const borderId = `${sourceId}-border`;
      const polygon: GeoJSON.Feature<GeoJSON.Polygon> = {
        type: "Feature",
        properties: {},
        geometry: {
          type: "Polygon",
          coordinates: [[
            [activeArea.west, activeArea.south],
            [activeArea.east, activeArea.south],
            [activeArea.east, activeArea.north],
            [activeArea.west, activeArea.north],
            [activeArea.west, activeArea.south],
          ]],
        },
      };
      mapLibre.addSource(sourceId, { type: "geojson", data: polygon });
      mapLibre.addLayer({ id: fillId, type: "fill", source: sourceId, paint: { "fill-color": "#8ebf72", "fill-opacity": 0.22 } });
      mapLibre.addLayer({ id: borderId, type: "line", source: sourceId, paint: { "line-color": "#1d5a3c", "line-width": 3 } });
      areaIds = [fillId, borderId, sourceId];
    };
    const restoreRoute = () => {
      if (!activeRoute || activeRoute.length < 2 || !map.mapReady) return;
      const sourceId = `tomtom-route-${routeCounter}`;
      const layerId = `${sourceId}-line`;
      const feature: GeoJSON.Feature<GeoJSON.LineString> = {
        type: "Feature",
        properties: {},
        geometry: { type: "LineString", coordinates: activeRoute },
      };
      mapLibre.addSource(sourceId, { type: "geojson", data: feature });
      mapLibre.addLayer({
        id: layerId,
        type: "line",
        source: sourceId,
        layout: { "line-join": "round", "line-cap": "round" },
        paint: { "line-color": "#e45b36", "line-width": 5, "line-opacity": 0.9 },
      });
      routeIds = [layerId, sourceId];
    };
    const unsubscribeStyle = map.addStyleChangeHandler({
      onStyleChanged: () => {
        restoreArea();
        restoreRoute();
      },
    });

    const resize = () => window.requestAnimationFrame(() => mapLibre.resize());
    window.addEventListener("resize", resize);
    window.addEventListener("orientationchange", resize);
    window.visualViewport?.addEventListener("resize", resize);

    const handleError = (event: { error: unknown }) => {
      const status = statusFrom(event.error);
      reportFailure(status, event.error, options.onError);
    };
    mapLibre.on("error", handleError);

    return {
      getCenter: () => {
        const center = mapLibre.getCenter();
        return { lat: center.lat, lng: center.lng };
      },
      getZoom: () => mapLibre.getZoom(),
      setCenter: (point, zoom) => mapLibre.easeTo({ center: [point.lng, point.lat], ...(zoom === undefined ? {} : { zoom }) }),
      setZoom: (zoom) => mapLibre.setZoom(zoom),
      setStyle: (style) => { void map.setStyle(style); },
      fitBounds: (bounds) => mapLibre.fitBounds([[bounds.west, bounds.south], [bounds.east, bounds.north]], { padding: 32, maxZoom: 16 }),
      setInteractive: (interactive) => {
        const controls = [mapLibre.dragPan, mapLibre.scrollZoom, mapLibre.boxZoom, mapLibre.doubleClickZoom, mapLibre.keyboard, mapLibre.touchZoomRotate];
        controls.forEach((control) => interactive ? control.enable() : control.disable());
      },
      onMoveEnd: (listener) => {
        const handler = () => listener({ lat: mapLibre.getCenter().lat, lng: mapLibre.getCenter().lng });
        mapLibre.on("moveend", handler);
        return () => mapLibre.off("moveend", handler);
      },
      onClick: (listener) => {
        const handler = (event: { lngLat: { lat: number; lng: number } }) => listener({ lat: event.lngLat.lat, lng: event.lngLat.lng });
        mapLibre.on("click", handler);
        return () => mapLibre.off("click", handler);
      },
      addMarker: (point, label, title, listener) => {
        const element = document.createElement("button");
        element.type = "button";
        element.className = "fm-tomtom-marker";
        element.textContent = label;
        element.title = title;
        if (listener) element.addEventListener("click", listener);
        const marker = new Marker({ element, anchor: "bottom" }).setLngLat([point.lng, point.lat]).addTo(mapLibre);
        return () => {
          if (listener) element.removeEventListener("click", listener);
          marker.remove();
        };
      },
      setArea: (bounds) => {
        for (const id of areaIds) {
          if (mapLibre.getLayer(id)) mapLibre.removeLayer(id);
          if (mapLibre.getSource(id)) mapLibre.removeSource(id);
        }
        areaIds = [];
        activeArea = bounds;
        areaCounter += 1;
        restoreArea();
      },
      setRoute: (coordinates) => {
        for (const id of routeIds) {
          if (mapLibre.getLayer(id)) mapLibre.removeLayer(id);
          if (mapLibre.getSource(id)) mapLibre.removeSource(id);
        }
        routeIds = [];
        activeRoute = coordinates && coordinates.length > 1 ? coordinates : null;
        routeCounter += 1;
        restoreRoute();
      },
      resize,
      destroy: () => {
        window.removeEventListener("resize", resize);
        window.removeEventListener("orientationchange", resize);
        window.visualViewport?.removeEventListener("resize", resize);
        mapLibre.off("error", handleError);
        unsubscribeStyle();
        mapLibre.remove();
      },
    };
  } catch (reason) {
    reportFailure(statusFrom(reason), reason, options.onError);
    return null;
  }
}
