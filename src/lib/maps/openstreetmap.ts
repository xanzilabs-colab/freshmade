const TILE_SIZE = 256;
const MAX_MERCATOR_LAT = 85.05112878;

export type MapPoint = { lat: number; lng: number };
export type MapTile = { x: number; y: number; url: string; left: number; top: number };

export function pointToWorld(point: MapPoint, zoom: number) {
  const scale = TILE_SIZE * 2 ** zoom;
  const latitude = Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, point.lat)) * Math.PI / 180;
  return {
    x: (point.lng + 180) / 360 * scale,
    y: (1 - Math.asinh(Math.tan(latitude)) / Math.PI) / 2 * scale,
  };
}

export function worldToPoint(x: number, y: number, zoom: number): MapPoint {
  const scale = TILE_SIZE * 2 ** zoom;
  const wrappedX = ((x % scale) + scale) % scale;
  const clampedY = Math.max(0, Math.min(scale, y));
  const latitude = Math.atan(Math.sinh(Math.PI * (1 - 2 * clampedY / scale))) * 180 / Math.PI;
  return { lat: latitude, lng: wrappedX / scale * 360 - 180 };
}

export function visibleOsmTiles(center: MapPoint, zoom: number, width: number, height: number): MapTile[] {
  const centerWorld = pointToWorld(center, zoom);
  const tileCount = 2 ** zoom;
  const minX = Math.floor((centerWorld.x - width / 2) / TILE_SIZE);
  const maxX = Math.floor((centerWorld.x + width / 2) / TILE_SIZE);
  const minY = Math.max(0, Math.floor((centerWorld.y - height / 2) / TILE_SIZE));
  const maxY = Math.min(tileCount - 1, Math.floor((centerWorld.y + height / 2) / TILE_SIZE));

  const tiles: MapTile[] = [];
  for (let x = minX; x <= maxX; x++) {
    for (let y = minY; y <= maxY; y++) {
      const wrappedX = ((x % tileCount) + tileCount) % tileCount;
      tiles.push({
        x: wrappedX,
        y,
        url: `https://tile.openstreetmap.org/${zoom}/${wrappedX}/${y}.png`,
        left: x * TILE_SIZE - centerWorld.x + width / 2,
        top: y * TILE_SIZE - centerWorld.y + height / 2,
      });
    }
  }
  return tiles;
}
