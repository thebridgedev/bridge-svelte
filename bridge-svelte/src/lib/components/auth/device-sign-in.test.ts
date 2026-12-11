import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import { parseAuthPage, AUTH_PAGES } from '../../core/routes.js';
import { PLUGIN_LOCALES } from '../../core/messages.js';
import * as bridge from '../../index.js';
import DeviceSignIn from './DeviceSignIn.svelte';

/**
 * "Sign in with your phone" (TBP-1216): `<DeviceSignIn>`, the code view, exported and served at `/auth/phone`; the
 * sign-in form's button and the TV-like opening; the hosted-mode app's opening in `<BridgeAuthRoutes>`.
 */

const files = import.meta.glob('./*.svelte', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const source = (name: string) => files[`./${name}.svelte`] as string;

describe('the code view', () => {
	it('is exported, and is the /auth/phone page', () => {
		expect(bridge.DeviceSignIn).toBe(DeviceSignIn);
		expect(AUTH_PAGES).toContain('phone');
		expect(parseAuthPage('phone')).toBe('phone');
	});

	it('opens getting a code, under its heading (the code is asked for once it is on the screen)', () => {
		const { body } = render(DeviceSignIn, { props: {} });
		expect(body).toContain('data-bridge-device-sign-in="starting"');
		expect(body).toContain('Sign in with your phone');
		expect(body).toContain('Getting a code…');
		expect(body).not.toContain('Use email instead');
		expect(render(DeviceSignIn, { props: { onUseEmail: () => undefined, heading: 'Sign in on the TV' } }).body).toContain('Use email instead');
		expect(render(DeviceSignIn, { props: { heading: 'Sign in on the TV' } }).body).toContain('Sign in on the TV');
	});

	it('starts with auth-core\'s deviceSignIn, shows the code, the QR code drawn here, the address, Copy link, Cancel and waiting', () => {
		const view = source('DeviceSignIn');
		expect(view).toContain('deviceSignIn.start({ name: shownName, page: await codePage() })');
		expect(view).toContain('<QrCode value={started.urlWithCode}');
		expect(view).toContain('data-bridge-device-sign-in-code>{started.code}');
		expect(view).toContain('data-bridge-device-sign-in-address');
		expect(view).toContain('data-bridge-device-sign-in-copy');
		expect(view).toContain('data-bridge-device-sign-in-cancel');
		expect(view).toContain("t('phone.waiting')");
	});

	it('says plainly what went wrong, and "Signed in as …" unless the page goes on by itself', () => {
		const view = source('DeviceSignIn');
		for (const key of ['phone.denied', 'phone.expired', 'phone.off', 'phone.failed', 'phone.signedInAs', 'phone.signedInNote']) expect(view).toContain(`t('${key}'`);
		expect(view).toContain("{#if status === 'signed-in' && !onSignedIn}");
	});

	it('names itself by the browser and computer, and approves on the app\'s own code page unless it signs in on Bridge\'s', () => {
		const view = source('DeviceSignIn');
		expect(view).toContain('name ?? defaultDeviceName(navigator.userAgent');
		expect(view).toContain('signsInOnHostedPage(await getBridge().signIn.options())');
		expect(view).toContain("`${location.origin}${config?.authBase ?? '/auth'}/device`");
	});
});

describe('the sign-in page', () => {
	it('the form shows the button as the app chose, hidden on a phone-sized screen, and opens on the code as firstView says', () => {
		const form = source('SignInForm');
		expect(form).toContain('data-bridge-phone-sign-in');
		expect(form).toContain("t('phone.button')");
		expect(form).toContain("window.matchMedia('(max-width: 40rem)')");
		expect(form).toMatch(/const phoneButton = \$derived\(stepOpen && !phoneSized/);
		expect(form).toContain("firstView(phoneMode, { tvLike, toCodePage: isCodePage(");
		expect(form).toContain("forRequest: config?.signInRequests === true");
		// As the only way there is no "Use email instead".
		expect(form).toContain("onUseEmail={phoneMode === 'only' ? undefined");
	});

	it('/auth/phone opens on the code while it is on, says so when off; a hosted-mode app opens on the code in the app', () => {
		const routes = source('BridgeAuthRoutes');
		expect(routes).toContain("{:else if p === 'phone'}");
		expect(routes).toContain("t('phone.off')");
		expect(routes).toContain('hostedPhoneFirst');
		// Bridge's hosted page signs in for other apps' requests: it never offers it.
		expect(routes).toContain('config?.signInRequests || config?.serverSession ? null : undefined');
	});

	it('has its words in every language', () => {
		const keys = Object.keys(PLUGIN_LOCALES['en'] as object).filter((key) => key.startsWith('phone.'));
		expect(keys.length).toBeGreaterThanOrEqual(20);
		for (const [locale, messages] of Object.entries(PLUGIN_LOCALES)) {
			for (const key of keys) expect((messages as Record<string, string>)[key], `${locale} ${key}`).toBeTruthy();
			expect((messages as Record<string, string>)['phone.intro'], locale).toContain('{address}');
			expect((messages as Record<string, string>)['phone.signedInAs'], locale).toContain('{email}');
			expect((messages as Record<string, string>)['phone.deviceName'], locale).toMatch(/\{browser\}.*\{system\}/);
		}
	});
});
