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
      postalCode: null,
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

  it("uses HERE geocoding when autocomplete misses the typed street", async () => {
    vi.stubEnv("NEXT_PUBLIC_HERE_API_KEY", "test-here-key");
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        items: [{
          resultType: "houseNumber",
          houseNumberType: "interpolated",
          title: "42 Other Street, Sampletown",
          position: { lat: -24.2941, lng: 29.5283 },
          address: { label: "42 Other Street, Sampletown", houseNumber: "42", street: "Other Street", city: "Sampletown" },
        }],
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        items: [{
          resultType: "houseNumber",
          houseNumberType: "PA",
          title: "42 Example Street, Sampletown",
          position: { lat: -24.2942, lng: 29.5284 },
          address: { label: "42 Example Street, Sampletown", houseNumber: "42", street: "Example Street", city: "Sampletown" },
        }],
      }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(searchAddresses("42 Example St, Sampletown, 1234")).resolves.toMatchObject([{
      formattedAddress: "42 Example Street, Sampletown",
      street: "42 Example Street",
      city: "Sampletown",
    }]);
    expect(new URL(fetchMock.mock.calls[0][0] as string).pathname).toBe("/v1/autosuggest");
    expect(new URL(fetchMock.mock.calls[1][0] as string).pathname).toBe("/v1/geocode");
  });

  it("keeps numbered street suggestions when a provider omits a locality token", async () => {
    vi.stubEnv("NEXT_PUBLIC_HERE_API_KEY", "test-here-key");
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      items: [{
        title: "761 Example Street",
        position: { lat: -24.2941, lng: 29.5283 },
        address: { label: "761 Example Street", houseNumber: "761", street: "Example Street" },
      }],
    }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(searchAddresses("761 Example St, Sampletown, 1234")).resolves.toMatchObject([{
      formattedAddress: "761 Example Street",
      street: "761 Example Street",
    }]);
  });

  it("falls back to relevant OSM results when HERE suggestions do not match", async () => {
    vi.stubEnv("NEXT_PUBLIC_HERE_API_KEY", "test-here-key");
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        items: [{
          title: "Other Township",
          position: { lat: -24.2941, lng: 29.5283 },
          address: { label: "Other Township" },
        }],
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ items: [] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify([{
        display_name: "Zone F, Sampletown, South Africa",
        lat: "-24.3",
        lon: "29.5",
        address: { road: "Zone F", town: "Sampletown" },
      }]), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(searchAddresses("Zone F, Sampletown")).resolves.toMatchObject([{
      formattedAddress: "Zone F, Sampletown, South Africa",
      street: "Zone F",
      city: "Sampletown",
    }]);
    expect(new URL(fetchMock.mock.calls[0][0] as string).hostname).toBe("autosuggest.search.hereapi.com");
    expect(new URL(fetchMock.mock.calls[1][0] as string).hostname).toBe("geocode.search.hereapi.com");
    expect(String(fetchMock.mock.calls[2][0])).toContain("/api/geocoding/search?");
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

  it("confirms HERE street names with the local reverse lookup", async () => {
    vi.stubEnv("NEXT_PUBLIC_HERE_API_KEY", "test-here-key");
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        items: [{
          resultType: "street",
          position: { lat: -24.2941, lng: 29.5283 },
          address: { label: "Zone A, Lebowakgomo", street: "Zone A", district: "Zone A", city: "Lebowakgomo" },
        }],
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        display_name: "Zone A, Lebowakgomo, 0737, South Africa",
        lat: "-24.2941",
        lon: "29.5283",
        address: { road: "Zone A", suburb: "Lebowakgomo", town: "Lebowakgomo", postcode: "0737" },
      }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(reverseGeocode(-24.2941, 29.5283)).resolves.toMatchObject({
      formattedAddress: "Zone A, Lebowakgomo, 0737",
      street: "Zone A",
      city: "Lebowakgomo",
      lat: -24.2941,
      lng: 29.5283,
    });
    const url = new URL(fetchMock.mock.calls[0][0] as string);
    expect(url.pathname).toBe("/v1/revgeocode");
    expect(url.searchParams.get("at")).toBe("-24.2941,29.5283");
    expect(String(fetchMock.mock.calls[1][0])).toContain("/api/geocoding/reverse?");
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

  it("rejects interpolated HERE house numbers and falls back to the mapped local address", async () => {
    vi.stubEnv("NEXT_PUBLIC_HERE_API_KEY", "test-here-key");
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        items: [{
          resultType: "houseNumber",
          houseNumberType: "interpolated",
          position: { lat: -24.2941, lng: 29.5283 },
          address: {
            label: "999 Fake Street, Lebowakgomo, 0737",
            houseNumber: "999",
            street: "Fake Street",
            city: "Lebowakgomo",
            postalCode: "0737",
          },
        }],
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        display_name: "Zone F, Lebowakgomo, 0737, South Africa",
        lat: "-24.2941",
        lon: "29.5283",
        address: { road: "Zone F", suburb: "Lebowakgomo", town: "Lebowakgomo", postcode: "0737" },
      }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(reverseGeocode(-24.2941, 29.5283)).resolves.toMatchObject({
      formattedAddress: "Zone F, Lebowakgomo, 0737",
      street: "Zone F",
      city: "Lebowakgomo",
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1][0])).toContain("/api/geocoding/reverse?");
  });

  it("omits a house number when GPS accuracy cannot distinguish neighboring homes", async () => {
    vi.stubEnv("NEXT_PUBLIC_HERE_API_KEY", "test-here-key");
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        items: [{
          resultType: "houseNumber",
          houseNumberType: "PA",
          distance: 3,
          position: { lat: -24.2941, lng: 29.5283 },
          address: { label: "41 Example Street, Sampletown", houseNumber: "41", street: "Example Street", city: "Sampletown" },
        }],
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        display_name: "42 Example Street, Sampletown, 1234, South Africa",
        lat: "-24.2941",
        lon: "29.5283",
        address: { house_number: "42", road: "Example Street", town: "Sampletown", postcode: "1234" },
      }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(reverseGeocode(-24.2941, 29.5283, undefined, 20)).resolves.toMatchObject({
      formattedAddress: "Example Street, Sampletown, 1234",
      street: "Example Street",
      city: "Sampletown",
    });
  });

  it("omits street details when GPS accuracy is too broad to identify a street", async () => {
    vi.stubEnv("NEXT_PUBLIC_HERE_API_KEY", "test-here-key");
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        items: [{
          resultType: "street",
          position: { lat: -24.2941, lng: 29.5283 },
          address: { label: "Main Street, Sampletown", street: "Main Street", city: "Sampletown" },
        }],
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        display_name: "Main Street, Sampletown, 1234, South Africa",
        lat: "-24.2941",
        lon: "29.5283",
        address: { road: "Main Street", town: "Sampletown", postcode: "1234" },
      }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(reverseGeocode(-24.2941, 29.5283, undefined, 40)).resolves.toMatchObject({
      formattedAddress: "Sampletown, 1234",
      street: null,
      city: "Sampletown",
    });
  });

  it("falls back to township and postal details when HERE and OSM street names disagree", async () => {
    vi.stubEnv("NEXT_PUBLIC_HERE_API_KEY", "test-here-key");
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        items: [{
          resultType: "street",
          position: { lat: -24.2941, lng: 29.5283 },
          address: { label: "Wrong Road, Sampletown", street: "Wrong Road", city: "Sampletown" },
        }],
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        display_name: "Correct Road, Sampletown, 1234, South Africa",
        lat: "-24.2941",
        lon: "29.5283",
        address: { road: "Correct Road", town: "Sampletown", postcode: "1234" },
      }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(reverseGeocode(-24.2941, 29.5283)).resolves.toMatchObject({
      formattedAddress: "Sampletown, 1234",
      street: null,
      city: "Sampletown",
      postalCode: "1234",
    });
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
