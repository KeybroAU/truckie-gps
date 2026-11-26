import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import { useEffect, useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';

import {
  checkDue,
  isNetworkData,
  MAP_DATA_URL,
  parseManifest,
  planUpdate,
  type InstalledDataset,
} from '@/lib/mapData';
import { withTimeout } from '@/lib/net';
import { buildNetwork, type Network } from '@/lib/network';

const STATE_KEY = 'truckgps.mapdata.v1';
const WEB_FILE_KEY = (id: string) => `truckgps.mapdata.file.${id}`;

export type MapDataState = {
  loaded: boolean;
  checking: boolean;
  lastCheckAt: number | null;
  lastCheckOk: boolean;
  error: string | null;
  installed: Record<string, InstalledDataset>;
  networks: Network[];
};

let state: MapDataState = {
  loaded: false,
  checking: false,
  lastCheckAt: null,
  lastCheckOk: false,
  error: null,
  installed: {},
  networks: [],
};
const listeners = new Set<() => void>();

function set(patch: Partial<MapDataState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

function persist() {
  const { lastCheckAt, lastCheckOk, error, installed } = state;
  AsyncStorage.setItem(STATE_KEY, JSON.stringify({ lastCheckAt, lastCheckOk, error, installed })).catch(() => {});
}

async function get(url: string, ms: number): Promise<Response> {
  const t = withTimeout(ms);
  try {
    const res = await fetch(url, { signal: t.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res;
  } finally {
    t.clear();
  }
}

async function sha256Hex(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Phones keep files in the app's documents folder; the web build keeps them in local storage. */
const files =
  Platform.OS === 'web'
    ? {
        read: (id: string) => AsyncStorage.getItem(WEB_FILE_KEY(id)),
        async write(id: string, text: string, sha256: string) {
          if ((await sha256Hex(text)) !== sha256) throw new Error(`${id}: checksum mismatch`);
          await AsyncStorage.setItem(WEB_FILE_KEY(id), text);
        },
        remove: (id: string) => AsyncStorage.removeItem(WEB_FILE_KEY(id)),
      }
    : {
        dir: () => {
          const d = new Directory(Paths.document, 'map-data');
          if (!d.exists) d.create({ intermediates: true, idempotent: true });
          return d;
        },
        async read(id: string) {
          const f = new File(this.dir(), `${id}.json`);
          return f.exists ? f.text() : null;
        },
        async write(id: string, text: string, sha256: string) {
          const dir = this.dir();
          const tmp = new File(dir, `${id}.download`);
          if (tmp.exists) tmp.delete();
          tmp.write(text);
          if ((await tmp.digest('SHA-256')) !== sha256) {
            tmp.delete();
            throw new Error(`${id}: checksum mismatch`);
          }
          const dest = new File(dir, `${id}.json`);
          if (dest.exists) dest.delete();
          tmp.move(dest);
        },
        async remove(id: string) {
          const f = new File(this.dir(), `${id}.json`);
          if (f.exists) f.delete();
        },
      };

async function buildAll(installed: Record<string, InstalledDataset>): Promise<Network[]> {
  const nets: Network[] = [];
  for (const d of Object.values(installed).sort((a, b) => a.id.localeCompare(b.id))) {
    try {
      const text = await files.read(d.id);
      if (!text) continue;
      const data = JSON.parse(text);
      if (isNetworkData(data)) nets.push(buildNetwork(data));
    } catch {
      // A damaged file is replaced on the next check.
    }
  }
  return nets;
}

let loading: Promise<void> | null = null;

export function loadMapData(): Promise<void> {
  loading ??= (async () => {
    try {
      const raw = await AsyncStorage.getItem(STATE_KEY);
      const saved = raw ? JSON.parse(raw) : {};
      const installed: Record<string, InstalledDataset> = saved.installed ?? {};
      set({
        lastCheckAt: saved.lastCheckAt ?? null,
        lastCheckOk: !!saved.lastCheckOk,
        error: saved.error ?? null,
        installed,
        networks: await buildAll(installed),
      });
    } catch {
      // Starts with no downloaded networks.
    } finally {
      set({ loaded: true });
    }
  })();
  return loading;
}

/** Checks for new network data unless a check ran recently. `force` checks now. */
export async function checkMapData(force = false): Promise<void> {
  await loadMapData();
  if (state.checking || (!force && !checkDue(state.lastCheckAt, state.lastCheckOk, Date.now()))) return;
  set({ checking: true });
  try {
    const res = await get(`${MAP_DATA_URL}manifest.json?t=${Date.now()}`, 20_000);
    const manifest = parseManifest(await res.json());
    const installed = { ...state.installed };
    const { download, remove } = planUpdate(manifest, installed);
    for (const id of remove) {
      await files.remove(id);
      delete installed[id];
    }
    for (const d of download) {
      const text = await (await get(`${MAP_DATA_URL}${d.file}?v=${d.sha256.slice(0, 12)}`, 120_000)).text();
      if (!isNetworkData(JSON.parse(text))) throw new Error(`${d.id}: not a network file`);
      await files.write(d.id, text, d.sha256);
      installed[d.id] = { ...d, installedAt: Date.now() };
    }
    const changed = download.length > 0 || remove.length > 0;
    set({
      installed,
      networks: changed ? await buildAll(installed) : state.networks,
      lastCheckAt: Date.now(),
      lastCheckOk: true,
      error: null,
    });
  } catch (e) {
    set({ lastCheckAt: Date.now(), lastCheckOk: false, error: (e as Error).message });
  } finally {
    set({ checking: false });
    persist();
  }
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useMapData(): MapDataState {
  return useSyncExternalStore(subscribe, () => state, () => state);
}

const POLL_MS = 15 * 60 * 1000;

/** Keeps network data current: checks on launch, on return to the app and while it stays open. */
export function useMapDataUpdates() {
  useEffect(() => {
    checkMapData();
    const timer = setInterval(() => checkMapData(), POLL_MS);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') checkMapData();
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, []);
}
