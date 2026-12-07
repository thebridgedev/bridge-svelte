/**
 * The workspace's invoice bases and the payer's billing details (TBP-1016), for the billing people of the workspace:
 * `GET /invoices`, `GET /invoices/:id`, `GET /payer/details`, `PATCH /payer` and `POST /payer/card-setup` on Bridge's
 * billing endpoint, with the person's token.
 *
 * They go through auth-core's billing client (`bridge.billing.invoices`, `invoice`, `details`, `updateDetails`, `cardSetup`).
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

/** The workspace's invoice bases, newest first (needs `billing:read`). */
export function listInvoices(bridge: Bridge = getBridge()): Promise<InvoiceBasis[]> {
	return bridge.billing.invoices() as Promise<InvoiceBasis[]>;
}

/** One invoice basis. */
export function getInvoice(id: string, bridge: Bridge = getBridge()): Promise<InvoiceBasis> {
	return bridge.billing.invoice(id) as Promise<InvoiceBasis>;
}

/** The payer's details: the buyer on invoices, and how the workspace pays. */
export function getPayerDetails(bridge: Bridge = getBridge()): Promise<PayerDetails> {
	return bridge.billing.details() as unknown as Promise<PayerDetails>;
}

/** Changes the buyer's details (needs `billing:manage`); they apply from the next invoice. */
export function updatePayer(change: PayerChange, bridge: Bridge = getBridge()): Promise<PayerDetails> {
	return bridge.billing.updateDetails(change) as unknown as Promise<PayerDetails>;
}

/**
 * The payment provider's page where a workspace waiting for a card adds one. The return address is the billing page's own
 * named here (Add a card sends the page it is on), else the app's `billingReturn`, as for checkout and the portal.
 */
export function startCardSetup(returnUrl?: string, bridge: Bridge = getBridge()): Promise<{ url: string }> {
	return bridge.billing.cardSetup(returnUrl);
}

/** Whether a refusal says the person may not read this (no `billing:read`): the section then shows nothing. */
export function isForbidden(error: unknown): boolean {
	const status = (error as { status?: unknown } | null)?.status;
	return status === 401 || status === 403;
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
