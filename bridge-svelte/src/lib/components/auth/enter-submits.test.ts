import { describe, expect, it } from 'vitest';

/**
 * Enter submits every end-user form, once, and nothing submits by itself.
 *
 * In a browser, Enter in a field submits its form through the form's submit button (or, with one field, with no
 * button). So the gap that would break it is structural, and this test holds the structure of every end-user screen:
 * every text field is inside a `<form onsubmit>`; the form has a submit button that is not the show/hide toggle;
 * the submit handler stops a second press while it works; and no field submits on input or on a key by itself, not even
 * a code field when its last digit is typed.
 */

/** Every component of the sign-in and team screens, as source text, by file name. */
const files = import.meta.glob(['./*.svelte', '../team/*.svelte', '../shared/*.svelte'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const sourceOf = (name: string): string => Object.entries(files).find(([path]) => path.endsWith(`/${name}.svelte`))?.[1] as string;

const SCREENS = [
  'SignInForm',
  'SignUpForm',
  'VerifyEmail',
  'SetPassword',
  'ForgotPassword',
  'HandoffSignIn',
  'RecheckDialog',
  'PasskeyManager',
  'ProfileForm',
  'SecondStepForm',
  'ChangePassword',
  'SecuritySettings',
  'DeleteAccount',
  'DeviceApproval',
].map((name) => ({ name, source: sourceOf(name) }));

/** The `<form ...>...</form>` blocks of a screen. */
function forms(source: string): string[] {
  return [...source.matchAll(/<form\b[\s\S]*?<\/form>/g)].map((m) => m[0]);
}

/** The screen without its forms: what is left must hold no text field. */
function outside(source: string): string {
  return source.replace(/<form\b[\s\S]*?<\/form>/g, '');
}

const TEXT_FIELD = /<(input|PasswordInput|PhoneInput)\b(?![^>]*type="(checkbox|radio|button|submit|hidden)")/;

describe('Enter submits every end-user screen', () => {
  it.each(SCREENS.map((s) => [s.name, s.source]))('%s: every text field is inside a form that submits', (_, source) => {
    expect(source).toBeTruthy();
    const all = forms(source);
    expect(all.length).toBeGreaterThan(0);
    expect(outside(source)).not.toMatch(TEXT_FIELD);
    for (const form of all) {
      expect(form).toMatch(/<form\b[^>]*onsubmit=/);
      // A submit button of the form's own (the show/hide toggle is type="button"), or one field alone.
      const fields = form.match(new RegExp(TEXT_FIELD.source, 'g')) ?? [];
      expect(/<button[^>]*type="submit"/.test(form) || fields.length === 1).toBe(true);
    }
  });

  it.each(SCREENS.map((s) => [s.name, s.source]))('%s: submits only on Enter or the button, never by itself', (_, source) => {
    // No field submits as it is typed, or on a key it watches for.
    expect(source).not.toMatch(/<(input|PasswordInput|PhoneInput)\b[^>]*\b(oninput|onkeyup|onkeydown|onkeypress)=/);
    expect(source).not.toMatch(/\$effect\([^)]*submit/);
    expect(source).not.toMatch(/requestSubmit\(|\.submit\(\)/);
  });

  // TBP-1103, TBP-1085: Enter always reaches the form. A submit button greyed out until the page knows the fields are filled
  // stops Enter dead when a browser filled them in by itself (the page is not told until a key is pressed); the browser's own
  // bubble is off (novalidate) and the form says under each field what blocks it.
  it.each(['SignInForm', 'SignUpForm', 'ForgotPassword', 'HandoffSignIn', 'EmailCodeScreen', 'SetPassword', 'ChangePassword', 'VerifyEmail'].map((name) => [name, sourceOf(name)]))(
    '%s: every form checks its own fields, and no submit button waits greyed out for one',
    (_, source) => {
      for (const form of forms(source)) {
        expect(form).toMatch(/<form\b[^>]*\bnovalidate\b/);
        for (const button of form.match(/<button[^>]*type="submit"[^>]*>/g) ?? []) {
          expect(button).not.toMatch(/disabled=\{[^}]*(\.trim\(\)|!password|!current|!confirm|code\.length|=== '')/);
        }
      }
    },
  );

  // TBP-1284: the same for a plain button that sends what a field holds, such as "Email me a code" under the password form:
  // it is never greyed out waiting for the field, and says under the field what is missing when pressed.
  it.each(['SignInForm', 'SignUpForm', 'ForgotPassword', 'HandoffSignIn', 'EmailCodeScreen', 'SetPassword', 'ChangePassword', 'VerifyEmail'].map((name) => [name, sourceOf(name)]))(
    '%s: no button waits greyed out for a field',
    (_, source) => {
      for (const button of source.match(/<button[^>]*>/g) ?? []) {
        expect(button).not.toMatch(/disabled=\{[^}]*(\.trim\(\)|!password|!current|!confirm|code\.length|=== '')/);
      }
    },
  );

  it("SignInForm: \"Email me a code\" checks the password form's email field, as the form's own button does", () => {
    const source = sourceOf('SignInForm');
    expect(source).toMatch(/<form novalidate onsubmit=\{submit\} bind:this=\{passwordForm\}>/);
    expect(source).toMatch(/: passwordForm;\s*if \(form \? !checkFields\(form\)/);
  });

  it('the shared password field\'s toggle is a plain button, so Enter never presses it', () => {
    expect(sourceOf('PasswordInput')).toMatch(/<button\s+type="button"/);
  });

  it.each([
    ['SignInForm', /async function submit[\s\S]{0,120}if \(loading\) return/],
    ['SignUpForm', /async function submit[\s\S]{0,120}if \(loading\) return/],
    ['ForgotPassword', /async function submit[\s\S]{0,120}if \(loading\) return/],
    ['SetPassword', /async function submit[\s\S]{0,120}if \(loading/],
    ['HandoffSignIn', /async function submit[\s\S]{0,120}if \(loading/],
    ['VerifyEmail', /async function choosePassword[\s\S]{0,160}view\.sending\) return/],
    ['RecheckDialog', /async function attempt[\s\S]{0,80}if \(loading\) return/],
    ['PasskeyManager', /async function add\(\)[\s\S]{0,60}if \(busy\) return/],
    ['ProfileForm', /async function save\([^)]*\)[\s\S]{0,60}saving\) return/],
    ['SecondStepForm', /async function run\([\s\S]{0,80}if \(loading\) return/],
    ['ChangePassword', /async function submit[\s\S]{0,120}if \(loading\) return/],
    ['SecuritySettings', /async function act\([\s\S]{0,80}if \(busy\) return/],
    ['DeleteAccount', /async function remove\(\)[\s\S]{0,60}if \(busy/],
    ['DeviceApproval', /async function open\([\s\S]{0,80}if \(busy\) return/],
  ])('%s: a second press while it works does nothing', (name, guard) => {
    expect(SCREENS.find((s) => s.name === name)!.source).toMatch(guard);
  });
});

describe('every end-user screen is held by the test above', () => {
  it('lists each component that has a text field', () => {
    const held = new Set(SCREENS.map((s) => s.name));
    const withFields = Object.entries(files)
      .filter(([path]) => !path.includes('/shared/'))
      .filter(([, source]) => TEXT_FIELD.test(source))
      .map(([path]) => path.replace(/^.*\//, '').replace('.svelte', ''));
    // Team dialogs for admins are not sign-in screens; the rest must be held.
    const adminOnly = new Set(['InviteDialog', 'MemberList', 'WorkspaceForm', 'EditMemberDialog']);
    // A search that filters as it is typed (TBP-73's Activity tab) has nothing to submit: held here by what makes it so, no form and
    // a search on every keystroke.
    const filtersAsTyped = new Set(['ActivityList']);
    for (const name of filtersAsTyped) {
      const source = Object.entries(files).find(([path]) => path.endsWith(`/${name}.svelte`))?.[1] ?? '';
      expect(source, name).toMatch(/type="search"[\s\S]{0,200}oninput=/);
      expect(source, name).not.toMatch(/<form/);
    }
    expect(withFields.filter((name) => !held.has(name) && !adminOnly.has(name) && !filtersAsTyped.has(name))).toEqual([]);
  });
});
