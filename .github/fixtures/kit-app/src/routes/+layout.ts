// Pages render on the server (SvelteKit's default), so the app runs the server sign-in session (TBP-1318): the hook
// signs people in, and +layout.server.ts passes who is signed in to bridgeBootstrap.
import { bridgeBootstrap } from '@nebulr-group/bridge-svelte';
import { ISSUER } from '../lib/issuer';
import { rules } from '../lib/rules';

export const load = bridgeBootstrap({ issuer: ISSUER, rules });
