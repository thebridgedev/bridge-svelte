import { expect, test } from '../support/fixtures';
import { addVirtualAuthenticator, fillCredentials, openHostedSignIn } from '../support/hosted';

// H05 on stage: a passkey is made where the hosted page offers one after a password sign-in (TBP-536; the form has no emailed
// set-up link since TBP-1054), then used to sign in, with a Chromium virtual authenticator.
test.describe('hosted passkey', () => {
	test('made when offered after a password sign-in, then sign in with it from a clean browser', async ({ page, context, browser, person }) => {
		const device = await addVirtualAuthenticator(context, page);
		await openHostedSignIn(page);
		await expect(page.locator('[data-bridge-passkey-sign-in]'), 'the app offers passkeys').toBeVisible();
		await expect(page.locator('[data-bridge-passkey-setup-link]'), 'no setup link on the sign-in form (TBP-1054)').toHaveCount(0);
		await fillCredentials(page, person.email, person.password);

		// The same tab, so the virtual authenticator holds the passkey made here.
		await page.locator('[data-bridge-passkey-offer-create]').click();
		// Making it goes on, signed in, on Bridge's page or back in the demo.
		await expect(page.locator('[data-sign-in-state="signed-in"], [data-testid="home-signed-in"]').first()).toContainText(person.email);
		const credentials = await device.credentials();
		expect(credentials).toHaveLength(1);

		// A clean browser with the same passkey on its device: no session anywhere, only the passkey.
		const clean = await browser.newContext();
		const tab = await clean.newPage();
		await (await addVirtualAuthenticator(clean, tab)).load(credentials);
		await tab.goto('/auth/sign-in');
		// The page offers the passkey in the email field's list and as a button; either signs in, and the virtual device picks it at once.
		await Promise.race([tab.locator('[data-bridge-passkey-sign-in]').click({ timeout: 25_000 }).catch(() => undefined), tab.getByTestId('home-signed-in').waitFor({ timeout: 25_000 }).catch(() => undefined)]);
		await expect(tab.getByTestId('home-signed-in')).toContainText(person.email);
		await clean.close();
	});
});
