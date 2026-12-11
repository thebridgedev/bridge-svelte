/**
 * The translator every component uses: the shared catalogue from auth-core,
 * the plugin's own keys, the app's `messages` from bridgeBootstrap, and a
 * component's own `messages` prop, in that order of precedence (last wins).
 */
import {
	checkoutSetupProblem,
	createTranslator,
	interpolate,
	isBridgeError,
	needsUserVerification,
	normalizeLocale,
	socialRefusal,
	waitMinutes,
	type BridgeError,
	type MessageKey,
} from '@nebulr-group/bridge-auth-core';
import type { BridgeMessages } from './config.js';
import { PLUGIN_EN, PLUGIN_LOCALES, type PluginMessageKey } from './messages.js';
import { providerName } from './providers.js';
import { RULE_KEYS } from './password-rules.js';

export type BridgeMessageKey = MessageKey | PluginMessageKey;

export interface BridgeTranslator {
	(key: BridgeMessageKey, vars?: Record<string, string | number>): string;
}

let appLocale: string | undefined;
let userLocale: string | undefined;
let appMessages: BridgeMessages = {};

/**
 * The signed-in person's own language, from their profile: it applies where the app set no language of its own
 * (the screen's language comes first, then the person's, then English). `<MyProfile>` sets it.
 */
export function setUserLocale(locale: string | null | undefined): void {
	userLocale = locale ?? undefined;
}

/** Set by bridgeBootstrap: the app's language and wording, once for every component. */
export function setAppCopy(locale: string | undefined, messages: BridgeMessages): void {
	appLocale = locale;
	appMessages = messages;
}

/**
 * The language of the screens the person is on, as a language tag: what Bridge writes the emails of sign-up, sign-in
 * links, password recovery and passkey setup in. The screens are English when the app names no language.
 */
export function screenLanguage(): string {
	return appLocale ?? 'en';
}

function isPluginKey(key: string): key is PluginMessageKey {
	return key in PLUGIN_EN;
}

/**
 * A translator for one component, with its own `messages` on top of the app's. `locale`, when given, is the
 * language this component shows in, whatever the app's: `<MyProfile>` shows a newly chosen language at once.
 */
export function translator(messages?: BridgeMessages, locale?: string | null): BridgeTranslator {
	const overrides: BridgeMessages = { ...appMessages, ...messages };
	const language = locale ?? appLocale ?? userLocale;
	const shared = createTranslator({ locale: language, messages: overrides });
	const plugin = PLUGIN_LOCALES[language ? normalizeLocale(language) : 'en'] ?? PLUGIN_EN;
	return (key, vars) => {
		if (!isPluginKey(key)) return shared(key, vars);
		const override = (overrides as Record<string, string | undefined>)[key];
		return interpolate(override ?? plugin[key] ?? PLUGIN_EN[key], vars);
	};
}

/** The messages of the social refusals Bridge names (Microsoft's who-can-sign-in and its error causes). */
const REFUSAL_KEYS: Readonly<Record<string, PluginMessageKey>> = {
	'microsoft_account_not_allowed:personal': 'microsoft.personal',
	'microsoft_account_not_allowed:work': 'microsoft.work',
	'microsoft_account_not_allowed:directory': 'microsoft.directory',
	'provider_error:secret_expired': 'provider.secretExpired',
	'provider_error:wrong_return_address': 'provider.wrongReturnAddress',
	'provider_error:wrong_account_types': 'provider.wrongAccountTypes',
	'provider_error:app_not_in_directory': 'provider.appNotInDirectory',
	'provider_error:admin_approval_needed': 'provider.adminApproval',
	// The app's keys rejected by the provider (TBP-1063).
	'provider_error:credentials_rejected': 'provider.didNotWork',
};

/**
 * Billing's refusals by their code, as a customer reads them (TBP-1205): a plain sentence, never the code. Bridge names
 * the code in the problem's `reason` (`no_provider_subscription`, TBP-1274); older servers put it in front of the message
 * ("no-provider-subscription: …"). Both are looked up here with dashes. `null`: one of Billing's own, shown as the
 * screen's fallback. A code in front of the message that is not listed here shows the fallback too.
 */
const BILLING_REFUSAL_KEYS: Readonly<Record<string, PluginMessageKey | null>> = {
	'no-provider-subscription': 'billing.error.addonAskTeam',
	'provider-in-charge': 'billing.error.askTeam',
	'no-payment-provider': 'billing.error.askTeam',
	'payment-provider-off': 'billing.error.askTeam',
	'invoicing-not-in-plan': 'billing.error.askTeam',
	'no-card-provider': 'billing.error.askTeam',
	'not-waiting-for-a-card': 'billing.error.askTeam',
	'issued-by-provider': 'billing.error.askTeam',
	'promo-codes-not-offered': 'billing.error.askTeam',
	'trial-used': 'billing.error.trialUsed',
	'free-limit-reached': 'billing.error.freeUsed',
	'card-required': 'billing.error.cardRequired',
	'checkout-not-paid': 'billing.error.notPaid',
	'invoice-email-needed': 'billing.error.invoiceEmail',
	// Billing's own, for its dashboard or the app's server: the screen's fallback, as when they came in front of the message.
	'plan-in-use': null,
	'product-in-use': null,
	'provider-refused': null,
	'connect-again': null,
	discount: null,
};

/** The code a refusal's message starts with, such as `no-provider-subscription` in "no-provider-subscription: …"; else null. */
export function refusalCode(message: string): string | null {
	return /^([a-z][a-z0-9]*(?:-[a-z0-9]+)+): /.exec(message)?.[1] ?? null;
}

/**
 * Billing's refusal named by the problem's `reason` (`no_payment_provider`, TBP-1274), with dashes as in
 * `BILLING_REFUSAL_KEYS` (`no-payment-provider`); null when the reason is not one of Billing's listed there.
 */
export function billingRefusalReason(error: BridgeError): string | null {
	const reason = error.problem?.['reason'];
	if (typeof reason !== 'string' || !/^[a-z][a-z0-9_]*$/.test(reason)) return null;
	const code = reason.replace(/_/g, '-');
	return Object.prototype.hasOwnProperty.call(BILLING_REFUSAL_KEYS, code) ? code : null;
}

const reportedOrigins = new Set<string>();
const reportedCheckout = new Set<string>();
const reportedRefusals = new Set<string>();

/**
 * What a screen shows when a Bridge call fails, from the error's kind. A
 * kind with no message of its own shows `fallback`. Bridge never says
 * whether an email has an account, so neither does this.
 */
export function errorMessage(error: unknown, t: BridgeTranslator, fallback: BridgeMessageKey = 'error.generic'): string {
	if (!isBridgeError(error)) return t(fallback);
	const e = error as BridgeError;
	// A checkout that cannot start because of how the app is set up: the payer is told plainly, the developer exactly
	// (the same words are in the app's log in Bridge's dashboard).
	if (checkoutSetupProblem(e) !== null) {
		const origin = typeof location === 'undefined' ? '' : location.origin;
		const once = `${e.code ?? ''}|${origin}`;
		if (!reportedCheckout.has(once)) {
			reportedCheckout.add(once);
			console.error(`[bridge] The checkout could not start. ${e.message}`);
		}
		return t('billing.error.checkout');
	}
	// Billing's refusal, named by its reason or (older servers) by the code in front of the message: the customer reads a
	// plain sentence; the developer the exact words, in the console.
	const byReason = billingRefusalReason(e);
	const code = byReason ?? refusalCode(e.message);
	if (code !== null) {
		const words = byReason === null ? e.message : `${byReason}: ${e.message}`;
		if (!reportedRefusals.has(words)) {
			reportedRefusals.add(words);
			console.warn(`[bridge] Bridge refused: ${words}`);
		}
		const key = BILLING_REFUSAL_KEYS[code];
		return key === undefined || key === null ? t(fallback) : t(key);
	}
	// A passkey or security key that did no PIN, fingerprint or face check.
	if (needsUserVerification(e)) return t('passkey.needsVerification');
	// Who can sign in with Microsoft turned the account away, or the provider refused for a cause Bridge names.
	const refused = socialRefusal(e);
	if (refused !== null) {
		const key = REFUSAL_KEYS[`${refused.code}:${refused.reason}`];
		if (key !== undefined) return t(key, { provider: providerName(e.provider) });
	}
	// The provider refused for a cause Bridge does not name to visitors (TBP-1063): honest, and never how the app is set up.
	if (e.code === 'provider_error' && e.provider !== null && providerName(e.provider) !== '') return t('provider.didNotWork', { provider: providerName(e.provider) });
	// A new password the app's rules refuse: which rules, in the checklist's words.
	if (e.code === 'password_rules' && e.failed !== null && e.failed.length > 0) {
		// The length's line needs the number, which the form's checklist shows; the others name themselves.
		const named = e.failed.flatMap((rule) => (rule === 'minLength' || RULE_KEYS[rule] === undefined ? [] : [t(RULE_KEYS[rule] as PluginMessageKey)]));
		if (named.length > 0) return `${t('rules.heading')}: ${named.join(', ')}.`;
	}
	// A write in a workspace waiting to be deleted: it only reads until one of its Owners restores it (TBP-1165).
	if (e.code === 'workspace-not-active' && e.problem?.['standing'] === 'deletion_scheduled') return t('deletion.writeRefused');
	switch (e.kind) {
		case 'wrong-credentials':
			return t('login.error.invalidCredentials');
		case 'wrong-device':
			return t('verify.error.wrongDevice');
		case 'link-invalid':
			return t('link.error.invalid');
		case 'flow-expired':
			return t('login.error.flowExpired');
		case 'unsupported-step':
			return t('login.error.unsupportedStep');
		case 'unavailable':
			return t('error.unavailable');
		case 'network':
			return t('error.network');
		case 'rate-limited': {
			// A locked account has no time to wait: the owner resets the password.
			if (e.code === 'account_locked') return t('login.error.accountLocked');
			const minutes = e.code === 'too_many_attempts' ? waitMinutes(e) : null;
			if (minutes === null) return t('error.rateLimited');
			return minutes === 1 ? t('login.error.tooManyAttemptsOneMinute') : t('login.error.tooManyAttempts', { minutes });
		}
		// Login security: who suspended and why is only for the app's admins; the screen shows the support contact.
		case 'suspended':
			return t('login.error.suspended');
		case 'domain-blocked':
			return t('signup.error.domainBlocked');
		case 'permanent-email-required':
			return t('signup.error.permanentEmail');
		case 'bot-check-failed':
			return t('signup.error.botCheck');
		case 'password-leaked':
			return t(e.leakedPasswords === 'warn' ? 'password.leaked.warn' : 'password.leaked.refuse');
		case 'password-change-required':
			return t('login.leaked.refuse');
		// An address Google or a company's sign-in manages: it is changed there.
		case 'managed-by-provider':
			return t('profile.email.managedHint', { provider: providerName(e.provider) });
		case 'signed-out':
		case 'reauthenticate':
			return t('session.ended');
		case 'origin-not-allowed': {
			const origin = typeof location === 'undefined' ? "this page's origin" : location.origin;
			if (!reportedOrigins.has(origin)) {
				reportedOrigins.add(origin);
				console.error(
					`[bridge] Bridge refused this page's origin, ${origin}. Add it to the app's browser addresses in Bridge.`,
				);
			}
			return t('error.originNotAllowed', { origin });
		}
		case 'forbidden':
			// The password is right but the app's rules changed: Bridge has emailed a link to choose a new one.
			if (e.code === 'password_change_required') return e.reason === 'expired' ? t('login.passwordExpired') : t('login.passwordChange');
			return e.message !== '' ? e.message : t(fallback);
		case 'invalid':
		case 'conflict':
		case 'not-found':
		case 'plan-required':
			// Bridge's own reason, such as a password that is too short or a seat limit.
			return e.message !== '' ? e.message : t(fallback);
		default:
			return t(fallback);
	}
}
