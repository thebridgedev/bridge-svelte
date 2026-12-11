import { afterEach, describe, expect, it } from 'vitest';
import type { SignInOptions } from '@nebulr-group/bridge-auth-core';
import { browserAndSystem, chooseEmail, defaultDeviceName, emailChosen, firstView, isCodePage, isTvLike, phoneSignInOf, resetPhoneChoice, type ScreenFacts } from './phone-sign-in.js';

/** "Sign in with your phone" (TBP-1216): how the sign-in page shows it, which screens open on the code, and the default name. */

const UA = {
	chromeMac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
	safariMac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
	firefoxWindows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
	edgeWindows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
	chromeAndroid: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
	safariIphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
	chromeIphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
	chromebook: 'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
	firefoxLinux: 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
	samsungTv: 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.5) AppleWebKit/537.36 (KHTML, like Gecko) 85.0.4183.93/6.5 TV Safari/537.36',
	lgTv: 'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/87.0.4280.88 Safari/537.36 WebAppManager',
	fireTv: 'Mozilla/5.0 (Linux; Android 9; AFTMM Build/PS7633) AppleWebKit/537.36 (KHTML, like Gecko) Silk/131.3.1 like Chrome/131.0 Safari/537.36',
};

const opts = (phoneSignIn?: unknown) => ({ app: { id: 'a' }, signUp: true, methods: ['password'], social: [], ...(phoneSignIn === undefined ? {} : { phoneSignIn }) }) as unknown as SignInOptions;

/** A screen answering media queries from a set of true ones. */
const screen = (width: number, ...on: string[]): ScreenFacts => ({ width, matches: (query) => on.includes(query) });

afterEach(() => resetPhoneChoice());

describe('how the sign-in page shows it', () => {
	it('is what the options say, and off when they say nothing or something unknown', () => {
		expect(phoneSignInOf(opts('option'))).toBe('option');
		expect(phoneSignInOf(opts('only'))).toBe('only');
		expect(phoneSignInOf(opts('link'))).toBe('link');
		expect(phoneSignInOf(opts())).toBeNull();
		expect(phoneSignInOf(opts('tv'))).toBeNull();
		expect(phoneSignInOf(null)).toBeNull();
	});

	it('as an option: the form with the button, a TV-like screen opens on the code', () => {
		expect(firstView('option', { tvLike: false })).toBe('form-with-button');
		expect(firstView('option', { tvLike: true })).toBe('code');
	});

	it('as the only way: the code, on every screen; link only and off: the form, no button', () => {
		expect(firstView('only', { tvLike: false })).toBe('code');
		expect(firstView('only', { tvLike: true })).toBe('code');
		expect(firstView('link', { tvLike: true })).toBe('form');
		expect(firstView(null, { tvLike: true })).toBe('form');
	});

	it('the form on the way to the code page (the phone approving signs in as usual), and on a page that signs in for another app', () => {
		expect(firstView('only', { tvLike: false, toCodePage: true })).toBe('form');
		expect(firstView('option', { tvLike: true, toCodePage: true })).toBe('form');
		expect(firstView('only', { tvLike: true, forRequest: true })).toBe('form');
		expect(isCodePage('/auth/device?code=BCDF-GHJK', '/auth')).toBe(true);
		expect(isCodePage('https://app.test/account/device/', '/account')).toBe(true);
		expect(isCodePage('/auth/devices', '/auth')).toBe(false);
		expect(isCodePage('/dashboard', '/auth')).toBe(false);
		expect(isCodePage(null, '/auth')).toBe(false);
	});

	it('"Use email instead" is kept for the page load', () => {
		expect(emailChosen()).toBe(false);
		chooseEmail();
		expect(emailChosen()).toBe(true);
	});
});

describe('a TV-like screen', () => {
	it('has no hover and no pointer, on a large screen (960 CSS pixels and up, as TVs draw 1080p)', () => {
		expect(isTvLike(screen(960, '(hover: none)', '(pointer: none)'))).toBe(true);
		expect(isTvLike(screen(1920, '(hover: none)', '(pointer: none)'))).toBe(true);
		expect(isTvLike(screen(800, '(hover: none)', '(pointer: none)'))).toBe(false);
	});

	it('with a coarse pointer (a remote) only wider than any tablet', () => {
		expect(isTvLike(screen(1920, '(hover: none)', '(pointer: coarse)'))).toBe(true);
		expect(isTvLike(screen(1366, '(hover: none)', '(pointer: coarse)'))).toBe(false);
		expect(isTvLike(screen(390, '(hover: none)', '(pointer: coarse)'))).toBe(false);
	});

	it('never with a mouse or trackpad, nor where there is no browser', () => {
		expect(isTvLike(screen(1920, '(hover: hover)', '(pointer: fine)', '(any-pointer: fine)'))).toBe(false);
		expect(isTvLike(screen(1920, '(hover: none)', '(pointer: none)', '(any-pointer: fine)'))).toBe(false);
		expect(isTvLike(null)).toBe(false);
	});
});

describe('the name a screen gives itself when the app gives none', () => {
	it('is the browser and the computer', () => {
		expect(defaultDeviceName(UA.chromeMac)).toBe('Chrome on Mac');
		expect(defaultDeviceName(UA.safariMac)).toBe('Safari on Mac');
		expect(defaultDeviceName(UA.firefoxWindows)).toBe('Firefox on Windows');
		expect(defaultDeviceName(UA.edgeWindows)).toBe('Edge on Windows');
		expect(defaultDeviceName(UA.chromeAndroid)).toBe('Chrome on Android');
		expect(defaultDeviceName(UA.safariIphone)).toBe('Safari on iPhone');
		expect(defaultDeviceName(UA.chromeIphone)).toBe('Chrome on iPhone');
		expect(defaultDeviceName(UA.chromebook)).toBe('Chrome on ChromeOS');
		expect(defaultDeviceName(UA.firefoxLinux)).toBe('Firefox on Linux');
	});

	it('a TV by its kind', () => {
		expect(defaultDeviceName(UA.samsungTv)).toBe('Samsung TV');
		expect(defaultDeviceName(UA.lgTv)).toBe('LG TV');
		expect(defaultDeviceName(UA.fireTv)).toBe('Fire TV');
		expect(browserAndSystem(UA.samsungTv).tv).toBe(true);
	});

	it('in the screen\'s language, and never empty or past 60 characters', () => {
		expect(defaultDeviceName(UA.chromeMac, (browser, system) => `${browser} på ${system}`)).toBe('Chrome på Mac');
		expect(defaultDeviceName('')).toBe('Browser');
		expect(defaultDeviceName('Mozilla/5.0 (Windows NT 10.0)')).toBe('Windows');
		expect([...defaultDeviceName(UA.chromeMac, () => 'x'.repeat(80))].length).toBe(60);
	});
});
