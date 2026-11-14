import { useEffect, useMemo, useState } from 'react';
import { Alert, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button, Card, Icon } from '@/components/ui';
import { formatHm, summarise, type RuleStatus } from '@/lib/fatigue';
import { formatClock } from '@/lib/geo';
import { useAppState } from '@/state/AppState';
import { colors, radius } from '@/theme';

export default function FatigueScreen() {
  const { fatigueLog, logActivity, clearFatigue } = useAppState();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);

  const summary = useMemo(() => summarise(fatigueLog, now), [fatigueLog, now]);
  const working = summary.activity === 'work';
  const recent = [...fatigueLog].reverse().slice(0, 12);

  const confirmClear = () => {
    const go = () => clearFatigue();
    if (Platform.OS === 'web') {
      if (window.confirm('Clear the whole fatigue log?')) go();
      return;
    }
    Alert.alert('Clear fatigue log?', 'This removes every work and rest entry.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: go },
    ]);
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Card>
        <Text style={styles.statusLabel}>Now</Text>
        <Text style={[styles.status, { color: working ? colors.accent : summary.activity ? colors.ok : colors.muted }]}>
          {summary.activity === null ? 'Not logged' : working ? 'Working' : 'Resting'}
        </Text>
        {summary.since ? (
          <Text style={styles.since}>
            since {formatClock(new Date(summary.since))} ({formatHm(now - summary.since)})
          </Text>
        ) : (
          <Text style={styles.since}>Tap Start work when your shift begins. Starting navigation logs work for you.</Text>
        )}
        <View style={styles.actions}>
          <Button
            title="Start work"
            icon="steering"
            kind={working ? 'secondary' : 'primary'}
            disabled={working}
            onPress={() => logActivity('work')}
            style={{ flex: 1 }}
          />
          <Button
            title="Start rest"
            icon="sleep"
            kind={!working ? 'secondary' : 'primary'}
            disabled={!working}
            onPress={() => logActivity('rest')}
            style={{ flex: 1 }}
          />
        </View>
      </Card>

      {summary.next && summary.activity ? (
        <Card style={[styles.next, { borderColor: levelColor(summary.next.level) }]}>
          <Text style={styles.nextLabel}>{summary.next.level === 'breach' ? 'Rest required now' : 'Next rest due in'}</Text>
          {summary.next.level !== 'breach' ? (
            <Text style={[styles.nextTime, { color: levelColor(summary.next.level) }]}>{formatHm(summary.next.remainingMs)}</Text>
          ) : null}
          <Text style={styles.nextRest}>
            {summary.next.rest} · {summary.next.label.toLowerCase()} rule
          </Text>
          <Text style={styles.today}>Work today: {formatHm(summary.workTodayMs)}</Text>
        </Card>
      ) : null}

      <Text style={styles.heading}>Standard Hours, solo driver</Text>
      <Card style={{ paddingVertical: 4 }}>
        {summary.rules.map((r, i) => (
          <RuleRow key={r.id} rule={r} last={i === summary.rules.length - 1} />
        ))}
      </Card>

      {recent.length ? (
        <>
          <Text style={styles.heading}>Recent entries</Text>
          <Card style={{ paddingVertical: 4 }}>
            {recent.map((e, i) => (
              <View key={`${e.at}-${i}`} style={[styles.entry, i < recent.length - 1 && styles.divider]}>
                <Icon name={e.activity === 'work' ? 'steering' : 'sleep'} size={20} color={e.activity === 'work' ? colors.accent : colors.ok} />
                <Text style={styles.entryText}>{e.activity === 'work' ? 'Work' : 'Rest'}</Text>
                <Text style={styles.entryTime}>
                  {new Date(e.at).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' })}{' '}
                  {formatClock(new Date(e.at))}
                </Text>
              </View>
            ))}
          </Card>
          <Button title="Clear log" icon="delete-outline" kind="secondary" onPress={confirmClear} style={{ marginTop: 12 }} />
        </>
      ) : null}

      <Text style={styles.footnote}>
        Based on the Heavy Vehicle National Law Standard Hours for solo drivers (QLD, NSW, VIC, SA, TAS and ACT). Rest under 15
        minutes does not count. WA and the NT have their own rules, and BFM or AFM schemes have different limits. This is a
        planning aid only: keep your National Driver Work Diary as the law requires.
      </Text>
    </ScrollView>
  );
}

function levelColor(level: RuleStatus['level']) {
  return level === 'breach' ? colors.danger : level === 'soon' ? colors.warn : colors.ok;
}

function RuleRow({ rule, last }: { rule: RuleStatus; last: boolean }) {
  const pct = rule.usedMs !== null && rule.limitMs ? Math.min(1, rule.usedMs / rule.limitMs) : null;
  return (
    <View style={[styles.rule, !last && styles.divider]}>
      <View style={{ flex: 1 }}>
        <Text style={styles.ruleLabel}>{rule.label}</Text>
        <Text style={styles.ruleRest}>
          {rule.usedMs !== null && rule.limitMs !== null
            ? `${formatHm(rule.usedMs)} of ${formatHm(rule.limitMs)} work`
            : rule.rest}
        </Text>
        {pct !== null ? (
          <View style={styles.track}>
            <View style={[styles.fill, { width: `${pct * 100}%`, backgroundColor: levelColor(rule.level) }]} />
          </View>
        ) : null}
      </View>
      <Text style={[styles.ruleLeft, { color: levelColor(rule.level) }]}>
        {rule.level === 'breach' ? 'Over' : formatHm(rule.remainingMs)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, paddingBottom: 40, gap: 12 },
  statusLabel: { color: colors.muted, fontSize: 13, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 1 },
  status: { fontSize: 34, fontWeight: '900', marginTop: 2 },
  since: { color: colors.muted, fontSize: 15, marginTop: 2 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 14 },
  next: { borderWidth: 2 },
  nextLabel: { color: colors.muted, fontSize: 15, fontWeight: '600' },
  nextTime: { fontSize: 44, fontWeight: '900' },
  nextRest: { color: colors.text, fontSize: 15, marginTop: 4 },
  today: { color: colors.muted, fontSize: 14, marginTop: 8 },
  heading: { color: colors.muted, fontSize: 13, fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase', marginTop: 8 },
  rule: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  ruleLabel: { color: colors.text, fontSize: 16, fontWeight: '700' },
  ruleRest: { color: colors.muted, fontSize: 13, marginTop: 2 },
  ruleLeft: { fontSize: 18, fontWeight: '800', minWidth: 76, textAlign: 'right' },
  track: { height: 6, borderRadius: 3, backgroundColor: colors.panelRaised, marginTop: 8, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3 },
  entry: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  entryText: { color: colors.text, fontSize: 15, fontWeight: '600', flex: 1 },
  entryTime: { color: colors.muted, fontSize: 14 },
  footnote: { color: colors.muted, fontSize: 13, lineHeight: 19, marginTop: 8, borderRadius: radius.md },
});
