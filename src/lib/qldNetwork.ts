import { buildNetwork, type Network, type NetworkData } from './network.ts';

let cached: Network | null = null;

/** Built on first use; the bundled data is about 1 MB. */
export function getQldNetwork(): Network {
  if (!cached) {
    // A require keeps TypeScript from inferring a type for the whole file.
    const data = require('../data/qld-hv-network.json') as NetworkData;
    cached = buildNetwork(data);
  }
  return cached;
}
