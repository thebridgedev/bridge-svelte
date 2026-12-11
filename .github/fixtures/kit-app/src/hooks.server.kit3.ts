// SvelteKit 3: the app key from `$app/env/private`, which holds it only because src/env.ts declares it (TBP-1288).
import { BRIDGE_APP_KEY } from '$app/env/private';
import { bridgeHandle } from '@nebulr-group/bridge-svelte/server';
import { ISSUER } from './lib/issuer';

export const handle = bridgeHandle({ issuer: ISSUER, appKey: BRIDGE_APP_KEY });
