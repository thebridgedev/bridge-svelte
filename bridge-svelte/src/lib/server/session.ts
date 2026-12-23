/**
 * The server sign-in session in `bridgeHandle` (TBP-1318): what SvelteKit needs on top of auth-core's
 * `server.session` (TBP-1320). auth-core answers the session routes, opens the session for a request and writes the
 * cookies; this file turns its `Set-Cookie` lines into `event.cookies`, tells a page from an API call, and decides a
 * page by the same route rules (D1) the browser's guard uses.
 */
import type { SessionState } from '@nebulr-group/bridge-auth-core';
import type { Actor } from '@nebulr-group/bridge-auth-core/server';
import { resolveConfig, type ResolvedConfig, type RouteRule } from '../core/config.js';
import { decide, findRule, normalizePath, type FlagReader, type GuardDecision } from '../core/guard.js';
import { authPageAt } from '../core/routes.js';

/** The parts of SvelteKit's `event.cookies` the session writes with (the same on SvelteKit 2 and 3). */
export interface CookieWriter {
	set(name: string, value: string, options: CookieOptions): void;
}

export interface CookieOptions {
	readonly path: string;
	readonly httpOnly: boolean;
	readonly secure: boolean;
	readonly sameSite?: 'lax' | 'strict' | 'none';
	readonly maxAge?: number;
	readonly expires?: Date;
	readonly domain?: string;
	/** auth-core's values are already cookie-safe (base64url, a JWT): written as they are. */
	readonly encode: (value: string) => string;
}

const asIs = (value: string): string => value;

/**
 * One `Set-Cookie` line from auth-core as SvelteKit's `cookies.set` arguments. Every attribute is passed on explicitly,
 * since SvelteKit's own defaults (HttpOnly, Secure off localhost) are not the line's. Null for a line it cannot read.
 */
export function cookieOf(line: string): { name: string; value: string; options: CookieOptions } | null {
	const [pair, ...attributes] = line.split(';');
	const at = (pair ?? '').indexOf('=');
	if (at <= 0) return null;
	const name = (pair as string).slice(0, at).trim();
	const value = (pair as string).slice(at + 1).trim();
	let path = '/';
	let httpOnly = false;
	let secure = false;
	let sameSite: CookieOptions['sameSite'];
	let maxAge: number | undefined;
	let expires: Date | undefined;
	let domain: string | undefined;
	for (const attribute of attributes) {
		const [rawKey, ...rest] = attribute.split('=');
		const key = (rawKey ?? '').trim().toLowerCase();
		const given = rest.join('=').trim();
		if (key === 'path') path = given || '/';
		else if (key === 'httponly') httpOnly = true;
		else if (key === 'secure') secure = true;
		else if (key === 'samesite') {
			const lower = given.toLowerCase();
			if (lower === 'lax' || lower === 'strict' || lower === 'none') sameSite = lower;
		} else if (key === 'max-age' && /^-?\d+$/.test(given)) maxAge = Number(given);
		else if (key === 'expires') {
			const date = new Date(given);
			if (!Number.isNaN(date.getTime())) expires = date;
		} else if (key === 'domain' && given !== '') domain = given;
	}
	return {
		name,
		value,
		options: {
			path,
			httpOnly,
			secure,
			encode: asIs,
			...(sameSite === undefined ? {} : { sameSite }),
			...(maxAge === undefined ? {} : { maxAge }),
			...(expires === undefined ? {} : { expires }),
			...(domain === undefined ? {} : { domain }),
		},
	};
}

/** Writes auth-core's `Set-Cookie` lines through SvelteKit, so they reach every answer: a page, a redirect, an error. */
export function writeCookies(cookies: CookieWriter, lines: readonly string[]): void {
	for (const line of lines) {
		const cookie = cookieOf(line);
		if (cookie !== null) cookies.set(cookie.name, cookie.value, cookie.options);
	}
}

/**
 * The page a request loads, or null for anything that is not a page load (an API call, a form post, an asset): a
 * `GET` or `HEAD` that asks for HTML, or SvelteKit's data request for a client-side navigation (`isDataRequest`, whose
 * `event.url` SvelteKit has already set to the page's own address).
 */
export function pageLoadOf(request: Request, url: URL, isDataRequest: boolean | undefined): string | null {
	if (request.method !== 'GET' && request.method !== 'HEAD') return null;
	if (isDataRequest === true) return url.pathname;
	const accept = request.headers.get('accept') ?? '';
	return accept.includes('text/html') ? url.pathname : null;
}

/** Where the sign-in pages are for the server's redirects: bridgeBootstrap's defaults. */
export function pageRules(rules: readonly RouteRule[] | undefined, defaultAccess: 'protected' | 'public' | undefined, issuer: string): ResolvedConfig {
	return resolveConfig({ ...(rules === undefined ? {} : { rules }), ...(defaultAccess === undefined ? {} : { defaultAccess }) }, issuer);
}

/** Whether deciding the page needs the caller's flag results: only when its rule names a flag. */
export function pageNeedsFlags(config: ResolvedConfig, path: string): boolean {
	const normal = normalizePath(path);
	if (authPageAt(normal, config.authBase) !== null) return false;
	return findRule(normal, config.rules)?.featureFlag !== undefined;
}

/**
 * Decides a page on the server, by the same rules and code as the browser's guard. The paywall stays with the browser,
 * which reads the workspace's billing facts before it sends anyone there.
 */
export function decidePage(config: ResolvedConfig, url: URL, path: string, session: SessionState, flags: FlagReader): GuardDecision {
	const target = `${normalizePath(path)}${url.search}`;
	const returnTo = url.searchParams.get(config.returnToParam);
	return decide(config, { path, target, session, flags, returnTo, locked: true });
}

/** The `email_verified` claim of a token the server has verified, read again (identity comes only from the token). */
function emailVerifiedOf(authorization: string | null): boolean {
	const token = authorization?.replace(/^Bearer\s+/i, '') ?? '';
	const payload = token.split('.')[1];
	if (payload === undefined) return false;
	try {
		const json = atob(payload.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(payload.length / 4) * 4, '='));
		return (JSON.parse(json) as { email_verified?: unknown }).email_verified === true;
	} catch {
		return false;
	}
}

/**
 * The session state for load functions and the page, read only from the verified token: who is signed in, never a
 * token. `ended` when the request's session cookies were refused and cleared.
 */
export function sessionStateOf(actor: Actor | null, authorization: string | null, ended: boolean): SessionState {
	if (actor === null || actor.kind !== 'person') return { status: 'signed-out', reason: ended ? 'session-ended' : 'never-signed-in' };
	return {
		status: 'signed-in',
		user: { id: actor.id, email: actor.email ?? null, emailVerified: emailVerifiedOf(authorization) },
		// The person's role and privileges, from the verified token: for display and the app's own choices, never a gate on the page.
		workspace: actor.workspaceId === null ? null : { id: actor.workspaceId, standing: actor.standing, role: actor.role ?? null, privileges: actor.privileges ?? [] },
	};
}
