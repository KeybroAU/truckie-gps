export type LatLon = { lat: number; lon: number };

const EARTH_RADIUS_M = 6371008.8;
const toRad = (d: number) => (d * Math.PI) / 180;
const toDeg = (r: number) => (r * 180) / Math.PI;

export function distanceM(a: LatLon, b: LatLon): number {
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function bearingDeg(a: LatLon, b: LatLon): number {
  const y = Math.sin(toRad(b.lon - a.lon)) * Math.cos(toRad(b.lat));
  const x =
    Math.cos(toRad(a.lat)) * Math.sin(toRad(b.lat)) -
    Math.sin(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.cos(toRad(b.lon - a.lon));
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

export function interpolate(a: LatLon, b: LatLon, t: number): LatLon {
  return { lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t };
}

/** Valhalla encodes shapes with 6 digits of precision. */
export function decodePolyline(encoded: string, precision = 6): LatLon[] {
  const factor = 10 ** precision;
  const points: LatLon[] = [];
  let index = 0;
  let lat = 0;
  let lon = 0;
  while (index < encoded.length) {
    for (const axis of [0, 1]) {
      let result = 0;
      let shift = 0;
      let byte: number;
      do {
        byte = encoded.charCodeAt(index++) - 63;
        result |= (byte & 0x1f) << shift;
        shift += 5;
      } while (byte >= 0x20);
      const delta = result & 1 ? ~(result >> 1) : result >> 1;
      if (axis === 0) lat += delta;
      else lon += delta;
    }
    points.push({ lat: lat / factor, lon: lon / factor });
  }
  return points;
}

/** Running distance in metres from the first point to each point. */
export function cumulativeDistances(points: LatLon[]): number[] {
  const out = new Array<number>(points.length);
  let total = 0;
  for (let i = 0; i < points.length; i++) {
    if (i > 0) total += distanceM(points[i - 1], points[i]);
    out[i] = total;
  }
  return out;
}

export type Snap = {
  /** Index of the segment start (point i to point i + 1). */
  segment: number;
  /** Fraction along that segment, 0 to 1. */
  t: number;
  point: LatLon;
  /** Metres from the query point to the snapped point. */
  offsetM: number;
  /** Metres from the start of the line to the snapped point. */
  alongM: number;
};

/**
 * Projects a point onto a polyline. Uses a local equirectangular projection,
 * which is accurate to well under a metre at segment lengths found in road shapes.
 * `from`/`to` limit the search to a window of segments so tracking stays cheap
 * and does not jump to a parallel carriageway further along the route.
 */
export function snapToLine(
  p: LatLon,
  line: LatLon[],
  cumulative: number[],
  from = 0,
  to = line.length - 1,
): Snap | null {
  if (line.length === 0) return null;
  if (line.length === 1) {
    return { segment: 0, t: 0, point: line[0], offsetM: distanceM(p, line[0]), alongM: 0 };
  }
  const start = Math.max(0, from);
  const end = Math.min(line.length - 1, to);
  const kx = Math.cos(toRad(p.lat)) * toRad(1) * EARTH_RADIUS_M;
  const ky = toRad(1) * EARTH_RADIUS_M;
  let best: Snap | null = null;
  let bestD2 = Infinity;
  for (let i = start; i < end; i++) {
    const a = line[i];
    const b = line[i + 1];
    const ax = (a.lon - p.lon) * kx;
    const ay = (a.lat - p.lat) * ky;
    const dx = (b.lon - a.lon) * kx;
    const dy = (b.lat - a.lat) * ky;
    const len2 = dx * dx + dy * dy;
    let t = len2 > 0 ? -(ax * dx + ay * dy) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    const x = ax + dx * t;
    const y = ay + dy * t;
    const d2 = x * x + y * y;
    if (d2 < bestD2) {
      bestD2 = d2;
      const segLen = cumulative[i + 1] - cumulative[i];
      best = {
        segment: i,
        t,
        point: interpolate(a, b, t),
        offsetM: Math.sqrt(d2),
        alongM: cumulative[i] + segLen * t,
      };
    }
  }
  return best;
}

/** Point found by walking `alongM` metres from the start of the line. */
export function pointAlong(line: LatLon[], cumulative: number[], alongM: number): { point: LatLon; bearing: number } {
  const total = cumulative[cumulative.length - 1] ?? 0;
  const target = Math.max(0, Math.min(total, alongM));
  let lo = 0;
  let hi = cumulative.length - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (cumulative[mid] <= target) lo = mid;
    else hi = mid;
  }
  const a = line[lo];
  const b = line[Math.min(hi, line.length - 1)];
  const seg = cumulative[hi] - cumulative[lo];
  const t = seg > 0 ? (target - cumulative[lo]) / seg : 0;
  return { point: interpolate(a, b, t), bearing: bearingDeg(a, b) };
}

export function formatDistance(m: number): string {
  if (m < 50) return `${Math.max(0, Math.round(m / 5) * 5)} m`;
  if (m < 1000) return `${Math.round(m / 10) * 10} m`;
  if (m < 10000) return `${(m / 1000).toFixed(1)} km`;
  return `${Math.round(m / 1000)} km`;
}

export function formatDuration(seconds: number): string {
  const totalMin = Math.max(0, Math.round(seconds / 60));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h === 0) return `${m} min`;
  return `${h} h ${m.toString().padStart(2, '0')} min`;
}

export function formatClock(date: Date): string {
  const h = date.getHours();
  const m = date.getMinutes().toString().padStart(2, '0');
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${m} ${h < 12 ? 'am' : 'pm'}`;
}
