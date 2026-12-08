/**
 * This period's usage and its cost on the subscription page (TBP-1208): `CurrentUsage` and its words, against auth-core's
 * fake issuer.
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { Component } from 'svelte';
import { render } from 'svelte/server';
import { memoryStorage, type QuotaSnapshot } from '@nebulr-group/bridge-auth-core';
import { createFakeIssuer } from '@nebulr-group/bridge-auth-core/testing';
import { resetClient, startClient } from './client.js';
import { resolveConfig } from './config.js';
import { billing, usage } from './stores.js';
import CurrentUsage from '../components/billing/CurrentUsage.svelte';
import { metricName, unlimitedUsageLine, usageLine } from '../components/billing/quota-copy.js';

const PASSWORD = 'correct horse battery';
const read = (used: number, limit: number, extra: object = {}) => ({ used, limit, remaining: limit - used, policy: 'hard', ...extra });

async function signedIn(facts: Record<string, unknown>, usageMetrics: object[] = []) {
	const fake = createFakeIssuer();
	fake.addPerson({ email: 'alice@acme.test', password: PASSWORD, workspaces: [{ id: 'ws-acme', name: 'Acme', role: 'OWNER' }] });
	fake.setFlags({ 'bridge-app-active': true, 'bridge-billing-manage': true });
	fake.setFacts({ plan: { key: 'pro', name: 'Pro' }, status: 'active', access: 'ok', periodStart: '2026-12-01T00:00:00.000Z', periodEnd: '2027-01-01T00:00:00.000Z', ...facts });
	const client = startClient(resolveConfig({ issuer: fake.issuer }, undefined), {
		fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
			const request = new Request(input, init);
			if (new URL(request.url).pathname === '/v2/billing/payer/usage' && request.method === 'GET') {
				return Response.json({ periodStart: '2026-12-01T00:00:00.000Z', periodEnd: '2027-01-01T00:00:00.000Z', metrics: usageMetrics });
			}
			return fake.fetch(input, init);
		}) as typeof fetch,
		storage: memoryStorage(),
		autoRefresh: false,
		locks: null,
		tabChannel: null,
		live: false,
	});
	await client.signIn.start({ email: 'alice@acme.test', password: PASSWORD });
	const stops = [billing.subscribe(() => undefined), usage.subscribe(() => undefined)];
	const stop = () => stops.forEach((each) => each());
	await flush();
	await Promise.all([billing.refresh(), usage.refresh()]);
	return { fake, client, stop };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 20));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const html = (component: Component<any>, props: Record<string, unknown> = {}): string => render(component, { props }).body;

let stop: (() => void) | undefined;
afterEach(() => {
	stop?.();
	stop = undefined;
	resetClient();
});

const snap = (used: number, limit: number, extra: Partial<QuotaSnapshot> = {}): QuotaSnapshot => ({
	metric: 'm',
	used,
	limit,
	remaining: limit - used,
	percent_used: limit > 0 ? used / limit : 0,
	policy: 'hard',
	warningLevel: null,
	label: 'm',
	...extra,
});

describe('usageLine', () => {
	it('a metered metric past what is included: the extra and what it comes to on the next invoice', () => {
		expect(usageLine(snap(4, 3, { policy: 'metered', unitAmount: 1, currency: 'usd', overageEstimate: 1, overcap: true }))).toEqual({
			amount: '4 of 3 included',
			note: '1 extra · $1.00 on the next invoice',
			percent: 100,
			state: 'extra',
		});
	});

	it('a metered metric within what is included: the price of the extra, and the bar', () => {
		expect(usageLine(snap(1, 3, { policy: 'metered', unitAmount: 1, currency: 'usd', overageEstimate: 0 }))).toEqual({
			amount: '1 of 3 included',
			note: '$1.00 each after that',
			percent: 33,
			state: 'ok',
		});
		expect(usageLine(snap(3, 3, { policy: 'metered', unitAmount: 1, currency: 'usd' })).state).toBe('near');
	});

	it('works the cost out from the unit price when Bridge sent no estimate, and says nothing of money without a price', () => {
		expect(usageLine(snap(5, 3, { policy: 'metered', unitAmount: 2.5, currency: 'eur' })).note).toBe('2 extra · €5.00 on the next invoice');
		expect(usageLine(snap(5, 3, { policy: 'metered' })).note).toBe('2 extra');
		expect(usageLine(snap(1, 3, { policy: 'metered' })).note).toBe('');
	});

	it('a metric priced from the first unit: what is used and what it costs, no bar', () => {
		expect(usageLine(snap(4, 0, { policy: 'metered', unitAmount: 1, currency: 'usd', overageEstimate: 4 }))).toEqual({
			amount: '4 used',
			note: '$4.00 on the next invoice',
			percent: null,
			state: 'extra',
		});
		expect(usageLine(snap(0, 0, { policy: 'metered', unitAmount: 1, currency: 'usd' })).note).toBe('$1.00 each');
	});

	it('a hard limit: "4 of 5" without a price, near from 80%, and reached', () => {
		expect(usageLine(snap(2, 5))).toEqual({ amount: '2 of 5', note: '', percent: 40, state: 'ok' });
		expect(usageLine(snap(4, 5, { unitAmount: 1, currency: 'usd' }))).toEqual({ amount: '4 of 5', note: '', percent: 80, state: 'near' });
		expect(usageLine(snap(5, 5))).toEqual({ amount: '5 of 5', note: 'Limit reached', percent: 100, state: 'full' });
		expect(usageLine(snap(6, 5)).note).toBe('Over the limit');
	});

	it('a metric without a limit, and a key as words', () => {
		expect(unlimitedUsageLine(12)).toEqual({ amount: '12 used', note: 'No limit', percent: null, state: 'ok' });
		expect(metricName('qr_codes')).toBe('Qr codes');
		expect(metricName('api-calls')).toBe('Api calls');
	});
});

describe('CurrentUsage', () => {
	it('lists each metric the plan counts, with the period, the bar and the cost', async () => {
		const made = await signedIn({ limits: { qr_codes: 3, seats: 5, exports: null }, usage: { qr_codes: 4, seats: 2, exports: 12 } });
		stop = made.stop;
		made.fake.setQuota('qr_codes', read(4, 3, { policy: 'metered', unitAmount: 1, currency: 'usd', overageEstimate: 1, overcap: true }));
		made.fake.setQuota('seats', read(2, 5, { kind: 'gauge' }));
		made.fake.setQuota('exports', null);
		await Promise.all(['qr_codes', 'seats', 'exports'].map((m) => made.client.quotas.read(m)));
		// The quota store remembers a metric without a limit once a reader has asked.
		html(CurrentUsage);
		await flush();

		const body = html(CurrentUsage, { labels: { qr_codes: 'QR codes' } });
		expect(body).toContain('data-bridge-usage');
		expect(body).toContain('>Usage</h2>');
		expect(body).toMatch(/data-bridge-usage-period[^>]*>This period: /);
		expect(body.match(/data-bridge-usage-row=/g)).toHaveLength(3);
		expect(body).toMatch(/data-bridge-usage-row="qr_codes" data-state="extra" data-policy="metered"/);
		expect(body).toContain('QR codes');
		expect(body).toContain('4 of 3 included');
		expect(body).toContain('1 extra · $1.00 on the next invoice');
		expect(body).toMatch(/data-bridge-usage-row="seats" data-state="ok" data-policy="hard"/);
		expect(body).toContain('2 of 5');
		expect(body).toContain('aria-valuenow="40"');
		expect(body).toMatch(/data-bridge-usage-row="exports" data-state="ok" data-policy="none"/);
		expect(body).toContain('12 used');
		expect(body).toContain('No limit');
		// Rows in the order of their keys.
		expect(body.indexOf('"exports"')).toBeLessThan(body.indexOf('"qr_codes"'));
		expect(body.indexOf('"qr_codes"')).toBeLessThan(body.indexOf('"seats"'));
	});

	it('moves when the quota is read again (a live quota update)', async () => {
		const made = await signedIn({ limits: { qr_codes: 3 }, usage: { qr_codes: 2 } });
		stop = made.stop;
		made.fake.setQuota('qr_codes', read(2, 3, { policy: 'metered', unitAmount: 1, currency: 'usd', overageEstimate: 0 }));
		await made.client.quotas.read('qr_codes');
		expect(html(CurrentUsage)).toContain('2 of 3 included');
		made.fake.setQuota('qr_codes', read(5, 3, { policy: 'metered', unitAmount: 1, currency: 'usd', overageEstimate: 2, overcap: true }));
		await made.client.quotas.refresh();
		const body = html(CurrentUsage);
		expect(body).toContain('5 of 3 included');
		expect(body).toContain('2 extra · $2.00 on the next invoice');
	});

	it('names each metric by its name in Bridge, the app\'s own word over it, and the key as words when there is none', async () => {
		const made = await signedIn({ limits: { 'qr.codes': 3, tickets: 5, exports: null, api_calls: 10 }, usage: { exports: 7 } }, [{ metric: 'exports', name: 'Exports', used: 7, limit: null }]);
		stop = made.stop;
		made.fake.setQuota('qr.codes', read(4, 3, { name: 'Codes', policy: 'metered', unitAmount: 1, currency: 'usd', overageEstimate: 1, overcap: true }));
		made.fake.setQuota('tickets', read(2, 5, { name: 'Tickets' }));
		made.fake.setQuota('exports', null);
		made.fake.setQuota('api_calls', read(1, 10));
		await Promise.all(['qr.codes', 'tickets', 'exports', 'api_calls'].map((m) => made.client.quotas.read(m)));
		html(CurrentUsage);
		await flush();
		const body = html(CurrentUsage, { labels: { tickets: 'Support tickets' } });
		const nameOf = (metric: string) => body.match(new RegExp(`data-bridge-usage-row="${metric.replace('.', '\\.')}"[\\s\\S]*?bridge-billing-usage-name">([^<]*)<`))?.[1];
		expect(nameOf('qr.codes')).toBe('Codes');
		expect(nameOf('tickets')).toBe('Support tickets');
		expect(nameOf('exports')).toBe('Exports');
		expect(nameOf('api_calls')).toBe('Api calls');
	});

	it('shows nothing when the plan counts nothing', async () => {
		const made = await signedIn({ limits: {}, usage: {} });
		stop = made.stop;
		expect(html(CurrentUsage)).not.toContain('data-bridge-usage');
	});

	it('shows a row as loading until Bridge has answered, never a zero', async () => {
		const made = await signedIn({ limits: { qr_codes: 3 }, usage: {} });
		stop = made.stop;
		const body = html(CurrentUsage);
		expect(body).toMatch(/data-bridge-usage-row="qr_codes" data-state="loading"/);
		expect(body).not.toContain('0 of 3');
	});

	it('is exported from the package', async () => {
		const lib = await import('../index.js');
		expect(lib.CurrentUsage).toBe(CurrentUsage);
	});
});
