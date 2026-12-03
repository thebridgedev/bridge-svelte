/**
 * TBP-1142: every code entry draws its boxes with <CodeInput>: the first box has the cursor when they show, a refused code is
 * said right under them, and a new refusal empties them with the cursor back in the first. TBP-1129: the passkey offer's two
 * answers are apart, a dot between them, each a 44 px tap target.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('code boxes (TBP-1142)', () => {
	it('the field takes the cursor the first time it is enabled, and a new refusal empties it and focuses it again', () => {
		const input = source('./CodeInput.svelte');
		expect(input).toMatch(/if \(!focusOnShow \|\| shown \|\| disabled \|\| input === null\) return;\s*shown = true;\s*void tick\(\)\.then\(\(\) => input\?\.focus\(\)\)/);
		expect(input).toMatch(/if \(disabled \|\| refused === answered\) return;\s*answered = refused;\s*value = '';\s*void tick\(\)\.then\(\(\) => input\?\.focus\(\)\)/);
		expect(input).toContain('bind:this={input}');
	});

	for (const [name, file, hook] of [
		['Security settings', '../auth/SecuritySettings.svelte', 'data-bridge-security-code-error'],
		['the second step', '../auth/SecondStepForm.svelte', 'data-bridge-second-step-error'],
		['an emailed code', '../auth/EmailCodeScreen.svelte', 'data-bridge-code-error'],
	] as const) {
		it(`${name}: the refusal goes to the boxes and is said right under them`, () => {
			const form = source(file);
			const field = /<CodeInput [^\n]*error=\{(\w+)\}[^\n]*\/>\n\s*(?:<!--[^\n]*-->\n\s*)?<FieldError [^\n]*/.exec(form);
			expect(field, 'a FieldError right after the CodeInput').not.toBeNull();
			expect(field?.[0]).toContain(hook);
			expect(field?.[0]).toMatch(new RegExp(`message=\\{(?:codeProblem \\?\\? )?${field?.[1]}\\}`));
		});
	}

	it('Security settings says a wrong code under the boxes while adding, not at the top', () => {
		const settings = source('../auth/SecuritySettings.svelte');
		expect(settings).toMatch(/if \(adding !== null\) codeFailure = codeErrorMessage\(error, t\);\s*else failure = codeErrorMessage\(error, t\);/);
	});
});

describe('the passkey offer answers (TBP-1129)', () => {
	it('a dot between "Not now" and "Don\'t ask again", and each at least 44 px high', () => {
		const offer = source('../auth/PasskeyOffer.svelte');
		expect(offer).toMatch(/data-bridge-passkey-offer-later[^\n]*\n\s*<span class="bridge-offer-sep" aria-hidden="true">·<\/span>\n\s*<button[^\n]*data-bridge-passkey-offer-never/);
		const css = source('../../styles.css');
		expect(css).toMatch(/\[data-bridge-auth-form\] \.bridge-offer-answers \.bridge-link \{\s*min-height: 44px;/);
	});
});
