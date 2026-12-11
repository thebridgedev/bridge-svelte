// The route rules, shared by the browser guard (+layout.ts) and, in server session mode, the server (hooks.server.ts):
// the same keys and first-match order in both (D1).
import type { RouteRule } from '@nebulr-group/bridge-svelte';

export const rules: RouteRule[] = [
	{ match: '/', public: true },
	{ match: '/custom/*', public: true },
	{ match: '/framed/*', public: true },
	{ match: '/headless', public: true },
	// A page only some people see: the flag rule says who.
	{ match: '/reports', featureFlag: 'reports', redirectTo: '/' }
];
