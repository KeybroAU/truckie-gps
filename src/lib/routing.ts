import { type LatLon, cumulativeDistances, decodePolyline } from './geo.ts';
import { withTimeout } from './net.ts';
import { lowClassPenalty, type VehicleProfile } from './vehicle.ts';

export const VALHALLA_URL = 'https://valhalla1.openstreetmap.de/route';
const ROUTE_TIMEOUT_MS = 30_000;

export type Maneuver = {
  type: number;
  instruction: string;
  /** Spoken well before the turn ("In 2 kilometres, turn left"). */
  alert: string;
  /** Spoken just before the turn. */
  pre: string;
  streetNames: string[];
  lengthM: number;
  timeS: number;
  beginIndex: number;
  endIndex: number;
};

export type Route = {
  shape: LatLon[];
  cumulative: number[];
  maneuvers: Maneuver[];
  distanceM: number;
  durationS: number;
  hasToll: boolean;
  hasFerry: boolean;
  hasTimeRestrictions: boolean;
  bounds: [[number, number], [number, number]];
};

export const MANEUVER_DESTINATION = [4, 5, 6];

export function buildRouteRequest(stops: LatLon[], vehicle: VehicleProfile, headingDeg?: number, alternates = 0) {
  return {
    // Valhalla only offers alternatives between two points.
    ...(alternates > 0 && stops.length === 2 ? { alternates } : {}),
    locations: stops.map((s, i) => ({
      lat: s.lat,
      lon: s.lon,
      type: i === 0 || i === stops.length - 1 ? 'break' : 'through',
      ...(i === 0 && headingDeg !== undefined ? { heading: Math.round(headingDeg), heading_tolerance: 60 } : {}),
    })),
    costing: 'truck',
    costing_options: {
      truck: {
        height: vehicle.heightM,
        width: vehicle.widthM,
        length: vehicle.lengthM,
        weight: vehicle.massT,
        axle_load: vehicle.axleLoadT,
        axle_count: vehicle.axleCount,
        hazmat: vehicle.dangerousGoods,
        top_speed: vehicle.speedLimitKmh,
        use_tolls: vehicle.avoidTolls ? 0 : 0.5,
        use_ferry: vehicle.avoidFerries ? 0 : 0.5,
        exclude_unpaved: vehicle.avoidUnsealed,
        // Prefer highways and keep big rigs off minor streets where possible.
        use_highways: 1,
        low_class_penalty: lowClassPenalty(vehicle),
      },
    },
    directions_options: { units: 'kilometers', language: 'en-US' },
  };
}

type ValhallaManeuver = {
  type: number;
  instruction: string;
  verbal_transition_alert_instruction?: string;
  verbal_pre_transition_instruction?: string;
  street_names?: string[];
  length: number;
  time: number;
  begin_shape_index: number;
  end_shape_index: number;
};

type ValhallaTrip = {
  legs: { shape: string; maneuvers: ValhallaManeuver[] }[];
  summary: {
    length: number;
    time: number;
    has_toll?: boolean;
    has_ferry?: boolean;
    has_time_restrictions?: boolean;
    min_lat: number;
    min_lon: number;
    max_lat: number;
    max_lon: number;
  };
};

type ValhallaResponse = {
  trip?: ValhallaTrip;
  alternates?: { trip: ValhallaTrip }[];
  error_code?: number;
  error?: string;
};

/** The main route first, then any alternatives. */
export function parseRoutes(json: ValhallaResponse): Route[] {
  if (!json.trip) throw new RouteError(describeError(json));
  return [json.trip, ...(json.alternates ?? []).map((a) => a.trip)].map(parseTrip);
}

export function parseRoute(json: ValhallaResponse): Route {
  return parseRoutes(json)[0];
}

function parseTrip(trip: ValhallaTrip): Route {
  const shape: LatLon[] = [];
  const maneuvers: Maneuver[] = [];
  for (const leg of trip.legs) {
    const legShape = decodePolyline(leg.shape);
    // Each leg repeats the previous leg's last point.
    const offset = shape.length === 0 ? 0 : shape.length - 1;
    shape.push(...(shape.length === 0 ? legShape : legShape.slice(1)));
    for (const m of leg.maneuvers) {
      maneuvers.push({
        type: m.type,
        instruction: m.instruction,
        alert: m.verbal_transition_alert_instruction ?? m.instruction,
        pre: m.verbal_pre_transition_instruction ?? m.instruction,
        streetNames: m.street_names ?? [],
        lengthM: m.length * 1000,
        timeS: m.time,
        beginIndex: m.begin_shape_index + offset,
        endIndex: m.end_shape_index + offset,
      });
    }
  }
  // Intermediate legs end with their own "you have arrived" maneuver; keep only the last one.
  const cleaned = maneuvers.filter(
    (m, i) => i === maneuvers.length - 1 || !MANEUVER_DESTINATION.includes(m.type),
  );
  const s = trip.summary;
  return {
    shape,
    cumulative: cumulativeDistances(shape),
    maneuvers: cleaned,
    distanceM: s.length * 1000,
    durationS: s.time,
    hasToll: !!s.has_toll,
    hasFerry: !!s.has_ferry,
    hasTimeRestrictions: !!s.has_time_restrictions,
    bounds: [
      [s.min_lon, s.min_lat],
      [s.max_lon, s.max_lat],
    ],
  };
}

export class RouteError extends Error {}

function describeError(json: ValhallaResponse): string {
  switch (json.error_code) {
    case 442:
    case 443:
      return 'No truck-legal route found. A bridge, weight or height limit may block every way there. Try a different destination or check your vehicle size.';
    case 171:
    case 170:
      return 'The start or destination is too far from a road a truck can use.';
    case 154:
      return 'That trip is too long for the routing server. Add a stop part way.';
    default:
      return json.error ? `Routing failed: ${json.error}` : 'Routing failed.';
  }
}

export async function fetchRoute(
  stops: LatLon[],
  vehicle: VehicleProfile,
  opts: { headingDeg?: number; signal?: AbortSignal; fetchImpl?: typeof fetch } = {},
): Promise<Route> {
  return (await fetchRoutes(stops, vehicle, opts))[0];
}

export async function fetchRoutes(
  stops: LatLon[],
  vehicle: VehicleProfile,
  opts: { headingDeg?: number; signal?: AbortSignal; fetchImpl?: typeof fetch; alternates?: number } = {},
): Promise<Route[]> {
  const body = JSON.stringify(buildRouteRequest(stops, vehicle, opts.headingDeg, opts.alternates));
  const doFetch = opts.fetchImpl ?? fetch;
  const attempt = withTimeout(ROUTE_TIMEOUT_MS, opts.signal);
  let res: Response;
  let json: ValhallaResponse;
  try {
    try {
      res = await doFetch(VALHALLA_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        signal: attempt.signal,
      });
    } catch (e) {
      if (opts.signal?.aborted) throw e;
      throw new RouteError('Could not reach the routing server. Check your mobile signal.');
    }
    try {
      json = (await res.json()) as ValhallaResponse;
    } catch (e) {
      if (opts.signal?.aborted) throw e;
      throw new RouteError(`Routing server error (${res.status}).`);
    }
  } finally {
    attempt.clear();
  }
  return parseRoutes(json);
}
