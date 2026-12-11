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
// The same demo with pages rendered on the server and the server sign-in session (TBP-1318), against the local session
// Bridge (e2e/harness/session-bridge.ts), for the specs under tests/session; and once more in hosted mode.
const SESSION_BRIDGE_PORT = Number(process.env.SESSION_BRIDGE_PORT ?? 4401);
const sessionIssuer = `http://localhost:${SESSION_BRIDGE_PORT}/identity-access/apps/app-acme`;
const sessionURL = process.env.E2E_SESSION_BASE_URL ?? 'http://localhost:3003';
const sessionHostedURL = process.env.E2E_SESSION_HOSTED_URL ?? 'http://localhost:3004';
// A second app server for the later groups: the server allows 10 sign-in starts a minute per address, counted in each
// server, and every test signs in from the same address.
const sessionSecondURL = process.env.E2E_SESSION_SECOND_URL ?? 'http://localhost:3005';
process.env.SESSION_BRIDGE_URL = `http://localhost:${SESSION_BRIDGE_PORT}`;
// A secret for this machine's test runs only: the session stand-in issues throwaway tokens.
const sessionEnv = { PUBLIC_BRIDGE_ISSUER: sessionIssuer, PUBLIC_DEMO_SESSION: 'true', BRIDGE_APP_KEY: 'app-key-1', BRIDGE_SESSION_SECRET: 'local-e2e-session-secret-not-for-production' };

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
		{ name: 'chromium', use: { ...devices['Desktop Chrome'] }, testIgnore: /\/(memory|session)\// },
		// Safari's engine and Firefox: every spec but the memory-storage ones (Chromium covers those) and passkey ceremonies,
		// which need Chromium's virtual authenticator.
		{ name: 'webkit', use: { ...devices['Desktop Safari'] }, testIgnore: /\/(memory|session)\// },
		{ name: 'firefox', use: { ...devices['Desktop Firefox'] }, testIgnore: /\/(memory|session)\// },
		{ name: 'memory', use: { ...devices['Desktop Chrome'], baseURL: memoryURL }, testMatch: /\/memory\/.*\.spec\.ts$/ },
		// The server sign-in session (TBP-1318): Chromium, against the local session Bridge.
		{ name: 'session', use: { ...devices['Desktop Chrome'], baseURL: sessionURL }, testMatch: /\/session\/.*\.spec\.ts$/ },
		// Safari and Firefox (TBP-59): the passkey screens and the sign-in methods next to them. Their ceremonies cannot be
		// driven headless (Chromium's virtual authenticator is the only one), so passkeys.spec.ts plays the browser's answer.
		{ name: 'webkit', use: { ...devices['Desktop Safari'] }, testMatch: /\/auth\/(passkeys|passkey-offer|sign-in|sign-out|password)\.spec\.ts$/ },
		{ name: 'firefox', use: { ...devices['Desktop Firefox'] }, testMatch: /\/auth\/(passkeys|passkey-offer|sign-in|sign-out|password)\.spec\.ts$/ },
	],
	webServer: [
		...(process.env.E2E_SESSION_BASE_URL
			? []
			: [
					{
						command: 'bun e2e/harness/session-bridge.ts',
						url: `${sessionIssuer}/.well-known/openid-configuration`,
						env: { SESSION_BRIDGE_PORT: String(SESSION_BRIDGE_PORT), SESSION_APP_URL: sessionURL, SESSION_SECOND_APP_URL: sessionSecondURL },
						reuseExistingServer: true,
						timeout: 30_000,
					},
					{ command: 'bun run dev -- --port 3003 --strictPort', cwd: 'demo', url: sessionURL, env: sessionEnv, reuseExistingServer: true, timeout: 120_000 },
					{ command: 'bun run dev -- --port 3005 --strictPort', cwd: 'demo', url: sessionSecondURL, env: sessionEnv, reuseExistingServer: true, timeout: 120_000 },
					{ command: 'bun run dev -- --port 3004 --strictPort', cwd: 'demo', url: sessionHostedURL, env: { ...sessionEnv, PUBLIC_DEMO_HOSTED: 'true' }, reuseExistingServer: true, timeout: 120_000 },
				]),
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
