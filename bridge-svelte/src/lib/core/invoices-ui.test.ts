/**
 * Invoices, billing details, one invoice's printable details and "Add a card" (TBP-1016), against auth-core's fake issuer
 * with Bridge's invoice and payer-details routes answered here.
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { Component } from 'svelte';
import { render } from 'svelte/server';
import { memoryStorage } from '@nebulr-group/bridge-auth-core';
import { createFakeIssuer } from '@nebulr-group/bridge-auth-core/testing';
import { resetClient, startClient } from './client.js';
import { resolveConfig } from './config.js';
import { invoices, payerDetails, readCardSaved, startCardSetup, updatePayer, type InvoiceBasis, type PayerDetails } from './invoices.js';
import { billingInvoiceId, parseBillingPage } from './routes.js';
import AddCardButton from '../components/billing/AddCardButton.svelte';
import BillingDetails from '../components/billing/BillingDetails.svelte';
import InvoicePrint from '../components/billing/InvoicePrint.svelte';
import Invoices from '../components/billing/Invoices.svelte';

const PASSWORD = 'correct horse battery';

const basis = (over: Partial<InvoiceBasis> = {}): InvoiceBasis => ({
	id: '64b000000000000000000001',
	period: { start: '2026-11-01T00:00:00.000Z', end: '2026-12-01T00:00:00.000Z' },
	plan: 'pro',
	currency: 'eur',
	lines: [
		{ kind: 'plan', key: 'pro', name: 'Pro', quantity: 1, listAmount: 2900, amount: 2400, discount: { percentOff: null, amountOff: 500 } },
		{ kind: 'usage', key: 'exports', name: 'Exports', quantity: 3, listAmount: 300, amount: 300 },
	],
	dealDiscount: 200,
	tax: { basisPoints: 2500, amount: 625 },
	subtotal: 2500,
	total: 3125,
	buyer: { name: 'Acme AB', address: 'Storgatan 1\n111 22 Stockholm', taxId: 'SE556677889901', invoiceEmail: 'ap@acme.test', country: 'SE' },
	collection: 'invoice',
	daysUntilDue: 30,
	status: 'open',
	final: false,
	issuer: null,
	issued: null,
	paidAt: null,
	...over,
});

const DETAILS: PayerDetails = { email: 'alice@acme.test', name: 'Acme AB', country: 'SE', trials: [], address: 'Storgatan 1', taxId: 'SE556677889901', invoiceEmail: 'ap@acme.test', deal: null, paysBy: { method: 'card', cardAddedAt: '2026-11-01T00:00:00.000Z' } };

interface Api {
	list: InvoiceBasis[] | number;
	details: PayerDetails | number;
	patched: unknown[];
	cardSetups: unknown[];
}

async function signedIn(options: { manage?: boolean; list?: InvoiceBasis[] | number; details?: PayerDetails | number } = {}) {
	const fake = createFakeIssuer();
	fake.addPerson({ email: 'alice@acme.test', password: PASSWORD, workspaces: [{ id: 'ws-acme', name: 'Acme', role: 'OWNER' }] });
	fake.setFlags({ 'bridge-app-active': true, 'bridge-billing-manage': options.manage ?? true });
	fake.setFacts({ plan: { key: 'pro', name: 'Pro' }, status: 'active', access: 'ok' });
	const api: Api = { list: options.list ?? [basis()], details: options.details ?? DETAILS, patched: [], cardSetups: [] };
	const answer = (value: unknown) => (typeof value === 'number' ? Response.json({ message: 'Forbidden' }, { status: value }) : Response.json(value));
	const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const request = new Request(input, init);
		const path = new URL(request.url).pathname;
		if (path === '/v2/billing/invoices' && request.method === 'GET') return answer(api.list);
		const one = path.match(/^\/v2\/billing\/invoices\/([^/]+)$/);
		if (one && request.method === 'GET') {
			const found = Array.isArray(api.list) ? api.list.find((each) => each.id === one[1]) : undefined;
			return found ? Response.json(found) : Response.json({ message: 'Not found' }, { status: 404 });
		}
		if (path === '/v2/billing/payer/details' && request.method === 'GET') return answer(api.details);
		if (path === '/v2/billing/payer' && request.method === 'PATCH') {
			const change = (await request.json()) as Partial<PayerDetails>;
			api.patched.push(change);
			if (typeof api.details !== 'number') api.details = { ...api.details, ...change };
			return answer(api.details);
		}
		if (path === '/v2/billing/payer/card-setup' && request.method === 'POST') {
			api.cardSetups.push(await request.json());
			return Response.json({ url: 'https://checkout.stripe.test/setup/cs_1' });
		}
		return fake.fetch(input, init);
	}) as typeof fetch;
	const client = startClient(resolveConfig({ issuer: fake.issuer }, undefined), {
		fetch: fetchFn,
		storage: memoryStorage(),
		autoRefresh: false,
		locks: null,
		tabChannel: null,
		live: false,
	});
	await client.signIn.start({ email: 'alice@acme.test', password: PASSWORD });
	await client.flags.load();
	const stops = [invoices.subscribe(() => undefined), payerDetails.subscribe(() => undefined)];
	await flush();
	await Promise.all([invoices.refresh(), payerDetails.refresh()]);
	return { fake, client, api, stop: () => stops.forEach((stop) => stop()) };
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

describe('Invoices', () => {
	it('lists number, period, amount and status, and opens the issued invoice in a new tab or the printable details', async () => {
		const issued = basis({ id: '64b000000000000000000002', status: 'paid', issuer: 'stripe', issued: { by: 'stripe', number: 'INV-0042', issuedAt: '2026-12-01T00:00:00.000Z', dueAt: null, url: 'https://invoice.stripe.test/i/42' }, paidAt: '2026-12-02T00:00:00.000Z' });
		const made = await signedIn({ list: [issued, basis({ status: 'overdue' })] });
		stop = made.stop;
		const body = html(Invoices);
		expect(body).toContain('data-bridge-invoices');
		expect(body.match(/data-bridge-invoice-row=/g)).toHaveLength(2);
		expect(body).toContain('INV-0042');
		expect(body).toContain('—');
		expect(body).toContain('€31.25');
		expect(body).toContain('Paid');
		expect(body).toContain('Overdue');
		expect(body).toMatch(/href="https:\/\/invoice\.stripe\.test\/i\/42"[^>]*target="_blank"[^>]*rel="noopener noreferrer"[^>]*data-bridge-invoice-open="issued"/);
		expect(body).toMatch(/href="\/subscription\/invoices\/64b000000000000000000001"[^>]*data-bridge-invoice-open="details"/);
	});

	it('says so when there are none, and shows nothing to a person who may not read billing', async () => {
		let made = await signedIn({ list: [] });
		expect(html(Invoices)).toContain('data-bridge-invoices-empty');
		made.stop();
		resetClient();
		made = await signedIn({ list: 403 });
		stop = made.stop;
		expect(html(Invoices)).not.toContain('data-bridge-invoices');
	});
});

describe('BillingDetails', () => {
	it('is read-only without the billingManage flag', async () => {
		const made = await signedIn({ manage: false });
		stop = made.stop;
		const body = html(BillingDetails);
		expect(body).toContain('data-bridge-billing-details-readonly');
		expect(body).toContain('Acme AB');
		expect(body).toContain('SE556677889901');
		expect(body).not.toContain('data-bridge-billing-details-save');
		expect(body).not.toContain('<input');
		expect(body).toContain('Changes apply from the next invoice.');
	});

	it('is a form with Save for a person with the flag, and saving sends the change and reads the details again', async () => {
		const made = await signedIn();
		stop = made.stop;
		const body = html(BillingDetails);
		expect(body).toContain('data-bridge-billing-details-form');
		expect(body).toContain('data-bridge-billing-details-save');
		expect(body).toContain('value="Acme AB"');
		const next = await updatePayer({ name: 'Acme Holding AB', invoiceEmail: 'billing@acme.test' });
		expect(made.api.patched).toEqual([{ name: 'Acme Holding AB', invoiceEmail: 'billing@acme.test' }]);
		expect(next.name).toBe('Acme Holding AB');
		await payerDetails.refresh();
		expect(html(BillingDetails)).toContain('Acme Holding AB');
	});

	it('says who emails invoices: the payment provider, or the app from its own system', async () => {
		let made = await signedIn({ list: [basis({ issuer: 'stripe' })] });
		expect(html(BillingDetails)).toContain('Your invoices are emailed by the payment provider to the invoice email');
		made.stop();
		resetClient();
		made = await signedIn({ list: [basis({ issuer: null })] });
		stop = made.stop;
		expect(html(BillingDetails, { appName: 'Acme Tickets' })).toContain('Invoices are sent by Acme Tickets from its own system');
	});
});

describe('the printable billing details of one invoice', () => {
	it('shows lines, discounts, tax, totals and the buyer, says it is not an invoice, and has Print', async () => {
		const made = await signedIn();
		stop = made.stop;
		const body = html(InvoicePrint, { id: '64b000000000000000000001' });
		expect(body).toContain('data-bridge-invoice="64b000000000000000000001"');
		expect(body).toContain('Not an invoice: billing details for your records');
		expect(body).toContain('data-bridge-invoice-print');
		expect(body.match(/data-bridge-invoice-line=/g)).toHaveLength(2);
		expect(body).toContain('−€5');
		expect(body).toContain('data-bridge-invoice-deal-discount');
		expect(body).toContain('Tax (25%)');
		expect(body).toContain('€6.25');
		expect(body).toContain('€31.25');
		expect(body).toContain('Acme AB');
		expect(body).toContain('SE556677889901');
	});

	it('is served at <billing base>/invoices/<id>', () => {
		expect(parseBillingPage('invoices/64b000000000000000000001')).toBe('invoice');
		expect(billingInvoiceId('invoices/64b000000000000000000001')).toBe('64b000000000000000000001');
		expect(parseBillingPage('invoice')).toBeNull();
		expect(parseBillingPage('invoices')).toBeNull();
		expect(parseBillingPage('invoices/a/b')).toBeNull();
		expect(parseBillingPage('')).toBe('manage');
		expect(parseBillingPage('plan')).toBe('plan');
	});
});

describe('Add a card', () => {
	it('shows only while the workspace waits for a card, and only to a person with the flag', async () => {
		let made = await signedIn();
		expect(html(AddCardButton)).not.toContain('data-bridge-add-card');
		made.stop();
		resetClient();
		made = await signedIn({ details: { ...DETAILS, paysBy: { method: 'invoice', daysUntilDue: 30 } } });
		expect(html(AddCardButton)).not.toContain('data-bridge-add-card');
		made.stop();
		resetClient();
		made = await signedIn({ details: { ...DETAILS, paysBy: { method: 'card_pending', daysUntilDue: 14 } } });
		const body = html(AddCardButton);
		expect(body).toContain('data-bridge-add-card');
		expect(body).toContain('Add a card');
		expect(body).toContain('bridge-billing-portal-btn');
		made.stop();
		resetClient();
		made = await signedIn({ manage: false, details: { ...DETAILS, paysBy: { method: 'card_pending', daysUntilDue: 14 } } });
		stop = made.stop;
		expect(html(AddCardButton)).not.toContain('data-bridge-add-card');
	});

	it('asks for the provider card page with the page to come back to, and reads the return', async () => {
		const made = await signedIn({ details: { ...DETAILS, paysBy: { method: 'card_pending', daysUntilDue: 14 } } });
		stop = made.stop;
		expect(await startCardSetup('https://app.test/subscription')).toEqual({ url: 'https://checkout.stripe.test/setup/cs_1' });
		expect(made.api.cardSetups).toEqual([{ returnUrl: 'https://app.test/subscription' }]);
		expect(readCardSaved('https://app.test/subscription?stripe_card_saved=1&session_id=cs_1')).toEqual({ session: 'cs_1' });
		expect(readCardSaved('https://app.test/subscription?session_id=cs_1')).toBeNull();
		expect(readCardSaved('https://app.test/subscription?stripe_card_saved=1&session_id=bad%20id')).toBeNull();
	});
});
