import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';

// SvelteKit 3: the settings svelte.config.js held on SvelteKit 2 go to the sveltekit() plugin.
export default defineConfig({
	plugins: [sveltekit({ preprocess: vitePreprocess(), adapter: adapter({ fallback: 'index.html' }) })],
	preview: { host: '127.0.0.1', port: Number(process.env.APP_PORT ?? 4173), strictPort: true }
});
