import { useEffect, useRef, useState } from 'react';
import { useSocket } from '@/contexts/SocketContext';
import type { BusStatus, LiveUpdate, StudentStatusEvent, Trip } from '@/lib/types';

export type TripUpdateEvent = Pick<
  Trip,
  'id' | 'busId' | 'routeId' | 'driverId' | 'direction' | 'kind' | 'mode' | 'status' | 'scheduledDate' | 'scheduledStart' | 'startTime' | 'endTime' | 'delayMinutes' | 'delayReason' | 'delayReportedAt' | 'studentCount'
>;

interface Handlers {
  onTripUpdate?: (trip: TripUpdateEvent) => void;
  onStudentStatus?: (event: StudentStatusEvent) => void;
  onRouteUpdate?: (routeId: string) => void;
  onBusStatus?: (status: BusStatus) => void;
}

/**
 * Real-time feed of one bus: subscribes to its room (the server checks the user may
 * watch it) and keeps the latest position, progress and status.
 */
export function useBusTracking(busId: string | null | undefined, initial: LiveUpdate | null = null, handlers: Handlers = {}) {
  const { socket, connected } = useSocket();
  const [live, setLive] = useState<LiveUpdate | null>(initial);
  const [busStatus, setBusStatus] = useState<BusStatus | null>(initial?.busStatus ?? null);
  const [authorized, setAuthorized] = useState<boolean | null>(null);
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  // A new bus or a fresh snapshot from the API replaces the local state.
  const initialKey = initial ? `${initial.tripId}:${initial.location.timestamp}` : '';
  useEffect(() => {
    setLive((current) => {
      if (!initial) return current?.busId === busId ? current : null;
      if (current && current.tripId === initial.tripId && current.location.timestamp > initial.location.timestamp) return current;
      return initial;
    });
    if (initial) setBusStatus(initial.busStatus);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busId, initialKey]);

  useEffect(() => {
    if (!socket || !busId) return;
    const subscribe = () => socket.emit('bus:subscribe', { busId }, (ack: { ok: boolean }) => setAuthorized(Boolean(ack?.ok)));
    if (socket.connected) subscribe();

    const onLocation = (p: LiveUpdate) => {
      if (p.busId !== busId) return;
      setLive(p);
      setBusStatus(p.busStatus);
    };
    const onStatus = (p: { busId: string; status: BusStatus }) => {
      if (p.busId !== busId) return;
      setBusStatus(p.status);
      handlersRef.current.onBusStatus?.(p.status);
    };
    const onTrip = (t: TripUpdateEvent) => {
      if (t.busId !== busId) return;
      if (t.status !== 'in_progress') setLive((cur) => (cur?.tripId === t.id ? null : cur));
      handlersRef.current.onTripUpdate?.(t);
    };
    const onStudent = (e: StudentStatusEvent) => handlersRef.current.onStudentStatus?.(e);
    const onRoute = (e: { routeId: string }) => handlersRef.current.onRouteUpdate?.(e.routeId);

    socket.on('connect', subscribe);
    socket.on('bus:location', onLocation);
    socket.on('bus:status', onStatus);
    socket.on('trip:update', onTrip);
    socket.on('student:status', onStudent);
    socket.on('route:update', onRoute);
    return () => {
      socket.off('connect', subscribe);
      socket.off('bus:location', onLocation);
      socket.off('bus:status', onStatus);
      socket.off('trip:update', onTrip);
      socket.off('student:status', onStudent);
      socket.off('route:update', onRoute);
      socket.emit('bus:unsubscribe', { busId });
    };
  }, [socket, busId]);

  return { live, busStatus, connected, authorized, setLive };
}
