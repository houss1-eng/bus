import { useEffect, type ReactNode } from 'react';
import L from 'leaflet';
import { MapContainer, TileLayer, ZoomControl, useMap, useMapEvents } from 'react-leaflet';
import { useConfig } from '@/contexts/ConfigContext';
import { cn } from '@/lib/utils';

export const DEFAULT_CENTER: [number, number] = [33.8815, 10.0982];

/** Keeps Leaflet's size in sync with its container (sidebars, sheets, resizes). */
function AutoResize() {
  const map = useMap();
  useEffect(() => {
    const el = map.getContainer();
    const ro = new ResizeObserver(() => map.invalidateSize({ pan: false }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [map]);
  return null;
}

export function BaseMap({
  center = DEFAULT_CENTER,
  zoom = 14,
  children,
  className,
  zoomControl = true,
}: {
  center?: [number, number];
  zoom?: number;
  children?: ReactNode;
  className?: string;
  zoomControl?: boolean;
}) {
  // The tile server is configurable (MAP_TILE_URL); keying on it also refreshes the attribution.
  const { map } = useConfig();
  return (
    <MapContainer center={center} zoom={zoom} zoomControl={false} className={cn('size-full', className)} preferCanvas={false}>
      {/* The site sends no referrer, but OpenStreetMap's tile servers block requests that
          don't name the site, so tiles alone send the origin (never the page path). */}
      <TileLayer
        key={map.tileUrl}
        url={map.tileUrl}
        attribution={map.attribution}
        maxZoom={19}
        className="map-tiles"
        referrerPolicy="strict-origin"
      />
      {zoomControl && <ZoomControl position="bottomright" />}
      <AutoResize />
      {children}
    </MapContainer>
  );
}

/** Fits the map to a set of points whenever `fitKey` changes. */
export function FitBounds({ points, fitKey, padding = 48, maxZoom = 16 }: { points: [number, number][]; fitKey: string; padding?: number; maxZoom?: number }) {
  const map = useMap();
  useEffect(() => {
    if (!points.length) return;
    if (points.length === 1) map.setView(points[0], Math.min(maxZoom, 16));
    else map.fitBounds(L.latLngBounds(points), { padding: [padding, padding], maxZoom });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey, map]);
  return null;
}

/** Keeps the bus in view; any manual drag turns following off. */
export function FollowPosition({
  position,
  enabled,
  onUserMove,
}: {
  position: { lat: number; lng: number } | null | undefined;
  enabled: boolean;
  onUserMove?: () => void;
}) {
  const map = useMap();
  useMapEvents({ dragstart: () => onUserMove?.() });
  useEffect(() => {
    if (!enabled || !position) return;
    const target = L.latLng(position.lat, position.lng);
    const bounds = map.getBounds().pad(-0.25);
    if (!bounds.contains(target)) map.panTo(target, { animate: true, duration: 0.8 });
  }, [enabled, position?.lat, position?.lng, map, position]);
  return null;
}

/** Exposes the Leaflet map instance to the parent (for overlay buttons outside MapContainer). */
export function MapRef({ onReady }: { onReady: (map: L.Map) => void }) {
  const map = useMap();
  useEffect(() => onReady(map), [map, onReady]);
  return null;
}

export function MapClick({ onClick }: { onClick: (lat: number, lng: number) => void }) {
  useMapEvents({ click: (e) => onClick(e.latlng.lat, e.latlng.lng) });
  return null;
}
