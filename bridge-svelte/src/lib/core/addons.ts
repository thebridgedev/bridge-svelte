/**
 * Add-ons next to the plan (TBP-819): the add-ons on offer, and one added to or taken off the workspace's plan. They go
 * through auth-core's billing client (`bridge.billing.addons`, `addAddon`, `removeAddon`); which ones the workspace holds
 * is in its billing facts (`addons`).
 */
import type { Addon, BillingFacts, Bridge, Plan, PlanChange, Price, WorkspaceAddon } from '@nebulr-group/bridge-auth-core';
import { getBridge } from './client.js';
import { resource, type ResourceStore } from './stores.js';

export type { Addon, WorkspaceAddon } from '@nebulr-group/bridge-auth-core';

/** The add-ons on offer, fetched again on every billing change. */
export const addons: ResourceStore<readonly Addon[]> = resource((client) => client.billing.addons(), ['billing.']);

/** Adds an add-on to the workspace's plan: a checkout, the subscription changed and paid now, or done. */
export function addAddon(key: string, bridge: Bridge = getBridge()): Promise<PlanChange> {
	return bridge.billing.addAddon(key);
}

/** Takes an add-on off: a paid one ends at the end of the period. */
export function removeAddon(key: string, bridge: Bridge = getBridge()): Promise<PlanChange> {
	return bridge.billing.removeAddon(key);
}

/** What the workspace holds of an add-on, from its facts; null when it holds none. */
export function heldAddon(facts: BillingFacts | null | undefined, key: string): WorkspaceAddon | null {
	return facts?.addons?.find((each) => each.key === key) ?? null;
}

/**
 * The add-on's price to show: the recurring one in the current plan's currency and interval, else one in its currency,
 * else the first recurring one, else the first.
 */
export function addonPrice(addon: Addon, plan: Plan | null | undefined): Price | undefined {
	const planPrice = plan?.prices.find((price) => price.amount > 0) ?? plan?.prices[0];
	const recurring = addon.prices.filter((price) => price.interval);
	return (
		recurring.find((price) => price.currency.toUpperCase() === planPrice?.currency.toUpperCase() && price.interval === planPrice?.interval) ??
		recurring.find((price) => price.currency.toUpperCase() === planPrice?.currency.toUpperCase()) ??
		recurring[0] ??
		addon.prices[0]
	);
}
