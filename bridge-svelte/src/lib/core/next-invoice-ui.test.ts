/**
 * What the next invoice comes to so far on the subscription page (TBP-1221): `NextInvoice` and its words, against
 * auth-core's fake issuer.
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { Component } from 'svelte';
import { render } from 'svelte/server';
import { memoryStorage, type NextInvoice as Estimate } from '@nebulr-group/bridge-auth-core';
import { createFakeIssuer } from '@nebulr-group/bridge-auth-core/testing';
import { resetClient, startClient } from './client.js';
import { resolveConfig } from './config.js';
import { nextInvoice, watchUsageForNextInvoice } from './next-invoice.js';
import NextInvoice from '../components/billing/NextInvoice.svelte';
import { money, nextInvoiceCopy, rowKind } from '../components/billing/next-invoice-copy.js';

const PASSWORD = 'correct horse battery';

const ESTIMATE: Estimate = {
	basis: 'b1',
	billedOn: '2027-01-08T12:00:00.000Z',
	period: { start: '2026-12-08T12:00:00.000Z', end: '2027-01-08T12:00:00.000Z' },
	plan: 'pro',
	currency: 'EUR',
	lines: [
		{ kind: 'plan', key: 'pro', name: 'QR Pro', quantity: 1, listAmount: 1000, amount: 1000 },
		{ kind: 'addon', key: 'hotline', name: 'Phone hotline', quantity: 1, listAmount: 2900, amount: 1450, discount: { percentOff: 50, amountOff: null } },
		{ kind: 'usage', key: 'qr.codes', name: 'QR codes', quantity: 2, listAmount: 200, amount: 200, unitAmount: '100', included: 3 },
	],
	dealDiscount: 245,
	tax: { basisPoints: null, amount: 0 },
	subtotal: 2405,
	total: 2405,
	collection: 'invoice',
	unpriced: [
		{ metric: 'desk.tickets', name: 'Tickets', extra: 2, reason: 'not_billed' },
		{ metric: 'scans', name: 'scans', extra: 1, reason: 'no_price' },
	],
};

const flush = () => new Promise((resolve) => setTimeout(resolve, 20));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const html = (component: Component<any>, props: Record<string, unknown> = {}): string => render(component, { props }).body;

async function signedIn(estimate: Estimate | null) {
	const fake = createFakeIssuer();
	fake.addPerson({ email: 'alice@acme.test', password: PASSWORD, workspaces: [{ id: 'ws-acme', name: 'Acme', role: 'OWNER' }] });
	fake.setFlags({ 'bridge-app-active': true, 'bridge-billing-manage': true });
	fake.setNextInvoice(estimate as unknown as Record<string, unknown> | null);
	const client = startClient(resolveConfig({ issuer: fake.issuer }, undefined), {
		fetch: fake.fetch,
		storage: memoryStorage(),
		autoRefresh: false,
		locks: null,
		tabChannel: null,
		live: false,
	});
	await client.signIn.start({ email: 'alice@acme.test', password: PASSWORD });
	const stopStore = nextInvoice.subscribe(() => undefined);
	await flush();
	await nextInvoice.refresh();
	return { fake, client, stop: stopStore };
}

let stop: (() => void) | undefined;
afterEach(() => {
	stop?.();
	stop = undefined;
	resetClient();
});

describe('nextInvoiceCopy', () => {
	it('each line with what makes it, the extras nothing prices, the deal discount and the total before tax', () => {
		const copy = nextInvoiceCopy(ESTIMATE, {}, 'en-GB');
		expect(copy.summary).toBe('Next invoice on 8 Jan 2027: about €24.05 so far, excl. tax');
		expect(copy.rows.map((row) => [row.key, row.name, row.detail, row.amount, rowKind(row)])).toEqual([
			['pro', 'QR Pro', '', '€10.00', 'Plan'],
			['hotline', 'Phone hotline', '50 % off', '€14.50', 'Add-on'],
			['qr.codes', 'QR codes', '2 extra × €1.00', '€2.00', 'Usage'],
			['desk.tickets', 'Tickets', '2 extra', 'Not billed', 'Not on the invoice'],
			['scans', 'Scans', '1 extra', 'No price set', 'Not on the invoice'],
		]);
		expect(copy).toMatchObject({ dealDiscount: '−€2.45', subtotal: '€24.05', tax: null, total: '€24.05', taxNote: 'Excl. tax' });
	});

	it('the tax when Billing knows it, an add-on held more than once, a price per unit below a cent, and the app\'s own names', () => {
		const copy = nextInvoiceCopy(
			{
				...ESTIMATE,
				lines: [
					{ kind: 'addon', key: 'seats', name: 'Extra seats', quantity: 3, listAmount: 500, amount: 1500 },
					{ kind: 'usage', key: 'exports', name: 'exports', quantity: 10, listAmount: 5, amount: 5, unitAmount: '0.5', included: 100 },
				],
				dealDiscount: 0,
				unpriced: [],
				tax: { basisPoints: 2500, amount: 376 },
				subtotal: 1505,
				total: 1881,
			},
			{ exports: 'PDF exports' },
			'en-GB',
		);
		expect(copy.summary).toBe('Next invoice on 8 Jan 2027: about €18.81 so far');
		expect(copy.rows.map((row) => [row.name, row.detail, row.amount])).toEqual([
			['Extra seats × 3', '', '€15.00'],
			['PDF exports', '10 extra × €0.005', '€0.05'],
		]);
		expect(copy).toMatchObject({ dealDiscount: null, subtotal: '€15.05', tax: { label: 'Tax 25 %', amount: '€3.76' }, total: '€18.81', taxNote: null });
	});

	it('money always carries the currency\'s decimals', () => {
		expect(money(1200, 'eur', 'en-GB')).toBe('€12.00');
		expect(money(500, 'JPY', 'en-US')).toBe('¥500');
	});
});

describe('NextInvoice', () => {
	it('shows the estimate under its heading, with the summary, each line and the totals', async () => {
		const made = await signedIn(ESTIMATE);
		stop = made.stop;
		const body = html(NextInvoice);
		expect(body).toContain('data-bridge-next-invoice');
		expect(body).toContain('>Next invoice</h2>');
		expect(body).toMatch(/data-bridge-next-invoice-summary[^>]*>Next invoice on .+: about €24.05 so far, excl. tax</);
		expect(body.match(/data-bridge-next-invoice-line=/g)).toHaveLength(5);
		expect(body).toMatch(/data-bridge-next-invoice-line="qr.codes" data-kind="usage" data-priced="true"/);
		expect(body).toContain('2 extra × €1.00');
		expect(body).toMatch(/data-bridge-next-invoice-line="desk.tickets" data-kind="unpriced" data-priced="false"/);
		expect(body).toContain('Not billed');
		expect(body).toContain('No price set');
		expect(body).toMatch(/data-bridge-next-invoice-deal-discount[^>]*><dt>Deal discount<\/dt><dd>−€2.45/);
		expect(body).toContain('Excl. tax');
	});

	it('shows nothing when nothing is billed, or for a person who may not read billing', async () => {
		const none = await signedIn(null);
		stop = none.stop;
		expect(html(NextInvoice)).not.toContain('data-bridge-next-invoice');
		stop();
		resetClient();
		const refused = await signedIn(ESTIMATE);
		stop = refused.stop;
		refused.fake.answerWith('/v2/billing/payer/next-invoice', 403, { type: 'about:blank', title: 'Forbidden', status: 403, code: 'privilege-missing' });
		await nextInvoice.refresh();
		expect(html(NextInvoice)).not.toContain('data-bridge-next-invoice');
	});

	it('reads the estimate again when a metric\'s count changes, once for a burst', async () => {
		const made = await signedIn(ESTIMATE);
		stop = made.stop;
		made.fake.setQuota('qr.codes', { used: 5, limit: 3, remaining: -2, policy: 'metered' });
		const stopWatch = watchUsageForNextInvoice(10);
		try {
			await made.client.quotas.read('qr.codes');
			await flush();
			const reads = () => made.fake.requests.filter((request) => request.path === '/v2/billing/payer/next-invoice').length;
			const before = reads();
			made.fake.setNextInvoice({ ...ESTIMATE, total: 2505, subtotal: 2505 } as unknown as Record<string, unknown>);
			made.fake.setQuota('qr.codes', { used: 6, limit: 3, remaining: -3, policy: 'metered' });
			await made.client.quotas.read('qr.codes');
			made.fake.setQuota('qr.codes', { used: 7, limit: 3, remaining: -4, policy: 'metered' });
			await made.client.quotas.read('qr.codes');
			await flush();
			await flush();
			expect(reads()).toBe(before + 1);
			expect(html(NextInvoice)).toContain('about €25.05 so far');
		} finally {
			stopWatch();
		}
	});
});
