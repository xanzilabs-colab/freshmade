const DEFAULT_LOCATION = { lat: -24.3050, lng: 29.4650 };
const HERE_AUTOSUGGEST = "https://autosuggest.search.hereapi.com/v1/autosuggest";
const HERE_GEOCODE = "https://geocode.search.hereapi.com/v1/geocode";
const HERE_REVERSE = "https://revgeocode.search.hereapi.com/v1/revgeocode";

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

function normalizedStreet(street: string | null) {
  return normalizedSearchText(splitHouseNumber(street).streetName ?? "");
}

function localityOnly(prediction: AddressPrediction): AddressPrediction | null {
  const formattedAddress = cleanParts([
    prediction.suburb,
    prediction.city,
    prediction.district,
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
    prediction.city,
    prediction.district,
    prediction.postalCode,
  ]).join(", ");
  return { ...prediction, label: formattedAddress, formattedAddress, street };
}

function normalizedSearchText(value: string) {
  return value
    .replace(/\b[sS][tT](?:[rR])?(?=[A-Z])/g, "$& ")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .map((token) => ({ st: "street", str: "street", rd: "road", ave: "avenue" }[token] ?? token))
    .join(" ");
}

function isRelevantPrediction(query: string, prediction: AddressPrediction) {
  const normalizedQuery = normalizedSearchText(query);
  const normalizedAddress = normalizedSearchText([
    prediction.formattedAddress,
    prediction.street,
    prediction.district,
    prediction.suburb,
    prediction.city,
  ].filter(Boolean).join(" "));
  if (!normalizedQuery || !normalizedAddress) return false;

  const queryTokens = normalizedQuery.split(" ");
  const postalTokenIndex = queryTokens.length > 1 && /^\d{4}$/.test(queryTokens[queryTokens.length - 1])
    ? queryTokens.length - 1
    : -1;
  const requiredTokens = queryTokens.filter((_, index) => index !== postalTokenIndex);
  const addressTokens = new Set(normalizedAddress.split(" "));
  const numberTokens = requiredTokens.filter((token) => /\d/.test(token));
  if (!numberTokens.every((token) => addressTokens.has(token))) return false;

  const genericStreetTypes = new Set(["street", "road", "avenue", "drive", "crescent", "close", "lane", "place"]);
  const firstAddressPart = normalizedSearchText(query.split(",")[0]);
  const firstPartTokens = firstAddressPart.split(" ").filter((token) =>
    !/\d/.test(token) && !genericStreetTypes.has(token),
  );
  const searchableTokens = firstPartTokens.length
    ? firstPartTokens
    : requiredTokens.filter((token) => !/\d/.test(token) && !genericStreetTypes.has(token));
  const matchingTokens = searchableTokens.filter((token) => addressTokens.has(token)
    || (token.length >= 3 && [...addressTokens].some((addressToken) => addressToken.startsWith(token))));

  if (numberTokens.length) return matchingTokens.length > 0;
  if (!searchableTokens.length) return requiredTokens.every((token) => addressTokens.has(token));

  return matchingTokens.length >= Math.min(2, searchableTokens.length);
}

function makePrediction(address: JsonRecord, lat: number, lng: number, label?: string, includeHouseNumber = true): AddressPrediction {
  const houseNumber = includeHouseNumber ? readString(address, "houseNumber", "house_number") : null;
  const streetName = readString(address, "street", "road");
  const street = cleanParts([houseNumber, streetName]).join(" ") || null;
  const district = readString(address, "district", "cityDistrict", "city_district", "county", "zone");
  const suburb = readString(address, "subdistrict", "suburb", "neighbourhood", "neighborhood", "locality");
  const city = readString(address, "town", "city", "village", "municipality");
  const postalCode = readString(address, "postalCode", "postcode");
  const formattedAddress = label?.trim() || cleanParts([
    readString(address, "name"),
    street,
    district,
    suburb,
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
    if (readString(item, "houseNumberType") === "interpolated") return [];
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

function parseNominatimReverse(payload: unknown, accuracyM?: number): AddressPrediction | null {
  if (!isRecord(payload)) return null;
  const lat = typeof payload.lat === "string" ? Number(payload.lat) : payload.lat;
  const lng = typeof payload.lon === "string" ? Number(payload.lon) : payload.lon;
  if (typeof lat !== "number" || typeof lng !== "number" || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const address = isRecord(payload.address) ? payload.address : {};
  const hasHouseNumber = Boolean(readString(address, "house_number", "houseNumber"));
  const preciseGpsFix = typeof accuracyM === "number" && Number.isFinite(accuracyM) && accuracyM <= 10;
  const prediction = makePrediction(
    address,
    lat,
    lng,
    hasHouseNumber && !preciseGpsFix ? undefined : readString(payload, "display_name") ?? undefined,
    !hasHouseNumber || preciseGpsFix,
  );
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

async function geocodeHere(query: string, userLat: number, userLng: number, apiKey: string, signal?: AbortSignal) {
  const url = new URL(HERE_GEOCODE);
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
  let providerAttempts = 0;

  if (apiKey) {
    providerAttempts += 1;
    try {
      const results = await searchHere(cleanedQuery, coords.lat, coords.lng, apiKey, signal);
      const relevantResults = results.filter((result) => isRelevantPrediction(cleanedQuery, result));
      if (relevantResults.length) return relevantResults;
    } catch (reason) {
      if (isAbortError(reason, signal)) throw reason;
      failures.push(reason instanceof Error ? reason : new Error("HERE address search failed."));
    }

    providerAttempts += 1;
    try {
      const results = await geocodeHere(cleanedQuery, coords.lat, coords.lng, apiKey, signal);
      const relevantResults = results.filter((result) => isRelevantPrediction(cleanedQuery, result));
      if (relevantResults.length) return relevantResults;
    } catch (reason) {
      if (isAbortError(reason, signal)) throw reason;
      failures.push(reason instanceof Error ? reason : new Error("HERE address geocoding failed."));
    }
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

async function reverseHere(lat: number, lng: number, apiKey: string, signal?: AbortSignal): Promise<HereReverseCandidate | null> {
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
  return {
    prediction: makePrediction(item.address, resultLat, resultLng, readString(item.address, "label") ?? undefined),
    resultType: readString(item, "resultType"),
    houseNumberType: readString(item, "houseNumberType"),
    distance: typeof item.distance === "number" && Number.isFinite(item.distance) ? item.distance : null,
  };
}

function isPreciseHereHouseNumber(candidate: HereReverseCandidate, accuracyM?: number) {
  const { houseNumber } = splitHouseNumber(candidate.prediction.street);
  if (!houseNumber
    || candidate.resultType !== "houseNumber"
    || candidate.houseNumberType !== "PA"
    || candidate.distance === null) return false;
  const maxDistance = accuracyM === undefined ? 5 : Math.min(10, accuracyM);
  return (accuracyM === undefined || accuracyM <= 10) && candidate.distance <= maxDistance;
}

function reconcileReverseResults(here: HereReverseCandidate, nominatim: AddressPrediction, accuracyM?: number) {
  const hereStreetName = splitHouseNumber(here.prediction.street).streetName;
  const osmStreetName = splitHouseNumber(nominatim.street).streetName;
  if (here.houseNumberType === "interpolated") {
    return osmStreetName
      ? withConfirmedStreet(nominatim, osmStreetName)
      : localityOnly(nominatim);
  }
  if (!hereStreetName) return nominatim;
  if (!osmStreetName || normalizedStreet(here.prediction.street) !== normalizedStreet(nominatim.street)) {
    return localityOnly(nominatim) ?? localityOnly(here.prediction);
  }

  const hereHouse = splitHouseNumber(here.prediction.street).houseNumber;
  const osmHouse = splitHouseNumber(nominatim.street).houseNumber;
  const confirmedHouse = isPreciseHereHouseNumber(here, accuracyM)
    && hereHouse
    && osmHouse
    && normalizedSearchText(hereHouse) === normalizedSearchText(osmHouse)
    ? osmHouse
    : undefined;
  return withConfirmedStreet(nominatim, osmStreetName, confirmedHouse);
}

function restrictAddressByAccuracy(prediction: AddressPrediction | null, accuracyM?: number): AddressPrediction | null {
  if (!prediction) return null;
  if (typeof accuracyM === "number" && Number.isFinite(accuracyM) && accuracyM > 25) {
    return localityOnly(prediction);
  }
  return prediction;
}

async function reverseNominatim(lat: number, lng: number, signal?: AbortSignal, accuracyM?: number) {
  const params = new URLSearchParams({ lat: String(lat), lon: String(lng) });
  const response = await fetch(`/api/geocoding/reverse?${params}`, { signal, headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error("OpenStreetMap address lookup is temporarily unavailable.");
  return parseNominatimReverse(await response.json() as unknown, accuracyM);
}

async function reversePhoton(lat: number, lng: number, signal?: AbortSignal) {
  const params = new URLSearchParams({ lat: String(lat), lon: String(lng), lang: "en" });
  const payload = await fetchJson(`https://photon.komoot.io/reverse?${params}`, signal);
  if (!isRecord(payload) || !Array.isArray(payload.features)) throw new Error("Photon reverse geocoding returned an invalid response.");
  const feature = payload.features[0];
  if (!isRecord(feature) || !isRecord(feature.properties)) return null;
  return makePrediction(feature.properties, lat, lng);
}

export async function reverseGeocode(lat: number, lng: number, signal?: AbortSignal, accuracyM?: number): Promise<AddressPrediction | null> {
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    throw new Error("Cannot look up an address for invalid coordinates.");
  }
  const failures: Error[] = [];
  const apiKey = process.env.NEXT_PUBLIC_HERE_API_KEY?.trim();
  let hereCandidate: HereReverseCandidate | null = null;

  if (apiKey) {
    try {
      hereCandidate = await reverseHere(lat, lng, apiKey, signal);
    } catch (reason) {
      if (isAbortError(reason, signal)) throw reason;
      failures.push(reason instanceof Error ? reason : new Error("HERE reverse geocoding failed."));
    }
  }
  try {
    const result = await reverseNominatim(lat, lng, signal, accuracyM);
    if (result) {
      const prediction = hereCandidate ? reconcileReverseResults(hereCandidate, result, accuracyM) : result;
      return restrictAddressByAccuracy(prediction, accuracyM);
    }
  } catch (reason) {
    if (isAbortError(reason, signal)) throw reason;
    failures.push(reason instanceof Error ? reason : new Error("OpenStreetMap reverse geocoding failed."));
  }
  if (hereCandidate) {
    const prediction = isPreciseHereHouseNumber(hereCandidate, accuracyM)
      ? hereCandidate.prediction
      : localityOnly(hereCandidate.prediction);
    if (prediction) return restrictAddressByAccuracy(prediction, accuracyM);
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
