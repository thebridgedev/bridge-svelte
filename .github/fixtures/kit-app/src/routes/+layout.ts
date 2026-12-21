// As the README says, with SvelteKit's default `ssr` (no `ssr = false`): the app runs the server sign-in session
// (TBP-1318), and +layout.server.ts passes who is signed in. The issuer comes from PUBLIC_BRIDGE_ISSUER in .env.
import { bridgeBootstrap } from '@nebulr-group/bridge-svelte';
import { rules } from '../lib/bridge.rules';

export const load = bridgeBootstrap({ rules });
