import { test as base, expect, type Page } from '@playwright/test';
import { readManifest } from './stage/manifest';
import { testIssuer, type Person, type TestIssuer } from './issuer';

export const PASSWORD = 'correct horse battery';

let counter = 0;
const run = Math.random().toString(36).slice(2, 8);
const inbox = readManifest()?.inbox;
/** An address no other test uses; on stage, one at the test inbox's domain, so the mail Bridge sends to it can be read. */
export function uniqueEmail(name = 'person'): string {
	counter += 1;
	const tag = `${name}-${Date.now().toString(36)}-${counter}`;
	return inbox !== undefined && 'domain' in inbox ? `parity-${run}+${tag}@${inbox.domain}` : `${tag}@demo.test`;
}

/**
 * Signs in through a sign-in page. By default it waits until the person is
 * signed in; pass `wait: false` when the next step is the workspace choice or
 * an error.
 */
export async function signIn(page: Page, email: string, password = PASSWORD, path = '/auth/sign-in', options: { wait?: boolean } = {}) {
	await page.goto(path);
	await page.locator('#login-email').fill(email);
	await page.locator('#login-password').fill(password);
	await page.locator('[data-bridge-sign-in-step="credentials"] button[type="submit"]').click();
	if (options.wait !== false) await expect(signedInMark(page)).toBeVisible();
}

/** The profile menu's button at the top right: there while someone is signed in (TBP-1242). */
export function signedInMark(page: Page) {
	return page.locator('[data-bridge-profile-menu-trigger]');
}

/** The name the profile menu's button shows. */
export function navName(page: Page) {
	return page.locator('[data-bridge-profile-menu-trigger] [data-bridge-profile-name]');
}

/** Signs out from the profile menu. */
export async function signOut(page: Page) {
	await signedInMark(page).click();
	await page.locator('[data-bridge-profile-menu-list] [data-bridge-sign-out]').click();
}

/** Opens the profile menu and its workspace list (two or more workspaces), and switches to one. */
export async function switchWorkspace(page: Page, workspaceId: string) {
	await signedInMark(page).click();
	await page.locator('[data-bridge-profile-menu-workspace]').click();
	await page.locator(`[data-bridge-profile-menu-list] [data-workspace-id="${workspaceId}"]`).click();
	await expect(page.locator('[data-bridge-profile-menu-list]')).toHaveCount(0);
}

/** The current workspace as the profile menu's switch row shows it; opens the menu and closes it again. */
export async function expectMenuWorkspace(page: Page, name: string) {
	await signedInMark(page).click();
	await expect(page.locator('[data-bridge-profile-menu-workspace]')).toContainText(name);
	await page.keyboard.press('Escape');
	await expect(page.locator('[data-bridge-profile-menu-list]')).toHaveCount(0);
}

type Fixtures = {
	issuer: TestIssuer;
	/** A person in one workspace, already on the issuer. */
	person: Person;
};

export const test = base.extend<Fixtures>({
	issuer: async ({}, use) => {
		const issuer = testIssuer();
		await issuer.reset();
		await use(issuer);
	},
	person: async ({ issuer }, use) => {
		const person: Person = { email: uniqueEmail('alice'), password: PASSWORD, firstName: 'Alice', workspaces: [{ id: 'ws-acme', name: 'Acme', role: 'OWNER' }] };
		await issuer.addPerson(person);
		await use(person);
	},
});

export { expect };

/** Records every request URL the page makes, to prove a secret never travels in one. */
export function recordRequests(page: Page): string[] {
	const urls: string[] = [];
	page.on('request', (request) => urls.push(request.url()));
	return urls;
}

/**
 * Proves an email link's token left the address bar and the history, and
 * never went into a request URL.
 */
export async function expectTokenGone(page: Page, token: string, requests: readonly string[]) {
	expect(page.url()).not.toContain(token);
	expect(await page.evaluate(() => window.location.href)).not.toContain(token);
	expect(requests.filter((url) => url.includes(token))).toEqual([]);
	const here = page.url();
	await page.goBack();
	expect(page.url(), 'the entry before the link page').not.toContain(token);
	await page.goForward();
	// Firefox finishes a client-side history step after goForward resolves: wait for the address, never read it at once.
	await expect(page, 'the link page in history').toHaveURL(here);
}
