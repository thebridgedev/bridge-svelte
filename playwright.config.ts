import { defineConfig, devices } from '@playwright/test';

/**
 * The demo's Playwright suite.
 *
 * By default it starts a local issuer (auth-core's fake issuer over HTTP,
 * e2e/harness/fake-issuer.ts) and the demo pointed at it. Point it at a real
 * issuer, a local bridge-server or stage, with:
 *
 *   E2E_ISSUER=https://…/identity-access/apps/<app id>   the issuer the demo uses
 *   E2E_BASE_URL=http://localhost:3001                    a demo already running (else one is started)
 *   E2E_MEMORY_BASE_URL=http://localhost:3002             the demo with PUBLIC_DEMO_STORAGE=memory (else one is started)
 *
 * Tests run one at a time: the local issuer's flags and plans are shared by
 * every test, and each test starts from a reset.
 */
const FAKE_PORT = Number(process.env.FAKE_ISSUER_PORT ?? 4400);
const external = process.env.E2E_ISSUER;
const issuer = external ?? `http://localhost:${FAKE_PORT}/identity-access/apps/app-demo`;
const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:3001';
// The same demo with `storage: 'memory'`, for the specs under tests/memory.
const memoryURL = process.env.E2E_MEMORY_BASE_URL ?? 'http://localhost:3002';

process.env.E2E_ISSUER_RESOLVED = issuer;
process.env.E2E_FAKE_CONTROL = external ? '' : `http://localhost:${FAKE_PORT}/__test`;

export default defineConfig({
	testDir: './e2e/playwright/tests',
	timeout: 60_000,
	expect: { timeout: 10_000 },
	fullyParallel: false,
	workers: 1,
	retries: 0,
	forbidOnly: !!process.env.CI,
	reporter: [['list'], ['html', { outputFolder: 'test-reports/playwright-report', open: 'never' }]],
	use: {
		baseURL,
		trace: 'retain-on-failure',
		screenshot: 'only-on-failure',
	},
	projects: [
		{ name: 'chromium', use: { ...devices['Desktop Chrome'] }, testIgnore: /\/memory\// },
		// Safari's engine and Firefox: every spec but the memory-storage ones (Chromium covers those) and passkey ceremonies,
		// which need Chromium's virtual authenticator.
		{ name: 'webkit', use: { ...devices['Desktop Safari'] }, testIgnore: /\/memory\// },
		{ name: 'firefox', use: { ...devices['Desktop Firefox'] }, testIgnore: /\/memory\// },
		{ name: 'memory', use: { ...devices['Desktop Chrome'], baseURL: memoryURL }, testMatch: /\/memory\/.*\.spec\.ts$/ },
		// Safari and Firefox (TBP-59): the passkey screens and the sign-in methods next to them. Their ceremonies cannot be
		// driven headless (Chromium's virtual authenticator is the only one), so passkeys.spec.ts plays the browser's answer.
		{ name: 'webkit', use: { ...devices['Desktop Safari'] }, testMatch: /\/auth\/(passkeys|passkey-offer|sign-in|sign-out|password)\.spec\.ts$/ },
		{ name: 'firefox', use: { ...devices['Desktop Firefox'] }, testMatch: /\/auth\/(passkeys|passkey-offer|sign-in|sign-out|password)\.spec\.ts$/ },
	],
	webServer: [
		...(external
			? []
			: [
					{
						command: 'bun e2e/harness/fake-issuer.ts',
						url: `http://localhost:${FAKE_PORT}/identity-access/apps/app-demo/.well-known/openid-configuration`,
						reuseExistingServer: true,
						timeout: 30_000,
					},
				]),
		...(process.env.E2E_BASE_URL
			? []
			: [
					{
						command: 'bun run dev',
						cwd: 'demo',
						url: baseURL,
						// The local issuer serves no revocation list; any key lets bridgeHandle start (TBP-1288).
						env: { PUBLIC_BRIDGE_ISSUER: issuer, BRIDGE_APP_KEY: process.env.BRIDGE_APP_KEY ?? 'local-e2e-app-key' },
						reuseExistingServer: true,
						timeout: 120_000,
					},
				]),
		...(process.env.E2E_MEMORY_BASE_URL
			? []
			: [
					{
						command: 'bun run dev -- --port 3002',
						cwd: 'demo',
						url: memoryURL,
						env: { PUBLIC_BRIDGE_ISSUER: issuer, PUBLIC_DEMO_STORAGE: 'memory', BRIDGE_APP_KEY: process.env.BRIDGE_APP_KEY ?? 'local-e2e-app-key' },
						reuseExistingServer: true,
						timeout: 120_000,
					},
				]),
	],
});
