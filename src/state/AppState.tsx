import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { type Activity, type LogEntry, pruneLog } from '@/lib/fatigue';
import { DEFAULT_PROFILE, type VehicleProfile } from '@/lib/vehicle';

const VEHICLE_KEY = 'truckgps.vehicle.v1';
const FATIGUE_KEY = 'truckgps.fatigue.v1';
const SETTINGS_KEY = 'truckgps.settings.v1';

export type Settings = { voice: boolean };

type AppState = {
  loaded: boolean;
  vehicle: VehicleProfile;
  setVehicle: (v: VehicleProfile) => void;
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

function save(key: string, value: unknown) {
  AsyncStorage.setItem(key, JSON.stringify(value)).catch(() => {});
}

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [loaded, setLoaded] = useState(false);
  const [vehicle, setVehicleState] = useState<VehicleProfile>(DEFAULT_PROFILE);
  const [fatigueLog, setFatigueLog] = useState<LogEntry[]>([]);
  const [settings, setSettingsState] = useState<Settings>({ voice: true });

  useEffect(() => {
    (async () => {
      const [v, f, s] = await Promise.all([
        load(VEHICLE_KEY, DEFAULT_PROFILE),
        load<{ log: LogEntry[] }>(FATIGUE_KEY, { log: [] }),
        load<Settings>(SETTINGS_KEY, { voice: true }),
      ]);
      setVehicleState(v);
      setFatigueLog(pruneLog(f.log, Date.now()));
      setSettingsState(s);
      setLoaded(true);
    })();
  }, []);

  const setVehicle = useCallback((v: VehicleProfile) => {
    setVehicleState(v);
    save(VEHICLE_KEY, v);
  }, []);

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
    () => ({ loaded, vehicle, setVehicle, fatigueLog, logActivity, clearFatigue, settings, setSettings }),
    [loaded, vehicle, setVehicle, fatigueLog, logActivity, clearFatigue, settings, setSettings],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAppState(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAppState must be used inside AppStateProvider');
  return v;
}
