// SvelteKit 2, as the README says: `bridgeHandle({ rules, session: true })` reads the issuer from PUBLIC_BRIDGE_ISSUER,
// the app key from BRIDGE_APP_KEY and the session secret from BRIDGE_SESSION_SECRET itself (TBP-1363), and runs the
// server sign-in session (TBP-1318). consumer-app.sh writes the issuer to .env and sets a test key and secret. No
// app.d.ts: the package types locals.bridge. SvelteKit 3 uses hooks.server.kit3.ts and env.kit3.ts instead.
import { bridgeHandle } from '@nebulr-group/bridge-svelte/server';
import { rules } from '$lib/bridge.rules';

export const handle = bridgeHandle({ rules, session: true });
