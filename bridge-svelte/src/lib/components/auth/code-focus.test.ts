import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import EmailCodeScreen from './EmailCodeScreen.svelte';

/**
 * TBP-1043: the email code screen puts the cursor in the code field when it opens, and again after a refused code
 * once the field takes input again. The browser check is the e2e spec `tbp-1043-code-field-focus` (three browsers);
 * this holds the structure.
 */

const source = (import.meta.glob(['./EmailCodeScreen.svelte'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>)['./EmailCodeScreen.svelte'] as string;

describe('the code field takes the focus (TBP-1043)', () => {
  it('focuses the code field when the screen opens', () => {
    expect(source).toMatch(/onMount\(\(\) => \{[\s\S]*?void focusCode\(\);[\s\S]*?\}\);/);
  });

  it('focuses it again after a refused code, once loading is over and only when it can take input', () => {
    expect(source).toMatch(/finally \{\s*loading = false;\s*\}\s*if \(failure !== null\) void focusCode\(\);/);
    expect(source).toMatch(/await tick\(\);[\s\S]{0,160}if \(field && !field\.disabled\) field\.focus\(\);/);
  });

  it('names the error for screen readers: an alert, and the field points to it', () => {
    // Since TBP-1142 the refused code is said right under the boxes, in FieldError (role="alert"), not in an Alert at the top.
    expect(source).toMatch(/<FieldError id="bridge-code-error" field="code" message=\{failure\}/);
    expect(source).toMatch(/describedBy=\{failure \? 'bridge-code-error' :/);
  });

  it('renders the same screen as before', () => {
    const html = render(EmailCodeScreen, { props: { email: 'a…@acme.com', verify: async () => undefined, resend: async () => 60, onBack: () => undefined } }).body;
    expect(html).toContain('id="bridge-email-code"');
    expect(html).toContain('autocomplete="one-time-code"');
  });
});
