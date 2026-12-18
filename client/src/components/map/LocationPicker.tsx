import { useEffect, useState } from 'react';
import { Marker, useMap } from 'react-leaflet';
import { LocateFixed } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { BaseMap, DEFAULT_CENTER, MapClick } from './BaseMap';
import { emojiIcon } from './icons';

export interface LatLng {
  lat: number;
  lng: number;
}

const homeIcon = emojiIcon('🏠', { size: 34, anchor: 'bottom' });
const schoolIcon = emojiIcon('🏫', { size: 26 });

/** Moves the map when the point is set from outside the map (current location). */
function PanTo({ point, version }: { point: LatLng | null; version: number }) {
  const map = useMap();
  useEffect(() => {
    if (point && version > 0) map.setView([point.lat, point.lng], Math.max(map.getZoom(), 17));
    // Only when "use my location" ran, not on every click.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);
  return null;
}

/**
 * Lets a user put a pin where a child is picked up: tap the map, drag the pin,
 * or use the phone's current location.
 */
export function LocationPicker({
  value,
  onChange,
  school,
  className = 'h-64',
  readOnly = false,
}: {
  value: LatLng | null;
  onChange: (point: LatLng) => void;
  school?: LatLng | null;
  className?: string;
  /** Shows the point without letting it move */
  readOnly?: boolean;
}) {
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const center: [number, number] = value ? [value.lat, value.lng] : school ? [school.lat, school.lng] : DEFAULT_CENTER;
  const round = (v: number) => Math.round(v * 1e6) / 1e6;
  const set = (lat: number, lng: number) => onChange({ lat: round(lat), lng: round(lng) });

  const locate = () => {
    if (!navigator.geolocation) return setError('This device cannot share its location. Tap the map instead.');
    setLocating(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        set(pos.coords.latitude, pos.coords.longitude);
        setVersion((v) => v + 1);
      },
      () => {
        setLocating(false);
        setError('Location not available. Allow location access, or tap the map where your child waits.');
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  };

  return (
    <div className="grid gap-2">
      <div className={`relative overflow-hidden rounded-xl border ${className}`}>
        <BaseMap center={center} zoom={value ? 17 : 14}>
          {!readOnly && <MapClick onClick={set} />}
          <PanTo point={value} version={version} />
          {school && <Marker position={[school.lat, school.lng]} icon={schoolIcon} interactive={false} />}
          {value && (
            <Marker
              position={[value.lat, value.lng]}
              icon={homeIcon}
              draggable={!readOnly}
              eventHandlers={{ dragend: (e) => set(e.target.getLatLng().lat, e.target.getLatLng().lng) }}
            />
          )}
        </BaseMap>
        {!value && !readOnly && (
          <div className="pointer-events-none absolute inset-x-0 top-2 z-[400] mx-auto w-fit rounded-full bg-card/95 px-3 py-1 text-xs font-semibold shadow">
            Tap the map where your child waits for the bus
          </div>
        )}
      </div>
      <div className={readOnly ? 'hidden' : 'flex flex-wrap items-center gap-2'}>
        <Button type="button" variant="outline" size="sm" onClick={locate} loading={locating}>
          <LocateFixed /> Use my current location
        </Button>
        {value && <span className="text-xs text-muted-foreground">Drag the 🏠 pin to adjust.</span>}
      </div>
      {error && <p className="text-xs font-medium text-destructive">{error}</p>}
    </div>
  );
}
