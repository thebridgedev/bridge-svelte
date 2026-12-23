/**
 * `bridgeBootstrap`: the root layout's load function. It makes the page's
 * Bridge client, sends email links to their pages, and guards every
 * navigation.
 *
 * An app that renders pages on the server (`ssr` on, SvelteKit's default) runs the server sign-in session
 * (TBP-1318): `bridgeHandle({ session: { secret } })` in hooks.server.ts, and the root `+layout.server.ts` passes the
 * session state (never a token) to this load:
 *
 * ```ts
 * // src/routes/+layout.server.ts
 * export const load = ({ locals }) => ({ session: locals.bridge.session });
 *
 * // src/routes/+layout.ts
 * import { bridgeBootstrap } from '@nebulr-group/bridge-svelte';
 * export const load = bridgeBootstrap({ rules: [{ match: '/', public: true }] });
 * ```
 *
 * An app with `export const ssr = false` in its root +layout.ts needs neither: the page holds the session itself.
 */
import { error, redirect } from '@sveltejs/kit';
// SvelteKit 3 names this module `$app/env/public` and keeps `$env/dynamic/public` working (it warns), without types for it.
// @ts-ignore -- typed on SvelteKit 2, untyped on 3
import { env } from '$env/dynamic/public';
import { signInPageHeld as leakOfferHeld } from './core/sign-in-hold.js';
import { readEmailLink, readReturnTo, type Bridge, type SessionState } from '@nebulr-group/bridge-auth-core';
import { get } from 'svelte/store';
import { startClient } from './core/client.js';
import { resolveConfig, type BridgeConfig, type ResolvedConfig } from './core/config.js';
import { fallBackFromBrowserFont } from './core/font.js';
import { decide, normalizePath, opensForEveryone, signInPageHeld, type GuardDecision } from './core/guard.js';
import { authPageAt, isCatchAll, isUnder, pageForLink, parseBillingPage, ROUTE_PARAM } from './core/routes.js';

/** What the root layout's load gives every page. */
export interface BridgeLayoutData {
	/**
	 * The page's Bridge client. It runs in the browser: while a page renders on the server, any use of it throws, and
	 * `session` says who is signed in.
	 */
	readonly bridge: Bridge;
	/**
	 * In server session mode, who is signed in as the server read it from the verified token (never a token): what a
	 * page renders on the server. Absent when the page holds the session itself.
	 */
	readonly session?: SessionState;
}

/** The parts of a SvelteKit load event bridgeBootstrap reads. */
export interface BridgeLoadEvent {
	readonly url: URL;
	readonly params: Partial<Record<string, string>>;
	readonly route: { readonly id: string | null };
	/** What the root `+layout.server.ts` gave: `session` in server session mode. */
	readonly data?: Readonly<Record<string, unknown>> | null;
	depends(...deps: `${string}:${string}`[]): void;
}

/** Why a page cannot render on the server here, and the two fixes (TBP-1318). */
const NO_SERVER_SESSION =
	'[bridge] This page renders on the server (ssr is on), so the server signs people in: an app with ssr on now needs a ' +
	"session secret. In hooks.server.ts pass session: { secret: [your session secret] } to bridgeHandle (the app's own " +
	'secret, at least 32 characters, kept in the server\'s secrets, separate from the app key), and in the root ' +
	'+layout.server.ts return { session: locals.bridge.session }. Or add `export const ssr = false` to the root +layout.ts ' +
	'to keep the session in the page.';

/** The session state the server passed, if it did: the server runs the sign-in session. */
function serverStateOf(data: BridgeLoadEvent['data']): SessionState | null {
	const state = data?.['session'] as SessionState | null | undefined;
	return state !== null && typeof state === 'object' && typeof state.status === 'string' ? state : null;
}

/** Stands in for the page's client while a page renders on the server, where there is none: any use says so. */
const SERVER_RENDER_CLIENT = new Proxy({} as Bridge, {
	get(_target, key) {
		// Looked at by tooling (`await`, inspection, serialisation): nothing there.
		if (typeof key === 'symbol' || key === 'then' || key === 'toJSON') return undefined;
		throw new Error(`[bridge] The page's Bridge client runs in the browser (bridge.${key} was read while the page rendered on the server). On the server, read who is signed in from data.session, or event.locals.bridge in a server load.`);
	},
});

/** Load dependencies `<BridgeBootstrap>` invalidates, so the guard runs again. */
export const SESSION_DEPENDENCY = 'bridge:session';
export const FLAGS_DEPENDENCY = 'bridge:flags';

/** How long a navigation waits for Bridge before deciding as if nobody were signed in. */
const READY_WAIT_MS = 8000;

function within<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
	return new Promise((resolve) => {
		const timer = setTimeout(() => resolve(undefined), ms);
		promise.then(
			(value) => {
				clearTimeout(timer);
				resolve(value);
			},
			() => {
				clearTimeout(timer);
				resolve(undefined);
			},
		);
	});
}

/** Sends the browser on, keeping the email link's fragment. */
function followLink(config: ResolvedConfig, url: URL): void {
	if (typeof window === 'undefined') return;
	const hash = window.location.hash;
	const link = readEmailLink(hash);
	if (link === null) return;
	const page = `${config.authBase}/${pageForLink(link)}`;
	if (normalizePath(url.pathname) === page) return;
	redirect(307, `${page}${hash}`);
}

/**
 * Whether the paywall's reason holds now: the workspace has no plan. The app's active flag is off for that, and also for
 * a workspace that is locked for payment, and a flag result can lag Bridge's billing by a moment after the lock is
 * lifted or a plan is chosen, so the flag alone does not send the page away. Bridge's billing facts are read now,
 * not taken from what is held; only "needs a plan" goes to the paywall. When they cannot be read, the flag decides.
 */
async function needsPlanNow(client: Bridge): Promise<boolean> {
	if (client.isLocked()) return false;
	const facts = await within(client.billing.gate(), READY_WAIT_MS);
	return facts === undefined ? true : facts.access === 'needs_plan';
}

/**
 * The decision for a visitor Bridge could not tell us about: signed out, with no flag results. What the guard falls back
 * to when the startup work fails in a way nothing else caught, so a sign-in problem never breaks a page.
 */
function signedOutDecision(config: ResolvedConfig, url: URL): GuardDecision {
	return decide(config, {
		path: url.pathname,
		target: `${normalizePath(url.pathname)}${url.search}`,
		session: { status: 'signed-out', reason: 'never-signed-in' },
		flags: { enabled: () => false },
		returnTo: readReturnTo(url, config.returnToParam),
	});
}

async function guard(client: Bridge, config: ResolvedConfig, url: URL): Promise<GuardDecision> {
	// A page open to everyone shows at once: the client starts in the background, and nothing waits for it.
	if (opensForEveryone(config, url.pathname)) return { type: 'allow' };
	await within(client.ready, READY_WAIT_MS);
	const flagsNeeded = authPageAt(normalizePath(url.pathname), config.authBase) === null;
	if (flagsNeeded && get(client.flags.status) !== 'ready') await within(client.flags.load(), READY_WAIT_MS);
	const input = {
		path: url.pathname,
		target: `${normalizePath(url.pathname)}${url.search}`,
		session: client.session.get(),
		holding: signInPageHeld(),
		// Route rules read the app's hints alone: a page's own (`setHints`) never changes a route decision.
		flags: client.flags.forRoutes(),
		returnTo: readReturnTo(url, config.returnToParam),
		signInHeld: leakOfferHeld(),
	};
	const decision = decide(config, input);
	if (decision.type !== 'redirect' || decision.reason !== 'paywall') return decision;
	return (await needsPlanNow(client)) ? decision : decide(config, { ...input, locked: true });
}

/**
 * Makes the root layout's load function. Set `export const ssr = false`
 * next to it: the client runs in the browser.
 */
export function bridgeBootstrap(options: BridgeConfig = {}) {
	return async function load(event: BridgeLoadEvent): Promise<BridgeLayoutData> {
		const serverState = serverStateOf(event.data);
		// What the root +layout.server.ts gave goes on to the page with Bridge's own.
		const given = event.data ?? {};
		if (typeof window === 'undefined') {
			// A page rendered on the server: only in server session mode, where the hook has already decided the page by the
			// rules (bridgeHandle) and says who is signed in. The client starts in the browser.
			if (serverState === null) throw new Error(NO_SERVER_SESSION);
			return { ...given, bridge: SERVER_RENDER_CLIENT, session: serverState };
		}
		event.depends(SESSION_DEPENDENCY, FLAGS_DEPENDENCY);
		// Bridge inherits the app's font; only a page still in the browser's default serif gets a system stack. Checked on
		// every navigation, so a stylesheet that arrives later takes it away again.
		fallBackFromBrowserFont();
		// Server session mode is the default once the server says it runs one (Q5).
		const config = resolveConfig(options.serverSession === undefined && serverState !== null ? { ...options, serverSession: true } : options, env.PUBLIC_BRIDGE_ISSUER);
		const client = startClient(config);
		const { url } = event;
		// Matched as the router resolves the route: decoded, without a trailing slash.
		const path = normalizePath(url.pathname);

		// A sign-in request in the address is taken once, then the same page is loaded without it, so the address the
		// navigation ends on never shows it: while it is unspent, anyone holding it could sign in on it.
		if (config.signInRequests && url.searchParams.has('request')) {
			await client.request.use(url.searchParams.get('request') ?? '').catch(() => undefined);
			const clean = new URL(url);
			clean.searchParams.delete('request');
			redirect(307, `${clean.pathname}${clean.search}${clean.hash}`);
		}

		// An email link lands on the email-links address with its token in the fragment: on to its page.
		followLink(config, url);
		if (config.authBase !== '' && path === config.authBase) redirect(307, `${config.authBase}/sign-in${url.search}`);

		// A catch-all route under the auth or billing base answers an unknown page with the app's own 404.
		if (isCatchAll(event.route.id)) {
			const rest = event.params[ROUTE_PARAM];
			if (isUnder(path, config.authBase) && authPageAt(path, config.authBase) === null) error(404, 'Not found');
			if (isUnder(path, config.billingBase) && parseBillingPage(rest) === null) error(404, 'Not found');
		}

		// Whatever goes wrong while reading the stored sign-in, renewing it or loading flags, the visitor is treated as signed
		// out and the page decides from that: a public page shows, a page that needs sign-in sends the visitor to sign in.
		const decision = await guard(client, config, url).catch(() => signedOutDecision(config, url));
		switch (decision.type) {
			case 'sign-in':
			case 'redirect':
				redirect(307, decision.to);
			// eslint-disable-next-line no-fallthrough
			case 'forbidden':
				error(403, 'Forbidden');
			// eslint-disable-next-line no-fallthrough
			case 'allow':
				return { ...given, bridge: client, ...(serverState === null ? {} : { session: serverState }) };
		}
	};
}
