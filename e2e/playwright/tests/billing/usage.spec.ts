import { expect, signIn, test } from '../../support/fixtures';

/** Where the visual check's shots go (TBP-1208). */
const SHOTS = process.env.E2E_SHOTS_DIR ?? 'test-reports/shots';

test.describe('this period\'s usage on the subscription page (TBP-1208)', () => {
	test.beforeEach(({ issuer }) => {
		test.skip(issuer.kind === 'real', 'The quota read is the plan\'s own on a real server: the local issuer sets the numbers.');
	});

	test('each metric by its name in Bridge; a metered metric shows what is included and the extra on the next invoice, a hard limit "used of limit"', async ({ page, issuer, person }) => {
		await issuer.setFacts({
			plan: { key: 'pro', name: 'Pro' },
			status: 'active',
			access: 'ok',
			limits: { qr_codes: 3, tickets: 5 },
			usage: { qr_codes: 4, tickets: 2 },
			periodStart: '2026-12-01T00:00:00.000Z',
			periodEnd: '2027-01-01T00:00:00.000Z',
		});
		await issuer.setQuota('qr_codes', { name: 'QR codes', used: 4, limit: 3, remaining: -1, policy: 'metered', unitAmount: 1, currency: 'usd', overageEstimate: 1, overcap: true });
		await issuer.setQuota('tickets', { name: 'Tickets', used: 2, limit: 5, remaining: 3, policy: 'hard' });
		await page.emulateMedia({ colorScheme: 'light' });
		await signIn(page, person.email);
		await page.goto('/subscription');

		const card = page.locator('[data-bridge-usage]');
		await expect(card.getByRole('heading', { name: 'Usage' })).toBeVisible();
		const qr = card.locator('[data-bridge-usage-row="qr_codes"]');
		await expect(qr).toHaveAttribute('data-state', 'extra');
		await expect(qr).toContainText('QR codes');
		await expect(qr).toContainText('4 of 3 included');
		await expect(qr).toContainText('1 extra · $1.00 on the next invoice');
		const tickets = card.locator('[data-bridge-usage-row="tickets"]');
		await expect(tickets).toContainText('2 of 5');
		await expect(tickets).toContainText('Tickets');
		await expect(tickets).not.toContainText('$');
		await expect(tickets.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '40');

		await page.screenshot({ path: `${SHOTS}/tbp-1208-usage-desktop-light.png`, fullPage: true });
		await page.setViewportSize({ width: 390, height: 844 });
		await card.scrollIntoViewIfNeeded();
		await page.screenshot({ path: `${SHOTS}/tbp-1208-usage-phone-light.png`, fullPage: true });
		await card.screenshot({ path: `${SHOTS}/tbp-1208-usage-card-phone-light.png` });
	});

	test('nothing shows when the plan counts nothing', async ({ page, issuer, person }) => {
		await issuer.setFacts({ plan: { key: 'pro', name: 'Pro' }, status: 'active', access: 'ok', limits: {}, usage: {} });
		await signIn(page, person.email);
		await page.goto('/subscription');
		await expect(page.locator('[data-bridge-billing-summary]')).toBeVisible();
		await expect(page.locator('[data-bridge-usage]')).toHaveCount(0);
	});
});
