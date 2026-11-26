import { useEffect, useState, type ReactNode } from 'react';
import { Alert, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import { Button, Card, Icon } from '@/components/ui';
import { ALL_REGIONS, joinRegions } from '@/lib/mapData';
import { LEVEL_NAMES, requiredLevel } from '@/lib/network';
import {
  LIMITS,
  TRUCK_TYPES,
  accessNotes,
  needsRavCheck,
  newTruckId,
  profileForType,
  summarise,
  typeInfo,
  validateProfile,
  type NumericField,
  type TruckType,
  type VehicleProfile,
} from '@/lib/vehicle';
import { useAppState } from '@/state/AppState';
import { checkMapData, useMapData, type MapDataState } from '@/state/mapData';
import { colors, radius, touch } from '@/theme';

const SIZE_FIELDS: NumericField[] = ['lengthM', 'widthM', 'heightM'];
const MASS_FIELDS: NumericField[] = ['massT', 'axleLoadT', 'axleCount', 'speedLimitKmh'];
const FIELDS = [...SIZE_FIELDS, ...MASS_FIELDS];

type Draft = Record<NumericField, string>;

function toDraft(p: VehicleProfile): Draft {
  return Object.fromEntries(FIELDS.map((f) => [f, String(p[f])])) as Draft;
}

const ROAD_PREFERENCE: Record<TruckType, string> = {
  rigid: 'Uses minor roads when they save time.',
  'truck-and-dog': 'Prefers highways over minor roads.',
  semi: 'Prefers highways over minor roads.',
  'b-double': 'Strongly prefers highways and main roads.',
  'road-train-1': 'Keeps to highways and main roads wherever it can.',
  'road-train-2': 'Keeps to highways and main roads wherever it can.',
};

export default function VehicleScreen() {
  const { vehicle, trucks, saveTruck, selectTruck, deleteTruck } = useAppState();
  const mapData = useMapData();
  const covered = ['QLD', ...mapData.networks.map((n) => n.region)];
  const uncovered = ALL_REGIONS.filter((r) => !covered.includes(r));
  const [profile, setProfile] = useState(vehicle);
  const [draft, setDraft] = useState<Draft>(() => toDraft(vehicle));
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setProfile(vehicle);
    setDraft(toDraft(vehicle));
  }, [vehicle]);

  const candidate: VehicleProfile = {
    ...profile,
    name: profile.name.trim() || typeInfo(profile.type).label,
    ...(Object.fromEntries(FIELDS.map((f) => [f, Number(draft[f].replace(',', '.'))])) as Record<NumericField, number>),
  };
  const errors = validateProfile(candidate);
  const valid = Object.keys(errors).length === 0;
  const stored = trucks.find((t) => t.id === candidate.id);
  const isNew = !stored;
  const dirty = isNew || JSON.stringify(candidate) !== JSON.stringify(stored);

  const edit = (next: VehicleProfile) => {
    setProfile(next);
    setDraft(toDraft(next));
    setSaved(false);
  };

  const chooseType = (type: TruckType) => {
    const wasDefaultName = !profile.name.trim() || TRUCK_TYPES.some((t) => t.label === profile.name);
    const next = profileForType(type, { ...candidate, name: wasDefaultName ? '' : profile.name });
    edit(next);
  };

  const addTruck = () => edit({ ...profileForType('semi'), id: newTruckId(), name: '' });

  const save = () => {
    if (!valid) return;
    saveTruck(candidate);
    setSaved(true);
  };

  const remove = () => {
    const go = () => deleteTruck(candidate.id);
    if (Platform.OS === 'web') {
      go();
      return;
    }
    Alert.alert(`Delete ${candidate.name}?`, undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: go },
    ]);
  };

  const level = requiredLevel(candidate);
  const notes = accessNotes(candidate);

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={styles.heading}>My trucks</Text>
      <Card style={styles.card}>
        {trucks.map((t) => {
          const active = t.id === vehicle.id;
          const open = t.id === candidate.id;
          return (
            <Pressable
              key={t.id}
              onPress={() => (active ? edit(t) : selectTruck(t.id))}
              style={({ pressed }) => [styles.truckRow, styles.divider, pressed && { opacity: 0.7 }]}
              accessibilityRole="radio"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`${t.name}, ${typeInfo(t.type).label}`}
            >
              <Icon name={active ? 'radiobox-marked' : 'radiobox-blank'} color={active ? colors.accent : colors.muted} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.label, open && { color: colors.accent }]} numberOfLines={1}>
                  {t.name}
                </Text>
                <Text style={styles.detail} numberOfLines={1}>
                  {typeInfo(t.type).label} · {summarise(t)}
                </Text>
              </View>
              {active ? <Text style={styles.inUse}>In use</Text> : null}
            </Pressable>
          );
        })}
        <Pressable
          onPress={addTruck}
          style={({ pressed }) => [styles.truckRow, pressed && { opacity: 0.7 }]}
          accessibilityRole="button"
        >
          <Icon name="plus" color={colors.accent} />
          <Text style={[styles.label, { color: colors.accent }]}>Add a truck</Text>
        </Pressable>
      </Card>

      <Text style={styles.heading}>{isNew ? 'New truck' : 'Truck details'}</Text>
      <Card style={styles.card}>
        <View style={styles.field}>
          <Text style={[styles.label, { flex: 1 }]}>Name</Text>
          <TextInput
            value={profile.name}
            onChangeText={(name) => {
              setProfile({ ...profile, name });
              setSaved(false);
            }}
            placeholder={typeInfo(profile.type).label}
            placeholderTextColor={colors.muted}
            style={[styles.input, styles.nameInput]}
            accessibilityLabel="Truck name"
            maxLength={40}
          />
        </View>
      </Card>

      <Text style={styles.heading}>Truck type</Text>
      <View style={styles.presets}>
        {TRUCK_TYPES.map((t) => {
          const active = t.type === profile.type;
          return (
            <Pressable
              key={t.type}
              onPress={() => chooseType(t.type)}
              style={({ pressed }) => [styles.preset, active && styles.presetActive, pressed && { opacity: 0.8 }]}
              accessibilityRole="radio"
              accessibilityState={{ selected: active }}
            >
              <Text style={[styles.presetName, active && { color: colors.accentText }]}>{t.label}</Text>
              <Text style={[styles.presetDesc, active && { color: colors.accentText }]}>{t.description}</Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={styles.hint}>Choosing a type fills in typical figures. Change them to match your truck.</Text>

      <Text style={styles.heading}>Size</Text>
      <NumberFields fields={SIZE_FIELDS} draft={draft} errors={errors} onChange={(f, t) => {
        setDraft((d) => ({ ...d, [f]: t }));
        setSaved(false);
      }} />

      <Text style={styles.heading}>Mass and speed</Text>
      <NumberFields fields={MASS_FIELDS} draft={draft} errors={errors} onChange={(f, t) => {
        setDraft((d) => ({ ...d, [f]: t }));
        setSaved(false);
      }} />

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

      {valid ? (
        <>
          <Text style={styles.heading}>Routes for this truck</Text>
          <Card style={styles.summary}>
            <Bullet icon="bridge">
              Avoids bridges, tunnels and roads signed for less than {candidate.heightM} m high, {candidate.widthM} m wide,{' '}
              {candidate.lengthM} m long, {candidate.massT} t or {candidate.axleLoadT} t per axle.
            </Bullet>
            {candidate.dangerousGoods ? <Bullet icon="hazard-lights">Avoids tunnels and roads closed to dangerous goods.</Bullet> : null}
            <Bullet icon="highway">{ROAD_PREFERENCE[candidate.type]}</Bullet>
            {level === null ? (
              <Bullet icon="check-circle-outline">General access: no B-double or road train network needed.</Bullet>
            ) : level === 5 ? (
              <Bullet icon="alert" tone="warn">
                No gazetted network takes combinations over 53.5 m. Every road in {joinRegions(covered)} will be flagged; you need a
                permit.
              </Bullet>
            ) : (
              <Bullet icon="map-check-outline">
                In {joinRegions(covered)}, keeps to the {LEVEL_NAMES[level]} network: picks the route with the least distance off
                it, shows any off-network roads in red and lists gazetted conditions.
              </Bullet>
            )}
            {needsRavCheck(candidate) ? (
              <Bullet icon="map-search-outline">
                In {joinRegions(uncovered)}, check the NHVR Route Planner or the state&apos;s network maps.
              </Bullet>
            ) : null}
            {notes.map((n) => (
              <Bullet key={n} icon="alert" tone="warn">
                {n}
              </Bullet>
            ))}
          </Card>
        </>
      ) : null}

      <Button
        title={saved && !dirty ? 'Saved and in use' : isNew ? 'Save and use this truck' : 'Save changes'}
        icon={saved && !dirty ? 'check' : 'content-save'}
        onPress={save}
        disabled={!valid || !dirty}
        style={{ marginTop: 16 }}
      />
      {!isNew && trucks.length > 1 ? (
        <Button title="Delete this truck" icon="delete-outline" kind="secondary" onPress={remove} style={{ marginTop: 10 }} />
      ) : null}
      {isNew ? (
        <Button title="Cancel" kind="secondary" onPress={() => edit(vehicle)} style={{ marginTop: 10 }} />
      ) : null}
      <Text style={styles.footnote}>
        Bridge heights and load limits come from OpenStreetMap and may be missing or out of date. Always obey road signs.
      </Text>
      <MapDataCard data={mapData} />
      <Text style={styles.footnote}>
        Queensland heavy vehicle routes © The State of Queensland (Department of Transport and Main Roads) 2025, CC BY 3.0 AU.
        State boundaries © Australian Bureau of Statistics, CC BY 4.0.
        {mapData.networks.map((n) => ` ${n.meta.attribution}`).join('')}
      </Text>
    </ScrollView>
  );
}

function MapDataCard({ data }: { data: MapDataState }) {
  const when = (t: number) =>
    new Date(t).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  const downloaded = Object.values(data.installed).sort((a, b) => a.region.localeCompare(b.region));
  return (
    <>
      <Text style={styles.heading}>Network map updates</Text>
      <Card style={styles.summary}>
        <Bullet icon="map-check-outline">QLD: built into the app (TMR, unchanged since April 2024).</Bullet>
        {downloaded.map((d) => (
          <Bullet key={d.id} icon="cloud-check-outline">
            {d.region}: {d.name}, downloaded {when(d.installedAt)}.
          </Bullet>
        ))}
        <Bullet icon={data.error ? 'cloud-alert' : 'update'} tone={data.error ? 'warn' : undefined}>
          {data.checking
            ? 'Checking for updates…'
            : data.lastCheckAt
              ? `${data.lastCheckOk ? 'Checked' : 'Could not check'} ${when(data.lastCheckAt)}. Checks again every 4 hours while the app is in use.`
              : 'Not checked yet. Needs mobile data.'}
        </Bullet>
        <Button
          title="Check now"
          icon="refresh"
          kind="secondary"
          onPress={() => checkMapData(true)}
          disabled={data.checking}
          style={{ marginTop: 8 }}
        />
      </Card>
    </>
  );
}

function NumberFields({
  fields,
  draft,
  errors,
  onChange,
}: {
  fields: NumericField[];
  draft: Draft;
  errors: Partial<Record<string, string>>;
  onChange: (f: NumericField, text: string) => void;
}) {
  return (
    <Card style={styles.card}>
      {fields.map((f, i) => (
        <View key={f} style={[styles.field, i < fields.length - 1 && styles.divider]}>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>{LIMITS[f].label}</Text>
            {errors[f] ? <Text style={styles.error}>{errors[f]}</Text> : null}
          </View>
          <TextInput
            value={draft[f]}
            onChangeText={(t) => onChange(f, t)}
            keyboardType="decimal-pad"
            style={[styles.input, errors[f] && { borderColor: colors.danger }]}
            accessibilityLabel={LIMITS[f].label}
            selectTextOnFocus
          />
          <Text style={styles.unit}>{LIMITS[f].unit}</Text>
        </View>
      ))}
    </Card>
  );
}

function Bullet({ icon, tone, children }: { icon: Parameters<typeof Icon>[0]['name']; tone?: 'warn'; children: ReactNode }) {
  const color = tone === 'warn' ? colors.warn : colors.text;
  return (
    <View style={styles.bullet}>
      <Icon name={icon} size={20} color={tone === 'warn' ? colors.warn : colors.accent} />
      <Text style={[styles.bulletText, { color }]}>{children}</Text>
    </View>
  );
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
  hint: { color: colors.muted, fontSize: 13, marginTop: 8 },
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
  truckRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 58, paddingVertical: 8 },
  inUse: { color: colors.accent, fontSize: 13, fontWeight: '700' },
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
  nameInput: { width: 200, textAlign: 'left', fontSize: 16 },
  unit: { color: colors.muted, width: 38, fontSize: 14 },
  summary: { gap: 10 },
  bullet: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  bulletText: { flex: 1, fontSize: 14, lineHeight: 20 },
  footnote: { color: colors.muted, fontSize: 13, marginTop: 14, lineHeight: 19, textAlign: 'center' },
});
