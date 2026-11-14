import type { IconName } from '@/components/ui';
import type { RestrictionKind } from '@/lib/network';

export const RESTRICTION_ICONS: Record<RestrictionKind, IconName> = {
  access: 'information-outline',
  end: 'map-marker-off-outline',
  turn: 'sign-direction-remove',
  time: 'clock-alert-outline',
  speed: 'speedometer',
};

/** Spoken once when one of these comes up during navigation; the rest are shown only. */
export const SPOKEN_RESTRICTIONS: Partial<Record<RestrictionKind, string>> = {
  time: 'Heavy vehicle time restriction ahead.',
  speed: 'Heavy vehicle speed limit ahead.',
};
