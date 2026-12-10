/**
 * Bridge's API address for this 0.x package: the one place it is named (TBP-918, TBP-1279). Every default in the
 * package reads it; a developer's own `apiBaseUrl` always wins. When the old API moves to `/legacy`, this line changes.
 */
export const PRODUCTION_API_BASE_URL = 'https://api.thebridge.dev';
