// A visual harness for the sign-in buttons (TBP-1284): the real SignInForm and SignUpForm in preview mode (no Bridge
// needed), on the hosted page's light and dark card, for screenshots against the approved mockup. Not part of the package.
//   bunx vite --config visual/vite.config.ts      then  /?scheme=light|dark&form=sign-in|sign-up
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const stub = (file: string) => fileURLToPath(new URL(`../test-stubs/${file}`, import.meta.url));

export default defineConfig({
	root: fileURLToPath(new URL('.', import.meta.url)),
	plugins: [svelte()],
	resolve: {
		alias: {
			'$app/navigation': stub('app-navigation.ts'),
			'$app/state': stub('app-state.ts'),
			'$env/dynamic/public': stub('env-public.ts')
		}
	},
	server: { port: 5199, strictPort: true }
});
