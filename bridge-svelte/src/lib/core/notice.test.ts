import { get } from 'svelte/store';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearNotice, notice, NOTICE_MS, showNotice } from './notice.js';

describe('the short notice after a step that went well (TBP-1055)', () => {
	afterEach(() => {
		clearNotice();
		vi.useRealTimers();
	});

	it('shows the text, replaces an earlier one, and goes after a few seconds', () => {
		vi.useFakeTimers();
		showNotice('Passkey created.');
		const first = get(notice);
		expect(first?.text).toBe('Passkey created.');
		showNotice('Microsoft is now connected to your account.');
		expect(get(notice)?.text).toBe('Microsoft is now connected to your account.');
		expect(get(notice)?.id).not.toBe(first?.id);
		vi.advanceTimersByTime(NOTICE_MS - 1);
		expect(get(notice)).not.toBeNull();
		vi.advanceTimersByTime(1);
		expect(get(notice)).toBeNull();
	});

	it('closes at once', () => {
		showNotice('Passkey saved.');
		clearNotice();
		expect(get(notice)).toBeNull();
	});
});
