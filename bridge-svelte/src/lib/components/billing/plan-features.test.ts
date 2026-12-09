/**
 * A plan card lists the plan's features by name (TBP-1258). Bridge's plans answer (Billing's `planView`) gives each
 * feature as `{ key, name }`; this package once read only plain strings and showed no features at all.
 */
import { describe, expect, it } from 'vitest';
import type { Plan } from '@nebulr-group/bridge-auth-core';
import { planFeatures } from './plan-format.js';

/** One plan as Bridge's `GET /plans` answers it today (microservices/billing views.ts `planView`). */
const fromBridge = {
	key: 'pro',
	name: 'Pro',
	description: 'For growing teams',
	archived: false,
	prices: [{ currency: 'eur', interval: 'month', amount: 2900 }],
	features: [
		{ key: 'reports', name: 'Advanced reports' },
		{ key: 'sso', name: 'Single sign-on' },
		{ key: 'api', name: '' },
	],
	limits: [{ metric: 'seats', limit: 10, policy: 'hard' }],
	trial: { days: 14, cardRequired: false },
	holders: 3,
	free: false,
} as unknown as Plan;

const withFeatures = (features: unknown) => ({ ...fromBridge, features }) as unknown as Plan;

describe('planFeatures', () => {
	it("lists Bridge's features by name, in Bridge's order, and a feature without a name by its key", () => {
		expect(planFeatures(fromBridge)).toEqual([
			{ key: 'reports', name: 'Advanced reports' },
			{ key: 'sso', name: 'Single sign-on' },
			{ key: 'api', name: 'api' },
		]);
	});

	it('still reads plain feature keys', () => {
		expect(planFeatures(withFeatures(['reports', 'sso']))).toEqual([
			{ key: 'reports', name: 'reports' },
			{ key: 'sso', name: 'sso' },
		]);
	});

	it('reads a list mixing both, and skips what is not a feature', () => {
		expect(planFeatures(withFeatures(['reports', { key: 'sso', name: 'Single sign-on' }, null, 3, {}, { name: 'No key' }, '']))).toEqual([
			{ key: 'reports', name: 'reports' },
			{ key: 'sso', name: 'Single sign-on' },
		]);
	});

	it('shows a key listed twice once (the card keys its list by feature key)', () => {
		expect(planFeatures(withFeatures([{ key: 'sso', name: 'Single sign-on' }, 'sso']))).toEqual([{ key: 'sso', name: 'Single sign-on' }]);
	});

	it('still reads a map of key to name or true', () => {
		expect(planFeatures(withFeatures({ reports: 'Advanced reports', sso: true, api: false }))).toEqual([
			{ key: 'reports', name: 'Advanced reports' },
			{ key: 'sso', name: 'sso' },
		]);
	});

	it('gives nothing for a plan without features', () => {
		expect(planFeatures(withFeatures(undefined))).toEqual([]);
		expect(planFeatures(withFeatures(null))).toEqual([]);
		expect(planFeatures(withFeatures([]))).toEqual([]);
	});
});
