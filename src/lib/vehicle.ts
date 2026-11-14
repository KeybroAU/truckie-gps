export type VehicleProfile = {
  presetId: string;
  name: string;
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

export type VehiclePreset = Omit<VehicleProfile, 'avoidTolls' | 'avoidFerries' | 'avoidUnsealed'> & {
  description: string;
  /** Needs a Restricted Access Vehicle network permit or notice. */
  restrictedAccess: boolean;
};

/**
 * Typical Australian general mass limit (GML) combinations. Drivers should
 * enter their own figures; these are starting points, not legal advice.
 */
export const PRESETS: VehiclePreset[] = [
  {
    presetId: 'medium-rigid',
    name: 'Medium rigid',
    description: '2 axles, up to about 12 t',
    heightM: 3.8,
    widthM: 2.5,
    lengthM: 9,
    massT: 12,
    axleLoadT: 7,
    axleCount: 2,
    dangerousGoods: false,
    speedLimitKmh: 100,
    restrictedAccess: false,
  },
  {
    presetId: 'heavy-rigid',
    name: 'Heavy rigid',
    description: '3 axles, 22.5 t GML',
    heightM: 4.3,
    widthM: 2.5,
    lengthM: 12.5,
    massT: 22.5,
    axleLoadT: 9,
    axleCount: 3,
    dangerousGoods: false,
    speedLimitKmh: 100,
    restrictedAccess: false,
  },
  {
    presetId: 'semi',
    name: 'Semi-trailer',
    description: '6 axles, 19 m, 42.5 t GML',
    heightM: 4.3,
    widthM: 2.5,
    lengthM: 19,
    massT: 42.5,
    axleLoadT: 9,
    axleCount: 6,
    dangerousGoods: false,
    speedLimitKmh: 100,
    restrictedAccess: false,
  },
  {
    presetId: 'semi-high',
    name: 'Semi, 4.6 m high',
    description: 'Livestock or car carrier, 19 m',
    heightM: 4.6,
    widthM: 2.5,
    lengthM: 19,
    massT: 42.5,
    axleLoadT: 9,
    axleCount: 6,
    dangerousGoods: false,
    speedLimitKmh: 100,
    restrictedAccess: true,
  },
  {
    presetId: 'b-double',
    name: 'B-double',
    description: '9 axles, 26 m, 62.5 t GML',
    heightM: 4.3,
    widthM: 2.5,
    lengthM: 26,
    massT: 62.5,
    axleLoadT: 9,
    axleCount: 9,
    dangerousGoods: false,
    speedLimitKmh: 100,
    restrictedAccess: true,
  },
  {
    presetId: 'road-train-1',
    name: 'Road train, type 1',
    description: 'A-double, 36.5 m, 79 t GML',
    heightM: 4.3,
    widthM: 2.5,
    lengthM: 36.5,
    massT: 79,
    axleLoadT: 9,
    axleCount: 11,
    dangerousGoods: false,
    speedLimitKmh: 100,
    restrictedAccess: true,
  },
  {
    presetId: 'road-train-2',
    name: 'Road train, type 2',
    description: 'Triple, 53.5 m, 115.5 t GML',
    heightM: 4.3,
    widthM: 2.5,
    lengthM: 53.5,
    massT: 115.5,
    axleLoadT: 9,
    axleCount: 16,
    dangerousGoods: false,
    speedLimitKmh: 100,
    restrictedAccess: true,
  },
];

export function profileFromPreset(preset: VehiclePreset, current?: VehicleProfile): VehicleProfile {
  const { description: _d, restrictedAccess: _r, ...rest } = preset;
  return {
    ...rest,
    avoidTolls: current?.avoidTolls ?? false,
    avoidFerries: current?.avoidFerries ?? true,
    avoidUnsealed: current?.avoidUnsealed ?? true,
  };
}

export const DEFAULT_PROFILE: VehicleProfile = profileFromPreset(PRESETS[2]);

export type FieldLimits = { min: number; max: number; unit: string; label: string };

export const LIMITS: Record<
  'heightM' | 'widthM' | 'lengthM' | 'massT' | 'axleLoadT' | 'axleCount' | 'speedLimitKmh',
  FieldLimits
> = {
  heightM: { min: 2, max: 6, unit: 'm', label: 'Height' },
  widthM: { min: 1.8, max: 5, unit: 'm', label: 'Width' },
  lengthM: { min: 5, max: 60, unit: 'm', label: 'Length' },
  massT: { min: 4.5, max: 200, unit: 't', label: 'Gross mass' },
  axleLoadT: { min: 1, max: 20, unit: 't', label: 'Heaviest axle' },
  axleCount: { min: 2, max: 30, unit: '', label: 'Axles' },
  speedLimitKmh: { min: 40, max: 110, unit: 'km/h', label: 'Truck speed limit' },
};

export type NumericField = keyof typeof LIMITS;

export function validateProfile(p: VehicleProfile): Partial<Record<NumericField, string>> {
  const errors: Partial<Record<NumericField, string>> = {};
  for (const key of Object.keys(LIMITS) as NumericField[]) {
    const { min, max, unit, label } = LIMITS[key];
    const v = p[key];
    if (!Number.isFinite(v)) errors[key] = `${label} must be a number`;
    else if (v < min || v > max) errors[key] = `${label} must be between ${min} and ${max}${unit ? ` ${unit}` : ''}`;
    else if (key === 'axleCount' && !Number.isInteger(v)) errors[key] = 'Axles must be a whole number';
  }
  return errors;
}

/**
 * Restricted Access Vehicle (RAV) networks for B-doubles, road trains and
 * over-height vehicles are gazetted by each state and are not in OpenStreetMap,
 * so the route cannot be checked against them.
 */
export function needsRavCheck(p: VehicleProfile): boolean {
  return p.lengthM > 19 || p.heightM > 4.3 || p.massT > 42.5 || p.widthM > 2.5;
}

export function summarise(p: VehicleProfile): string {
  return `${p.heightM} m high · ${p.lengthM} m long · ${p.massT} t${p.dangerousGoods ? ' · DG' : ''}`;
}
