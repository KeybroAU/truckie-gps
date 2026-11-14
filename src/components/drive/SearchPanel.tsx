import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Card, Icon } from '@/components/ui';
import type { Place } from '@/lib/places';
import { colors, radius, touch } from '@/theme';

export type SearchField = 'start' | 'stop' | 'destination';

type Props = {
  start: Place | null;
  destination: Place | null;
  stops: Place[];
  editing: SearchField | null;
  query: string;
  results: Place[];
  searching: boolean;
  error: string | null;
  vehicleSummary: string;
  vehicleName: string;
  onEdit: (field: SearchField | null) => void;
  onQuery: (q: string) => void;
  onPick: (place: Place | null) => void;
  onRemoveStop: (index: number) => void;
  onClearDestination: () => void;
  onVehicle: () => void;
};

const PLACEHOLDER: Record<SearchField, string> = {
  start: 'Start from…',
  stop: 'Add a stop…',
  destination: 'Where to? Town, address or depot',
};

export default function SearchPanel(p: Props) {
  if (p.editing) {
    return (
      <Card style={styles.editing}>
        <View style={styles.inputRow}>
          <Pressable accessibilityLabel="Back" onPress={() => p.onEdit(null)} style={styles.iconHit}>
            <Icon name="arrow-left" />
          </Pressable>
          <TextInput
            autoFocus
            value={p.query}
            onChangeText={p.onQuery}
            placeholder={PLACEHOLDER[p.editing]}
            placeholderTextColor={colors.muted}
            style={styles.input}
            returnKeyType="search"
            autoCorrect={false}
          />
          {p.searching ? <ActivityIndicator color={colors.accent} style={styles.iconHit} /> : null}
          {p.query && !p.searching ? (
            <Pressable accessibilityLabel="Clear" onPress={() => p.onQuery('')} style={styles.iconHit}>
              <Icon name="close" color={colors.muted} />
            </Pressable>
          ) : null}
        </View>
        {p.error ? <Text style={styles.error}>{p.error}</Text> : null}
        <FlatList
          keyboardShouldPersistTaps="handled"
          data={p.results}
          keyExtractor={(r) => r.id}
          style={styles.results}
          ListHeaderComponent={
            p.editing === 'start' ? (
              <ResultRow icon="crosshairs-gps" title="My location" detail="Use GPS" onPress={() => p.onPick(null)} />
            ) : undefined
          }
          ListEmptyComponent={
            p.query.length >= 3 && !p.searching && !p.error ? <Text style={styles.empty}>No places found in Australia.</Text> : undefined
          }
          renderItem={({ item }) => (
            <ResultRow icon="map-marker" title={item.name} detail={item.detail} onPress={() => p.onPick(item)} />
          )}
        />
      </Card>
    );
  }

  return (
    <Card style={styles.card}>
      <FieldRow
        icon="crosshairs-gps"
        iconColor={colors.route}
        text={p.start ? p.start.name : 'My location'}
        onPress={() => p.onEdit('start')}
      />
      {p.stops.map((s, i) => (
        <FieldRow
          key={`${s.id}-${i}`}
          icon="map-marker-outline"
          iconColor={colors.text}
          text={s.name}
          onPress={() => {}}
          onRemove={() => p.onRemoveStop(i)}
        />
      ))}
      <FieldRow
        icon="map-marker"
        iconColor={colors.danger}
        text={p.destination ? p.destination.name : 'Where to?'}
        placeholder={!p.destination}
        onPress={() => p.onEdit('destination')}
        onRemove={p.destination ? p.onClearDestination : undefined}
        last
      />
      <View style={styles.footer}>
        <Pressable accessibilityRole="button" onPress={p.onVehicle} style={styles.vehicle}>
          <Icon name="truck" size={18} color={colors.accent} />
          <Text style={styles.vehicleText} numberOfLines={1}>
            {p.vehicleName} · {p.vehicleSummary}
          </Text>
        </Pressable>
        {p.destination ? (
          <Pressable accessibilityRole="button" onPress={() => p.onEdit('stop')} style={styles.addStop}>
            <Icon name="map-marker-plus" size={18} color={colors.text} />
            <Text style={styles.addStopText}>Stop</Text>
          </Pressable>
        ) : null}
      </View>
    </Card>
  );
}

function FieldRow({
  icon,
  iconColor,
  text,
  onPress,
  onRemove,
  placeholder,
  last,
}: {
  icon: 'crosshairs-gps' | 'map-marker' | 'map-marker-outline';
  iconColor: string;
  text: string;
  onPress: () => void;
  onRemove?: () => void;
  placeholder?: boolean;
  last?: boolean;
}) {
  return (
    <View style={[styles.field, !last && styles.fieldDivider]}>
      <Icon name={icon} size={22} color={iconColor} />
      <Pressable style={styles.fieldPress} onPress={onPress} accessibilityRole="button">
        <Text style={[styles.fieldText, placeholder && styles.placeholder]} numberOfLines={1}>
          {text}
        </Text>
      </Pressable>
      {onRemove ? (
        <Pressable accessibilityLabel={`Remove ${text}`} onPress={onRemove} style={styles.iconHit}>
          <Icon name="close" size={20} color={colors.muted} />
        </Pressable>
      ) : null}
    </View>
  );
}

function ResultRow({ icon, title, detail, onPress }: { icon: 'crosshairs-gps' | 'map-marker'; title: string; detail: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.result, pressed && { backgroundColor: colors.panelRaised }]}>
      <Icon name={icon} size={22} color={colors.muted} />
      <View style={{ flex: 1 }}>
        <Text style={styles.resultTitle} numberOfLines={1}>
          {title}
        </Text>
        {detail ? (
          <Text style={styles.resultDetail} numberOfLines={1}>
            {detail}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { paddingVertical: 4, paddingHorizontal: 14 },
  editing: { padding: 8, maxHeight: '75%' },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  iconHit: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  input: {
    flex: 1,
    minHeight: touch.min,
    color: colors.text,
    fontSize: 18,
    backgroundColor: colors.panelRaised,
    borderRadius: radius.sm,
    paddingHorizontal: 12,
  },
  results: { marginTop: 6 },
  result: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 10, borderRadius: radius.sm },
  resultTitle: { color: colors.text, fontSize: 17, fontWeight: '600' },
  resultDetail: { color: colors.muted, fontSize: 14, marginTop: 2 },
  empty: { color: colors.muted, padding: 14, fontSize: 15 },
  error: { color: colors.danger, paddingHorizontal: 12, paddingTop: 8 },
  field: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 50 },
  fieldDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  fieldPress: { flex: 1, justifyContent: 'center', minHeight: 50 },
  fieldText: { color: colors.text, fontSize: 17, fontWeight: '600' },
  placeholder: { color: colors.muted, fontWeight: '500' },
  footer: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8 },
  vehicle: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36 },
  vehicleText: { color: colors.muted, fontSize: 14, flex: 1 },
  addStop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    minHeight: 36,
    borderRadius: 999,
    backgroundColor: colors.panelRaised,
  },
  addStopText: { color: colors.text, fontWeight: '600' },
});
