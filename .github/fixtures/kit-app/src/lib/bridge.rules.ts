// The route rules, in one file as the guide "Protecting SvelteKit API routes" keeps them, given to both the browser guard
// (+layout.ts) and the server (hooks.server.ts): bridgeBootstrap and bridgeHandle take the same keys (D1).
export const rules = [
	{ match: '/', public: true },
	{ match: '/server-page', public: true },
	{ match: '/api/health', public: true }
];
