import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import { Button, Card, Icon } from '@/components/ui';
import {
  LIMITS,
  PRESETS,
  needsRavCheck,
  profileFromPreset,
  validateProfile,
  type NumericField,
  type VehicleProfile,
} from '@/lib/vehicle';
import { useAppState } from '@/state/AppState';
import { colors, radius, touch } from '@/theme';

const FIELDS: NumericField[] = ['heightM', 'widthM', 'lengthM', 'massT', 'axleLoadT', 'axleCount', 'speedLimitKmh'];

type Draft = Record<NumericField, string>;

function toDraft(p: VehicleProfile): Draft {
  return Object.fromEntries(FIELDS.map((f) => [f, String(p[f])])) as Draft;
}

export default function VehicleScreen() {
  const { vehicle, setVehicle } = useAppState();
  const [profile, setProfile] = useState(vehicle);
  const [draft, setDraft] = useState<Draft>(() => toDraft(vehicle));
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setProfile(vehicle);
    setDraft(toDraft(vehicle));
  }, [vehicle]);

  const candidate: VehicleProfile = {
    ...profile,
    ...(Object.fromEntries(FIELDS.map((f) => [f, Number(draft[f].replace(',', '.'))])) as Record<NumericField, number>),
  };
  const errors = validateProfile(candidate);
  const valid = Object.keys(errors).length === 0;
  const dirty = JSON.stringify(candidate) !== JSON.stringify(vehicle);

  const choosePreset = (id: string) => {
    const preset = PRESETS.find((p) => p.presetId === id)!;
    const next = profileFromPreset(preset, profile);
    setProfile(next);
    setDraft(toDraft(next));
    setSaved(false);
  };

  const save = () => {
    if (!valid) return;
    setVehicle({ ...candidate, presetId: dirtyFromPreset(candidate) ? 'custom' : candidate.presetId, name: dirtyFromPreset(candidate) ? 'Custom' : candidate.name });
    setSaved(true);
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={styles.heading}>Vehicle type</Text>
      <View style={styles.presets}>
        {PRESETS.map((p) => {
          const active = p.presetId === profile.presetId;
          return (
            <Pressable
              key={p.presetId}
              onPress={() => choosePreset(p.presetId)}
              style={({ pressed }) => [styles.preset, active && styles.presetActive, pressed && { opacity: 0.8 }]}
              accessibilityRole="radio"
              accessibilityState={{ selected: active }}
            >
              <Text style={[styles.presetName, active && { color: colors.accentText }]}>{p.name}</Text>
              <Text style={[styles.presetDesc, active && { color: colors.accentText }]}>{p.description}</Text>
            </Pressable>
          );
        })}
      </View>

      <Text style={styles.heading}>Size and mass</Text>
      <Card style={styles.card}>
        {FIELDS.map((f) => (
          <View key={f} style={styles.field}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>{LIMITS[f].label}</Text>
              {errors[f] ? <Text style={styles.error}>{errors[f]}</Text> : null}
            </View>
            <TextInput
              value={draft[f]}
              onChangeText={(t) => {
                setDraft((d) => ({ ...d, [f]: t }));
                setSaved(false);
              }}
              keyboardType="decimal-pad"
              style={[styles.input, errors[f] && { borderColor: colors.danger }]}
              accessibilityLabel={LIMITS[f].label}
              selectTextOnFocus
            />
            <Text style={styles.unit}>{LIMITS[f].unit}</Text>
          </View>
        ))}
      </Card>

      <Text style={styles.heading}>Load and route</Text>
      <Card style={styles.card}>
        <Toggle
          label="Dangerous goods"
          detail="Avoids tunnels and roads closed to placarded loads"
          value={profile.dangerousGoods}
          onChange={(v) => setProfile({ ...profile, dangerousGoods: v })}
        />
        <Toggle label="Avoid toll roads" value={profile.avoidTolls} onChange={(v) => setProfile({ ...profile, avoidTolls: v })} />
        <Toggle label="Avoid ferries" value={profile.avoidFerries} onChange={(v) => setProfile({ ...profile, avoidFerries: v })} />
        <Toggle
          label="Avoid unsealed roads"
          detail="Off for station tracks and mine access roads"
          value={profile.avoidUnsealed}
          onChange={(v) => setProfile({ ...profile, avoidUnsealed: v })}
          last
        />
      </Card>

      {needsRavCheck(candidate) ? (
        <View style={styles.warn}>
          <Icon name="alert" color={colors.warn} />
          <Text style={styles.warnText}>
            Over 19 m, 4.3 m high, 2.5 m wide or 42.5 t needs a restricted access network or permit. In Queensland, routes
            over 19 m are checked against the gazetted B-double and road train networks. Elsewhere, check the NHVR Route
            Planner or your state&apos;s network maps.
          </Text>
        </View>
      ) : null}

      <Button
        title={saved && !dirty ? 'Saved' : 'Save vehicle'}
        icon={saved && !dirty ? 'check' : 'content-save'}
        onPress={save}
        disabled={!valid || !dirty}
        style={{ marginTop: 16 }}
      />
      <Text style={styles.footnote}>
        Routes are worked out with these figures. Bridge heights and load limits come from OpenStreetMap and may be missing or out
        of date. Always obey road signs.
      </Text>
      <Text style={styles.footnote}>
        Queensland heavy vehicle routes © The State of Queensland (Department of Transport and Main Roads) 2025, CC BY 3.0 AU.
        Queensland boundary © Australian Bureau of Statistics, CC BY 4.0.
      </Text>
    </ScrollView>
  );
}

function dirtyFromPreset(p: VehicleProfile): boolean {
  const preset = PRESETS.find((x) => x.presetId === p.presetId);
  if (!preset) return true;
  return FIELDS.some((f) => preset[f] !== p[f]) || preset.dangerousGoods !== p.dangerousGoods;
}

function Toggle({
  label,
  detail,
  value,
  onChange,
  last,
}: {
  label: string;
  detail?: string;
  value: boolean;
  onChange: (v: boolean) => void;
  last?: boolean;
}) {
  return (
    <View style={[styles.field, !last && styles.divider]}>
      <View style={{ flex: 1 }}>
        <Text style={styles.label}>{label}</Text>
        {detail ? <Text style={styles.detail}>{detail}</Text> : null}
      </View>
      <Switch
        value={value}
        onValueChange={onChange}
        trackColor={{ true: colors.accent, false: colors.border }}
        thumbColor="#fff"
        accessibilityLabel={label}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, paddingBottom: 40 },
  heading: { color: colors.muted, fontSize: 13, fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase', marginTop: 18, marginBottom: 8 },
  presets: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  preset: {
    flexGrow: 1,
    flexBasis: '46%',
    backgroundColor: colors.panel,
    borderRadius: radius.md,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border,
    minHeight: touch.min,
  },
  presetActive: { backgroundColor: colors.accent, borderColor: colors.accent },
  presetName: { color: colors.text, fontSize: 16, fontWeight: '800' },
  presetDesc: { color: colors.muted, fontSize: 13, marginTop: 2 },
  card: { paddingVertical: 4 },
  field: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 58, paddingVertical: 6 },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  label: { color: colors.text, fontSize: 16, fontWeight: '600' },
  detail: { color: colors.muted, fontSize: 13, marginTop: 2 },
  error: { color: colors.danger, fontSize: 12, marginTop: 2 },
  input: {
    width: 92,
    minHeight: 46,
    borderRadius: radius.sm,
    backgroundColor: colors.panelRaised,
    color: colors.text,
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'right',
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: colors.border,
  },
  unit: { color: colors.muted, width: 38, fontSize: 14 },
  warn: { flexDirection: 'row', gap: 10, marginTop: 16, padding: 12, borderRadius: radius.md, backgroundColor: '#2b2410' },
  warnText: { color: colors.warn, flex: 1, fontSize: 14, lineHeight: 20 },
  footnote: { color: colors.muted, fontSize: 13, marginTop: 14, lineHeight: 19, textAlign: 'center' },
});
