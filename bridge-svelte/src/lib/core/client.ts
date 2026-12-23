/**
 * The page's Bridge client. bridgeBootstrap makes one per page, in the
 * browser, and every store and component reads it from here. Nothing is made
 * on a server: the server side has its own helpers (`/server`), per request.
 */
import { createBridge, localStorageAdapter, memoryStorage, type Bridge, type BridgeOptions, type SignedOutReason } from '@nebulr-group/bridge-auth-core';
import { goto } from '$app/navigation';
import { get, writable, type Readable } from 'svelte/store';
import type { ResolvedConfig } from './config.js';
import { screenLanguage, setAppCopy } from './i18n.js';
import { VERSION } from './version.js';

const clientStore = writable<Bridge | null>(null);
const configStore = writable<ResolvedConfig | null>(null);

/** The client, once bridgeBootstrap has made it; null before. */
export const bridgeClient: Readable<Bridge | null> = { subscribe: clientStore.subscribe };
/** The resolved settings, once bridgeBootstrap has run; null before. */
export const bridgeConfig: Readable<ResolvedConfig | null> = { subscribe: configStore.subscribe };

/** Why the last session ended, for the sign-in page to say so once. */
let lastEnded: SignedOutReason | null = null;

/**
 * The page's Bridge client, for anything the components do not cover:
 * `getBridge().me.get()`, `getBridge().fetch(...)`. Throws before
 * bridgeBootstrap has run.
 */
export function getBridge(): Bridge {
	const client = get(clientStore);
	if (client === null) {
		throw new Error('[bridge] No Bridge client yet. Add `export const load = bridgeBootstrap({ ... })` to your root +layout.ts.');
	}
	return client;
}

/** The resolved settings. Throws before bridgeBootstrap has run. */
export function getConfig(): ResolvedConfig {
	const config = get(configStore);
	if (config === null) throw new Error('[bridge] bridgeBootstrap has not run yet.');
	return config;
}

/** The settings, or null before bridgeBootstrap: for components that render before it. */
export function peekConfig(): ResolvedConfig | null {
	return get(configStore);
}

/** Takes the reason the last session ended, once. */
export function takeEndedReason(): SignedOutReason | null {
	const reason = lastEnded;
	lastEnded = null;
	return reason;
}

/**
 * Makes the page's client, or returns the one already made for the same
 * issuer and storage. A new issuer or storage replaces it.
 */
export function startClient(config: ResolvedConfig, extra?: Partial<BridgeOptions>): Bridge {
	const current = get(clientStore);
	const previous = get(configStore);
	setAppCopy(config.locale, config.messages);
	configStore.set(config);
	if (current !== null && previous?.issuer === config.issuer && previous.storage === config.storage && previous.serverSession === config.serverSession) return current;
	current?.destroy();
	const client = createBridge({
		issuer: config.issuer,
		tokenOrigins: config.tokenOrigins,
		// The screens' language goes with every email request, so the email comes in it.
		language: screenLanguage,
		// Signing out goes through the router, so no page reloads, and lands where the app chose.
		signedOutPage: config.afterSignOut,
		appOrigins: config.appOrigins,
		navigate: (to: string) => goto(to, { invalidateAll: true }),
		...(config.live ? {} : { live: false as const }),
		// Memory: the refresh token and the visitor id stay in this page. A sign-up's verifier waits in localStorage
		// for its email link, which opens in a new tab, for the link's 15 minutes at most, and is removed once used.
		...(config.storage === 'memory' ? { storage: memoryStorage(), signUpStorage: localStorageAdapter() } : {}),
		// Server session mode: the app's server holds the session; this page takes 5-minute access tokens from it.
		...(config.serverSession === null ? {} : { serverSession: config.serverSession }),
		...(config.linkAddress === undefined ? {} : { linkAddress: config.linkAddress }),
		// A payer comes back from checkout and the billing portal to the subscription page, which confirms the payment there.
		billingReturn: () => (typeof location === 'undefined' ? undefined : `${location.origin}${config.billingBase}`),
		// Named with auth-core's own in Bridge-Client on every request with the person's token, so the app's
		// command center shows which packages it runs.
		packages: [{ name: 'bridge-svelte', version: VERSION }],
		// The app's hints go with the first flag load already, so the first route decision reads them.
		...(config.hints === undefined ? {} : { hints: config.hints }),
		...(config.hintsTimeoutMs === undefined ? {} : { hintsTimeoutMs: config.hintsTimeoutMs }),
		...extra,
	});
	// A page that signs in for other apps' sign-in requests takes the request from its address, before any form.
	const request = config.signInRequests && typeof location !== 'undefined' ? new URLSearchParams(location.search).get('request') : null;
	if (request !== null) {
		void client.request.use(request).catch(() => undefined);
		dropRequestFromAddress();
	}
	client.on('signed-out', ({ reason }) => {
		if (reason === 'session-ended' || reason === 'access-removed' || reason === 'second-step-required') lastEnded = reason;
	});
	clientStore.set(client);
	return client;
}

/**
 * Removes `request` from the address bar and the history entry once read:
 * while the request is unspent, anyone who reads it there could sign in on
 * it as themselves and plant the result in this browser.
 */
export function dropRequestFromAddress(): void {
	if (typeof window === 'undefined') return;
	const url = new URL(window.location.href);
	if (!url.searchParams.has('request')) return;
	url.searchParams.delete('request');
	window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
}

/** For tests: forget the client. */
export function resetClient(): void {
	get(clientStore)?.destroy();
	clientStore.set(null);
	configStore.set(null);
	lastEnded = null;
}
