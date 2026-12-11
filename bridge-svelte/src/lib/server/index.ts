/**
 * @nebulr-group/bridge-svelte/server
 *
 * For your SvelteKit server: check the token a request carries, read flag
 * results for the caller, and count usage ("count this"). Import it only from
 * `hooks.server.ts`, `+server.ts` and `+page.server.ts`; it refuses to load in
 * a browser, so the app key never reaches a page.
 *
 * ```ts
 * // src/hooks.server.ts on SvelteKit 3 (declare BRIDGE_APP_KEY in src/env.ts first, below)
 * import { BRIDGE_APP_KEY } from '$app/env/private';
 * import { PUBLIC_BRIDGE_ISSUER } from '$app/env/public';
 * import { bridgeHandle } from '@nebulr-group/bridge-svelte/server';
 * export const handle = bridgeHandle({ issuer: PUBLIC_BRIDGE_ISSUER, appKey: BRIDGE_APP_KEY });
 *
 * // src/env.ts on SvelteKit 3: a variable is read only once the app declares it
 * import { defineEnvVars } from '@sveltejs/kit/env';
 * export const variables = defineEnvVars({
 *   PUBLIC_BRIDGE_ISSUER: { public: true },
 *   BRIDGE_APP_KEY: { schema: (value) => value }, // read when the app starts, so a build needs no secret
 * });
 *
 * // src/hooks.server.ts on SvelteKit 2 (reads .env as it is)
 * import { env } from '$env/dynamic/private';
 * import { env as pub } from '$env/dynamic/public';
 * import { bridgeHandle } from '@nebulr-group/bridge-svelte/server';
 * export const handle = bridgeHandle({ issuer: pub.PUBLIC_BRIDGE_ISSUER, appKey: env.BRIDGE_APP_KEY });
 *
 * // src/routes/api/reports/+server.ts
 * import { require, meter } from '@nebulr-group/bridge-svelte/server';
 * export const POST = async (event) => {
 *   const caller = await require(event, { featureFlag: 'reports' }); // a person, or a key the flag's rule lets in
 *   meter(event, 'reports');
 *   ...
 * };
 * ```
 *
 * A request that comes with a Bridge key is protected by default: it reaches
 * an endpoint only through a `featureFlag` the key's privileges match, or one
 * marked open with `require(event, { public: true })`.
 *
 * Token checks follow the app's revocation list, so a session that ended or
 * a member who was removed is refused within seconds. While Bridge cannot be
 * checked, the answer is 503, never yes. The list is read with the app key,
 * so `bridgeHandle` refuses to start without one (TBP-1288).
 */
// `building` is in `$app/environment` on SvelteKit 2 and in `$app/env` on 3, which keeps the old name working (it warns
// in dev) without types for it, as bootstrap.ts does with `$env/dynamic/public`.
// @ts-ignore -- typed on SvelteKit 2, untyped on 3
import { building } from '$app/environment';
import { error, json, redirect, type RequestEvent } from '@sveltejs/kit';
import type { SessionState } from '@nebulr-group/bridge-auth-core';
import {
	BridgeRefusal,
	createBridgeServer,
	FlagSet,
	type Actor,
	type BridgeServer,
	type BridgeServerOptions,
	type Hint,
	type ServerSessionOptions,
} from '@nebulr-group/bridge-auth-core/server';
import { readCredentials } from '@nebulr-group/bridge-auth-core/verifier';
import type { FlagRequirement, RouteRule } from '../core/config.js';
import { VERSION } from '../core/version.js';
import { deprecated } from './deprecated.js';
import { isPasskeyFileRequest, passkeyFileServer, type PasskeyFileServer, type PasskeyFilesAnswer } from './passkey-files.js';
import { decidePage, pageLoadOf, pageNeedsFlags, pageRules, sessionStateOf, writeCookies, type CookieWriter } from './session.js';

export type { Actor, BridgeServerOptions };
export { FlagSet };

/**
 * A SvelteKit `handle` hook. Declared here because SvelteKit 2 exports the type from `@sveltejs/kit` and SvelteKit 3 from
 * `@sveltejs/kit/hooks`; both accept this shape.
 */
type Handle = (input: {
	event: RequestEvent;
	// eslint-disable-next-line @typescript-eslint/no-explicit-any -- SvelteKit's ResolveOptions, which both versions declare
	resolve: (event: RequestEvent, options?: any) => Response | Promise<Response>;
}) => Response | Promise<Response>;

/** What `bridgeHandle` puts on `event.locals.bridge`. */
export interface BridgeLocals {
	/**
	 * Who called: the person or key behind the request's credential, or null
	 * when it carried none. A key is null here until the endpoint lets keys in
	 * with `requireFlag` or `requireActor(event, { openToKeys: true })`.
	 */
	readonly actor: Actor | null;
	/** The caller's flag results, worked out by Bridge. Fetched once per request, when first asked. */
	flags(hints?: Readonly<Record<string, Hint>>): Promise<FlagSet>;
	/** Counts usage of a metric for the caller's workspace ("count this"). */
	meter(metric: string, quantity?: number, options?: { readonly id?: string; readonly workspace?: string }): void;
	/** The server client, for anything else. */
	readonly server: BridgeServer;
	/**
	 * Who is signed in, for load functions, read from the verified token (never a token): `signed-in` with the user and
	 * workspace, or `signed-out` with why. Null when `bridgeHandle` runs without `session`. Pass it to the page from the
	 * root `+layout.server.ts` (`({ locals }) => ({ session: locals.bridge.session })`), which is how `bridgeBootstrap`
	 * knows the server signs people in.
	 */
	readonly session: SessionState | null;
}

export interface BridgeHandleOptions extends BridgeServerOptions {
	/**
	 * Check writes strictly. The server polls the app's revocation list every 5 seconds (every 60 seconds after a minute
	 * with no requests), and a check first refreshes a list more than 10 seconds old, so an ended session or a removed
	 * member is refused within about 10 seconds. While Bridge cannot be reached, a strict check refuses (503) once the
	 * list is more than 90 seconds behind; any other check, once it is more than 5 minutes behind (auth-core's defaults:
	 * `revocationIntervalMs`, `strictLagMs`, `maxLagMs`). @default true for POST, PUT, PATCH and DELETE
	 */
	readonly strictWrites?: boolean;
	/**
	 * Routes Bridge does not check, such as a webhook or cron route with a
	 * secret of its own. They go on with `actor: null`, whatever they carry.
	 *
	 * ```ts
	 * bridgeHandle({ issuer, skip: (event) => event.url.pathname.startsWith('/api/cron') });
	 * ```
	 */
	readonly skip?: (event: RequestEvent) => boolean;
	/**
	 * Serve the passkey association files for the app's own iPhone and Android apps on this site: `GET` and `HEAD`
	 * `/.well-known/apple-app-site-association` and `/.well-known/assetlinks.json`, with the contents Bridge builds from
	 * the native apps registered in the dashboard (`application/json`, no redirect, kept five minutes), wherever the app
	 * itself would answer 404: a route or static file of the app's own wins (add Bridge's entries to it; a warning says
	 * so once). Serve them from the site at the app's passkey domain (its main address's domain); that is where the phones
	 * look. `false` leaves both paths to the app entirely.
	 * @default true
	 */
	readonly passkeyFiles?: boolean;
	/**
	 * The server sign-in session (TBP-1318), for an app that renders pages on the server (`ssr` on, SvelteKit's default):
	 * the server signs the person in itself and keeps the session in two cookies the page cannot read, so load functions
	 * and the first page after sign-in know who is signed in. `secret` is the app's own list of secrets that seal the
	 * cookies (at least one, each at least 32 characters, separate from the app key; the first seals, every one opens).
	 * `bridgeHandle` then answers the session routes under `base` (`/auth/session`), opens the session on every request,
	 * writes the cookies, puts `event.locals.bridge.session` on the request and sends page loads where `rules` say.
	 * Without a secret it refuses to start (never while SvelteKit builds). Leave it out only for an app with
	 * `ssr = false`, whose page holds the session itself.
	 */
	readonly session?: ServerSessionOptions;
	/**
	 * In session mode, the page rules the server applies before a page loads: the same rules, keys and first-match order
	 * as `bridgeBootstrap({ rules })` (D1), so a signed-out visitor never gets a protected page's HTML or data. Share one
	 * array between both. API routes are not affected: they decide with `require(event)`.
	 */
	readonly rules?: readonly RouteRule[];
	/** In session mode, whether a page no rule matches needs a signed-in person, as in `bridgeBootstrap`. @default 'protected' */
	readonly defaultAccess?: 'protected' | 'public';
}

const servers = new Map<string, { server: BridgeServer; fetch: unknown }>();

/** The request's headers with the session's access token as its bearer. */
function withAuthorization(headers: Headers, authorization: string): Headers {
	const copy = new Headers(headers);
	copy.set('authorization', authorization);
	return copy;
}

/** A response with the session's Set-Cookie lines added (copied first when its headers cannot change). */
function withCookieLines(response: Response, lines: readonly string[]): Response {
	if (lines.length === 0) return response;
	let out = response;
	try {
		for (const line of lines) out.headers.append('set-cookie', line);
	} catch {
		out = new Response(response.body, response);
		for (const line of lines) out.headers.append('set-cookie', line);
	}
	return out;
}

/** One server client per issuer and key, for the life of the process. */
function serverFor(options: BridgeServerOptions): BridgeServer {
	const id = `${options.issuer}|${options.appKey ?? ''}|${options.session === undefined ? '' : JSON.stringify(options.session)}`;
	const known = servers.get(id);
	let server = known !== undefined && known.fetch === options.fetch ? known.server : undefined;
	if (server === undefined) {
		// Its requests to Bridge with the app key name bridge-svelte in Bridge-Client, as the page's do.
		server = createBridgeServer({ packages: [{ name: 'bridge-svelte', version: VERSION }], ...options });
		// A failed first start is retried by the client; never an unhandled rejection.
		server.ready.catch(() => undefined);
		servers.set(id, { server, fetch: options.fetch });
		const proc = (globalThis as { process?: { once?: (event: string, fn: () => void) => void } }).process;
		const closing = server;
		proc?.once?.('sveltekit:shutdown', () => void closing.close());
	}
	return server;
}

/** A key's caller: anything that is neither a person nor a job. A kind added later is protected too. */
/** A workspace id as Bridge writes them; any other is not passed on, since auth-core's `forRequest` throws on it. */
const WORKSPACE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/**
 * The workspace an app key names for its flag results: `Bridge-Workspace`, or `x-tenant-id` as 0.x callers send it. Only a
 * valid id is passed on; a key that names none, or an invalid one, gets its own results. For keys only.
 */
function workspaceNamedBy(headers: Headers): string | undefined {
	const named = (headers.get('bridge-workspace') ?? headers.get('x-tenant-id'))?.trim();
	return named !== undefined && WORKSPACE_ID.test(named) ? named : undefined;
}

function isKey(actor: Actor): boolean {
	return actor.kind !== 'person' && actor.kind !== 'job';
}

/** What `bridgeHandle` knows about a request that the route reaches only through the helpers below. */
interface RequestState {
	readonly actor: Actor | null;
	/** True for a person, a job or a request with no credential, and for a key once the endpoint let keys in. */
	admitted: boolean;
}
const states = new WeakMap<BridgeLocals, RequestState>();

const WRITES = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** The `iss` of a JWT, read without checking it, or null for anything that is not one. */
function issuerOf(token: string): string | null {
	const payload = token.split('.')[1];
	if (payload === undefined || token.split('.').length !== 3) return null;
	try {
		const json = atob(payload.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(payload.length / 4) * 4, '='));
		const iss = (JSON.parse(json) as { iss?: unknown }).iss;
		return typeof iss === 'string' ? iss : null;
	} catch {
		return null;
	}
}

/**
 * Whether a request carries a Bridge credential: a bearer token this issuer
 * issued, or a Bridge key in `x-api-key`. Anything else in `Authorization`,
 * such as basic auth in front of a staging site or a cron route's own bearer
 * secret, is the app's, and passes through unchecked.
 */
function carriesBridgeCredential(request: Request, issuer: string): boolean {
	return readCredentials(request.headers).some((credential) => credential.type === 'key' || issuerOf(credential.value) === issuer);
}

function refusal(status: number, detail: string, code?: string | null): Response {
	const headers: Record<string, string> = { 'content-type': 'application/problem+json' };
	if (status === 401) headers['www-authenticate'] = 'Bearer';
	if (status === 503) headers['retry-after'] = '5';
	// `code` and `message` as auth-core's and bridge-nestjs's refusals carry them (`revoked`, `expired`, ...).
	return json({ type: 'about:blank', title: status === 401 ? 'Unauthorized' : 'Service Unavailable', status, detail, message: detail, ...(code ? { code } : {}) }, { status, headers });
}

/** The client's address, which sign-in starts are limited by; none where the adapter cannot tell (prerendering). */
function addressOf(event: RequestEvent): string | undefined {
	try {
		return event.getClientAddress();
	} catch {
		return undefined;
	}
}

/** Why `bridgeHandle` will not start without the app key, and the fix for each SvelteKit major (TBP-1288). */
const NO_APP_KEY =
	'[bridge] bridgeHandle has no app key (appKey is empty), so every token check would be refused: Bridge gives the ' +
	"revocation list only to the app's own key. Pass appKey: your app's key (`bridge key create`), kept in the " +
	"server's secrets as BRIDGE_APP_KEY. On SvelteKit 3 a variable is read only once the app declares it: add " +
	'`BRIDGE_APP_KEY: { schema: (value) => value }` to defineEnvVars in src/env.ts (`bridge app setup` does it) and ' +
	"import it from '$app/env/private'. On SvelteKit 2, read it from '$env/dynamic/private'.";

/**
 * The `handle` for `hooks.server.ts`. A request that carries a Bridge
 * credential (a token this issuer issued, or a Bridge key) is checked before
 * any route runs: a bad or ended one is answered 401, and one that cannot be
 * checked right now 503. Any other request goes on with `actor: null`,
 * including one with an `Authorization` header that is not Bridge's; protect
 * a route with `requireActor`, and leave routes out with `skip`.
 *
 * Throws when `appKey` is missing or empty (except while SvelteKit builds),
 * so a server that could check no token never starts quietly.
 */
export function bridgeHandle(options: BridgeHandleOptions): Handle {
	// Without the app key the revocation list cannot be read and every token would be refused: say so when the app starts,
	// not as a 401 on each call. Skipped while SvelteKit builds (prerendering loads the hooks without the server's secrets).
	if (!building && (typeof options.appKey !== 'string' || options.appKey.trim() === '')) throw new Error(NO_APP_KEY);
	const { strictWrites = true, skip, passkeyFiles = true, rules, defaultAccess, ...given } = options;
	// While SvelteKit builds, the server's secrets are not there: no session is made (and none is refused).
	const { session: sessionOptions, ...withoutSession } = given;
	const serverOptions: BridgeServerOptions = building || sessionOptions === undefined ? withoutSession : given;
	const server = serverFor(serverOptions);
	const sessionOn = serverOptions.session !== undefined;
	const pages = sessionOn ? pageRules(rules, defaultAccess, options.issuer) : null;
	const files = passkeyFiles ? passkeyFilesOf(server) : null;
	const handle: Handle = async ({ event, resolve }) => {
		let actor: Actor | null = null;
		// Read for the workspace check on a person's write: a gate on this request uses it, not a second call.
		let checkedFlags: FlagSet | null = null;
		const skipped = skip?.(event) === true;
		const page = sessionOn ? pageLoadOf(event.request, event.url, (event as { isDataRequest?: boolean }).isDataRequest) : null;
		// The session's access token, as the request's bearer; null without a session (or when the request brings its own).
		let sessionAuthorization: string | null = null;
		let sessionEnded = false;
		// The session's Set-Cookie lines: SvelteKit adds event.cookies to what resolve answers and to a thrown redirect,
		// not to a Response this hook answers itself, so those get the lines here.
		let lines: readonly string[] = [];
		const answer = (response: Response): Response => withCookieLines(response, lines);
		if (sessionOn) {
			// The session routes (start, callback, token, workspace, sign-out) are auth-core's, whatever `skip` says.
			const answered = await server.session.handle(event.request, { address: addressOf(event) });
			if (answered !== null) return answered;
			if (!skipped) {
				let resolved: Awaited<ReturnType<BridgeServer['session']['resolve']>>;
				try {
					resolved = await server.session.resolve(event.request);
				} catch (failure) {
					// 403 cross-site for a write known only by the cookies; 503 while Bridge cannot renew the token.
					if (failure instanceof BridgeRefusal) return failure.response();
					throw failure;
				}
				if (resolved !== null) {
					// Through event.cookies, so the lines reach every answer: the page, a redirect, an error page.
					writeCookies((event as unknown as { cookies: CookieWriter }).cookies, resolved.setCookie);
					lines = resolved.setCookie;
					sessionEnded = resolved.actor === null;
					// A page load with an ended session renders signed out (and the rules send it to sign in); an API call
					// carries the old token on, so the check answers 401 `revoked` as for any bearer.
					sessionAuthorization = page !== null && sessionEnded ? null : resolved.authorization;
				}
			}
		}
		// What the checks and flag reads see: the request, with the session's token as its bearer.
		const credentialed = sessionAuthorization === null ? event.request : { headers: withAuthorization(event.request.headers, sessionAuthorization), method: event.request.method };
		if (!skipped && (sessionAuthorization !== null || carriesBridgeCredential(event.request, options.issuer))) {
			const strict = strictWrites && WRITES.has(event.request.method);
			const checked = await server.check(credentialed, { strict });
			if (!checked.ok) {
				// A write the workspace refuses (not active, locked for payment) keeps its own 403 or 402 and problem, as
				// bridge-nestjs answers it (TBP-1165): the browser can say why, where a 401 would only renew the token.
				const kept = checked.error.status === 402 || checked.error.status === 403 ? checked.error.problem : null;
				if (kept) return answer(json(kept, { status: checked.error.status, headers: { 'content-type': 'application/problem+json' } }));
				// A page load whose session token is refused renders signed out; the rules decide the page.
				if (!(page !== null && sessionAuthorization !== null && checked.error.status !== 503)) {
					return answer(refusal(checked.error.status === 503 ? 503 : 401, checked.error.message, checked.error.code));
				}
				sessionEnded = true;
			} else {
				actor = checked.actor;
				checkedFlags = checked.flags ?? null;
			}
		}
		let flags: Promise<FlagSet> | null = null;
		const state: RequestState = { actor, admitted: actor === null || !isKey(actor) };
		const locals: BridgeLocals = {
			get actor() {
				return state.admitted ? state.actor : null;
			},
			server,
			flags(hints) {
				// A credential nothing checked (a `skip` route) is never forwarded: it may be a key
				// from someone else's Bridge app, and that app's flag results would come back.
				if (actor === null && carriesBridgeCredential(event.request, options.issuer)) return Promise.resolve(new FlagSet());
				const workspace = actor !== null && isKey(actor) ? workspaceNamedBy(event.request.headers) : undefined;
				const noHints = hints === undefined || Object.keys(hints).length === 0;
				flags ??= noHints && checkedFlags !== null ? Promise.resolve(checkedFlags) : server.flags.forRequest(actor === null ? event.request : credentialed, hints, workspace === undefined ? {} : { workspace }).catch(() => new FlagSet());
				return flags;
			},
			meter(metric, quantity, countOptions) {
				if (state.actor === null) throw new Error('[bridge] meter() needs a signed-in caller: check with requireActor first.');
				if (!state.admitted) error(403, KEY_REFUSAL);
				server.usage.count(state.actor, metric, quantity, countOptions);
			},
			session: sessionOn ? sessionStateOf(actor, actor === null ? null : sessionAuthorization ?? event.request.headers.get('authorization'), sessionEnded) : null,
		};
		states.set(locals, state);
		(event.locals as { bridge?: BridgeLocals }).bridge = locals;
		// In session mode a page is decided before it loads, by the same rules as the browser's guard: a signed-out
		// visitor never gets a protected page's HTML or data. Thrown, so SvelteKit answers a navigation's data request too.
		if (pages !== null && page !== null && !skipped && locals.session !== null) {
			const flagResults = pageNeedsFlags(pages, page) ? await locals.flags() : null;
			const decision = decidePage(pages, event.url, page, locals.session, { enabled: (key) => flagResults?.enabled(key) ?? false });
			if (decision.type === 'sign-in' || decision.type === 'redirect') redirect(307, decision.to);
			if (decision.type === 'forbidden') error(403, 'Forbidden');
		}
		return resolve(event);
	};
	if (files === null) return handle;
	// The passkey files: the app's own answer first (a route or a static file of its own wins), Bridge's file where it has none.
	return async (input) => {
		const answered = await handle(input);
		const { request, url } = input.event;
		if (!isPasskeyFileRequest(request.method, url.pathname)) return answered;
		if (answered.status !== 404) {
			if (answered.status >= 200 && answered.status < 300) files.appAnswered(url);
			return answered;
		}
		return (await files.serve(request.method, url)) ?? answered;
	};
}

/** The passkey files from Bridge, one reader per server client; none with an auth-core that cannot read them. */
const fileServers = new WeakMap<BridgeServer, PasskeyFileServer>();
function passkeyFilesOf(server: BridgeServer): PasskeyFileServer | null {
	const read = (server as { passkeyFiles?: () => Promise<PasskeyFilesAnswer> }).passkeyFiles;
	if (typeof read !== 'function') return null;
	let files = fileServers.get(server);
	if (files === undefined) {
		files = passkeyFileServer(() => read.call(server));
		fileServers.set(server, files);
	}
	return files;
}

function localsOf(event: Pick<RequestEvent, 'locals'>): BridgeLocals {
	const locals = (event.locals as { bridge?: BridgeLocals }).bridge;
	if (locals === undefined) throw new Error('[bridge] No Bridge on this request. Add `export const handle = bridgeHandle({ ... })` to hooks.server.ts.');
	return locals;
}

const KEY_REFUSAL = 'This endpoint is not open to keys. Gate it with requireFlag, or mark it open with requireActor(event, { openToKeys: true }).';

function stateOf(event: Pick<RequestEvent, 'locals'>): RequestState {
	return states.get(localsOf(event))!;
}

/**
 * The caller, or a 401 when the request carried no credential.
 *
 * A request that came with a Bridge key is refused 403 unless the endpoint
 * says keys may come in: pass `{ openToKeys: true }` for an endpoint that is
 * open to every valid key, or gate it with `requireFlag`. People are
 * unaffected.
 *
 * @deprecated Use {@link require}: `require(event)` for a person, `require(event, { featureFlag })` to let keys in
 * through a flag, `require(event, { public: true })` for an open endpoint. Still works the same; goes in the next
 * major version.
 */
export function requireActor(event: Pick<RequestEvent, 'locals'>, options: { readonly openToKeys?: boolean } = {}): Actor {
	deprecated('requireActor(event)', 'require(event, { featureFlag?, public? })');
	const state = stateOf(event);
	if (state.actor === null) error(401, 'Sign in first.');
	if (!state.admitted) {
		if (options.openToKeys !== true) error(403, KEY_REFUSAL);
		state.admitted = true;
	}
	return state.actor;
}

/** What `require` asks of the caller: the keys of a route rule, the same in every Bridge package. */
export interface RequireOptions {
	/**
	 * Which credential counts: `jwt` (a person's or a job's token), `api_token` (a key), or `any`. When both come on
	 * an endpoint for keys only, the key is checked on its own. @default 'any'
	 */
	readonly accept?: 'jwt' | 'api_token' | 'any';
	/** The flag (or `{ all }` / `{ any }` of flags) that must be on for the caller. It is also what lets a key in. */
	readonly featureFlag?: FlagRequirement;
	/** Open to callers with no credential and to every valid key: resolves with null instead of a 401. */
	readonly public?: boolean;
	/** Facts the server knows, passed to Bridge with the flag read. */
	readonly hints?: Readonly<Record<string, Hint>>;
	/** Where a refusal about the plan sends the caller (the body's `fix`). @default '/subscription' */
	readonly manageRoute?: string;
}

const KEY_ROUTE_MESSAGE = 'A key may call this route only when a flag gates it (featureFlag) and the flag is on for the key, or when the route is open (public: true).';

function missingMessage(accept: 'jwt' | 'api_token' | 'any'): string {
	if (accept === 'jwt') return 'This endpoint needs a signed-in person: send Authorization: Bearer <token>.';
	if (accept === 'api_token') return 'This endpoint needs a key: send x-api-key.';
	return 'This endpoint needs a credential: Authorization: Bearer <token>, or x-api-key.';
}

/** SvelteKit answers an endpoint's `error()` body as JSON: the fields every Bridge backend gives. */
function refuse(status: number, body: Record<string, unknown> & { message: string }): never {
	// Through unknown: an app may declare App.Error with fields of its own (SvelteKit 3 apps often add status).
	error(status, body as unknown as App.Error);
}

/** The first flag that keeps a requirement from being met, or null. */
function unmetFlag(flags: FlagSet, requirement: FlagRequirement): string | null {
	if (typeof requirement === 'string') return flags.enabled(requirement) ? null : requirement;
	if ('all' in requirement) return requirement.all.find((key) => !flags.enabled(key)) ?? null;
	const keys = requirement.any;
	if (keys.some((key) => flags.enabled(key))) return null;
	return keys.find((key) => flags.reason(key).entitlement !== null) ?? keys[0] ?? '(no flag named)';
}

/** 402 `FEATURE_NOT_IN_PLAN` when the plan keeps the flag off, 403 `FEATURE_OFF` otherwise, as bridge-nestjs answers. */
function refuseFeature(flags: FlagSet, flag: string, manageRoute: string): never {
	const reason = flags.reason(flag);
	if (reason.entitlement !== null || reason.why === 'plan') {
		const message = reason.entitlement !== null ? `Your plan does not include '${reason.entitlement}'. Upgrade to use it.` : 'Your plan does not allow this. Upgrade to use it.';
		refuse(402, {
			code: 'FEATURE_NOT_IN_PLAN',
			type: reason.entitlement !== null ? 'urn:bridge:problem:entitlement-missing' : 'urn:bridge:problem:limit-reached',
			title: 'Payment required',
			status: 402,
			detail: message,
			message,
			flag,
			...(reason.entitlement === null ? { reason: 'limit_reached' } : { feature: reason.entitlement, entitlement: reason.entitlement }),
			...(reason.why === null ? {} : { why: reason.why }),
			fix: manageRoute,
		});
	}
	refuse(403, { code: 'FEATURE_OFF', message: `Feature flag '${flag}' is not enabled`, flag, ...(reason.why === null ? {} : { why: reason.why }), fix: 'This feature is not available to this caller.' });
}

/**
 * The one server sign-in check, the same in every Bridge package: the caller, or the refusal. `bridgeHandle` has
 * already checked the credential (a bad or ended one never reaches the endpoint); `require` decides the endpoint:
 *
 * - no credential: 401, unless `public: true` (then null);
 * - `accept: 'jwt'` takes only a person's token, `'api_token'` only a key: the other gives a 401;
 * - a key on an endpoint with no `featureFlag` that is not `public`: 403 `KEY_ROUTE_NOT_OPEN`;
 * - a `featureFlag` that is off for the caller: 403 `FEATURE_OFF`, or 402 `FEATURE_NOT_IN_PLAN` when the plan is why.
 *
 * ```ts
 * export const GET = async (event) => {
 *   const caller = await require(event, { featureFlag: 'reports' });
 *   ...
 * };
 * ```
 */
export async function require(event: Pick<RequestEvent, 'locals'> & { readonly request?: Request }, options: RequireOptions & { readonly public: true }): Promise<Actor | null>;
export async function require(event: Pick<RequestEvent, 'locals'> & { readonly request?: Request }, options?: RequireOptions): Promise<Actor>;
export async function require(event: Pick<RequestEvent, 'locals'> & { readonly request?: Request }, options: RequireOptions = {}): Promise<Actor | null> {
	const state = stateOf(event);
	const accept = options.accept ?? 'any';
	const open = options.public === true;
	let actor = state.actor;
	if (accept === 'api_token' && actor !== null && !isKey(actor)) {
		// A person's token came first and was checked; on an endpoint for keys only, a key beside it counts on its own.
		const key = event.request?.headers.get('x-api-key')?.trim();
		actor = null;
		if (key) {
			const checked = await localsOf(event).server.check({ headers: { 'x-api-key': key }, method: event.request?.method ?? 'GET' });
			if (!checked.ok) refuse(checked.error.status === 503 ? 503 : 401, { message: checked.error.status === 503 ? 'Credentials cannot be checked right now; try again shortly.' : 'The credential is not valid', ...(checked.error.status === 503 ? {} : { code: checked.error.code ?? 'invalid_token' }) });
			if (!isKey(checked.actor)) refuse(401, { message: missingMessage(accept) });
			return admitKey(event, checked.actor, options, open);
		}
	}
	if (accept === 'jwt' && actor !== null && isKey(actor)) actor = null;
	if (actor === null) {
		if (open) return null;
		refuse(401, { message: missingMessage(accept) });
	}
	if (isKey(actor) && options.featureFlag === undefined && !open) refuse(403, { message: KEY_ROUTE_MESSAGE, code: 'KEY_ROUTE_NOT_OPEN' });
	if (options.featureFlag !== undefined) {
		const flags = await localsOf(event).flags(options.hints);
		const unmet = unmetFlag(flags, options.featureFlag);
		if (unmet !== null) refuseFeature(flags, unmet, options.manageRoute || '/subscription');
	}
	state.admitted = true;
	return actor;
}

/** A key that `require` checked on its own (a person's token came beside it): gated by its own flag results. */
async function admitKey(event: Pick<RequestEvent, 'locals'> & { readonly request?: Request }, key: Actor, options: RequireOptions, open: boolean): Promise<Actor> {
	if (options.featureFlag === undefined && !open) refuse(403, { message: KEY_ROUTE_MESSAGE, code: 'KEY_ROUTE_NOT_OPEN' });
	if (options.featureFlag !== undefined) {
		const request = event.request as Request;
		const workspace = workspaceNamedBy(request.headers);
		const keyOnly = { headers: { 'x-api-key': request.headers.get('x-api-key')!.trim() } };
		const flags = await localsOf(event).server.flags.forRequest(keyOnly, options.hints ?? {}, workspace === undefined ? {} : { workspace }).catch(() => new FlagSet());
		const unmet = unmetFlag(flags, options.featureFlag);
		if (unmet !== null) refuseFeature(flags, unmet, options.manageRoute || '/subscription');
	}
	return key;
}

/**
 * The caller, once the flag is on for them: a 401 when the request carried no
 * credential, a 403 when the flag is off. Bridge works the flag out for the
 * caller. For a key, rules on the key's privileges apply, so only a key whose
 * privileges match the flag's rule gets in; this is what lets a key through
 * an endpoint. Fails closed: while Bridge cannot answer, every flag is off.
 */
export async function requireFlag(event: Pick<RequestEvent, 'locals'>, flag: string, hints?: Readonly<Record<string, Hint>>): Promise<Actor> {
	const state = stateOf(event);
	if (state.actor === null) error(401, 'Sign in first.');
	const flags = await localsOf(event).flags(hints);
	if (!flags.enabled(flag)) error(403, 'Not available.');
	state.admitted = true;
	return state.actor;
}

/** Counts usage of a metric for the caller's workspace ("count this"). Needs the app key in `bridgeHandle`. */
export function meter(
	event: Pick<RequestEvent, 'locals'>,
	metric: string,
	quantity?: number,
	options?: { readonly id?: string; readonly workspace?: string },
): void {
	localsOf(event).meter(metric, quantity, options);
}

/** The caller's flag results. A request without a person's token gets every flag's fallback. */
export function flagsFor(event: Pick<RequestEvent, 'locals'>, hints?: Readonly<Record<string, Hint>>): Promise<FlagSet> {
	return localsOf(event).flags(hints);
}
