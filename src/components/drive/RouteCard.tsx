import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { RESTRICTION_ICONS } from '@/components/drive/restrictions';
import { Button, Card, Icon, Pill } from '@/components/ui';
import { formatClock, formatDistance, formatDuration } from '@/lib/geo';
import { joinRegions } from '@/lib/mapData';
import { LEVEL_NAMES, type NetworkCheck, type RouteRestriction } from '@/lib/network';
import type { Route } from '@/lib/routing';
import { colors } from '@/theme';

type Props = {
  route: Route | null;
  loading: boolean;
  error: string | null;
  destinationName: string;
  ravWarning: boolean;
  /** Result of checking the route against the state networks for this vehicle. */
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

const SOURCES: Record<string, string> = {
  QLD: 'QLD: TMR gazetted routes and conditions, unchanged since April 2024.',
  WA: 'WA: Main Roads WA tandem drive networks.',
  TAS: 'TAS: State Growth B-double networks.',
  ACT: 'ACT: ACT Government B-double routes.',
};

function NetworkSummary({ check, picked, routeM }: { check: NetworkCheck; picked: boolean; routeM: number }) {
  const name = LEVEL_NAMES[check.level];
  const partlyOutside = check.checkedM < routeM - 500;
  const streets = [...new Set(check.stretches.flatMap((s) => s.streets))].slice(0, 4);
  const onlyEnds = check.stretches.length > 0 && check.stretches.every((s) => s.atEnd);
  const mostlyOff = check.offM > check.checkedM / 2;
  const prohibited = check.stretches.some((s) => s.kind === 'prohibited');
  const where = check.regions.join('/');
  return (
    <View style={styles.network}>
      {check.offM === 0 ? (
        <Pill text={`On the ${where} ${name} network`} icon="check-decagram" tone="ok" />
      ) : (
        <Pill text={`${formatDistance(check.offM)} off the ${where} ${name} network`} icon="alert" tone={onlyEnds ? 'warn' : 'danger'} />
      )}
      {check.offM > 0 ? (
        <Text style={styles.networkText}>
          {mostlyOff
            ? `Most of this route is not on the ${name} network. Plan to break down or swap the combination, or get a permit.`
            : `Shown in red${streets.length ? `: ${streets.join(', ')}` : ''}.`}
          {onlyEnds ? ' Only near the start or end: local streets and depot access need a permit or council approval.' : ''}
          {prohibited ? ' Includes roads where B-doubles and road trains are banned.' : ''}
          {picked ? ' This is the alternative with the least distance off the network.' : ''}
        </Text>
      ) : null}
      {check.restrictions.length ? <RestrictionList items={check.restrictions} /> : null}
      <Text style={styles.source}>
        {check.regions.map((r) => SOURCES[r] ?? `${r} network.`).join(' ')}
        {partlyOutside ? ` Parts outside ${joinRegions(check.coverage)} are not checked.` : ''} Confirm on the NHVR National Network Map.
      </Text>
    </View>
  );
}

function RestrictionList({ items }: { items: RouteRestriction[] }) {
  const [open, setOpen] = useState(false);
  const timed = items.some((r) => r.kind === 'time');
  return (
    <View style={styles.notes}>
      <Pressable
        onPress={() => setOpen(!open)}
        style={styles.notesHeader}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
      >
        <Icon name={timed ? 'clock-alert-outline' : 'information-outline'} size={18} color={colors.warn} />
        <Text style={styles.notesTitle}>
          {items.length} gazetted {items.length === 1 ? 'condition' : 'conditions'} along this route
          {timed ? ', including time limits' : ''}
        </Text>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={20} color={colors.muted} />
      </Pressable>
      {open ? (
        <ScrollView style={styles.notesList} nestedScrollEnabled>
          {items.map((r) => (
            <View key={`${r.alongM}-${r.text}`} style={styles.note}>
              <Icon name={RESTRICTION_ICONS[r.kind]} size={18} color={r.kind === 'time' || r.kind === 'speed' ? colors.warn : colors.muted} />
              <Text style={styles.noteKm}>{(r.alongM / 1000).toFixed(r.alongM < 10_000 ? 1 : 0)} km</Text>
              <Text style={styles.noteText}>{r.text}</Text>
            </View>
          ))}
        </ScrollView>
      ) : null}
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
  notes: { alignSelf: 'stretch' },
  notesHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6, minHeight: 44 },
  notesTitle: { color: colors.text, fontSize: 13, fontWeight: '600', flex: 1 },
  notesList: { maxHeight: 180 },
  note: { flexDirection: 'row', gap: 8, paddingVertical: 5, alignItems: 'flex-start' },
  noteKm: { color: colors.muted, fontSize: 12, width: 48, marginTop: 1, fontVariant: ['tabular-nums'] },
  noteText: { color: colors.text, fontSize: 13, lineHeight: 18, flex: 1 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 14 },
  hint: { color: colors.muted, fontSize: 13, marginTop: 8, textAlign: 'center' },
  errorTitle: { color: colors.danger, fontSize: 18, fontWeight: '800' },
  errorText: { color: colors.text, fontSize: 15, marginTop: 6, lineHeight: 21 },
});
