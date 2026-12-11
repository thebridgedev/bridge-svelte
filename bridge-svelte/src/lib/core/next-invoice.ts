/**
 * What this period's invoice comes to so far (TBP-1221), for the workspace's billing people: `GET /payer/next-invoice` on
 * Bridge's billing endpoint through auth-core's `bridge.billing.nextInvoice()`, with the person's token.
 */
import type { Bridge, NextInvoice } from '@nebulr-group/bridge-auth-core';
import { bridgeClient } from './client.js';
import { resource, type ResourceStore } from './stores.js';

/** The estimate, fetched again on every billing change; null when nothing is billed. */
export const nextInvoice: ResourceStore<NextInvoice | null> = resource((client: Bridge) => client.billing.nextInvoice(), ['billing.']);

/** How long the card waits after a count changes before it reads the estimate again, so a burst of counts is one read. */
export const NEXT_INVOICE_SETTLE_MS = 400;

/**
 * Reads the estimate again whenever a metric's count changes (the quota store's live updates, as the usage rows move).
 * Returns the stop function, for a component's `$effect`.
 */
export function watchUsageForNextInvoice(settleMs: number = NEXT_INVOICE_SETTLE_MS): () => void {
	let timer: ReturnType<typeof setTimeout> | undefined;
	let stopQuotas: (() => void) | undefined;
	const used = new Map<string, number | undefined>();
	const stopClient = bridgeClient.subscribe((client) => {
		stopQuotas?.();
		stopQuotas = undefined;
		used.clear();
		if (client === null) return;
		stopQuotas = client.quotas.subscribe((metric, snapshot) => {
			const now = snapshot?.used;
			const seen = used.has(metric);
			const before = used.get(metric);
			used.set(metric, now);
			// A count this watch has not seen yet may be newer than the one the estimate was read with (the snapshot can arrive
			// before the watch starts): read again, settled with any others. After that, only a change moves the money.
			if (seen && before === now) return;
			clearTimeout(timer);
			timer = setTimeout(() => void nextInvoice.refresh(), settleMs);
		});
	});
	return () => {
		clearTimeout(timer);
		stopQuotas?.();
		stopClient();
	};
}
