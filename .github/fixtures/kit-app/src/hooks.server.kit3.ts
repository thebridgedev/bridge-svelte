// SvelteKit 3, as the README says (no $lib on 3: #lib/bridge.rules.js): `bridgeHandle({ rules, session: true })` reads
// the issuer, the app key and the session secret itself (TBP-1363), which SvelteKit 3 holds only because src/env.ts
// declares them.
import { bridgeHandle } from '@nebulr-group/bridge-svelte/server';
import { rules } from '#lib/bridge.rules.js';

export const handle = bridgeHandle({ rules, session: true });
