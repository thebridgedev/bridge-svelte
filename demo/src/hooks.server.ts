// The app's server checks the token each API call carries, through Bridge.
// BRIDGE_APP_KEY (the app's own key, server-side only) is needed to check tokens and count usage: bridgeHandle refuses
// to start without it. On SvelteKit 3 it must be declared in src/env.ts (scripts/test-kit.sh writes one).
import { env } from '$env/dynamic/private';
import { env as publicEnv } from '$env/dynamic/public';
import type { Handle } from '@sveltejs/kit';
import { bridgeHandle } from '@nebulr-group/bridge-svelte/server';

const issuer = publicEnv.PUBLIC_BRIDGE_ISSUER;

export const handle: Handle = issuer
	? bridgeHandle({ issuer, appKey: env.BRIDGE_APP_KEY })
	: ({ event, resolve }) => resolve(event);
