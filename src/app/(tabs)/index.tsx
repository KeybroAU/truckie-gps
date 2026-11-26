import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { router, useNavigation } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import DepotCard from '@/components/drive/DepotCard';
import NavBanner from '@/components/drive/NavBanner';
import NavBar from '@/components/drive/NavBar';
import PoiCard from '@/components/drive/PoiCard';
import RouteCard from '@/components/drive/RouteCard';
import { SPOKEN_RESTRICTIONS } from '@/components/drive/restrictions';
import SearchPanel, { type SearchField } from '@/components/drive/SearchPanel';
import TruckMap from '@/components/map/TruckMap';
import type { MapEvent, TruckMapHandle } from '@/components/map/types';
import { RoundButton } from '@/components/ui';
import { useLocation } from '@/hooks/useLocation';
import { depotToPlace, GILDERS_DEPOTS, matchDepots, type Depot } from '@/lib/depots';
import { summarise as summariseFatigue } from '@/lib/fatigue';
import { distanceM, pointAlong, type LatLon } from '@/lib/geo';
import { initialTracker, track, type Fix, type Progress, type TrackerState } from '@/lib/navigation';
import { findTruckStops, searchPlaces, type Place, type Poi } from '@/lib/places';
import { checkRoute, pickRoute, requiredLevel, stretchLines, type NetworkCheck } from '@/lib/network';
import { getQldNetwork } from '@/lib/qldNetwork';
import { fetchRoutes, type Route } from '@/lib/routing';
import { needsRavCheck, summarise as summariseVehicle } from '@/lib/vehicle';
import { speak, stopSpeaking } from '@/lib/voice';
import { useAppState } from '@/state/AppState';
import { useMapData } from '@/state/mapData';
import { colors, radius, tabBarStyle } from '@/theme';

const AU_CENTER = { lat: -25.6, lon: 134.4, zoom: 3.3 };
const KEEP_AWAKE_TAG = 'truck-navigation';
/** Demo drive shows highway speed but covers ground four times faster. */
const DEMO_SPEED_MPS = 25;
const DEMO_STEP_M = 100;
const STOP_REACHED_M = 150;
const REROUTE_GAP_MS = 10_000;
const POI_REFRESH_M = 25_000;
const NOTICE_AHEAD_M = 1500;

export default function DriveScreen() {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const navigation = useNavigation();
  const { vehicle, settings, setSettings, fatigueLog, logActivity } = useAppState();
  const { fix: gpsFix, status: gpsStatus } = useLocation();
  const { networks: downloadedNetworks } = useMapData();
  const networks = useCallback(() => [getQldNetwork(), ...downloadedNetworks], [downloadedNetworks]);
  const mapRef = useRef<TruckMapHandle>(null);
  const [mapReady, setMapReady] = useState(false);
  const centredOnce = useRef(false);

  const [start, setStart] = useState<Place | null>(null);
  const [destination, setDestination] = useState<Place | null>(null);
  const [stops, setStops] = useState<Place[]>([]);
  const [route, setRoute] = useState<Route | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const routeAbort = useRef<AbortController | null>(null);
  const [routeAttempt, setRouteAttempt] = useState(0);
  const [network, setNetwork] = useState<{ route: Route; check: NetworkCheck; picked: boolean } | null>(null);
  const networkInfo = network && network.route === route ? network : null;

  const [editing, setEditing] = useState<SearchField | null>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Place[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [navigating, setNavigating] = useState(false);
  const [demoAlong, setDemoAlong] = useState<number | null>(null);
  const trackerRef = useRef<TrackerState>(initialTracker());
  const [progress, setProgress] = useState<Progress | null>(null);
  const [arrived, setArrived] = useState(false);
  const [rerouting, setRerouting] = useState(false);
  const lastReroute = useRef(0);
  const [follow, setFollow] = useState(true);

  const [showPois, setShowPois] = useState(false);
  const [pois, setPois] = useState<Poi[]>([]);
  const poisRef = useRef<Poi[]>([]);
  poisRef.current = pois;
  const [poiStatus, setPoiStatus] = useState<string | null>(null);
  const poiCenter = useRef<LatLon | null>(null);
  const [selectedPoi, setSelectedPoi] = useState<Poi | null>(null);
  const [selectedDepot, setSelectedDepot] = useState<Depot | null>(null);

  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const gpsRef = useRef(gpsFix);
  gpsRef.current = gpsFix;
  const hasGps = gpsFix !== null;

  const demo = demoAlong !== null;
  const fix: Fix | null = useMemo(() => {
    if (demoAlong !== null && route) {
      const { point, bearing } = pointAlong(route.shape, route.cumulative, demoAlong);
      return { ...point, speedMps: DEMO_SPEED_MPS, headingDeg: bearing, accuracyM: 5 };
    }
    return gpsFix;
  }, [demoAlong, route, gpsFix]);

  const fatigue = useMemo(() => (fatigueLog.length ? summariseFatigue(fatigueLog, now) : null), [fatigueLog, now]);

  const fitRoute = useCallback(
    (r: Route) => {
      mapRef.current?.send({
        type: 'fit',
        bounds: r.bounds,
        padding: {
          top: Math.round(Math.min(height * 0.32, 250) + insets.top),
          bottom: Math.round(Math.min(height * 0.4, 330)),
          left: 40,
          right: 70,
        },
      });
    },
    [height, insets.top],
  );

  const requestRoute = useCallback(
    async (from: LatLon, heading: number | undefined, viaStops: Place[], reroute = false) => {
      if (!destination) return null;
      routeAbort.current?.abort();
      const ctrl = new AbortController();
      routeAbort.current = ctrl;
      setRouteLoading(true);
      if (!reroute) setRouteError(null);
      try {
        const level = requiredLevel(vehicle);
        const routes = await fetchRoutes([from, ...viaStops, destination], vehicle, {
          headingDeg: heading,
          signal: ctrl.signal,
          alternates: level !== null ? 2 : 0,
        });
        if (ctrl.signal.aborted) return null;
        let r = routes[0];
        if (level !== null) {
          const nets = networks();
          const best = pickRoute(routes.map((route) => ({ route, check: checkRoute(nets, route, level) })));
          r = best.route;
          setNetwork(best.check ? { route: r, check: best.check, picked: r !== routes[0] } : null);
        }
        setRoute(r);
        setRouteError(null);
        return r;
      } catch (e) {
        if ((e as Error).name === 'AbortError' || ctrl.signal.aborted) return null;
        if (!reroute) {
          setRoute(null);
          setRouteError((e as Error).message);
        }
        return null;
      } finally {
        if (routeAbort.current === ctrl) setRouteLoading(false);
      }
    },
    [destination, vehicle, networks],
  );

  // Plan or re-plan the trip whenever its inputs change outside navigation.
  useEffect(() => {
    if (navigating) return;
    if (!destination) {
      routeAbort.current?.abort();
      setRoute(null);
      setRouteError(null);
      setRouteLoading(false);
      return;
    }
    const from = start ?? gpsRef.current;
    if (!from) {
      setRoute(null);
      setRouteError(
        gpsStatus === 'denied'
          ? 'Location is turned off for this app. Turn it on in Settings, or tap "My location" to choose a start point.'
          : 'Waiting for GPS. You can also tap "My location" to choose a start point.',
      );
      return;
    }
    requestRoute(from, start ? undefined : (gpsRef.current?.headingDeg ?? undefined), stops).then((r) => {
      if (r) fitRoute(r);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [destination, stops, start, vehicle, hasGps, gpsStatus, navigating, routeAttempt, networks]);

  // Place search, debounced.
  useEffect(() => {
    if (!editing) return;
    const q = query.trim();
    if (q.length < 3) {
      setResults([]);
      setSearchError(null);
      setSearching(false);
      return;
    }
    const ctrl = new AbortController();
    const depotResults = matchDepots(q).map(depotToPlace);
    setSearching(true);
    const t = setTimeout(async () => {
      try {
        const found = await searchPlaces(q, gpsRef.current, ctrl.signal);
        setResults([...depotResults, ...found]);
        setSearchError(null);
      } catch (e) {
        if ((e as Error).name === 'AbortError') return;
        setResults(depotResults);
        if (!depotResults.length) setSearchError('Search is not available right now. Check your signal.');
      } finally {
        if (!ctrl.signal.aborted) setSearching(false);
      }
    }, 350);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [query, editing]);

  // Keep the map in step with the trip.
  useEffect(() => {
    if (!mapReady) return;
    mapRef.current?.send({ type: 'route', coords: route ? route.shape.map((p) => [p.lon, p.lat]) : null });
  }, [route, mapReady]);
  useEffect(() => {
    if (!mapReady) return;
    mapRef.current?.send({
      type: 'flags',
      lines: networkInfo && route ? stretchLines(route, networkInfo.check) : [],
    });
  }, [networkInfo, route, mapReady]);
  useEffect(() => {
    if (!mapReady) return;
    mapRef.current?.send({
      type: 'restrictions',
      items: (networkInfo?.check.restrictions ?? []).map((r) => ({ lat: r.lat, lon: r.lon, kind: r.kind })),
    });
  }, [networkInfo, mapReady]);
  useEffect(() => {
    if (!mapReady) return;
    mapRef.current?.send({ type: 'destination', lat: destination?.lat, lon: destination?.lon });
  }, [destination, mapReady]);
  useEffect(() => {
    if (!mapReady) return;
    mapRef.current?.send({ type: 'stops', items: stops });
  }, [stops, mapReady]);
  useEffect(() => {
    if (!mapReady) return;
    mapRef.current?.send({ type: 'pois', items: showPois ? pois : [] });
  }, [pois, showPois, mapReady]);
  useEffect(() => {
    if (!mapReady) return;
    mapRef.current?.send({
      type: 'depots',
      items: settings.showDepots ? GILDERS_DEPOTS.map(({ id, label, lat, lon }) => ({ id, label, lat, lon })) : [],
    });
    if (!settings.showDepots) setSelectedDepot(null);
  }, [settings.showDepots, mapReady]);
  useEffect(() => {
    if (!mapReady) return;
    mapRef.current?.send({ type: 'mode', navigating });
  }, [navigating, mapReady]);

  // Position marker and camera outside navigation.
  useEffect(() => {
    if (!mapReady || !fix || navigating) return;
    const first = !centredOnce.current;
    centredOnce.current = true;
    mapRef.current?.send({
      type: 'position',
      lat: fix.lat,
      lon: fix.lon,
      bearing: fix.headingDeg ?? undefined,
      follow: first || (follow && !route),
      zoom: first ? 13 : undefined,
    });
  }, [fix, mapReady, navigating]); // eslint-disable-line react-hooks/exhaustive-deps

  const reroute = (from: Fix) => {
    if (!destination || Date.now() - lastReroute.current < REROUTE_GAP_MS) return;
    lastReroute.current = Date.now();
    setRerouting(true);
    requestRoute(from, from.headingDeg ?? undefined, stops, true)
      .then((r) => {
        if (r) trackerRef.current = initialTracker();
      })
      .finally(() => setRerouting(false));
  };

  // Turn-by-turn tracking on every new position.
  useEffect(() => {
    if (!navigating || !route || !fix) return;
    const r = track(route, trackerRef.current, fix);
    trackerRef.current = r.state;
    setProgress(r.progress);
    if (r.speak && settings.voice) speak(r.speak);
    if (r.arrived && !arrived) {
      setArrived(true);
      setDemoAlong(null);
    }
    if (stops.length && distanceM(fix, stops[0]) < STOP_REACHED_M) setStops((s) => s.slice(1));
    if (r.reroute && !demo) reroute(fix);

    const onRoute = r.progress.onRoute;
    const pos = onRoute ? r.progress.snapped : fix;
    const bearing = onRoute
      ? pointAlong(route.shape, route.cumulative, r.progress.alongM + 30).bearing
      : (fix.headingDeg ?? undefined);
    const kmh = (fix.speedMps ?? 0) * 3.6;
    mapRef.current?.send({
      type: 'position',
      lat: pos.lat,
      lon: pos.lon,
      bearing,
      follow,
      zoom: follow ? (kmh > 70 ? 15 : 16.3) : undefined,
      duration: 950,
    });
  }, [fix]); // eslint-disable-line react-hooks/exhaustive-deps

  // Demo drive along the route.
  useEffect(() => {
    if (!demo || !route) return;
    const end = route.cumulative[route.cumulative.length - 1];
    const t = setInterval(() => setDemoAlong((a) => (a === null ? null : Math.min(end, a + DEMO_STEP_M))), 1000);
    return () => clearInterval(t);
  }, [demo, route]);

  // Screen stays on and the tab bar hides while navigating.
  useEffect(() => {
    navigation.setOptions({ tabBarStyle: navigating ? { display: 'none' } : tabBarStyle });
    if (!navigating) return;
    activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => {});
    return () => {
      Promise.resolve(deactivateKeepAwake(KEEP_AWAKE_TAG)).catch(() => {});
    };
  }, [navigating, navigation]);

  const notice = useMemo(() => {
    if (!navigating || !progress?.onRoute || !networkInfo) return null;
    const restriction = networkInfo.check.restrictions.find(
      (r) => r.alongM >= progress.alongM - 30 && r.alongM - progress.alongM <= NOTICE_AHEAD_M,
    );
    return restriction ? { restriction, inM: Math.max(0, restriction.alongM - progress.alongM) } : null;
  }, [navigating, progress, networkInfo]);

  const noticesSpoken = useRef(new Set<string>());
  useEffect(() => {
    const line = notice && SPOKEN_RESTRICTIONS[notice.restriction.kind];
    if (!line || !settings.voice || noticesSpoken.current.has(notice.restriction.text)) return;
    noticesSpoken.current.add(notice.restriction.text);
    speak(line);
  }, [notice, settings.voice]);

  // Spoken fatigue warnings at 30 and 15 minutes, and when a limit is reached.
  const fatigueSpoken = useRef(new Set<string>());
  useEffect(() => {
    const next = fatigue?.next;
    if (!navigating || !next || !settings.voice || fatigue?.activity !== 'work') return;
    const mins = next.remainingMs / 60_000;
    const thresholds = [0, 15, 30];
    const hit = thresholds.find((t) => mins <= t);
    if (hit === undefined) return;
    const key = (t: number) => `${next.id}:${t}:${fatigue.since}`;
    if (fatigueSpoken.current.has(key(hit))) return;
    thresholds.filter((t) => t >= hit).forEach((t) => fatigueSpoken.current.add(key(t)));
    speak(hit === 0 ? `Fatigue limit reached. You need a ${next.rest}.` : `Rest break due in ${hit} minutes.`);
  }, [fatigue, navigating, settings.voice]);

  const loadPois = useCallback(async (center: LatLon) => {
    poiCenter.current = center;
    setPoiStatus('Loading truck stops…');
    try {
      const list = await findTruckStops(center);
      setPois(list);
      setPoiStatus(list.length ? null : 'No truck stops mapped within 40 km.');
    } catch {
      setPoiStatus('Could not load truck stops. Try again shortly.');
    }
  }, []);

  useEffect(() => {
    if (!showPois || !fix || !poiCenter.current) return;
    if (distanceM(fix, poiCenter.current) > POI_REFRESH_M) loadPois(fix);
  }, [fix, showPois, loadPois]);

  useEffect(() => {
    if (!poiStatus || poiStatus.startsWith('Loading')) return;
    const t = setTimeout(() => setPoiStatus(null), 5000);
    return () => clearTimeout(t);
  }, [poiStatus]);

  const togglePois = () => {
    if (showPois) {
      setShowPois(false);
      setPois([]);
      setSelectedPoi(null);
      setPoiStatus(null);
      return;
    }
    const center = fix ?? start ?? destination;
    if (!center) {
      setPoiStatus('Need your position or a destination to look for truck stops.');
      return;
    }
    setShowPois(true);
    loadPois(center);
  };

  const onMapEvent = (e: MapEvent) => {
    switch (e.type) {
      case 'ready':
        setMapReady(true);
        break;
      case 'userpan':
        setFollow(false);
        break;
      case 'longpress':
        if (navigating) return;
        setEditing(null);
        setDestination({
          id: `pin-${e.lat.toFixed(5)}-${e.lon.toFixed(5)}`,
          name: 'Dropped pin',
          detail: `${e.lat.toFixed(5)}, ${e.lon.toFixed(5)}`,
          lat: e.lat,
          lon: e.lon,
        });
        break;
      case 'poi':
        setSelectedDepot(null);
        setSelectedPoi(poisRef.current.find((p) => p.id === e.id) ?? null);
        break;
      case 'depot':
        setSelectedPoi(null);
        setSelectedDepot(GILDERS_DEPOTS.find((d) => d.id === e.id) ?? null);
        break;
      case 'error':
        console.warn('Map error:', e.message);
        break;
    }
  };

  const pick = (place: Place | null) => {
    if (editing === 'start') setStart(place);
    else if (editing === 'stop' && place) setStops((s) => [...s, place]);
    else if (editing === 'destination' && place) setDestination(place);
    setEditing(null);
    setQuery('');
    setResults([]);
  };

  const beginNavigation = (asDemo: boolean) => {
    if (!route) return;
    trackerRef.current = initialTracker();
    fatigueSpoken.current.clear();
    noticesSpoken.current.clear();
    setProgress(null);
    setArrived(false);
    setSelectedPoi(null);
    setSelectedDepot(null);
    setEditing(null);
    setFollow(true);
    setDemoAlong(asDemo ? 0 : null);
    setNavigating(true);
    if (!asDemo) logActivity('work');
  };

  const endNavigation = () => {
    stopSpeaking();
    setNavigating(false);
    setDemoAlong(null);
    setProgress(null);
    setRerouting(false);
    if (arrived) {
      setDestination(null);
      setStops([]);
      setRoute(null);
      setArrived(false);
    } else if (route) {
      fitRoute(route);
    }
  };

  const locate = () => {
    if (navigating) {
      setFollow(true);
      return;
    }
    if (fix) {
      setFollow(!route);
      mapRef.current?.send({ type: 'center', lat: fix.lat, lon: fix.lon, zoom: 14 });
    }
  };

  const poiToPlace = (p: Poi): Place => ({ id: p.id, name: p.name, detail: p.detail, lat: p.lat, lon: p.lon });

  const speedKmh = fix?.speedMps != null && fix.speedMps >= 0 ? fix.speedMps * 3.6 : null;
  const showRouteCard = !navigating && !editing && !!destination;

  return (
    <View style={styles.root}>
      <TruckMap ref={mapRef} initial={AU_CENTER} onEvent={onMapEvent} style={StyleSheet.absoluteFill} />
      <View style={[styles.statusBar, { height: insets.top }]} pointerEvents="none" />

      <View style={[styles.top, { paddingTop: insets.top + 8 }]} pointerEvents="box-none">
        {navigating ? (
          <NavBanner progress={progress} arrived={arrived} rerouting={rerouting} notice={notice} />
        ) : (
          <SearchPanel
            start={start}
            destination={destination}
            stops={stops}
            editing={editing}
            query={query}
            results={results}
            searching={searching}
            error={searchError}
            vehicleName={vehicle.name}
            vehicleSummary={summariseVehicle(vehicle)}
            onEdit={(f) => {
              setEditing(f);
              setQuery('');
              setResults([]);
              setSearchError(null);
            }}
            onQuery={setQuery}
            onPick={pick}
            onRemoveStop={(i) => setStops((s) => s.filter((_, j) => j !== i))}
            onClearDestination={() => {
              setDestination(null);
              setStops([]);
            }}
            onVehicle={() => router.push('/vehicle')}
          />
        )}
        {!navigating && !editing && !destination ? (
          <View style={styles.hint}>
            <Text style={styles.hintText}>
              {gpsStatus === 'denied'
                ? 'Location is off. Search for a place or long-press the map to plan a trip.'
                : 'Search for a place, or long-press the map to drop a destination.'}
            </Text>
          </View>
        ) : null}
      </View>

      <View style={[styles.bottom, navigating && { paddingBottom: insets.bottom + 12 }]} pointerEvents="box-none">
        <View style={styles.side} pointerEvents="box-none">
          {poiStatus ? (
            <View style={styles.toast}>
              <Text style={styles.toastText}>{poiStatus}</Text>
            </View>
          ) : null}
          {navigating ? (
            <RoundButton
              icon={settings.voice ? 'volume-high' : 'volume-off'}
              label={settings.voice ? 'Mute voice' : 'Unmute voice'}
              onPress={() => {
                if (settings.voice) stopSpeaking();
                setSettings({ ...settings, voice: !settings.voice });
              }}
            />
          ) : null}
          {navigating && route ? (
            <RoundButton
              icon="map-marker-distance"
              label="Route overview"
              onPress={() => {
                setFollow(false);
                fitRoute(route);
              }}
            />
          ) : null}
          <RoundButton icon="gas-station" label="Truck stops and rest areas" active={showPois} onPress={togglePois} />
          {!navigating ? (
            <RoundButton
              icon="warehouse"
              label={settings.showDepots ? 'Hide Gilders depots' : 'Show Gilders depots'}
              active={settings.showDepots}
              onPress={() => setSettings({ ...settings, showDepots: !settings.showDepots })}
            />
          ) : null}
          {!navigating || !follow ? (
            <RoundButton icon="crosshairs-gps" label={navigating ? 'Follow truck' : 'My location'} onPress={locate} />
          ) : null}
        </View>

        {selectedDepot ? (
          <DepotCard
            depot={selectedDepot}
            distanceM={fix ? distanceM(fix, selectedDepot) : null}
            hasDestination={!!destination && !navigating}
            onClose={() => setSelectedDepot(null)}
            onGo={() => {
              if (navigating) endNavigation();
              setDestination(depotToPlace(selectedDepot));
              setStops([]);
              setSelectedDepot(null);
            }}
            onAddStop={() => {
              setStops((s) => [...s, depotToPlace(selectedDepot)]);
              setSelectedDepot(null);
            }}
          />
        ) : selectedPoi ? (
          <PoiCard
            poi={selectedPoi}
            distanceM={fix ? distanceM(fix, selectedPoi) : null}
            hasDestination={!!destination && !navigating}
            onClose={() => setSelectedPoi(null)}
            onGo={() => {
              if (navigating) endNavigation();
              setDestination(poiToPlace(selectedPoi));
              setStops([]);
              setSelectedPoi(null);
            }}
            onAddStop={() => {
              setStops((s) => [...s, poiToPlace(selectedPoi)]);
              setSelectedPoi(null);
            }}
          />
        ) : navigating ? (
          <NavBar
            remainingM={progress?.remainingM ?? null}
            remainingS={progress?.remainingS ?? null}
            speedKmh={speedKmh}
            speedLimitKmh={vehicle.speedLimitKmh}
            fatigue={fatigue?.next ?? null}
            demo={demo}
            onEnd={endNavigation}
            onFatigue={() => router.push('/fatigue')}
          />
        ) : showRouteCard ? (
          <RouteCard
            route={route}
            loading={routeLoading}
            error={routeError}
            destinationName={destination.name}
            ravWarning={needsRavCheck(vehicle)}
            network={networkInfo ? { check: networkInfo.check, picked: networkInfo.picked } : null}
            canStart={hasGps}
            onStart={() => beginNavigation(false)}
            onDemo={() => beginNavigation(true)}
            onRetry={() => setRouteAttempt((n) => n + 1)}
          />
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  statusBar: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: 'rgba(16,19,23,0.8)' },
  top: { position: 'absolute', left: 0, right: 0, top: 0, paddingHorizontal: 12, gap: 8 },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 12, paddingBottom: 12, gap: 10 },
  side: { alignItems: 'flex-end', gap: 10 },
  hint: {
    alignSelf: 'center',
    backgroundColor: 'rgba(16,19,23,0.85)',
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  hintText: { color: colors.text, fontSize: 14, textAlign: 'center' },
  toast: {
    backgroundColor: 'rgba(16,19,23,0.92)',
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 10,
    maxWidth: 280,
  },
  toastText: { color: colors.text, fontSize: 14 },
});
