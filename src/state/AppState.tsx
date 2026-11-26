import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { type Activity, type LogEntry, pruneLog } from '@/lib/fatigue';
import { DEFAULT_PROFILE, normaliseProfile, type VehicleProfile } from '@/lib/vehicle';

/** Single vehicle saved by earlier versions; read once and moved into the truck list. */
const OLD_VEHICLE_KEY = 'truckgps.vehicle.v1';
const TRUCKS_KEY = 'truckgps.trucks.v2';
const FATIGUE_KEY = 'truckgps.fatigue.v1';
const SETTINGS_KEY = 'truckgps.settings.v1';

export type Settings = { voice: boolean; showDepots: boolean };

const DEFAULT_SETTINGS: Settings = { voice: true, showDepots: true };

type AppState = {
  loaded: boolean;
  /** The truck routes are planned for. */
  vehicle: VehicleProfile;
  trucks: VehicleProfile[];
  /** Adds or updates a truck and makes it the active one. */
  saveTruck: (v: VehicleProfile) => void;
  selectTruck: (id: string) => void;
  deleteTruck: (id: string) => void;
  fatigueLog: LogEntry[];
  logActivity: (activity: Activity, at?: number) => void;
  clearFatigue: () => void;
  settings: Settings;
  setSettings: (s: Settings) => void;
};

const Ctx = createContext<AppState | null>(null);

async function load<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? { ...fallback, ...JSON.parse(raw) } : fallback;
  } catch {
    return fallback;
  }
}

type StoredTrucks = { trucks: VehicleProfile[]; activeId: string };

async function loadTrucks(): Promise<StoredTrucks> {
  const stored = await load<{ trucks: Partial<VehicleProfile>[]; activeId: string }>(TRUCKS_KEY, { trucks: [], activeId: '' });
  let trucks = stored.trucks.map(normaliseProfile);
  if (!trucks.length) {
    const old = await load<Partial<VehicleProfile> | null>(OLD_VEHICLE_KEY, null);
    trucks = [old ? normaliseProfile(old) : DEFAULT_PROFILE];
  }
  const activeId = trucks.some((t) => t.id === stored.activeId) ? stored.activeId : trucks[0].id;
  return { trucks, activeId };
}

function save(key: string, value: unknown) {
  AsyncStorage.setItem(key, JSON.stringify(value)).catch(() => {});
}

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [loaded, setLoaded] = useState(false);
  const [garage, setGarage] = useState<StoredTrucks>({ trucks: [DEFAULT_PROFILE], activeId: DEFAULT_PROFILE.id });
  const [fatigueLog, setFatigueLog] = useState<LogEntry[]>([]);
  const [settings, setSettingsState] = useState<Settings>(DEFAULT_SETTINGS);

  useEffect(() => {
    (async () => {
      const [v, f, s] = await Promise.all([
        loadTrucks(),
        load<{ log: LogEntry[] }>(FATIGUE_KEY, { log: [] }),
        load<Settings>(SETTINGS_KEY, DEFAULT_SETTINGS),
      ]);
      setGarage(v);
      setFatigueLog(pruneLog(f.log, Date.now()));
      setSettingsState(s);
      setLoaded(true);
    })();
  }, []);

  const updateGarage = useCallback((change: (g: StoredTrucks) => StoredTrucks) => {
    setGarage((prev) => {
      const next = change(prev);
      save(TRUCKS_KEY, next);
      return next;
    });
  }, []);

  const saveTruck = useCallback(
    (v: VehicleProfile) =>
      updateGarage((g) => ({
        trucks: g.trucks.some((t) => t.id === v.id) ? g.trucks.map((t) => (t.id === v.id ? v : t)) : [...g.trucks, v],
        activeId: v.id,
      })),
    [updateGarage],
  );

  const selectTruck = useCallback(
    (id: string) => updateGarage((g) => (g.trucks.some((t) => t.id === id) ? { ...g, activeId: id } : g)),
    [updateGarage],
  );

  const deleteTruck = useCallback(
    (id: string) =>
      updateGarage((g) => {
        if (g.trucks.length <= 1) return g;
        const trucks = g.trucks.filter((t) => t.id !== id);
        return { trucks, activeId: g.activeId === id ? trucks[0].id : g.activeId };
      }),
    [updateGarage],
  );

  const vehicle = garage.trucks.find((t) => t.id === garage.activeId) ?? garage.trucks[0];

  const logActivity = useCallback((activity: Activity, at = Date.now()) => {
    setFatigueLog((prev) => {
      const last = prev[prev.length - 1];
      if (last?.activity === activity) return prev;
      const next = pruneLog([...prev, { at, activity }], Date.now());
      save(FATIGUE_KEY, { log: next });
      return next;
    });
  }, []);

  const clearFatigue = useCallback(() => {
    setFatigueLog([]);
    save(FATIGUE_KEY, { log: [] });
  }, []);

  const setSettings = useCallback((s: Settings) => {
    setSettingsState(s);
    save(SETTINGS_KEY, s);
  }, []);

  const value = useMemo(
    () => ({
      loaded,
      vehicle,
      trucks: garage.trucks,
      saveTruck,
      selectTruck,
      deleteTruck,
      fatigueLog,
      logActivity,
      clearFatigue,
      settings,
      setSettings,
    }),
    [loaded, vehicle, garage.trucks, saveTruck, selectTruck, deleteTruck, fatigueLog, logActivity, clearFatigue, settings, setSettings],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAppState(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAppState must be used inside AppStateProvider');
  return v;
}
