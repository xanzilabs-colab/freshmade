const DEFAULT_LOCATION = { lat: -24.3050, lng: 29.4650 };
const HERE_AUTOSUGGEST = "https://autosuggest.search.hereapi.com/v1/autosuggest";
const HERE_REVERSE = "https://revgeocode.search.hereapi.com/v1/revgeocode";

type JsonRecord = Record<string, unknown>;

export type AddressPrediction = {
  label: string;
  formattedAddress: string;
  street: string | null;
  district: string | null;
  suburb: string | null;
  city: string | null;
  lat: number;
  lng: number;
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

function makePrediction(address: JsonRecord, lat: number, lng: number, label?: string): AddressPrediction {
  const houseNumber = readString(address, "houseNumber", "house_number");
  const streetName = readString(address, "street", "road");
  const street = cleanParts([houseNumber, streetName]).join(" ") || null;
  const district = readString(address, "district", "cityDistrict", "city_district", "county", "zone");
  const suburb = readString(address, "subdistrict", "suburb", "neighbourhood", "neighborhood", "locality");
  const city = readString(address, "town", "city", "village", "municipality");
  const formattedAddress = label?.trim() || cleanParts([
    readString(address, "name"),
    street,
    district,
    suburb,
    city,
    readString(address, "state", "province"),
    readString(address, "postalCode", "postcode"),
  ]).join(", ");
  return { label: formattedAddress, formattedAddress, street, district, suburb, city, lat, lng };
}

function parseHereItems(payload: unknown): AddressPrediction[] {
  if (!isRecord(payload) || !Array.isArray(payload.items)) throw new Error("HERE address search returned an invalid response.");
  return payload.items.flatMap((item): AddressPrediction[] => {
    if (!isRecord(item) || !isRecord(item.position)) return [];
    const lat = item.position.lat;
    const lng = item.position.lng;
    if (typeof lat !== "number" || typeof lng !== "number" || !Number.isFinite(lat) || !Number.isFinite(lng)) return [];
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
  const prediction = makePrediction(address, lat, lng, readString(payload, "display_name") ?? undefined);
  return prediction.formattedAddress ? prediction : null;
}

async function fetchJson(url: string, signal?: AbortSignal): Promise<unknown> {
  const response = await fetch(url, { signal, headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`Address provider returned HTTP ${response.status}.`);
  return response.json() as Promise<unknown>;
}

function isAbortError(reason: unknown, signal?: AbortSignal) {
  return signal?.aborted || (reason instanceof Error && reason.name === "AbortError");
}

async function searchHere(query: string, userLat: number, userLng: number, apiKey: string, signal?: AbortSignal) {
  const url = new URL(HERE_AUTOSUGGEST);
  url.searchParams.set("q", query);
  url.searchParams.set("at", `${userLat},${userLng}`);
  url.searchParams.set("in", "countryCode:ZAF");
  url.searchParams.set("limit", "6");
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

  if (apiKey) {
    try {
      const results = await searchHere(cleanedQuery, coords.lat, coords.lng, apiKey, signal);
      if (results.length) return results;
    } catch (reason) {
      if (isAbortError(reason, signal)) throw reason;
      failures.push(reason instanceof Error ? reason : new Error("HERE address search failed."));
    }
  }

  try {
    const results = await searchNominatim(cleanedQuery, signal);
    if (results.length) return results;
  } catch (reason) {
    if (isAbortError(reason, signal)) throw reason;
    failures.push(reason instanceof Error ? reason : new Error("OpenStreetMap address search failed."));
  }

  try {
    const results = await searchPhoton(cleanedQuery, signal);
    if (results.length) return results;
  } catch (reason) {
    if (isAbortError(reason, signal)) throw reason;
    failures.push(reason instanceof Error ? reason : new Error("Photon address search failed."));
  }

  if (failures.length === 3 || (!apiKey && failures.length === 2)) {
    throw new Error("Address search is temporarily unavailable. Please try again.");
  }
  return [];
}

async function reverseHere(lat: number, lng: number, apiKey: string, signal?: AbortSignal) {
  const url = new URL(HERE_REVERSE);
  url.searchParams.set("at", `${lat},${lng}`);
  url.searchParams.set("lang", "en-ZA");
  url.searchParams.set("limit", "1");
  url.searchParams.set("apiKey", apiKey);
  const payload = await fetchJson(url.toString(), signal);
  if (!isRecord(payload) || !Array.isArray(payload.items)) throw new Error("HERE reverse geocoding returned an invalid response.");
  const item = payload.items[0];
  if (!isRecord(item) || !isRecord(item.position) || !isRecord(item.address)) return null;
  const resultLat = typeof item.position.lat === "number" ? item.position.lat : lat;
  const resultLng = typeof item.position.lng === "number" ? item.position.lng : lng;
  return makePrediction(item.address, resultLat, resultLng, readString(item.address, "label") ?? undefined);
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
  return makePrediction(feature.properties, lat, lng);
}

export async function reverseGeocode(lat: number, lng: number, signal?: AbortSignal): Promise<AddressPrediction | null> {
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    throw new Error("Cannot look up an address for invalid coordinates.");
  }
  const failures: Error[] = [];
  const apiKey = process.env.NEXT_PUBLIC_HERE_API_KEY?.trim();

  if (apiKey) {
    try {
      const result = await reverseHere(lat, lng, apiKey, signal);
      if (result) return result;
    } catch (reason) {
      if (isAbortError(reason, signal)) throw reason;
      failures.push(reason instanceof Error ? reason : new Error("HERE reverse geocoding failed."));
    }
  }
  try {
    const result = await reverseNominatim(lat, lng, signal);
    if (result) return result;
  } catch (reason) {
    if (isAbortError(reason, signal)) throw reason;
    failures.push(reason instanceof Error ? reason : new Error("OpenStreetMap reverse geocoding failed."));
  }
  try {
    const result = await reversePhoton(lat, lng, signal);
    if (result) return result;
  } catch (reason) {
    if (isAbortError(reason, signal)) throw reason;
    failures.push(reason instanceof Error ? reason : new Error("Photon reverse geocoding failed."));
  }
  if (failures.length === 3 || (!apiKey && failures.length === 2)) {
    throw new Error("Address lookup is temporarily unavailable. Please try again.");
  }
  return null;
}
