import { StyleSheet, Text, View } from 'react-native';

import ManeuverIcon from '@/components/ManeuverIcon';
import { RESTRICTION_ICONS } from '@/components/drive/restrictions';
import { Icon } from '@/components/ui';
import { formatDistance } from '@/lib/geo';
import type { Progress } from '@/lib/navigation';
import type { RouteRestriction } from '@/lib/network';
import { colors, radius } from '@/theme';

type Props = {
  progress: Progress | null;
  arrived: boolean;
  rerouting: boolean;
  /** The next gazetted condition ahead, and how far away it is. */
  notice: { restriction: RouteRestriction; inM: number } | null;
};

export default function NavBanner({ progress, arrived, rerouting, notice }: Props) {
  if (arrived) {
    return (
      <View style={[styles.banner, styles.arrived]}>
        <ManeuverIcon type={4} size={44} color={colors.accentText} />
        <Text style={[styles.instruction, { color: colors.accentText }]}>You have arrived</Text>
      </View>
    );
  }
  if (!progress) {
    return (
      <View style={styles.banner}>
        <Text style={styles.instruction}>Waiting for GPS…</Text>
      </View>
    );
  }
  const { next, then, distanceToNextM, onRoute } = progress;
  const street = next.streetNames[0];
  return (
    <View>
      <View style={styles.banner}>
        <View style={styles.left}>
          <ManeuverIcon type={next.type} size={52} color={colors.text} />
          <Text style={styles.distance}>{formatDistance(distanceToNextM)}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.instruction} numberOfLines={3}>
            {next.instruction}
          </Text>
          {street && !next.instruction.includes(street) ? <Text style={styles.street}>{street}</Text> : null}
        </View>
      </View>
      {then ? (
        <View style={styles.then}>
          <Text style={styles.thenText}>Then</Text>
          <ManeuverIcon type={then.type} size={22} color={colors.text} />
        </View>
      ) : null}
      {rerouting || !onRoute ? (
        <View style={[styles.then, { backgroundColor: colors.warn }]}>
          <Text style={[styles.thenText, { color: colors.accentText }]}>{rerouting ? 'Finding a new truck route…' : 'Off route'}</Text>
        </View>
      ) : null}
      {notice && onRoute ? (
        <View style={styles.notice} accessibilityRole="alert">
          <Icon name={RESTRICTION_ICONS[notice.restriction.kind]} size={22} color={colors.accentText} />
          <Text style={styles.noticeText} numberOfLines={3}>
            <Text style={{ fontWeight: '800' }}>{notice.inM < 50 ? 'Here' : `In ${formatDistance(notice.inM)}`}: </Text>
            {notice.restriction.text}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    backgroundColor: '#0f5132',
    borderRadius: radius.lg,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    shadowColor: '#000',
    shadowOpacity: 0.4,
    shadowRadius: 10,
    elevation: 8,
  },
  arrived: { backgroundColor: colors.accent },
  notice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginTop: 6,
    backgroundColor: colors.warn,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  noticeText: { color: colors.accentText, fontSize: 15, lineHeight: 20, flex: 1 },
  left: { alignItems: 'center', minWidth: 76 },
  distance: { color: colors.text, fontSize: 22, fontWeight: '800', marginTop: 2 },
  instruction: { color: colors.text, fontSize: 21, fontWeight: '700', lineHeight: 27 },
  street: { color: '#c8e6d3', fontSize: 16, marginTop: 4 },
  then: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#0b3b24',
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginTop: 6,
  },
  thenText: { color: colors.text, fontSize: 15, fontWeight: '700' },
});
