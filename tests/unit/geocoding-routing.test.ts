import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { autocomplete, geocode, reverseGeocode, route } from "@/lib/maps/tomtom";
import { formatDistanceMeters, haversineM } from "@/lib/geo";
import { googleMapsNavigationUrl } from "@/lib/navigation";
import { getDrivingRouteInfo } from "@/lib/routing";

vi.mock("server-only", () => ({}));

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_TOMTOM_API_KEY", "test-tomtom-key");
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("TomTom REST location services", () => {
  it("restricts autocomplete to South Africa and converts results to latitude/longitude", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      results: [{
        id: "tomtom-place-id",
        position: { lat: -24.3, lon: 29.5 },
        address: { freeformAddress: "761 Sebata Street, Lebowakgomo", streetNumber: "761", streetName: "Sebata Street" },
      }],
    }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(autocomplete("Lebowakgomo", { lat: -24.31, lng: 29.46 })).resolves.toMatchObject([
      { id: "tomtom-place-id", lat: -24.3, lng: 29.5, street: "761 Sebata Street" },
    ]);

    const url = new URL(fetchMock.mock.calls[0][0] as string);
    expect(url.pathname).toBe("/search/2/search/Lebowakgomo.json");
    expect(url.searchParams.get("countrySet")).toBe("ZA");
    expect(url.searchParams.get("typeahead")).toBe("true");
    expect(url.searchParams.get("lat")).toBe("-24.31");
    expect(url.searchParams.get("lon")).toBe("29.46");
    expect(url.searchParams.get("key")).toBe("test-tomtom-key");
  });

  it("geocodes South African addresses with optional position bias", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      results: [{ position: { lat: -24.3, lon: 29.5 }, address: { freeformAddress: "Lebowakgomo" } }],
    }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(geocode("Lebowakgomo", { lat: -24.31, lng: 29.46 })).resolves.toMatchObject({
      formattedAddress: "Lebowakgomo",
      lat: -24.3,
      lng: 29.5,
    });

    const url = new URL(fetchMock.mock.calls[0][0] as string);
    expect(url.pathname).toBe("/search/2/geocode/Lebowakgomo.json");
    expect(url.searchParams.get("countrySet")).toBe("ZA");
  });

  it("uses lat,lon for reverse-geocode paths and returns null for empty results", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ addresses: [] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(reverseGeocode(-24.3, 29.5)).resolves.toBeNull();
    expect(new URL(fetchMock.mock.calls[0][0] as string).pathname).toBe("/search/2/reverseGeocode/-24.3,29.5.json");
  });

  it("does not send reverse-geocode requests outside South Africa", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(reverseGeocode(40.7, -74)).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("aborts a reverse-geocode request after five seconds", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
    })));
    const lookup = reverseGeocode(-24.3, 29.5);

    await vi.advanceTimersByTimeAsync(5_000);

    await expect(lookup).resolves.toBeNull();
  });

  it("shows a friendly message for authorization failures without logging the key", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 403 })));
    const logError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const onFailure = vi.fn();

    await expect(geocode("Lebowakgomo", null, onFailure)).resolves.toBeNull();

    expect(onFailure).toHaveBeenCalledWith(expect.stringContaining("TomTom access is unavailable"));
    expect(logError.mock.calls.flat().join(" ")).not.toContain("test-tomtom-key");
  });

  it("returns a route summary and converts route geometry to [longitude, latitude]", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      routes: [{
        summary: { lengthInMeters: 12_000, travelTimeInSeconds: 1_200 },
        legs: [{ points: [{ latitude: -24.3, longitude: 29.5 }, { latitude: -24.4, longitude: 29.6 }] }],
      }],
    }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(route({ lat: -24.3, lng: 29.5 }, { lat: -24.4, lng: 29.6 })).resolves.toEqual({
      distanceKm: 12,
      durationMinutes: 20,
      coordinates: [[29.5, -24.3], [29.6, -24.4]],
    });
    expect(new URL(fetchMock.mock.calls[0][0] as string).pathname)
      .toBe("/routing/1/calculateRoute/-24.3,29.5:-24.4,29.6/json");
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

describe("server delivery distance estimate", () => {
  it("formats store distances in metres or kilometres based on coordinate distance", () => {
    expect(formatDistanceMeters(842)).toBe("842 m");
    expect(formatDistanceMeters(1_000)).toBe("1 km");
    expect(formatDistanceMeters(1_460)).toBe("1.5 km");
    expect(formatDistanceMeters(12_600)).toBe("13 km");
    expect(formatDistanceMeters(null)).toBeNull();
  });

  it("uses the buffered Haversine estimate without making a provider request", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const origin = { lat: -24.25, lng: 29.55 };
    const destination = { lat: -24.31, lng: 29.61 };

    await expect(getDrivingRouteInfo(origin.lat, origin.lng, destination.lat, destination.lng))
      .resolves.toMatchObject({
        distanceKm: haversineM(origin, destination) * 1.3 / 1_000,
      });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
