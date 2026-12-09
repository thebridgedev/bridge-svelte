/**
 * The workspace's invoice bases and the payer's billing details (TBP-1016), for the billing people of the workspace:
 * `GET /invoices`, `GET /invoices/:id`, `GET /payer/details`, `PATCH /payer` and `POST /payer/card-setup` on Bridge's
 * billing endpoint, with the person's token.
 *
 * They go through auth-core's billing client (`bridge.billing.invoices`, `invoice`, `details`, `updateDetails`, `cardSetup`).
 */
import type { BillingDetails, BillingDetailsChange, Bridge, Invoice, InvoiceStatus } from '@nebulr-group/bridge-auth-core';
import { getBridge } from './client.js';
import { translator, type BridgeMessageKey } from './i18n.js';
import { resource, type ResourceStore } from './stores.js';

// The shapes are auth-core's (one name for one thing in every package); the local names stay as aliases inside the package.
export type { Invoice, InvoiceBuyer, InvoiceLine, InvoiceStatus, PaysBy } from '@nebulr-group/bridge-auth-core';
export type InvoiceBasis = Invoice;
export type PayerDetails = BillingDetails;
export type PayerChange = BillingDetailsChange;

/** The workspace's invoice bases, newest first (needs `billing:read`). */
export function listInvoices(bridge: Bridge = getBridge()): Promise<InvoiceBasis[]> {
	return bridge.billing.invoices();
}

/** One invoice basis. */
export function getInvoice(id: string, bridge: Bridge = getBridge()): Promise<InvoiceBasis> {
	return bridge.billing.invoice(id);
}

/** The payer's details: the buyer on invoices, and how the workspace pays. */
export function getPayerDetails(bridge: Bridge = getBridge()): Promise<PayerDetails> {
	return bridge.billing.details();
}

/** Changes the buyer's details (needs `billing:manage`); they apply from the next invoice. */
export function updatePayer(change: PayerChange, bridge: Bridge = getBridge()): Promise<PayerDetails> {
	return bridge.billing.updateDetails(change);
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

const STATUS_LABELS: Record<InvoiceStatus, BridgeMessageKey> = {
	open: 'billing.invoiceStatus.open',
	issued: 'billing.invoiceStatus.issued',
	paid: 'billing.invoiceStatus.paid',
	overdue: 'billing.invoiceStatus.overdue',
	given_up: 'billing.invoiceStatus.givenUp',
	void: 'billing.invoiceStatus.void',
};

/** An invoice's status in the screen's language; a status this version does not know reads as Bridge names it. */
export function invoiceStatusLabel(status: InvoiceStatus): string {
	const key = STATUS_LABELS[status];
	return key === undefined ? status : translator()(key);
}
