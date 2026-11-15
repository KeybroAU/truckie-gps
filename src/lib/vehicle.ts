export type TruckType = 'rigid' | 'truck-and-dog' | 'semi' | 'b-double' | 'road-train-1' | 'road-train-2';

export type VehicleProfile = {
  id: string;
  /** The driver's own name for the truck, such as "Kenworth B-double". */
  name: string;
  type: TruckType;
  /** Metres. */
  heightM: number;
  widthM: number;
  lengthM: number;
  /** Gross combination mass, tonnes. */
  massT: number;
  /** Heaviest single axle, tonnes. */
  axleLoadT: number;
  axleCount: number;
  /** Carrying placard loads of dangerous goods. */
  dangerousGoods: boolean;
  avoidTolls: boolean;
  avoidFerries: boolean;
  avoidUnsealed: boolean;
  /** The vehicle's own legal or limiter speed, km/h. */
  speedLimitKmh: number;
};

export type Dimensions = Pick<VehicleProfile, 'heightM' | 'widthM' | 'lengthM' | 'massT' | 'axleLoadT' | 'axleCount' | 'speedLimitKmh'>;

export type TruckTypeInfo = {
  type: TruckType;
  label: string;
  description: string;
  /** Longest the combination can be under general access or its usual network. */
  maxLengthM: number;
  /** Typical Australian general mass limit figures; drivers should enter their own. */
  defaults: Dimensions;
};

const STANDARD = { heightM: 4.3, widthM: 2.5, axleLoadT: 9, speedLimitKmh: 100 };

export const TRUCK_TYPES: TruckTypeInfo[] = [
  {
    type: 'rigid',
    label: 'Rigid',
    description: 'Single truck, up to 12.5 m',
    maxLengthM: 12.5,
    defaults: { ...STANDARD, lengthM: 12.5, massT: 22.5, axleCount: 3 },
  },
  {
    type: 'truck-and-dog',
    label: 'Truck and dog',
    description: 'Rigid with a dog trailer, 19 m',
    maxLengthM: 19,
    defaults: { ...STANDARD, lengthM: 19, massT: 42.5, axleCount: 7 },
  },
  {
    type: 'semi',
    label: 'Semi-trailer',
    description: 'Prime mover and trailer, 19 m',
    maxLengthM: 19,
    defaults: { ...STANDARD, lengthM: 19, massT: 42.5, axleCount: 6 },
  },
  {
    type: 'b-double',
    label: 'B-double',
    description: '23 m or 25/26 m network',
    maxLengthM: 26,
    defaults: { ...STANDARD, lengthM: 26, massT: 62.5, axleCount: 9 },
  },
  {
    type: 'road-train-1',
    label: 'Road train, type 1',
    description: 'A-double or B-triple, 36.5 m',
    maxLengthM: 36.5,
    defaults: { ...STANDARD, lengthM: 36.5, massT: 79, axleCount: 11 },
  },
  {
    type: 'road-train-2',
    label: 'Road train, type 2',
    description: 'Triple, 53.5 m',
    maxLengthM: 53.5,
    defaults: { ...STANDARD, lengthM: 53.5, massT: 115.5, axleCount: 16 },
  },
];

export function typeInfo(type: TruckType): TruckTypeInfo {
  return TRUCK_TYPES.find((t) => t.type === type) ?? TRUCK_TYPES[2];
}

export function newTruckId(): string {
  return `truck-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function profileForType(type: TruckType, current?: VehicleProfile): VehicleProfile {
  const info = typeInfo(type);
  return {
    id: current?.id ?? newTruckId(),
    name: current?.name || info.label,
    type,
    ...info.defaults,
    dangerousGoods: current?.dangerousGoods ?? false,
    avoidTolls: current?.avoidTolls ?? false,
    avoidFerries: current?.avoidFerries ?? true,
    avoidUnsealed: current?.avoidUnsealed ?? true,
  };
}

export const DEFAULT_PROFILE: VehicleProfile = { ...profileForType('semi'), id: 'default' };

const OLD_PRESET_TYPES: Record<string, TruckType> = {
  'medium-rigid': 'rigid',
  'heavy-rigid': 'rigid',
  semi: 'semi',
  'semi-high': 'semi',
  'b-double': 'b-double',
  'road-train-1': 'road-train-1',
  'road-train-2': 'road-train-2',
};

function typeForLength(lengthM: number): TruckType {
  if (lengthM <= 12.5) return 'rigid';
  if (lengthM <= 19) return 'semi';
  if (lengthM <= 26) return 'b-double';
  if (lengthM <= 36.5) return 'road-train-1';
  return 'road-train-2';
}

/** Fills in anything missing from a stored profile, including ones saved before trucks had a type. */
export function normaliseProfile(raw: Partial<VehicleProfile> & { presetId?: string }): VehicleProfile {
  const base = { ...DEFAULT_PROFILE, ...raw };
  const type =
    raw.type && TRUCK_TYPES.some((t) => t.type === raw.type)
      ? raw.type
      : (OLD_PRESET_TYPES[raw.presetId ?? ''] ?? typeForLength(base.lengthM));
  const { presetId: _p, ...rest } = base as VehicleProfile & { presetId?: string };
  return {
    ...rest,
    id: raw.id || newTruckId(),
    name: raw.name && raw.name !== 'Custom' ? raw.name : typeInfo(type).label,
    type,
  };
}

export type FieldLimits = { min: number; max: number; unit: string; label: string };

export const LIMITS: Record<keyof Dimensions, FieldLimits> = {
  lengthM: { min: 5, max: 60, unit: 'm', label: 'Length' },
  widthM: { min: 1.8, max: 5, unit: 'm', label: 'Width' },
  heightM: { min: 2, max: 6, unit: 'm', label: 'Height' },
  massT: { min: 4.5, max: 200, unit: 't', label: 'Gross mass' },
  axleLoadT: { min: 1, max: 20, unit: 't', label: 'Heaviest axle' },
  axleCount: { min: 2, max: 30, unit: '', label: 'Axles' },
  speedLimitKmh: { min: 40, max: 110, unit: 'km/h', label: 'Truck speed limit' },
};

export type NumericField = keyof Dimensions;

export function validateProfile(p: VehicleProfile): Partial<Record<NumericField | 'name', string>> {
  const errors: Partial<Record<NumericField | 'name', string>> = {};
  if (!p.name.trim()) errors.name = 'Give the truck a name';
  for (const key of Object.keys(LIMITS) as NumericField[]) {
    const { min, max, unit, label } = LIMITS[key];
    const v = p[key];
    if (!Number.isFinite(v)) errors[key] = `${label} must be a number`;
    else if (v < min || v > max) errors[key] = `${label} must be between ${min} and ${max}${unit ? ` ${unit}` : ''}`;
    else if (key === 'axleCount' && !Number.isInteger(v)) errors[key] = 'Axles must be a whole number';
  }
  return errors;
}

/** Things about the truck's size that general access does not cover, in plain words. */
export function accessNotes(p: VehicleProfile): string[] {
  const info = typeInfo(p.type);
  const notes: string[] = [];
  if (p.lengthM > info.maxLengthM) {
    notes.push(
      `${p.lengthM} m is longer than a standard ${info.label.toLowerCase()} (${info.maxLengthM} m), so it needs a permit or PBS approval. Routes are checked against the network for its length.`,
    );
  } else if ((p.type === 'rigid' || p.type === 'truck-and-dog' || p.type === 'semi') && p.lengthM > 19) {
    notes.push('Over 19 m needs a permit or PBS approval.');
  }
  if (p.heightM > 4.6) notes.push('Over 4.6 m high needs an over-dimension permit.');
  else if (p.heightM > 4.3) notes.push('Over 4.3 m high may only use approved 4.6 m high routes, which are not checked.');
  if (p.widthM > 2.5) notes.push('Over 2.5 m wide is over-dimension and needs a permit or notice.');
  if (p.massT > 42.5 && (p.type === 'rigid' || p.type === 'truck-and-dog' || p.type === 'semi')) {
    notes.push('Over 42.5 t is above general mass limits for this type.');
  }
  return notes;
}

/**
 * Restricted Access Vehicle (RAV) networks for B-doubles, road trains and
 * over-height vehicles are gazetted by each state and are not in OpenStreetMap.
 */
export function needsRavCheck(p: VehicleProfile): boolean {
  return (
    p.type === 'b-double' ||
    p.type === 'road-train-1' ||
    p.type === 'road-train-2' ||
    p.lengthM > 19 ||
    p.heightM > 4.3 ||
    p.massT > 42.5 ||
    p.widthM > 2.5
  );
}

/** How hard the router avoids minor roads; longer combinations struggle more with tight streets. */
export function lowClassPenalty(p: VehicleProfile): number {
  switch (p.type) {
    case 'rigid':
      return 30;
    case 'b-double':
      return 90;
    case 'road-train-1':
    case 'road-train-2':
      return 150;
    default:
      return 60;
  }
}

export function summarise(p: VehicleProfile): string {
  return `${p.lengthM} m long · ${p.widthM} m wide · ${p.heightM} m high · ${p.massT} t${p.dangerousGoods ? ' · DG' : ''}`;
}
