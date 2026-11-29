"use client";

// Member 4 / D4-03. Client-only implementation loaded through MapPicker.tsx
// with next/dynamic({ ssr: false }). Leaflet is never imported at module top
// level of a server-rendered component.

import { useEffect, useState } from "react";
import L from "leaflet";
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from "react-leaflet";
import { api } from "@/lib/operations-api";
import { useT } from "@/lib/i18n";
import { localizedErrorMessage } from "@/lib/i18n/errors";
import { parseValidCoordinatePair } from "@/lib/map-coordinates";
import { prefersReducedMotion } from "@/lib/motion";
import { geocodeAddress } from "@/lib/operations-map-data";

export interface MapPoint {
  lat: number;
  lng: number;
  address?: string;
}

export interface MapPickerProps {
  value?: MapPoint;
  onChange: (point: MapPoint) => void;
  height?: number;
  disabled?: boolean;
  /** Public donation flows hide raw coordinate entry and use a readable label instead. */
  allowCoordinateEntry?: boolean;
}

const DEFAULT_CENTRE: [number, number] = [7.8731, 80.7718];

// A local divIcon avoids depending on marker images hosted by a CDN.
const pinIcon = L.divIcon({
  className: "cms-map-pin",
  html: '<span aria-hidden="true" class="cms-map-pin-dot"></span>',
  iconSize: [24, 24],
  iconAnchor: [12, 12],
});

function KeyboardPan({ enabled, ariaLabel }: { enabled: boolean; ariaLabel: string }) {
  const map = useMap();
  useEffect(() => {
    const container = map.getContainer();
    container.tabIndex = 0;
    container.setAttribute("role", "application");
    container.setAttribute("aria-label", ariaLabel);
    const onKeyDown = (event: KeyboardEvent) => {
      if (!enabled) return;
      const step = 64;
      const moves: Record<string, [number, number]> = {
        ArrowLeft: [step, 0],
        ArrowRight: [-step, 0],
        ArrowUp: [0, step],
        ArrowDown: [0, -step],
      };
      const delta = moves[event.key];
      if (delta) {
        event.preventDefault();
        map.panBy(delta, { animate: !prefersReducedMotion() });
      }
    };
    container.addEventListener("keydown", onKeyDown);
    return () => container.removeEventListener("keydown", onKeyDown);
  }, [map, enabled, ariaLabel]);
  return null;
}

function ClickToPin({
  disabled,
  onPick,
}: {
  disabled: boolean;
  onPick: (lat: number, lng: number) => void;
}) {
  useMapEvents({
    click(event) {
      if (!disabled) onPick(event.latlng.lat, event.latlng.lng);
    },
  });
  return null;
}

function MapCenterUpdater({ lat, lng }: { lat: number; lng: number }) {
  const map = useMap();
  useEffect(() => {
    if (parseValidCoordinatePair(lat, lng)) {
      map.panTo([lat, lng], { animate: !prefersReducedMotion() });
    }
  }, [map, lat, lng]);
  return null;
}

function normalizeInitialPoint(value?: MapPoint): MapPoint {
  const valid = value ? parseValidCoordinatePair(value.lat, value.lng) : null;
  if (valid) {
    return { lat: valid.lat, lng: valid.lng, address: value?.address };
  }
  return { lat: DEFAULT_CENTRE[0], lng: DEFAULT_CENTRE[1] };
}

export default function MapPickerInner({
  value,
  onChange,
  height = 420,
  disabled = false,
  allowCoordinateEntry = true,
}: MapPickerProps) {
  const initialPoint = normalizeInitialPoint(value);
  const [point, setPoint] = useState<MapPoint>(initialPoint);
  const [latInput, setLatInput] = useState(String(initialPoint.lat));
  const [lngInput, setLngInput] = useState(String(initialPoint.lng));
  const [address, setAddress] = useState(value?.address ?? "");
  const [manual, setManual] = useState(false);
  const [approximate, setApproximate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tileError, setTileError] = useState(false);
  const [coordError, setCoordError] = useState("");
  const t = useT();
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!value) return;
    const valid = parseValidCoordinatePair(value.lat, value.lng);
    if (valid) {
      setPoint({ lat: valid.lat, lng: valid.lng, address: value.address });
      setLatInput(String(valid.lat));
      setLngInput(String(valid.lng));
      setCoordError("");
    }
    setAddress(value.address ?? "");
  }, [value?.lat, value?.lng, value?.address]); // eslint-disable-line react-hooks/exhaustive-deps

  const commit = (next: MapPoint) => {
    const valid = parseValidCoordinatePair(next.lat, next.lng);
    if (!valid) return;
    const normalized: MapPoint = { ...next, lat: valid.lat, lng: valid.lng };
    setPoint(normalized);
    setLatInput(String(valid.lat));
    setLngInput(String(valid.lng));
    setCoordError("");
    onChange(normalized);
  };

  const search = async () => {
    if (!address.trim() || disabled) return;
    setBusy(true);
    setNotice("");
    const result = await geocodeAddress(api, address);
    setBusy(false);

    if (result.ok) {
      setApproximate(false);
      setManual(false);
      commit({ lat: result.point.lat, lng: result.point.lng, address: address.trim() });
      return;
    }

    // Geocoder offline / 403 / 404 / 429 / 500 / timeout / invalid coordinates:
    // soft fallback, never throw to the page.
    setApproximate(true);
    setManual(allowCoordinateEntry);
    const baseMessage =
      result.reason === "error"
        ? localizedErrorMessage(result.error, t)
        : t("map.noCoordinates");
    setNotice(
      allowCoordinateEntry
        ? `${baseMessage} ${t("map.manualHint")}`
        : baseMessage
    );
  };

  const updateManual = (field: "lat" | "lng", raw: string) => {
    const nextLatRaw = field === "lat" ? raw : latInput;
    const nextLngRaw = field === "lng" ? raw : lngInput;
    if (field === "lat") setLatInput(raw);
    else setLngInput(raw);

    const valid = parseValidCoordinatePair(nextLatRaw, nextLngRaw);
    if (!valid) {
      setCoordError(t("map.invalidCoordinates"));
      return;
    }
    setCoordError("");
    commit({ ...point, lat: valid.lat, lng: valid.lng });
  };

  return (
    <div className="map-picker">
      <div className="map-picker-toolbar">
        <label htmlFor="map-picker-address">{t("map.addressSearch")}</label>
        <div className="inline">
          <input
            id="map-picker-address"
            type="search"
            value={address}
            disabled={disabled || busy}
            placeholder={t("map.addressPlaceholder")}
            onChange={(event) => setAddress(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void search();
              }
            }}
          />
          <button type="button" onClick={() => void search()} disabled={disabled || busy || !address.trim()}>
            {busy ? t("map.searching") : t("map.findOnMap")}
          </button>
          {allowCoordinateEntry ? (
            <button type="button" disabled={disabled} onClick={() => setManual((current) => !current)}>
              {manual ? t("map.hideCoordinates") : t("map.enterCoordinates")}
            </button>
          ) : null}
        </div>
        <p className="muted small">
          {t("map.pinHint")}
        </p>
      </div>

      <div className="map" style={{ height }}>
        <MapContainer center={[point.lat, point.lng]} zoom={8} style={{ height: "100%", width: "100%" }}>
          <TileLayer
            attribution="&copy; OpenStreetMap contributors"
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            eventHandlers={{
              tileerror: () => setTileError(true),
              tileload: () => setTileError(false),
            }}
          />
          <MapCenterUpdater lat={point.lat} lng={point.lng} />
          <KeyboardPan enabled={!disabled} ariaLabel={t("map.mapAria")} />
          <ClickToPin
            disabled={disabled}
            onPick={(lat, lng) => {
              setApproximate(true);
              commit({ ...point, lat, lng });
            }}
          />
          <Marker position={[point.lat, point.lng]} icon={pinIcon} />
        </MapContainer>
      </div>

      {tileError && (
        <p className="muted small" role="status">
          {t("map.tileError")}
        </p>
      )}

      {(manual || approximate || notice) && (
        <div className="map-picker-manual panel" aria-live="polite">
          {approximate && <p className="badge badge-warn">{t("map.approximate")}</p>}
          {notice && <p className="error small">{notice}</p>}
          {allowCoordinateEntry && (manual || approximate) ? (
            <>
              <div className="inline">
                <label htmlFor="map-picker-lat">{t("map.latitude")}</label>
                <input
                  id="map-picker-lat"
                  type="number"
                  step="any"
                  min={-90}
                  max={90}
                  disabled={disabled}
                  value={latInput}
                  onChange={(event) => updateManual("lat", event.target.value)}
                />
                <label htmlFor="map-picker-lng">{t("map.longitude")}</label>
                <input
                  id="map-picker-lng"
                  type="number"
                  step="any"
                  min={-180}
                  max={180}
                  disabled={disabled}
                  value={lngInput}
                  onChange={(event) => updateManual("lng", event.target.value)}
                />
              </div>
              {coordError && <p className="error small" role="alert">{coordError}</p>}
            </>
          ) : null}
        </div>
      )}
    </div>
  );
}
