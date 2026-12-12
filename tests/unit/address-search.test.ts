import { afterEach, describe, expect, it, vi } from "vitest";
import { normalizeAddressSearchResults, reverseGeocodeLocation, searchAddressSuggestions } from "@/lib/address-search";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("address search results", () => {
  it("normalizes South African locality results and preserves their coordinates", () => {
    const results = normalizeAddressSearchResults({
      features: [{
        properties: {
          name: "Lebowakgomo Hospital",
          street: "Zone A",
          locality: "Lebowakgomo-P",
          city: "Lebowakgomo",
          countrycode: "ZA",
        },
        geometry: { coordinates: [29.5283096, -24.2940634] },
      }],
    });

    expect(results).toEqual([{
      label: "Lebowakgomo Hospital, Zone A, Lebowakgomo-P, Lebowakgomo",
      lat: -24.2940634,
      lng: 29.5283096,
    }]);
  });

  it("ignores results outside South Africa", () => {
    expect(normalizeAddressSearchResults({
      features: [{
        properties: { name: "Other place", countrycode: "BW" },
        geometry: { coordinates: [25, -24] },
      }],
    })).toEqual([]);
  });

  it("adds the local service area when a short area query has no South African result", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        features: [{
          properties: { name: "Some zone", countrycode: "IL" },
          geometry: { coordinates: [34.8, 32.1] },
        }],
      }), { headers: { "Content-Type": "application/json" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        features: [{
          properties: { name: "Lebowakgomo Hospital", street: "Zone A", countrycode: "ZA" },
          geometry: { coordinates: [29.5283, -24.2941] },
        }],
      }), { headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);

    const results = await searchAddressSuggestions("Zone A");

    expect(new URL(fetchMock.mock.calls[1][0] as string).searchParams.get("q"))
      .toBe("Zone A, Lebowakgomo, Limpopo, South Africa");
    expect(results[0]).toMatchObject({ label: "Lebowakgomo Hospital, Zone A", lat: -24.2941, lng: 29.5283 });
  });

  it("reverse geocodes the selected coordinates into a readable South African address", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      features: [{
        properties: { name: "Lebowakgomo Hospital", street: "Zone A", city: "Lebowakgomo", countrycode: "ZA" },
        geometry: { coordinates: [29.5283, -24.2941] },
      }],
    }), { headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(reverseGeocodeLocation(-24.2941, 29.5283))
      .resolves.toBe("Lebowakgomo Hospital, Zone A, Lebowakgomo");
    const url = new URL(fetchMock.mock.calls[0][0] as string);
    expect(url.pathname).toBe("/reverse");
    expect(url.searchParams.get("lat")).toBe("-24.2941");
    expect(url.searchParams.get("lon")).toBe("29.5283");
  });
});
