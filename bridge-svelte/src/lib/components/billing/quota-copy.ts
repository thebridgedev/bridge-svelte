/** What `QuotaBanner` says, as a pure decision: where a quota sits, and the words for it. */
import type { QuotaSnapshot } from '@nebulr-group/bridge-auth-core';
import { translator } from '../../core/i18n.js';
import { warningOf } from '../../core/quota.js';

export type QuotaBannerState = 'hidden' | 'approaching' | 'critical' | 'reached' | 'over' | 'metered';

export interface QuotaBannerCopy {
	readonly title: string;
	readonly body: string;
	readonly cta?: string;
}

/** Where a snapshot sits. A metered quota bills instead of blocking and keeps its own words; exactly at a hard limit is `reached`, not "approaching". */
export function quotaBannerState(snapshot: QuotaSnapshot | undefined | null): QuotaBannerState {
	if (snapshot === undefined || snapshot === null) return 'hidden';
	const level = warningOf(snapshot);
	if (snapshot.policy === 'metered') return level !== null || (snapshot.overcap ?? snapshot.used > snapshot.limit) ? 'metered' : 'hidden';
	if (snapshot.limit > 0 && snapshot.used > snapshot.limit) return 'over';
	if (snapshot.limit > 0 && snapshot.used >= snapshot.limit) return 'reached';
	return level === 'critical' ? 'critical' : level === 'approaching' ? 'approaching' : 'hidden';
}

/** An amount of money as `$1.00` or `1.00 SEK`. */
export function formatCost(amount: number | undefined, currency: string | undefined): string {
	if (amount === undefined) return '';
	const code = (currency ?? '').toUpperCase();
	try {
		return new Intl.NumberFormat(undefined, { style: 'currency', currency: code || 'USD' }).format(amount);
	} catch {
		return `${amount.toFixed(2)}${code ? ` ${code}` : ''}`;
	}
}

function memberBody(label: string, state: 'over' | 'reached' | 'critical' | 'approaching'): string {
	const t = translator();
	const owner = t('billing.quota.contactOwner');
	switch (state) {
		case 'over':
			return `${t('billing.quota.memberOver', { label })} ${owner}`;
		case 'reached':
			return `${t('billing.quota.memberReached', { label })} ${owner}`;
		case 'critical':
			return `${t('billing.quota.memberApproaching', { label })} ${owner}`;
		case 'approaching':
			return t('billing.quota.memberApproaching', { label });
	}
}

export function quotaBannerCopy(snapshot: QuotaSnapshot | undefined | null, admin: boolean, label: string): QuotaBannerCopy {
	const state = quotaBannerState(snapshot);
	if (snapshot === undefined || snapshot === null || state === 'hidden') return { title: '', body: '' };
	const t = translator();

	if (state === 'metered') {
		const over = snapshot.limit > 0 ? Math.max(0, snapshot.used - snapshot.limit) : snapshot.used;
		const cost = formatCost(snapshot.overageEstimate, snapshot.currency);
		const estimate = cost ? t('billing.quota.estimate', { cost }) : '';
		if (snapshot.limit > 0) {
			if (over > 0) return { title: t('billing.quota.overageTitle', { label }), body: t('billing.quota.overageBody', { over: over.toLocaleString(), limit: snapshot.limit.toLocaleString(), estimate }) };
			const unit = formatCost(snapshot.unitAmount, snapshot.currency);
			return {
				title: t('billing.quota.includedTitle', { label }),
				body: t('billing.quota.includedBody', { used: snapshot.used.toLocaleString(), limit: snapshot.limit.toLocaleString(), unit: unit ? t('billing.quota.unitPrice', { unit }) : '' }),
			};
		}
		return { title: t('billing.quota.usageTitle', { label }), body: t('billing.quota.usageBody', { used: snapshot.used.toLocaleString(), label, estimate }) };
	}

	const used = snapshot.used.toLocaleString();
	const limit = snapshot.limit.toLocaleString();
	const left = Math.max(0, snapshot.remaining).toLocaleString();
	const cta = t('billing.upgrade');
	switch (state) {
		case 'over':
			return admin
				? { title: t('billing.quota.overTitle', { label }), body: t('billing.quota.overBody', { used, limit }), cta }
				: { title: t('billing.quota.overTitle', { label }), body: memberBody(label, 'over') };
		case 'reached':
			return admin
				? { title: t('billing.quota.reachedTitle', { label }), body: t('billing.quota.reachedBody', { limit }), cta }
				: { title: t('billing.quota.reachedTitle', { label }), body: memberBody(label, 'reached') };
		case 'critical':
			return admin
				? { title: t('billing.quota.nearTitle', { label }), body: t('billing.quota.nearBody', { used, limit, left }), cta }
				: { title: t('billing.quota.nearTitle', { label }), body: memberBody(label, 'critical') };
		default:
			return admin
				? { title: t('billing.quota.approachingTitle', { label }), body: t('billing.quota.approachingBody', { used, limit, left }), cta }
				: { title: t('billing.quota.approachingTitle', { label }), body: memberBody(label, 'approaching') };
	}
}

/** One metric's line on the subscription page's usage card (`CurrentUsage`). */
export interface UsageLine {
	/** `4 of 3 included` (metered), `4 of 5` (hard limit), `4 used` (per unit from the first, or no limit). */
	readonly amount: string;
	/** What it comes to: `1 extra · $1.00 on the next invoice`, `$1.00 each after that`, `Limit reached`; '' for nothing. */
	readonly note: string;
	/** How full the bar is, 0 to 100; null for no bar (no limit, or priced from the first unit). */
	readonly percent: number | null;
	/** `near` from 80%, `full` at a hard limit, `extra` once metered use passes what is included. */
	readonly state: 'ok' | 'near' | 'full' | 'extra';
}

/**
 * A metric's numbers for the usage card, from its live snapshot. A metered metric says what is included and what the
 * extra comes to on the next invoice; a hard limit says how much of it is used, without a price.
 */
export function usageLine(snapshot: QuotaSnapshot): UsageLine {
	const { used, limit } = snapshot;
	const t = translator();
	const n = (value: number) => value.toLocaleString();
	const percent = limit > 0 ? Math.max(0, Math.min(100, Math.round((used / limit) * 100))) : null;
	const near = percent !== null && percent >= 80;

	if (snapshot.policy === 'metered') {
		const extra = limit > 0 ? Math.max(0, used - limit) : used;
		const unit = formatCost(snapshot.unitAmount, snapshot.currency);
		const estimate = snapshot.overageEstimate ?? (snapshot.unitAmount === undefined ? undefined : extra * snapshot.unitAmount);
		const cost = formatCost(estimate, snapshot.currency);
		if (limit <= 0) {
			return {
				amount: t('billing.usage.used', { used: n(used) }),
				note: used > 0 && cost ? t('billing.usage.onNextInvoice', { cost }) : unit ? t('billing.usage.each', { unit }) : '',
				percent: null,
				state: used > 0 ? 'extra' : 'ok',
			};
		}
		const amount = t('billing.usage.ofIncluded', { used: n(used), limit: n(limit) });
		if (extra > 0) return { amount, note: cost ? t('billing.usage.extraOnNextInvoice', { count: n(extra), cost }) : t('billing.extra', { count: n(extra) }), percent, state: 'extra' };
		return { amount, note: unit ? t('billing.usage.eachAfter', { unit }) : '', percent, state: near ? 'near' : 'ok' };
	}

	const amount = t('billing.usage.of', { used: n(used), limit: n(limit) });
	if (used >= limit) return { amount, note: used > limit ? t('billing.usage.overLimit') : t('billing.usage.limitReached'), percent: limit > 0 ? 100 : null, state: 'full' };
	return { amount, note: '', percent, state: near ? 'near' : 'ok' };
}

/** A metric the plan counts without a limit: what is used, from the billing facts. */
export function unlimitedUsageLine(used: number | undefined): UsageLine {
	const t = translator();
	return { amount: used === undefined ? t('billing.usage.noLimit') : t('billing.usage.used', { used: used.toLocaleString() }), note: used === undefined ? '' : t('billing.usage.noLimit'), percent: null, state: 'ok' };
}

/** A metric key as a name, when the app gives none: `qr_codes` → `Qr codes`. */
export function metricName(metric: string): string {
	const words = metric.replace(/[_\-.]+/g, ' ').trim();
	return words ? words.charAt(0).toUpperCase() + words.slice(1) : metric;
}
