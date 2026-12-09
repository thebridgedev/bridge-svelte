import { expect, expectMenuWorkspace, PASSWORD, signIn, switchWorkspace, test, uniqueEmail } from '../../support/fixtures';

test.describe('workspaces', () => {
	test('a person in several workspaces picks one at sign-in, then switches', async ({ page, issuer }) => {
		const email = uniqueEmail('bob');
		await issuer.addPerson({ email, password: PASSWORD, workspaces: [{ id: 'ws-acme', name: 'Acme' }, { id: 'ws-globex', name: 'Globex' }] });
		await signIn(page, email, PASSWORD, undefined, { wait: false });

		const step = page.locator('[data-bridge-sign-in-step="workspace"]');
		await expect(step.locator('[data-bridge-workspace-name]')).toHaveText(['Acme', 'Globex']);
		await step.locator(`[data-workspace-id="${issuer.workspaceId('ws-globex')}"]`).click();
		await expectMenuWorkspace(page, 'Globex');

		// The switch is in the profile menu (TBP-1242); the list marks the current one.
		await page.locator('[data-bridge-profile-menu-trigger]').click();
		await page.locator('[data-bridge-profile-menu-workspace]').click();
		await expect(page.locator(`[data-bridge-profile-menu-list] [data-workspace-id="${issuer.workspaceId('ws-globex')}"]`)).toHaveAttribute('data-active', 'true');
		await page.keyboard.press('Escape');
		await switchWorkspace(page, issuer.workspaceId('ws-acme'));
		await expectMenuWorkspace(page, 'Acme');
	});
});
