export type LatLng = { lat: number; lng: number };
export function parseCoordinates(lat: string | null, lng: string | null): LatLng | null {
  if (lat === null || lng === null || !lat.trim() || !lng.trim()) return null;
  const parsedLat = Number(lat);
  const parsedLng = Number(lng);
  if (!Number.isFinite(parsedLat) || !Number.isFinite(parsedLng) || Math.abs(parsedLat) > 90 || Math.abs(parsedLng) > 180) return null;
  return { lat: parsedLat, lng: parsedLng };
}

export function haversineM(a: LatLng, b: LatLng) {
  const radius = 6_371_000;
  const rad = (degrees: number) => degrees * Math.PI / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const value = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * radius * Math.asin(Math.sqrt(value)));
}

export function formatDistanceMeters(distanceMeters: number | null | undefined) {
  if (typeof distanceMeters !== "number" || !Number.isFinite(distanceMeters) || distanceMeters < 0) return null;
  if (distanceMeters < 1_000) return `${Math.round(distanceMeters)} m`;
  const kilometers = distanceMeters / 1_000;
  const label = kilometers < 10 ? kilometers.toFixed(1).replace(/\.0$/, "") : String(Math.round(kilometers));
  return `${label} km`;
}

export function nearestNeighbour<T extends { lat: number; lng: number }>(origin: LatLng, points: T[]) {
  const remaining = [...points];
  const ordered: T[] = [];
  let current = origin;
  while (remaining.length) {
    let bestIndex = 0;
    for (let index = 1; index < remaining.length; index += 1) {
      if (haversineM(current, remaining[index]) < haversineM(current, remaining[bestIndex])) bestIndex = index;
    }
    const [next] = remaining.splice(bestIndex, 1);
    ordered.push(next);
    current = next;
  }
  return ordered;
}

export const geoPointWkt = (point: LatLng) => `SRID=4326;POINT(${point.lng} ${point.lat})`;
