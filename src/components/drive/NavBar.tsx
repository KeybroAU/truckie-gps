import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/ui';
import { formatHm, type RuleStatus } from '@/lib/fatigue';
import { formatClock, formatDistance, formatDuration } from '@/lib/geo';
import { colors, radius } from '@/theme';

type Props = {
  remainingM: number | null;
  remainingS: number | null;
  speedKmh: number | null;
  speedLimitKmh: number;
  fatigue: RuleStatus | null;
  demo: boolean;
  onEnd: () => void;
  onFatigue: () => void;
};

export default function NavBar({ remainingM, remainingS, speedKmh, speedLimitKmh, fatigue, demo, onEnd, onFatigue }: Props) {
  const over = speedKmh !== null && speedKmh > speedLimitKmh + 2;
  const eta = remainingS !== null ? new Date(Date.now() + remainingS * 1000) : null;
  const fatigueColor = fatigue?.level === 'breach' ? colors.danger : fatigue?.level === 'soon' ? colors.warn : colors.ok;
  return (
    <View style={styles.wrap}>
      <View style={[styles.speed, over && styles.speedOver]} accessibilityLabel={`Speed ${speedKmh ?? 0} kilometres per hour`}>
        <Text style={[styles.speedValue, over && { color: '#fff' }]}>{speedKmh === null ? '–' : Math.round(speedKmh)}</Text>
        <Text style={[styles.speedUnit, over && { color: '#fff' }]}>km/h</Text>
      </View>
      <View style={styles.bar}>
        <View style={{ flex: 1 }}>
          <Text style={styles.eta}>{eta ? formatClock(eta) : '–'}</Text>
          <Text style={styles.sub}>
            {remainingS !== null ? formatDuration(remainingS) : '–'} · {remainingM !== null ? formatDistance(remainingM) : '–'}
            {demo ? ' · DEMO' : ''}
          </Text>
          {fatigue ? (
            <Pressable onPress={onFatigue} style={styles.fatigue} accessibilityRole="button">
              <Icon name="sleep" size={16} color={fatigueColor} />
              <Text style={[styles.fatigueText, { color: fatigueColor }]}>
                {fatigue.level === 'breach' ? `Rest now: ${fatigue.rest}` : `Break in ${formatHm(fatigue.remainingMs)}`}
              </Text>
            </Pressable>
          ) : null}
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="End navigation" onPress={onEnd} style={styles.end}>
          <Icon name="close" size={30} color="#fff" />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', alignItems: 'flex-end', gap: 10 },
  speed: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: '#fff',
    borderWidth: 5,
    borderColor: colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 8,
  },
  speedOver: { backgroundColor: colors.danger, borderColor: '#fff' },
  speedValue: { fontSize: 26, fontWeight: '900', color: '#111' },
  speedUnit: { fontSize: 11, fontWeight: '700', color: '#333', marginTop: -2 },
  bar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.panel,
    borderRadius: radius.lg,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
    elevation: 8,
  },
  eta: { color: colors.text, fontSize: 26, fontWeight: '800' },
  sub: { color: colors.muted, fontSize: 15, marginTop: 2 },
  fatigue: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 },
  fatigueText: { fontSize: 14, fontWeight: '700' },
  end: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.danger, alignItems: 'center', justifyContent: 'center' },
});
