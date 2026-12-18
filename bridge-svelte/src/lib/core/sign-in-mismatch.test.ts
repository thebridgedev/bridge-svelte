import { afterEach, describe, expect, it } from 'vitest';
import { signsInOnHostedPage } from '@nebulr-group/bridge-auth-core';
import { translator } from './i18n.js';
import { PLUGIN_LOCALES } from './messages.js';
import { inDevelopment, mismatchBlocks, mismatchOf, mismatchText, resetMismatchWarnings, warnMismatch } from './sign-in-mismatch.js';

// TBP-1354: the app's "Users sign in" setting and the code disagree. The developer sees which setting to change; people
// signing in to a live app see only that sign-in isn't set up yet; nobody is sent anywhere else.

const HOSTED = 'https://auth.bridge.test/sign-in/app-1/';
const inApp = { location: 'app', main: 'https://acme-demo.com', path: '/auth/login', emailLinks: 'app', url: 'https://acme-demo.com/auth/login', signedOutUrl: 'https://acme-demo.com/auth/login' } as const;
const onHosted = { location: 'hosted', main: 'https://acme-demo.com', path: '/auth/login', emailLinks: 'hosted', url: HOSTED, signedOutUrl: HOSTED } as const;
const pageOff = { page: false, programs: true, start: null } as const;
const pageOn = { page: true, programs: true, start: HOSTED } as const;

const t = translator();
const CASE_1 = "This app is set to sign people in on Bridge's hosted page, but that page is off for it, and this project shows the sign-in pages in the app. Change Your app → Users sign in → In your app.";
const CASE_2 = "This app is set to sign people in on your own pages, but this project sends them to Bridge's hosted page. Change Your app → Users sign in → On Bridge's pages, or remove `hosted` from the code.";

afterEach(() => resetMismatchWarnings());

describe('case 1: set to Bridge\'s pages, the hosted page off, the code shows the pages in the app', () => {
	const options = { signIn: onHosted, hosted: pageOff };

	it('is found from the options, and only without `hosted` in the code', () => {
		expect(mismatchOf(options, undefined)).toBe('hosted-page-off');
		expect(mismatchOf({ signIn: onHosted, hosted: pageOn }, undefined)).toBeNull();
		// An older Bridge that does not say whether the page is on: unknown, no message, as before.
		expect(mismatchOf({ signIn: onHosted }, undefined)).toBeNull();
		// Whatever the code says: with `hosted` too, the hand-over cannot work.
		expect(mismatchOf(options, {})).toBe('hosted-page-off');
	});

	it('development: the page shows the developer\'s message instead of handing over', () => {
		expect(mismatchBlocks('hosted-page-off', true, true)).toBe(true);
		expect(mismatchText('hosted-page-off', t, true)).toBe(CASE_1);
	});

	it('production: the page shows only that sign-in isn\'t set up yet, and warns', () => {
		expect(mismatchBlocks('hosted-page-off', true, false)).toBe(true);
		expect(mismatchText('hosted-page-off', t, false)).toBe("Sign-in isn't set up yet.");
		const said: string[] = [];
		warnMismatch('hosted-page-off', (m) => said.push(m));
		expect(said).toEqual([`[bridge] ${CASE_1}`]);
	});

	it('a page that hands over to nothing goes on as before', () => {
		expect(mismatchBlocks('hosted-page-off', false, true)).toBe(false);
		expect(mismatchBlocks('hosted-page-off', false, false)).toBe(false);
	});

	it('changes no routing: the setting still answers "the hosted page"', () => {
		expect(signsInOnHostedPage(options as never)).toBe(true);
	});
});

describe('case 2: set to the app\'s own pages, the code passes `hosted`', () => {
	const options = { signIn: inApp, hosted: pageOff };

	it('is found from the options and the code\'s `hosted` option', () => {
		expect(mismatchOf(options, {})).toBe('code-uses-hosted');
		expect(mismatchOf(options, { redirectUri: 'https://acme-demo.com/auth/callback' })).toBe('code-uses-hosted');
		expect(mismatchOf(options, undefined)).toBeNull();
		// An app from before the setting keeps what its code says.
		expect(mismatchOf({ hosted: pageOff }, {})).toBeNull();
	});

	it('development: the sign-in page shows the developer\'s message instead of handing over', () => {
		expect(mismatchBlocks('code-uses-hosted', true, true)).toBe(true);
		expect(mismatchText('code-uses-hosted', t, true)).toBe(CASE_2);
	});

	it('production: the page hands over exactly as before, and warns once', () => {
		expect(mismatchBlocks('code-uses-hosted', true, false)).toBe(false);
		const said: string[] = [];
		warnMismatch('code-uses-hosted', (m) => said.push(m));
		warnMismatch('code-uses-hosted', (m) => said.push(m));
		expect(said).toEqual([`[bridge] ${CASE_2}`]);
	});

	it('changes no routing', () => {
		expect(signsInOnHostedPage(options as never)).toBe(false);
	});
});

describe('the console warning', () => {
	it('is given once per page load, in every mode, in English', () => {
		const said: string[] = [];
		warnMismatch('hosted-page-off', (m) => said.push(m));
		warnMismatch('hosted-page-off', (m) => said.push(m));
		warnMismatch('code-uses-hosted', (m) => said.push(m));
		expect(said).toEqual([`[bridge] ${CASE_1}`, `[bridge] ${CASE_2}`]);
	});
});

describe('development mode', () => {
	it('is Vite\'s own flag: on under the test runner', () => {
		expect(inDevelopment()).toBe(import.meta.env.DEV === true);
	});
});

describe('every language has the three messages', () => {
	it('in all twelve locales', () => {
		for (const [locale, messages] of Object.entries(PLUGIN_LOCALES)) {
			for (const key of ['login.notSetUp', 'login.mismatch.hostedPageOff', 'login.mismatch.codeUsesHosted'] as const) {
				expect(messages[key], `${locale} ${key}`).toBeTruthy();
			}
			expect(messages['login.mismatch.codeUsesHosted']).toContain('`hosted`');
		}
	});
});

const routes = (import.meta.glob('../components/auth/BridgeAuthRoutes.svelte', { query: '?raw', import: 'default', eager: true }) as Record<string, string>)['../components/auth/BridgeAuthRoutes.svelte'] as string;

describe('the sign-in page shows it', () => {
	it('before any hand-over to Bridge\'s page, never on a page that signs in for other apps', () => {
		const notice = routes.indexOf('data-bridge-sign-in-mismatch');
		expect(notice).toBeGreaterThan(-1);
		expect(routes).toContain('mismatchBlocks(');
		expect(notice).toBeLessThan(routes.indexOf('<HostedSignIn'));
		expect(routes).toContain('const checksSetting = !config?.signInRequests;');
		expect(routes).toContain('mismatch = mismatchOf(found, config?.hosted);');
		expect(routes).toContain('warnMismatch(mismatch)');
	});
});
