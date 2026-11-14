/**
 * Standard Hours for a solo driver of a fatigue-regulated heavy vehicle under
 * the Heavy Vehicle National Law (QLD, NSW, VIC, SA, TAS, ACT). WA and the NT
 * run their own schemes. This is a planning aid, not a work diary.
 */

export type Activity = 'work' | 'rest';

/** A status change. Each entry lasts until the next entry, or until now. */
export type LogEntry = { at: number; activity: Activity };

const MIN = 60_000;
const HOUR = 60 * MIN;

/** Rest shorter than this does not count as rest. */
export const MIN_REST_BLOCK = 15 * MIN;

export type WorkRule = {
  id: string;
  label: string;
  periodMs: number;
  maxWorkMs: number;
  rest: string;
};

export type ContinuousRestRule = {
  id: string;
  label: string;
  periodMs: number;
  restMs: number;
  rest: string;
};

export const WORK_RULES: WorkRule[] = [
  { id: '5.5h', label: 'Any 5½ hours', periodMs: 5.5 * HOUR, maxWorkMs: 5.25 * HOUR, rest: '15 min break' },
  { id: '8h', label: 'Any 8 hours', periodMs: 8 * HOUR, maxWorkMs: 7.5 * HOUR, rest: '30 min of breaks, in 15 min blocks' },
  { id: '11h', label: 'Any 11 hours', periodMs: 11 * HOUR, maxWorkMs: 10 * HOUR, rest: '60 min of breaks, in 15 min blocks' },
  { id: '24h', label: 'Any 24 hours', periodMs: 24 * HOUR, maxWorkMs: 12 * HOUR, rest: '7 h continuous stationary rest' },
  { id: '7d', label: 'Any 7 days', periodMs: 7 * 24 * HOUR, maxWorkMs: 72 * HOUR, rest: '24 h continuous stationary rest' },
  { id: '14d', label: 'Any 14 days', periodMs: 14 * 24 * HOUR, maxWorkMs: 144 * HOUR, rest: 'Long rest, including 2 night rests' },
];

export const CONTINUOUS_REST_RULES: ContinuousRestRule[] = [
  { id: '24h-rest', label: '7 h rest in any 24 hours', periodMs: 24 * HOUR, restMs: 7 * HOUR, rest: '7 h continuous stationary rest' },
  { id: '7d-rest', label: '24 h rest in any 7 days', periodMs: 7 * 24 * HOUR, restMs: 24 * HOUR, rest: '24 h continuous stationary rest' },
];

type Interval = { start: number; end: number; activity: Activity };

/** Turns the log into intervals and counts rest under 15 minutes as work. */
export function toIntervals(log: LogEntry[], now: number): Interval[] {
  const sorted = [...log].filter((e) => e.at <= now).sort((a, b) => a.at - b.at);
  const out: Interval[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const start = sorted[i].at;
    const end = i + 1 < sorted.length ? sorted[i + 1].at : now;
    if (end <= start) continue;
    let activity = sorted[i].activity;
    if (activity === 'rest' && end - start < MIN_REST_BLOCK) activity = 'work';
    const prev = out[out.length - 1];
    if (prev && prev.activity === activity && prev.end === start) prev.end = end;
    else out.push({ start, end, activity });
  }
  return out;
}

function workBetween(intervals: Interval[], from: number, to: number): number {
  let total = 0;
  for (const iv of intervals) {
    if (iv.activity !== 'work' || iv.end <= from || iv.start >= to) continue;
    total += Math.min(iv.end, to) - Math.max(iv.start, from);
  }
  return total;
}

export type RuleStatus = {
  id: string;
  label: string;
  rest: string;
  /** Work counted in the window ending now (work rules only). */
  usedMs: number | null;
  limitMs: number | null;
  /** Time left if the driver works from now on without a break. 0 means overdue. */
  remainingMs: number;
  level: 'ok' | 'soon' | 'breach';
};

export type FatigueSummary = {
  activity: Activity | null;
  /** When the current activity started. */
  since: number | null;
  rules: RuleStatus[];
  /** The rule that runs out first. */
  next: RuleStatus | null;
  workTodayMs: number;
};

const SOON_MS = 30 * MIN;
const HORIZON_MS = 7 * 24 * HOUR;

function level(remainingMs: number): RuleStatus['level'] {
  if (remainingMs <= 0) return 'breach';
  if (remainingMs <= SOON_MS) return 'soon';
  return 'ok';
}

/**
 * Latest time T >= now up to which every window [T - period, T] holds no more
 * than maxWork, assuming continuous work from now. Work in a window grows at
 * most one-for-one with T, so jumping ahead by the slack can never skip a
 * breach. At zero slack, old work dropping out can hold the total level, so
 * we probe a minute ahead.
 */
function workLimitDeadline(intervals: Interval[], rule: WorkRule, now: number): number {
  const usedAt = (t: number) => workBetween(intervals, t - rule.periodMs, now) + (t - now);
  let t = now;
  for (let guard = 0; guard < 50_000; guard++) {
    const slack = rule.maxWorkMs - usedAt(t);
    if (slack < 0) return t;
    if (t - now > HORIZON_MS) return Infinity;
    if (slack > 0) {
      t += slack;
      continue;
    }
    if (usedAt(t + MIN) > rule.maxWorkMs) return t;
    t += MIN;
  }
  return Infinity;
}

function continuousRestDeadline(intervals: Interval[], rule: ContinuousRestRule, firstEntry: number | null): number {
  let lastQualifyingEnd: number | null = null;
  for (const iv of intervals) {
    if (iv.activity === 'rest' && iv.end - iv.start >= rule.restMs) lastQualifyingEnd = iv.end;
  }
  // With no record before the log starts, assume the driver was fully rested.
  const anchor = lastQualifyingEnd ?? firstEntry;
  if (anchor === null) return Infinity;
  return anchor + rule.periodMs - rule.restMs;
}

export function summarise(log: LogEntry[], now: number): FatigueSummary {
  const intervals = toIntervals(log, now);
  const sorted = [...log].filter((e) => e.at <= now).sort((a, b) => a.at - b.at);
  const last = sorted[sorted.length - 1] ?? null;
  const firstEntry = sorted[0]?.at ?? null;

  const rules: RuleStatus[] = [];
  for (const rule of WORK_RULES) {
    const used = workBetween(intervals, now - rule.periodMs, now);
    const remainingMs = Math.max(0, workLimitDeadline(intervals, rule, now) - now);
    rules.push({
      id: rule.id,
      label: rule.label,
      rest: rule.rest,
      usedMs: used,
      limitMs: rule.maxWorkMs,
      remainingMs,
      level: used > rule.maxWorkMs ? 'breach' : level(remainingMs),
    });
  }
  for (const rule of CONTINUOUS_REST_RULES) {
    // Resting right now already counts towards the long rest.
    const resting = last?.activity === 'rest';
    const deadline = continuousRestDeadline(intervals, rule, firstEntry);
    const remainingMs = Math.max(0, deadline - now);
    rules.push({
      id: rule.id,
      label: rule.label,
      rest: rule.rest,
      usedMs: null,
      limitMs: null,
      remainingMs,
      level: resting && remainingMs <= 0 ? 'soon' : level(remainingMs),
    });
  }

  const finite = rules.filter((r) => Number.isFinite(r.remainingMs));
  const next = finite.length ? finite.reduce((a, b) => (b.remainingMs < a.remainingMs ? b : a)) : null;

  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);

  return {
    activity: last?.activity ?? null,
    since: last?.at ?? null,
    rules,
    next,
    workTodayMs: workBetween(intervals, midnight.getTime(), now),
  };
}

/** Drops entries older than the longest rule needs, keeping the one in force at the cut-off. */
export function pruneLog(log: LogEntry[], now: number): LogEntry[] {
  const cutoff = now - 15 * 24 * HOUR;
  const sorted = [...log].sort((a, b) => a.at - b.at);
  const keepFrom = sorted.findIndex((e) => e.at >= cutoff);
  if (keepFrom <= 0) return keepFrom === -1 ? sorted.slice(-1) : sorted;
  return sorted.slice(keepFrom - 1);
}

export function formatHm(ms: number): string {
  if (!Number.isFinite(ms)) return '—';
  const totalMin = Math.max(0, Math.floor(ms / MIN));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return h ? `${h}h ${m.toString().padStart(2, '0')}m` : `${m}m`;
}
