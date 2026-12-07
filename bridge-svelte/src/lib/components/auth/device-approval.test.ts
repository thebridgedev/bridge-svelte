import { describe, expect, it } from 'vitest';
import { parseAuthPage } from '../../core/routes.js';
import { PLUGIN_LOCALES } from '../../core/messages.js';
import * as bridge from '../../index.js';

/**
 * Sign-in on a device such as a TV (TBP-875): `<BridgeAuthRoutes>` serves `/auth/device`, where the signed-in person
 * approves a device's code; the page keeps the warning to approve only a code they started.
 */

const files = import.meta.glob('./*.svelte', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const source = (name: string) => files[`./${name}.svelte`] as string;

describe('the device page', () => {
	it('is one of the auth pages, exported on its own too', () => {
		expect(parseAuthPage('device')).toBe('device');
		expect(bridge.DeviceApproval).toBeDefined();
	});

	it('asks with the device\'s name, shows the code and the warning, and answers with the person\'s own session', () => {
		const page = source('DeviceApproval');
		expect(page).toContain("t('device.asks', { device: ask.name })");
		expect(page).toContain("t('device.warning')");
		expect(page).toContain('deviceSignIn.open(');
		expect(page).toContain('ask.approve()');
		expect(page).toContain('ask.deny()');
	});

	it('sends a signed-out person to sign in first, and back', () => {
		expect(source('BridgeAuthRoutes')).toContain("current !== 'profile' && current !== 'device'");
	});

	it('has its words in every language, with the device\'s name', () => {
		for (const [locale, messages] of Object.entries(PLUGIN_LOCALES)) {
			expect(messages['device.asks'], locale).toContain('{device}');
			expect(messages['device.warning'], locale).not.toBe('');
			expect(messages['tools.device'], locale).not.toBe('');
		}
	});
});
