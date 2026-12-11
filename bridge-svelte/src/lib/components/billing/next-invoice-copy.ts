/**
 * How the next-invoice card words Billing's estimate (TBP-1221), as pure functions: each line with what it is, the extras
 * nothing prices, the deal discount, tax and the total, and the line that says when and how much. Amounts are in the
 * currency's minor units, as Billing answers them.
 */
import type { NextInvoice, NextInvoiceLine, UnpricedExtra } from '@nebulr-group/bridge-auth-core';
import { translator, type BridgeMessageKey } from '../../core/i18n.js';
import { formatDate } from './plan-format.js';
import { metricName } from './quota-copy.js';

/** How many decimals a currency has: 2 for EUR, 0 for JPY. */
function digitsOf(code: string): number {
	try {
		return new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits ?? 2;
	} catch {
		return 2;
	}
}

/** An amount in minor units as money, always with the currency's decimals: `1200` EUR → `€12.00`. A unit price may be a fraction of a cent: `0.5` → `€0.005`. */
export function money(minor: number, currency: string, locale?: string): string {
	const code = currency.toUpperCase();
	const digits = digitsOf(code);
	const value = minor / 10 ** digits;
	const needed = Math.min(6, Math.max(digits, (String(value).split('.')[1] ?? '').length));
	try {
		return new Intl.NumberFormat(locale, { style: 'currency', currency: code, minimumFractionDigits: digits, maximumFractionDigits: needed }).format(value);
	} catch {
		return `${value.toFixed(digits)} ${code}`;
	}
}

export interface NextInvoiceRow {
	/** The line's key (the plan's, the add-on's or the metric's), for tests and styling. */
	readonly key: string;
	readonly kind: NextInvoiceLine['kind'] | 'unpriced';
	/** What it is: `Pro`, `Phone hotline × 2`, `QR codes`. */
	readonly name: string;
	/** What makes the amount, under the name: `2 extra × €1.00`, `50 % off`; empty when the name says it all. */
	readonly detail: string;
	/** The amount (`€2.00`), or why there is none (`Not billed`, `No price set`). */
	readonly amount: string;
	/** Whether `amount` is money; an extra nothing prices is not. */
	readonly priced: boolean;
}

export interface NextInvoiceCopy {
	/** `Next invoice on Jan 8, 2027: about €12.00 so far, excl. tax` */
	readonly summary: string;
	readonly rows: readonly NextInvoiceRow[];
	/** `−€2.45`, or null without a deal discount. */
	readonly dealDiscount: string | null;
	readonly subtotal: string;
	/** `VAT 25 %`, `€6.01`; or null when the tax is not known (the total is then before tax). */
	readonly tax: { readonly label: string; readonly amount: string } | null;
	readonly total: string;
	/** `Excl. tax` when Billing does not know the tax; null when the total includes it. */
	readonly taxNote: string | null;
}

const KIND: Record<NextInvoiceLine['kind'], BridgeMessageKey> = { plan: 'billing.line.plan', addon: 'billing.line.addon', usage: 'billing.line.usage', proration: 'billing.line.planChange' };

/** The kind of a row, in words: `Plan`, `Add-on`, `Usage`, `Plan change`, `Not on the invoice`. */
export function rowKind(row: NextInvoiceRow): string {
	const key = row.kind === 'unpriced' ? 'billing.line.unpriced' : KIND[row.kind];
	return key === undefined ? row.kind : translator()(key);
}

function discountOf(line: NextInvoiceLine, currency: string): string {
	const off = line.discount;
	if (!off) return '';
	if (off.percentOff !== null && off.percentOff !== undefined) return translator()('billing.next.percentOff', { percent: off.percentOff });
	if (off.amountOff !== null && off.amountOff !== undefined) return translator()('billing.next.amountOff', { amount: money(off.amountOff, currency) });
	return '';
}

function lineRow(line: NextInvoiceLine, currency: string, names: Readonly<Record<string, string>>): NextInvoiceRow {
	const amount = money(line.amount, currency);
	if (line.kind === 'usage') {
		const name = names[line.key] ?? (line.name && line.name !== line.key ? line.name : metricName(line.key));
		const unit = line.unitAmount === undefined ? null : money(Number(line.unitAmount), currency);
		const extra = line.quantity.toLocaleString();
		const t = translator();
		return { key: line.key, kind: 'usage', name, detail: unit === null ? t('billing.extra', { count: extra }) : t('billing.next.extraAt', { count: extra, unit }), amount, priced: true };
	}
	const name = line.kind === 'addon' && line.quantity > 1 ? `${line.name} × ${line.quantity.toLocaleString()}` : line.name;
	return { key: line.key, kind: line.kind, name, detail: discountOf(line, currency), amount, priced: true };
}

function unpricedRow(extra: UnpricedExtra, names: Readonly<Record<string, string>>): NextInvoiceRow {
	const name = names[extra.metric] ?? (extra.name && extra.name !== extra.metric ? extra.name : metricName(extra.metric));
	const t = translator();
	return {
		key: extra.metric,
		kind: 'unpriced',
		name,
		detail: t('billing.extra', { count: extra.extra.toLocaleString() }),
		amount: extra.reason === 'not_billed' ? t('billing.next.notBilled') : t('billing.next.noPrice'),
		priced: false,
	};
}

/**
 * The card's words for an estimate. `names` names metrics in the app's own words, by key, over their names in Bridge
 * (as `CurrentUsage`'s `labels`).
 */
export function nextInvoiceCopy(estimate: NextInvoice, names: Readonly<Record<string, string>> = {}, locale?: string): NextInvoiceCopy {
	const { currency } = estimate;
	const known = estimate.tax.basisPoints !== null && estimate.tax.basisPoints !== undefined;
	const total = money(estimate.total, currency, locale);
	const date = formatDate(estimate.billedOn, locale);
	const t = translator();
	const tax = known ? '' : t('billing.next.exclTaxSuffix');
	const summary = date ? t('billing.next.summaryOn', { date, total, tax }) : t('billing.next.summary', { total, tax });
	return {
		summary,
		rows: [...estimate.lines.map((line) => lineRow(line, currency, names)), ...estimate.unpriced.map((each) => unpricedRow(each, names))],
		dealDiscount: estimate.dealDiscount > 0 ? `−${money(estimate.dealDiscount, currency, locale)}` : null,
		subtotal: money(estimate.subtotal, currency, locale),
		tax: known ? { label: t('billing.next.tax', { rate: ((estimate.tax.basisPoints as number) / 100).toLocaleString(locale) }), amount: money(estimate.tax.amount, currency, locale) } : null,
		total,
		taxNote: known ? null : t('billing.next.exclTax'),
	};
}
