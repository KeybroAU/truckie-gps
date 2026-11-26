import type { Ref } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';

export type MapCommand =
  | { type: 'route'; coords: [number, number][] | null }
  /** Parts of the route that are off the vehicle's approved network. */
  | { type: 'flags'; lines: [number, number][][] }
  /** Gazetted heavy vehicle conditions along the route. */
  | { type: 'restrictions'; items: { lat: number; lon: number; kind: string }[] }
  | { type: 'fit'; bounds: [[number, number], [number, number]]; padding?: number | Record<'top' | 'bottom' | 'left' | 'right', number> }
  | { type: 'position'; lat: number; lon: number; bearing?: number; follow: boolean; zoom?: number; duration?: number }
  | { type: 'destination'; lat?: number; lon?: number }
  | { type: 'stops'; items: { lat: number; lon: number }[] }
  | { type: 'pois'; items: { id: string; kind: string; name: string; lat: number; lon: number }[] }
  | { type: 'depots'; items: { id: string; label: string; lat: number; lon: number }[] }
  | { type: 'mode'; navigating: boolean }
  | { type: 'center'; lat: number; lon: number; zoom?: number };

export type MapEvent =
  | { type: 'ready' }
  | { type: 'error'; message: string }
  | { type: 'userpan' }
  | { type: 'longpress'; lat: number; lon: number }
  | { type: 'poi'; id: string }
  | { type: 'depot'; id: string };

export type TruckMapHandle = { send: (cmd: MapCommand) => void };

export type TruckMapProps = {
  ref?: Ref<TruckMapHandle>;
  initial: { lat: number; lon: number; zoom: number };
  onEvent: (e: MapEvent) => void;
  style?: StyleProp<ViewStyle>;
};

export function parseMapEvent(raw: unknown): MapEvent | null {
  let data = raw;
  if (typeof data === 'string') {
    try {
      data = JSON.parse(data);
    } catch {
      return null;
    }
  }
  if (!data || typeof data !== 'object' || !(data as { __truckMap?: boolean }).__truckMap) return null;
  return data as MapEvent;
}
