/**
 * The server sign-in session in a real browser (TBP-1318, server session design section 14): the demo with
 * PUBLIC_DEMO_SESSION=true (pages rendered on the server) against the local session Bridge
 * (e2e/harness/session-bridge.ts: auth-core's strict session stand-in, with signed tokens and a signed revocation list).
 *
 * The design's browser tests 2 (a Next.js RSC payload) and 10 (Next.js and Angular runtimes) are for the other packages.
 */
import { createHash } from 'node:crypto';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';

const BRIDGE = process.env.SESSION_BRIDGE_URL ?? 'http://localhost:4401';
const HOSTED_APP = process.env.E2E_SESSION_HOSTED_URL ?? 'http://localhost:3004';
const PASSWORD = 'correct horse battery';
const SECOND_APP = process.env.E2E_SESSION_SECOND_URL ?? 'http://localhost:3005';
const ALICE = 'alice@acme.test';
const BOB = 'bob@acme.test';
const H = createHash('sha256').update('app-acme').digest('hex').slice(0, 8);
// On http://localhost the cookies drop the __Host- prefix and Secure (the design's development rule).
const RT = `bridge-rt-${H}`;
const AT = `bridge-at-${H}`;

async function control(path: string, body: unknown = {}): Promise<unknown> {
	const response = await fetch(`${BRIDGE}/__test${path}`, { method: body === null ? 'GET' : 'POST', headers: { 'content-type': 'application/json' }, ...(body === null ? {} : { body: JSON.stringify(body) }) });
	return response.json();
}

test.beforeEach(async () => {
	await control('/reset');
});

/** Signs in with the app's own forms from a protected page, and lands back on it. */
async function signIn(page: Page, path = '/account', email = ALICE): Promise<void> {
	let starts = 0;
	const count = (request: { method(): string; url(): string }) => {
		if (request.method() === 'POST' && new URL(request.url()).pathname === '/auth/session/start') starts += 1;
	};
	page.on('request', count);
	await page.goto(path);
	await expect(page).toHaveURL(/\/auth\/sign-in\?redirectUri=/);
	await page.locator('#login-email').fill(email);
	// One view of the sign-in page starts one sign-in on the server (the server allows 10 a minute per address).
	expect(starts).toBe(1);
	page.off('request', count);
	await page.locator('#login-password').fill(PASSWORD);
	await page.locator('[data-bridge-sign-in-step="credentials"] button[type="submit"]').click();
	await page.waitForURL((url) => url.pathname === path);
}

async function signOut(page: Page): Promise<void> {
	await page.locator('[data-bridge-profile-menu-trigger]').click();
	await page.locator('[data-bridge-profile-menu-list] [data-bridge-sign-out]').click();
}

/** A browser with this one's cookies and JavaScript off: what the server renders on its own. */
async function withoutScript(context: BrowserContext, baseURL: string | undefined) {
	const browser = context.browser();
	if (browser === null) throw new Error('No browser.');
	return browser.newContext({ javaScriptEnabled: false, storageState: await context.storageState(), ...(baseURL === undefined ? {} : { baseURL }) });
}

test.describe('server session: signing in', () => {
	test('1a. password with the app\'s own forms: the first page after sign-in is rendered with the email, with JavaScript off too', async ({ page, context, baseURL }) => {
		const first = page.waitForResponse((response) => new URL(response.url()).pathname === '/account' && response.request().resourceType() === 'document' && response.status() === 200);
		await signIn(page);
		expect(await (await first).text()).toContain(`Signed in as ${ALICE}`);
		await expect(page.getByTestId('account-email')).toHaveText(`Signed in as ${ALICE}`);
		const noScript = await withoutScript(context, baseURL);
		const plain = await noScript.newPage();
		await plain.goto('/account');
		await expect(plain.getByTestId('account-email')).toHaveText(`Signed in as ${ALICE}`);
		await noScript.close();
	});

	test('1b. on Bridge\'s hosted page: back at the server\'s callback, then the page, rendered with the email', async ({ page }) => {
		await page.goto(`${HOSTED_APP}/account`);
		await page.getByTestId('hosted-usr-alice').click();
		await page.waitForURL(`${HOSTED_APP}/account`);
		await expect(page.getByTestId('account-email')).toHaveText(`Signed in as ${ALICE}`);
	});

	test('a signed-out visitor gets no protected page: the server redirects the page and its data request', async ({ request }) => {
		const html = await request.get('/account', { maxRedirects: 0, headers: { accept: 'text/html' } });
		expect(html.status()).toBe(307);
		expect(html.headers()['location']).toBe('/auth/sign-in?redirectUri=%2Faccount');
		expect(await html.text()).not.toContain('Signed in as');
		const data = await request.get('/account/__data.json', { maxRedirects: 0 });
		expect(await data.text()).toContain('"type":"redirect"');
	});

	test('11. a sign-in link opened in a second tab finishes the sign-in there', async ({ page, context }) => {
		await page.goto('/account');
		await expect(page).toHaveURL(/\/auth\/sign-in/);
		await expect(page.locator('#login-email')).toBeVisible();
		const { link } = (await control(`/link?email=${encodeURIComponent(ALICE)}`, null)) as { link: string };
		const second = await context.newPage();
		await second.goto(link);
		await second.waitForURL((url) => url.pathname === '/account');
		await expect(second.getByTestId('account-email')).toHaveText(`Signed in as ${ALICE}`);
	});
});

test.describe('server session: the cookies', () => {
	test('7. HttpOnly, SameSite=Lax, host-only, with the app\'s hash, plain names on localhost; no refresh token in the page\'s storage', async ({ page, context }) => {
		await signIn(page);
		const cookies = await context.cookies();
		for (const name of [RT, AT]) {
			const cookie = cookies.find((each) => each.name === name);
			expect(cookie, name).toBeDefined();
			expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/', domain: 'localhost' });
		}
		expect(await page.evaluate(() => document.cookie)).not.toContain('bridge-');
		const stored = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
		expect(stored).not.toMatch(/refresh/i);
		const refresh = cookies.find((each) => each.name === RT)?.value ?? '';
		expect(stored).not.toContain(refresh.slice(-16));
	});

	test('8. a cross-site write with the cookies is refused', async ({ page, context }) => {
		await signIn(page);
		const foreign = await context.request.post('/api/me', { headers: { origin: 'https://evil.test' } });
		expect(foreign.status()).toBe(403);
		expect(await foreign.json()).toMatchObject({ code: 'cross-site' });
		const own = await page.evaluate(() => fetch('/api/me', { method: 'POST' }).then((response) => response.status));
		expect(own).toBe(200);
		// A real form on another site (127.0.0.1 is another site than localhost) never writes as the person.
		await page.goto('http://127.0.0.1:3003/');
		const status = await page.evaluate(async () => {
			const answer = await fetch('http://localhost:3003/api/me', { method: 'POST', credentials: 'include', mode: 'no-cors' }).catch(() => null);
			return answer?.type ?? 'failed';
		});
		expect(status).not.toBe('basic');
	});

	test('9. a navigation cancelled while the server renewed the session: the next request is still signed in (G2)', async ({ page, context }) => {
		await signIn(page);
		await context.clearCookies({ name: AT });
		// The server renews (a new refresh token), but its answer never reaches the browser.
		await page.route('**/account', async (route) => {
			await route.fetch();
			await route.abort();
		});
		await page.goto('/account').catch(() => undefined);
		await page.unroute('**/account');
		await page.goto('/account');
		await expect(page.getByTestId('account-email')).toHaveText(`Signed in as ${ALICE}`);
	});
});

test.describe('server session: ending it', () => {
	// A second app server: each one allows 10 sign-in starts a minute per address, and every test comes from this one.
	test.use({ baseURL: SECOND_APP });

	test('3. sign out in tab A: tab B\'s next navigation renders signed out', async ({ page, context }) => {
		await signIn(page);
		const b = await context.newPage();
		await b.goto('/account');
		await expect(b.getByTestId('account-email')).toHaveText(`Signed in as ${ALICE}`);
		await signOut(page);
		await expect(page).toHaveURL(/\/auth\/sign-in/);
		expect((await context.cookies()).some((cookie) => cookie.name === RT)).toBe(false);
		// Tab B's own client may hear of the sign-out first and leave for sign-in itself, which cancels this navigation.
		await b.goto('/account').catch((error: Error) => {
			if (!error.message.includes('ERR_ABORTED')) throw error;
		});
		await expect(b).toHaveURL(/\/auth\/sign-in\?redirectUri=%2Faccount/);
	});

	test('4. sign out everywhere from elsewhere: the server render is signed out within 10 seconds', async ({ page }) => {
		await signIn(page);
		await control('/end-sessions', { email: ALICE });
		await expect
			.poll(
				// The page load as the browser sends it, with its cookies (not rendered, so no sign-in is started on each try).
				async () => {
					const answer = await page.request.get('/account', { maxRedirects: 0, headers: { accept: 'text/html' } });
					return answer.status() === 307 ? new URL(answer.headers()['location'] ?? '', 'http://app').pathname : answer.status();
				},
				{ timeout: 10_000, intervals: [500] },
			)
			.toBe('/auth/sign-in');
	});

	test('5. a member removed in the console: the next API write is refused within 10 seconds', async ({ page }) => {
		await signIn(page, '/account', BOB);
		await control('/remove-member', { email: BOB, workspace: 'ws-acme' });
		await expect
			.poll(() => page.evaluate(() => fetch('/api/me', { method: 'POST' }).then((response) => response.status)), { timeout: 10_000, intervals: [500] })
			.toBe(401);
	});
});

test.describe('server session: workspaces', () => {
	test.use({ baseURL: SECOND_APP });

	test('6. a workspace switch renews the session for the new workspace; one that wants more assurance leaves it as it was', async ({ page }) => {
		await signIn(page);
		await expect(page.getByTestId('account-workspace')).toHaveText('Workspace: ws-acme');
		const switched = await page.evaluate(() => fetch('/auth/session/workspace', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ workspace: 'ws-globex' }) }).then((response) => response.status));
		expect(switched).toBe(200);
		await page.goto('/account');
		await expect(page.getByTestId('account-workspace')).toHaveText('Workspace: ws-globex');
		await control('/step-up', { workspace: 'ws-acme' });
		const refused = await page.evaluate(() => fetch('/auth/session/workspace', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ workspace: 'ws-acme' }) }).then(async (response) => ({ status: response.status, body: await response.json() })));
		expect(refused.status).toBe(401);
		await page.goto('/account');
		await expect(page.getByTestId('account-workspace')).toHaveText('Workspace: ws-globex');
	});
});
