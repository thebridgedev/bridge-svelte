// SvelteKit 3 reads a variable only once the app declares it. Declared as `bridge app setup` writes it: read when the
// app starts, so the build needs no secret.
import { defineEnvVars } from '@sveltejs/kit/env';

export const variables = defineEnvVars({
	BRIDGE_APP_KEY: { schema: (value) => value },
	BRIDGE_SESSION_SECRET: { schema: (value) => value }
});
