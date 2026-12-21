// SvelteKit 3, as the README says: the issuer from `$app/env/public`, the app key and the session secret from
// `$app/env/private`, which hold them only because src/env.ts declares them (TBP-1288, TBP-1318).
import { BRIDGE_APP_KEY, BRIDGE_SESSION_SECRET } from '$app/env/private';
import { PUBLIC_BRIDGE_ISSUER } from '$app/env/public';
import { bridgeHandle } from '@nebulr-group/bridge-svelte/server';
import { rules } from './lib/rules';

export const handle = bridgeHandle({ issuer: PUBLIC_BRIDGE_ISSUER, appKey: BRIDGE_APP_KEY, session: { secret: [BRIDGE_SESSION_SECRET ?? ''] }, rules });
