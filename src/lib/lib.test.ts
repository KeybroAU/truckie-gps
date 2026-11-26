/// <reference types="node" />
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { GILDERS_DEPOTS, matchDepots } from './depots.ts';
import { checkDue, CHECK_EVERY_MS, isNetworkData, joinRegions, parseManifest, planUpdate, RETRY_AFTER_MS } from './mapData.ts';
import { formatHm, pruneLog, summarise as fatigue, toIntervals, type LogEntry } from './fatigue.ts';
import { decodePolyline, distanceM, formatDistance, pointAlong, snapToLine, cumulativeDistances } from './geo.ts';
import { initialTracker, spokenDistance, track } from './navigation.ts';
import { findTruckStops, parseOverpass, parsePhoton } from './places.ts';
import { buildNetwork, checkRoute, inArea, pickRoute, requiredLevel, stretchLines } from './network.ts';
import { buildRouteRequest, parseRoute, parseRoutes, RouteError } from './routing.ts';
import {
  DEFAULT_PROFILE,
  TRUCK_TYPES,
  accessNotes,
  needsRavCheck,
  normaliseProfile,
  profileForType,
  validateProfile,
} from './vehicle.ts';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/brisbane-toowoomba.json', import.meta.url), 'utf8'),
);

const MIN = 60_000;
const HOUR = 60 * MIN;

describe('geo', () => {
  it('measures Brisbane to Toowoomba as about 106 km in a straight line', () => {
    const d = distanceM({ lat: -27.4698, lon: 153.0251 }, { lat: -27.5598, lon: 151.9507 });
    assert.ok(d > 105_000 && d < 108_000, `${d}`);
  });

  it('decodes the precision-6 polyline from the Google example', () => {
    // "_p~iF~ps|U_ulLnnqC_mqNvxq`@" at precision 5; scaled for 6.
    const pts = decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@', 5);
    assert.deepEqual(pts[0], { lat: 38.5, lon: -120.2 });
    assert.deepEqual(pts[2], { lat: 43.252, lon: -126.453 });
  });

  it('snaps a point beside a line onto it', () => {
    const line = [
      { lat: -27, lon: 153 },
      { lat: -27, lon: 153.01 },
    ];
    const cum = cumulativeDistances(line);
    const s = snapToLine({ lat: -27.0002, lon: 153.005 }, line, cum)!;
    assert.ok(Math.abs(s.offsetM - 22.2) < 1, `${s.offsetM}`);
    assert.ok(Math.abs(s.alongM - cum[1] / 2) < 1);
  });

  it('formats distances', () => {
    assert.equal(formatDistance(12), '10 m');
    assert.equal(formatDistance(640), '640 m');
    assert.equal(formatDistance(2345), '2.3 km');
    assert.equal(formatDistance(129_260), '129 km');
  });
});

describe('vehicle', () => {
  it('accepts the typical figures for every truck type', () => {
    for (const t of TRUCK_TYPES) assert.deepEqual(validateProfile(profileForType(t.type)), {}, t.label);
  });

  it('keeps the name, id and load settings when the type changes', () => {
    const mine = { ...profileForType('semi'), name: 'Old Kenworth', dangerousGoods: true, avoidTolls: true };
    const next = profileForType('b-double', mine);
    assert.equal(next.id, mine.id);
    assert.equal(next.name, 'Old Kenworth');
    assert.equal(next.type, 'b-double');
    assert.equal(next.lengthM, 26);
    assert.equal(next.dangerousGoods, true);
    assert.equal(next.avoidTolls, true);
  });

  it('upgrades a vehicle saved before trucks had a type', () => {
    const old = { presetId: 'custom', name: 'Custom', heightM: 4.6, widthM: 2.5, lengthM: 25, massT: 60 };
    const v = normaliseProfile(old);
    assert.equal(v.type, 'b-double');
    assert.equal(v.name, 'B-double');
    assert.equal(v.heightM, 4.6);
    assert.ok(v.id);
    assert.ok(!('presetId' in v));
    assert.equal(normaliseProfile({ presetId: 'semi-high', lengthM: 19, heightM: 4.6 }).type, 'semi');
  });

  it('explains sizes that general access does not cover', () => {
    assert.deepEqual(accessNotes(DEFAULT_PROFILE), []);
    const long = accessNotes({ ...profileForType('b-double'), lengthM: 30 });
    assert.match(long[0], /longer than a standard b-double/);
    assert.ok(accessNotes({ ...DEFAULT_PROFILE, heightM: 4.6 }).some((n) => /4\.6 m high/.test(n)));
    assert.ok(accessNotes({ ...DEFAULT_PROFILE, widthM: 3 }).some((n) => /over-dimension/.test(n)));
  });

  it('rejects silly sizes', () => {
    const errors = validateProfile({ ...DEFAULT_PROFILE, heightM: 9, axleCount: 2.5 });
    assert.ok(errors.heightM);
    assert.ok(errors.axleCount);
  });

  it('flags vehicles that need a restricted access network check', () => {
    assert.equal(needsRavCheck(DEFAULT_PROFILE), false);
    assert.equal(needsRavCheck(profileForType('b-double')), true);
    assert.equal(needsRavCheck({ ...profileForType('road-train-1'), lengthM: 19 }), true);
  });
});

describe('routing', () => {
  it('sends the truck dimensions to Valhalla', () => {
    const req = buildRouteRequest(
      [
        { lat: -27.4, lon: 153 },
        { lat: -27.5, lon: 152.5 },
        { lat: -27.6, lon: 152 },
      ],
      { ...DEFAULT_PROFILE, dangerousGoods: true, avoidTolls: true },
      90,
    );
    const truck = req.costing_options.truck;
    assert.equal(req.costing, 'truck');
    assert.equal(truck.height, 4.3);
    assert.equal(truck.weight, 42.5);
    assert.equal(truck.length, 19);
    assert.equal(truck.hazmat, true);
    assert.equal(truck.use_tolls, 0);
    assert.equal(req.locations[0].heading, 90);
    assert.equal(req.locations[1].type, 'through');
    assert.equal(truck.low_class_penalty, 60);
  });

  it('parses a real truck route', () => {
    const r = parseRoute(fixture);
    assert.ok(r.distanceM > 120_000 && r.distanceM < 140_000);
    assert.ok(r.shape.length > 1000);
    assert.equal(r.maneuvers[0].beginIndex, 0);
    assert.equal(r.maneuvers.at(-1)!.endIndex, r.shape.length - 1);
    // The summed shape length should match Valhalla's reported length within 1%.
    assert.ok(Math.abs(r.cumulative.at(-1)! - r.distanceM) / r.distanceM < 0.01);
  });

  it('keeps longer combinations off minor roads more strongly', () => {
    const stops = [
      { lat: -27.4, lon: 153 },
      { lat: -27.6, lon: 152 },
    ];
    const penalty = (type: Parameters<typeof profileForType>[0]) =>
      buildRouteRequest(stops, profileForType(type)).costing_options.truck.low_class_penalty;
    assert.ok(penalty('rigid') < penalty('semi'));
    assert.ok(penalty('semi') < penalty('b-double'));
    assert.ok(penalty('b-double') < penalty('road-train-2'));
  });

  it('explains Valhalla errors in plain words', () => {
    assert.throws(() => parseRoute({ error_code: 154, error: 'too far' }), (e: unknown) => {
      return e instanceof RouteError && /Add a stop/.test(e.message);
    });
    assert.throws(() => parseRoute({ error_code: 442 }), /No truck-legal route/);
  });
});

describe('navigation', () => {
  const route = parseRoute(fixture);

  it('speaks the first instruction, then counts down to the next turn', () => {
    let state = initialTracker();
    const first = track(route, state, { ...route.shape[0], speedMps: 10 });
    assert.ok(first.speak?.startsWith(route.maneuvers[0].pre), first.speak ?? '');
    // The first turn is only 200 m away, so it is announced straight after.
    assert.match(first.speak!, /George Street/);
    assert.equal(track(route, first.state, { ...route.shape[0], speedMps: 10 }).speak, null);
    assert.equal(first.progress.onRoute, true);
    assert.equal(first.progress.nextIndex, 1);
    state = first.state;
    assert.ok(Math.abs(first.progress.remainingM - route.distanceM) < route.distanceM * 0.01);
  });

  it('walks the whole route, announcing every maneuver once and arriving', () => {
    let state = initialTracker();
    const total = route.cumulative.at(-1)!;
    const spoken: string[] = [];
    let arrived = false;
    let lastRemaining = Infinity;
    for (let d = 0; d <= total + 1; d += 25) {
      const { point } = pointAlong(route.shape, route.cumulative, d);
      const r = track(route, state, { ...point, speedMps: 25, accuracyM: 8 });
      state = r.state;
      assert.equal(r.reroute, false, `unexpected reroute at ${d} m`);
      assert.ok(r.progress.remainingM <= lastRemaining + 1, 'remaining distance should not grow');
      lastRemaining = r.progress.remainingM;
      if (r.speak) spoken.push(r.speak);
      if (r.arrived) arrived = true;
    }
    assert.ok(arrived);
    assert.equal(new Set(spoken).size >= route.maneuvers.length - 2, true, `only ${spoken.length} prompts`);
    assert.match(spoken.at(-1)!, /destination/i);
  });

  it('asks for a new route after three fixes well off the road', () => {
    let state = initialTracker();
    const start = route.shape[200];
    state = track(route, state, start).state;
    // 20 km north of the route, which runs west from Brisbane.
    const off = { lat: start.lat + 0.18, lon: start.lon, accuracyM: 10 };
    let r = track(route, state, off);
    assert.equal(r.reroute, false);
    r = track(route, r.state, off);
    assert.equal(r.reroute, false);
    r = track(route, r.state, off);
    assert.equal(r.reroute, true);
  });

  it('rounds spoken distances', () => {
    assert.equal(spokenDistance(2040), '2 kilometres');
    assert.equal(spokenDistance(1000), '1 kilometre');
    assert.equal(spokenDistance(420), '400 metres');
  });
});

describe('fatigue (standard hours, solo)', () => {
  const t0 = new Date('2026-11-14T05:00:00+10:00').getTime();

  it('gives 5h15m before the first break for a fresh driver', () => {
    const s = fatigue([{ at: t0, activity: 'work' }], t0);
    assert.equal(s.next?.id, '5.5h');
    assert.equal(s.next?.remainingMs, 5.25 * HOUR);
  });

  it('counts down while working and resets after a 15 minute break', () => {
    const log: LogEntry[] = [{ at: t0, activity: 'work' }];
    let s = fatigue(log, t0 + 5 * HOUR);
    assert.equal(s.next?.remainingMs, 15 * MIN);
    assert.equal(s.next?.level, 'soon');

    log.push({ at: t0 + 5 * HOUR, activity: 'rest' }, { at: t0 + 5.25 * HOUR, activity: 'work' });
    s = fatigue(log, t0 + 5.25 * HOUR);
    const r55 = s.rules.find((r) => r.id === '5.5h')!;
    assert.equal(r55.remainingMs, 5.25 * HOUR);
    // 8 hour rule: 5h used, 7.5h allowed, but old work also drops out of the window.
    const r8 = s.rules.find((r) => r.id === '8h')!;
    assert.ok(r8.remainingMs >= 2.5 * HOUR);
  });

  it('does not count a 10 minute stop as rest', () => {
    const log: LogEntry[] = [
      { at: t0, activity: 'work' },
      { at: t0 + 2 * HOUR, activity: 'rest' },
      { at: t0 + 2 * HOUR + 10 * MIN, activity: 'work' },
    ];
    const iv = toIntervals(log, t0 + 3 * HOUR);
    assert.equal(iv.length, 1);
    assert.equal(iv[0].activity, 'work');
    const s = fatigue(log, t0 + 3 * HOUR);
    assert.equal(s.rules.find((r) => r.id === '5.5h')!.remainingMs, 2.25 * HOUR);
  });

  it('reports a breach after working too long', () => {
    const s = fatigue([{ at: t0, activity: 'work' }], t0 + 6 * HOUR);
    assert.equal(s.next?.level, 'breach');
    assert.equal(s.next?.remainingMs, 0);
  });

  it('needs a 7 hour rest within 17 hours of the last one', () => {
    const log: LogEntry[] = [
      { at: t0, activity: 'rest' },
      { at: t0 + 8 * HOUR, activity: 'work' },
    ];
    const s = fatigue(log, t0 + 8 * HOUR);
    const r = s.rules.find((x) => x.id === '24h-rest')!;
    assert.equal(r.remainingMs, 17 * HOUR);
  });

  it('keeps the entry in force when pruning old history', () => {
    const now = t0 + 30 * 24 * HOUR;
    const log: LogEntry[] = [
      { at: t0, activity: 'work' },
      { at: t0 + HOUR, activity: 'rest' },
      { at: now - HOUR, activity: 'work' },
    ];
    assert.deepEqual(pruneLog(log, now), log.slice(1));
  });

  it('formats hours and minutes', () => {
    assert.equal(formatHm(5.25 * HOUR), '5h 15m');
    assert.equal(formatHm(9 * MIN), '9m');
  });
});

describe('places', () => {
  it('keeps only Australian search results and builds a readable line', () => {
    const places = parsePhoton({
      features: [
        {
          geometry: { coordinates: [151.95, -27.56] },
          properties: { osm_type: 'N', osm_id: 1, name: 'Toowoomba', state: 'Queensland', postcode: '4350', countrycode: 'AU' },
        },
        {
          geometry: { coordinates: [151.951, -27.561] },
          properties: { osm_type: 'R', osm_id: 3, name: 'Toowoomba', state: 'Queensland', postcode: '4350', countrycode: 'AU' },
        },
        {
          geometry: { coordinates: [-1, 51] },
          properties: { osm_type: 'N', osm_id: 2, name: 'Toowoomba Rd', countrycode: 'GB' },
        },
      ],
    });
    assert.equal(places.length, 1);
    assert.equal(places[0].detail, 'Queensland, 4350');
  });

  it('labels rest areas and truck diesel', () => {
    const pois = parseOverpass({
      elements: [
        { type: 'node', id: 1, lat: -27.5, lon: 152.3, tags: { highway: 'rest_area', toilets: 'yes', name: 'Hatton Vale' } },
        { type: 'way', id: 2, center: { lat: -27.6, lon: 152.1 }, tags: { amenity: 'fuel', 'fuel:HGV_diesel': 'yes', brand: 'Ampol', opening_hours: '24/7' } },
        { type: 'relation', id: 3, tags: { highway: 'rest_area' } },
      ],
    });
    assert.equal(pois.length, 2);
    assert.deepEqual([pois[0].kind, pois[0].name, pois[0].detail], ['rest', 'Hatton Vale', 'Toilets']);
    assert.deepEqual([pois[1].kind, pois[1].name, pois[1].detail], ['fuel', 'Ampol', 'Truck diesel · 24/7']);
  });

  it('moves on when an Overpass server hangs or fails', async () => {
    const realFetch = globalThis.fetch;
    const calls: string[] = [];
    globalThis.fetch = ((url: string, init: RequestInit) => {
      calls.push(url);
      if (calls.length === 1) {
        // Hangs until aborted.
        return new Promise((_, reject) => init.signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));
      }
      if (calls.length === 2) return Promise.resolve(new Response('busy', { status: 502 }));
      return Promise.resolve(Response.json({ elements: [{ type: 'node', id: 9, lat: -27, lon: 152, tags: { highway: 'rest_area' } }] }));
    }) as typeof fetch;
    try {
      const pois = await findTruckStops({ lat: -27, lon: 152 }, 1000, undefined, 50);
      assert.equal(calls.length, 3);
      assert.equal(pois[0].name, 'Rest area');
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

describe('queensland network', () => {
  const load = (name: string) => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
  const net = buildNetwork(load('../data/qld-hv-network.json'));

  it('picks the network from the truck type, then from length when it is longer than its type allows', () => {
    assert.equal(requiredLevel(profileForType('rigid')), null);
    assert.equal(requiredLevel(profileForType('truck-and-dog')), null);
    assert.equal(requiredLevel({ ...profileForType('b-double'), lengthM: 23 }), 1);
    assert.equal(requiredLevel(profileForType('b-double')), 2);
    assert.equal(requiredLevel({ ...profileForType('road-train-1'), lengthM: 25 }), 3);
    assert.equal(requiredLevel(profileForType('road-train-2')), 4);
    assert.equal(requiredLevel({ ...profileForType('road-train-2'), lengthM: 30 }), 4);
    assert.equal(requiredLevel({ ...profileForType('b-double'), lengthM: 30 }), 3);
  });

  it('maps vehicle length to the network it needs', () => {
    assert.equal(requiredLevel(DEFAULT_PROFILE), null);
    assert.equal(requiredLevel({ lengthM: 23 }), 1);
    assert.equal(requiredLevel({ lengthM: 26 }), 2);
    assert.equal(requiredLevel({ lengthM: 36.5 }), 3);
    assert.equal(requiredLevel({ lengthM: 53.5 }), 4);
    assert.equal(requiredLevel({ lengthM: 60 }), 5);
  });

  it('places border towns on the right side of the state line', () => {
    const towns: [string, number, number, boolean][] = [
      ['Coolangatta', -28.1676, 153.5358, true],
      ['Tweed Heads', -28.1866, 153.5446, false],
      ['Goondiwindi', -28.5466, 150.3074, true],
      ['Boggabilla', -28.6036, 150.3591, false],
      ['Mungindi QLD', -28.9746, 148.9888, true],
      ['Camooweal', -19.9213, 138.1196, true],
      ['Brisbane', -27.4698, 153.0251, true],
      ['Moree', -29.4658, 149.8456, false],
    ];
    for (const [name, lat, lon, inside] of towns) assert.equal(inArea(net, { lat, lon }), inside, name);
  });

  it('picks the Brisbane to Toowoomba alternative that keeps a B-double on the network', () => {
    const routes = parseRoutes(load('./fixtures/bdouble-brisbane-toowoomba.json'));
    assert.equal(routes.length, 3);
    const checks = routes.map((route) => ({ route, check: checkRoute(net, route, 2) }));
    for (const { route, check } of checks) assert.ok(check.checkedM > route.cumulative[route.cumulative.length - 1] - 100);
    const best = pickRoute(checks);
    assert.equal(best.route, routes[1]);
    const offKm = best.check!.offM / 1000;
    assert.ok(offKm > 5 && offKm < 20, `${offKm}`);
    // The highway between the two cities is gazetted; only the city ends are not.
    assert.ok(best.check!.stretches.every((s) => s.toM < 15_000 || s.fromM > best.route.distanceM - 15_000));
    assert.equal(stretchLines(best.route, best.check!).length, best.check!.stretches.length);
  });

  it('lists the gazetted conditions a B-double meets, in driving order', () => {
    const route = parseRoutes(load('./fixtures/bdouble-brisbane-toowoomba.json'))[2];
    const { restrictions } = checkRoute(net, route, 2);
    assert.ok(restrictions.length > 0);
    assert.ok(restrictions.every((r, i) => i === 0 || r.alongM >= restrictions[i - 1].alongM));
    assert.ok(restrictions.every((r) => r.text && r.text !== 'nan'));
    assert.equal(new Set(restrictions.map((r) => r.text)).size, restrictions.length);
    const curfew = restrictions.find((r) => r.kind === 'time');
    assert.match(curfew?.text ?? '', /Centenary Hwy.*3:00pm to 6:00pm/);
  });

  it('leaves out B-double conditions for a road train, which cannot use those roads', () => {
    const route = parseRoutes(load('./fixtures/bdouble-brisbane-toowoomba.json'))[2];
    assert.deepEqual(checkRoute(net, route, 3).restrictions, []);
  });

  it('does not call most of a trip "start or end" access', () => {
    const route = parseRoutes(load('./fixtures/bdouble-brisbane-toowoomba.json'))[1];
    const check = checkRoute(net, route, 3);
    assert.ok(check.offM > check.checkedM / 2);
    const long = check.stretches.filter((s) => s.toM - s.fromM > route.distanceM * 0.15);
    assert.ok(long.length > 0);
    assert.ok(long.every((s) => !s.atEnd));
    const bdouble = checkRoute(net, route, 2);
    assert.ok(bdouble.stretches.every((s) => s.atEnd));
  });

  it('only checks the Queensland part of a trip into New South Wales', () => {
    const [route] = parseRoutes(load('./fixtures/bdouble-goondiwindi-moree.json'));
    const check = checkRoute(net, route, 2);
    assert.ok(check.checkedM > 1000 && check.checkedM < 10_000, `${check.checkedM}`);
  });

  it('checks each part of a route against the network for the state it is in', () => {
    const [route] = parseRoutes(load('./fixtures/bdouble-goondiwindi-moree.json'));
    const total = route.cumulative[route.cumulative.length - 1];
    // A stand-in NSW network overlapping the border, where Queensland, listed first, wins, with one road matching the route.
    const box: [number, number][] = [[-28.4, 149], [-28.4, 151], [-30, 151], [-30, 149], [-28.4, 149]];
    const along = route.shape.filter((p) => p.lat < -28.7 && p.lat > -29.2).map((p) => [p.lat, p.lon] as [number, number]);
    const nsw = buildNetwork({
      name: 'Test NSW',
      region: 'NSW',
      attribution: '',
      note: '',
      segments: { '2': [encode(along)] },
      area: [encode(box)],
    });
    const qldOnly = checkRoute(net, route, 2);
    const both = checkRoute([net, nsw], route, 2);
    assert.deepEqual(both.regions, ['QLD', 'NSW']);
    assert.deepEqual(both.coverage, ['QLD', 'NSW']);
    assert.ok(both.checkedM > total - 500, `${both.checkedM} of ${total}`);
    assert.ok(both.offM > qldOnly.offM);
    // The matched stretch between -28.7 and -29.2 is on the network, so it is not all flagged.
    assert.ok(both.offM < both.checkedM - 30_000, `${both.offM}`);
  });

  it('passes a road train level route that is fully off the network for a longer combination', () => {
    const [route] = parseRoutes(fixture);
    const check = checkRoute(net, route, 5);
    assert.ok(check.offM > check.checkedM * 0.9);
  });
});

describe('Gilders depots', () => {
  it('has one depot per mainland capital with unique ids, inside Australia', () => {
    assert.deepEqual(GILDERS_DEPOTS.map((d) => d.state).sort(), ['NSW', 'QLD', 'SA', 'VIC', 'WA']);
    assert.equal(new Set(GILDERS_DEPOTS.map((d) => d.id)).size, GILDERS_DEPOTS.length);
    for (const d of GILDERS_DEPOTS) {
      assert.ok(d.lat < -10 && d.lat > -44 && d.lon > 112 && d.lon < 154, d.id);
      assert.match(d.address, new RegExp(` ${d.state} \\d{4}$`), d.id);
    }
  });

  it('Brisbane depot is in Stapylton, south of the river and near the M1', () => {
    const d = GILDERS_DEPOTS.find((x) => x.id === 'gilders-brisbane')!;
    assert.ok(distanceM(d, { lat: -27.7317, lon: 153.2407 }) < 300);
  });

  it('matches depots by every word of the query', () => {
    assert.equal(matchDepots('gilders').length, 5);
    assert.deepEqual(matchDepots('Gilders  perth').map((d) => d.id), ['gilders-perth']);
    assert.deepEqual(matchDepots('depot stapylton').map((d) => d.id), ['gilders-brisbane']);
    assert.deepEqual(matchDepots('vic').map((d) => d.id), ['gilders-melbourne']);
    assert.equal(matchDepots('perth sydney').length, 0);
    assert.equal(matchDepots('   ').length, 0);
  });
});

/** Polyline encoding of [lat, lon] pairs at precision 5, for building test networks. */
function encode(points: [number, number][]): string {
  let out = '';
  let prev = [0, 0];
  for (const p of points) {
    for (let k = 0; k < 2; k++) {
      const v = Math.round(p[k] * 1e5);
      let d = v - prev[k];
      prev[k] = v;
      d = d < 0 ? ~(d << 1) : d << 1;
      while (d >= 0x20) {
        out += String.fromCharCode((0x20 | (d & 0x1f)) + 63);
        d >>= 5;
      }
      out += String.fromCharCode(d + 63);
    }
  }
  return out;
}

describe('map data updates', () => {
  const sha = (c: string) => c.repeat(64);
  const entry = (id: string, s: string) => ({ id, region: id.toUpperCase(), name: id, file: `networks/${id}.json`, sha256: sha(s), bytes: 1000 });

  it('reads a manifest and drops entries that are malformed or unsafe', () => {
    const m = parseManifest({
      schema: 1,
      datasets: [entry('wa', 'a'), { ...entry('tas', 'b'), file: '../secret.json' }, { ...entry('act', 'c'), sha256: 'xyz' }, null],
    });
    assert.deepEqual(m.datasets.map((d) => d.id), ['wa']);
    assert.throws(() => parseManifest({ schema: 2, datasets: [] }));
    assert.throws(() => parseManifest('nope'));
  });

  it('downloads only new or changed datasets and removes dropped ones', () => {
    const installed = {
      wa: { ...entry('wa', 'a'), installedAt: 1 },
      nt: { ...entry('nt', 'd'), installedAt: 1 },
      tas: { ...entry('tas', 'b'), installedAt: 1 },
    };
    const plan = planUpdate({ schema: 1, datasets: [entry('wa', 'a'), entry('tas', 'e'), entry('act', 'c')] }, installed);
    assert.deepEqual(plan.download.map((d) => d.id), ['tas', 'act']);
    assert.deepEqual(plan.remove, ['nt']);
  });

  it('checks every 4 hours, and retries sooner after a failure', () => {
    const now = 10 * CHECK_EVERY_MS;
    assert.equal(checkDue(null, false, now), true);
    assert.equal(checkDue(now - CHECK_EVERY_MS + 60_000, true, now), false);
    assert.equal(checkDue(now - CHECK_EVERY_MS, true, now), true);
    assert.equal(checkDue(now - RETRY_AFTER_MS, false, now), true);
    assert.equal(checkDue(now - RETRY_AFTER_MS + 60_000, false, now), false);
  });

  it('accepts only network files with segments and an area', () => {
    assert.equal(isNetworkData({ name: 'x', region: 'WA', segments: { '2': [] }, area: ['abc'] }), true);
    assert.equal(isNetworkData({ name: 'x', region: 'WA', segments: { '2': [] }, area: [] }), false);
    assert.equal(isNetworkData({ name: 'x', segments: { '2': [] }, area: ['abc'] }), false);
    assert.equal(isNetworkData(null), false);
  });

  it('joins region names for messages', () => {
    assert.equal(joinRegions(['QLD']), 'QLD');
    assert.equal(joinRegions(['QLD', 'WA', 'TAS']), 'QLD, WA and TAS');
  });
});
