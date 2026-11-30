/**
 * Reading the billing facts again while a payment is awaited (an upgrade waiting for its payment), for when live updates
 * are off: every 4 seconds for the first two minutes, then every 30. Nothing is asked while the tab is hidden; the facts
 * are read once as soon as it is shown again, so a checkout left open in a background tab costs nothing.
 */

/** The page's visibility. In a browser, `document`; tests pass their own. */
export interface WatchedPage {
	hidden(): boolean;
	/** Calls `listener` when the page is hidden or shown; answers how to stop. */
	onVisibilityChange(listener: () => void): () => void;
}

export interface PaymentWatchOptions {
	/** Reads the facts again. A failure is tried again at the next tick. */
	refresh: () => Promise<void>;
	/** @default the browser's document, or a page that is never hidden where there is none */
	page?: WatchedPage;
}

const FAST_MS = 4_000;
const FAST_FOR_MS = 120_000;
const SLOW_EVERY_MS = 30_000;

function browserPage(): WatchedPage {
	if (typeof document === 'undefined') return { hidden: () => false, onVisibilityChange: () => () => undefined };
	return {
		hidden: () => document.visibilityState === 'hidden',
		onVisibilityChange: (listener) => {
			document.addEventListener('visibilitychange', listener);
			return () => document.removeEventListener('visibilitychange', listener);
		},
	};
}

/** Starts watching; answers how to stop. */
export function watchPayment(options: PaymentWatchOptions): () => void {
	const page = options.page ?? browserPage();
	const since = Date.now();
	let timer: ReturnType<typeof setTimeout> | undefined;
	let stopped = false;
	let missed = false;

	const ask = async (): Promise<void> => {
		try {
			await options.refresh();
		} catch {
			// Tried again at the next tick.
		}
	};
	const schedule = (): void => {
		if (stopped) return;
		timer = setTimeout(tick, Date.now() - since >= FAST_FOR_MS ? SLOW_EVERY_MS : FAST_MS);
	};
	const tick = async (): Promise<void> => {
		if (stopped) return;
		if (page.hidden()) {
			missed = true;
		} else {
			await ask();
		}
		schedule();
	};
	const stopListening = page.onVisibilityChange(() => {
		if (stopped || page.hidden() || !missed) return;
		missed = false;
		void ask();
	});
	schedule();
	return () => {
		stopped = true;
		clearTimeout(timer);
		stopListening();
	};
}
