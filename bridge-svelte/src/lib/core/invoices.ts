/**
 * The workspace's invoice bases and the payer's billing details (TBP-1016), for the billing people of the workspace:
 * `GET /invoices`, `GET /invoices/:id`, `GET /payer/details`, `PATCH /payer` and `POST /payer/card-setup` on Bridge's
 * billing endpoint, with the person's token.
 *
 * auth-core's billing client has no calls for these yet, so they go through `bridge.fetch` (the person's token, to
 * Bridge's own billing endpoint only). When auth-core gains them, this file calls those instead.
 */
import type { Bridge } from '@nebulr-group/bridge-auth-core';
import { getBridge } from './client.js';
import { resource, type ResourceStore } from './stores.js';

/** Amounts are in the currency's minor units. */
export interface InvoiceLine {
	readonly kind: 'plan' | 'addon' | 'usage';
	readonly key: string;
	readonly name: string;
	readonly quantity: number;
	readonly listAmount: number;
	readonly amount: number;
	readonly discount?: number | null;
}

export type InvoiceStatus = 'open' | 'issued' | 'paid' | 'overdue' | 'given_up' | 'void';

export interface InvoiceBuyer {
	readonly name: string | null;
	readonly address: string | null;
	readonly taxId: string | null;
	readonly invoiceEmail: string | null;
	readonly country: string | null;
}

/** One period's invoice basis: what Bridge worked out, and what the issuing system reported about it. */
export interface InvoiceBasis {
	readonly id: string;
	readonly period: { readonly start: string | null; readonly end: string | null };
	readonly plan: string | null;
	readonly currency: string;
	readonly lines: readonly InvoiceLine[];
	readonly dealDiscount: number | null;
	readonly tax: { readonly basisPoints: number; readonly amount: number } | null;
	readonly subtotal: number;
	readonly total: number;
	readonly buyer: InvoiceBuyer | null;
	readonly collection: 'card' | 'invoice';
	readonly daysUntilDue: number | null;
	readonly status: InvoiceStatus;
	readonly final: boolean;
	/** The system that issues the invoice: a payment provider's name, or null when the app issues it itself. */
	readonly issuer: string | null;
	readonly issued: { readonly by?: string | null; readonly number: string; readonly issuedAt: string | null; readonly dueAt: string | null; readonly url: string | null } | null;
	readonly paidAt: string | null;
}

export type PaysBy = { readonly method: 'card'; readonly cardAddedAt?: string | null } | { readonly method: 'invoice' | 'card_pending'; readonly daysUntilDue?: number | null };

export interface PayerDetails {
	readonly email: string | null;
	readonly name: string | null;
	readonly country: string | null;
	readonly trials: readonly string[];
	readonly address: string | null;
	readonly taxId: string | null;
	readonly invoiceEmail: string | null;
	readonly deal: unknown;
	readonly paysBy: PaysBy | null;
}

export type PayerChange = Partial<Pick<PayerDetails, 'name' | 'address' | 'taxId' | 'invoiceEmail' | 'country'>>;

/** A refused call: its HTTP status and Bridge's message. */
export class BillingCallError extends Error {
	constructor(
		readonly status: number,
		message: string,
	) {
		super(message);
		this.name = 'BillingCallError';
	}
}

async function call<T>(bridge: Bridge, method: 'GET' | 'POST' | 'PATCH', path: string, body?: unknown): Promise<T> {
	const base = bridge.metadata().endpoints.billing;
	if (base === undefined) throw new BillingCallError(0, 'This issuer does not offer billing.');
	const response = await bridge.fetch(`${base}${path}`, {
		method,
		headers: body === undefined ? { accept: 'application/json' } : { accept: 'application/json', 'content-type': 'application/json' },
		...(body === undefined ? {} : { body: JSON.stringify(body) }),
	});
	if (!response.ok) {
		let message = response.statusText;
		try {
			const problem = (await response.json()) as { message?: unknown; detail?: unknown; title?: unknown };
			const said = problem.message ?? problem.detail ?? problem.title;
			if (typeof said === 'string' && said !== '') message = said;
		} catch {
			// Not JSON: the status text.
		}
		throw new BillingCallError(response.status, message);
	}
	return (await response.json()) as T;
}

/** The workspace's invoice bases, newest first (needs `billing:read`). */
export function listInvoices(bridge: Bridge = getBridge()): Promise<InvoiceBasis[]> {
	return call<InvoiceBasis[]>(bridge, 'GET', '/invoices');
}

/** One invoice basis. */
export function getInvoice(id: string, bridge: Bridge = getBridge()): Promise<InvoiceBasis> {
	return call<InvoiceBasis>(bridge, 'GET', `/invoices/${encodeURIComponent(id)}`);
}

/** The payer's details: the buyer on invoices, and how the workspace pays. */
export function getPayerDetails(bridge: Bridge = getBridge()): Promise<PayerDetails> {
	return call<PayerDetails>(bridge, 'GET', '/payer/details');
}

/** Changes the buyer's details (needs `billing:manage`); they apply from the next invoice. */
export function updatePayer(change: PayerChange, bridge: Bridge = getBridge()): Promise<PayerDetails> {
	return call<PayerDetails>(bridge, 'PATCH', '/payer', change);
}

/** The payment provider's page where a workspace waiting for a card adds one. */
export function startCardSetup(returnUrl: string, bridge: Bridge = getBridge()): Promise<{ url: string }> {
	return call<{ url: string }>(bridge, 'POST', '/payer/card-setup', { returnUrl });
}

/** Whether a refusal says the person may not read this (no `billing:read`): the section then shows nothing. */
export function isForbidden(error: unknown): boolean {
	return error instanceof BillingCallError && (error.status === 401 || error.status === 403);
}

/** The workspace's invoice bases, fetched again on every billing change. */
export const invoices: ResourceStore<InvoiceBasis[]> = resource((client) => listInvoices(client), ['billing.']);

/** The payer's details, fetched again on every billing change. */
export const payerDetails: ResourceStore<PayerDetails> = resource((client) => getPayerDetails(client), ['billing.']);

/** Reads a return from the provider's card page: `stripe_card_saved=1&session_id=…`, or null. */
export function readCardSaved(url: string): { readonly session: string } | null {
	let parsed: URL;
	try {
		parsed = new URL(url);
	} catch {
		return null;
	}
	if (parsed.searchParams.get('stripe_card_saved') !== '1') return null;
	const session = parsed.searchParams.get('session_id');
	return session !== null && /^[A-Za-z0-9_-]{1,255}$/.test(session) ? { session } : null;
}

const STATUS_LABELS: Record<InvoiceStatus, string> = {
	open: 'Open',
	issued: 'Issued',
	paid: 'Paid',
	overdue: 'Overdue',
	given_up: 'Given up',
	void: 'Void',
};

export function invoiceStatusLabel(status: InvoiceStatus): string {
	return STATUS_LABELS[status] ?? status;
}
