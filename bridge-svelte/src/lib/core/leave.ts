/**
 * Leaving for another site's page, such as Bridge's hosted sign-in page,
 * with a full navigation that is asked for again when it does not happen.
 *
 * WebKit (Safari's engine) sometimes never finishes a navigation to a page
 * that answers with `Cross-Origin-Opener-Policy: same-origin`, as Bridge's
 * hosted sign-in page does: the page's request is answered, but the browser
 * stays on the page that left, for good (TBP-987). Measured in Playwright's
 * WebKit, four tabs at once: 1 hop in 200 to 400 stayed; none without the
 * header, none in Chromium or Firefox. Asking for the same navigation again
 * ends it: in 800 hops, the 3 that stayed all arrived on the second ask.
 *
 * So the page asks again if it is still here after a moment (3 s, then 6 s),
 * and never once it is being left (`pagehide`: the browser has taken the
 * new page). The address is the same each time, so a second ask is only
 * the same request again.
 */

/** How long a page waits before asking again for a navigation that did not happen: one wait per new ask. */
export const LEAVE_AGAIN_AFTER_MS: readonly number[] = [3_000, 6_000];

/** What `leaveFor` uses of the browser (the window, in a page). */
export interface LeavingWindow {
	readonly location: { assign(url: string): void; replace(url: string): void };
	addEventListener(type: 'pagehide', listener: () => void): void;
	removeEventListener(type: 'pagehide', listener: () => void): void;
	setTimeout(handler: () => void, ms: number): unknown;
	clearTimeout(id: unknown): void;
}

export interface LeaveOptions {
	/** Replace this page's history entry (`location.replace`), as a hop through a page the person never needs again. @default false */
	readonly replace?: boolean;
	/** The waits before each new ask. @default LEAVE_AGAIN_AFTER_MS */
	readonly againAfterMs?: readonly number[];
	/** The browser. @default the page's window */
	readonly window?: LeavingWindow;
}

/**
 * Sends the browser to `url` (`location.assign`, or `location.replace` with
 * `replace`), and again after each wait while this page is still here.
 * Answers a function that stops asking again (a page that stays on purpose).
 */
export function leaveFor(url: string, options: LeaveOptions = {}): () => void {
	const browser = options.window ?? (window as unknown as LeavingWindow);
	const waits = options.againAfterMs ?? LEAVE_AGAIN_AFTER_MS;
	const go = (): void => (options.replace === true ? browser.location.replace(url) : browser.location.assign(url));
	let timer: unknown = null;
	let stopped = false;
	const stop = (): void => {
		stopped = true;
		if (timer !== null) browser.clearTimeout(timer);
		timer = null;
		browser.removeEventListener('pagehide', stop);
	};
	const askAgainAfter = (index: number): void => {
		const wait = waits[index];
		if (wait === undefined) return stop();
		timer = browser.setTimeout(() => {
			timer = null;
			if (stopped) return;
			go();
			askAgainAfter(index + 1);
		}, wait);
	};
	browser.addEventListener('pagehide', stop);
	go();
	askAgainAfter(0);
	return stop;
}
