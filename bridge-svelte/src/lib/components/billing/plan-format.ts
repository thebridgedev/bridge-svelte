/**
 * How the billing components word plans, prices and billing facts, as pure
 * functions. Amounts are in the currency's minor units (2000 EUR is 20.00 EUR).
 */
import type { BillingFacts, Plan, Price } from '@nebulr-group/bridge-auth-core';
import { translator, type BridgeMessageKey } from '../../core/i18n.js';

/** How many decimals a currency has: 2 for EUR, 0 for JPY. */
function currencyDigits(code: string): number {
	try {
		return new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits ?? 2;
	} catch {
		return 2;
	}
}

/** `2900` + `usd` → `$29`; `950` → `$9.50`. An unknown currency code reads `29 XYZ`. */
export function formatAmount(amount: number, currency: string, locale?: string): string {
	const code = currency.toUpperCase();
	const value = amount / 10 ** currencyDigits(code);
	try {
		return new Intl.NumberFormat(locale, {
			style: 'currency',
			currency: code,
			...(Number.isInteger(value) ? { minimumFractionDigits: 0 } : {}),
		}).format(value);
	} catch {
		return `${value} ${code}`;
	}
}

const PER: Readonly<Record<string, BridgeMessageKey>> = { day: 'billing.per.day', week: 'billing.per.week', month: 'billing.per.month', year: 'billing.per.year' };

/** `/ month`, after a price; nothing for a price without an interval. An interval of another kind reads as its name. */
export function intervalSuffix(price: Price): string {
	if (!price.interval) return '';
	const per = PER[price.interval];
	return per === undefined ? `/ ${price.interval}` : translator()(per);
}

/** `$29 / month`, or `Free`. */
export function formatPrice(price: Price | undefined): string {
	if (!price || price.amount === 0) return translator()('billing.free');
	const suffix = intervalSuffix(price);
	return suffix ? `${formatAmount(price.amount, price.currency)} ${suffix}` : formatAmount(price.amount, price.currency);
}

/** The cheapest price a plan has in any interval; a plan with no price and not free sorts last. */
export function minAmount(plan: Plan): number {
	if (plan.free) return 0;
	const amounts = plan.prices.map((p) => p.amount);
	return amounts.length > 0 ? Math.min(...amounts) : Number.POSITIVE_INFINITY;
}

/** A pick that costs nothing: a free plan, a plan without prices, or a zero price. */
export function isFreePick(plan: Plan, price: Price | undefined): boolean {
	return plan.free || price === undefined || price.amount === 0;
}

/** What picking a plan does, relative to the current one. */
export type PickKind = 'current' | 'choose' | 'upgrade' | 'switch';

export function pickKind(plan: Plan, current: Plan | null | undefined): PickKind {
	if (current && current.key === plan.key) return 'current';
	if (!current) return 'choose';
	return minAmount(plan) > minAmount(current) ? 'upgrade' : 'switch';
}

/** The button text for a pick. */
export function pickLabel(kind: PickKind, plan: Plan): string {
	const t = translator();
	switch (kind) {
		case 'current':
			return t('billing.pick.current');
		case 'upgrade':
			return t('billing.pick.upgrade', { plan: plan.name });
		case 'switch':
			return t('billing.pick.switch', { plan: plan.name });
		default:
			return t('billing.pick.choose', { plan: plan.name });
	}
}

/** A plan's trial length in days, or null for none. */
export function trialDays(plan: Plan): number | null {
	const trial = plan.trial;
	const days = typeof trial === 'number' ? trial : trial !== null && typeof trial === 'object' ? (trial as { days?: unknown }).days : null;
	return typeof days === 'number' && days > 0 ? days : null;
}

/**
 * The features a plan includes, for its card. Bridge sends each as `{ key, name }` (TBP-1258); a plain key, or a map
 * of key to name or `true`, still reads. A feature without a name shows its key.
 */
export function planFeatures(plan: Plan): { key: string; name: string }[] {
	const features: unknown = plan.features;
	if (Array.isArray(features)) {
		const listed: { key: string; name: string }[] = [];
		for (const feature of features as unknown[]) {
			// The card keys its list by feature key, so a key listed twice shows once.
			if (typeof feature === 'string') {
				if (feature && !listed.some((f) => f.key === feature)) listed.push({ key: feature, name: feature });
				continue;
			}
			if (feature === null || typeof feature !== 'object') continue;
			const { key, name } = feature as { key?: unknown; name?: unknown };
			if (typeof key !== 'string' || !key || listed.some((f) => f.key === key)) continue;
			listed.push({ key, name: typeof name === 'string' && name.trim() ? name : key });
		}
		return listed;
	}
	if (features === null || typeof features !== 'object') return [];
	return Object.entries(features as Record<string, unknown>)
		.filter(([, value]) => value !== false && value !== null && value !== undefined)
		.map(([key, value]) => ({ key, name: typeof value === 'string' ? value : key }));
}

/** `Mar 4, 2027`, or null for no date. */
export function formatDate(iso: string | null | undefined, locale?: string): string | null {
	if (!iso) return null;
	const date = new Date(iso);
	if (Number.isNaN(date.getTime())) return null;
	return date.toLocaleDateString(locale, { year: 'numeric', month: 'short', day: 'numeric' });
}

/** The line under the current plan's name: when the trial or period ends, or when it renews. */
export function subscriptionMeta(facts: BillingFacts | null | undefined, locale?: string): string {
	if (!facts) return '';
	const t = translator();
	if (facts.status === 'trialing') {
		const ends = formatDate(facts.trialEnd, locale);
		return ends ? t('billing.meta.trialEnds', { date: ends }) : '';
	}
	const end = formatDate(facts.periodEnd, locale);
	if (!end) return '';
	if (facts.cancelAtPeriodEnd || facts.status === 'canceled') return t('billing.ends', { date: end });
	return facts.status === 'active' ? t('billing.meta.renews', { date: end }) : '';
}

/** The status badge beside the plan's name, or null when there is nothing to say. */
export function statusBadge(facts: BillingFacts): { status: string; label: string } | null {
	const t = translator();
	if (facts.cancelAtPeriodEnd && facts.status !== 'canceled') return { status: 'ending', label: t('billing.badge.ending') };
	switch (facts.status) {
		case 'trialing':
			return { status: 'trialing', label: t('billing.badge.trialing') };
		case 'active':
			return { status: 'active', label: t('billing.badge.active') };
		case 'past_due':
			return { status: 'past_due', label: t('billing.badge.pastDue') };
		case 'canceled':
			return { status: 'canceled', label: t('billing.badge.canceled') };
		default:
			return null;
	}
}
