/**
 * Bridge's API address for this 0.x package: the one place it is named (TBP-918, TBP-1279). Every default in the
 * package reads it; a developer's own `apiBaseUrl` always wins. The old API is at `/legacy` (TBP-1279).
 */
export const PRODUCTION_API_BASE_URL = 'https://api.thebridge.dev/legacy';

/**
 * Where the old API answers on Bridge 2027 (TBP-1279, owner's decision of 10 Dec 2026): `<api>/legacy/...`. This 0.x
 * package calls only the old API's paths, so its address ends in `/legacy`. Bridge 2027's own paths (`/v2`, discovery)
 * stay at the root: auth-core 0.8.1 strips `/legacy` for them.
 */
export const LEGACY_PATH = '/legacy';

/**
 * The old API's address for any API address a developer gives: its root plus `/legacy`, whether or not it already ends
 * in it (`https://api.thebridge.dev` and `https://api.thebridge.dev/legacy` both give `https://api.thebridge.dev/legacy`).
 */
export function legacyApiBase(apiBaseUrl: string): string {
  const trimmed = apiBaseUrl.replace(/\/+$/, '');
  return `${trimmed.endsWith(LEGACY_PATH) ? trimmed.slice(0, -LEGACY_PATH.length) : trimmed}${LEGACY_PATH}`;
}
