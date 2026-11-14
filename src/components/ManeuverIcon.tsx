import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import type { ComponentProps } from 'react';

type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];

/** Valhalla maneuver type numbers to arrow icons. Australia drives on the left, so roundabouts turn clockwise. */
const ICONS: Record<number, IconName> = {
  1: 'arrow-up',
  2: 'arrow-top-right',
  3: 'arrow-top-left',
  4: 'flag-checkered',
  5: 'flag-checkered',
  6: 'flag-checkered',
  7: 'arrow-up',
  8: 'arrow-up',
  9: 'arrow-top-right',
  10: 'arrow-right',
  11: 'arrow-bottom-right',
  12: 'arrow-u-right-top',
  13: 'arrow-u-left-top',
  14: 'arrow-bottom-left',
  15: 'arrow-left',
  16: 'arrow-top-left',
  17: 'arrow-up',
  18: 'arrow-top-right',
  19: 'arrow-top-left',
  20: 'arrow-top-right',
  21: 'arrow-top-left',
  22: 'arrow-up',
  23: 'arrow-top-right',
  24: 'arrow-top-left',
  25: 'call-merge',
  26: 'rotate-right',
  27: 'rotate-right',
  28: 'ferry',
  29: 'ferry',
  37: 'call-merge',
  38: 'call-merge',
};

export default function ManeuverIcon({ type, size, color }: { type: number; size: number; color: string }) {
  return <MaterialCommunityIcons name={ICONS[type] ?? 'arrow-up'} size={size} color={color} />;
}
