import { StyleSheet, Text, View } from 'react-native';

import { Button, Card, Icon, RoundButton } from '@/components/ui';
import { formatDistance } from '@/lib/geo';
import type { Poi } from '@/lib/places';
import { colors } from '@/theme';

type Props = {
  poi: Poi;
  distanceM: number | null;
  hasDestination: boolean;
  onGo: () => void;
  onAddStop: () => void;
  onClose: () => void;
};

export default function PoiCard({ poi, distanceM, hasDestination, onGo, onAddStop, onClose }: Props) {
  return (
    <Card>
      <View style={styles.head}>
        <Icon name={poi.kind === 'fuel' ? 'gas-station' : 'coffee'} size={26} color={poi.kind === 'fuel' ? colors.fuel : colors.rest} />
        <View style={{ flex: 1 }}>
          <Text style={styles.name} numberOfLines={1}>
            {poi.name}
          </Text>
          <Text style={styles.detail}>
            {[distanceM !== null ? `${formatDistance(distanceM)} away` : '', poi.detail].filter(Boolean).join(' · ') ||
              (poi.kind === 'fuel' ? 'Fuel' : 'Rest area')}
          </Text>
        </View>
        <RoundButton icon="close" label="Close" onPress={onClose} />
      </View>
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
  actions: { flexDirection: 'row', gap: 10, marginTop: 14 },
});
