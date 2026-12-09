import { describe, expect, it } from 'vitest';
import { BridgeError } from '@nebulr-group/bridge-auth-core';
import { errorMessage, translator } from './i18n.js';

const t = translator();

describe('named refusals on the forms (TBP-59, TBP-859, TBP-216)', () => {
	it('says what to do about a key without a PIN or fingerprint', () => {
		expect(errorMessage(new BridgeError('invalid', 'x', { code: 'passkey_needs_verification' }), t)).toBe('This key needs a PIN or fingerprint to be used here.');
	});

	it('names who can sign in with Microsoft, and the provider error\'s cause', () => {
		expect(errorMessage(new BridgeError('forbidden', 'x', { code: 'microsoft_account_not_allowed', reason: 'personal' }), t)).toContain('only work or school Microsoft accounts');
		expect(errorMessage(new BridgeError('forbidden', 'x', { code: 'microsoft_account_not_allowed', reason: 'work' }), t)).toContain('only personal Microsoft accounts');
		expect(errorMessage(new BridgeError('unavailable', 'x', { code: 'provider_error', reason: 'admin_approval_needed' }), t)).toContain('IT admin must approve');
		expect(errorMessage(new BridgeError('unavailable', 'x', { code: 'provider_error', reason: 'secret_expired' }), t)).toContain('secret has expired');
		// A cause Bridge does not name: the general message, as before.
		expect(errorMessage(new BridgeError('unavailable', 'x', { code: 'provider_error' }), t)).toBe(t('error.unavailable'));
		// TBP-1063: the app's keys rejected, or a provider error Bridge names to no visitor: honest, with the provider's name.
		expect(errorMessage(new BridgeError('unavailable', 'x', { code: 'provider_error', reason: 'credentials_rejected', provider: 'github' }), t)).toBe("Sign in with GitHub didn't work. Please try another way.");
		expect(errorMessage(new BridgeError('unavailable', 'x', { code: 'provider_error', provider: 'google' }), t)).toBe("Sign in with Google didn't work. Please try another way.");
		expect(errorMessage(new BridgeError('unavailable', 'x', { code: 'provider_error', reason: 'credentials_rejected', provider: 'github' }), translator(undefined, 'sv'))).toBe('Inloggning med GitHub fungerade inte. Logga in på ett annat sätt.');
	});

	it('lists the rules a new password broke, in the checklist\'s words', () => {
		expect(errorMessage(new BridgeError('invalid', 'The password does not meet the app\'s password rules.', { code: 'password_rules', failed: ['minLength', 'blockCommon', 'blockAppName'] }), t)).toBe("Your password needs: Not a common password (checked when you save), Not the app's name (checked when you save).");
		expect(errorMessage(new BridgeError('invalid', 'Too short.', { code: 'password_rules', failed: ['minLength'] }), t)).toBe('Too short.');
	});
});

describe('billing refusals read as plain sentences, never a code (TBP-1205)', () => {
	const refused = (message: string) => new BridgeError('conflict', message, { status: 409, code: 'conflict' });

	it('says what to do instead of the code', () => {
		expect(errorMessage(refused("no-provider-subscription: no payment provider runs this subscription and the workspace does not pay it by invoice, so the app's own server adds or removes this add-on."), t)).toBe("This add-on can't be added here. Ask the app's team to add it.");
		expect(errorMessage(refused('trial-used: this payer has had the trial of pro.'), t)).toBe('You have already used the trial of this plan.');
		expect(errorMessage(refused('invoice-email-needed: paying by invoice needs the workspace\'s invoice email.'), t)).toBe('Add an invoice email in your billing details first.');
		expect(errorMessage(refused('provider-in-charge: stripe charges this subscription; change it there, or cancel it first.'), t)).toBe("This can't be changed here. Ask the app's team to do it for you.");
		expect(errorMessage(new BridgeError('invalid', 'checkout-not-paid: the checkout is open.', { status: 422 }), t)).toBe('The payment was not completed. Please try again.');
	});

	it('a code it does not know shows the fallback, not the code; a plain message stays as it is', () => {
		expect(errorMessage(refused('provider-refused: card_declined'), t)).toBe(t('error.generic'));
		expect(errorMessage(refused('something-new: words for a developer.'), t)).not.toContain('something-new');
		expect(errorMessage(refused('The subscription is canceled already.'), t)).toBe('The subscription is canceled already.');
	});

	it('in the app\'s language', () => {
		expect(errorMessage(refused('no-provider-subscription: words.'), translator(undefined, 'sv'))).toBe('Det här tillägget går inte att lägga till här. Be appens team att lägga till det.');
	});
});

describe('billing refusals named by the problem\'s reason, plain words in the detail (TBP-1274)', () => {
	// What auth-core makes of Bridge's answer since TBP-1270/1271: the plain detail as the message, the code in `reason`.
	const refused = (reason: string, detail: string, status = 409) =>
		new BridgeError(status === 400 ? 'invalid' : 'conflict', detail, { status, code: status === 400 ? 'bad-request' : 'conflict', reason, problem: { type: `urn:bridge:problem:${status === 400 ? 'bad-request' : 'conflict'}`, status, detail, reason } });

	it('says the plugin\'s sentence, not Billing\'s words', () => {
		expect(errorMessage(refused('no_provider_subscription', "No payment provider runs this subscription and the workspace does not pay it by invoice, so the app's own server adds or removes this add-on."), t)).toBe("This add-on can't be added here. Ask the app's team to add it.");
		expect(errorMessage(refused('no_payment_provider', 'This app takes no payment yet. Its owner connects a payment provider first.'), t)).toBe("This can't be changed here. Ask the app's team to do it for you.");
		expect(errorMessage(refused('trial_used', 'This workspace has had the trial of pro already.'), t)).toBe('You have already used the trial of this plan.');
		expect(errorMessage(refused('free_limit_reached', 'The person who created this workspace has used the app\'s free plans or trials. Choose a paid plan.'), t)).toBe(t('billing.error.freeUsed'));
		expect(errorMessage(refused('card_required', 'This trial starts through the checkout, with a card.'), t)).toBe(t('billing.error.cardRequired'));
		expect(errorMessage(refused('invoice_email_needed', 'Paying by invoice needs the workspace\'s invoice email.'), t)).toBe('Add an invoice email in your billing details first.');
		expect(errorMessage(refused('provider_in_charge', 'The payment provider (stripe) charges this subscription. Change it there, or cancel it first.'), t)).toBe("This can't be changed here. Ask the app's team to do it for you.");
	});

	it('the same sentence as from the old code in front of the message', () => {
		const old = (message: string) => new BridgeError('conflict', message, { status: 409, code: 'conflict' });
		for (const [reason, code] of [['no_provider_subscription', 'no-provider-subscription'], ['no_payment_provider', 'no-payment-provider'], ['trial_used', 'trial-used'], ['payment_provider_off', 'payment-provider-off'], ['invoicing_not_in_plan', 'invoicing-not-in-plan'], ['no_card_provider', 'no-card-provider'], ['not_waiting_for_a_card', 'not-waiting-for-a-card'], ['issued_by_provider', 'issued-by-provider'], ['promo_codes_not_offered', 'promo-codes-not-offered']] as const) {
			expect(errorMessage(refused(reason, 'Plain words.'), t)).toBe(errorMessage(old(`${code}: words.`), t));
		}
	});

	it('Billing\'s own refusals show the fallback, as before; other reasons are not Billing\'s and read as before', () => {
		expect(errorMessage(refused('provider_refused', 'The payment provider refused: card_declined.'), t)).toBe(t('error.generic'));
		expect(errorMessage(refused('discount', "The amount off is more than the deal's price.", 400), t)).toBe(t('error.generic'));
		expect(errorMessage(refused('plan_in_use', '2 workspaces are on pro.'), t, 'error.generic')).toBe(t('error.generic'));
		// A reason from elsewhere (not one of Billing's): the message as it was.
		expect(errorMessage(refused('email_taken', 'That email is in use.'), t)).toBe(errorMessage(new BridgeError('conflict', 'That email is in use.', { status: 409, code: 'conflict' }), t));
	});

	it('in the app\'s language', () => {
		expect(errorMessage(refused('no_provider_subscription', 'Plain words.'), translator(undefined, 'sv'))).toBe('Det här tillägget går inte att lägga till här. Be appens team att lägga till det.');
	});
});
