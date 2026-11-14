import * as Location from 'expo-location';
import { useEffect, useState } from 'react';

import type { Fix } from '@/lib/navigation';

export type LocationStatus = 'pending' | 'granted' | 'denied' | 'unavailable';

/** Watches the device position at navigation accuracy while mounted. */
export function useLocation() {
  const [fix, setFix] = useState<(Fix & { at: number }) | null>(null);
  const [status, setStatus] = useState<LocationStatus>('pending');

  useEffect(() => {
    let sub: Location.LocationSubscription | null = null;
    let cancelled = false;
    (async () => {
      try {
        const { status: perm } = await Location.requestForegroundPermissionsAsync();
        if (cancelled) return;
        if (perm !== 'granted') {
          setStatus('denied');
          return;
        }
        setStatus('granted');
        const last = await Location.getLastKnownPositionAsync().catch(() => null);
        if (last && !cancelled) setFix(toFix(last));
        sub = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.BestForNavigation, distanceInterval: 3, timeInterval: 1000 },
          (loc) => setFix(toFix(loc)),
          () => setStatus('unavailable'),
        );
        if (cancelled) sub.remove();
      } catch {
        if (!cancelled) setStatus('unavailable');
      }
    })();
    return () => {
      cancelled = true;
      sub?.remove();
    };
  }, []);

  return { fix, status };
}

function toFix(loc: Location.LocationObject): Fix & { at: number } {
  const c = loc.coords;
  return {
    lat: c.latitude,
    lon: c.longitude,
    accuracyM: c.accuracy,
    speedMps: c.speed,
    headingDeg: c.heading !== null && c.heading >= 0 ? c.heading : null,
    at: loc.timestamp,
  };
}
