// SvelteKit 2: the server checks tokens with the app key, and runs the server sign-in session with the app's session
// secret (TBP-1318), both from the environment (consumer-app.sh sets test ones). SvelteKit 3 uses hooks.server.kit3.ts
// and env.kit3.ts instead (the script swaps them in).
import { env } from '$env/dynamic/private';
import { bridgeHandle } from '@nebulr-group/bridge-svelte/server';
import { ISSUER } from './lib/issuer';
import { rules } from './lib/rules';

export const handle = bridgeHandle({ issuer: ISSUER, appKey: env.BRIDGE_APP_KEY, session: { secret: env.BRIDGE_SESSION_SECRET ?? '' }, rules });
