export type AddressPrediction = {
  formattedAddress: string;
  street: string | null;
  suburb: string | null;
  city: string | null;
  postalCode: string | null;
  placeId: string | null;
  locationType: string | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function reverseGeocode(
  lat: number,
  lng: number,
  signal?: AbortSignal,
  accuracyM?: number,
): Promise<AddressPrediction | null> {
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    throw new Error("Cannot look up an address for invalid coordinates.");
  }
  const params = new URLSearchParams({ lat: String(lat), lng: String(lng) });
  if (accuracyM !== undefined && Number.isFinite(accuracyM)) params.set("accuracy", String(accuracyM));
  const response = await fetch(`/api/geocoding/reverse?${params}`, {
    signal,
    headers: { Accept: "application/json" },
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("Google address lookup is temporarily unavailable.");
  const payload: unknown = await response.json();
  if (!isRecord(payload) || typeof payload.formattedAddress !== "string") {
    throw new Error("Google address lookup returned an invalid response.");
  }
  const optionalString = (value: unknown) => typeof value === "string" && value.length ? value : null;
  return {
    formattedAddress: payload.formattedAddress,
    street: optionalString(payload.street),
    suburb: optionalString(payload.suburb),
    city: optionalString(payload.city),
    postalCode: optionalString(payload.postalCode),
    placeId: optionalString(payload.placeId),
    locationType: optionalString(payload.locationType),
  };
}
