import type { LatLon } from './geo.ts';
import { withTimeout } from './net.ts';

export type Place = LatLon & {
  id: string;
  name: string;
  detail: string;
};

const PHOTON_URL = 'https://photon.komoot.io/api/';
/** Mainland Australia and Tasmania. */
const AU_BBOX = '112.9,-43.7,153.7,-10.0';

type PhotonFeature = {
  geometry: { coordinates: [number, number] };
  properties: {
    osm_type?: string;
    osm_id?: number;
    name?: string;
    housenumber?: string;
    street?: string;
    city?: string;
    district?: string;
    locality?: string;
    state?: string;
    postcode?: string;
    countrycode?: string;
    osm_value?: string;
  };
};

export function parsePhoton(json: { features?: PhotonFeature[] }): Place[] {
  const seen = new Set<string>();
  const out: Place[] = [];
  for (const f of json.features ?? []) {
    const p = f.properties;
    if (p.countrycode && p.countrycode !== 'AU') continue;
    const street = [p.housenumber, p.street].filter(Boolean).join(' ');
    const name = p.name ?? (street || p.city || 'Unnamed place');
    const town = p.city ?? p.locality ?? p.district;
    const detail = [p.name ? street : '', town !== name ? town : '', p.state, p.postcode].filter(Boolean).join(', ');
    const id = `${p.osm_type ?? ''}${p.osm_id ?? out.length}`;
    // OSM often holds the same place as several objects; show it once.
    const label = `${name}|${detail}`;
    if (seen.has(id) || seen.has(label)) continue;
    seen.add(id);
    seen.add(label);
    out.push({ id, name, detail, lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] });
  }
  return out;
}

export async function searchPlaces(query: string, near?: LatLon | null, signal?: AbortSignal): Promise<Place[]> {
  const params = new URLSearchParams({ q: query, limit: '8', lang: 'en', bbox: AU_BBOX });
  if (near) {
    params.set('lat', near.lat.toFixed(5));
    params.set('lon', near.lon.toFixed(5));
  }
  const attempt = withTimeout(10_000, signal);
  try {
    const res = await fetch(`${PHOTON_URL}?${params}`, { signal: attempt.signal });
    if (!res.ok) throw new Error(`Search failed (${res.status})`);
    return parsePhoton(await res.json());
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new Error(`Search failed: ${(e as Error).message}`);
  } finally {
    attempt.clear();
  }
}

export type Poi = LatLon & {
  id: string;
  kind: 'rest' | 'fuel';
  name: string;
  detail: string;
};

const OVERPASS_URLS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

/** Rest areas, truck stops and diesel stations that say they take heavy vehicles. */
export function overpassQuery(center: LatLon, radiusM: number): string {
  const a = `(around:${Math.round(radiusM)},${center.lat.toFixed(5)},${center.lon.toFixed(5)})`;
  return `[out:json][timeout:25];
(
  nwr["highway"="rest_area"]${a};
  nwr["highway"="services"]${a};
  nwr["amenity"="fuel"]["hgv"~"yes|designated"]${a};
  nwr["amenity"="fuel"]["fuel:HGV_diesel"="yes"]${a};
);
out center tags 150;`;
}

type OverpassElement = {
  type: string;
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
};

export function parseOverpass(json: { elements?: OverpassElement[] }): Poi[] {
  const out: Poi[] = [];
  for (const el of json.elements ?? []) {
    const lat = el.lat ?? el.center?.lat;
    const lon = el.lon ?? el.center?.lon;
    if (lat === undefined || lon === undefined) continue;
    const t = el.tags ?? {};
    const isFuel = t.amenity === 'fuel';
    const extras: string[] = [];
    if (isFuel) {
      if (t['fuel:HGV_diesel'] === 'yes' || t.hgv === 'yes' || t.hgv === 'designated') extras.push('Truck diesel');
      if (t['fuel:adblue'] === 'yes') extras.push('AdBlue');
      if (t.opening_hours === '24/7') extras.push('24/7');
    } else {
      if (t.toilets === 'yes') extras.push('Toilets');
      if (t.drinking_water === 'yes') extras.push('Water');
      if (t.hgv === 'yes' || t.hgv === 'designated') extras.push('Trucks OK');
    }
    out.push({
      id: `${el.type}/${el.id}`,
      kind: isFuel ? 'fuel' : 'rest',
      name: t.name ?? t.brand ?? (isFuel ? 'Fuel' : t.highway === 'services' ? 'Roadhouse' : 'Rest area'),
      detail: extras.join(' · '),
      lat,
      lon,
    });
  }
  return out;
}

/** Public Overpass servers are often busy; give up on one quickly and try the next. */
const OVERPASS_TIMEOUT_MS = 12_000;

export async function findTruckStops(
  center: LatLon,
  radiusM = 40_000,
  signal?: AbortSignal,
  timeoutMs = OVERPASS_TIMEOUT_MS,
): Promise<Poi[]> {
  const body = `data=${encodeURIComponent(overpassQuery(center, radiusM))}`;
  let lastError: unknown = null;
  for (const url of OVERPASS_URLS) {
    const attempt = withTimeout(timeoutMs, signal);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
        signal: attempt.signal,
      });
      if (!res.ok) throw new Error(`Overpass ${res.status}`);
      return parseOverpass(await res.json());
    } catch (e) {
      if (signal?.aborted) throw e;
      lastError = e;
    } finally {
      attempt.clear();
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Could not load rest areas');
}
