// The providers' sign-in buttons as each provider's brand rules draw them (TBP-1284, mockup approved by the owner 10 Dec
// 2026): their order on the web, the words each provider allows, and whether the button sits on a dark surface (Apple turns
// white there, Google and Microsoft take their dark versions, GitHub's mark turns white).
import type { SocialProvider } from '@nebulr-group/bridge-auth-core';
import type { PluginMessageKey } from './messages.js';

/** The order on the web: Google, then Apple, then the others. Apple is never further down than the other big providers. */
export const WEB_PROVIDER_ORDER: readonly SocialProvider[] = ['google', 'apple', 'azure', 'github', 'linkedin', 'facebook'];

/** The providers' names, as their own sign-in buttons say them. */
export const PROVIDER_NAMES: Readonly<Record<SocialProvider, string>> = { google: 'Google', linkedin: 'LinkedIn', facebook: 'Facebook', github: 'GitHub', azure: 'Microsoft', apple: 'Apple' };

/** The app's providers in the web's order. A provider this version does not know keeps its place after the known ones. */
export function inWebOrder(providers: readonly SocialProvider[]): SocialProvider[] {
  const rank = (p: SocialProvider) => {
    const at = WEB_PROVIDER_ORDER.indexOf(p);
    return at === -1 ? WEB_PROVIDER_ORDER.length : at;
  };
  return [...new Set(providers)].sort((a, b) => rank(a) - rank(b));
}

/**
 * The words on a provider's button, as the provider allows them: "Sign in with Microsoft" (Microsoft's only title), and
 * "Continue with …" for the others. The one-click button after a sign-in found no account (`sign-up`) says "Sign up with …"
 * where the provider has that title (Apple, Google; GitHub and LinkedIn set none), and Facebook's and Microsoft's own title
 * otherwise. Never "Create an account with …", which no provider allows.
 */
export function providerWording(provider: SocialProvider, wording: 'continue' | 'sign-up'): PluginMessageKey {
  if (provider === 'azure') return 'social.signInWith';
  if (wording === 'sign-up' && provider !== 'facebook') return 'social.createAccount';
  return 'social.continueWith';
}

/** A CSS colour's red, green, blue and alpha, from what the browser computes (`rgb(…)` / `rgba(…)` / `color(srgb …)`). */
export function parseColour(value: string): readonly [number, number, number, number] | null {
  const rgb = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i.exec(value.trim());
  if (rgb !== null) {
    const a = rgb[4] === undefined ? 1 : rgb[4].endsWith('%') ? Number(rgb[4].slice(0, -1)) / 100 : Number(rgb[4]);
    return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), a];
  }
  const srgb = /^color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+%?))?\s*\)$/i.exec(value.trim());
  if (srgb !== null) {
    const a = srgb[4] === undefined ? 1 : srgb[4].endsWith('%') ? Number(srgb[4].slice(0, -1)) / 100 : Number(srgb[4]);
    return [Number(srgb[1]) * 255, Number(srgb[2]) * 255, Number(srgb[3]) * 255, a];
  }
  return null;
}

/** A colour is dark when its relative luminance (WCAG) is under 0.4: white text reads better on it than black. */
export function isDarkColour(value: string): boolean | null {
  const c = parseColour(value);
  if (c === null || c[3] === 0) return null;
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]) < 0.4;
}

/**
 * Whether the surface an element sits on is dark: the first background behind it that is not transparent (the card, the
 * page), else the page's colour scheme. Read in the browser only.
 */
export function onDarkSurface(element: Element, style: (e: Element) => CSSStyleDeclaration = (e) => getComputedStyle(e), prefersDark: () => boolean = defaultPrefersDark): boolean {
  for (let at: Element | null = element; at !== null; at = at.parentElement) {
    const dark = isDarkColour(style(at).backgroundColor);
    if (dark !== null) return dark;
  }
  const scheme = style(element).colorScheme ?? '';
  if (/\bdark\b/.test(scheme) && !/\blight\b/.test(scheme)) return true;
  if (/\bdark\b/.test(scheme)) return prefersDark();
  return false;
}

function defaultPrefersDark(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches;
}
