// The route rules, shared by the browser guard (+layout.ts) and the server (hooks.server.ts), as bridgeBootstrap and
// bridgeHandle take the same keys (D1).
export const rules = [
	{ match: '/', public: true },
	{ match: '/server-page', public: true }
];
