import { describe, expect, it } from 'vitest';

/** A form drawn as a preview (TBP-1083): the dashboard's preview of the sign-in page draws the real forms with the app's options. */

const files = import.meta.glob('./*.svelte', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const source = (name: string) => files[`./${name}.svelte`] as string;
/** The body of the form's onMount, up to the first call to Bridge. */
const beforeBridge = (name: string) => {
	const text = source(name);
	const start = text.indexOf('onMount(() => {');
	return text.slice(start, text.indexOf('getBridge()', start));
};

describe('a form given `preview` asks Bridge for nothing', () => {
	for (const name of ['SignInForm', 'SignUpForm', 'ForgotPassword']) {
		it(`${name} takes the given options and returns before its first call to Bridge`, () => {
			expect(source(name)).toMatch(/preview\?: SignInOptions;/);
			expect(beforeBridge(name)).toMatch(/if \(preview !== undefined\) \{[\s\S]*?return;\n\s*\}/);
		});
	}

	it('the sign-in form shows the passkey button where the options offer passkeys, without starting the autofill wait', () => {
		const mount = beforeBridge('SignInForm');
		expect(mount).toContain("passkeySupported = preview.methods.includes('passkeys');");
		expect(mount).not.toContain('startAutofill');
	});

	it('the sign-up form takes the given fields and loads no bot check', () => {
		expect(beforeBridge('SignUpForm')).toContain('fields = previewFields');
		expect(source('SignUpForm')).toContain('invite || preview !== undefined ? undefined : options?.botCheck');
	});

	it('the forgot-password form takes no address carried from another screen', () => {
		expect(source('ForgotPassword')).toContain("$state(preview === undefined ? takeCarriedEmail() : '')");
	});
});

describe('a form is not drawn with guessed options before the app\'s are read (TBP-1083)', () => {
	for (const [name, step] of [['SignInForm', 'data-bridge-sign-in-step="loading"'], ['SignUpForm', 'data-bridge-sign-up-step="loading"'], ['ForgotPassword', 'data-bridge-forgot-password="loading"']] as const) {
		it(`${name} shows its heading and a spinner until the options are read or could not be, then the form`, () => {
			const text = source(name);
			expect(text).toMatch(/let optionsPending = \$state\(preview === undefined/);
			expect(text).toContain('.finally(() => (optionsPending = false));');
			const loading = text.indexOf(step);
			expect(loading).toBeGreaterThan(-1);
			// The loading step comes before the form's own step in the markup, so the form is never drawn while it waits.
			expect(loading).toBeLessThan(text.lastIndexOf('{:else}'));
		});
	}

	it('an invite and a preview are drawn at once', () => {
		expect(source('SignUpForm')).toContain('$state(preview === undefined && !invite)');
	});
});
