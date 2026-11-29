export interface LatLngPoint {
  lat: number;
  lng: number;
}

/**
 * Parses a numeric coordinate while rejecting null, undefined, booleans,
 * empty/whitespace strings, NaN, and +/-Infinity.
 */
export function parseFiniteCoordinate(value: unknown): number | null {
  if (value === null || value === undefined || typeof value === "boolean") {
    return null;
  }
  if (typeof value === "string" && !value.trim()) {
    return null;
  }
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function isValidLatLng(lat: number | null, lng: number | null): boolean {
  return (
    lat !== null &&
    lng !== null &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

/**
 * Validates and normalizes a latitude/longitude pair.
 * Returns null if either coordinate is missing, non-finite, or out of bounds
 * (latitude must be in [-90, 90], longitude in [-180, 180]).
 */
export function parseValidCoordinatePair(
  latValue: unknown,
  lngValue: unknown
): LatLngPoint | null {
  const lat = parseFiniteCoordinate(latValue);
  const lng = parseFiniteCoordinate(lngValue);
  if (!isValidLatLng(lat, lng)) {
    return null;
  }
  return { lat: lat!, lng: lng! };
}
