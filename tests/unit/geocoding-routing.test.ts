import { afterEach, describe, expect, it, vi } from "vitest";
import { haversineM } from "@/lib/geo";
import { googleMapsNavigationUrl } from "@/lib/navigation";
import { reverseGeocode, searchAddresses } from "@/lib/geocoding";
import { getDrivingRouteInfo } from "@/lib/routing";

vi.mock("server-only", () => ({}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("HERE address search", () => {
  it("requests South African autosuggestions and normalizes structured addresses", async () => {
    vi.stubEnv("NEXT_PUBLIC_HERE_API_KEY", "test-here-key");
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      items: [
        {
          title: "14 Zone A",
          position: { lat: -24.2941, lng: 29.5283 },
          address: { label: "14 Zone A, Lebowakgomo", houseNumber: "14", street: "Zone A", district: "Zone A", suburb: "Lebowakgomo-P", city: "Lebowakgomo" },
        },
        { title: "Missing position", address: { label: "Invalid" } },
      ],
    }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(searchAddresses("Zone A")).resolves.toEqual([{
      label: "14 Zone A, Lebowakgomo",
      formattedAddress: "14 Zone A, Lebowakgomo",
      street: "14 Zone A",
      district: "Zone A",
      suburb: "Lebowakgomo-P",
      city: "Lebowakgomo",
      lat: -24.2941,
      lng: 29.5283,
    }]);

    const url = new URL(fetchMock.mock.calls[0][0] as string);
    expect(url.pathname).toBe("/v1/autosuggest");
    expect(url.searchParams.get("at")).toBe("-24.305,29.465");
    expect(url.searchParams.get("in")).toBe("countryCode:ZAF");
    expect(url.searchParams.get("limit")).toBe("6");
    expect(url.searchParams.get("apiKey")).toBe("test-here-key");
  });

  it("falls back to OpenStreetMap when no HERE key is set", async () => {
    vi.stubEnv("NEXT_PUBLIC_HERE_API_KEY", "");
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify([{
      display_name: "Zone F, Lebowakgomo, South Africa",
      lat: "-24.3",
      lon: "29.5",
      address: { road: "Zone F", suburb: "Lebowakgomo", city: "Lebowakgomo" },
    }]), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(searchAddresses("Zone F")).resolves.toMatchObject([{
      formattedAddress: "Zone F, Lebowakgomo, South Africa",
      street: "Zone F",
      suburb: "Lebowakgomo",
      city: "Lebowakgomo",
      lat: -24.3,
      lng: 29.5,
    }]);
    expect(String(fetchMock.mock.calls[0][0])).toContain("/api/geocoding/search?");
  });

  it("reverse geocodes coordinates with HERE", async () => {
    vi.stubEnv("NEXT_PUBLIC_HERE_API_KEY", "test-here-key");
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      items: [{
        position: { lat: -24.2941, lng: 29.5283 },
        address: { label: "Lebowakgomo Hospital, Zone A", street: "Zone A", district: "Zone A", city: "Lebowakgomo" },
      }],
    }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(reverseGeocode(-24.2941, 29.5283)).resolves.toMatchObject({
      formattedAddress: "Lebowakgomo Hospital, Zone A",
      district: "Zone A",
      city: "Lebowakgomo",
      lat: -24.2941,
      lng: 29.5283,
    });
    const url = new URL(fetchMock.mock.calls[0][0] as string);
    expect(url.pathname).toBe("/v1/revgeocode");
    expect(url.searchParams.get("at")).toBe("-24.2941,29.5283");
  });

  it("uses a Nominatim display name when structured address fields are missing", async () => {
    vi.stubEnv("NEXT_PUBLIC_HERE_API_KEY", "");
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      display_name: "Lebowakgomo Hospital, Lebowakgomo, Limpopo, South Africa",
      lat: "-24.2941",
      lon: "29.5283",
    }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(reverseGeocode(-24.2941, 29.5283)).resolves.toMatchObject({
      formattedAddress: "Lebowakgomo Hospital, Lebowakgomo, Limpopo, South Africa",
      city: null,
      lat: -24.2941,
      lng: 29.5283,
    });
    expect(String(fetchMock.mock.calls[0][0])).toContain("/api/geocoding/reverse?");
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

describe("HERE routing fallback", () => {
  it("uses a 30% buffered Haversine estimate when no HERE key is set", async () => {
    vi.stubEnv("NEXT_PUBLIC_HERE_API_KEY", "");
    const origin = { lat: -24.25, lng: 29.55 };
    const destination = { lat: -24.31, lng: 29.61 };

    await expect(getDrivingRouteInfo(origin.lat, origin.lng, destination.lat, destination.lng))
      .resolves.toMatchObject({
        distanceKm: haversineM(origin, destination) * 1.3 / 1_000,
      });
  });
});
