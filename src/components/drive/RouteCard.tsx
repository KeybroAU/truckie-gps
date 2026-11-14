import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { Button, Card, Pill } from '@/components/ui';
import { formatClock, formatDistance, formatDuration } from '@/lib/geo';
import { LEVEL_NAMES, type NetworkCheck } from '@/lib/network';
import type { Route } from '@/lib/routing';
import { colors } from '@/theme';

type Props = {
  route: Route | null;
  loading: boolean;
  error: string | null;
  destinationName: string;
  ravWarning: boolean;
  /** Result of checking the route against the Queensland network for this vehicle. */
  network: { check: NetworkCheck; picked: boolean } | null;
  canStart: boolean;
  onStart: () => void;
  onDemo: () => void;
  onRetry: () => void;
};

export default function RouteCard({ route, loading, error, destinationName, ravWarning, network, canStart, onStart, onDemo, onRetry }: Props) {
  if (loading && !route) {
    return (
      <Card style={styles.row}>
        <ActivityIndicator color={colors.accent} />
        <Text style={styles.muted}>Finding a truck route…</Text>
      </Card>
    );
  }
  if (error) {
    return (
      <Card>
        <Text style={styles.errorTitle}>No route</Text>
        <Text style={styles.errorText}>{error}</Text>
        <Button title="Try again" icon="refresh" kind="secondary" onPress={onRetry} style={{ marginTop: 12 }} />
      </Card>
    );
  }
  if (!route) return null;

  const eta = new Date(Date.now() + route.durationS * 1000);
  return (
    <Card>
      <Text style={styles.dest} numberOfLines={1}>
        {destinationName}
      </Text>
      <View style={styles.stats}>
        <Text style={styles.big}>{formatDuration(route.durationS)}</Text>
        <Text style={styles.stat}>{formatDistance(route.distanceM)}</Text>
        <Text style={styles.stat}>Arrive {formatClock(eta)}</Text>
        {loading ? <ActivityIndicator color={colors.accent} /> : null}
      </View>
      <View style={styles.pills}>
        <Pill text="Truck route" icon="truck" tone="ok" />
        {route.hasToll ? <Pill text="Tolls" icon="cash" tone="warn" /> : null}
        {route.hasFerry ? <Pill text="Ferry" icon="ferry" tone="warn" /> : null}
        {route.hasTimeRestrictions ? <Pill text="Time restrictions" icon="clock-alert-outline" tone="warn" /> : null}
      </View>
      {network && network.check.checkedM > 0 ? (
        <NetworkSummary check={network.check} picked={network.picked} routeM={route.distanceM} />
      ) : ravWarning ? (
        <Text style={styles.rav}>
          Your combination needs a restricted access network. Check this route against your state&apos;s B-double and road
          train network maps (NHVR Route Planner) before you drive it.
        </Text>
      ) : null}
      <View style={styles.actions}>
        <Button title="Demo" icon="play" kind="secondary" onPress={onDemo} style={{ flex: 1 }} />
        <Button title="Start" icon="navigation-variant" onPress={onStart} disabled={!canStart} style={{ flex: 2 }} />
      </View>
      {!canStart ? <Text style={styles.hint}>Start needs GPS. Use Demo to drive the route without it.</Text> : null}
    </Card>
  );
}

function NetworkSummary({ check, picked, routeM }: { check: NetworkCheck; picked: boolean; routeM: number }) {
  const name = LEVEL_NAMES[check.level];
  const partlyOutside = check.checkedM < routeM - 500;
  const streets = [...new Set(check.stretches.flatMap((s) => s.streets))].slice(0, 4);
  const onlyEnds = check.stretches.length > 0 && check.stretches.every((s) => s.atEnd);
  const prohibited = check.stretches.some((s) => s.kind === 'prohibited');
  return (
    <View style={styles.network}>
      {check.offM === 0 ? (
        <Pill text={`On the QLD ${name} network`} icon="check-decagram" tone="ok" />
      ) : (
        <Pill text={`${formatDistance(check.offM)} off the QLD ${name} network`} icon="alert" tone={onlyEnds ? 'warn' : 'danger'} />
      )}
      {check.offM > 0 ? (
        <Text style={styles.networkText}>
          Shown in red{streets.length ? `: ${streets.join(', ')}` : ''}.
          {onlyEnds ? ' Only near the start or end: local streets and depot access need a permit or council approval.' : ''}
          {prohibited ? ' Includes roads where B-doubles and road trains are banned.' : ''}
          {picked ? ' This is the alternative with the least distance off the network.' : ''}
        </Text>
      ) : null}
      <Text style={styles.source}>
        TMR gazetted routes, unchanged since April 2024.{partlyOutside ? ' Parts outside Queensland are not checked.' : ''} Confirm on
        the NHVR National Network Map.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  muted: { color: colors.muted, fontSize: 16 },
  dest: { color: colors.muted, fontSize: 15, fontWeight: '600' },
  stats: { flexDirection: 'row', alignItems: 'baseline', gap: 14, marginTop: 4, flexWrap: 'wrap' },
  big: { color: colors.ok, fontSize: 28, fontWeight: '800' },
  stat: { color: colors.text, fontSize: 17, fontWeight: '600' },
  pills: { flexDirection: 'row', gap: 6, flexWrap: 'wrap', marginTop: 10 },
  rav: { color: colors.warn, fontSize: 13, marginTop: 10, lineHeight: 18 },
  network: { marginTop: 10, gap: 6, alignItems: 'flex-start' },
  networkText: { color: colors.text, fontSize: 13, lineHeight: 18 },
  source: { color: colors.muted, fontSize: 12, lineHeight: 16 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 14 },
  hint: { color: colors.muted, fontSize: 13, marginTop: 8, textAlign: 'center' },
  errorTitle: { color: colors.danger, fontSize: 18, fontWeight: '800' },
  errorText: { color: colors.text, fontSize: 15, marginTop: 6, lineHeight: 21 },
});
