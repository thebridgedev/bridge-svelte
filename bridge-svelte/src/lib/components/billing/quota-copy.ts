/** What `QuotaBanner` says, as a pure decision: where a quota sits, and the words for it. */
import type { QuotaSnapshot } from '@nebulr-group/bridge-auth-core';
import { warningOf } from '../../core/quota.js';

export type QuotaBannerState = 'hidden' | 'approaching' | 'critical' | 'reached' | 'over' | 'metered';

export interface QuotaBannerCopy {
	readonly title: string;
	readonly body: string;
	readonly cta?: string;
}

const OWNER = 'Contact your workspace owner.';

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
	switch (state) {
		case 'over':
			return `Your workspace is over its ${label} cap. ${OWNER}`;
		case 'reached':
			return `Your workspace has reached its ${label} limit. ${OWNER}`;
		case 'critical':
			return `Your workspace is approaching its ${label} cap. ${OWNER}`;
		case 'approaching':
			return `Your workspace is approaching its ${label} cap.`;
	}
}

export function quotaBannerCopy(snapshot: QuotaSnapshot | undefined | null, admin: boolean, label: string): QuotaBannerCopy {
	const state = quotaBannerState(snapshot);
	if (snapshot === undefined || snapshot === null || state === 'hidden') return { title: '', body: '' };

	if (state === 'metered') {
		const over = snapshot.limit > 0 ? Math.max(0, snapshot.used - snapshot.limit) : snapshot.used;
		const cost = formatCost(snapshot.overageEstimate, snapshot.currency);
		const estimate = cost ? ` · ~${cost} estimated this period` : '';
		if (snapshot.limit > 0) {
			if (over > 0) return { title: `${label} overage`, body: `${over.toLocaleString()} over your ${snapshot.limit.toLocaleString()} included${estimate}.` };
			const unit = formatCost(snapshot.unitAmount, snapshot.currency);
			return {
				title: `${label} approaching included limit`,
				body: `You've used ${snapshot.used.toLocaleString()} of ${snapshot.limit.toLocaleString()} included${unit ? ` — extra usage is billed at ${unit}/unit` : ''}.`,
			};
		}
		return { title: `${label} usage`, body: `${snapshot.used.toLocaleString()} ${label}${estimate}.` };
	}

	const used = snapshot.used.toLocaleString();
	const limit = snapshot.limit.toLocaleString();
	const left = Math.max(0, snapshot.remaining).toLocaleString();
	switch (state) {
		case 'over':
			return admin
				? { title: `${label} over cap`, body: `You've used ${used} of ${limit}. Upgrade your plan to add headroom.`, cta: 'Upgrade' }
				: { title: `${label} over cap`, body: memberBody(label, 'over') };
		case 'reached':
			return admin
				? { title: `${label} limit reached`, body: `You've used all ${limit} on your plan. Upgrade your plan to add more.`, cta: 'Upgrade' }
				: { title: `${label} limit reached`, body: memberBody(label, 'reached') };
		case 'critical':
			return admin
				? { title: `${label} near cap`, body: `You've used ${used} of ${limit} (${left} left). Upgrade to avoid hitting the cap.`, cta: 'Upgrade' }
				: { title: `${label} near cap`, body: memberBody(label, 'critical') };
		default:
			return admin
				? { title: `${label} approaching cap`, body: `You've used ${used} of ${limit} (${left} left).`, cta: 'Upgrade' }
				: { title: `${label} approaching cap`, body: memberBody(label, 'approaching') };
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
	const n = (value: number) => value.toLocaleString();
	const percent = limit > 0 ? Math.max(0, Math.min(100, Math.round((used / limit) * 100))) : null;
	const near = percent !== null && percent >= 80;

	if (snapshot.policy === 'metered') {
		const extra = limit > 0 ? Math.max(0, used - limit) : used;
		const unit = formatCost(snapshot.unitAmount, snapshot.currency);
		const estimate = snapshot.overageEstimate ?? (snapshot.unitAmount === undefined ? undefined : extra * snapshot.unitAmount);
		const cost = formatCost(estimate, snapshot.currency);
		if (limit <= 0) {
			return { amount: `${n(used)} used`, note: used > 0 && cost ? `${cost} on the next invoice` : unit ? `${unit} each` : '', percent: null, state: used > 0 ? 'extra' : 'ok' };
		}
		const amount = `${n(used)} of ${n(limit)} included`;
		if (extra > 0) return { amount, note: cost ? `${n(extra)} extra · ${cost} on the next invoice` : `${n(extra)} extra`, percent, state: 'extra' };
		return { amount, note: unit ? `${unit} each after that` : '', percent, state: near ? 'near' : 'ok' };
	}

	const amount = `${n(used)} of ${n(limit)}`;
	if (used >= limit) return { amount, note: used > limit ? 'Over the limit' : 'Limit reached', percent: limit > 0 ? 100 : null, state: 'full' };
	return { amount, note: '', percent, state: near ? 'near' : 'ok' };
}

/** A metric the plan counts without a limit: what is used, from the billing facts. */
export function unlimitedUsageLine(used: number | undefined): UsageLine {
	return { amount: used === undefined ? 'No limit' : `${used.toLocaleString()} used`, note: used === undefined ? '' : 'No limit', percent: null, state: 'ok' };
}

/** A metric key as a name, when the app gives none: `qr_codes` → `Qr codes`. */
export function metricName(metric: string): string {
	const words = metric.replace(/[_\-.]+/g, ' ').trim();
	return words ? words.charAt(0).toUpperCase() + words.slice(1) : metric;
}
