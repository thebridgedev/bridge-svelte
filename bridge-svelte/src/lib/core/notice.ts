import { writable, type Readable } from 'svelte/store';

/**
 * A short notice shown where the person goes on to, instead of a page that only says a step went well (TBP-1055):
 * "Passkey saved", "Google is now linked". BridgeBootstrap shows it for a few seconds; it survives the navigation into
 * the app, since it lives in the page.
 */
const current = writable<{ readonly text: string; readonly id: number } | null>(null);
let next = 0;
let timer: ReturnType<typeof setTimeout> | null = null;

/** How long a notice shows. */
export const NOTICE_MS = 6000;

export const notice: Readable<{ readonly text: string; readonly id: number } | null> = { subscribe: current.subscribe };

export function showNotice(text: string): void {
	next += 1;
	current.set({ text, id: next });
	if (timer !== null) clearTimeout(timer);
	timer = setTimeout(() => {
		timer = null;
		current.set(null);
	}, NOTICE_MS);
}

export function clearNotice(): void {
	if (timer !== null) clearTimeout(timer);
	timer = null;
	current.set(null);
}
