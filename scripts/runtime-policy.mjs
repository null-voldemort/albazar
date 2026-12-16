/**
 * Only patched Node.js LTS lines accepted by the production release policy.
 * Update these floors after checking the official Node.js security-release page.
 */
export const SUPPORTED_NODE_LTS_FLOORS = Object.freeze({
  22: Object.freeze([24, 0]),
  24: Object.freeze([24, 0]),
  26: Object.freeze([15, 0]),
});

export function isSupportedProductionNodeVersion(version) {
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) return false;
  const [major, minor, patch] = version.split('.').map(Number);
  const floor = SUPPORTED_NODE_LTS_FLOORS[major];
  if (!floor) return false;
  return minor > floor[0] || (minor === floor[0] && patch >= floor[1]);
}
