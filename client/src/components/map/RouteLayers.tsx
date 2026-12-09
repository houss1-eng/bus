import { useMemo } from 'react';
import { Marker, Polyline, Tooltip } from 'react-leaflet';
import { splitPath } from '@/lib/geo';
import type { Plan } from '@/lib/types';
import { emojiIcon, stopIcon } from './icons';

/** Route line: travelled part in grey, remaining part in the route colour. */
export function RoutePath({ plan, along, color = '#3B82F6', dimmed = false }: { plan: Plan; along?: number | null; color?: string; dimmed?: boolean }) {
  const [done, todo] = useMemo(() => (along && along > 0 ? splitPath(plan, along) : [[], plan.path]), [plan, along]);
  if (plan.path.length < 2) return null;
  return (
    <>
      <Polyline positions={plan.path} pathOptions={{ color: '#ffffff', weight: 9, opacity: dimmed ? 0.4 : 0.85, lineCap: 'round', lineJoin: 'round' }} interactive={false} />
      {done.length > 1 && (
        <Polyline positions={done} pathOptions={{ color: '#94a3b8', weight: 5, opacity: 0.9, lineCap: 'round', lineJoin: 'round' }} interactive={false} />
      )}
      {todo.length > 1 && (
        <Polyline positions={todo} pathOptions={{ color, weight: 5, opacity: dimmed ? 0.45 : 0.95, lineCap: 'round', lineJoin: 'round' }} interactive={false} />
      )}
    </>
  );
}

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
  showDepot = true,
  times,
}: {
  plan: Plan;
  reachedKeys?: Set<string>;
  highlightStopIds?: string[];
  color?: string;
  showDepot?: boolean;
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
        if (!showDepot) return null;
        return (
          <Marker key={wp.key} position={[wp.lat, wp.lng]} icon={stopIcon('D', { color: '#142D4E' })}>
            <Tooltip direction="top" className="stop-tooltip">
              {wp.name}
            </Tooltip>
          </Marker>
        );
      })}
    </>
  );
}
