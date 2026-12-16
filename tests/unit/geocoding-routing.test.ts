import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as reverseRoute } from "@/app/api/geocoding/reverse/route";
import { reverseGeocode } from "@/lib/geocoding";
import { haversineM } from "@/lib/geo";
import { googleMapsNavigationUrl } from "@/lib/navigation";
import { getDrivingRouteInfo } from "@/lib/routing";

vi.mock("server-only", () => ({}));

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const googleResult = {
  status: "OK",
  results: [{
    formatted_address: "761 Sebata Street, Lebowakgomo, 0737, South Africa",
    place_id: "google-place-id",
    types: ["street_address"],
    address_components: [
      { long_name: "761", types: ["street_number"] },
      { long_name: "Sebata Street", types: ["route"] },
      { long_name: "Lebowakgomo", types: ["locality"] },
      { long_name: "0737", types: ["postal_code"] },
    ],
    geometry: { location_type: "ROOFTOP" },
  }, {
    formatted_address: "Lebowakgomo, 0737, South Africa",
    place_id: "google-area-place-id",
    types: ["locality"],
    address_components: [
      { long_name: "Lebowakgomo", types: ["locality"] },
      { long_name: "0737", types: ["postal_code"] },
    ],
    geometry: { location_type: "APPROXIMATE" },
  }],
};

function reverseRequest(params: Record<string, string>, ip = "198.51.100.10") {
  const search = new URLSearchParams(params);
  return new Request(`https://freshmade.test/api/geocoding/reverse?${search}`, {
    headers: { "x-real-ip": ip },
  });
}

describe("Google reverse geocoding", () => {
  it("rejects coordinates outside South Africa without contacting Google", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const response = await reverseRoute(reverseRequest({ lat: "-40", lng: "29" }));

    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("requests only area results for inaccurate GPS and never returns the server key", async () => {
    vi.stubEnv("GOOGLE_MAPS_SERVER_API_KEY", "test-server-key");
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(googleResult), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await reverseRoute(reverseRequest({ lat: "-24.3", lng: "29.5", accuracy: "31" }));
    const body = await response.json() as Record<string, unknown>;
    const requestUrl = new URL(fetchMock.mock.calls[0][0] as string);

    expect(response.status).toBe(200);
    expect(requestUrl.searchParams.get("result_type")).toBe("sublocality|locality|postal_code");
    expect(body).toMatchObject({
      formattedAddress: "Lebowakgomo, 0737",
      street: null,
      city: "Lebowakgomo",
      postalCode: "0737",
      placeId: "google-area-place-id",
    });
    expect(JSON.stringify(body)).not.toContain("test-server-key");
  });

  it("logs Google's reverse-geocoding failure reason without exposing the API key", async () => {
    vi.stubEnv("GOOGLE_MAPS_SERVER_API_KEY", "test-server-key");
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      status: "REQUEST_DENIED",
      error_message: "Geocoding API is not enabled.",
      results: [],
    }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const logError = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const response = await reverseRoute(reverseRequest({ lat: "-24.3", lng: "29.5" }));

    expect(response.status).toBe(502);
    expect(logError).toHaveBeenCalledWith(
      "Google reverse geocoding failed.",
      "Google Geocoding failed with status REQUEST_DENIED: Geocoding API is not enabled.",
    );
    expect(logError.mock.calls.flat().join(" ")).not.toContain("test-server-key");
  });

  it("passes GPS accuracy to the reverse-geocoding endpoint", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      formattedAddress: "Lebowakgomo, South Africa",
      street: null,
      suburb: null,
      city: "Lebowakgomo",
      postalCode: null,
      placeId: null,
      locationType: "APPROXIMATE",
    }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await reverseGeocode(-24.3, 29.5, undefined, 44);

    expect(new URL(fetchMock.mock.calls[0][0] as string, "https://freshmade.test").searchParams.get("accuracy")).toBe("44");
  });

  it("returns no result after the five-second reverse lookup timeout", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
    })));
    const lookup = reverseGeocode(-24.3, 29.5);

    await vi.advanceTimersByTimeAsync(5_000);

    await expect(lookup).resolves.toBeNull();
  });
});

describe("Google Maps navigation URLs", () => {
  it("builds a driving-navigation URL with optional origin coordinates", () => {
    const url = new URL(googleMapsNavigationUrl(-24.3, 29.5, -24.2, 29.4));
    expect(url.origin).toBe("https://www.google.com");
    expect(url.pathname).toBe("/maps/dir/");
    expect(url.searchParams.get("destination")).toBe("-24.3,29.5");
    expect(url.searchParams.get("origin")).toBe("-24.2,29.4");
    expect(url.searchParams.get("travelmode")).toBe("driving");
    expect(url.searchParams.get("dir_action")).toBe("navigate");
  });
});

describe("Google driving routes", () => {
  it("uses a 30% buffered Haversine estimate when the server key is missing", async () => {
    vi.stubEnv("GOOGLE_MAPS_SERVER_API_KEY", "");
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const origin = { lat: -24.25, lng: 29.55 };
    const destination = { lat: -24.31, lng: 29.61 };

    await expect(getDrivingRouteInfo(origin.lat, origin.lng, destination.lat, destination.lng))
      .resolves.toMatchObject({
        distanceKm: haversineM(origin, destination) * 1.3 / 1_000,
      });
  });

  it("uses Google's road distance and duration when the route API succeeds", async () => {
    vi.stubEnv("GOOGLE_MAPS_SERVER_API_KEY", "test-routes-key");
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      routes: [{ distanceMeters: 12_500, duration: "900s" }],
    }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(getDrivingRouteInfo(-24.11111, 29.22222, -24.33333, 29.44444))
      .resolves.toEqual({ distanceKm: 12.5, durationMinutes: 15 });

    expect(fetchMock).toHaveBeenCalledWith(
      "https://routes.googleapis.com/directions/v2:computeRoutes",
      expect.objectContaining({ method: "POST" }),
    );
    expect(fetchMock.mock.calls[0][1]?.headers).toMatchObject({
      "X-Goog-Api-Key": "test-routes-key",
      "X-Goog-FieldMask": "routes.distanceMeters,routes.duration",
    });
  });
});
