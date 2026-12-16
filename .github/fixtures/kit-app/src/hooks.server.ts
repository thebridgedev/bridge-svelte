// SvelteKit 2, as the README's "On your server" and "Pages rendered on the server" say: the server checks tokens with the
// app key and runs the server sign-in session with the app's session secret (TBP-1318), all from the environment
// (consumer-app.sh writes the issuer to .env and sets a test key and secret). SvelteKit 3 uses hooks.server.kit3.ts and
// env.kit3.ts instead (the script swaps them in).
import { env } from '$env/dynamic/private';
import { env as pub } from '$env/dynamic/public';
import { bridgeHandle } from '@nebulr-group/bridge-svelte/server';
import { rules } from './lib/rules';

export const handle = bridgeHandle({ issuer: pub.PUBLIC_BRIDGE_ISSUER, appKey: env.BRIDGE_APP_KEY, session: { secret: [env.BRIDGE_SESSION_SECRET ?? ''] }, rules });
