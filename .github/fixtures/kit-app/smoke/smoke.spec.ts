import { expect, test, type Page } from '@playwright/test';

/**
 * TBP-741: the app built from the packed package starts, and its sign-in works as a developer's app would. A broken
 * component, a missing file in the package or a route guard that lets a signed-out visitor in fails one of these.
 */

// Opens a page and waits until it says it is ready (html[data-ready]), never for a time.
async function open(page: Page, path: string) {
	const errors: string[] = [];
	page.on('pageerror', (error) => errors.push(error.message));
	await page.goto(path);
	await expect(page.locator('html[data-ready]')).toBeAttached();
	return errors;
}

test.describe('@TBP-741 the app from the packed package', () => {
	test('the sign-in page renders its form', async ({ page }) => {
		const errors = await open(page, '/auth/sign-in');
		await expect(page.locator('input[type="email"]')).toBeVisible();
		await expect(page.locator('input[type="password"]')).toBeVisible();
		await expect(page.locator('form button[type="submit"]').first()).toBeVisible();
		expect(errors).toEqual([]);
	});

	test('a protected page sends a signed-out visitor to sign-in', async ({ page }) => {
		const errors = await open(page, '/account');
		await expect(page).toHaveURL(/\/auth\/sign-in/);
		await expect(page.getByTestId('account')).toHaveCount(0);
		await expect(page.locator('input[type="email"]')).toBeVisible();
		expect(errors).toEqual([]);
	});

	test('the server started with the app key and checks calls to the app\'s API (TBP-1288)', async ({ request }) => {
		const response = await request.get('/api/caller');
		// 500 here means bridgeHandle refused to start: the key did not reach it (on SvelteKit 3, src/env.ts).
		expect(response.status()).toBe(401);
	});

	test('@TBP-1363 the rules protect every API route: a problem before the route runs, and a public one answers', async ({ request }) => {
		// bridgeHandle({ rules }) alone: the issuer and the key came from the environment.
		const refused = await request.get('/api/caller');
		expect(refused.status()).toBe(401);
		expect(refused.headers()['content-type']).toBe('application/problem+json');
		const health = await request.get('/api/health');
		expect(health.status()).toBe(200);
		expect(await health.json()).toEqual({ ok: true });
	});

	test('@TBP-1318 the server session: a protected page is refused before any HTML, a public one renders on the server', async ({ request, browser }) => {
		// In session mode the hook decides the page by the rules before it loads.
		const page = await request.get('/account', { maxRedirects: 0, headers: { accept: 'text/html' } });
		expect(page.status()).toBe(307);
		expect(page.headers()['location']).toBe('/auth/sign-in?redirectUri=%2Faccount');
		// Rendered on the server with the session state (JavaScript off: nothing runs in the browser).
		const plain = await browser.newContext({ javaScriptEnabled: false });
		const tab = await plain.newPage();
		await tab.goto('/server-page');
		await expect(tab.getByTestId('server-page')).toHaveText('Rendered on the server: signed-out');
		await plain.close();
		// The page starts sign-in on the app's server: the start route answers a request for the forms.
		const start = await request.post('/auth/session/start', { data: { returnTo: '/account' }, headers: { origin: new URL(test.info().project.use.baseURL ?? 'http://127.0.0.1:4173').origin } });
		expect(start.status()).toBe(200);
		expect(typeof (await start.json()).request).toBe('string');
	});
});
