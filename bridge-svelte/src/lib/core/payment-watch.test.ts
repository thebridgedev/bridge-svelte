import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { watchPayment } from './payment-watch.js';

/** A page whose visibility the test sets, as `document.visibilityState` and its `visibilitychange` event. */
function page() {
	let hidden = false;
	const listeners = new Set<() => void>();
	return {
		hidden: () => hidden,
		onVisibilityChange: (listener: () => void) => {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		set(next: boolean) {
			hidden = next;
			for (const listener of listeners) listener();
		},
		listening: () => listeners.size,
	};
}

describe('watching for an awaited payment', () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it('asks every 4 seconds for two minutes, then every 30', async () => {
		const refresh = vi.fn(async () => undefined);
		const stop = watchPayment({ refresh, page: page() });
		await vi.advanceTimersByTimeAsync(120_000);
		expect(refresh).toHaveBeenCalledTimes(30);
		await vi.advanceTimersByTimeAsync(60_000);
		expect(refresh).toHaveBeenCalledTimes(32);
		stop();
	});

	it('asks nothing while the tab is hidden, and once at once when it is shown again', async () => {
		const refresh = vi.fn(async () => undefined);
		const tab = page();
		const stop = watchPayment({ refresh, page: tab });
		await vi.advanceTimersByTimeAsync(8_000);
		expect(refresh).toHaveBeenCalledTimes(2);
		tab.set(true);
		await vi.advanceTimersByTimeAsync(600_000);
		expect(refresh).toHaveBeenCalledTimes(2);
		tab.set(false);
		await vi.advanceTimersByTimeAsync(0);
		expect(refresh).toHaveBeenCalledTimes(3);
		stop();
	});

	it('stops for good when stopped, and stops listening to the tab', async () => {
		const refresh = vi.fn(async () => undefined);
		const tab = page();
		const stop = watchPayment({ refresh, page: tab });
		await vi.advanceTimersByTimeAsync(4_000);
		stop();
		tab.set(true);
		tab.set(false);
		await vi.advanceTimersByTimeAsync(600_000);
		expect(refresh).toHaveBeenCalledTimes(1);
		expect(tab.listening()).toBe(0);
	});

	it('tries again at the next tick when a refresh fails', async () => {
		const refresh = vi.fn(async () => {
			throw new Error('offline');
		});
		const stop = watchPayment({ refresh, page: page() });
		await vi.advanceTimersByTimeAsync(8_000);
		expect(refresh).toHaveBeenCalledTimes(2);
		stop();
	});
});
