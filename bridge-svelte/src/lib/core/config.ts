/**
 * The plugin's settings: the one required input is the issuer, the address
 * from the app's settings in Bridge. Everything else has a default.
 */
import type { BridgeOptions, Hint, MessageOverrides } from '@nebulr-group/bridge-auth-core';
import { STANDARD_FLAGS } from '@nebulr-group/bridge-auth-core';
import type { Component } from 'svelte';
import type { PluginMessageKey } from './messages.js';
import type { UpgradeDialogProps } from './upgrade.js';

/** Which flags a route needs: one, any of several, or all of several. */
export type FlagRequirement = string | { readonly any: readonly string[] } | { readonly all: readonly string[] };

/** One route rule. The first rule whose `match` fits the path decides. */
export interface RouteRule {
	/** An exact path, a path with `*` wildcards (`/docs/*`), or a RegExp. */
	readonly match: string | RegExp;
	/**
	 * Open to visitors. Without it, `defaultAccess` decides. A public page with no `featureFlag` shows at once: it waits for
	 * nothing the sign-in startup does (the stored sign-in, its renewal, flag results), so it is the faster choice for
	 * marketing and landing pages. Without the mark a page is still never broken by a sign-in problem: the visitor is
	 * taken as signed out.
	 */
	readonly public?: boolean;
	/**
	 * Flags the route needs. A flag's rule says why it is on: a privilege, a
	 * plan feature or a rollout, so this is how a page is gated on any of them.
	 */
	readonly featureFlag?: FlagRequirement;
	/** Where to send the person when a flag is off. @default the app's home after sign-in */
	readonly redirectTo?: string;
}

/** Copy overrides, for the plugin's own keys as well as the shared ones. */
export type BridgeMessages = MessageOverrides & Partial<Record<PluginMessageKey, string>>;

export interface BridgeConfig {
	/**
	 * The issuer: copy it from the app's settings in Bridge. Every endpoint is
	 * read from it. @default the `PUBLIC_BRIDGE_ISSUER` environment variable
	 */
	readonly issuer?: string;
	/** Route rules, first match wins. */
	readonly rules?: readonly RouteRule[];
	/** Whether a route no rule matches needs a signed-in person. @default 'protected' */
	readonly defaultAccess?: 'protected' | 'public';
	readonly auth?: {
		/** Where `<BridgeAuthRoutes>` is mounted. @default '/auth' */
		readonly base?: string;
		/** Where a person lands after signing in, when no return address was kept. @default '/' */
		readonly afterSignIn?: string;
		/**
		 * The app's own sign-in page, where a person lands after signing out when Bridge names no page for it. Bridge
		 * names one when the app lists a sign-out address in its settings, or its users sign in on Bridge's pages.
		 * @default the sign-in page
		 */
		readonly afterSignOut?: string;
		/**
		 * @deprecated Not needed: a sign-out may send a person to the app's browser origins as Bridge lists them, read
		 * from Bridge. Still read for one release: the origins listed here are allowed too.
		 */
		readonly appOrigins?: readonly string[];
	};
	/** The query parameter that carries the page to return to after sign-in. @default 'redirectUri' */
	readonly returnToParam?: string;
	/** The language of the sign-in pages: one of the 12 shipped, such as `de` or `sv-SE`. @default 'en' */
	readonly locale?: string;
	/** Your own wording for any message key. */
	readonly messages?: BridgeMessages;
	/**
	 * Other origins `bridgeFetch` may send the person's token to, such as your
	 * API on its own host (`https://api.example.com`). The page's own origin
	 * and Bridge are always allowed; nothing else is.
	 */
	readonly tokenOrigins?: readonly string[];
	/** Live updates: flags, team and billing refresh within a second of a change. @default true */
	readonly live?: boolean;
	/**
	 * Where the session is kept between page loads.
	 *
	 * - `'local'`: in the browser's localStorage, so a reload and a new tab
	 *   stay signed in.
	 * - `'memory'`: in this page's memory only. The refresh token and the
	 *   visitor id are never written to localStorage or sessionStorage. A
	 *   reload signs in again. A new tab is signed in by another open tab of
	 *   the app, passed in memory only; with no other tab open, it signs in
	 *   again. The one exception is a sign-up waiting for its email link: its
	 *   PKCE verifier is kept in localStorage, so the link, which opens in a
	 *   new tab, finishes the sign-up in this browser even after the tab that
	 *   started it is closed. It is kept for the link's 15 minutes at most and
	 *   removed once used; on another device the link is refused. When the
	 *   tab that started the sign-up is still open, the link is handed to it
	 *   and finishes there.
	 *
	 * @default 'local'
	 */
	readonly storage?: 'local' | 'memory';
	/**
	 * The app's hints for flag rules, route rules included: facts such as "this workspace is in the beta". Fixed values,
	 * or a function `({ workspace }) => hints` (or a promise of them), `workspace` being `{ id }`, or null for a visitor.
	 * It is called before the first flag load, so the first route decision already has its answer (the guard waits for
	 * it), and again at every workspace switch; the old workspace's hints are dropped at once. A function that throws or
	 * takes longer than `hintsTimeoutMs` gives no hints (a flag whose rule needs one stays off), with one `[bridge]`
	 * warning. Keys starting with `bridge:` are left out. A visitor can change anything the page sends: a route that
	 * protects data is decided on the server, with `bridgeHandle({ hints })`. Who the person is always comes from their
	 * token. For things that change on a page, use `flags.setHints`, which never changes a route decision.
	 */
	readonly hints?: BridgeOptions['hints'];
	/** How long a `hints` function may take. @default 2000 */
	readonly hintsTimeoutMs?: number;
	/**
	 * Server session mode (TBP-1318): the app's server holds the session (`bridgeHandle({ session })` in
	 * `hooks.server.ts`), and this page takes only 5-minute access tokens from it. Sign-in starts on the server, the
	 * forms sign in on its request (or Bridge's hosted page does), and nothing is kept in the browser's storage. `true`
	 * for the routes at `/auth/session`, or the path the server's `session.base` names. `storage` does not apply.
	 * @default true when the root `+layout.server.ts` passes `session` (an app that renders pages on the server), else false
	 */
	readonly serverSession?: boolean | string;
	/**
	 * The flags the plugin's own screens gate on. Bridge keeps four standard
	 * flags for every app; name your own here to use those instead.
	 */
	readonly flags?: {
		/** May choose a plan and open the billing portal. @default 'bridge-billing-manage' */
		readonly billingManage?: string;
		/** May invite, change roles and remove members. @default 'bridge-team-manage' */
		readonly teamManage?: string;
		/** The app is active for this workspace; off means the paywall. @default 'bridge-app-active' */
		readonly appActive?: string;
		/** May read the workspace's activity (the team panel's Activity tab). @default 'bridge-audit-read' */
		readonly auditRead?: string;
	};
	readonly billing?: {
		/** Where `<BridgeBillingRoutes>` is mounted. @default '/subscription' */
		readonly base?: string;
		/**
		 * Where a signed-in person goes while `appActive` is off, or `false` for
		 * no paywall. @default the plan page under `base`
		 */
		readonly paywall?: string | false;
		/**
		 * The dialog a plan limit opens (a 402 from your API, or an upgrade
		 * prompt). `false` for none, or your own component. @default true
		 */
		readonly upgradeDialog?: boolean | Component<UpgradeDialogProps>;
		/**
		 * Where the "Back" link on the billing pages goes (a path of your app), or `false` for no link.
		 * @default '/'
		 */
		readonly back?: string | false;
	};
	/**
	 * Hand-off mode, for a sign-in page that signs a person in for a program
	 * on their own machine, such as a command-line tool. Off unless set.
	 */
	readonly handoff?: {
		/** Return the code to the program's loopback address (`http://127.0.0.1:<port>`). */
		readonly loopback?: true;
		/**
		 * Sign in for another app's sign-in request: opened with `?request=<id>`,
		 * the page signs in on the request and sends the browser to the app's
		 * registered return with the code. For a page that signs people in for
		 * other apps, such as Bridge's hosted page.
		 */
		readonly requests?: true;
		/** The program's name, for the page's copy. @default 'the command-line tool' */
		readonly program?: string;
	};
	/**
	 * Where the links in sign-up, sign-in link and recovery emails go: one of
	 * the app's registered email-links addresses, exactly, usually the address
	 * of these sign-in pages. Needed when the app has several sign-in pages.
	 * @default the app's first email-links address
	 */
	readonly linkAddress?: string;
	/**
	 * Hosted mode: sign in on the page Bridge hosts for the app instead of the
	 * app's own forms. The sign-in page sends the browser there, and
	 * `<auth base>/callback` finishes the sign-in when it comes back.
	 */
	readonly hosted?: {
		/**
		 * Where Bridge's page sends the person back: one of the app's registered
		 * sign-in returns, exactly. @default `<origin><auth base>/callback`
		 */
		readonly redirectUri?: string;
		/** Where an email link sent on the way goes. @default Bridge's hosted page */
		readonly linkAddress?: string;
	};
}

/** The settings with every default filled in. */
export interface ResolvedConfig {
	readonly issuer: string;
	readonly rules: readonly RouteRule[];
	readonly defaultAccess: 'protected' | 'public';
	readonly authBase: string;
	readonly afterSignIn: string;
	readonly afterSignOut: string;
	readonly appOrigins: readonly string[];
	readonly returnToParam: string;
	readonly locale: string | undefined;
	readonly messages: BridgeMessages;
	readonly tokenOrigins: readonly string[];
	readonly live: boolean;
	readonly storage: 'local' | 'memory';
	readonly hints: BridgeOptions['hints'];
	readonly hintsTimeoutMs: number | undefined;
	readonly flagKeys: { readonly billingManage: string; readonly teamManage: string; readonly appActive: string; readonly auditRead: string };
	readonly billingBase: string;
	readonly paywall: string | null;
	/** Where the billing pages' "Back" link goes; null for none. */
	readonly billingBack: string | null;
	readonly upgradeDialog: boolean | Component<UpgradeDialogProps>;
	readonly handoff: { readonly program: string } | null;
	/** Whether the page signs in for other apps' sign-in requests (`?request=<id>`). */
	readonly signInRequests: boolean;
	readonly linkAddress: string | undefined;
	readonly hosted: { readonly redirectUri?: string; readonly linkAddress?: string } | null;
	/** Where the server's session routes are, in server session mode; null when the page holds the session itself. */
	readonly serverSession: string | null;
}

/** A path without a trailing slash, `''` for the root. */
function base(path: string | undefined, fallback: string): string {
	const value = (path ?? fallback).trim();
	if (!value.startsWith('/')) throw new Error(`[bridge] A route base must start with "/"; got "${value}".`);
	return value.replace(/\/+$/, '');
}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Checks the issuer before anything is sent: it must be https, except on
 * this machine (`http://localhost`, `127.0.0.1` or `[::1]`) for development.
 */
export function checkIssuer(issuer: string | undefined): string {
	if (typeof issuer !== 'string' || issuer.trim() === '') {
		throw new Error(
			'[bridge] No issuer. Set PUBLIC_BRIDGE_ISSUER to the issuer from your app\'s settings in Bridge, or pass `issuer` to bridgeBootstrap(). On SvelteKit 3, declare PUBLIC_BRIDGE_ISSUER in src/env.ts first (defineEnvVars, public: true).',
		);
	}
	let url: URL;
	try {
		url = new URL(issuer.trim());
	} catch {
		throw new Error(`[bridge] The issuer "${issuer}" is not an address.`);
	}
	const secure = url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK.has(url.hostname));
	if (!secure) {
		throw new Error(`[bridge] The issuer must be an https address (http only on localhost); got "${issuer}".`);
	}
	if (url.username !== '' || url.password !== '' || url.search !== '' || url.hash !== '') {
		throw new Error(`[bridge] The issuer must be a plain address, with no credentials, query or fragment; got "${issuer}".`);
	}
	// Passed on exactly as given: the issuer's metadata must name the same string.
	return issuer.trim();
}

function serverSessionOf(value: BridgeConfig['serverSession']): string | null {
	if (value === undefined || value === false) return null;
	if (value === true) return '/auth/session';
	if (typeof value !== 'string') throw new Error(`[bridge] serverSession is true, or the path of the server's session routes such as /auth/session; got "${String(value)}".`);
	return base(value, '/auth/session');
}

function storageOf(value: BridgeConfig['storage']): 'local' | 'memory' {
	if (value === undefined || value === 'local' || value === 'memory') return value ?? 'local';
	throw new Error(`[bridge] storage is 'local' or 'memory'; got "${String(value)}".`);
}

export function resolveConfig(config: BridgeConfig, envIssuer: string | undefined): ResolvedConfig {
	const authBase = base(config.auth?.base, '/auth');
	const billingBase = base(config.billing?.base, '/subscription');
	const paywall = config.billing?.paywall;
	return {
		issuer: checkIssuer(config.issuer ?? envIssuer),
		rules: config.rules ?? [],
		defaultAccess: config.defaultAccess ?? 'protected',
		authBase,
		afterSignIn: config.auth?.afterSignIn ?? '/',
		afterSignOut: config.auth?.afterSignOut ?? `${authBase}/sign-in`,
		appOrigins: config.auth?.appOrigins ?? [],
		returnToParam: config.returnToParam ?? 'redirectUri',
		locale: config.locale,
		messages: config.messages ?? {},
		tokenOrigins: config.tokenOrigins ?? [],
		live: config.live ?? true,
		storage: storageOf(config.storage),
		hints: config.hints,
		hintsTimeoutMs: config.hintsTimeoutMs,
		flagKeys: {
			billingManage: config.flags?.billingManage ?? STANDARD_FLAGS.billingManage,
			teamManage: config.flags?.teamManage ?? STANDARD_FLAGS.teamManage,
			appActive: config.flags?.appActive ?? STANDARD_FLAGS.appActive,
			auditRead: config.flags?.auditRead ?? STANDARD_FLAGS.auditRead,
		},
		billingBase,
		paywall: paywall === false ? null : (paywall ?? `${billingBase}/plan`),
		billingBack: config.billing?.back === false ? null : (config.billing?.back ?? '/'),
		upgradeDialog: config.billing?.upgradeDialog ?? true,
		handoff: config.handoff?.loopback === true ? { program: config.handoff.program ?? 'the command-line tool' } : null,
		signInRequests: config.handoff?.requests === true,
		linkAddress: config.linkAddress,
		hosted: config.hosted ?? null,
		serverSession: serverSessionOf(config.serverSession),
	};
}
