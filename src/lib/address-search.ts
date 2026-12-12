import { z } from "zod";

const PhotonFeatureSchema = z.object({
  properties: z.object({
    name: z.string().nullish(),
    street: z.string().nullish(),
    locality: z.string().nullish(),
    district: z.string().nullish(),
    city: z.string().nullish(),
    county: z.string().nullish(),
    state: z.string().nullish(),
    postcode: z.string().nullish(),
    countrycode: z.string().nullish(),
  }).passthrough(),
  geometry: z.object({
    coordinates: z.tuple([z.number(), z.number()]),
  }),
}).passthrough();

const PhotonResponseSchema = z.object({
  features: z.array(PhotonFeatureSchema),
});

export type AddressSuggestion = { label: string; lat: number; lng: number };

export function normalizeAddressSearchResults(payload: unknown): AddressSuggestion[] {
  const parsed = PhotonResponseSchema.safeParse(payload);
  if (!parsed.success) throw new Error("Address search returned an invalid response.");

  return parsed.data.features.flatMap(({ properties, geometry }) => {
    if (properties.countrycode?.toUpperCase() !== "ZA") return [];
    const [lng, lat] = geometry.coordinates;
    const labelParts = [
      properties.name,
      properties.street,
      properties.locality,
      properties.district,
      properties.city,
      properties.county,
      properties.state,
      properties.postcode,
    ].filter((part): part is string => Boolean(part?.trim()));
    const label = [...new Set(labelParts)].join(", ");
    if (!label || !Number.isFinite(lat) || !Number.isFinite(lng)) return [];
    return [{ label, lat, lng }];
  });
}

async function fetchPhotonSuggestions(query: string, signal?: AbortSignal): Promise<AddressSuggestion[]> {
  const params = new URLSearchParams({ q: query, limit: "8", lang: "en" });
  const response = await fetch(`https://photon.komoot.io/api/?${params.toString()}`, {
    signal,
    headers: { Accept: "application/json" },
  });
  if (!response.ok) throw new Error("Address search is temporarily unavailable. Please try again.");
  return normalizeAddressSearchResults(await response.json() as unknown);
}

export async function searchAddressSuggestions(query: string, signal?: AbortSignal): Promise<AddressSuggestion[]> {
  const cleanedQuery = query.trim();
  if (!cleanedQuery) return [];
  const results = await fetchPhotonSuggestions(cleanedQuery, signal);
  if (results.length || /\b(lebowakgomo|limpopo|south africa)\b/i.test(cleanedQuery)) return results;
  return fetchPhotonSuggestions(`${cleanedQuery}, Lebowakgomo, Limpopo, South Africa`, signal);
}

export async function reverseGeocodeLocation(lat: number, lng: number, signal?: AbortSignal): Promise<string | null> {
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    throw new Error("Cannot look up an address for invalid coordinates.");
  }
  const params = new URLSearchParams({ lat: String(lat), lon: String(lng), lang: "en" });
  const response = await fetch(`https://photon.komoot.io/reverse?${params.toString()}`, {
    signal,
    headers: { Accept: "application/json" },
  });
  if (!response.ok) throw new Error("Address lookup is temporarily unavailable.");
  return normalizeAddressSearchResults(await response.json() as unknown)[0]?.label ?? null;
}
