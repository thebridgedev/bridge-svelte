// SvelteKit 3: the app key and the session secret from `$app/env/private`, which holds them only because src/env.ts
// declares them (TBP-1288, TBP-1318).
import { BRIDGE_APP_KEY, BRIDGE_SESSION_SECRET } from '$app/env/private';
import { bridgeHandle } from '@nebulr-group/bridge-svelte/server';
import { ISSUER } from './lib/issuer';
import { rules } from './lib/rules';

export const handle = bridgeHandle({ issuer: ISSUER, appKey: BRIDGE_APP_KEY, session: { secret: BRIDGE_SESSION_SECRET ?? '' }, rules });
