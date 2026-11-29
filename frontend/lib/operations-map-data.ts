import { parseValidCoordinatePair, type LatLngPoint } from "./map-coordinates";

export interface MapLayerTask<T> {
  key: string;
  run: () => Promise<T[]>;
}

export interface MapLayerLoadResult<T> {
  items: T[];
  errors: Record<string, string>;
}

/**
 * Runs independent map layer requests via Promise.allSettled so a 403 or other
 * failure on one source never discards markers from successful sources.
 */
export async function loadMapLayers<T>(
  tasks: MapLayerTask<T>[],
  formatError: (error: unknown) => string
): Promise<MapLayerLoadResult<T>> {
  const results = await Promise.allSettled(tasks.map((task) => task.run()));
  const items: T[] = [];
  const errors: Record<string, string> = {};

  results.forEach((result, index) => {
    if (result.status === "fulfilled") {
      items.push(...result.value);
    } else {
      errors[tasks[index].key] = formatError(result.reason);
    }
  });

  return { items, errors };
}

export type GeocodeOutcome =
  | { ok: true; point: LatLngPoint }
  | { ok: false; reason: "empty" | "not_found" }
  | { ok: false; reason: "error"; error: unknown };

export type GeocodeFetcher = <T>(path: string, init?: RequestInit) => Promise<T>;

const DEFAULT_GEOCODE_TIMEOUT_MS = 10_000;

/**
 * Queries the backend geocoding endpoint with a bounded timeout and validates
 * the returned coordinates before they reach Leaflet.
 */
export async function geocodeAddress(
  fetcher: GeocodeFetcher,
  address: string,
  timeoutMs: number = DEFAULT_GEOCODE_TIMEOUT_MS
): Promise<GeocodeOutcome> {
  const query = address.trim();
  if (!query) {
    return { ok: false, reason: "empty" };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new DOMException("Geocoding request timed out.", "TimeoutError"));
  }, timeoutMs);

  try {
    const found = await fetcher<{ lat?: unknown; lng?: unknown } | null>(
      `/geo/geocode?address=${encodeURIComponent(query)}`,
      { signal: controller.signal }
    );
    const point = found ? parseValidCoordinatePair(found.lat, found.lng) : null;
    if (!point) {
      return { ok: false, reason: "not_found" };
    }
    return { ok: true, point };
  } catch (error) {
    return { ok: false, reason: "error", error };
  } finally {
    clearTimeout(timer);
  }
}
