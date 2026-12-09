const R = 6371000;
const toRad = (d) => (d * Math.PI) / 180;
const toDeg = (r) => (r * 180) / Math.PI;
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

/** Great-circle distance in metres between two {lat,lng} points. */
export function haversine(a, b) {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Initial bearing in degrees (0 = north, 90 = east). */
export function bearing(a, b) {
  const y = Math.sin(toRad(b.lng - a.lng)) * Math.cos(toRad(b.lat));
  const x =
    Math.cos(toRad(a.lat)) * Math.sin(toRad(b.lat)) -
    Math.sin(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.cos(toRad(b.lng - a.lng));
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/** Builds a measured path from an ordered list of {lat,lng}. */
export function buildPath(points) {
  const cum = [0];
  for (let i = 1; i < points.length; i++) cum.push(cum[i - 1] + haversine(points[i - 1], points[i]));
  return { points, cum, length: cum[cum.length - 1] || 0 };
}

function projectOnSegment(p, a, b) {
  const kx = Math.cos(toRad((a.lat + b.lat) / 2)) * ((R * Math.PI) / 180);
  const ky = (R * Math.PI) / 180;
  const bx = (b.lng - a.lng) * kx;
  const by = (b.lat - a.lat) * ky;
  const px = (p.lng - a.lng) * kx;
  const py = (p.lat - a.lat) * ky;
  const len2 = bx * bx + by * by;
  const t = len2 ? clamp((px * bx + py * by) / len2, 0, 1) : 0;
  return { t, dist: Math.hypot(px - t * bx, py - t * by) };
}

/**
 * Projects a point onto the path.
 * Returns the distance along the path and the perpendicular distance to it.
 * `prevAlong` biases the result towards forward progress (avoids snapping
 * to an earlier part of a route that loops back on itself).
 */
export function projectOnPath(path, p, { prevAlong = null, fromSeg = 0 } = {}) {
  const pts = path.points;
  if (pts.length === 1) return { along: 0, dist: haversine(p, pts[0]), seg: 0 };
  let best = null;
  for (let i = fromSeg; i < pts.length - 1; i++) {
    const r = projectOnSegment(p, pts[i], pts[i + 1]);
    const along = path.cum[i] + r.t * (path.cum[i + 1] - path.cum[i]);
    let score = r.dist;
    if (prevAlong != null) {
      score += Math.max(0, prevAlong - along - 30) * 0.5;
      score += Math.max(0, along - prevAlong - 1500) * 0.05;
    }
    if (!best || score < best.score) best = { along, dist: r.dist, seg: i, score };
  }
  return best;
}

/** Point (and heading) at a given distance along the path. */
export function pointAtDistance(path, d) {
  const pts = path.points;
  if (pts.length === 1) return { lat: pts[0].lat, lng: pts[0].lng, heading: 0 };
  const dist = clamp(d, 0, path.length);
  let i = 0;
  while (i < pts.length - 2 && path.cum[i + 1] < dist) i++;
  const segLen = path.cum[i + 1] - path.cum[i];
  const t = segLen ? (dist - path.cum[i]) / segLen : 0;
  return {
    lat: pts[i].lat + (pts[i + 1].lat - pts[i].lat) * t,
    lng: pts[i].lng + (pts[i + 1].lng - pts[i].lng) * t,
    heading: bearing(pts[i], pts[i + 1]),
  };
}

export function isValidCoordinate(lat, lng) {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180 &&
    !(Math.abs(lat) < 1e-6 && Math.abs(lng) < 1e-6)
  );
}

/** Moves a point by metres east/north (used for small demo jitter). */
export function offsetMeters(p, east, north) {
  return {
    lat: p.lat + toDeg(north / R),
    lng: p.lng + toDeg(east / (R * Math.cos(toRad(p.lat)))),
  };
}
