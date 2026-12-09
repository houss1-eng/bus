import type { Plan } from './types';

const R = 6371000;
const toRad = (d: number) => (d * Math.PI) / 180;

export function haversine(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Splits a plan's path at a distance: [travelled, remaining]. */
export function splitPath(plan: Plan, along: number): [[number, number][], [number, number][]] {
  const pts = plan.path;
  if (pts.length < 2 || along <= 0) return [[], pts];
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = { lat: pts[i - 1][0], lng: pts[i - 1][1] };
    const b = { lat: pts[i][0], lng: pts[i][1] };
    const seg = haversine(a, b);
    if (acc + seg >= along) {
      const t = seg ? (along - acc) / seg : 0;
      const mid: [number, number] = [a.lat + (b.lat - a.lat) * t, a.lng + (b.lng - a.lng) * t];
      return [
        [...pts.slice(0, i), mid],
        [mid, ...pts.slice(i)],
      ];
    }
    acc += seg;
  }
  return [pts, []];
}

export function boundsOf(points: [number, number][]) {
  return points.length ? points : ([[33.8815, 10.0982]] as [number, number][]);
}
