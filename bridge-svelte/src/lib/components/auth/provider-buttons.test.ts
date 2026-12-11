import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import SocialButtons from './SocialButtons.svelte';
import ProviderButtons from './ProviderButtons.svelte';
import PasskeyIcon from './PasskeyIcon.svelte';
import { inWebOrder, isDarkColour, onDarkSurface, parseColour, providerWording } from '../../core/provider-buttons.js';
import { translator } from '../../core/i18n.js';

/** TBP-1284: each provider's button as its brand rules draw it (mockup approved by the owner, 10 Dec 2026). */

const files = import.meta.glob('./*.svelte', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const css = readFileSync(new URL('../../styles.css', import.meta.url), 'utf8');
const ALL = ['google', 'linkedin', 'facebook', 'github', 'azure', 'apple'] as const;

const buttons = (html: string) => [...html.matchAll(/data-bridge-social-provider="([a-z]+)"/g)].map((m) => m[1]);
const words = (html: string) => [...html.matchAll(/<span>([^<]*)<\/span>/g)].map((m) => m[1]);

describe('the order on the web', () => {
  it('is Google, Apple, Microsoft, GitHub, LinkedIn, Facebook, whatever order the server sends', () => {
    expect(inWebOrder(ALL)).toEqual(['google', 'apple', 'azure', 'github', 'linkedin', 'facebook']);
    expect(inWebOrder(['apple', 'facebook', 'google'])).toEqual(['google', 'apple', 'facebook']);
    expect(inWebOrder(['github', 'github'])).toEqual(['github']);
  });

  it('shows only the providers the app switched on, in that order', () => {
    const { body } = render(SocialButtons, { props: { providers: ALL } });
    expect(buttons(body)).toEqual(['google', 'apple', 'azure', 'github', 'linkedin', 'facebook']);
    expect(buttons(render(SocialButtons, { props: { providers: ['facebook', 'apple'] } }).body)).toEqual(['apple', 'facebook']);
    expect(render(SocialButtons, { props: { providers: [] } }).body).not.toContain('data-bridge-social');
  });
});

describe('the words each provider allows', () => {
  it('says "Sign in with Microsoft" and "Continue with" for the others, on sign-in and sign-up alike', () => {
    for (const intent of ['sign-in', 'sign-up'] as const) {
      const { body } = render(SocialButtons, { props: { providers: ALL, intent } });
      expect(words(body)).toEqual(['Continue with Google', 'Continue with Apple', 'Sign in with Microsoft', 'Continue with GitHub', 'Continue with LinkedIn', 'Continue with Facebook']);
    }
  });

  it('says "Sign up with" on the no-account button where the provider has that title, never "Create an account with"', () => {
    const { body } = render(ProviderButtons, { props: { providers: ALL, intent: 'sign-up', wording: 'sign-up' } });
    expect(words(body)).toEqual(['Sign up with Google', 'Sign up with Apple', 'Sign in with Microsoft', 'Sign up with GitHub', 'Sign up with LinkedIn', 'Continue with Facebook']);
    expect(body).not.toMatch(/Create an account/);
    expect(providerWording('azure', 'sign-up')).toBe('social.signInWith');
    expect(providerWording('facebook', 'sign-up')).toBe('social.continueWith');
  });

  it('ignores the deprecated label: the provider\'s words stay', () => {
    const { body } = render(SocialButtons, { props: { providers: ['google'], label: (name: string) => `Log in using ${name}` } });
    expect(words(body)).toEqual(['Continue with Google']);
  });

  it('has the words in every language', () => {
    expect(translator(undefined, 'sv')('social.signInWith', { provider: 'Microsoft' })).toBe('Logga in med Microsoft');
    expect(translator(undefined, 'de')('social.createAccount', { provider: 'Google' })).toBe('Mit Google registrieren');
  });

  it('the sign-in form\'s no-account button says the sign-up words', () => {
    const form = files['./SignInForm.svelte'] as string;
    expect(form).toMatch(/<ProviderButtons providers=\{\[noAccountWith\]\} intent="sign-up" wording="sign-up"/);
    expect(form).not.toMatch(/social\.createAccount/);
  });
});

describe('each provider\'s logo and look', () => {
  const { body } = render(SocialButtons, { props: { providers: ALL } });

  it('every button has its provider\'s logo, not recolourable: images, or the provider\'s own vector with its own colours', () => {
    const logos = [...body.matchAll(/<button[^>]*data-bridge-social-provider="([a-z]+)"[^>]*>([\s\S]*?)<\/button>/g)];
    expect(logos).toHaveLength(6);
    for (const [, provider, inner] of logos) {
      expect(inner, provider).toMatch(/class="bridge-social-logo/);
      expect(inner, provider).not.toMatch(/currentColor/);
    }
    expect(body).toMatch(/fill="#f25022"[\s\S]*fill="#00a4ef"[\s\S]*fill="#7fba00"[\s\S]*fill="#ffb900"/);
  });

  it('GitHub, LinkedIn and Facebook sit on Bridge\'s secondary button; Apple, Google and Microsoft on their own', () => {
    for (const p of ['github', 'linkedin', 'facebook']) expect(body).toMatch(new RegExp(`class="[^"]*bridge-btn-secondary[^"]*"[^>]*data-bridge-social-provider="${p}"`));
    for (const p of ['apple', 'google', 'azure']) expect(body).not.toMatch(new RegExp(`class="[^"]*bridge-btn-secondary[^"]*"[^>]*data-bridge-social-provider="${p}"`));
  });

  it('the providers\' colours are their own values, light and dark, and no theme token but the corner radius', () => {
    const rules = css.slice(css.indexOf("The providers' buttons (TBP-1284)"), css.indexOf('.bridge-backup-code'));
    expect(rules).toMatch(/\.bridge-social-apple \{\s*background: #000;\s*color: #fff;/);
    expect(rules).toMatch(/scheme="dark"\] \.bridge-social-apple \{ background: #fff; color: #000;/);
    expect(rules).toMatch(/\.bridge-social-google \{\s*background: #fff;\s*color: #1f1f1f;\s*border: 1px solid #747775;/);
    expect(rules).toMatch(/scheme="dark"\] \.bridge-social-google \{ background: #131314; color: #e3e3e3; border-color: #8e918f;/);
    expect(rules).toMatch(/\.bridge-social-azure \{\s*background: #fff;\s*color: #5e5e5e;\s*border: 1px solid #8c8c8c;/);
    expect(rules).toMatch(/scheme="dark"\] \.bridge-social-azure \{ background: #2f2f2f; color: #fff;/);
    expect([...rules.matchAll(/var\((--bridge-[a-z-]+)/g)].map((m) => m[1])).toEqual(['--bridge-border-radius']);
  });

  it('is light until the browser says the surface is dark', () => {
    expect(body).toContain('data-bridge-social-scheme="light"');
  });
});

describe('a dark surface', () => {
  it('reads the computed colours', () => {
    expect(parseColour('rgb(30, 28, 42)')).toEqual([30, 28, 42, 1]);
    expect(parseColour('rgba(0, 0, 0, 0)')).toEqual([0, 0, 0, 0]);
    expect(isDarkColour('rgb(30, 28, 42)')).toBe(true);
    expect(isDarkColour('rgb(255, 255, 255)')).toBe(false);
    expect(isDarkColour('rgba(0, 0, 0, 0)')).toBeNull();
    expect(isDarkColour('color(srgb 0.1 0.1 0.12)')).toBe(true);
  });

  type Fake = { parentElement: Fake | null; bg: string; scheme?: string };
  const style = (e: Element) => ({ backgroundColor: (e as unknown as Fake).bg, colorScheme: (e as unknown as Fake).scheme ?? 'normal' }) as CSSStyleDeclaration;
  const at = (chain: Array<{ bg: string; scheme?: string }>): Element => {
    let parent: Fake | null = null;
    for (const node of [...chain].reverse()) parent = { ...node, parentElement: parent };
    return parent as unknown as Element;
  };

  it('is the first background behind the buttons that is not transparent: the card, then the page', () => {
    expect(onDarkSurface(at([{ bg: 'rgba(0, 0, 0, 0)' }, { bg: 'rgb(30, 28, 42)' }, { bg: 'rgb(255, 255, 255)' }]), style)).toBe(true);
    expect(onDarkSurface(at([{ bg: 'rgba(0, 0, 0, 0)' }, { bg: 'rgb(246, 247, 251)' }]), style)).toBe(false);
  });

  it('with no background anywhere, is the page\'s colour scheme', () => {
    expect(onDarkSurface(at([{ bg: 'rgba(0, 0, 0, 0)', scheme: 'dark' }]), style, () => false)).toBe(true);
    expect(onDarkSurface(at([{ bg: 'rgba(0, 0, 0, 0)', scheme: 'light dark' }]), style, () => true)).toBe(true);
    expect(onDarkSurface(at([{ bg: 'rgba(0, 0, 0, 0)', scheme: 'light dark' }]), style, () => false)).toBe(false);
    expect(onDarkSurface(at([{ bg: 'rgba(0, 0, 0, 0)' }]), style, () => true)).toBe(false);
  });
});

describe('the passkey button: FIDO\'s passkey icon (TBP-1284)', () => {
  const icon = files['./PasskeyIcon.svelte'] as string;
  const form = files['./SignInForm.svelte'] as string;

  it('the passkey button shows FIDO\'s mark A, not a drawn key', () => {
    const button = /<button[^>]*data-bridge-passkey-sign-in[^>]*>([\s\S]*?)<\/button>/.exec(form)?.[1] ?? '';
    expect(button).toContain('<PasskeyIcon />');
    expect(button).not.toMatch(/<svg/);
  });

  it('uses FIDO\'s own files, the colour mark for dark text and the reverse mark for light text, never recoloured', () => {
    expect(icon).toMatch(/import markA from '\.\/logos\/fido-passkey-mark-a\.png'/);
    expect(icon).toMatch(/import markAReverse from '\.\/logos\/fido-passkey-mark-a-reverse\.png'/);
    expect(icon).toMatch(/src=\{lightText \? markAReverse : markA\}/);
    expect(icon).not.toMatch(/currentColor|fill=|mask|style=/);
    const rule = css.slice(css.indexOf('.bridge-way-icon.bridge-passkey-icon {'), css.indexOf('.bridge-form-group {'));
    expect(rule).toMatch(/filter: none;/);
    expect(rule).not.toMatch(/var\(--bridge/);
  });

  it('is the colour mark until the browser says the text is light', () => {
    const { body } = render(PasskeyIcon);
    expect(body).toMatch(/data-bridge-passkey-icon="colour"/);
    expect(body).toMatch(/alt=""/);
  });

  it('the credit line is in the README and the NOTICE', () => {
    for (const f of ['../../../../README.md', '../../../../NOTICE']) expect(readFileSync(new URL(f, import.meta.url), 'utf8')).toContain('The passkey icon is a trademark of FIDO Alliance, Inc.');
  });
});
