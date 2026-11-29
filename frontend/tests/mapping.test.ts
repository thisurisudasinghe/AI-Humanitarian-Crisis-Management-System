import assert from "node:assert/strict";
import test from "node:test";
import { ApiError } from "../lib/api";
import { localizedErrorMessage } from "../lib/i18n/errors";
import {
  isValidLatLng,
  parseFiniteCoordinate,
  parseValidCoordinatePair
} from "../lib/map-coordinates";
import { geocodeAddress, loadMapLayers, type GeocodeFetcher } from "../lib/operations-map-data";

const t = (key: string): string => {
  const messages: Record<string, string> = {
    "apiErrors.forbidden": "You do not have permission to perform this action.",
    "apiErrors.notFound": "The requested item was not found.",
    "apiErrors.geocodeNotFound": "The location could not be found. Please adjust the address or coordinates.",
    "apiErrors.rateLimited": "Too many requests. Please wait a moment and try again.",
    "apiErrors.server": "Server error. Please try again later.",
    "apiErrors.generic": "Something went wrong. Please try again."
  };
  return messages[key] ?? key;
};

test("Scenario 1: all map APIs succeed and preserve all markers", async () => {
  const result = await loadMapLayers(
    [
      { key: "shelters", run: async () => [{ id: "s1", lat: 6.9, lng: 79.86 }] },
      { key: "centres", run: async () => [{ id: "c1", lat: 7.29, lng: 80.63 }] },
      { key: "areas", run: async () => [{ id: "a1", lat: 8.31, lng: 80.4 }] }
    ],
    (err) => localizedErrorMessage(err, t)
  );

  assert.equal(result.items.length, 3);
  assert.deepEqual(result.errors, {});
});

test("Scenario 2: HTTP 403 on one map API preserves markers from successful APIs", async () => {
  const result = await loadMapLayers(
    [
      { key: "shelters", run: async () => [{ id: "s1", lat: 6.9, lng: 79.86 }] },
      {
        key: "resources",
        run: async () => {
          throw new ApiError(403, { status: 403, code: "FORBIDDEN", title: "Forbidden" });
        }
      },
      { key: "areas", run: async () => [{ id: "a1", lat: 8.31, lng: 80.4 }] }
    ],
    (err) => localizedErrorMessage(err, t)
  );

  assert.deepEqual(
    result.items.map((item) => item.id),
    ["s1", "a1"]
  );
  assert.deepEqual(result.errors, {
    resources: "You do not have permission to perform this action."
  });
});

test("Scenario 3: multiple map APIs fail (403, 500, network) without blanking remaining layers", async () => {
  const result = await loadMapLayers(
    [
      { key: "shelters", run: async () => [{ id: "s1", lat: 6.9, lng: 79.86 }] },
      {
        key: "resources",
        run: async () => {
          throw new ApiError(403, { status: 403, code: "FORBIDDEN" });
        }
      },
      {
        key: "volunteers",
        run: async () => {
          throw new ApiError(500, { status: 500, title: "Internal Server Error" });
        }
      },
      {
        key: "tasks",
        run: async () => {
          throw new TypeError("Failed to fetch");
        }
      }
    ],
    (err) => localizedErrorMessage(err, t)
  );

  assert.deepEqual(result.items.map((item) => item.id), ["s1"]);
  assert.equal(result.errors.resources, "You do not have permission to perform this action.");
  assert.equal(result.errors.volunteers, "Server error. Please try again later.");
  assert.equal(result.errors.tasks, "Something went wrong. Please try again.");
});

test("Scenario 4: geocoding handles 403, 404, 429, 500, network failures, and timeouts", async () => {
  for (const [status, expected] of [
    [403, "You do not have permission to perform this action."],
    [404, "The requested item was not found."],
    [429, "Too many requests. Please wait a moment and try again."],
    [500, "Server error. Please try again later."]
  ] as const) {
    const outcome = await geocodeAddress(async () => {
      throw new ApiError(status, { status });
    }, "Colombo");
    assert.equal(outcome.ok, false);
    assert.equal(outcome.reason, "error");
    if (outcome.reason === "error") {
      assert.equal(localizedErrorMessage(outcome.error, t), expected);
    }
  }

  const networkOutcome = await geocodeAddress(async () => {
    throw new TypeError("NetworkError when attempting to fetch resource.");
  }, "Colombo");
  assert.equal(networkOutcome.ok, false);
  assert.equal(networkOutcome.reason, "error");

  const timeoutOutcome = await geocodeAddress(
    (_path, init) =>
      new Promise((_, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(init.signal?.reason ?? new DOMException("Timed out", "TimeoutError"));
        });
      }),
    "Colombo",
    20
  );
  assert.equal(timeoutOutcome.ok, false);
  assert.equal(timeoutOutcome.reason, "error");
});

test("Scenario 5: invalid, missing, NaN, infinite, and out-of-bounds coordinates are rejected", () => {
  assert.equal(parseFiniteCoordinate(null), null);
  assert.equal(parseFiniteCoordinate(undefined), null);
  assert.equal(parseFiniteCoordinate(""), null);
  assert.equal(parseFiniteCoordinate("   "), null);
  assert.equal(parseFiniteCoordinate(true), null);
  assert.equal(parseFiniteCoordinate(Number.NaN), null);
  assert.equal(parseFiniteCoordinate(Number.POSITIVE_INFINITY), null);
  assert.equal(parseFiniteCoordinate(Number.NEGATIVE_INFINITY), null);

  assert.equal(isValidLatLng(90, 180), true);
  assert.equal(isValidLatLng(-90, -180), true);
  assert.equal(isValidLatLng(0, 0), true);
  assert.equal(isValidLatLng(90.0001, 0), false);
  assert.equal(isValidLatLng(-90.0001, 0), false);
  assert.equal(isValidLatLng(0, 180.0001), false);
  assert.equal(isValidLatLng(0, -180.0001), false);

  assert.equal(parseValidCoordinatePair(120, 79.86), null);
  assert.equal(parseValidCoordinatePair(6.9, -200), null);
  assert.equal(parseValidCoordinatePair(Number.NaN, 79.86), null);
  assert.equal(parseValidCoordinatePair("", ""), null);
  assert.deepEqual(parseValidCoordinatePair("6.9271", "79.8612"), {
    lat: 6.9271,
    lng: 79.8612
  });
});

test("Scenario 5b: geocoder returning invalid coordinates is treated as not_found without crashing", async () => {
  const mockResult = (value: unknown): GeocodeFetcher =>
    async <T>() => value as T;

  const outOfRange = await geocodeAddress(mockResult({ lat: 95, lng: 80 }), "Invalid Place");
  assert.deepEqual(outOfRange, { ok: false, reason: "not_found" });

  const nanCoords = await geocodeAddress(mockResult({ lat: Number.NaN, lng: 80 }), "NaN Place");
  assert.deepEqual(nanCoords, { ok: false, reason: "not_found" });

  const validCoords = await geocodeAddress(mockResult({ lat: "6.9271", lng: "79.8612" }), "Colombo");
  assert.deepEqual(validCoords, { ok: true, point: { lat: 6.9271, lng: 79.8612 } });
});
