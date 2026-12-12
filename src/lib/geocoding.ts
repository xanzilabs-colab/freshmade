const DEFAULT_LOCATION = { lat: -24.3050, lng: 29.4650 };
const HERE_AUTOSUGGEST = "https://autosuggest.search.hereapi.com/v1/autosuggest";
const HERE_GEOCODE = "https://geocode.search.hereapi.com/v1/geocode";
const HERE_REVERSE = "https://revgeocode.search.hereapi.com/v1/revgeocode";

/** A street is only shown if map data has one this close to the pin. */
const STREET_MAX_DISTANCE_M = 30;
/** Above this GPS error we only trust suburb/city/postcode, never a street. */
const POOR_FIX_M = 25;

const GENERIC_STREET_TYPES = new Set(["street", "road", "avenue", "drive", "crescent", "close", "lane", "place"]);
const ABBREVIATIONS: Record<string, string> = { st: "street", str: "street", rd: "road", ave: "avenue", dr: "drive" };

type JsonRecord = Record<string, unknown>;

export type AddressPrediction = {
  label: string;
  formattedAddress: string;
  street: string | null;
  district: string | null;
  suburb: string | null;
  city: string | null;
  postalCode: string | null;
  lat: number;
  lng: number;
};

type HereReverseCandidate = {
  prediction: AddressPrediction;
  resultType: string | null;
  houseNumberType: string | null;
  distance: number | null;
};

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readString(record: JsonRecord, ...keys: string[]) {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

function cleanParts(parts: Array<string | null | undefined>) {
  return [...new Set(parts.map((part) => part?.trim()).filter((part): part is string => Boolean(part)))];
}

function splitHouseNumber(street: string | null) {
  const match = street?.match(/^(\d+[a-z]?(?:[-/]\d+[a-z]?)?)\s+(.+)$/i);
  return { houseNumber: match?.[1] ?? null, streetName: match?.[2] ?? street?.trim() ?? null };
}

function normalizedSearchText(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .map((token) => ABBREVIATIONS[token] ?? token)
    .join(" ");
}

function localityOnly(prediction: AddressPrediction): AddressPrediction | null {
  const formattedAddress = cleanParts([
    prediction.suburb,
    prediction.district,
    prediction.city,
    prediction.postalCode,
  ]).join(", ");
  return formattedAddress
    ? { ...prediction, label: formattedAddress, formattedAddress, street: null }
    : null;
}

function withConfirmedStreet(prediction: AddressPrediction, streetName: string, houseNumber?: string): AddressPrediction {
  const street = cleanParts([houseNumber, streetName]).join(" ");
  const formattedAddress = cleanParts([
    street,
    prediction.suburb,
    prediction.district,
    prediction.city,
    prediction.postalCode,
  ]).join(", ");
  return { ...prediction, label: formattedAddress, formattedAddress, street };
}

function restrictAddressByAccuracy(prediction: AddressPrediction | null, accuracyM?: number) {
  if (prediction && typeof accuracyM === "number" && Number.isFinite(accuracyM) && accuracyM > POOR_FIX_M) {
    return localityOnly(prediction);
  }
  return prediction;
}

/**
 * Loose relevance check, used ONLY for the OpenStreetMap/Photon fallbacks.
 * HERE results are already ranked for the query, so they are not filtered.
 */
function isRelevantPrediction(query: string, prediction: AddressPrediction) {
  const allQueryTokens = normalizedSearchText(query).split(" ");
  const addressTokens = normalizedSearchText([
    prediction.formattedAddress,
    prediction.street,
    prediction.district,
    prediction.suburb,
    prediction.city,
    prediction.postalCode,
  ].filter(Boolean).join(" ")).split(" ");
  const numberTokens = allQueryTokens.filter((token) => /\d/.test(token));
  if (!numberTokens.every((token) => addressTokens.includes(token))) return false;

  const queryTokens = allQueryTokens.filter((token) =>
    token.length >= 3 && !/^\d+$/.test(token) && !GENERIC_STREET_TYPES.has(token),
  );
  if (!queryTokens.length) return numberTokens.length > 0;
  return queryTokens.some((token) => addressTokens.some((addressToken) => addressToken.startsWith(token)));
}

function makePrediction(address: JsonRecord, lat: number, lng: number, label?: string, includeHouseNumber = true): AddressPrediction {
  const houseNumber = includeHouseNumber ? readString(address, "houseNumber", "house_number", "housenumber") : null;
  const streetName = readString(address, "street", "road");
  const street = cleanParts([houseNumber, streetName]).join(" ") || null;
  const district = readString(address, "district", "cityDistrict", "city_district", "county", "zone");
  const suburb = readString(address, "subdistrict", "suburb", "neighbourhood", "neighborhood", "locality");
  const city = readString(address, "town", "city", "village", "municipality");
  const postalCode = readString(address, "postalCode", "postcode");
  const formattedAddress = label?.trim() || cleanParts([
    readString(address, "name"),
    street,
    suburb,
    district,
    city,
    readString(address, "state", "province"),
    postalCode,
  ]).join(", ");
  return { label: formattedAddress, formattedAddress, street, district, suburb, city, postalCode, lat, lng };
}

function parseHereItems(payload: unknown): AddressPrediction[] {
  if (!isRecord(payload) || !Array.isArray(payload.items)) throw new Error("HERE address search returned an invalid response.");
  return payload.items.flatMap((item): AddressPrediction[] => {
    if (!isRecord(item) || !isRecord(item.position)) return [];
    const lat = item.position.lat;
    const lng = item.position.lng;
    if (typeof lat !== "number" || typeof lng !== "number" || !Number.isFinite(lat) || !Number.isFinite(lng)) return [];
    // NOTE: interpolated house numbers are kept on purpose. In townships most
    // numbers are interpolated, and dropping them hid the address being typed.
    const title = readString(item, "title");
    const address = isRecord(item.address) ? item.address : {};
    const prediction = makePrediction(address, lat, lng, readString(address, "label") ?? title ?? undefined);
    return prediction.formattedAddress ? [prediction] : [];
  });
}

function parseNominatimItems(payload: unknown): AddressPrediction[] {
  if (!Array.isArray(payload)) throw new Error("OpenStreetMap address search returned an invalid response.");
  return payload.flatMap((item): AddressPrediction[] => {
    if (!isRecord(item) || !isRecord(item.address)) return [];
    const lat = typeof item.lat === "string" ? Number(item.lat) : item.lat;
    const lng = typeof item.lon === "string" ? Number(item.lon) : item.lon;
    if (typeof lat !== "number" || typeof lng !== "number" || !Number.isFinite(lat) || !Number.isFinite(lng)) return [];
    return [makePrediction(item.address, lat, lng, readString(item, "display_name") ?? undefined)];
  });
}

function parseNominatimReverse(payload: unknown): AddressPrediction | null {
  if (!isRecord(payload)) return null;
  const lat = typeof payload.lat === "string" ? Number(payload.lat) : payload.lat;
  const lng = typeof payload.lon === "string" ? Number(payload.lon) : payload.lon;
  if (typeof lat !== "number" || typeof lng !== "number" || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const address = isRecord(payload.address) ? payload.address : {};
  // Never trust a reverse-geocoded house number.
  const prediction = makePrediction(address, lat, lng, undefined, false);
  if (prediction.formattedAddress) return prediction;
  const displayName = readString(payload, "display_name")
    ?.replace(/^\s*\d+[a-z]?(?:[-/]\d+[a-z]?)?\s+/i, "")
    .trim();
  return displayName ? makePrediction({}, lat, lng, displayName, false) : null;
}

async function fetchJson(url: string, signal?: AbortSignal): Promise<unknown> {
  const response = await fetch(url, { signal, headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`Address provider returned HTTP ${response.status}.`);
  return response.json() as Promise<unknown>;
}

function isAbortError(reason: unknown, signal?: AbortSignal) {
  return signal?.aborted || (reason instanceof Error && reason.name === "AbortError");
}

async function hereSearch(endpoint: string, query: string, at: { lat: number; lng: number }, apiKey: string, signal?: AbortSignal) {
  const url = new URL(endpoint);
  url.searchParams.set("q", query);
  url.searchParams.set("at", `${at.lat},${at.lng}`);
  url.searchParams.set("in", "countryCode:ZAF");
  url.searchParams.set("limit", "8");
  url.searchParams.set("lang", "en-ZA");
  url.searchParams.set("apiKey", apiKey);
  return parseHereItems(await fetchJson(url.toString(), signal));
}

async function searchNominatim(query: string, signal?: AbortSignal) {
  const params = new URLSearchParams({ q: query, limit: "6" });
  const response = await fetch(`/api/geocoding/search?${params}`, { signal, headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error("OpenStreetMap address search is temporarily unavailable.");
  return parseNominatimItems(await response.json() as unknown);
}

async function searchPhoton(query: string, signal?: AbortSignal) {
  const params = new URLSearchParams({ q: `${query}, South Africa`, limit: "6", lang: "en" });
  const payload = await fetchJson(`https://photon.komoot.io/api/?${params}`, signal);
  if (!isRecord(payload) || !Array.isArray(payload.features)) throw new Error("Photon address search returned an invalid response.");
  return payload.features.flatMap((feature): AddressPrediction[] => {
    if (!isRecord(feature) || !isRecord(feature.properties) || !isRecord(feature.geometry)
      || !Array.isArray(feature.geometry.coordinates) || feature.geometry.coordinates.length < 2) return [];
    const [lng, lat] = feature.geometry.coordinates;
    if (typeof lat !== "number" || typeof lng !== "number" || !Number.isFinite(lat) || !Number.isFinite(lng)) return [];
    const properties = feature.properties;
    if (readString(properties, "countrycode")?.toUpperCase() !== "ZA") return [];
    return [makePrediction(properties, lat, lng)];
  });
}

function dedupe(predictions: AddressPrediction[]) {
  const seen = new Set<string>();
  return predictions.filter((prediction) => {
    const key = normalizedSearchText(prediction.formattedAddress);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export async function searchAddresses(
  query: string,
  userLat = DEFAULT_LOCATION.lat,
  userLng = DEFAULT_LOCATION.lng,
  signal?: AbortSignal,
): Promise<AddressPrediction[]> {
  const cleanedQuery = query.trim();
  if (!cleanedQuery) return [];
  const coords = Number.isFinite(userLat) && Math.abs(userLat) <= 90 && Number.isFinite(userLng) && Math.abs(userLng) <= 180
    ? { lat: userLat, lng: userLng }
    : DEFAULT_LOCATION;
  const failures: Error[] = [];
  const apiKey = process.env.NEXT_PUBLIC_HERE_API_KEY?.trim();
  let providerAttempts = 0;

  if (apiKey) {
    providerAttempts += 2;
    // Run both at once: autosuggest is best for partial text, geocode for full addresses.
    const [auto, geo] = await Promise.allSettled([
      hereSearch(HERE_AUTOSUGGEST, cleanedQuery, coords, apiKey, signal),
      hereSearch(HERE_GEOCODE, cleanedQuery, coords, apiKey, signal),
    ]);
    const ordered = /\d/.test(cleanedQuery) ? [geo, auto] : [auto, geo];
    const lists: AddressPrediction[][] = [];
    for (const outcome of ordered) {
      if (outcome.status === "fulfilled") lists.push(outcome.value);
      else if (isAbortError(outcome.reason, signal)) throw outcome.reason;
      else failures.push(outcome.reason instanceof Error ? outcome.reason : new Error("HERE address search failed."));
    }
    const merged = dedupe(lists.flat());
    if (merged.length) return merged.slice(0, 8);
  }

  providerAttempts += 1;
  try {
    const results = await searchNominatim(cleanedQuery, signal);
    const relevantResults = results.filter((result) => isRelevantPrediction(cleanedQuery, result));
    if (relevantResults.length) return relevantResults;
  } catch (reason) {
    if (isAbortError(reason, signal)) throw reason;
    failures.push(reason instanceof Error ? reason : new Error("OpenStreetMap address search failed."));
  }

  providerAttempts += 1;
  try {
    const results = await searchPhoton(cleanedQuery, signal);
    const relevantResults = results.filter((result) => isRelevantPrediction(cleanedQuery, result));
    if (relevantResults.length) return relevantResults;
  } catch (reason) {
    if (isAbortError(reason, signal)) throw reason;
    failures.push(reason instanceof Error ? reason : new Error("Photon address search failed."));
  }

  if (failures.length === providerAttempts) {
    throw new Error("Address search is temporarily unavailable. Please try again.");
  }
  return [];
}

async function reverseHere(lat: number, lng: number, apiKey: string, signal?: AbortSignal): Promise<HereReverseCandidate[]> {
  const url = new URL(HERE_REVERSE);
  url.searchParams.set("at", `${lat},${lng}`);
  url.searchParams.set("lang", "en-ZA");
  url.searchParams.set("limit", "5"); // several candidates, so we can pick the closest real street
  url.searchParams.set("apiKey", apiKey);
  const payload = await fetchJson(url.toString(), signal);
  if (!isRecord(payload) || !Array.isArray(payload.items)) throw new Error("HERE reverse geocoding returned an invalid response.");
  return payload.items.flatMap((item): HereReverseCandidate[] => {
    if (!isRecord(item) || !isRecord(item.address)) return [];
    return [{
      prediction: makePrediction(item.address, lat, lng, readString(item.address, "label") ?? undefined),
      resultType: readString(item, "resultType"),
      houseNumberType: readString(item, "houseNumberType"),
      distance: typeof item.distance === "number" && Number.isFinite(item.distance) ? item.distance : null,
    }];
  });
}

function pickHereAddress(candidates: HereReverseCandidate[], accuracyM?: number): AddressPrediction | null {
  if (!candidates.length) return null;
  const poorFix = typeof accuracyM === "number" && Number.isFinite(accuracyM) && accuracyM > POOR_FIX_M;

  const street = candidates
    .filter((candidate) =>
      (candidate.resultType === "houseNumber" || candidate.resultType === "street")
      && splitHouseNumber(candidate.prediction.street).streetName
      && candidate.distance !== null
      && candidate.distance <= STREET_MAX_DISTANCE_M)
    .sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0))[0];

  if (!street || poorFix) return localityOnly((street ?? candidates[0]).prediction);

  const { houseNumber, streetName } = splitHouseNumber(street.prediction.street);
  if (!streetName) return localityOnly(street.prediction);

  // House numbers only for a manually placed pin (no GPS accuracy) on a surveyed
  // point address within 5 m. A GPS fix can't tell neighbouring houses apart.
  const trustedHouse = Boolean(houseNumber)
    && accuracyM === undefined
    && street.resultType === "houseNumber"
    && street.houseNumberType === "PA"
    && (street.distance ?? Infinity) <= 5;

  return withConfirmedStreet(street.prediction, streetName, trustedHouse ? houseNumber ?? undefined : undefined);
}

async function reverseNominatim(lat: number, lng: number, signal?: AbortSignal) {
  const params = new URLSearchParams({ lat: String(lat), lon: String(lng) });
  const response = await fetch(`/api/geocoding/reverse?${params}`, { signal, headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error("OpenStreetMap address lookup is temporarily unavailable.");
  return parseNominatimReverse(await response.json() as unknown);
}

async function reversePhoton(lat: number, lng: number, signal?: AbortSignal) {
  const params = new URLSearchParams({ lat: String(lat), lon: String(lng), lang: "en" });
  const payload = await fetchJson(`https://photon.komoot.io/reverse?${params}`, signal);
  if (!isRecord(payload) || !Array.isArray(payload.features)) throw new Error("Photon reverse geocoding returned an invalid response.");
  const feature = payload.features[0];
  if (!isRecord(feature) || !isRecord(feature.properties)) return null;
  return makePrediction(feature.properties, lat, lng, undefined, false);
}

export async function reverseGeocode(lat: number, lng: number, signal?: AbortSignal, accuracyM?: number): Promise<AddressPrediction | null> {
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    throw new Error("Cannot look up an address for invalid coordinates.");
  }
  const failures: Error[] = [];
  const apiKey = process.env.NEXT_PUBLIC_HERE_API_KEY?.trim();
  let attempts = 0;

  // HERE first and only: it is the primary source now, OSM is a fallback.
  if (apiKey) {
    attempts += 1;
    try {
      const result = pickHereAddress(await reverseHere(lat, lng, apiKey, signal), accuracyM);
      if (result) return result;
    } catch (reason) {
      if (isAbortError(reason, signal)) throw reason;
      failures.push(reason instanceof Error ? reason : new Error("HERE reverse geocoding failed."));
    }
  }

  attempts += 1;
  try {
    const result = restrictAddressByAccuracy(await reverseNominatim(lat, lng, signal), accuracyM);
    if (result) return result;
  } catch (reason) {
    if (isAbortError(reason, signal)) throw reason;
    failures.push(reason instanceof Error ? reason : new Error("OpenStreetMap reverse geocoding failed."));
  }

  attempts += 1;
  try {
    const result = restrictAddressByAccuracy(await reversePhoton(lat, lng, signal), accuracyM);
    if (result) return result;
  } catch (reason) {
    if (isAbortError(reason, signal)) throw reason;
    failures.push(reason instanceof Error ? reason : new Error("Photon reverse geocoding failed."));
  }

  if (failures.length === attempts) {
    throw new Error("Address lookup is temporarily unavailable. Please try again.");
  }
  return null;
}