import { defineConfig, devices } from '@playwright/test';

// The smoke test of the app from the packed package (TBP-741): Chromium, against the started app.
export default defineConfig({
	testDir: '.',
	testMatch: /\.spec\.ts$/,
	timeout: 60_000,
	expect: { timeout: 10_000 },
	retries: 0,
	reporter: process.env.CI ? [['list'], ['github']] : 'list',
	use: { baseURL: process.env.APP_URL ?? 'http://127.0.0.1:4173', actionTimeout: 10_000, ...devices['Desktop Chrome'] }
});
