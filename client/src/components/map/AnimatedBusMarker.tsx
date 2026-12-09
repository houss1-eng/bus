import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import L from 'leaflet';
import { Marker } from 'react-leaflet';
import { busIcon, type BusMarkerState } from './icons';

/**
 * 🚌 marker that glides smoothly between GPS updates (requestAnimationFrame interpolation)
 * and faces its direction of travel.
 */
export function AnimatedBusMarker({
  position,
  heading,
  state,
  label,
  demo,
  onClick,
  children,
}: {
  position: { lat: number; lng: number };
  heading?: number | null;
  state: BusMarkerState;
  label?: string;
  demo?: boolean;
  onClick?: () => void;
  children?: ReactNode;
}) {
  const markerRef = useRef<L.Marker | null>(null);
  // Stable initial position: later moves are animated imperatively, not by re-rendering.
  const [initial] = useState<[number, number]>([position.lat, position.lng]);
  const lastUpdate = useRef<number>(performance.now());
  const frame = useRef<number | null>(null);
  const [flip, setFlip] = useState(false);

  // 🚌 faces left; mirror it while heading east-ish (hysteresis avoids flicker near N/S).
  useEffect(() => {
    if (heading == null || state !== 'moving') return;
    if (heading > 15 && heading < 165) setFlip(true);
    else if (heading > 195 && heading < 345) setFlip(false);
  }, [heading, state]);

  const icon = useMemo(() => busIcon({ state, flip, label, demo }), [state, flip, label, demo]);

  useEffect(() => {
    const marker = markerRef.current;
    if (!marker) return;
    const target = L.latLng(position.lat, position.lng);
    const start = marker.getLatLng();
    const now = performance.now();
    const interval = now - lastUpdate.current;
    lastUpdate.current = now;
    if (frame.current) cancelAnimationFrame(frame.current);
    const distance = start.distanceTo(target);
    if (distance < 0.3 || distance > 2500 || document.visibilityState !== 'visible') {
      marker.setLatLng(target);
      return;
    }
    // Spread the movement over the time between updates so the bus keeps rolling.
    const duration = Math.min(4000, Math.max(400, interval * 0.95));
    const t0 = now;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / duration);
      marker.setLatLng([start.lat + (target.lat - start.lat) * k, start.lng + (target.lng - start.lng) * k]);
      if (k < 1) frame.current = requestAnimationFrame(step);
      else frame.current = null;
    };
    frame.current = requestAnimationFrame(step);
  }, [position.lat, position.lng]);

  useEffect(
    () => () => {
      if (frame.current) cancelAnimationFrame(frame.current);
    },
    [],
  );

  return (
    <Marker
      ref={markerRef}
      position={initial}
      icon={icon}
      zIndexOffset={1000}
      eventHandlers={onClick ? { click: onClick } : undefined}
      keyboard
      title={label ? `Bus ${label}` : 'School bus'}
    >
      {children}
    </Marker>
  );
}
