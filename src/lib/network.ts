import { decodePolyline, distanceM, pointAlong, type LatLon } from './geo.ts';
import type { Route } from './routing.ts';
import type { VehicleProfile } from './vehicle.ts';

/**
 * Checks routes against state multi-combination networks: the bundled Queensland
 * TMR Heavy Vehicle Routes and any downloaded state networks. Each network admits
 * every smaller combination, so a road on the type 2 road train network is also
 * fine for a B-double.
 */
export type NetworkData = {
  name: string;
  /** State or territory abbreviation. Defaults to QLD for the bundled file. */
  region?: string;
  attribution: string;
  frozen?: string;
  note: string;
  segments: Record<string, string[]>;
  /** Route conditions: points are [lat, lon, level, type index, text index]. */
  restrictions?: { types: string[]; texts: string[]; points: [number, number, number, number, number][] };
  /** Outline of the area the network covers, as encoded polylines. */
  area?: string[];
  /** The bundled Queensland file's name for `area`. */
  queensland?: string[];
};

export type RestrictionKind = 'access' | 'end' | 'turn' | 'time' | 'speed';

const KIND_BY_TYPE: Record<string, RestrictionKind> = {
  'General Access': 'access',
  'Route Termination': 'end',
  'Restricted Driving Manoeuvre': 'turn',
  'Temporal (Time)': 'time',
  'Speed Limit': 'speed',
};

export type Restriction = LatLon & {
  /** The network the condition is gazetted for, or PROHIBITED. */
  level: number;
  kind: RestrictionKind;
  text: string;
  /** Direction of the network road at the point, 0-180, or NaN when none is close. */
  axis: number;
};

export const PROHIBITED = -1;

export const LEVEL_NAMES: Record<number, string> = {
  1: '23 m B-double',
  2: '25/26 m B-double',
  3: 'type 1 road train',
  4: 'type 2 road train',
  5: 'over 53.5 m',
};

function levelForLength(lengthM: number): number | null {
  if (lengthM <= 19) return null;
  if (lengthM <= 23) return 1;
  if (lengthM <= 26) return 2;
  if (lengthM <= 36.5) return 3;
  if (lengthM <= 53.5) return 4;
  return 5;
}

const TYPE_LEVELS: Partial<Record<VehicleProfile['type'], (lengthM: number) => number>> = {
  'b-double': (lengthM) => (lengthM <= 23 ? 1 : 2),
  // A short road train is still a road train and must stay on road train routes.
  'road-train-1': () => 3,
  'road-train-2': () => 4,
};

/**
 * The network a vehicle needs, or null when it has general access. The truck type sets
 * the network, and a combination longer than its type allows needs the network for its length.
 */
export function requiredLevel(v: Pick<VehicleProfile, 'lengthM'> & Partial<Pick<VehicleProfile, 'type'>>): number | null {
  const byLength = levelForLength(v.lengthM);
  const byType = v.type ? TYPE_LEVELS[v.type]?.(v.lengthM) : undefined;
  if (byType === undefined) return byLength;
  return byLength === null ? byType : Math.max(byType, byLength);
}

const CELL_DEG = 0.01;
/** Restriction points sit on the network centreline, which can be offset from the OSM road. */
const RESTRICTION_M = 40;
const cellKey = (ix: number, iy: number) => ix * 20000 + iy;

export type Network = {
  region: string;
  meta: Pick<NetworkData, 'name' | 'attribution' | 'frozen' | 'note'>;
  /** lon1, lat1, lon2, lat2 for every edge. */
  edges: Float64Array;
  levels: Int8Array;
  cells: Map<number, number[]>;
  restrictions: Restriction[];
  restrictionCells: Map<number, number[]>;
  area: Outline[];
};

type Outline = {
  ring: LatLon[];
  minLat: number;
  maxLat: number;
  minLon: number;
  maxLon: number;
  /** Edge start indices grouped by latitude band, so a ray cast only visits nearby edges. */
  bands: Map<number, number[]>;
};

const BAND_DEG = 0.05;

export function buildNetwork(data: NetworkData): Network {
  const lines: { level: number; pts: LatLon[] }[] = [];
  let edgeCount = 0;
  for (const [level, encoded] of Object.entries(data.segments)) {
    for (const enc of encoded) {
      const pts = decodePolyline(enc, 5);
      lines.push({ level: Number(level), pts });
      edgeCount += pts.length - 1;
    }
  }
  const edges = new Float64Array(edgeCount * 4);
  const levels = new Int8Array(edgeCount);
  const cells = new Map<number, number[]>();
  let e = 0;
  for (const { level, pts } of lines) {
    for (let i = 0; i < pts.length - 1; i++, e++) {
      const a = pts[i];
      const b = pts[i + 1];
      edges.set([a.lon, a.lat, b.lon, b.lat], e * 4);
      levels[e] = level;
      const x0 = Math.floor(Math.min(a.lon, b.lon) / CELL_DEG);
      const x1 = Math.floor(Math.max(a.lon, b.lon) / CELL_DEG);
      const y0 = Math.floor((Math.min(a.lat, b.lat) + 90) / CELL_DEG);
      const y1 = Math.floor((Math.max(a.lat, b.lat) + 90) / CELL_DEG);
      for (let x = x0; x <= x1; x++) {
        for (let y = y0; y <= y1; y++) {
          const k = cellKey(x, y);
          const list = cells.get(k);
          if (list) list.push(e);
          else cells.set(k, [e]);
        }
      }
    }
  }
  const restrictions: Restriction[] = [];
  const restrictionCells = new Map<number, number[]>();
  const r = data.restrictions;
  for (const [lat, lon, level, type, text] of r?.points ?? []) {
    const k = cellKey(Math.floor(lon / CELL_DEG), Math.floor((lat + 90) / CELL_DEG));
    const list = restrictionCells.get(k);
    if (list) list.push(restrictions.length);
    else restrictionCells.set(k, [restrictions.length]);
    restrictions.push({ lat, lon, level, kind: KIND_BY_TYPE[r!.types[type]] ?? 'access', text: r!.texts[text], axis: NaN });
  }
  const area = (data.area ?? data.queensland ?? []).map((enc): Outline => {
    const ring = decodePolyline(enc, 5);
    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLon = Infinity;
    let maxLon = -Infinity;
    const bands = new Map<number, number[]>();
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      minLat = Math.min(minLat, a.lat);
      maxLat = Math.max(maxLat, a.lat);
      minLon = Math.min(minLon, a.lon);
      maxLon = Math.max(maxLon, a.lon);
      const lo = Math.floor(Math.min(a.lat, b.lat) / BAND_DEG);
      const hi = Math.floor(Math.max(a.lat, b.lat) / BAND_DEG);
      for (let band = lo; band <= hi; band++) {
        const list = bands.get(band);
        if (list) list.push(i);
        else bands.set(band, [i]);
      }
    }
    return { ring, minLat, maxLat, minLon, maxLon, bands };
  });
  for (const r of restrictions) r.axis = nearestAxis(edges, cells, r);
  return {
    region: data.region ?? 'QLD',
    meta: { name: data.name, attribution: data.attribution, frozen: data.frozen, note: data.note },
    edges,
    levels,
    cells,
    restrictions,
    restrictionCells,
    area,
  };
}

function nearestAxis(edges: Float64Array, cells: Map<number, number[]>, p: LatLon): number {
  const kx = Math.cos((p.lat * Math.PI) / 180) * 111_320;
  const ky = 110_540;
  const cx = Math.floor(p.lon / CELL_DEG);
  const cy = Math.floor((p.lat + 90) / CELL_DEG);
  let best = RESTRICTION_M * RESTRICTION_M;
  let axis = NaN;
  for (let x = cx - 1; x <= cx + 1; x++) {
    for (let y = cy - 1; y <= cy + 1; y++) {
      for (const e of cells.get(cellKey(x, y)) ?? []) {
        const o = e * 4;
        const ax = (edges[o] - p.lon) * kx;
        const ay = (edges[o + 1] - p.lat) * ky;
        const dx = (edges[o + 2] - edges[o]) * kx;
        const dy = (edges[o + 3] - edges[o + 1]) * ky;
        const len2 = dx * dx + dy * dy;
        if (len2 === 0) continue;
        const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
        const d2 = (ax + dx * t) ** 2 + (ay + dy * t) ** 2;
        if (d2 < best) {
          best = d2;
          axis = ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 180;
        }
      }
    }
  }
  return axis;
}

export function inArea(net: Network, p: LatLon): boolean {
  for (const poly of net.area) {
    if (p.lat < poly.minLat || p.lat > poly.maxLat || p.lon < poly.minLon || p.lon > poly.maxLon) continue;
    let inside = false;
    const r = poly.ring;
    for (const i of poly.bands.get(Math.floor(p.lat / BAND_DEG)) ?? []) {
      const a = r[i];
      const b = r[(i + 1) % r.length];
      if (a.lat > p.lat !== b.lat > p.lat) {
        const x = ((b.lon - a.lon) * (p.lat - a.lat)) / (b.lat - a.lat) + a.lon;
        if (p.lon < x) inside = !inside;
      }
    }
    if (inside) return true;
  }
  return false;
}

/** Highest network level within `radiusM`, and whether a no-B-double road is that close. */
export function levelsNear(net: Network, p: LatLon, radiusM: number): { best: number; prohibited: boolean } {
  const kx = Math.cos((p.lat * Math.PI) / 180) * 111_320;
  const ky = 110_540;
  const r2 = radiusM * radiusM;
  const cx = Math.floor(p.lon / CELL_DEG);
  const cy = Math.floor((p.lat + 90) / CELL_DEG);
  let best = 0;
  let prohibited = false;
  for (let x = cx - 1; x <= cx + 1; x++) {
    for (let y = cy - 1; y <= cy + 1; y++) {
      const list = net.cells.get(cellKey(x, y));
      if (!list) continue;
      for (const e of list) {
        const level = net.levels[e];
        if (level !== PROHIBITED && level <= best) continue;
        const o = e * 4;
        const ax = (net.edges[o] - p.lon) * kx;
        const ay = (net.edges[o + 1] - p.lat) * ky;
        const dx = (net.edges[o + 2] - net.edges[o]) * kx;
        const dy = (net.edges[o + 3] - net.edges[o + 1]) * ky;
        const len2 = dx * dx + dy * dy;
        const t = len2 > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
        const qx = ax + dx * t;
        const qy = ay + dy * t;
        if (qx * qx + qy * qy > r2) continue;
        if (level === PROHIBITED) prohibited = true;
        else best = level;
      }
    }
  }
  return { best, prohibited };
}

export type Stretch = {
  fromM: number;
  toM: number;
  kind: 'off' | 'prohibited';
  streets: string[];
  /**
   * Starts or ends within 2 km of the trip's ends and covers only a small part of it:
   * local access to a depot or yard, which often needs its own approval.
   */
  atEnd: boolean;
};

export type NetworkCheck = {
  level: number;
  /** Route length inside a network's area that was checked. */
  checkedM: number;
  /** Regions the route was checked in, in driving order. */
  regions: string[];
  /** Every region a network was loaded for. */
  coverage: string[];
  offM: number;
  stretches: Stretch[];
  /** Gazetted conditions on the route for this vehicle's networks, in driving order. */
  restrictions: RouteRestriction[];
};

export type RouteRestriction = Restriction & { alongM: number };

const STEP_M = 25;
/** Network centrelines and OSM roads are drawn separately and can sit apart on wide roads. */
const MATCH_M = 35;
/** Shorter stretches are junction and roundabout noise. */
const MIN_STRETCH_M = 120;
/** A short on-network gap is usually the route crossing a network road. */
const MERGE_GAP_M = 100;
const END_ZONE_M = 2000;
/** An end stretch longer than this share of the trip is the route itself, not local access. */
const END_SHARE = 0.15;
const WATER_GAP_M = 2000;
/** Most restriction points sit at junctions; a route crossing that road is not using it. */
const AXIS_TOLERANCE_DEG = 30;

/** A condition gazetted for a bigger network still covers smaller combinations using that road. */
function restrictionApplies(r: Restriction, level: number) {
  return r.level === PROHIBITED || r.level >= level;
}

function restrictionsNear(
  net: Network,
  p: LatLon,
  bearing: number,
  level: number,
  found: Map<number, number>,
  alongM: number,
) {
  const cx = Math.floor(p.lon / CELL_DEG);
  const cy = Math.floor((p.lat + 90) / CELL_DEG);
  for (let x = cx - 1; x <= cx + 1; x++) {
    for (let y = cy - 1; y <= cy + 1; y++) {
      for (const i of net.restrictionCells.get(cellKey(x, y)) ?? []) {
        if (found.has(i)) continue;
        const r = net.restrictions[i];
        if (!restrictionApplies(r, level) || distanceM(p, r) > RESTRICTION_M) continue;
        const diff = Math.abs((((bearing % 180) + 180) % 180) - r.axis);
        if (Math.min(diff, 180 - diff) <= AXIS_TOLERANCE_DEG) found.set(i, alongM);
      }
    }
  }
}

export function checkRoute(networks: Network | Network[], route: Route, level: number): NetworkCheck {
  const nets = Array.isArray(networks) ? networks : [networks];
  const total = route.cumulative[route.cumulative.length - 1] ?? 0;
  let checkedM = 0;
  const regions: string[] = [];
  const raw: { fromM: number; toM: number; kind: Stretch['kind'] }[] = [];
  let open: { fromM: number; toM: number; kind: Stretch['kind'] } | null = null;

  const found = nets.map(() => new Map<number, number>());
  const points: LatLon[] = [];
  const bearings: number[] = [];
  /** Index of the network whose area each point is in, or -1. */
  const inside: number[] = [];
  for (let d = 0; d <= total; d += STEP_M) {
    const { point, bearing } = pointAlong(route.shape, route.cumulative, d);
    points.push(point);
    bearings.push(bearing);
    inside.push(nets.findIndex((n) => inArea(n, point)));
  }
  // State boundaries follow the coast up estuaries, so bridges over them read as outside.
  for (let i = 0; i < inside.length; ) {
    if (inside[i] >= 0) {
      i++;
      continue;
    }
    let j = i;
    while (j < inside.length && inside[j] < 0) j++;
    if (i > 0 && j < inside.length && inside[i - 1] === inside[j] && (j - i) * STEP_M < WATER_GAP_M) inside.fill(inside[j], i, j);
    i = j;
  }

  for (let i = 0; i < points.length; i++) {
    const d = i * STEP_M;
    const point = points[i];
    let kind: Stretch['kind'] | null = null;
    const ni = inside[i];
    if (ni >= 0) {
      const net = nets[ni];
      checkedM += Math.min(STEP_M, total - d);
      if (!regions.includes(net.region)) regions.push(net.region);
      const near = levelsNear(net, point, MATCH_M);
      if (near.best < level) kind = near.prohibited ? 'prohibited' : 'off';
      restrictionsNear(net, point, bearings[i], level, found[ni], d);
    }
    if (kind && open && open.kind === kind) {
      open.toM = Math.min(total, d + STEP_M);
    } else {
      if (open) raw.push(open);
      open = kind ? { fromM: d, toM: Math.min(total, d + STEP_M), kind } : null;
    }
  }
  if (open) raw.push(open);

  const merged: typeof raw = [];
  for (const s of raw) {
    const prev = merged[merged.length - 1];
    if (prev && prev.kind === s.kind && s.fromM - prev.toM <= MERGE_GAP_M) prev.toM = s.toM;
    else merged.push({ ...s });
  }

  const stretches: Stretch[] = merged
    .filter((s) => s.toM - s.fromM >= MIN_STRETCH_M)
    .map((s) => ({
      ...s,
      streets: streetsBetween(route, s.fromM, s.toM),
      atEnd:
        (s.fromM < END_ZONE_M || s.toM > total - END_ZONE_M) && s.toM - s.fromM <= Math.max(END_ZONE_M, total * END_SHARE),
    }));
  const restrictions: RouteRestriction[] = [];
  const texts = new Set<string>();
  const hits = found.flatMap((m, ni) => [...m].map(([i, alongM]) => ({ r: nets[ni].restrictions[i], alongM })));
  for (const { r, alongM } of hits.sort((a, b) => a.alongM - b.alongM)) {
    if (texts.has(r.text)) continue;
    texts.add(r.text);
    restrictions.push({ ...r, alongM });
  }
  return {
    level,
    checkedM,
    regions,
    coverage: nets.map((n) => n.region),
    offM: stretches.reduce((sum, s) => sum + s.toM - s.fromM, 0),
    stretches,
    restrictions,
  };
}

function streetsBetween(route: Route, fromM: number, toM: number): string[] {
  const names: string[] = [];
  for (const m of route.maneuvers) {
    const start = route.cumulative[m.beginIndex];
    const end = route.cumulative[m.endIndex];
    if (end < fromM || start > toM) continue;
    const name = m.streetNames[0];
    if (name && !names.includes(name)) names.push(name);
  }
  return names;
}

/** Route coordinates for each flagged stretch, for drawing on the map. */
export function stretchLines(route: Route, check: NetworkCheck): [number, number][][] {
  return check.stretches.map((s) => {
    const coords: [number, number][] = [];
    for (let d = s.fromM; d < s.toM; d += STEP_M) {
      const { point } = pointAlong(route.shape, route.cumulative, d);
      coords.push([point.lon, point.lat]);
    }
    const { point } = pointAlong(route.shape, route.cumulative, s.toM);
    coords.push([point.lon, point.lat]);
    return coords;
  });
}

/** Prefers the route with the least distance off the network, then the quickest. */
export function pickRoute(candidates: { route: Route; check: NetworkCheck | null }[]) {
  return [...candidates].sort((a, b) => {
    const off = (a.check?.offM ?? 0) - (b.check?.offM ?? 0);
    // Treat differences under 200 m as a tie so a much slower route is not chosen for a few metres.
    if (Math.abs(off) >= 200) return off;
    return a.route.durationS - b.route.durationS;
  })[0];
}
