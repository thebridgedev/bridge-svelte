import { bridgeBootstrap } from '@nebulr-group/bridge-svelte';
import { env } from '$env/dynamic/public';
import { rules } from '$lib/rules';

// PUBLIC_DEMO_SESSION=true renders pages on the server with the server sign-in session (hooks.server.ts gives
// bridgeHandle the session secret); otherwise the page holds the session itself and renders in the browser.
export const ssr = env.PUBLIC_DEMO_SESSION === 'true';

// The issuer comes from PUBLIC_BRIDGE_ISSUER, so the same build runs against
// a local Bridge or stage.
export const load = bridgeBootstrap({
	rules,
	// Bridge's own sign-in page turns this on to sign people in for the CLI.
	handoff: { loopback: true, program: 'the Bridge CLI' },
	// PUBLIC_DEMO_STORAGE=memory keeps the session in the page's memory only: nothing in the browser's storage.
	storage: env.PUBLIC_DEMO_STORAGE === 'memory' ? 'memory' : 'local',
	// PUBLIC_DEMO_HOSTED=true signs people in on the page Bridge hosts for the app, and back at /auth/callback.
	...(env.PUBLIC_DEMO_HOSTED === 'true' ? { hosted: {} } : {}),
	// The page asks the server for its tokens where hooks.server.ts put the session routes.
	...(env.PUBLIC_DEMO_SESSION_BASE ? { serverSession: env.PUBLIC_DEMO_SESSION_BASE } : {})
});
