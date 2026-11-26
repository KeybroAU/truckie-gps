import type { LatLon } from './geo.ts';
import type { Place } from './places.ts';

export type Depot = LatLon & {
  id: string;
  name: string;
  /** Short label shown next to the map marker. */
  label: string;
  address: string;
  state: 'NSW' | 'VIC' | 'QLD' | 'SA' | 'WA';
  phone: string;
  /** True when the pin sits on the right street but not on the depot gate. */
  approximate: boolean;
};

export const GILDERS_PHONE = '1800 445 337';

/**
 * Gilders Transport Logistics depots in Australia, from gilders.com.au/contact-us.
 * Coordinates come from the NSW and Queensland government address services and
 * OpenStreetMap; Perth and Adelaide are only known to street level.
 */
export const GILDERS_DEPOTS: Depot[] = [
  {
    id: 'gilders-sydney',
    name: 'Gilders Sydney Depot (head office)',
    label: 'Gilders Sydney',
    address: 'Warehouse 3A, 200 Governor Macquarie Drive, Warwick Farm NSW 2170',
    state: 'NSW',
    lat: -33.919878,
    lon: 150.947125,
    phone: GILDERS_PHONE,
    approximate: false,
  },
  {
    id: 'gilders-melbourne',
    name: 'Gilders Melbourne Depot',
    label: 'Gilders Melbourne',
    address: '5 Dunmore Drive, Truganina VIC 3029',
    state: 'VIC',
    lat: -37.823505,
    lon: 144.735945,
    phone: GILDERS_PHONE,
    approximate: false,
  },
  {
    id: 'gilders-brisbane',
    name: 'Gilders Brisbane Depot',
    label: 'Gilders Brisbane',
    address: '16-28 Quarry Road, Stapylton QLD 4207',
    state: 'QLD',
    lat: -27.731658,
    lon: 153.240605,
    phone: GILDERS_PHONE,
    approximate: false,
  },
  {
    id: 'gilders-adelaide',
    name: 'Gilders Adelaide Branch',
    label: 'Gilders Adelaide',
    address: 'Unit 1B, 7 Brandwood Street, Royal Park SA 5014',
    state: 'SA',
    lat: -34.865619,
    lon: 138.504959,
    phone: GILDERS_PHONE,
    approximate: true,
  },
  {
    id: 'gilders-perth',
    name: 'Gilders Perth Depot',
    label: 'Gilders Perth',
    address: '287 Berkshire Road, Forrestfield WA 6058',
    state: 'WA',
    lat: -31.967672,
    lon: 115.99867,
    phone: GILDERS_PHONE,
    approximate: true,
  },
];

export function depotToPlace(d: Depot): Place {
  return { id: d.id, name: d.name, detail: d.address, lat: d.lat, lon: d.lon };
}

/** Depots whose name, address or state contains every word of the query. */
export function matchDepots(query: string): Depot[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return GILDERS_DEPOTS.filter((d) => {
    const hay = `${d.name} ${d.address} ${d.state} gilders depot`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}
