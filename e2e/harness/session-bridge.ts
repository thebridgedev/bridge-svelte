/**
 * A local Bridge for the server session's browser tests (TBP-1318), served over HTTP:
 *
 * - The session's side is auth-core's strict session stand-in (bridge-svelte/test-fixtures/signed/session-stand-in.ts,
 *   copied from auth-core): sign-in requests with the app key, the code trade, rotating refresh tokens (G1, G2, G5),
 *   sign-out, real signed access tokens and a real signed revocation list, so the demo's server checks run unchanged.
 * - The sign-in steps the page runs (the app's own forms) are auth-core's fake issuer, on the same origin and app. A
 *   sign-in request the app's server makes is made at both; when a step finishes on it, the code the page is sent back
 *   with is the stand-in's, for the person who signed in. Calls the page makes to Bridge with the stand-in's token
 *   (profile, workspaces) reach the fake with that person's own fake token.
 * - Bridge's hosted page is a small page here: pick the person, and the browser goes back to the app with the code.
 * - `/__test/...` sets the scene: end a person's sessions at Bridge, remove a member, a sign-in link for a request.
 *
 *   bun e2e/harness/session-bridge.ts           # listens on :4401, for the demo on :3003
 */
const PORT = Number(process.env.SESSION_BRIDGE_PORT ?? 4401);
const ORIGIN = `http://localhost:${PORT}`;
const APP_URL = process.env.SESSION_APP_URL ?? 'http://localhost:3003';
// The same demo in hosted mode: its sign-in requests come back to it.
const HOSTED_APP_URL = process.env.SESSION_HOSTED_APP_URL ?? 'http://localhost:3004';
const SECOND_APP_URL = process.env.SESSION_SECOND_APP_URL ?? 'http://localhost:3005';
process.env.SESSION_STAND_IN_ORIGIN = ORIGIN;

const { sessionStandIn, ALICE, ISSUER } = await import('../../bridge-svelte/test-fixtures/signed/session-stand-in.ts');
const { APP } = await import('../../bridge-svelte/test-fixtures/signed/fixtures.ts');
const { createFakeIssuer } = await import('@nebulr-group/bridge-auth-core/testing');
const { createBridge, memoryStorage } = await import('@nebulr-group/bridge-auth-core');

type Person = typeof ALICE;
const BOB: Person = { id: 'usr-bob', email: 'bob@acme.test', workspaces: ['ws-acme'] };
const PEOPLE: readonly Person[] = [ALICE, BOB];
export const PASSWORD = 'correct horse battery';

type StandIn = Awaited<ReturnType<typeof sessionStandIn>>;
type Fake = ReturnType<typeof createFakeIssuer>;

const bridge: StandIn = await sessionStandIn({});
let fake: Fake;
/** The fake's request id (what the page and Bridge's page use) → the stand-in's. */
let requests = new Map<string, { standIn: string; state: string; email: string | null }>();
/** A person's own token at the fake, for the page's calls there: made by signing in, kept a minute. */
let fakeTokens = new Map<string, { token: string; until: number }>();

/**
 * A clean scene for each test. The stand-in itself is made once: its signing keys stay, as Bridge's do, so the app
 * server's token checks (which keep the keys they fetched) go on working. Sessions from earlier tests stay there.
 */
async function fresh(): Promise<void> {
	bridge.stepUp(null);
	bridge.setDown(false);
	bridge.setListDown(false);
	fake = createFakeIssuer({ origin: ORIGIN, appId: APP, returns: [APP_URL, SECOND_APP_URL, HOSTED_APP_URL].map((app) => `${app}/auth/session/callback`), methods: ['password', 'magic-link'] });
	fake.withoutLiveConnection();
	fake.setFlags({ 'bridge-app-active': true, 'bridge-billing-manage': true, 'bridge-team-manage': true, reports: true });
	fake.setFacts({ plan: { key: 'pro', name: 'Pro' }, status: 'active', access: 'ok', limits: {}, usage: {} });
	// One workspace at the fake, so a sign-in needs no choice there; the session's other workspaces are the stand-in's.
	for (const person of PEOPLE) {
		fake.addPerson({ email: person.email, password: PASSWORD, firstName: person.id.slice(4), workspaces: [{ id: person.workspaces[0], name: 'Acme', role: 'OWNER' }] } as never);
	}
	requests = new Map();
	fakeTokens = new Map();
}
await fresh();

const json = (body: unknown, status = 200) => Response.json(body, { status });
const personOf = (email: string | null | undefined): Person => PEOPLE.find((person) => person.email === email) ?? ALICE;

function claimsOf(token: string): Record<string, unknown> | null {
	const part = token.split('.')[1];
	if (part === undefined || token.split('.').length !== 3) return null;
	try {
		return JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as Record<string, unknown>;
	} catch {
		return null;
	}
}

/** The person's own access token at the fake, from a password sign-in there. */
async function fakeTokenFor(email: string): Promise<string> {
	const kept = fakeTokens.get(email);
	if (kept !== undefined && kept.until > Date.now()) return kept.token;
	let seen = '';
	const probe = `${ORIGIN}/__token-probe`;
	const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const request = new Request(input, init);
		if (request.url === probe) {
			seen = request.headers.get('authorization')?.replace(/^Bearer /, '') ?? '';
			return new Response('ok');
		}
		return fake.fetch(request);
	}) as typeof fetch;
	const client = createBridge({ issuer: ISSUER, fetch: fetchFn, storage: memoryStorage(), autoRefresh: false, locks: null, tabChannel: null, live: false, loadFlags: false } as never);
	await client.ready;
	await client.signIn.start({ email, password: PASSWORD });
	await client.fetch(probe);
	client.destroy();
	fakeTokens.set(email, { token: seen, until: Date.now() + 60_000 });
	return seen;
}

/** Bridge's discovery: the fake's endpoints for the page's steps, the stand-in's for the session and the token checks. */
async function metadata(): Promise<Response> {
	const url = `${ISSUER}/.well-known/openid-configuration`;
	const fromFake = (await (await fake.fetch(url)).json()) as Record<string, unknown>;
	const fromStandIn = (await (await bridge.fetch(url)).json()) as Record<string, unknown>;
	const endpoints = (meta: Record<string, unknown>) => ((meta['bridge_endpoints'] as Record<string, Record<string, unknown>> | undefined)?.['2'] ?? {});
	return json({ ...fromFake, ...fromStandIn, bridge_endpoints: { '2': { ...endpoints(fromFake), ...endpoints(fromStandIn) } } });
}

/** Paths the stand-in answers: the session's calls, the token checks' keys and list, and flag reads. */
function forStandIn(path: string): boolean {
	return (
		path.endsWith('/sign-in-requests') ||
		path.endsWith('/token') ||
		path.endsWith('/revoke') ||
		path === '/v2/identity-access/sign-out' ||
		path.startsWith('/v2/lanes') ||
		path.endsWith('/jwks.json') ||
		path === '/v2/flags/ofrep/v1/evaluate/flags' ||
		path === '/v2/flags/discoveries'
	);
}

/** A sign-in request the app's server makes: at the stand-in (the session's) and at the fake (the page's steps). */
async function signInRequest(request: Request): Promise<Response> {
	const body = await request.clone().text();
	const atStandIn = await bridge.fetch(request);
	if (atStandIn.status !== 201) return atStandIn;
	const standIn = ((await atStandIn.json()) as { request: string }).request;
	const headers = new Headers(request.headers);
	headers.delete('x-api-key');
	const atFake = await fake.fetch(new Request(request.url, { method: 'POST', headers, body }));
	if (!atFake.ok) return atFake;
	const id = ((await atFake.json()) as { request: string }).request;
	requests.set(id, { standIn, state: String((JSON.parse(body) as { state?: unknown }).state ?? ''), email: null });
	return json({ request: id }, 201);
}

/** A sign-in step at the fake: a finished one on a request goes back to the app with the stand-in's code. */
async function step(request: Request): Promise<Response> {
	const sent = (await request.clone().json().catch(() => null)) as Record<string, unknown> | null;
	const id = typeof sent?.['request'] === 'string' ? sent['request'] : null;
	if (id !== null && typeof sent?.['email'] === 'string') {
		const known = requests.get(id);
		if (known !== undefined) known.email = sent['email'];
	}
	const answered = await fake.fetch(request);
	if (!(answered.headers.get('content-type') ?? '').includes('json')) return answered;
	const body = (await answered.clone().json().catch(() => null)) as Record<string, unknown> | null;
	if (body === null || typeof body['code'] !== 'string' || typeof body['redirect_uri'] !== 'string') return answered;
	const known = [...requests.values()].find((each) => each.state === body['state']);
	if (known === undefined) return answered;
	const back = new URL(bridge.approve(known.standIn, personOf(known.email ?? lastEmail)));
	return json({ ...body, code: back.searchParams.get('code') }, answered.status);
}
let lastEmail: string | null = null;

/** Bridge's hosted page, as small as it gets: pick who signs in. */
function hostedPage(url: URL): Response {
	const id = url.searchParams.get('request') ?? '';
	const options = PEOPLE.map((person) => `<button type="submit" name="email" value="${person.email}" data-testid="hosted-${person.id}">Continue as ${person.email}</button>`).join('');
	return new Response(`<!doctype html><title>Sign in</title><h1>Bridge hosted sign-in</h1><form method="post" action="/__hosted/approve"><input type="hidden" name="request" value="${id}">${options}</form>`, { headers: { 'content-type': 'text/html' } });
}

async function hostedApprove(request: Request): Promise<Response> {
	const form = await request.formData();
	const known = requests.get(String(form.get('request')));
	if (known === undefined) return new Response('Unknown sign-in request.', { status: 400 });
	return new Response(null, { status: 303, headers: { location: bridge.approve(known.standIn, personOf(String(form.get('email')))) } });
}

async function control(path: string, request: Request, url: URL): Promise<Response> {
	const body = request.method === 'POST' ? ((await request.json().catch(() => ({}))) as Record<string, unknown>) : {};
	switch (path) {
		case '/reset':
			await fresh();
			return json({ issuer: ISSUER });
		case '/end-sessions': {
			const person = personOf(String(body['email']));
			for (const [id, session] of bridge.sessions) if (session.person.id === person.id) await bridge.endSession(id);
			return json({ ok: true });
		}
		case '/remove-member':
			await bridge.removeMember(personOf(String(body['email'])).id, String(body['workspace'] ?? 'ws-acme'));
			return json({ ok: true });
		case '/step-up':
			bridge.stepUp(typeof body['workspace'] === 'string' ? body['workspace'] : null);
			return json({ ok: true });
		case '/link': {
			// A sign-in link for a request, as the email would carry it: opened in this browser, it finishes the sign-in.
			const known = requests.get(url.searchParams.get('request') ?? '') ?? [...requests.values()].at(-1);
			if (known === undefined) return json({ link: null }, 404);
			return json({ link: bridge.approve(known.standIn, personOf(url.searchParams.get('email'))) });
		}
		case '/requests':
			return json({ ids: [...requests.keys()] });
		case '/calls':
			return json(bridge.calls.map((call) => ({ path: call.path, grant: call.grant ?? null, appKey: call.apiKey !== null })));
		case '/sessions':
			return json([...bridge.sessions.values()].map((session) => ({ id: session.id, person: session.person.id, workspace: session.workspace, ended: session.ended })));
		default:
			return json({ error: 'unknown control route' }, 404);
	}
}

function cors(request: Request, response: Response): Response {
	const origin = request.headers.get('origin');
	if (origin === null) return response;
	const headers = new Headers(response.headers);
	headers.set('access-control-allow-origin', origin);
	headers.set('access-control-expose-headers', 'Content-Type, ETag, Retry-After, WWW-Authenticate');
	headers.append('vary', 'Origin');
	return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

Bun.serve({
	port: PORT,
	hostname: '0.0.0.0',
	async fetch(incoming) {
		const url = new URL(incoming.url);
		if (incoming.method === 'OPTIONS') {
			return cors(incoming, new Response(null, { status: 204, headers: { 'access-control-allow-methods': incoming.headers.get('access-control-request-method') ?? 'GET', 'access-control-allow-headers': 'Authorization, Content-Type, Bridge-App, Bridge-Client, Bridge-Workspace, Idempotency-Key, If-None-Match', 'access-control-max-age': '600' } }));
		}
		if (url.pathname.startsWith('/__test/')) return control(url.pathname.slice('/__test'.length), incoming, url);
		if (url.pathname === `/sign-in/${APP}/`) return hostedPage(url);
		if (url.pathname === '/__hosted/approve') return hostedApprove(incoming);
		const request = new Request(`${ORIGIN}${url.pathname}${url.search}`, {
			method: incoming.method,
			headers: incoming.headers,
			body: incoming.method === 'GET' || incoming.method === 'HEAD' ? undefined : await incoming.arrayBuffer(),
		});
		if (url.pathname === new URL(`${ISSUER}/.well-known/openid-configuration`).pathname) return cors(incoming, await metadata());
		if (url.pathname.endsWith('/sign-in-requests')) return cors(incoming, await signInRequest(request));
		if (forStandIn(url.pathname)) return cors(incoming, await bridge.fetch(request));
		// The page's own calls to Bridge: with the stand-in's token, as that person at the fake.
		const bearer = request.headers.get('authorization')?.replace(/^Bearer /, '') ?? '';
		const claims = bearer === '' ? null : claimsOf(bearer);
		let forFake = request;
		if (claims !== null && claims['aid'] === APP && typeof claims['email'] === 'string') {
			const headers = new Headers(request.headers);
			headers.set('authorization', `Bearer ${await fakeTokenFor(claims['email'])}`);
			forFake = new Request(request, { headers });
		}
		const sent = (await request.clone().json().catch(() => null)) as Record<string, unknown> | null;
		if (typeof sent?.['email'] === 'string') lastEmail = sent['email'];
		return cors(incoming, await step(forFake));
	},
});

console.log(`session bridge on ${ISSUER}, for the app at ${APP_URL}`);
