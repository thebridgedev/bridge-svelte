/**
 * Add-ons next to the plan (TBP-819): the subscription page's Add-ons section, against auth-core's fake issuer with
 * Bridge's products and add-on routes answered here.
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { Component } from 'svelte';
import { render } from 'svelte/server';
import { memoryStorage } from '@nebulr-group/bridge-auth-core';
import { createFakeIssuer } from '@nebulr-group/bridge-auth-core/testing';
import { resetClient, startClient } from './client.js';
import { resolveConfig } from './config.js';
import { addAddon, addonPrice, addons, heldAddon, removeAddon, type Addon } from './addons.js';
import { billing, plans } from './stores.js';
import Addons from '../components/billing/Addons.svelte';

const PASSWORD = 'correct horse battery';

const hotline: Addon = {
	key: 'hotline',
	name: 'Phone hotline',
	description: 'A phone number reporters can call.',
	prices: [
		{ currency: 'EUR', interval: 'month', amount: 2900 },
		{ currency: 'EUR', interval: 'year', amount: 29000 },
	],
	features: [{ key: 'hotline', name: 'Phone hotline' }],
	limits: [{ metric: 'call.minutes', add: 200 }],
};

async function signedIn(options: { manage?: boolean; offered?: unknown[]; held?: unknown[]; answer?: unknown } = {}) {
	const fake = createFakeIssuer();
	fake.addPerson({ email: 'alice@acme.test', password: PASSWORD, workspaces: [{ id: 'ws-acme', name: 'Acme', role: 'OWNER' }] });
	fake.setFlags({ 'bridge-app-active': true, 'bridge-billing-manage': options.manage ?? true });
	fake.setPlans([{ key: 'pro', name: 'Pro', description: null, archived: false, prices: [{ currency: 'EUR', interval: 'month', amount: 4900 }], features: [], limits: {}, trial: null, free: false }]);
	fake.setFacts({ plan: { key: 'pro', name: 'Pro' }, status: 'active', access: 'ok', periodEnd: '2026-12-24T00:00:00.000Z', addons: options.held ?? [] });
	const sent: { product: string; body: unknown }[] = [];
	const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const request = new Request(input, init);
		const path = new URL(request.url).pathname;
		if (path === '/v2/billing/products' && request.method === 'GET') return Response.json(options.offered ?? [{ ...hotline, kind: 'addon', archived: false }]);
		const at = path.match(/^\/v2\/billing\/payer\/addons\/([^/]+)$/);
		if (at && request.method === 'PUT') {
			const body = (await request.json()) as { quantity: number };
			sent.push({ product: at[1] ?? '', body });
			return Response.json(options.answer ?? { status: body.quantity === 0 ? 'scheduled' : 'changed' });
		}
		return fake.fetch(input, init);
	}) as typeof fetch;
	const client = startClient(resolveConfig({ issuer: fake.issuer }, undefined), { fetch: fetchFn, storage: memoryStorage(), autoRefresh: false, locks: null, tabChannel: null, live: false });
	await client.signIn.start({ email: 'alice@acme.test', password: PASSWORD });
	await client.flags.load();
	const stops = [addons.subscribe(() => undefined), billing.subscribe(() => undefined), plans.subscribe(() => undefined)];
	await flush();
	await Promise.all([addons.refresh(), billing.refresh(), plans.refresh()]);
	return { fake, client, sent, stop: () => stops.forEach((stop) => stop()) };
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

describe('Addons', () => {
	it('lists each add-on with its price in the plan\'s interval and Add; one-time and archived products are not add-ons on offer', async () => {
		const made = await signedIn({ offered: [{ ...hotline, kind: 'addon', archived: false }, { ...hotline, key: 'setup', kind: 'one_time' }, { ...hotline, key: 'old', kind: 'addon', archived: true }] });
		stop = made.stop;
		const body = html(Addons);
		expect(body).toContain('data-bridge-addons');
		expect(body.match(/data-bridge-addon-row=/g)).toHaveLength(1);
		expect(body).toContain('Phone hotline');
		expect(body).toContain('A phone number reporters can call.');
		expect(body).toContain('+ €29 / month');
		expect(body).toContain('data-bridge-addon-add');
	});

	it('an added one says Added with Remove; one taken off says when it ends; without billingManage there are no buttons', async () => {
		let made = await signedIn({ held: [{ key: 'hotline', name: 'Phone hotline', quantity: 1, endsAtPeriodEnd: false }] });
		let body = html(Addons);
		expect(body).toContain('data-bridge-addon-added');
		expect(body).toContain('data-bridge-addon-remove');
		expect(body).not.toMatch(/data-bridge-addon-add(?!ed)/);
		made.stop();
		resetClient();
		made = await signedIn({ held: [{ key: 'hotline', name: 'Phone hotline', quantity: 1, endsAtPeriodEnd: true }] });
		body = html(Addons);
		expect(body).toContain('data-bridge-addon-ends');
		expect(body).toMatch(/Ends 24 Dec 2026|Ends Dec 24, 2026|Ends 12\/24\/2026/);
		expect(body).not.toContain('data-bridge-addon-remove');
		made.stop();
		resetClient();
		made = await signedIn({ manage: false });
		stop = made.stop;
		body = html(Addons);
		expect(body).toContain('data-bridge-addon-row');
		expect(body).not.toContain('<button');
	});

	it('shows nothing when the app sells no add-ons', async () => {
		const made = await signedIn({ offered: [] });
		stop = made.stop;
		expect(html(Addons)).not.toContain('data-bridge-addons');
	});

	it('Add and Remove go through auth-core to PUT /payer/addons/<key>, with the quantity', async () => {
		const made = await signedIn();
		stop = made.stop;
		await expect(addAddon('hotline')).resolves.toEqual({ status: 'changed' });
		await expect(removeAddon('hotline')).resolves.toEqual({ status: 'scheduled' });
		expect(made.sent.map((each) => [each.product, (each.body as { quantity: number }).quantity])).toEqual([
			['hotline', 1],
			['hotline', 0],
		]);
	});

	it('picks the price in the plan\'s currency and interval, and reads what the workspace holds', () => {
		const plan = { key: 'pro', name: 'Pro', description: null, archived: false, prices: [{ currency: 'EUR', interval: 'year', amount: 49000 }], features: [], limits: {}, trial: null, free: false };
		expect(addonPrice(hotline, plan)?.interval).toBe('year');
		expect(addonPrice(hotline, null)?.interval).toBe('month');
		expect(heldAddon({ addons: [{ key: 'hotline', name: 'Phone hotline', quantity: 1, endsAtPeriodEnd: false }] } as never, 'hotline')?.quantity).toBe(1);
		expect(heldAddon({} as never, 'hotline')).toBeNull();
	});
});
