import type { NetworkData } from './network.ts';

/**
 * Downloadable state networks. A scheduled job in the app's GitHub repository rebuilds
 * them from the state road agencies every 4 hours and commits to the `data` branch
 * only when something changed; the app checks that branch at most every 4 hours.
 */
export const MAP_DATA_URL = 'https://raw.githubusercontent.com/KeybroAU/truckie-gps/data/';
export const CHECK_EVERY_MS = 4 * 60 * 60 * 1000;
/** A failed check is retried sooner than a successful one. */
export const RETRY_AFTER_MS = 30 * 60 * 1000;
const MAX_BYTES = 20_000_000;

export type DatasetInfo = {
  id: string;
  region: string;
  name: string;
  file: string;
  sha256: string;
  bytes: number;
};

export type Manifest = { schema: number; datasets: DatasetInfo[] };

export type InstalledDataset = DatasetInfo & { installedAt: number };

export function parseManifest(raw: unknown): Manifest {
  const m = raw as Partial<Manifest> | null;
  if (!m || m.schema !== 1 || !Array.isArray(m.datasets)) throw new Error('Unrecognised map data manifest');
  const datasets = m.datasets.filter(
    (d): d is DatasetInfo =>
      !!d &&
      typeof d.id === 'string' &&
      /^[a-z0-9-]+$/.test(d.id) &&
      typeof d.region === 'string' &&
      typeof d.name === 'string' &&
      typeof d.file === 'string' &&
      /^[a-z0-9/-]+\.json$/.test(d.file) &&
      typeof d.sha256 === 'string' &&
      /^[0-9a-f]{64}$/.test(d.sha256) &&
      typeof d.bytes === 'number' &&
      d.bytes > 0 &&
      d.bytes <= MAX_BYTES,
  );
  return { schema: 1, datasets };
}

export function isNetworkData(raw: unknown): raw is NetworkData {
  const d = raw as Partial<NetworkData> | null;
  return (
    !!d &&
    typeof d.name === 'string' &&
    typeof d.region === 'string' &&
    !!d.segments &&
    typeof d.segments === 'object' &&
    Object.values(d.segments).every((v) => Array.isArray(v)) &&
    Array.isArray(d.area) &&
    d.area.length > 0
  );
}

export function checkDue(lastCheckAt: number | null, lastOk: boolean, now: number): boolean {
  if (lastCheckAt === null) return true;
  return now - lastCheckAt >= (lastOk ? CHECK_EVERY_MS : RETRY_AFTER_MS);
}

/** Datasets to download because they are new or changed, and installed ones the manifest dropped. */
export function planUpdate(manifest: Manifest, installed: Record<string, InstalledDataset>) {
  const download = manifest.datasets.filter((d) => installed[d.id]?.sha256 !== d.sha256);
  const ids = new Set(manifest.datasets.map((d) => d.id));
  const remove = Object.keys(installed).filter((id) => !ids.has(id));
  return { download, remove };
}

export const ALL_REGIONS = ['NSW', 'VIC', 'QLD', 'SA', 'WA', 'TAS', 'NT', 'ACT'];

/** "QLD, WA and TAS". */
export function joinRegions(regions: string[]): string {
  return regions.length > 1 ? `${regions.slice(0, -1).join(', ')} and ${regions[regions.length - 1]}` : (regions[0] ?? '');
}
