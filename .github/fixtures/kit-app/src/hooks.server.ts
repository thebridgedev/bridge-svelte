// SvelteKit 2, as the README says: `bridgeHandle({ rules })` reads the issuer from PUBLIC_BRIDGE_ISSUER and the app key
// from BRIDGE_APP_KEY itself (TBP-1363), and runs the server sign-in session with the app's session secret (TBP-1318).
// consumer-app.sh writes the issuer to .env and sets a test key and secret. No app.d.ts: the package types
// locals.bridge. SvelteKit 3 uses hooks.server.kit3.ts and env.kit3.ts instead (the script swaps them in).
import { env } from '$env/dynamic/private';
import { bridgeHandle } from '@nebulr-group/bridge-svelte/server';
import { rules } from '$lib/bridge.rules';

export const handle = bridgeHandle({ rules, session: { secret: [env.BRIDGE_SESSION_SECRET ?? ''] } });
