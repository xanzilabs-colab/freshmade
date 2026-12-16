import "server-only";

import { z } from "zod";

const GoogleGeocodeSchema = z.object({
  status: z.string(),
  error_message: z.string().optional(),
  results: z.array(z.object({
    formatted_address: z.string(),
    place_id: z.string().optional(),
    types: z.array(z.string()),
    address_components: z.array(z.object({
      long_name: z.string(),
      types: z.array(z.string()),
    })),
    geometry: z.object({ location_type: z.string() }),
  })),
});

export type GoogleGeocodedAddress = {
  formattedAddress: string;
  street: string | null;
  suburb: string | null;
  city: string | null;
  postalCode: string | null;
  placeId: string | null;
  locationType: string | null;
};

const preferredTypes = ["street_address", "premise", "route"];
const areaTypes = ["sublocality", "locality", "postal_code"];

function componentValue(components: z.infer<typeof GoogleGeocodeSchema>["results"][number]["address_components"], ...types: string[]) {
  return components.find((component) => types.some((type) => component.types.includes(type)))?.long_name ?? null;
}

function normalizeGoogleResults(payload: unknown, areaOnly: boolean): GoogleGeocodedAddress | null {
  const parsed = GoogleGeocodeSchema.safeParse(payload);
  if (!parsed.success) throw new Error("Google Geocoding returned an invalid response.");
  if (parsed.data.status !== "OK" && parsed.data.status !== "ZERO_RESULTS") {
    const detail = parsed.data.error_message?.replace(/[.!?]+$/, "");
    throw new Error(`Google Geocoding failed with status ${parsed.data.status}${detail ? `: ${detail}` : ""}.`);
  }
  const candidates = areaOnly
    ? parsed.data.results.filter((result) => result.types.some((type) => areaTypes.includes(type)))
    : parsed.data.results;
  const result = areaOnly
    ? candidates[0]
    : [...candidates].sort((a, b) => {
      const aPriority = preferredTypes.findIndex((type) => a.types.includes(type));
      const bPriority = preferredTypes.findIndex((type) => b.types.includes(type));
      return (aPriority < 0 ? preferredTypes.length : aPriority) - (bPriority < 0 ? preferredTypes.length : bPriority);
    })[0];
  if (!result) return null;

  const streetNumber = componentValue(result.address_components, "street_number");
  const route = componentValue(result.address_components, "route");
  const suburb = componentValue(result.address_components, "sublocality_level_1", "sublocality", "neighborhood");
  const city = componentValue(result.address_components, "locality", "postal_town", "administrative_area_level_2");
  const postalCode = componentValue(result.address_components, "postal_code");
  const areaAddress = [suburb, city, postalCode].filter((value, index, values) => value && values.indexOf(value) === index).join(", ");
  if (areaOnly && !areaAddress) return null;

  return {
    formattedAddress: areaOnly ? areaAddress : result.formatted_address,
    street: areaOnly ? null : [streetNumber, route].filter(Boolean).join(" ") || null,
    suburb,
    city,
    postalCode,
    placeId: result.place_id ?? null,
    locationType: result.geometry.location_type,
  };
}

export async function googleReverseGeocode(lat: number, lng: number, accuracyM?: number): Promise<GoogleGeocodedAddress | null> {
  const apiKey = process.env.GOOGLE_MAPS_SERVER_API_KEY?.trim();
  if (!apiKey) throw new Error("Google Maps server API key is not configured.");

  const areaOnly = accuracyM !== undefined && accuracyM > 30;
  const url = new URL("https://maps.googleapis.com/maps/api/geocode/json");
  url.searchParams.set("latlng", `${lat},${lng}`);
  url.searchParams.set("language", "en");
  url.searchParams.set("region", "za");
  url.searchParams.set("key", apiKey);
  if (areaOnly) url.searchParams.set("result_type", areaTypes.join("|"));

  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(8_000) });
  if (!response.ok) throw new Error(`Google Geocoding returned HTTP ${response.status}.`);
  return normalizeGoogleResults(await response.json() as unknown, areaOnly);
}
