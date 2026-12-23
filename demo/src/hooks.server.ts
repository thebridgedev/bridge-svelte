// The app's server checks the token each API call carries, through Bridge, and applies the same route rules as the
// pages to every API route and form action (and, in session mode, to pages and server loads).
// BRIDGE_APP_KEY (the app's own key, server-side only) is needed to check tokens and count usage: bridgeHandle refuses
// to start without it. On SvelteKit 3 it must be declared in src/env.ts (scripts/test-kit.sh writes one).
//
// With PUBLIC_DEMO_SESSION=true the demo renders pages on the server and runs the server sign-in session: the server
// signs people in itself and keeps the session in cookies the page cannot read. BRIDGE_SESSION_SECRET is the app's own
// secret that seals them (at least 32 characters, separate from the app key); without it bridgeHandle refuses to start.
import { env } from '$env/dynamic/private';
import { env as publicEnv } from '$env/dynamic/public';
import type { Handle } from '@sveltejs/kit';
import { bridgeHandle } from '@nebulr-group/bridge-svelte/server';
import { rules } from '$lib/rules';

const issuer = publicEnv.PUBLIC_BRIDGE_ISSUER;
// PUBLIC_DEMO_SESSION_BASE moves the session routes (default /auth/session), for an app whose registered return is
// another path (/auth makes it /auth/callback).
const base = publicEnv.PUBLIC_DEMO_SESSION_BASE;
const session =
	publicEnv.PUBLIC_DEMO_SESSION === 'true' ? { secret: env.BRIDGE_SESSION_SECRET ?? '', ...(base ? { base } : {}) } : undefined;

// In browser mode (no session) the demo is a front end with an API: its root +layout.server.ts serves session mode only
// and returns nothing then, so its data requests are left alone. A real front-end-only app has no server loads; one
// with server code runs the session (TBP-1363).
const browserModeLoad = (event: { isDataRequest?: boolean }) => event.isDataRequest === true;

export const handle: Handle = issuer
	? bridgeHandle({ issuer, appKey: env.BRIDGE_APP_KEY, rules, ...(session === undefined ? { skip: browserModeLoad } : { session }) })
	: ({ event, resolve }) => resolve(event);
