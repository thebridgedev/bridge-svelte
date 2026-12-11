import type { Page } from '@playwright/test';
import { expect, PASSWORD, signIn, signOut, test } from '../../support/fixtures';
import type { TestIssuer } from '../../support/issuer';

/**
 * The ready-made profile menu at the top right of the demo (TBP-1242): signed out, signed in, open, the flags that
 * gate Team and Subscription, the workspace switch, the keyboard, the phone sheet and a dark theme set through the
 * look tokens. Saves the screenshots attached to the ticket under test-reports/tbp-1242-shots/.
 */

const SHOTS = 'test-reports/tbp-1242-shots';
const ANNA = { email: 'anna@example.com', password: PASSWORD, firstName: 'Anna', lastName: 'Lind' };
const ALL_ON = { 'bridge-app-active': true, 'bridge-billing-manage': true, 'bridge-team-manage': true, reports: true };

/** A dark theme as an app sets one: only the documented --bridge-* tokens (and the demo's own colours). */
const DARK = `:root {
  --app-accent: #2dd4bf; --app-surface: #0f172a; --app-bg: #020617; --app-text: #e2e8f0; --app-muted: #94a3b8; --app-border: #1e293b;
  --bridge-primary-fg: #042f2e; --bridge-bg: #0f172a; --bridge-foreground: #f1f5f9; --bridge-muted-bg: #1e293b;
  --bridge-border: #334155; --bridge-card-shadow: 0 16px 40px -8px rgb(0 0 0 / 0.6); --bridge-overlay: rgba(2, 6, 23, 0.7);
  color-scheme: dark;
}`;

const trigger = (page: Page) => page.locator('[data-bridge-profile-menu-trigger]');
const list = (page: Page) => page.locator('[data-bridge-profile-menu-list]');
const rows = (page: Page) => list(page).locator('[role="menuitem"]');

async function signInAnna(page: Page, issuer: TestIssuer, workspaces = [{ id: 'ws-acme', name: 'Acme', role: 'OWNER' }]) {
	await issuer.addPerson({ ...ANNA, workspaces });
	await signIn(page, ANNA.email, PASSWORD, undefined, { wait: workspaces.length === 1 });
	if (workspaces.length > 1) {
		await page.locator(`[data-bridge-sign-in-step="workspace"] [data-workspace-id="${issuer.workspaceId('ws-acme')}"]`).click();
		await expect(trigger(page)).toBeVisible();
	}
	await page.goto('/tickets');
	await expect(trigger(page)).toBeVisible();
}

async function shot(page: Page, name: string, dark = false) {
	if (dark) await page.addStyleTag({ content: DARK });
	await page.screenshot({ path: `${SHOTS}/${name}.png`, animations: 'disabled' });
}

test.describe('profile menu @TBP-1242', () => {
	test.beforeEach(async ({ issuer }) => {
		await issuer.setFlags(ALL_ON);
	});

	test('signed out: Sign in and Sign up at the top right @TBP-1242', async ({ page }) => {
		await page.goto('/tickets');
		const signInLink = page.locator('[data-bridge-profile-menu-sign-in]');
		const signUpLink = page.locator('[data-bridge-profile-menu-sign-up]');
		await expect(signInLink).toHaveText('Sign in');
		await expect(signInLink).toHaveAttribute('href', '/auth/sign-in');
		await expect(signUpLink).toHaveText('Sign up');
		await expect(signUpLink).toHaveAttribute('href', '/auth/sign-up');
		await expect(signUpLink).toHaveClass(/bridge-btn-primary/);
		await expect(trigger(page)).toHaveCount(0);
		await shot(page, '01-signed-out');
		await signUpLink.click();
		await expect(page).toHaveURL(/\/auth\/sign-up$/);
	});

	test('signed in: initials and name; open: name, email, Profile, Security, Team, Subscription, Sign out @TBP-1242', async ({ page, issuer }) => {
		await signInAnna(page, issuer);
		await expect(trigger(page).locator('[data-bridge-profile-avatar]')).toHaveText('AL');
		await expect(trigger(page).locator('[data-bridge-profile-name]')).toHaveText('Anna Lind');
		await expect(trigger(page)).toHaveAttribute('aria-expanded', 'false');
		await expect(list(page)).toHaveCount(0);
		await shot(page, '02-signed-in-closed');

		await trigger(page).click();
		await expect(trigger(page)).toHaveAttribute('aria-expanded', 'true');
		await expect(list(page).locator('[data-bridge-profile-menu-who]')).toContainText('Anna Lind');
		await expect(list(page).locator('[data-bridge-profile-menu-who]')).toContainText('anna@example.com');
		await expect(rows(page)).toHaveText(['Profile', 'Security', 'Team', 'Subscription', 'Sign out']);
		await expect(list(page).locator('[data-bridge-profile-menu-workspace]')).toHaveCount(0);
		await shot(page, '03-open');
		await page.addStyleTag({ content: DARK });
		await shot(page, '05-dark-open');

		// Each row opens the package's own page.
		await rows(page).filter({ hasText: 'Profile' }).click();
		await expect(page).toHaveURL(/\/auth\/profile$/);
		await expect(page.locator('[data-bridge-my-profile]')).toBeVisible();
		await expect(list(page)).toHaveCount(0);

		await trigger(page).click();
		await rows(page).filter({ hasText: 'Security' }).click();
		await expect(page).toHaveURL(/\/auth\/security$/);
		await expect(page.locator('[data-bridge-auth-security] [data-bridge-profile-security]')).toBeVisible();

		await trigger(page).click();
		await rows(page).filter({ hasText: 'Team' }).click();
		await expect(page).toHaveURL(/\/auth\/team$/);
		await expect(page.locator('[data-bridge-auth-team] [data-bridge-team-panel]')).toBeVisible();

		await trigger(page).click();
		await rows(page).filter({ hasText: 'Subscription' }).click();
		await expect(page).toHaveURL(/\/subscription/);
	});

	test('Subscription only with the billing flag, Team only with the team flag @TBP-1242', async ({ page, issuer }) => {
		await issuer.setFlags({ ...ALL_ON, 'bridge-billing-manage': false, 'bridge-team-manage': false });
		await signInAnna(page, issuer);
		await trigger(page).click();
		await expect(rows(page)).toHaveText(['Profile', 'Security', 'Sign out']);
		await shot(page, '03b-open-no-billing');
	});

	test('the keyboard: a standard menu button @TBP-1242', async ({ page, issuer }) => {
		await signInAnna(page, issuer);
		await trigger(page).focus();
		await page.keyboard.press('Enter');
		await expect(list(page)).toBeVisible();
		await expect(rows(page).first()).toBeFocused();
		await page.keyboard.press('ArrowDown');
		await expect(rows(page).nth(1)).toBeFocused();
		await expect(rows(page).nth(1)).toHaveAttribute('data-highlighted', 'true');
		await page.keyboard.press('End');
		await expect(rows(page).last()).toBeFocused();
		await page.keyboard.press('ArrowDown');
		await expect(rows(page).first()).toBeFocused();
		await page.keyboard.press('ArrowUp');
		await expect(rows(page).last()).toBeFocused();
		await page.keyboard.press('Escape');
		await expect(list(page)).toHaveCount(0);
		await expect(trigger(page)).toBeFocused();

		await page.keyboard.press('ArrowUp');
		await expect(rows(page).last()).toBeFocused();
		await expect(rows(page).last()).toHaveText('Sign out');
		await page.keyboard.press('Escape');
		await page.keyboard.press('Space');
		await expect(rows(page).first()).toBeFocused();
		await page.keyboard.press('Tab');
		await expect(list(page)).toHaveCount(0);

		// A click outside closes it.
		await trigger(page).click();
		await expect(list(page)).toBeVisible();
		await page.locator('main').click({ position: { x: 5, y: 5 } });
		await expect(list(page)).toHaveCount(0);
	});

	test('two workspaces: the switch row, and the list inside the menu @TBP-1242', async ({ page, issuer }) => {
		await signInAnna(page, issuer, [
			{ id: 'ws-acme', name: 'Acme', role: 'OWNER' },
			{ id: 'ws-lind', name: 'Lind Consulting', role: 'OWNER' },
		]);
		await trigger(page).click();
		const row = list(page).locator('[data-bridge-profile-menu-workspace]');
		await expect(row).toContainText('Acme');
		await expect(row).toContainText('Switch');
		await shot(page, '03c-open-workspaces');
		await row.click();
		await expect(list(page).locator(`[data-workspace-id="${issuer.workspaceId('ws-acme')}"]`)).toHaveAttribute('data-active', 'true');
		await expect(list(page).locator('[data-bridge-workspace-name]')).toHaveText(['Acme', 'Lind Consulting']);
		await shot(page, '03d-open-workspace-list');
		await list(page).locator(`[data-workspace-id="${issuer.workspaceId('ws-lind')}"]`).click();
		await expect(list(page)).toHaveCount(0);
		await trigger(page).click();
		await expect(list(page).locator('[data-bridge-profile-menu-workspace]')).toContainText('Lind Consulting');
	});

	test('phone width: initials only, the menu a sheet from the bottom @TBP-1242', async ({ page, issuer }) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await signInAnna(page, issuer);
		await expect(page.locator('[data-bridge-profile-menu]')).toHaveAttribute('data-compact', 'true');
		await expect(trigger(page).locator('[data-bridge-profile-name]')).toBeHidden();
		await expect(trigger(page).locator('[data-bridge-profile-avatar]')).toBeVisible();
		await shot(page, '04-phone-closed');
		await trigger(page).click();
		await expect(page.locator('[data-bridge-profile-menu]')).toHaveAttribute('data-sheet', 'true');
		const box = await list(page).boundingBox();
		expect(box && Math.round(box.y + box.height)).toBe(844);
		expect(box && Math.round(box.width)).toBe(390);
		await expect(rows(page)).toHaveText(['Profile', 'Security', 'Team', 'Subscription', 'Sign out']);
		await shot(page, '04b-phone-open-sheet');
		await page.addStyleTag({ content: DARK });
		await shot(page, '05b-dark-phone-sheet');
		await page.locator('[data-bridge-profile-menu-backdrop]').click({ position: { x: 20, y: 20 } });
		await expect(list(page)).toHaveCount(0);
	});

	test('Sign out from the menu, back to Sign in and Sign up @TBP-1242', async ({ page, issuer }) => {
		await signInAnna(page, issuer);
		await signOut(page);
		await expect(page.locator('[data-bridge-profile-menu-sign-in]')).toBeVisible();
		await expect(trigger(page)).toHaveCount(0);
	});
});

test.describe('a customised profile menu @TBP-1242', () => {
	test('renamed rows, hidden rows, the app\'s own rows and colours, as the guide shows @TBP-1242', async ({ page, issuer }) => {
		await issuer.setFlags(ALL_ON);
		await signInAnna(page, issuer);
		await page.goto('/custom/profile-menu');
		const custom = page.getByTestId('custom-profile-menu');
		await custom.locator('[data-bridge-profile-menu-trigger]').click();
		const menuRows = custom.locator('[data-bridge-profile-menu-list] [role="menuitem"]');
		await expect(menuRows).toHaveText(['My account', 'Plan and invoices', 'Security', 'Help centre', 'Sign out']);
		await expect(custom.locator('[data-bridge-profile-avatar]').first()).toHaveCSS('background-color', 'rgb(124, 58, 237)');
		// In a tall flex wrapper the list still opens right under the button.
		const button = await custom.locator('[data-bridge-profile-menu-trigger]').boundingBox();
		const opened = await custom.locator('[data-bridge-profile-menu-list]').boundingBox();
		expect(button && opened && opened.y - (button.y + button.height)).toBeLessThan(12);
		// Opened with the mouse, the list has focus: the arrows reach the app's own rows like the built-in ones.
		for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown');
		await expect(menuRows.nth(3)).toBeFocused();
		await expect(menuRows.nth(3)).toHaveText('Help centre');
		await page.screenshot({ path: `${SHOTS}/06-customised.png`, animations: 'disabled' });
	});
});
