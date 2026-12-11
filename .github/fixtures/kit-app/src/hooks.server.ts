// SvelteKit 2: the server checks tokens with the app key from the environment (consumer-app.sh sets a test one).
// SvelteKit 3 uses hooks.server.kit3.ts and env.kit3.ts instead (the script swaps them in).
import { env } from '$env/dynamic/private';
import { bridgeHandle } from '@nebulr-group/bridge-svelte/server';
import { ISSUER } from './lib/issuer';

export const handle = bridgeHandle({ issuer: ISSUER, appKey: env.BRIDGE_APP_KEY });
