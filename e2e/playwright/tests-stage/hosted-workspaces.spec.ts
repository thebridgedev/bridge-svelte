import { expect, expectMenuWorkspace, PASSWORD, switchWorkspace, test, uniqueEmail } from '../support/fixtures';
import { fillCredentials, openHostedSignIn } from '../support/hosted';

// H08 on stage: a person in several workspaces picks one on the hosted page, then switches inside the demo.
test.describe('hosted workspaces', () => {
	test('picks a workspace at sign-in, then switches', async ({ page, issuer }) => {
		const email = uniqueEmail('bob');
		await issuer.addPerson({ email, password: PASSWORD, workspaces: [{ id: 'ws-acme', name: 'Acme' }, { id: 'ws-globex', name: 'Globex' }] });
		await openHostedSignIn(page);
		await fillCredentials(page, email, PASSWORD);
		const step = page.locator('[data-bridge-sign-in-step="workspace"]');
		await expect(step.locator('[data-bridge-workspace-name]')).toHaveText(['Acme', 'Globex']);
		await step.locator('[data-bridge-workspace-item]', { hasText: 'Globex' }).click();
		await expectMenuWorkspace(page, 'Globex');

		// The switch is in the profile menu (TBP-1242).
		await switchWorkspace(page, issuer.workspaceId('ws-acme'));
		await expectMenuWorkspace(page, 'Acme');
	});
});
