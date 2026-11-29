import { describe, expect, it } from 'vitest';
import { LEAVE_AGAIN_AFTER_MS, leaveFor, type LeavingWindow } from './leave.js';

// TBP-987: a page that leaves for the hosted sign-in page asks again while it is still here, and stops once it is left.
function fakeWindow() {
	const asked: string[] = [];
	const timers = new Map<number, { ms: number; run: () => void }>();
	let next = 1;
	let onPagehide: (() => void) | null = null;
	const browser: LeavingWindow = {
		location: { assign: (url) => void asked.push(`assign ${url}`), replace: (url) => void asked.push(`replace ${url}`) },
		addEventListener: (_type, listener) => void (onPagehide = listener),
		removeEventListener: (_type, listener) => void (onPagehide === listener && (onPagehide = null)),
		setTimeout: (run, ms) => {
			const id = next++;
			timers.set(id, { ms, run });
			return id;
		},
		clearTimeout: (id) => void timers.delete(id as number),
	};
	/** Runs the one pending wait, and answers how long it was. */
	const elapse = (): number | null => {
		const [id, timer] = [...timers.entries()][0] ?? [];
		if (id === undefined || timer === undefined) return null;
		timers.delete(id);
		timer.run();
		return timer.ms;
	};
	return { browser, asked, timers, elapse, pagehide: () => onPagehide?.(), listening: () => onPagehide !== null };
}

describe('leaving for the hosted sign-in page', () => {
	it('goes at once, and asks again after 3 s and 6 s while the page is still here; then stops', () => {
		const fake = fakeWindow();
		leaveFor('https://signin.test/app/?request=r', { window: fake.browser });
		expect(fake.asked).toEqual(['assign https://signin.test/app/?request=r']);
		expect(fake.elapse()).toBe(LEAVE_AGAIN_AFTER_MS[0]);
		expect(fake.elapse()).toBe(LEAVE_AGAIN_AFTER_MS[1]);
		expect(fake.elapse()).toBeNull();
		expect(fake.asked).toEqual(Array(3).fill('assign https://signin.test/app/?request=r'));
		expect(fake.listening()).toBe(false);
	});

	it('never asks again once the page is being left', () => {
		const fake = fakeWindow();
		leaveFor('https://signin.test/x', { window: fake.browser });
		fake.pagehide();
		expect(fake.timers.size).toBe(0);
		expect(fake.elapse()).toBeNull();
		expect(fake.asked).toEqual(['assign https://signin.test/x']);
		expect(fake.listening()).toBe(false);
	});

	it('replaces the history entry each time with `replace`', () => {
		const fake = fakeWindow();
		leaveFor('https://signin.test/c', { window: fake.browser, replace: true, againAfterMs: [10] });
		fake.elapse();
		expect(fake.asked).toEqual(['replace https://signin.test/c', 'replace https://signin.test/c']);
	});

	it('stops when told to', () => {
		const fake = fakeWindow();
		const stop = leaveFor('https://signin.test/s', { window: fake.browser });
		stop();
		expect(fake.timers.size).toBe(0);
		expect(fake.asked).toHaveLength(1);
	});
});
