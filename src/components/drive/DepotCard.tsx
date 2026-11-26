import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { Button, Card, Icon, RoundButton } from '@/components/ui';
import type { Depot } from '@/lib/depots';
import { formatDistance } from '@/lib/geo';
import { colors } from '@/theme';

type Props = {
  depot: Depot;
  distanceM: number | null;
  hasDestination: boolean;
  onGo: () => void;
  onAddStop: () => void;
  onClose: () => void;
};

export default function DepotCard({ depot, distanceM, hasDestination, onGo, onAddStop, onClose }: Props) {
  return (
    <Card>
      <View style={styles.head}>
        <Icon name="warehouse" size={26} color={colors.depot} />
        <View style={{ flex: 1 }}>
          <Text style={styles.name} numberOfLines={2}>
            {depot.name}
          </Text>
          <Text style={styles.detail}>
            {[distanceM !== null ? `${formatDistance(distanceM)} away` : '', 'Gilders Transport Logistics'].filter(Boolean).join(' · ')}
          </Text>
        </View>
        <RoundButton icon="close" label="Close" onPress={onClose} />
      </View>
      <Text style={styles.address} selectable>
        {depot.address}
      </Text>
      {depot.approximate ? (
        <Text style={styles.note}>Pin is on the right street but may not be at the gate. Check site signage for the truck entry.</Text>
      ) : null}
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={`Call ${depot.phone}`}
        onPress={() => Linking.openURL(`tel:${depot.phone.replace(/\s/g, '')}`).catch(() => {})}
        style={styles.phone}
      >
        <Icon name="phone" size={18} color={colors.accent} />
        <Text style={styles.phoneText}>1800 GILDER ({depot.phone})</Text>
      </Pressable>
      <View style={styles.actions}>
        {hasDestination ? <Button title="Add as stop" icon="map-marker-plus" kind="secondary" onPress={onAddStop} style={{ flex: 1 }} /> : null}
        <Button title="Go here" icon="navigation-variant" onPress={onGo} style={{ flex: 1 }} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  name: { color: colors.text, fontSize: 19, fontWeight: '800' },
  detail: { color: colors.muted, fontSize: 14, marginTop: 2 },
  address: { color: colors.text, fontSize: 15, marginTop: 12 },
  note: { color: colors.warn, fontSize: 13, marginTop: 6 },
  phone: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10, minHeight: 32 },
  phoneText: { color: colors.accent, fontSize: 15, fontWeight: '700' },
  actions: { flexDirection: 'row', gap: 10, marginTop: 14 },
});
