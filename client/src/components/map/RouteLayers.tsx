import { Marker, Tooltip } from 'react-leaflet';
import type { Plan } from '@/lib/types';
import { emojiIcon, stopIcon } from './icons';

const schoolIcon = emojiIcon('🏫', { size: 30 });
const pinIcon = emojiIcon('📍', { size: 34, anchor: 'bottom' });

/**
 * Waypoints of a plan: 🏫 school, 📍 highlighted stop(s) (the child's), numbered stops, depot.
 */
export function WaypointMarkers({
  plan,
  reachedKeys,
  highlightStopIds = [],
  color = '#3B82F6',
  times,
}: {
  plan: Plan;
  reachedKeys?: Set<string>;
  highlightStopIds?: string[];
  color?: string;
  /** Optional label per waypoint key (e.g. "ETA 07:24") shown in the tooltip. */
  times?: Record<string, string>;
}) {
  const highlight = new Set(highlightStopIds);
  const stops = plan.waypoints.filter((w) => w.type === 'stop');
  return (
    <>
      {plan.waypoints.map((wp) => {
        const extra = times?.[wp.key] ?? (wp.time ? `Scheduled ${wp.time}` : '');
        if (wp.type === 'school') {
          return (
            <Marker key={wp.key} position={[wp.lat, wp.lng]} icon={schoolIcon} zIndexOffset={500}>
              <Tooltip direction="top" className="stop-tooltip">
                {wp.name}
                {extra && <span className="block text-[11px] font-medium opacity-70">{extra}</span>}
              </Tooltip>
            </Marker>
          );
        }
        if (wp.type === 'stop' && wp.stopId && highlight.has(wp.stopId)) {
          return (
            <Marker key={wp.key} position={[wp.lat, wp.lng]} icon={pinIcon} zIndexOffset={800}>
              <Tooltip direction="top" className="stop-tooltip" permanent>
                {wp.name}
              </Tooltip>
            </Marker>
          );
        }
        if (wp.type === 'stop') {
          const n = (plan.direction === 'afternoon' ? stops.length - stops.indexOf(wp) : stops.indexOf(wp) + 1) || '•';
          return (
            <Marker key={wp.key} position={[wp.lat, wp.lng]} icon={stopIcon(n, { color, reached: reachedKeys?.has(wp.key) })}>
              <Tooltip direction="top" className="stop-tooltip">
                {wp.name}
                {extra && <span className="block text-[11px] font-medium opacity-70">{extra}</span>}
              </Tooltip>
            </Marker>
          );
        }
        // Routes have no depot: the start is only where the bus happened to be.
        return null;
      })}
    </>
  );
}
