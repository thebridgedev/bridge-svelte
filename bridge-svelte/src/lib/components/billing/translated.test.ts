/**
 * The billing screens speak the screen's language (TBP-1247): their texts come from the plugin's catalogue, and the
 * English stays word for word what it was. Rendered on the server renderer, which needs no DOM.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import { setAppCopy } from '../../core/i18n.js';
import { invoiceStatusLabel } from '../../core/invoices.js';
import { PLUGIN_LOCALES } from '../../core/messages.js';
import { formatPrice, pickLabel } from './plan-format.js';
import { quotaBannerCopy } from './quota-copy.js';
import UpgradeDialog from './UpgradeDialog.svelte';

const de = PLUGIN_LOCALES['de']!;
const request = { kind: 'limit', metric: 'tickets', used: 3, limit: 3 } as const;
const html = (canUpgrade: boolean) =>
	render(UpgradeDialog, { props: { request, upgradeHref: '/subscription', canUpgrade, onclose: () => undefined } }).body.replace(/<!--[^>]*-->/g, '');
const escaped = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');

afterEach(() => setAppCopy(undefined, {}));

describe('the billing screens in the screen\'s language', () => {
	it('shows the limit dialog in English, word for word, when the app names no language', () => {
		const body = html(true);
		expect(body).toContain(">You've reached your plan's limit</h3>");
		expect(body).toMatch(/This workspace has used <strong>3<\/strong> of <strong>3<\/strong> <strong data-bridge-upgrade-dialog-metric="">tickets<\/strong> on its current plan\./);
		expect(body).toContain('Upgrade the plan to keep going.');
		expect(body).toContain('>Upgrade plan</a>');
	});

	it('shows it in German for a German app, with the numbers and the metric still in bold', () => {
		setAppCopy('de', {});
		const body = html(false);
		expect(body).toContain(escaped(de['billing.upgrade.limitMember']));
		expect(body).toContain('<strong>3</strong>');
		expect(body).toMatch(/<strong data-bridge-upgrade-dialog-metric="">tickets<\/strong>/);
		const [before] = de['billing.upgrade.usedOf'].split('{');
		expect(body).toContain(escaped(before as string));
		expect(body).not.toContain('This workspace has used');
		expect(body).toContain(`>${escaped(de['billing.upgrade.ok'])}</button>`);
	});

	it('words plans, prices, invoices and limits in the screen\'s language', () => {
		const plan = { key: 'pro', name: 'Pro' } as never;
		expect(pickLabel('upgrade', plan)).toBe('Upgrade to Pro');
		expect(formatPrice(undefined)).toBe('Free');
		expect(invoiceStatusLabel('given_up')).toBe('Given up');
		setAppCopy('de', {});
		expect(pickLabel('upgrade', plan)).toBe(de['billing.pick.upgrade'].replace('{plan}', 'Pro'));
		expect(formatPrice(undefined)).toBe(de['billing.free']);
		expect(invoiceStatusLabel('given_up')).toBe(de['billing.invoiceStatus.givenUp']);
		const copy = quotaBannerCopy({ metric: 'tickets', used: 5, limit: 5, remaining: 0, policy: 'hard' } as never, true, 'Tickets');
		expect(copy.title).toBe(de['billing.quota.reachedTitle'].replace('{label}', 'Tickets'));
		expect(copy.cta).toBe(de['billing.upgrade']);
	});
});
