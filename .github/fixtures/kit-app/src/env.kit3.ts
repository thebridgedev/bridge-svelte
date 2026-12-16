// SvelteKit 3 reads a variable only once the app declares it. Declared as the README (and `bridge app setup`) writes it:
// the issuer is public; the key and the session secret are read when the app starts, so the build needs no secret.
import { defineEnvVars } from '@sveltejs/kit/env';

export const variables = defineEnvVars({
	PUBLIC_BRIDGE_ISSUER: { public: true },
	BRIDGE_APP_KEY: { schema: (value) => value },
	BRIDGE_SESSION_SECRET: { schema: (value) => value }
});
