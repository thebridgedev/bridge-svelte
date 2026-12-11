import { describe, expect, it } from 'vitest';
import { readEmailLink } from '@nebulr-group/bridge-auth-core';
import { pageForLink, parseAuthPage } from './routes.js';

describe('the auth pages', () => {
	it('a passkey setup link lands on its own page', () => {
		const link = readEmailLink('#bridge=passkey-setup&token=abc');
		expect(link).toEqual({ kind: 'passkey-setup', token: 'abc' });
		expect(pageForLink(link!)).toBe('passkey-setup');
		expect(parseAuthPage('passkey-setup')).toBe('passkey-setup');
	});

	it('serves the profile page at /auth/profile (TBP-1074)', () => {
		expect(parseAuthPage('profile')).toBe('profile');
	});
});

describe('the return path of "Your app" (TBP-871)', () => {
	it('serves the hosted return at /auth/oauth-callback, the return path every address takes', () => {
		expect(parseAuthPage('oauth-callback')).toBe('callback');
		expect(parseAuthPage('login')).toBe('sign-in');
	});
});
