/**
 * The server helpers against tokens and revocation lists signed exactly like
 * Bridge's (auth-core's fixtures), so the 401s and 503s are the real ones.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP, makeKeyRing, mint, tamper, type KeyRing } from '../../../test-fixtures/signed/fixtures.js';
import { fakeRevocationList, makeLaneKey, type LaneKey } from '../../../test-fixtures/signed/revocation-fixtures.js';
import { isHttpError } from '@sveltejs/kit';
import { bridgeHandle, flagsFor, meter, require, requireActor, requireFlag, type RequireOptions } from './index.js';
import { forgetDeprecations } from './deprecated.js';
import { setBuilding } from '../../../test-stubs/app-environment.js';
import { env as publicEnv } from '../../../test-stubs/env-public.js';
import { env as privateEnv } from '../../../test-stubs/env-private.js';

const ORIGIN = 'https://bridge.test';
const ISSUER = `${ORIGIN}/identity-access/apps/${APP}`;
const AUDIENCE = `${ORIGIN}/api`;
const LIST = `${ORIGIN}/v2/lanes`;
const JWKS = `${ORIGIN}/v2/identity-access/apps/${APP}/jwks.json`;
const LANES = ['identity-access', 'accounts', 'billing', 'app-registry'] as const;
const INTROSPECT = `${ORIGIN}/v2/identity-access/apps/${APP}/introspect`;
const FLAGS = `${ORIGIN}/v2/flags/ofrep/v1/evaluate/flags`;
/** Two keys: one holds the privilege the `reports` flag's rule asks for, one does not. */
const KEYS: Record<string, { sub: string; kind: string; privileges: string[]; reports: boolean }> = {
	'key-holder': { sub: 'key-1', kind: 'app_key', privileges: ['reports:read'], reports: true },
	'key-bare': { sub: 'key-2', kind: 'service_account_key', privileges: [], reports: false },
};
const offline = (() => Promise.reject(new TypeError('offline'))) as unknown as typeof fetch;

/** The Bridge-Workspace each flags read carried, in order (null: none). */
const workspacesSent: (string | null)[] = [];

async function issuer(options: { listNow?: () => number; workspaceFlags?: boolean } = {}) {
	const ring = await makeKeyRing();
	const laneKeys: Record<string, LaneKey> = {};
	for (const lane of LANES) laneKeys[lane] = await makeLaneKey(lane);
	const list = fakeRevocationList(laneKeys, APP, options.listNow ?? (() => Date.now()), { list: LIST, jwks: JWKS });
	list.setKeys({ keys: [ring.app.publicJwk, ...Object.values(laneKeys).map((key) => key.publicJwk)] });
	const metadata = {
		issuer: ISSUER,
		token_endpoint: `${ORIGIN}/v2/identity-access/apps/${APP}/token`,
		introspection_endpoint: `${ORIGIN}/v2/identity-access/apps/${APP}/introspect`,
		jwks_uri: JWKS,
		bridge_app: APP,
		bridge_access_token_audience: AUDIENCE,
		bridge_revocation_lanes: Object.fromEntries(LANES.map((lane) => [lane, `${LIST}/${lane}`])),
		bridge_endpoints: { '2': { sign_in: `${ORIGIN}/v2/identity-access/apps/${APP}/sign-in`, accounts: `${ORIGIN}/v2/accounts`, billing: `${ORIGIN}/v2/billing`, flags: `${ORIGIN}/v2/flags` } },
	};
	const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = new Request(input, init).url;
		if (url === `${ISSUER}/.well-known/openid-configuration`) return Response.json(metadata);
		const key = new Request(input, init).headers.get('x-api-key');
		if (url === FLAGS) {
			workspacesSent.push(new Request(input, init).headers.get('bridge-workspace'));
			// Bridge works the flag out for the key's own privileges.
			const known = key === null ? undefined : KEYS[key];
			const person = new Request(input, init).headers.get('authorization')?.startsWith('Bearer ') === true;
			// The workspace's own flags, which a person's write is checked against (active and paid).
			const workspace = person && options.workspaceFlags === true ? [{ key: 'bridge-workspace-active', value: true, reason: 'STATIC' }, { key: 'bridge-workspace-paid', value: true, reason: 'STATIC' }] : [];
			// `exports` is a plan feature no one's plan has: off, with the entitlement that would turn it on.
			const exports = { key: 'exports', value: false, reason: 'TARGETING_MATCH', metadata: { why: 'plan', entitlement: 'exports' } };
			return Response.json({ flags: [{ key: 'reports', value: person || (known?.reports ?? false), reason: 'TARGETING_MATCH' }, exports, ...workspace] });
		}
		if (url === INTROSPECT) {
			const { token } = (await new Request(input, init).json()) as { token: string };
			const known = KEYS[token];
			if (known === undefined) return Response.json({ active: false });
			return Response.json({ active: true, type: 'api', sub: known.sub, appId: APP, tenantId: known.kind === 'app_key' ? null : 'ws-acme', kind: known.kind, privileges: known.privileges });
		}
		return list.fetch(input, init);
	}) as typeof fetch;
	return { ring, list, fetchFn };
}

function personToken(ring: KeyRing, overrides: Record<string, unknown> = {}) {
	const now = Math.floor(Date.now() / 1000);
	return mint(
		ring.app,
		{ aid: APP, tid: 'ws-acme', mid: 'mem-1', role: 'OWNER', wst: 'active', sid: 'ses-1', client_id: APP, auth_time: now, amr: ['pwd'], email: 'alice@acme.test', email_verified: true, jti: 'jti-1', ...overrides },
		{ issuer: ISSUER, audience: AUDIENCE, subject: 'usr-alice', typ: 'at+jwt' },
	);
}

function eventFor(headers: Record<string, string> = {}, method = 'GET', path = '/api/x') {
	return { request: new Request(`https://app.example.com${path}`, { method, headers }), url: new URL(`https://app.example.com${path}`), locals: {} as Record<string, unknown> };
}

async function run(handle: ReturnType<typeof bridgeHandle>, event: ReturnType<typeof eventFor>) {
	const resolve = vi.fn(async () => new Response('ok'));
	const response = await handle({ event, resolve } as never);
	return { response, resolve };
}

describe('bridgeHandle', () => {
	it('gives the route the caller of a good token', async () => {
		const { ring, fetchFn } = await issuer();
		const handle = bridgeHandle({ issuer: ISSUER, appKey: 'app-key-1', fetch: fetchFn });
		const event = eventFor({ authorization: `Bearer ${await personToken(ring)}` });
		const { response, resolve } = await run(handle, event);
		expect(await response.text()).toBe('ok');
		expect(resolve).toHaveBeenCalledOnce();
		expect(requireActor(event as never)).toMatchObject({ kind: 'person', id: 'usr-alice', workspaceId: 'ws-acme', sessionId: 'ses-1' });
	});

	it('answers a bad signature 401 with WWW-Authenticate, and the route never runs', async () => {
		const { ring, fetchFn } = await issuer();
		const handle = bridgeHandle({ issuer: ISSUER, appKey: 'app-key-1', fetch: fetchFn });
		const forged = tamper(await personToken(ring), (payload) => (payload['sub'] = 'usr-mallory'));
		const { response, resolve } = await run(handle, eventFor({ authorization: `Bearer ${forged}` }));
		expect(response.status).toBe(401);
		expect(response.headers.get('www-authenticate')).toBe('Bearer');
		expect(resolve).not.toHaveBeenCalled();
	});

	it('answers 401 once the session has ended', async () => {
		const { ring, list, fetchFn } = await issuer();
		const handle = bridgeHandle({ issuer: ISSUER, appKey: 'app-key-1', fetch: fetchFn, revocationIntervalMs: 20 });
		const token = await personToken(ring);
		expect((await run(handle, eventFor({ authorization: `Bearer ${token}` }))).response.status).toBe(200);
		await list.revoke('identity-access', { kind: 'session', id: 'ses-1' });
		let status = 200;
		for (let tries = 0; status === 200 && tries < 100; tries += 1) {
			await new Promise((resolve) => setTimeout(resolve, 20));
			status = (await run(handle, eventFor({ authorization: `Bearer ${token}` }))).response.status;
		}
		expect(status).toBe(401);
	});

	it('answers a write in a workspace waiting to be deleted 403 with the workspace-not-active problem, and lets the read through (TBP-1165)', async () => {
		const { ring, fetchFn } = await issuer();
		const handle = bridgeHandle({ issuer: ISSUER, appKey: 'app-key-1', fetch: fetchFn });
		const token = await personToken(ring, { wst: 'deletion_scheduled' });
		expect((await run(handle, eventFor({ authorization: `Bearer ${token}` }, 'GET'))).response.status).toBe(200);
		const write = await run(handle, eventFor({ authorization: `Bearer ${token}` }, 'POST'));
		expect(write.response.status).toBe(403);
		expect(write.response.headers.get('content-type')).toBe('application/problem+json');
		expect(await write.response.json()).toMatchObject({ type: 'urn:bridge:problem:workspace-not-active', status: 403, standing: 'deletion_scheduled' });
		expect(write.resolve).not.toHaveBeenCalled();
	});

	it('answers a write 503 while the revocation list is behind, and lets the read through', async () => {
		// The lanes vouch for a minute ago: fine for a read, too old for a write.
		const { ring, fetchFn } = await issuer({ listNow: () => Date.now() - 60_000 });
		const handle = bridgeHandle({ issuer: ISSUER, appKey: 'app-key-1', fetch: fetchFn });
		const token = await personToken(ring);
		expect((await run(handle, eventFor({ authorization: `Bearer ${token}` }, 'GET'))).response.status).toBe(200);
		const write = await run(handle, eventFor({ authorization: `Bearer ${token}` }, 'POST'));
		expect(write.response.status).toBe(503);
		expect(write.resolve).not.toHaveBeenCalled();
	});

	it('leaves Authorization that is not Bridge\'s to the app on a public route: basic auth, a route\'s own bearer secret', async () => {
		const { fetchFn } = await issuer();
		const handle = bridgeHandle({ issuer: ISSUER, appKey: 'app-key-1', fetch: fetchFn, rules: [{ match: '/api/*', public: true }] });
		for (const authorization of ['Basic dXNlcjpwYXNz', 'Bearer cron-secret-123', `Bearer ${'x'.repeat(10)}.${btoa(JSON.stringify({ iss: 'https://elsewhere.test' }))}.sig`]) {
			const event = eventFor({ authorization });
			const { response, resolve } = await run(handle, event);
			expect(response.status, authorization).toBe(200);
			expect(resolve).toHaveBeenCalledOnce();
			expect(() => requireActor(event as never)).toThrow();
		}
	});

	it('skips the routes it is told to, whatever they carry', async () => {
		const { ring, fetchFn } = await issuer();
		const handle = bridgeHandle({ issuer: ISSUER, appKey: 'app-key-1', fetch: fetchFn, skip: (event) => event.url.pathname.startsWith('/api/cron') });
		const forged = tamper(await personToken(ring), (payload) => (payload['sub'] = 'usr-mallory'));
		const { response, resolve } = await run(handle, eventFor({ authorization: `Bearer ${forged}` }, 'POST', '/api/cron/nightly'));
		expect(response.status).toBe(200);
		expect(resolve).toHaveBeenCalledOnce();
		expect((await run(handle, eventFor({ authorization: `Bearer ${forged}` }, 'POST', '/api/tickets'))).response.status).toBe(401);
	});

	it('lets a request without a credential through with no actor on a public route', async () => {
		const handle = bridgeHandle({ issuer: ISSUER, appKey: 'app-key-1', fetch: offline, discoveryRetryMs: 60000, defaultAccess: 'public' });
		const event = eventFor();
		const { response } = await run(handle, event);
		expect(await response.text()).toBe('ok');
		expect(() => requireActor(event as never)).toThrow();
		expect(() => meter(event as never, 'reports')).toThrow(/signed-in caller/);
		expect((await flagsFor(event as never)).enabled('anything')).toBe(false);
	});

	it('answers 503, never yes, while Bridge cannot check a token', async () => {
		const { ring } = await issuer();
		const handle = bridgeHandle({ issuer: ISSUER, appKey: 'app-key-1', fetch: offline, discoveryRetryMs: 60000 });
		const { response, resolve } = await run(handle, eventFor({ authorization: `Bearer ${await personToken(ring)}` }));
		expect(response.status).toBe(503);
		expect(response.headers.get('content-type')).toBe('application/problem+json');
		expect(resolve).not.toHaveBeenCalled();
	});

	it('says how to set it up when the hook is missing', () => {
		expect(() => requireActor({ locals: {} } as never)).toThrow(/bridgeHandle/);
	});
});

describe('bridgeHandle without an app key (TBP-1288)', () => {
	it('refuses to start, naming the fix for SvelteKit 3 and 2, instead of refusing every token', async () => {
		const { fetchFn } = await issuer();
		for (const appKey of [undefined, '', '   ']) {
			const start = () => bridgeHandle({ issuer: ISSUER, fetch: fetchFn, ...(appKey === undefined ? {} : { appKey }) });
			expect(start).toThrow(/^\[bridge\] bridgeHandle has no app key/);
			expect(start).toThrow(/src\/env\.ts/);
			expect(start).toThrow(/\$app\/env\/private/);
			expect(start).toThrow(/\$env\/dynamic\/private/);
		}
	});

	it('lets SvelteKit build (prerendering loads the hooks without the secrets), and starts with a key', async () => {
		const { fetchFn } = await issuer();
		setBuilding(true);
		try {
			expect(() => bridgeHandle({ issuer: ISSUER, fetch: fetchFn })).not.toThrow();
		} finally {
			setBuilding(false);
		}
		expect(() => bridgeHandle({ issuer: ISSUER, fetch: fetchFn, appKey: 'app-key-1' })).not.toThrow();
	});
});

/** Runs an endpoint the way SvelteKit would: its thrown `error(...)` becomes the response status. */
async function endpoint(handle: ReturnType<typeof bridgeHandle>, event: ReturnType<typeof eventFor>, route: (event: never) => unknown) {
	const resolve = async () => {
		try {
			await route(event as never);
			return new Response('ok');
		} catch (thrown) {
			if (isHttpError(thrown)) return new Response(thrown.body.message, { status: thrown.status });
			throw thrown;
		}
	};
	const response = await handle({ event, resolve } as never);
	return { status: response.status };
}

describe('keys on server endpoints', () => {
	const gated = (event: never) => requireFlag(event, 'reports');
	const unmarked = (event: never) => requireActor(event);
	const open = (event: never) => requireActor(event, { openToKeys: true });
	const setUp = async () => {
		const { fetchFn } = await issuer();
		return bridgeHandle({ issuer: ISSUER, appKey: 'app-key-1', fetch: fetchFn });
	};

	it('lets a key through an endpoint gated by a flag when its privileges match the flag\'s rule', async () => {
		const handle = await setUp();
		const event = eventFor({ 'x-api-key': 'key-holder' });
		expect((await endpoint(handle, event, gated)).status).toBe(200);
		expect(requireActor(event as never)).toMatchObject({ kind: 'app_key', id: 'key-1' });
	});

	it('passes the workspace a key names (Bridge-Workspace, or x-tenant-id) when it reads flags, and only a valid one', async () => {
		const { fetchFn } = await issuer();
		const handle = bridgeHandle({ issuer: ISSUER, appKey: 'app-key-1', fetch: fetchFn });
		workspacesSent.length = 0;
		for (const named of [{ 'bridge-workspace': 'ws-1' }, { 'x-tenant-id': 'ws-2' }, { 'bridge-workspace': 'not a valid id!' }, {}] as Record<string, string>[]) {
			const event = eventFor({ 'x-api-key': 'key-holder', ...named });
			expect((await endpoint(handle, event, (e) => requireFlag(e, 'reports'))).status).toBe(200);
		}
		expect(workspacesSent).toEqual(['ws-1', 'ws-2', null, null]);
	});

	it('answers 403 to a key whose privileges do not match the flag\'s rule', async () => {
		const handle = await setUp();
		const event = eventFor({ 'x-api-key': 'key-bare' });
		expect((await endpoint(handle, event, gated)).status).toBe(403);
		// The refused key is still no caller for the rest of the request.
		expect(() => requireActor(event as never)).toThrow();
		expect((event.locals as { bridge: { actor: unknown } }).bridge.actor).toBeNull();
	});

	it('answers 403 to a key on an endpoint with no flag gate, and the endpoint does no work', async () => {
		const handle = await setUp();
		for (const key of ['key-holder', 'key-bare']) {
			let worked = false;
			const { status } = await endpoint(handle, eventFor({ 'x-api-key': key }, 'POST'), (event) => {
				requireActor(event);
				worked = true;
			});
			expect(status, key).toBe(403);
			expect(worked, key).toBe(false);
		}
	});

	it('answers 403 when an endpoint with no gate reads the caller or counts usage without asking for keys', async () => {
		const handle = await setUp();
		const event = eventFor({ 'x-api-key': 'key-holder' });
		const { status } = await endpoint(handle, event, (e) => meter(e, 'reports'));
		expect(status).toBe(403);
		expect((event.locals as { bridge: { actor: unknown } }).bridge.actor).toBeNull();
	});

	it('lets a key through an endpoint marked open, whatever the flags say', async () => {
		const handle = await setUp();
		for (const key of ['key-holder', 'key-bare']) expect((await endpoint(handle, eventFor({ 'x-api-key': key }), open)).status, key).toBe(200);
	});

	it('still answers 401 to a bad key and 401 to a request with no credential', async () => {
		const handle = await setUp();
		expect((await endpoint(handle, eventFor({ 'x-api-key': 'key-unknown' }), open)).status).toBe(401);
		expect((await endpoint(handle, eventFor(), open)).status).toBe(401);
		expect((await endpoint(handle, eventFor(), gated)).status).toBe(401);
	});

	it('leaves a route in `skip` alone: no check, no actor, whatever it carries', async () => {
		const { fetchFn } = await issuer();
		const handle = bridgeHandle({ issuer: ISSUER, appKey: 'app-key-1', fetch: fetchFn, skip: (event) => event.url.pathname.startsWith('/api/cron') });
		const { status } = await endpoint(handle, eventFor({ 'x-api-key': 'key-bare' }, 'POST', '/api/cron/nightly'), () => undefined);
		expect(status).toBe(200);
	});

	it('gives a `skip` route an empty flag set when the request carries a key or token nothing checked', async () => {
		const { ring, fetchFn } = await issuer();
		const handle = bridgeHandle({ issuer: ISSUER, appKey: 'app-key-1', fetch: fetchFn, skip: (event) => event.url.pathname.startsWith('/api/cron') });
		const foreignKey = eventFor({ 'x-api-key': 'key-holder' }, 'GET', '/api/cron/nightly');
		const token = eventFor({ authorization: `Bearer ${await personToken(ring)}` }, 'GET', '/api/cron/nightly');
		for (const event of [foreignKey, token]) {
			expect((await endpoint(handle, event, () => undefined)).status).toBe(200);
			expect((await flagsFor(event as never)).enabled('reports')).toBe(false);
		}
	});

	it('does not change what a person gets: requireActor, flagsFor and meter work as before', async () => {
		const { ring, fetchFn } = await issuer();
		const handle = bridgeHandle({ issuer: ISSUER, fetch: fetchFn, appKey: 'app-key-1', usageFlushMs: 60_000 });
		const event = eventFor({ authorization: `Bearer ${await personToken(ring)}` });
		expect((await endpoint(handle, event, unmarked)).status).toBe(200);
		expect(event.locals.bridge).toMatchObject({ actor: { kind: 'person', id: 'usr-alice' } });
		expect(() => meter(event as never, 'reports')).not.toThrow();
		expect((await flagsFor(event as never)).enabled('reports')).toBe(true);
		expect((await endpoint(handle, eventFor({ authorization: `Bearer ${await personToken(ring)}` }), open)).status).toBe(200);
	});

	it('asks Bridge for flags once on a person\'s write behind requireFlag: the workspace check\'s results serve the gate (TBP-1040)', async () => {
		const { ring, fetchFn } = await issuer({ workspaceFlags: true });
		const handle = bridgeHandle({ issuer: ISSUER, appKey: 'app-key-1', fetch: fetchFn });
		const token = await personToken(ring);
		// Warm up: the token check reads the issuer's keys and the revocation list first.
		await endpoint(handle, eventFor({ authorization: `Bearer ${token}` }), unmarked);
		const before = workspacesSent.length;
		const event = eventFor({ authorization: `Bearer ${token}` }, 'POST');
		expect((await endpoint(handle, event, gated)).status).toBe(200);
		expect((await flagsFor(event as never)).enabled('reports')).toBe(true);
		expect(workspacesSent.length - before).toBe(1);
	});

	it('still asks Bridge with the hints a gate on a write passes', async () => {
		const { ring, fetchFn } = await issuer({ workspaceFlags: true });
		const handle = bridgeHandle({ issuer: ISSUER, appKey: 'app-key-1', fetch: fetchFn });
		const token = await personToken(ring);
		await endpoint(handle, eventFor({ authorization: `Bearer ${token}` }), unmarked);
		const before = workspacesSent.length;
		expect((await endpoint(handle, eventFor({ authorization: `Bearer ${token}` }, 'POST'), (event) => requireFlag(event, 'reports', { country: 'SE' }))).status).toBe(200);
		expect(workspacesSent.length - before).toBe(2);
	});

	it('lets a person through requireFlag when the flag is on for them', async () => {
		const { ring, fetchFn } = await issuer();
		const handle = bridgeHandle({ issuer: ISSUER, appKey: 'app-key-1', fetch: fetchFn });
		const token = await personToken(ring);
		expect((await endpoint(handle, eventFor({ authorization: `Bearer ${token}` }), gated)).status).toBe(200);
	});
});

describe('require (naming table D3): the one server sign-in check, deciding as every Bridge backend does', () => {
	/** What an endpoint answers: the caller's kind, or the refusal's status and body. */
	let fetchFn: typeof fetch;
	let ring: KeyRing;
	beforeEach(async () => {
		({ fetchFn, ring } = await issuer());
	});
	async function call(headers: Record<string, string>, options: RequireOptions = {}, method = 'GET') {
		// On a route the rules make public, so require decides alone (the rules have tests of their own).
		const handle = bridgeHandle({ issuer: ISSUER, appKey: 'app-key-1', fetch: fetchFn, defaultAccess: 'public' });
		const event = eventFor(headers, method);
		let answer: { status: number; body: Record<string, unknown> } = { status: 0, body: {} };
		await handle({
			event,
			resolve: async () => {
				try {
					const caller = await require(event as never, options);
					answer = { status: 200, body: { caller: caller?.kind ?? null } };
				} catch (thrown) {
					if (!isHttpError(thrown)) throw thrown;
					answer = { status: thrown.status, body: thrown.body as unknown as Record<string, unknown> };
				}
				return new Response(null);
			},
		} as never);
		return answer;
	}
	const person = async () => ({ authorization: `Bearer ${await personToken(ring)}` });

	it('a signed-in person: the caller; with a flag on for them too', async () => {
		expect(await call(await person())).toEqual({ status: 200, body: { caller: 'person' } });
		expect(await call(await person(), { featureFlag: 'reports' })).toEqual({ status: 200, body: { caller: 'person' } });
	});

	it('no credential: 401 with the message for the accepted credential; public: null', async () => {
		expect(await call({})).toMatchObject({ status: 401, body: { message: expect.stringContaining('needs a credential') } });
		expect(await call({}, { accept: 'jwt' })).toMatchObject({ status: 401, body: { message: expect.stringContaining('needs a signed-in person') } });
		expect(await call({}, { accept: 'api_token' })).toMatchObject({ status: 401, body: { message: expect.stringContaining('needs a key') } });
		expect(await call({}, { public: true })).toEqual({ status: 200, body: { caller: null } });
	});

	it('a key: through a flag its privileges match, 403 FEATURE_OFF when they do not, 403 KEY_ROUTE_NOT_OPEN with no flag', async () => {
		expect(await call({ 'x-api-key': 'key-holder' }, { featureFlag: 'reports' })).toEqual({ status: 200, body: { caller: 'app_key' } });
		expect(await call({ 'x-api-key': 'key-bare' }, { featureFlag: 'reports' })).toMatchObject({ status: 403, body: { code: 'FEATURE_OFF', flag: 'reports', message: "Feature flag 'reports' is not enabled" } });
		expect(await call({ 'x-api-key': 'key-holder' })).toMatchObject({ status: 403, body: { code: 'KEY_ROUTE_NOT_OPEN' } });
		expect(await call({ 'x-api-key': 'key-bare' }, { public: true })).toEqual({ status: 200, body: { caller: 'service_account_key' } });
	});

	it('accept: a key on an endpoint for people only and a person on one for keys only are 401', async () => {
		expect(await call({ 'x-api-key': 'key-holder' }, { accept: 'jwt', featureFlag: 'reports' })).toMatchObject({ status: 401, body: { message: expect.stringContaining('needs a signed-in person') } });
		expect(await call(await person(), { accept: 'api_token', featureFlag: 'reports' })).toMatchObject({ status: 401, body: { message: expect.stringContaining('needs a key') } });
	});

	it('both on an endpoint for keys only: only the key counts', async () => {
		expect(await call({ ...(await person()), 'x-api-key': 'key-holder' }, { accept: 'api_token', featureFlag: 'reports' })).toEqual({ status: 200, body: { caller: 'app_key' } });
		expect(await call({ ...(await person()), 'x-api-key': 'key-bare' }, { accept: 'api_token', featureFlag: 'reports' })).toMatchObject({ status: 403, body: { code: 'FEATURE_OFF' } });
		expect(await call({ ...(await person()), 'x-api-key': 'not-a-key' }, { accept: 'api_token', featureFlag: 'reports' })).toMatchObject({ status: 401, body: { code: 'inactive' } });
		expect(await call({ ...(await person()), 'x-api-key': 'key-holder' }, { featureFlag: 'reports' })).toEqual({ status: 200, body: { caller: 'person' } });
	});

	it('requireActor still works the same, and says once that it is deprecated', async () => {
		forgetDeprecations();
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
		const handle = bridgeHandle({ issuer: ISSUER, appKey: 'app-key-1', fetch: fetchFn });
		for (let i = 0; i < 2; i += 1) {
			const event = eventFor(await person());
			await run(handle, event);
			expect(requireActor(event as never)).toMatchObject({ kind: 'person' });
		}
		expect(warn.mock.calls.filter(([message]) => String(message).includes('requireActor'))).toHaveLength(1);
		expect(String(warn.mock.calls[0]?.[0])).toContain('use require(event');
		warn.mockRestore();
	});
});

describe('route rules on every request (TBP-1363): API routes, form actions, server loads', () => {
	const RULES = [
		{ match: '/pricing', public: true },
		{ match: '/api/health', public: true },
		{ match: '/api/webhooks/*', public: true },
		{ match: '/api/reports/*', featureFlag: 'reports' },
		{ match: '/api/payroll', featureFlag: 'payroll' },
		{ match: '/api/exports', featureFlag: 'exports' },
		{ match: '/reports', featureFlag: 'payroll', redirectTo: '/pricing' },
		{ match: '/payroll', featureFlag: 'payroll' },
	];
	let fetchFn: typeof fetch;
	let ring: KeyRing;
	let handle: ReturnType<typeof bridgeHandle>;
	beforeEach(async () => {
		// The workspace is active and paid, so a person's write is decided by the rules alone.
		({ fetchFn, ring } = await issuer({ workspaceFlags: true }));
		handle = bridgeHandle({ issuer: ISSUER, appKey: 'app-key-1', fetch: fetchFn, rules: RULES });
	});
	afterEach(() => {
		setBuilding(false);
		for (const env of [publicEnv, privateEnv]) for (const key of Object.keys(env)) delete env[key];
	});
	const person = async () => ({ authorization: `Bearer ${await personToken(ring)}` });
	const problemOf = async (response: Response) => ({ status: response.status, type: response.headers.get('content-type'), body: (await response.json()) as Record<string, unknown> });
	/** A page load or a server load, as SvelteKit sends it. */
	function pageEvent(path: string, headers: Record<string, string> = {}, dataRequest = false) {
		return { ...eventFor({ accept: 'text/html', ...headers }, 'GET', path), isDataRequest: dataRequest };
	}
	async function thrown(promise: Promise<unknown>): Promise<unknown> {
		try {
			await promise;
		} catch (failure) {
			return failure;
		}
		return null;
	}

	it('protects every API route by default: no token is a 401 problem, and the route never runs', async () => {
		for (const method of ['GET', 'POST', 'DELETE']) {
			const { response, resolve } = await run(handle, eventFor({}, method, '/api/invoices/42'));
			expect(resolve, method).not.toHaveBeenCalled();
			const refused = await problemOf(response);
			expect(refused).toMatchObject({ status: 401, type: 'application/problem+json', body: { status: 401, title: 'Unauthorized', message: expect.stringContaining('needs a credential') } });
			expect(response.headers.get('www-authenticate')).toBe('Bearer');
		}
	});

	it('lets a signed-in person through to the route', async () => {
		const event = eventFor(await person(), 'GET', '/api/invoices/42');
		const { response, resolve } = await run(handle, event);
		expect(response.status).toBe(200);
		expect(resolve).toHaveBeenCalledOnce();
		expect((event.locals['bridge'] as { actor: { id: string } }).actor.id).toBe('usr-alice');
	});

	it('lets anyone through a route a rule makes public, with a wildcard too', async () => {
		for (const path of ['/api/health', '/api/webhooks/stripe', '/api/webhooks/github/push']) {
			const { response, resolve } = await run(handle, eventFor({}, 'POST', path));
			expect(response.status, path).toBe(200);
			expect(resolve).toHaveBeenCalledOnce();
		}
	});

	it('takes defaultAccess: public, so only what the rules protect is protected', async () => {
		const open = bridgeHandle({ issuer: ISSUER, appKey: 'app-key-1', fetch: fetchFn, rules: [{ match: '/api/admin/*', public: false }], defaultAccess: 'public' });
		expect((await run(open, eventFor({}, 'GET', '/api/anything'))).response.status).toBe(200);
		expect((await run(open, eventFor({}, 'GET', '/api/admin/users'))).response.status).toBe(401);
	});

	it('a flag the rule names: through when on, 403 FEATURE_OFF when off, 402 FEATURE_NOT_IN_PLAN when the plan is why', async () => {
		expect((await run(handle, eventFor(await person(), 'GET', '/api/reports/monthly'))).response.status).toBe(200);
		const off = await run(handle, eventFor(await person(), 'GET', '/api/payroll'));
		expect(off.resolve).not.toHaveBeenCalled();
		expect(await problemOf(off.response)).toMatchObject({ status: 403, type: 'application/problem+json', body: { status: 403, code: 'FEATURE_OFF', flag: 'payroll', message: "Feature flag 'payroll' is not enabled" } });
		const plan = await run(handle, eventFor(await person(), 'POST', '/api/exports'));
		expect(plan.resolve).not.toHaveBeenCalled();
		expect(await problemOf(plan.response)).toMatchObject({
			status: 402,
			type: 'application/problem+json',
			body: { status: 402, code: 'FEATURE_NOT_IN_PLAN', type: 'urn:bridge:problem:entitlement-missing', flag: 'exports', entitlement: 'exports', fix: '/subscription' },
		});
	});

	it('gives the same refusal bodies as require(event, { featureFlag })', async () => {
		const viaRequire = async (flag: string) => {
			const open = bridgeHandle({ issuer: ISSUER, appKey: 'app-key-1', fetch: fetchFn, defaultAccess: 'public' });
			const event = eventFor(await person(), 'GET', '/api/x');
			let body: Record<string, unknown> = {};
			await open({ event, resolve: async () => {
				try {
					await require(event as never, { featureFlag: flag });
				} catch (failure) {
					if (isHttpError(failure)) body = failure.body as unknown as Record<string, unknown>;
				}
				return new Response(null);
			} } as never);
			return body;
		};
		for (const [flag, path] of [['payroll', '/api/payroll'], ['exports', '/api/exports']] as const) {
			const fromRules = (await problemOf((await run(handle, eventFor(await person(), 'GET', path))).response)).body;
			expect(fromRules).toMatchObject(await viaRequire(flag));
		}
	});

	it('answers 401 once the session has ended, and 503 with Retry-After 5 while Bridge cannot check the token', async () => {
		const { ring: ended, list, fetchFn: endedFetch } = await issuer();
		const watching = bridgeHandle({ issuer: ISSUER, appKey: 'app-key-1', fetch: endedFetch, revocationIntervalMs: 20, rules: RULES });
		const token = await personToken(ended);
		await list.revoke('identity-access', { kind: 'session', id: 'ses-1' });
		let response = (await run(watching, eventFor({ authorization: `Bearer ${token}` }, 'GET', '/api/invoices'))).response;
		for (let tries = 0; response.status === 200 && tries < 100; tries += 1) {
			await new Promise((resolve) => setTimeout(resolve, 20));
			response = (await run(watching, eventFor({ authorization: `Bearer ${token}` }, 'GET', '/api/invoices'))).response;
		}
		expect(await problemOf(response)).toMatchObject({ status: 401, type: 'application/problem+json', body: { code: 'revoked' } });

		const down = bridgeHandle({ issuer: ISSUER, appKey: 'app-key-1', fetch: offline, discoveryRetryMs: 60000, rules: RULES });
		const unreachable = await run(down, eventFor(await person(), 'GET', '/api/invoices'));
		expect(unreachable.response.status).toBe(503);
		expect(unreachable.response.headers.get('retry-after')).toBe('5');
		expect(unreachable.resolve).not.toHaveBeenCalled();
	});

	it('refuses a form action like an API route: a problem, never a redirect, saying why without the session', async () => {
		const form = { 'content-type': 'application/x-www-form-urlencoded', accept: 'text/html' };
		const { response, resolve } = await run(handle, eventFor(form, 'POST', '/account?/save'));
		expect(resolve).not.toHaveBeenCalled();
		// Without the session a form post carries no token: the problem says so.
		expect(await problemOf(response)).toMatchObject({ status: 401, type: 'application/problem+json', body: { message: expect.stringContaining('without the server session') } });
		const flagged = await run(handle, eventFor({ ...form, ...(await person()) }, 'POST', '/payroll?/approve'));
		expect(await problemOf(flagged.response)).toMatchObject({ status: 403, body: { code: 'FEATURE_OFF' } });
		expect((await run(handle, eventFor({ ...form, ...(await person()) }, 'POST', '/account?/save'))).response.status).toBe(200);
	});

	it('a key: on to the route where no rule names a flag (require decides), let in by a rule flag on for it, 403 when off', async () => {
		const plain = eventFor({ 'x-api-key': 'key-holder' }, 'GET', '/api/invoices');
		const { response, resolve } = await run(handle, plain);
		expect(response.status).toBe(200);
		expect(resolve).toHaveBeenCalledOnce();
		expect((plain.locals['bridge'] as { actor: unknown }).actor).toBeNull();
		const gated = eventFor({ 'x-api-key': 'key-holder' }, 'GET', '/api/reports/monthly');
		expect((await run(handle, gated)).response.status).toBe(200);
		expect((gated.locals['bridge'] as { actor: { kind: string } }).actor.kind).toBe('app_key');
		expect(await problemOf((await run(handle, eventFor({ 'x-api-key': 'key-bare' }, 'GET', '/api/reports/monthly'))).response)).toMatchObject({ status: 403, body: { code: 'FEATURE_OFF' } });
	});

	it('without the session: the page itself is left to the browser guard; a protected server load is refused 401 saying why, with a warning once', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
		const page = await run(handle, pageEvent('/account'));
		expect(page.resolve).toHaveBeenCalledOnce();
		for (let i = 0; i < 2; i += 1) {
			const load = await thrown(run(handle, pageEvent('/account', {}, true)));
			expect(load).toMatchObject({ status: 401, body: { message: expect.stringContaining('without the server session') } });
		}
		expect(warn.mock.calls.filter(([line]) => String(line).includes('/account: a protected server load'))).toHaveLength(1);
		expect((await run(handle, pageEvent('/pricing', {}, true))).response.status).toBe(200);
		// With a token (bridgeFetch can send one), the rules decide it as for an API route.
		expect((await run(handle, pageEvent('/account', await person(), true))).response.status).toBe(200);
		expect(await thrown(run(handle, pageEvent('/payroll', await person(), true)))).toMatchObject({ status: 403, body: { code: 'FEATURE_OFF' } });
		warn.mockRestore();
	});

	it('never refuses a skip route, a CORS preflight, the passkey files, or anything while SvelteKit builds', async () => {
		const skipping = bridgeHandle({ issuer: ISSUER, appKey: 'app-key-1', fetch: fetchFn, rules: RULES, passkeyFiles: false, skip: (event) => event.url.pathname.startsWith('/api/cron') });
		expect((await run(skipping, eventFor({}, 'POST', '/api/cron/nightly'))).response.status).toBe(200);
		expect((await run(skipping, eventFor({}, 'OPTIONS', '/api/invoices'))).response.status).toBe(200);
		expect((await run(skipping, eventFor({}, 'GET', '/.well-known/assetlinks.json'))).response.status).toBe(200);
		setBuilding(true);
		expect((await run(skipping, eventFor({}, 'GET', '/api/invoices'))).response.status).toBe(200);
	});

	it('reads the issuer from PUBLIC_BRIDGE_ISSUER and the key from BRIDGE_APP_KEY; explicit options win', async () => {
		publicEnv['PUBLIC_BRIDGE_ISSUER'] = ISSUER;
		privateEnv['BRIDGE_APP_KEY'] = 'app-key-1';
		const fromEnv = bridgeHandle({ rules: RULES, fetch: fetchFn });
		expect((await run(fromEnv, eventFor(await person(), 'GET', '/api/invoices'))).response.status).toBe(200);
		expect((await run(fromEnv, eventFor({}, 'GET', '/api/invoices'))).response.status).toBe(401);
		// An explicit issuer wins: a token from the environment's issuer is not this one's, so it is not Bridge's here.
		const explicit = bridgeHandle({ issuer: 'https://other.test/identity-access/apps/x', rules: RULES, fetch: fetchFn });
		expect((await run(explicit, eventFor(await person(), 'GET', '/api/invoices'))).response.status).toBe(401);
		delete privateEnv['BRIDGE_APP_KEY'];
		expect(() => bridgeHandle({ rules: RULES })).toThrow(/no app key/);
		expect(() => bridgeHandle({ rules: RULES, appKey: 'given', fetch: offline, discoveryRetryMs: 60000 })).not.toThrow();
		delete publicEnv['PUBLIC_BRIDGE_ISSUER'];
		expect(() => bridgeHandle({ rules: RULES, appKey: 'given', fetch: offline })).toThrow(/no issuer.*PUBLIC_BRIDGE_ISSUER/);
	});
});

/** The issuer's metadata with Bridge's visitor flags endpoint listed (the stand-ins list none). */
async function withVisitorFlags(response: Response, origin: string): Promise<Response> {
	const metadata = (await response.json()) as { bridge_app?: string; bridge_endpoints?: Record<string, Record<string, string>> };
	const v2 = metadata.bridge_endpoints?.['2'];
	if (v2 !== undefined) v2['flags_visitor'] = `${origin}/v2/flags/apps/${metadata.bridge_app ?? 'app'}`;
	return Response.json(metadata);
}

describe('a visitor on an open route that a flag gates: the flag decides, with the request hints', () => {
	// `beta` is on for a visitor whose hints say `betaTester`. Bridge's visitor flags are read with no credential.
	const RULES = [
		{ match: '/', public: true },
		{ match: '/beta', public: true, featureFlag: 'beta', redirectTo: '/' },
		{ match: '/api/beta', public: true, featureFlag: 'beta' },
	];
	type Hints = Record<string, unknown>;
	async function visitorHandle(hints?: (event: unknown, actor: unknown) => Hints) {
		const { fetchFn } = await issuer({ workspaceFlags: true });
		const contexts: Hints[] = [];
		const wrapped = (async (input: RequestInfo | URL, init?: RequestInit) => {
			const request = new Request(input, init);
			if (request.method === 'POST' && request.url.endsWith('/ofrep/v1/evaluate/flags') && !request.headers.has('authorization')) {
				const context = (((await request.clone().json()) as { context?: Hints }).context ?? {}) as Hints;
				contexts.push(context);
				return Response.json({ flags: [{ key: 'beta', value: context['betaTester'] === true, reason: 'TARGETING_MATCH' }] });
			}
			if (request.url.endsWith('/.well-known/openid-configuration')) return withVisitorFlags(await fetchFn(request), new URL(request.url).origin);
			return fetchFn(request);
		}) as typeof fetch;
		const handle = bridgeHandle({ issuer: ISSUER, appKey: 'app-key-1', fetch: wrapped, rules: RULES, ...(hints === undefined ? {} : { hints: hints as never }) });
		return { handle, contexts };
	}
	const problemOf = async (response: Response) => ({ status: response.status, body: (await response.json()) as Record<string, unknown> });
	async function thrown(promise: Promise<unknown>): Promise<unknown> {
		try {
			await promise;
		} catch (failure) {
			return failure;
		}
		return null;
	}

	it("sends a visitor's hints: the hint turns the route on, a missing hint keeps it off", async () => {
		const on = await visitorHandle(() => ({ betaTester: true }));
		const through = await run(on.handle, eventFor({}, 'GET', '/api/beta'));
		expect(through.response.status).toBe(200);
		expect(through.resolve).toHaveBeenCalledOnce();
		expect(on.contexts.at(-1)).toEqual({ betaTester: true });
		for (const hints of [undefined, () => ({})]) {
			const off = await visitorHandle(hints);
			const refused = await run(off.handle, eventFor({}, 'GET', '/api/beta'));
			expect(refused.resolve).not.toHaveBeenCalled();
			expect(await problemOf(refused.response)).toMatchObject({ status: 403, body: { code: 'FEATURE_OFF', flag: 'beta' } });
		}
	});

	it("gives locals.bridge.flags() a visitor's flags with the hints (not an empty set)", async () => {
		const { handle } = await visitorHandle(() => ({ betaTester: true }));
		const event = eventFor({}, 'GET', '/');
		await run(handle, event);
		expect((await (event.locals['bridge'] as { flags: () => Promise<{ enabled(key: string): boolean }> }).flags()).enabled('beta')).toBe(true);
	});

	it('refuses a visitor on an open API route, form action and server load whose flag is off: 403, never let through', async () => {
		const { handle } = await visitorHandle();
		const api = await run(handle, eventFor({}, 'POST', '/api/beta'));
		expect(api.resolve).not.toHaveBeenCalled();
		expect(await problemOf(api.response)).toMatchObject({ status: 403, body: { code: 'FEATURE_OFF', flag: 'beta', message: "Feature flag 'beta' is not enabled" } });
		const form = await run(handle, eventFor({ 'content-type': 'application/x-www-form-urlencoded', accept: 'text/html' }, 'POST', '/beta?/join'));
		expect(form.resolve).not.toHaveBeenCalled();
		expect(await problemOf(form.response)).toMatchObject({ status: 403, body: { code: 'FEATURE_OFF' } });
		const dataRequest = { ...eventFor({ accept: 'text/html' }, 'GET', '/beta'), isDataRequest: true };
		const load = await thrown(run(handle, dataRequest));
		expect(load).toMatchObject({ status: 403, body: { code: 'FEATURE_OFF' } });
	});

	it('require(event, { public: true, featureFlag }) gates a visitor too: 403 when off, null when on', async () => {
		const decide = async (hints: (() => Hints) | undefined) => {
			const { handle } = await visitorHandle(hints);
			const event = eventFor({}, 'GET', '/');
			let outcome: unknown = 'not run';
			await handle({ event, resolve: async () => {
				try {
					outcome = await require(event as never, { public: true, featureFlag: 'beta' });
				} catch (failure) {
					outcome = isHttpError(failure) ? { status: failure.status, body: failure.body } : failure;
				}
				return new Response(null);
			} } as never);
			return outcome;
		};
		expect(await decide(undefined)).toMatchObject({ status: 403, body: { code: 'FEATURE_OFF', flag: 'beta' } });
		expect(await decide(() => ({ betaTester: true }))).toBeNull();
	});
});

