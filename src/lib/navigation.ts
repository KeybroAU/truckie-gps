import { type LatLon, snapToLine } from './geo.ts';
import type { Maneuver, Route } from './routing.ts';

export type Fix = LatLon & {
  accuracyM?: number | null;
  /** Metres per second; negative or null when unknown. */
  speedMps?: number | null;
  headingDeg?: number | null;
};

export type TrackerState = {
  segment: number;
  offRouteFixes: number;
  spoken: string[];
  arrived: boolean;
};

export type Progress = {
  snapped: LatLon;
  /** Metres from the route start to the snapped position. */
  alongM: number;
  onRoute: boolean;
  offsetM: number;
  nextIndex: number;
  next: Maneuver;
  distanceToNextM: number;
  /** The maneuver after next, when it follows closely enough to warn about. */
  then: Maneuver | null;
  remainingM: number;
  remainingS: number;
};

export type TrackResult = {
  state: TrackerState;
  progress: Progress;
  speak: string | null;
  reroute: boolean;
  arrived: boolean;
};

export function initialTracker(): TrackerState {
  return { segment: 0, offRouteFixes: 0, spoken: [], arrived: false };
}

/** Consecutive off-route fixes needed before asking for a new route. */
const OFF_ROUTE_FIXES = 3;
const ARRIVAL_M = 40;

export function offRouteThresholdM(accuracyM?: number | null): number {
  const acc = accuracyM && accuracyM > 0 ? accuracyM : 15;
  return Math.min(120, Math.max(45, acc * 1.5));
}

export function spokenDistance(m: number): string {
  if (m >= 1500) {
    const km = Math.round(m / 500) / 2;
    return `${km} kilometres`;
  }
  if (m >= 950) return '1 kilometre';
  const rounded = Math.round(m / 100) * 100;
  return `${Math.max(100, rounded)} metres`;
}

function lowerFirst(s: string) {
  return s.length ? s[0].toLowerCase() + s.slice(1) : s;
}

/** Larger warning distances at highway speed, because a loaded truck needs time to slow and change lanes. */
export function promptDistances(speedMps?: number | null) {
  const kmh = speedMps && speedMps > 0 ? speedMps * 3.6 : 0;
  if (kmh >= 70) return { far: 2000, near: 400 };
  if (kmh >= 40) return { far: 1000, near: 200 };
  return { far: 500, near: 100 };
}

export function track(route: Route, state: TrackerState, fix: Fix): TrackResult {
  const { shape, cumulative, maneuvers } = route;
  const total = cumulative[cumulative.length - 1] ?? 0;
  const threshold = offRouteThresholdM(fix.accuracyM);

  // Look a little behind and a few km ahead of the last known position first.
  let windowEnd = state.segment;
  const ahead = cumulative[state.segment] + 3000;
  while (windowEnd < shape.length - 1 && cumulative[windowEnd] < ahead) windowEnd++;
  let snap = snapToLine(fix, shape, cumulative, state.segment - 3, windowEnd);
  if (!snap || snap.offsetM > threshold) {
    const global = snapToLine(fix, shape, cumulative);
    if (global && (!snap || global.offsetM < snap.offsetM)) snap = global;
  }
  if (!snap) throw new Error('Route has no shape');

  const onRoute = snap.offsetM <= threshold;
  const offRouteFixes = onRoute ? 0 : state.offRouteFixes + 1;
  const along = snap.alongM;

  let nextIndex = maneuvers.length - 1;
  for (let i = 1; i < maneuvers.length; i++) {
    if (cumulative[maneuvers[i].beginIndex] > along + 5) {
      nextIndex = i;
      break;
    }
  }
  const next = maneuvers[nextIndex];
  const distanceToNextM = Math.max(0, cumulative[next.beginIndex] - along);
  const after = maneuvers[nextIndex + 1];
  const then = after && next.lengthM < 300 ? after : null;

  const current = maneuvers[nextIndex - 1];
  let remainingS = 0;
  if (current && current.lengthM > 0) {
    remainingS += current.timeS * Math.min(1, distanceToNextM / current.lengthM);
  }
  for (let i = nextIndex; i < maneuvers.length; i++) remainingS += maneuvers[i].timeS;
  const remainingM = Math.max(0, total - along);

  const spoken = [...state.spoken];
  const lines: string[] = [];
  const say = (key: string, text: string) => {
    if (!spoken.includes(key)) {
      spoken.push(key);
      lines.push(text);
    }
  };

  const arrived = state.arrived || (onRoute && remainingM <= ARRIVAL_M && nextIndex === maneuvers.length - 1);
  if (arrived && !state.arrived) {
    say(`arrive`, next.pre);
  } else if (onRoute && !arrived) {
    say('start', maneuvers[0].pre);
    const { far, near } = promptDistances(fix.speedMps);
    if (distanceToNextM <= near) {
      say(`${nextIndex}:near`, then ? `${next.pre} Then ${lowerFirst(then.alert)}` : next.pre);
    } else if (distanceToNextM <= far) {
      say(`${nextIndex}:far`, `In ${spokenDistance(distanceToNextM)}, ${lowerFirst(next.alert)}`);
    }
  }

  return {
    state: {
      segment: onRoute ? snap.segment : state.segment,
      offRouteFixes,
      spoken,
      arrived,
    },
    progress: {
      snapped: onRoute ? snap.point : fix,
      alongM: along,
      onRoute,
      offsetM: snap.offsetM,
      nextIndex,
      next,
      distanceToNextM,
      then,
      remainingM,
      remainingS,
    },
    speak: lines.length ? lines.join(' ') : null,
    reroute: !arrived && offRouteFixes >= OFF_ROUTE_FIXES,
    arrived,
  };
}
