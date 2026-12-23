/**
 * The passkey association files on the developer's own site (TBP-1247): the exact paths, as application/json with a 200
 * (never a redirect), where the app itself would answer 404; read from Bridge at most once every five minutes; the app's
 * own answer first; off with `passkeyFiles: false`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bridgeHandle } from './index.js';
import { forgetPasskeyFileWarnings } from './passkey-files.js';

const ORIGIN = 'https://bridge.test';
const APP = 'app-passkey-files';
const ISSUER = `${ORIGIN}/identity-access/apps/${APP}`;
const FILES_URL = `${ORIGIN}/v2/identity-access/apps/${APP}/sign-in-options/passkey-files`;
const AASA = { webcredentials: { apps: ['ABCDE12345.io.acme.app'] } };
const LINKS = [{ relation: ['delegate_permission/common.get_login_creds'], target: { namespace: 'android_app', package_name: 'io.acme.app', sha256_cert_fingerprints: ['AB:CD'] } }];
const FILES = { rpId: 'acme.io', appleAppSiteAssociation: AASA, assetLinks: LINKS };

let answer: () => Response;
let asked: Request[];
let issuerCount = 0;

/** A Bridge for one issuer of its own (so no read is shared between tests), answering the files with `answer`. */
function setUp(options: { passkeyFiles?: boolean; own?: (path: string) => Response | undefined } = {}) {
	issuerCount += 1;
	const issuer = `${ISSUER}-${String(issuerCount)}`;
	const filesUrl = FILES_URL.replace(APP, `${APP}-${String(issuerCount)}`);
	const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const request = new Request(input, init);
		if (request.url === `${issuer}/.well-known/openid-configuration`) {
			const app = `${APP}-${String(issuerCount)}`;
			return Response.json({
				issuer,
				bridge_app: app,
				bridge_endpoints: { '2': { sign_in: `${ORIGIN}/v2/identity-access/apps/${app}/sign-in`, token: `${ORIGIN}/v2/identity-access/apps/${app}/token`, accounts: `${ORIGIN}/v2/accounts`, sign_in_options: `${ORIGIN}/v2/identity-access/apps/${app}/sign-in-options` } },
			});
		}
		if (request.url === filesUrl) {
			asked.push(request);
			return answer();
		}
		return new Response(null, { status: 404 });
	}) as typeof fetch;
	// Every other path is public here, so what the app itself answers shows (the route rules have tests of their own).
	const handle = bridgeHandle({ issuer, appKey: 'app-key-1', fetch: fetchFn, defaultAccess: 'public', ...(options.passkeyFiles === undefined ? {} : { passkeyFiles: options.passkeyFiles }) });
	const resolve = vi.fn(async (event: { url: URL }) => options.own?.(event.url.pathname) ?? new Response('app', { status: 404 }));
	const get = (path: string, method = 'GET', host = 'acme.io') => {
		const url = new URL(`https://${host}${path}`);
		const event = { request: new Request(url, { method }), url, locals: {} } as unknown as Parameters<typeof handle>[0]['event'];
		return handle({ event, resolve });
	};
	return { get, resolve };
}

beforeEach(() => {
	answer = () => Response.json(FILES);
	asked = [];
	forgetPasskeyFileWarnings();
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

describe('bridgeHandle serves the passkey association files', () => {
	it("answers Apple's and Android's exact paths with Bridge's files: 200, application/json, no redirect", async () => {
		const { get, resolve } = setUp();
		const apple = await get('/.well-known/apple-app-site-association');
		expect(apple.status).toBe(200);
		expect(apple.headers.get('content-type')).toBe('application/json');
		expect(apple.headers.get('location')).toBeNull();
		expect(await apple.json()).toEqual(AASA);
		const android = await get('/.well-known/assetlinks.json');
		expect(android.status).toBe(200);
		expect(android.headers.get('content-type')).toBe('application/json');
		expect(await android.json()).toEqual(LINKS);
		// The app was asked first, and had nothing there.
		expect(resolve).toHaveBeenCalledTimes(2);
		// Read from Bridge's public route, without the app key.
		expect(asked[0]?.headers.get('x-api-key')).toBeNull();
	});

	it('a query string changes nothing; HEAD answers the headers with no body', async () => {
		const { get } = setUp();
		expect(await (await get('/.well-known/apple-app-site-association?mode=developer')).json()).toEqual(AASA);
		const head = await get('/.well-known/assetlinks.json', 'HEAD');
		expect(head.status).toBe(200);
		expect(head.headers.get('content-length')).toBe(String(new TextEncoder().encode(JSON.stringify(LINKS)).byteLength));
		expect(await head.text()).toBe('');
	});

	it('leaves every other path and method to the app: a trailing slash, another name, a POST', async () => {
		const { get, resolve } = setUp();
		for (const [path, method] of [['/.well-known/apple-app-site-association/', 'GET'], ['/.well-known/apple-app-site-association.json', 'GET'], ['/apple-app-site-association', 'GET'], ['/.well-known/assetlinks.json', 'POST'], ['/', 'GET']] as const) {
			expect((await get(path, method)).status).toBe(404);
		}
		expect(resolve).toHaveBeenCalledTimes(5);
		expect(asked).toHaveLength(0);
	});

	it("the app's own file comes first: Bridge's is not served over it, and a warning says so once", async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
		const own = Response.json({ applinks: {}, webcredentials: { apps: ['OTHER.app'] } });
		const { get } = setUp({ own: (path) => (path === '/.well-known/apple-app-site-association' ? own.clone() : undefined) });
		expect(await (await get('/.well-known/apple-app-site-association')).json()).toEqual({ applinks: {}, webcredentials: { apps: ['OTHER.app'] } });
		await get('/.well-known/apple-app-site-association');
		await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(1));
		expect(String(warn.mock.calls[0]?.[0])).toContain('answers /.well-known/apple-app-site-association itself');
		// The other file, which the app does not have, is still Bridge's.
		expect(await (await get('/.well-known/assetlinks.json')).json()).toEqual(LINKS);
	});

	it('says once when the site is not the passkey domain, where the phones look', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
		const { get } = setUp();
		expect((await get('/.well-known/apple-app-site-association', 'GET', 'app.acme.io')).status).toBe(200);
		await get('/.well-known/assetlinks.json', 'GET', 'app.acme.io');
		expect(warn).toHaveBeenCalledTimes(1);
		expect(String(warn.mock.calls[0]?.[0])).toContain('https://acme.io/.well-known/');
		await get('/.well-known/apple-app-site-association');
		expect(warn).toHaveBeenCalledTimes(1);
	});

	it('asks Bridge at most once every five minutes, and says so to whoever keeps it', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		const { get } = setUp();
		const first = await get('/.well-known/apple-app-site-association');
		expect(first.headers.get('cache-control')).toBe('public, max-age=300');
		await get('/.well-known/assetlinks.json');
		await get('/.well-known/apple-app-site-association');
		expect(asked).toHaveLength(1);
		vi.setSystemTime(Date.now() + 5 * 60_000 + 1);
		await get('/.well-known/apple-app-site-association');
		await vi.waitFor(() => expect(asked).toHaveLength(2));
	});

	it('serves the copy in hand at once while it refreshes behind it: a slow Bridge never holds up the phones', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		const { get } = setUp();
		await get('/.well-known/apple-app-site-association');
		let release: () => void = () => undefined;
		const newer = { ...FILES, appleAppSiteAssociation: { webcredentials: { apps: ['ABCDE12345.io.acme.newer'] } } };
		answer = () => new Promise<Response>((done) => (release = () => done(Response.json(newer)))) as unknown as Response;
		vi.setSystemTime(Date.now() + 6 * 60_000);
		expect(await (await get('/.well-known/apple-app-site-association')).json()).toEqual(AASA);
		release();
		await vi.waitFor(async () => expect(await (await get('/.well-known/apple-app-site-association')).json()).toEqual(newer.appleAppSiteAssociation));
	});

	it('asks once for requests that come together', async () => {
		const { get } = setUp();
		await Promise.all([get('/.well-known/apple-app-site-association'), get('/.well-known/assetlinks.json'), get('/.well-known/apple-app-site-association')]);
		expect(asked).toHaveLength(1);
	});

	it('a file Bridge does not have goes on to the app (its own file, or its 404)', async () => {
		answer = () => Response.json({ rpId: 'acme.io', appleAppSiteAssociation: AASA, assetLinks: null });
		const { get, resolve } = setUp();
		expect((await get('/.well-known/apple-app-site-association')).status).toBe(200);
		expect((await get('/.well-known/assetlinks.json')).status).toBe(404);
		expect(resolve).toHaveBeenCalledTimes(2);
	});

	it('fails quietly while Bridge cannot be reached: the app answers (404), and a file read before is kept', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		answer = () => new Response(null, { status: 503 });
		const down = setUp();
		expect((await down.get('/.well-known/apple-app-site-association')).status).toBe(404);
		expect(down.resolve).toHaveBeenCalledTimes(1);

		answer = () => Response.json(FILES);
		const { get } = setUp();
		expect((await get('/.well-known/apple-app-site-association')).status).toBe(200);
		answer = () => new Response(null, { status: 503 });
		vi.setSystemTime(Date.now() + 6 * 60_000);
		expect(await (await get('/.well-known/apple-app-site-association')).json()).toEqual(AASA);
		vi.setSystemTime(Date.now() + 25 * 60 * 60_000);
		await vi.waitFor(async () => expect((await get('/.well-known/apple-app-site-association')).status).toBe(404));
	});

	it('passkeyFiles: false leaves both paths to the app, and Bridge is never asked', async () => {
		const { get, resolve } = setUp({ passkeyFiles: false });
		expect((await get('/.well-known/apple-app-site-association')).status).toBe(404);
		expect((await get('/.well-known/assetlinks.json')).status).toBe(404);
		expect(resolve).toHaveBeenCalledTimes(2);
		expect(asked).toHaveLength(0);
	});
});
