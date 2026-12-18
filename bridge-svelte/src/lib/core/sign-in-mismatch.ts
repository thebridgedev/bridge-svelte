/**
 * When the app's "Users sign in" setting and the code disagree (auth-core's `signInMismatch`): the developer's message on
 * the sign-in page while the app runs in development, a plain "Sign-in isn't set up yet." for everyone else, and one
 * console warning per page load in every mode. Nobody is sent anywhere else: the sign-in page stays and says so.
 */
import { signInMismatch, type SignInMismatch, type SignInOptions } from '@nebulr-group/bridge-auth-core';
import type { BridgeTranslator } from './i18n.js';
import { PLUGIN_EN, type PluginMessageKey } from './messages.js';

/** The developer's message for each mismatch. */
export const MISMATCH_MESSAGE: Readonly<Record<SignInMismatch, PluginMessageKey>> = {
	'hosted-page-off': 'login.mismatch.hostedPageOff',
	'code-uses-hosted': 'login.mismatch.codeUsesHosted',
};

/**
 * Whether the app runs in development: Vite's own flag (`vite dev`), which SvelteKit 2 and 3 both set. Bridge's options
 * carry no app mode to read instead. Anything else, such as a build without Vite, counts as production.
 */
export function inDevelopment(): boolean {
	try {
		return import.meta.env?.DEV === true;
	} catch {
		return false;
	}
}

/** The mismatch for this page's code, or null; null too when the options could not be read. */
export function mismatchOf(options: Pick<SignInOptions, 'signIn' | 'hosted'> | null | undefined, hosted: unknown): SignInMismatch | null {
	return signInMismatch(options, { hosted: Boolean(hosted) });
}

/** What the sign-in page shows: the developer's message in development, otherwise only that sign-in isn't set up yet. */
export function mismatchText(mismatch: SignInMismatch, t: BridgeTranslator, development: boolean = inDevelopment()): string {
	return t(development ? MISMATCH_MESSAGE[mismatch] : 'login.notSetUp');
}

const warned = new Set<SignInMismatch>();

/** One console warning per page load, in every mode, always in English: it is for the developer. */
export function warnMismatch(mismatch: SignInMismatch, warn: (message: string) => void = console.warn): void {
	if (warned.has(mismatch)) return;
	warned.add(mismatch);
	warn(`[bridge] ${PLUGIN_EN[MISMATCH_MESSAGE[mismatch]]}`);
}

/** For tests: forget which warnings were given, as a new page load does. */
export function resetMismatchWarnings(): void {
	warned.clear();
}
