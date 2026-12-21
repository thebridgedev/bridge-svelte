// SvelteKit 3, as the README says (no $lib on 3: #lib/bridge.rules.js): `bridgeHandle({ rules })` reads the issuer and the app key itself (TBP-1363), which
// SvelteKit 3 holds only because src/env.ts declares them; the session secret comes from `$app/env/private` (TBP-1318).
import { BRIDGE_SESSION_SECRET } from '$app/env/private';
import { bridgeHandle } from '@nebulr-group/bridge-svelte/server';
import { rules } from '#lib/bridge.rules.js';

export const handle = bridgeHandle({ rules, session: { secret: [BRIDGE_SESSION_SECRET ?? ''] } });
