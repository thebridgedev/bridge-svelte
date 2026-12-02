// Which social provider this tab went to (TBP-1064), for the page it comes back to: a provider that did not confirm the
// address is named on the code screen ("Microsoft didn't confirm this address, so we'll check it once"). Per tab, and only
// a name: nothing of the sign-in itself is kept here.
const KEY = 'bridge:social-provider';

/** Notes the provider the tab is about to go to. Storage refused: nothing kept, and the page says it without the name. */
export function rememberSocialProvider(provider: string): void {
  try {
    sessionStorage.setItem(KEY, provider);
  } catch {
    // Storage refused.
  }
}

/** The provider the tab went to, once: taken and cleared. Null when none was noted, or outside a browser. */
export function takeSocialProvider(): string | null {
  try {
    const provider = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    return provider !== null && /^[a-z]{2,20}$/.test(provider) ? provider : null;
  } catch {
    return null;
  }
}
