/**
 * The server sign-in session in `bridgeHandle` (TBP-1318), against auth-core's strict session stand-in (G1, G2, G5):
 * the conformance rows copied unchanged from auth-core (`test-fixtures/conformance/server-session.ts`), then what only a
 * SvelteKit app has: pages sent by the route rules before they load, the session state for load functions, and the
 * cookies written through `event.cookies`.
 *
 * Each request runs the way SvelteKit runs it: `handle` with a `resolve` that calls the route, `error()` answered as
 * JSON, `event.cookies` added to what `resolve` answers and to a redirect thrown in `handle` (as SvelteKit's
 * respond.js does), and not to a Response the hook answers itself.
 */
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { isHttpError, isRedirect, json } from '@sveltejs/kit';
import { SERVER_SESSION, type Scenario, type SessionRow } from '../../../test-fixtures/conformance/server-session.js';
import { APP } from '../../../test-fixtures/signed/fixtures.js';
import { ALICE, APP_KEY, APP_ORIGIN, ISSUER, SESSION_SECRET, sessionStandIn, type Person, type SessionStandIn } from '../../../test-fixtures/signed/session-stand-in.js';
// auth-core's own sealing, for the row with a refresh cookie sealed for another issuer (not a public export).
import { seal, sealKeys } from '../../../../node_modules/@nebulr-group/bridge-auth-core/dist/server/session-seal.js';
import { setBuilding } from '../../../test-stubs/app-environment.js';
import { env as privateEnv } from '../../../test-stubs/env-private.js';
import { bridgeHandle, flagsFor, require, type BridgeHandleOptions, type BridgeLocals } from './index.js';
import { cookieOf } from './session.js';
import { resetHintsWarning } from './hints.js';

const BOB: Person = { id: 'usr-bob', email: 'bob@acme.test', workspaces: ['ws-acme'] };
const SECRET_A = 'a'.repeat(32) + '-first-secret-of-this-app';
const SECRET_B = 'b'.repeat(32) + '-second-secret-of-this-app';
const H = createHash('sha256').update(APP).digest('hex').slice(0, 8);
const RT = `__Host-bridge-rt-${H}`;
const AT = `__Host-bridge-at-${H}`;
const RULES = [
	{ match: '/', public: true },
	{ match: '/reports', featureFlag: 'reports', redirectTo: '/' },
	{ match: '/payroll', featureFlag: 'payroll', redirectTo: '/' },
] as const;

type Handle = ReturnType<typeof bridgeHandle>;
type Route = 'person' | 'keys-only' | 'page';

const opened: BridgeLocals[] = [];
afterEach(async () => {
	const servers = new Set(opened.splice(0).map((locals) => locals.server));
	for (const server of servers) await server.close();
	setBuilding(false);
});

/** A browser's cookie jar on the app's origin. */
class Jar {
	readonly cookies = new Map<string, string>();
	take(response: Response): this {
		for (const line of response.headers.getSetCookie()) {
			const [pair] = line.split(';');
			const at = (pair as string).indexOf('=');
			const name = (pair as string).slice(0, at);
			if (/Max-Age=0(;|$)/.test(line)) this.cookies.delete(name);
			else this.cookies.set(name, (pair as string).slice(at + 1));
		}
		return this;
	}
	header(): string {
		return [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
	}
	copy(): Jar {
		const jar = new Jar();
		for (const [name, value] of this.cookies) jar.cookies.set(name, value);
		return jar;
	}
	named(part: string): string | undefined {
		return [...this.cookies.keys()].find((name) => name.includes(part));
	}
}

interface Send {
	readonly method?: string;
	readonly body?: unknown;
	readonly origin?: string | null;
	readonly headers?: Record<string, string>;
	readonly at?: string;
}

function requestTo(path: string, jar: Jar | null, send: Send = {}): Request {
	const method = send.method ?? 'GET';
	const headers: Record<string, string> = { ...send.headers };
	if (jar !== null && jar.cookies.size > 0) headers['cookie'] = jar.header();
	const origin = send.origin === undefined ? (method === 'GET' ? null : APP_ORIGIN) : send.origin;
	if (origin !== null) headers['origin'] = origin;
	if (send.body !== undefined) headers['content-type'] = 'application/json';
	return new Request(`${send.at ?? APP_ORIGIN}${path}`, { method, headers, ...(send.body === undefined ? {} : { body: JSON.stringify(send.body) }) });
}

/** SvelteKit's cookie serialisation, as far as the session's attributes go. */
function serialize(name: string, value: string, options: Record<string, unknown>): string {
	const encode = (options['encode'] as ((value: string) => string) | undefined) ?? encodeURIComponent;
	const parts = [`${name}=${encode(value)}`];
	if (typeof options['maxAge'] === 'number') parts.push(`Max-Age=${String(options['maxAge'])}`);
	if (options['domain']) parts.push(`Domain=${String(options['domain'])}`);
	parts.push(`Path=${String(options['path'])}`);
	if (options['expires'] instanceof Date) parts.push(`Expires=${options['expires'].toUTCString()}`);
	if (options['httpOnly'] !== false) parts.push('HttpOnly');
	if (options['secure'] !== false) parts.push('Secure');
	if (typeof options['sameSite'] === 'string') parts.push(`SameSite=${options['sameSite'].charAt(0).toUpperCase()}${options['sameSite'].slice(1)}`);
	return parts.join('; ');
}

/** The routes behind the hook: an API route for a person, one for keys only, and a page that shows the session. */
async function route(kind: Route, event: { locals: Record<string, unknown>; request: Request }): Promise<Response> {
	if (kind === 'page') {
		const locals = event.locals['bridge'] as BridgeLocals;
		return json({ page: true, session: locals.session });
	}
	const actor = await require(event as never, kind === 'keys-only' ? { accept: 'api_token', featureFlag: 'reports' } : {});
	const session = (event.locals['bridge'] as BridgeLocals).session;
	return json({ caller: actor.kind, id: actor.id, email: session?.status === 'signed-in' ? session.user.email : null });
}

interface Ran {
	readonly response: Response;
	readonly locals: BridgeLocals | undefined;
	/** Whether the route ran. */
	readonly resolved: boolean;
}

/** One request through the hook, as SvelteKit runs it. */
async function kit(handle: Handle, request: Request, options: { route?: Route; address?: string; dataRequest?: boolean } = {}): Promise<Ran> {
	const set: string[] = [];
	const url = new URL(request.url);
	const event = {
		request,
		url,
		locals: {} as Record<string, unknown>,
		isDataRequest: options.dataRequest === true,
		route: { id: url.pathname },
		getClientAddress: () => options.address ?? '203.0.113.7',
		cookies: { set: (name: string, value: string, cookie: Record<string, unknown>) => void set.push(serialize(name, value, cookie)) },
	};
	let resolved = false;
	const resolve = async (given: typeof event): Promise<Response> => {
		resolved = true;
		let response: Response;
		try {
			response = await route(options.route ?? 'person', given);
		} catch (failure) {
			if (!isHttpError(failure)) throw failure;
			response = json(failure.body, { status: failure.status });
		}
		for (const line of set) response.headers.append('set-cookie', line);
		return response;
	};
	let response: Response;
	try {
		response = await handle({ event, resolve } as never);
	} catch (failure) {
		if (isRedirect(failure)) {
			response = new Response(null, { status: failure.status, headers: { location: failure.location } });
			for (const line of set) response.headers.append('set-cookie', line);
		} else if (isHttpError(failure)) response = json(failure.body, { status: failure.status });
		else throw failure;
	}
	const locals = event.locals['bridge'] as BridgeLocals | undefined;
	if (locals !== undefined) opened.push(locals);
	return { response, locals, resolved };
}

function handleFor(bridge: SessionStandIn, options: Partial<BridgeHandleOptions> = {}): Handle {
	return bridgeHandle({
		issuer: ISSUER,
		appKey: APP_KEY,
		fetch: bridge.fetch,
		revocationUpdates: 'polling',
		revocationIntervalMs: 20,
		usageFlushMs: 60_000,
		session: { secret: SESSION_SECRET },
		rules: RULES,
		...options,
	} as BridgeHandleOptions);
}

/** Signs a person in through the session routes, as the page and Bridge's sign-in steps do. */
async function signIn(bridge: SessionStandIn, handle: Handle, jar: Jar, options: { person?: Person; returnTo?: string; address?: string } = {}): Promise<Response> {
	const started = (await kit(handle, requestTo('/auth/session/start', jar, { method: 'POST', body: { returnTo: options.returnTo ?? '/dashboard' } }), { address: options.address ?? '203.0.113.7' })).response;
	if (started.status !== 200) throw new Error(`start answered ${String(started.status)}: ${await started.text()}`);
	jar.take(started);
	const { request } = (await started.json()) as { request: string };
	const back = new URL(bridge.approve(request, options.person));
	const returned = (await kit(handle, requestTo(`${back.pathname}${back.search}`, jar))).response;
	jar.take(returned);
	return returned;
}

const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

async function until<T>(ask: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
	let value = await ask();
	for (let tries = 0; !done(value) && tries < 100; tries += 1) {
		await tick(20);
		value = await ask();
	}
	return value;
}

async function signedIn(options: Partial<BridgeHandleOptions> = {}, standIn: Parameters<typeof sessionStandIn>[0] = {}) {
	const bridge = await sessionStandIn(standIn);
	const handle = handleFor(bridge, options);
	const jar = new Jar();
	await signIn(bridge, handle, jar);
	return { bridge, handle, jar };
}

function sessionLines(response: Response): string[] {
	return response.headers.getSetCookie().filter((line) => line.startsWith(`${RT}=`) || line.startsWith(`${AT}=`));
}

interface Prepared {
	readonly handle: Handle;
	readonly bridge: SessionStandIn;
	readonly request: Request;
	readonly address?: string;
	readonly sessionPerson?: string;
	readonly bearerPerson?: string;
	readonly after?: (response: Response) => Promise<void>;
}

/** Sets up one row's situation and the request it sends: auth-core's setups, through the hook. */
async function prepare(row: SessionRow): Promise<Prepared> {
	const scenario: Scenario = row.scenario;
	const path = row.target === 'person' || row.target === 'keys-only' ? '/api/me' : `/auth/session/${row.target}`;
	const method = row.method ?? (row.target === 'person' || row.target === 'keys-only' || row.target === 'callback' ? 'GET' : 'POST');
	const send = (jar: Jar | null, extra: Send = {}) => requestTo(path, jar, { method, ...extra });

	if (scenario === 'plain-http') {
		const bridge = await sessionStandIn();
		return { bridge, handle: handleFor(bridge), request: requestTo(path, null, { method, at: 'http://app.example.test', origin: 'http://app.example.test' }) };
	}
	if (scenario === 'start-over-limit') {
		const bridge = await sessionStandIn();
		const handle = handleFor(bridge);
		for (let i = 0; i < 10; i += 1) expect((await kit(handle, requestTo('/auth/session/start', null, { method: 'POST', body: {} }), { address: '198.51.100.9' })).response.status).toBe(200);
		return { bridge, handle, request: send(null, { body: {} }), address: '198.51.100.9' };
	}
	if (scenario.startsWith('callback-') || scenario === 'sign-in-over-session') {
		const bridge = await sessionStandIn();
		const handle = handleFor(bridge);
		const jar = new Jar();
		let oldSession: string | null = null;
		if (scenario === 'sign-in-over-session') {
			await signIn(bridge, handle, jar);
			oldSession = [...bridge.sessions.keys()][0] as string;
		}
		const started = (await kit(handle, requestTo('/auth/session/start', jar, { method: 'POST', body: { returnTo: scenario === 'callback-bad-return' ? 'https://evil.test/x' : '/dashboard' } }))).response;
		jar.take(started);
		const { request } = (await started.json()) as { request: string };
		const back = new URL(bridge.approve(request));
		if (scenario === 'callback-wrong-state') back.searchParams.set('state', `${back.searchParams.get('state') as string}x`);
		if (scenario === 'callback-wrong-iss') back.searchParams.set('iss', 'https://evil.test/identity-access/apps/app-acme');
		if (scenario === 'callback-no-flow') for (const name of [...jar.cookies.keys()]) if (name.includes('bridge-flow-')) jar.cookies.delete(name);
		const flowName = jar.named('bridge-flow-');
		return {
			bridge,
			handle,
			request: requestTo(`${back.pathname}${back.search}`, jar),
			after: async (response) => {
				if (row.then === 'old-session-ended') {
					const ended = await until(async () => bridge.sessions.get(oldSession as string)?.ended, (value) => value === true);
					expect(ended).toBe(true);
				}
				if (row.then === 'flow-cookie-deleted') expect(response.headers.getSetCookie().find((line) => line.startsWith(`${flowName as string}=`))).toMatch(/Max-Age=0(;|$)/);
			},
		};
	}
	if (scenario === 'list-behind') {
		const made = await signedIn({ strictLagMs: 150, maxLagMs: 300_000 });
		await kit(made.handle, requestTo('/api/me', made.jar));
		made.bridge.setListDown(true);
		await tick(400);
		return { ...made, request: send(made.jar) };
	}
	if (scenario === 'older-key' || scenario === 'wrong-key-refresh') {
		const bridge = await sessionStandIn();
		const before = handleFor(bridge, { session: { secret: SECRET_A } });
		const jar = new Jar();
		await signIn(bridge, before, jar);
		if (scenario === 'wrong-key-refresh') jar.cookies.delete(AT);
		const handle = handleFor(bridge, { session: { secret: scenario === 'older-key' ? [SECRET_B, SECRET_A] : SECRET_B } });
		return { bridge, handle, request: send(jar) };
	}

	const made = await signedIn();
	const { bridge, handle, jar } = made;
	const sessionId = [...bridge.sessions.keys()][0] as string;
	switch (scenario) {
		case 'fresh':
			return { ...made, request: send(jar), sessionPerson: ALICE.id };
		case 'expired-access':
			jar.cookies.delete(AT);
			return { ...made, request: send(jar), sessionPerson: ALICE.id };
		case 'previous-unused': {
			const old = jar.copy();
			jar.cookies.delete(AT);
			await kit(handle, requestTo('/api/me', jar));
			old.cookies.delete(AT);
			return { ...made, request: send(old) };
		}
		case 'previous-used': {
			const old = jar.copy();
			for (let i = 0; i < 2; i += 1) {
				jar.cookies.delete(AT);
				jar.take((await kit(handle, requestTo('/api/me', jar))).response);
			}
			old.cookies.delete(AT);
			return { ...made, request: send(old) };
		}
		case 'ended-at-bridge':
		case 'removed-member': {
			const access = jar.cookies.get(AT) as string;
			if (scenario === 'ended-at-bridge') await bridge.endSession(sessionId);
			else await bridge.removeMember(ALICE.id, 'ws-acme');
			const refused = await until(async () => (await kit(handle, requestTo('/api/me', null, { headers: { authorization: `Bearer ${access}` } }))).response.status, (status) => status === 401);
			expect(refused).toBe(401);
			return { ...made, request: send(jar) };
		}
		case 'tampered-refresh': {
			const value = jar.cookies.get(RT) as string;
			jar.cookies.set(RT, `${value.slice(0, -4)}${value.slice(-4) === 'AAAA' ? 'BBBB' : 'AAAA'}`);
			return { ...made, request: send(jar) };
		}
		case 'other-issuer-refresh': {
			const keys = await sealKeys([SESSION_SECRET]);
			jar.cookies.set(RT, await seal(keys, RT, 'https://other-bridge.test/identity-access/apps/app-acme', 'some-refresh-token'));
			jar.cookies.delete(AT);
			return { ...made, request: send(jar) };
		}
		case 'other-app-cookies': {
			const other = new Jar();
			other.cookies.set('__Host-bridge-rt-0badc0de', jar.cookies.get(RT) as string);
			other.cookies.set('__Host-bridge-at-0badc0de', jar.cookies.get(AT) as string);
			return { ...made, request: send(other) };
		}
		case 'foreign-origin':
			return { ...made, request: send(jar, { origin: 'https://evil.test' }) };
		case 'no-origin-same-site':
			return { ...made, request: send(jar, { origin: null, headers: { 'sec-fetch-site': 'same-origin' } }) };
		case 'bearer-of-another': {
			const bobJar = new Jar();
			await signIn(bridge, handle, bobJar, { person: BOB, address: '203.0.113.8' });
			return { ...made, request: send(jar, { headers: { authorization: `Bearer ${bobJar.cookies.get(AT) as string}` } }), sessionPerson: ALICE.id, bearerPerson: BOB.id };
		}
		case 'sign-out-bridge-down': {
			bridge.setDown(true);
			return {
				...made,
				request: send(jar, { body: {} }),
				after: async () => {
					const tries = () => bridge.calls.filter((call) => call.path.endsWith('/revoke')).length;
					const first = tries();
					bridge.setDown(false);
					await tick(1_200);
					expect(tries()).toBeGreaterThan(first);
					expect(bridge.sessions.get(sessionId)?.ended).toBe(true);
				},
			};
		}
		default:
			throw new Error(`No setup for ${scenario}`);
	}
}

describe('server session: the conformance rows, copied unchanged from auth-core', () => {
	const rows = SERVER_SESSION.filter((row) => row.only === undefined);
	it.each(rows.map((row) => [row.line, row] as const))('%s', async (_line, row) => {
		const prepared = await prepare(row);
		const { response } = await kit(prepared.handle, prepared.request, { route: row.target === 'keys-only' ? 'keys-only' : 'person', ...(prepared.address === undefined ? {} : { address: prepared.address }) });
		const text = await response.clone().text();
		const body = (text === '' ? {} : JSON.parse(text)) as Record<string, unknown>;
		expect({ status: response.status, code: body['code'] }, text).toEqual({ status: row.status, code: row.code ?? body['code'] });
		if (row.message !== undefined) expect(String(body['message'])).toContain(row.message);
		if (row.caller !== undefined) expect(body['caller']).toBe(row.caller);
		if (row.who === 'session') expect(body['id']).toBe(prepared.sessionPerson);
		if (row.who === 'bearer') expect(body['id']).toBe(prepared.bearerPerson);
		for (const [name, value] of Object.entries(row.body ?? {})) expect(body[name]).toEqual(value);
		for (const [name, part] of Object.entries(row.headers ?? {})) expect(String(response.headers.get(name))).toContain(part);
		const lines = sessionLines(response);
		if (row.setCookie === 'none') expect(lines).toEqual([]);
		if (row.setCookie === 'both') expect(lines.map((line) => [line.split('=')[0], /Max-Age=0(;|$)/.test(line)])).toEqual([[RT, false], [AT, false]]);
		if (row.setCookie === 'refresh') expect(lines.map((line) => [line.split('=')[0], /Max-Age=0(;|$)/.test(line)])).toEqual([[RT, false]]);
		if (row.setCookie === 'cleared') {
			expect(lines.length).toBeGreaterThan(0);
			for (const line of lines) expect(line).toMatch(/Max-Age=0(;|$)/);
		}
		await prepared.after?.(response);
	});
});

const html = { accept: 'text/html,application/xhtml+xml' };

describe('server session: pages, decided before they load (bridge-svelte rows)', () => {
	it('sends a signed-out visitor from a protected page to sign in, with the page to come back to', async () => {
		const bridge = await sessionStandIn();
		const ran = await kit(handleFor(bridge), requestTo('/dashboard?tab=2', null, { headers: html }), { route: 'page' });
		expect(ran.response.status).toBe(307);
		expect(ran.response.headers.get('location')).toBe('/auth/sign-in?redirectUri=%2Fdashboard%3Ftab%3D2');
		expect(ran.resolved).toBe(false);
	});

	it('answers a client-side navigation (a data request) with the same redirect, never the page data', async () => {
		const bridge = await sessionStandIn();
		const ran = await kit(handleFor(bridge), requestTo('/dashboard', null), { route: 'page', dataRequest: true });
		expect(ran.response.status).toBe(307);
		expect(ran.resolved).toBe(false);
	});

	it('renders a public page signed out, and the sign-in pages, with no redirect', async () => {
		const bridge = await sessionStandIn();
		const handle = handleFor(bridge);
		for (const path of ['/', '/auth/sign-in']) {
			const ran = await kit(handle, requestTo(path, null, { headers: html }), { route: 'page' });
			expect(ran.response.status, path).toBe(200);
			expect(ran.locals?.session).toEqual({ status: 'signed-out', reason: 'never-signed-in' });
		}
	});

	it('renders a protected page for the signed-in person, with the session state from the verified token and no token', async () => {
		const { handle, jar } = await signedIn();
		const ran = await kit(handle, requestTo('/dashboard', jar, { headers: html }), { route: 'page' });
		expect(ran.response.status).toBe(200);
		expect(ran.locals?.session).toEqual({ status: 'signed-in', user: { id: ALICE.id, email: ALICE.email, emailVerified: true }, workspace: { id: 'ws-acme', standing: 'active', role: 'OWNER', privileges: ['billing:manage', 'users:write'] } });
		const text = await ran.response.text();
		expect(text).not.toContain(jar.cookies.get(AT) as string);
		expect(text).not.toMatch(/eyJ[\w-]+\.[\w-]+\.[\w-]+/);
	});

	it('renews an expired access token on a page load, and writes both cookies on the page', async () => {
		const { handle, jar } = await signedIn();
		jar.cookies.delete(AT);
		const ran = await kit(handle, requestTo('/dashboard', jar, { headers: html }), { route: 'page' });
		expect(ran.response.status).toBe(200);
		expect(sessionLines(ran.response).map((line) => line.split('=')[0])).toEqual([RT, AT]);
		expect(ran.locals?.session?.status).toBe('signed-in');
	});

	it('sends a page load with an ended session to sign in, and clears the cookies on the redirect', async () => {
		const { bridge, handle, jar } = await signedIn();
		const access = jar.cookies.get(AT) as string;
		await bridge.endSession([...bridge.sessions.keys()][0] as string);
		await until(async () => (await kit(handle, requestTo('/api/me', null, { headers: { authorization: `Bearer ${access}` } }))).response.status, (status) => status === 401);
		const ran = await kit(handle, requestTo('/dashboard', jar, { headers: html }), { route: 'page' });
		expect(ran.response.status).toBe(307);
		expect(ran.response.headers.get('location')).toMatch(/^\/auth\/sign-in\?redirectUri=/);
		const lines = sessionLines(ran.response);
		expect(lines.length).toBeGreaterThan(0);
		for (const line of lines) expect(line).toMatch(/Max-Age=0(;|$)/);
	});

	it('renders a public page signed out after the session ended there, saying why', async () => {
		const { bridge, handle, jar } = await signedIn();
		await bridge.endSession([...bridge.sessions.keys()][0] as string);
		jar.cookies.delete(AT);
		const ran = await kit(handle, requestTo('/', jar, { headers: html }), { route: 'page' });
		expect(ran.response.status).toBe(200);
		expect(ran.locals?.session).toEqual({ status: 'signed-out', reason: 'session-ended' });
	});

	it("sends a page to its rule's redirectTo when its flag is off for the person, and shows it when on", async () => {
		const { handle, jar } = await signedIn();
		const off = await kit(handle, requestTo('/payroll', jar, { headers: html }), { route: 'page' });
		expect(off.response.status).toBe(307);
		expect(off.response.headers.get('location')).toBe('/');
		const on = await kit(handle, requestTo('/reports', jar, { headers: html }), { route: 'page' });
		expect(on.response.status).toBe(200);
	});

	it('refuses an API call with no session by the rules (TBP-1363): no redirect, a 401 problem, and the route never runs', async () => {
		const bridge = await sessionStandIn();
		const ran = await kit(handleFor(bridge), requestTo('/api/me', null, { headers: { accept: 'application/json' } }));
		expect(ran.response.status).toBe(401);
		expect(ran.response.headers.get('content-type')).toBe('application/problem+json');
		expect(ran.resolved).toBe(false);
	});

	it('sends a page whose flag is off and whose rule names no redirectTo to 403 (TBP-1363)', async () => {
		const { handle, jar } = await signedIn({ rules: [{ match: '/', public: true }, { match: '/payroll', featureFlag: 'payroll' }] });
		const ran = await kit(handle, requestTo('/payroll', jar, { headers: html }), { route: 'page' });
		expect(ran.response.status).toBe(403);
		expect(ran.resolved).toBe(false);
	});

	it('decides a form action by the rules with the session: through when signed in, a 401 problem without (TBP-1363)', async () => {
		const { handle, jar } = await signedIn();
		const form = { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'text/html' } };
		expect((await kit(handle, requestTo('/dashboard?/save', jar, form), { route: 'page' })).response.status).toBe(200);
		const refused = await kit(handle, requestTo('/dashboard?/save', null, form), { route: 'page' });
		expect(refused.response.status).toBe(401);
		expect(refused.response.headers.get('content-type')).toBe('application/problem+json');
		expect(refused.resolved).toBe(false);
	});

	it('takes defaultAccess: public pages unless a rule says otherwise', async () => {
		const bridge = await sessionStandIn();
		const ran = await kit(handleFor(bridge, { rules: [], defaultAccess: 'public' }), requestTo('/dashboard', null, { headers: html }), { route: 'page' });
		expect(ran.response.status).toBe(200);
	});
});

describe('server session: the rest of the hook', () => {
	it('keeps require(event) and flagsFor(event) as they are: the session is an ordinary bearer to them', async () => {
		const { handle, jar } = await signedIn();
		const ran = await kit(handle, requestTo('/api/me', jar));
		expect(await ran.response.json()).toMatchObject({ caller: 'person', id: ALICE.id, email: ALICE.email });
		const event = { locals: { bridge: ran.locals } };
		expect((await flagsFor(event as never)).enabled('reports')).toBe(true);
		expect(await require(event as never, { featureFlag: 'reports' })).toMatchObject({ id: ALICE.id });
	});

	it('writes the cookies through event.cookies with every attribute of auth-core\'s line', async () => {
		const { handle, jar } = await signedIn();
		jar.cookies.delete(AT);
		const ran = await kit(handle, requestTo('/api/me', jar));
		for (const line of sessionLines(ran.response)) {
			expect(line).toMatch(/; Path=\//);
			expect(line).toMatch(/; HttpOnly/);
			expect(line).toMatch(/; Secure/);
			expect(line).toMatch(/; SameSite=Lax/);
			expect(line).not.toMatch(/Domain=/);
		}
	});

	it('reads a Set-Cookie line into SvelteKit cookie options, keeping the value as it is', () => {
		expect(cookieOf('bridge-at-1=a.b-c_d; Max-Age=300; Path=/; HttpOnly; SameSite=Lax')).toEqual({
			name: 'bridge-at-1',
			value: 'a.b-c_d',
			options: { path: '/', httpOnly: true, secure: false, sameSite: 'lax', maxAge: 300, encode: expect.any(Function) },
		});
		expect(cookieOf('x=1; Max-Age=0; Path=/; Secure')?.options).toMatchObject({ maxAge: 0, secure: true, httpOnly: false });
		expect(cookieOf('no-equals-sign')).toBeNull();
	});

	it('uses the plain cookie names on localhost, without Secure', async () => {
		const bridge = await sessionStandIn();
		const handle = handleFor(bridge);
		const started = await kit(handle, requestTo('/auth/session/start', null, { method: 'POST', body: {}, at: 'http://localhost:5173', origin: 'http://localhost:5173' }));
		expect(started.response.status).toBe(200);
		for (const line of started.response.headers.getSetCookie()) {
			expect(line).toMatch(/^bridge-flow-/);
			expect(line).not.toMatch(/Secure/);
		}
	});

	it('gives load functions no session state without session mode', async () => {
		const bridge = await sessionStandIn();
		const ran = await kit(bridgeHandle({ issuer: ISSUER, appKey: APP_KEY, fetch: bridge.fetch, revocationUpdates: 'polling' }), requestTo('/dashboard', null, { headers: html }), { route: 'page' });
		expect(ran.response.status).toBe(200);
		expect(ran.locals?.session).toBeNull();
	});

	it('refuses to start in session mode without a secret, and says how to fix it', async () => {
		const bridge = await sessionStandIn();
		for (const secret of [undefined, '', 'too-short', []]) {
			expect(() => handleFor(bridge, { session: { secret } as never })).toThrow(/session mode needs a secret/);
		}
	});

	it('session: true reads the secret from BRIDGE_SESSION_SECRET; the cookies open with that secret; empty refuses to start (TBP-1363)', async () => {
		privateEnv['BRIDGE_SESSION_SECRET'] = SESSION_SECRET;
		try {
			const { bridge, jar } = await signedIn({ session: true });
			// Sealed with the environment's secret: a handle given the same secret explicitly opens them.
			const explicit = handleFor(bridge, { session: { secret: SESSION_SECRET } });
			const ran = await kit(explicit, requestTo('/dashboard', jar, { headers: html }), { route: 'page' });
			expect(ran.locals?.session).toMatchObject({ status: 'signed-in' });
			privateEnv['BRIDGE_SESSION_SECRET'] = '';
			expect(() => handleFor(bridge, { session: true })).toThrow(/BRIDGE_SESSION_SECRET/);
			delete privateEnv['BRIDGE_SESSION_SECRET'];
			expect(() => handleFor(bridge, { session: true })).toThrow(/BRIDGE_SESSION_SECRET/);
			setBuilding(true);
			expect(() => bridgeHandle({ issuer: ISSUER, fetch: bridge.fetch, session: true })).not.toThrow();
		} finally {
			delete privateEnv['BRIDGE_SESSION_SECRET'];
		}
	});

	it('starts while SvelteKit builds, without the secrets (no session is made then)', async () => {
		setBuilding(true);
		const bridge = await sessionStandIn();
		expect(() => bridgeHandle({ issuer: ISSUER, fetch: bridge.fetch, session: { secret: '' } })).not.toThrow();
	});
});

/** The issuer's metadata with Bridge's visitor flags endpoint listed (the stand-ins list none). */
async function withVisitorFlags(response: Response, origin: string): Promise<Response> {
	const metadata = (await response.json()) as { bridge_app?: string; bridge_endpoints?: Record<string, Record<string, string>> };
	const v2 = metadata.bridge_endpoints?.['2'];
	if (v2 !== undefined) v2['flags_visitor'] = `${origin}/v2/flags/apps/${metadata.bridge_app ?? 'app'}`;
	return Response.json(metadata);
}

describe('the server hints function reaches the route rules', () => {
	// The beta dashboard: Bridge's rule for `dashboard-preview` reads the hint `betaEnrolled`.
	const HINT_RULES = [
		{ match: '/', public: true },
		{ match: '/preview', featureFlag: 'dashboard-preview', redirectTo: '/' },
		{ match: '/api/preview', featureFlag: 'dashboard-preview' },
		{ match: '/beta', public: true, featureFlag: 'dashboard-preview', redirectTo: '/' },
	];
	type Hints = Record<string, unknown>;

	/** The stand-in, with Bridge's rule for `dashboard-preview` and every flag read's context kept. */
	async function withHints(hints: BridgeHandleOptions['hints'], more: Partial<BridgeHandleOptions> = {}) {
		const bridge = await sessionStandIn();
		const contexts: Hints[] = [];
		const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
			const request = new Request(input, init);
			if (request.method === 'POST' && request.url.endsWith('/ofrep/v1/evaluate/flags')) {
				const context = ((await request.clone().json()) as { context: Hints }).context;
				contexts.push(context);
				return Response.json({ flags: [{ key: 'dashboard-preview', value: context['betaEnrolled'] === true, reason: 'TARGETING_MATCH' }, { key: 'bridge-workspace-paid', value: true, reason: 'STATIC' }] });
			}
			if (request.url.endsWith('/.well-known/openid-configuration')) return withVisitorFlags(await bridge.fetch(request), new URL(request.url).origin);
			return bridge.fetch(request);
		}) as typeof fetch;
		const handle = handleFor({ ...bridge, fetch: fetchFn } as SessionStandIn, { rules: HINT_RULES, ...(hints === undefined ? {} : { hints }), ...more });
		const jar = new Jar();
		await signIn(bridge, handle, jar);
		return { handle, jar, contexts };
	}
	const db = { isBetaEnrolled: async (workspaceId: string) => workspaceId === 'ws-acme' };

	it('decides a page before it loads with the hints: redirect when the hint says no, the page when it says yes', async () => {
		const enrolled = await withHints(async (_event, actor) => ({ betaEnrolled: actor?.workspaceId ? await db.isBetaEnrolled(actor.workspaceId) : false }));
		const on = await kit(enrolled.handle, requestTo('/preview', enrolled.jar, { headers: html }), { route: 'page' });
		expect(on.response.status).toBe(200);
		const outside = await withHints(() => ({ betaEnrolled: false }));
		const off = await kit(outside.handle, requestTo('/preview', outside.jar, { headers: html }), { route: 'page' });
		expect(off.response.status).toBe(307);
		expect(off.response.headers.get('location')).toBe('/');
		expect(off.resolved).toBe(false);
	});

	it('decides an API route with the hints: through when on, 403 FEATURE_OFF when off', async () => {
		const enrolled = await withHints(() => ({ betaEnrolled: true }));
		expect((await kit(enrolled.handle, requestTo('/api/preview', enrolled.jar))).response.status).toBe(200);
		const outside = await withHints(() => ({ betaEnrolled: false }));
		const off = await kit(outside.handle, requestTo('/api/preview', outside.jar));
		expect(off.response.status).toBe(403);
		expect(await off.response.json()).toMatchObject({ code: 'FEATURE_OFF', flag: 'dashboard-preview' });
		expect(off.resolved).toBe(false);
	});

	it('is called at most once per request, with the verified caller, and not at all when nothing reads flags', async () => {
		const actors: unknown[] = [];
		const { handle, jar } = await withHints((_event, actor) => {
			actors.push(actor?.id ?? null);
			return { betaEnrolled: true };
		});
		const before = actors.length;
		const ran = await kit(handle, requestTo('/api/preview', jar));
		// The rule read the flags; the route reads them again through require, flagsFor and locals.
		const event = { locals: { bridge: ran.locals } };
		await require(event as never, { featureFlag: 'dashboard-preview' });
		await flagsFor(event as never);
		await ran.locals?.flags();
		expect(actors.slice(before)).toEqual([ALICE.id]);
		const quiet = actors.length;
		await kit(handle, requestTo('/', jar, { headers: html }), { route: 'page' });
		expect(actors.length).toBe(quiet);
	});

	it('is the default hints of require, requireFlag-style reads and flagsFor; hints passed add to it and win on a key', async () => {
		const { handle, jar, contexts } = await withHints(() => ({ betaEnrolled: true, country: 'SE' }));
		const ran = await kit(handle, requestTo('/api/preview', jar));
		const event = { locals: { bridge: ran.locals } };
		expect((await flagsFor(event as never)).enabled('dashboard-preview')).toBe(true);
		expect(contexts.at(-1)).toEqual({ betaEnrolled: true, country: 'SE' });
		const passed = await flagsFor(event as never, { betaEnrolled: false, page: 'charts' });
		expect(passed.enabled('dashboard-preview')).toBe(false);
		expect(contexts.at(-1)).toEqual({ betaEnrolled: false, country: 'SE', page: 'charts' });
		await expect(require(event as never, { featureFlag: 'dashboard-preview', hints: { betaEnrolled: false } })).rejects.toMatchObject({ status: 403 });
		expect(await require(event as never, { featureFlag: 'dashboard-preview' })).toMatchObject({ id: ALICE.id });
	});

	it('fails closed when the function throws: the page is redirected, the API route refused, one [bridge] warning per process', async () => {
		resetHintsWarning();
		const warnings: string[] = [];
		const realWarn = console.warn;
		console.warn = (message: unknown) => void warnings.push(String(message));
		try {
			const { handle, jar, contexts } = await withHints(() => {
				throw new Error('database down');
			});
			const page = await kit(handle, requestTo('/preview', jar, { headers: html }), { route: 'page' });
			expect(page.response.status).toBe(307);
			const api = await kit(handle, requestTo('/api/preview', jar));
			expect(api.response.status).toBe(403);
			expect(contexts.every((each) => each['betaEnrolled'] === undefined)).toBe(true);
			expect(warnings.filter((each) => each.startsWith('[bridge]') && each.includes('database down'))).toHaveLength(1);
		} finally {
			console.warn = realWarn;
		}
	});

	it('fails closed when the function takes longer than hintsTimeoutMs', async () => {
		resetHintsWarning();
		const realWarn = console.warn;
		const warnings: string[] = [];
		console.warn = (message: unknown) => void warnings.push(String(message));
		try {
			const { handle, jar } = await withHints(() => new Promise((resolve) => setTimeout(() => resolve({ betaEnrolled: true }), 500)), { hintsTimeoutMs: 20 });
			const page = await kit(handle, requestTo('/preview', jar, { headers: html }), { route: 'page' });
			expect(page.response.status).toBe(307);
			expect(warnings.some((each) => each.startsWith('[bridge]') && each.includes('20 ms'))).toBe(true);
		} finally {
			console.warn = realWarn;
		}
	});

	it('gives a visitor null for the caller', async () => {
		const actors: unknown[] = [];
		const { handle } = await withHints((_event, actor) => {
			actors.push(actor);
			return {};
		});
		const ran = await kit(handle, requestTo('/', null, { headers: html }), { route: 'page' });
		await ran.locals?.flags();
		expect(actors.at(-1)).toBeNull();
	});

	it("decides a visitor's page with the visitor's hints: on with the hint, redirectTo without it", async () => {
		const on = await withHints(() => ({ betaEnrolled: true }));
		expect((await kit(on.handle, requestTo('/beta', null, { headers: html }), { route: 'page' })).response.status).toBe(200);
		expect(on.contexts.at(-1)).toEqual({ betaEnrolled: true });
		const off = await withHints(() => ({}));
		const away = await kit(off.handle, requestTo('/beta', null, { headers: html }), { route: 'page' });
		expect(away.response.status).toBe(307);
		expect(away.response.headers.get('location')).toBe('/');
	});

	it("never sends Bridge's own facts (bridge: keys) from the app's hints", async () => {
		const { handle, jar, contexts } = await withHints(() => ({ betaEnrolled: true, 'bridge:billing.entitlement.reports': true }));
		await kit(handle, requestTo('/api/preview', jar));
		expect(contexts.length).toBeGreaterThan(0);
		expect(contexts.every((each) => Object.keys(each).every((key) => !key.startsWith('bridge:')))).toBe(true);
	});

	it('refuses hints that are not a function and a hintsTimeoutMs that is not above 0', () => {
		expect(() => bridgeHandle({ issuer: ISSUER, appKey: APP_KEY, hints: { betaEnrolled: true } as never })).toThrow(/hints/);
		expect(() => bridgeHandle({ issuer: ISSUER, appKey: APP_KEY, hints: () => ({}), hintsTimeoutMs: -1 })).toThrow(/hintsTimeoutMs/);
	});
});
