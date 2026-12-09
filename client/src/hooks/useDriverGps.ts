import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { useSocket } from '@/contexts/SocketContext';

export type GpsStatus = 'idle' | 'starting' | 'active' | 'denied' | 'unavailable' | 'insecure' | 'unsupported';

export interface DevicePosition {
  lat: number;
  lng: number;
  accuracy: number | null;
  /** km/h, from the device when available */
  speedKmh: number | null;
  heading: number | null;
  timestamp: number;
}

const SEND_EVERY_MS = 3000; // normal sending rate
const HEARTBEAT_MS = 10000; // ask for a fresh fix when nothing was sent for this long (bus standing still)

/**
 * Streams the driver's real GPS position (Geolocation API) to the server during a live trip.
 * Uses the WebSocket when connected and falls back to HTTPS POST otherwise.
 */
export function useDriverGps(tripId: string | null, enabled: boolean) {
  const { socket } = useSocket();
  const socketRef = useRef(socket);
  socketRef.current = socket;

  const [status, setStatus] = useState<GpsStatus>('idle');
  const [position, setPosition] = useState<DevicePosition | null>(null);
  const [lastSentAt, setLastSentAt] = useState<number | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const lastSent = useRef(0);
  const sending = useRef(false);

  useEffect(() => {
    if (!enabled || !tripId) {
      setStatus('idle');
      return;
    }
    if (!('geolocation' in navigator)) {
      setStatus('unsupported');
      return;
    }
    if (!window.isSecureContext) {
      setStatus('insecure');
      return;
    }
    setStatus('starting');
    let cancelled = false;

    const send = async (p: DevicePosition) => {
      if (sending.current) return;
      sending.current = true;
      lastSent.current = Date.now();
      const payload = {
        tripId,
        lat: p.lat,
        lng: p.lng,
        accuracy: p.accuracy,
        speed: p.speedKmh != null ? p.speedKmh / 3.6 : null,
        heading: p.heading,
        timestamp: p.timestamp,
      };
      try {
        const s = socketRef.current;
        let delivered = false;
        if (s?.connected) {
          try {
            const ack = await s.timeout(5000).emitWithAck('driver:location', payload);
            if (ack?.ok === false) throw new Error(ack.error || 'GPS update rejected');
            delivered = true;
          } catch (err) {
            if ((err as Error).message && !/timed out|timeout/i.test((err as Error).message)) throw err;
          }
        }
        if (!delivered) await api.post(`/driver/trips/${tripId}/location`, payload);
        if (!cancelled) {
          setLastSentAt(Date.now());
          setSendError(null);
        }
      } catch (err) {
        if (!cancelled) setSendError((err as Error).message || 'Could not send the position');
      } finally {
        sending.current = false;
      }
    };

    const onFix = (pos: GeolocationPosition) => {
      if (cancelled) return;
      const c = pos.coords;
      const p: DevicePosition = {
        lat: c.latitude,
        lng: c.longitude,
        accuracy: Number.isFinite(c.accuracy) ? c.accuracy : null,
        speedKmh: c.speed != null && Number.isFinite(c.speed) ? Math.max(0, c.speed * 3.6) : null,
        heading: c.heading != null && Number.isFinite(c.heading) ? c.heading : null,
        timestamp: pos.timestamp,
      };
      setPosition(p);
      setStatus('active');
      if (Date.now() - lastSent.current >= SEND_EVERY_MS) send(p);
    };

    const watchId = navigator.geolocation.watchPosition(
      onFix,
      (err) => {
        if (err.code === err.PERMISSION_DENIED) setStatus('denied');
        else if (err.code === err.POSITION_UNAVAILABLE) setStatus('unavailable');
        // TIMEOUT: keep watching, the next fix will arrive
      },
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 },
    );

    // Standing still, some browsers stop reporting an unchanged position, so ask for a fresh fix.
    // The last fix is never re-sent as if it were current: when the GPS signal is lost nothing is
    // sent, the driver's GPS pill turns red and parents see the bus as offline.
    let requesting = false;
    const heartbeat = setInterval(() => {
      if (requesting || Date.now() - lastSent.current < HEARTBEAT_MS) return;
      requesting = true;
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          requesting = false;
          onFix(pos);
        },
        () => {
          requesting = false;
        },
        { enableHighAccuracy: true, maximumAge: 5000, timeout: 8000 },
      );
    }, 2000);

    return () => {
      cancelled = true;
      navigator.geolocation.clearWatch(watchId);
      clearInterval(heartbeat);
    };
  }, [tripId, enabled]);

  return { status, position, lastSentAt, sendError };
}
