import { describe, expect, it } from "vitest";
import { pointToWorld, visibleOsmTiles, worldToPoint } from "@/lib/maps/openstreetmap";

describe("OpenStreetMap pin map coordinates", () => {
  it("round-trips the default Lebowakgomo map point", () => {
    const point = { lat: -24.305, lng: 29.465 };
    const world = pointToWorld(point, 16);
    const restored = worldToPoint(world.x, world.y, 16);

    expect(restored.lat).toBeCloseTo(point.lat, 7);
    expect(restored.lng).toBeCloseTo(point.lng, 7);
  });

  it("returns visible OpenStreetMap tiles around the selected map center", () => {
    const tiles = visibleOsmTiles({ lat: -24.305, lng: 29.465 }, 16, 400, 600);

    expect(tiles.length).toBeGreaterThan(4);
    expect(tiles.every((tile) => tile.url.startsWith("https://tile.openstreetmap.org/16/"))).toBe(true);
    expect(tiles.some((tile) => tile.left <= 200 && tile.left + 256 >= 200 && tile.top <= 300 && tile.top + 256 >= 300)).toBe(true);
  });
});
