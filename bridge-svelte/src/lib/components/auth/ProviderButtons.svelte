<!--
  The providers' sign-in buttons, each as its provider's brand rules draw it (TBP-1284; the owner approved the mockup on
  10 Dec 2026). Inside SocialButtons and the sign-in form's "no account yet" button; not exported.

  - Each logo is the provider's own file (provider-logos/SOURCES.md in the repository), drawn as an image or the provider's
    own vector, never recoloured.
  - Apple is black on a light surface and white on a dark one; Google and Microsoft take their light or dark versions.
    GitHub, LinkedIn and Facebook sit on Bridge's secondary button, GitHub's mark black or white for that button.
  - A theme changes the corner radius only: the fills, text colours, fonts and words are the providers'.
  - The words are each provider's own: "Sign in with Microsoft", "Continue with …" for the others, and on the one-click
    button after a sign-in found no account, "Sign up with …" where the provider has that title.
-->
<script lang="ts">
  import { isBridgeError, type SocialProvider, type SocialStartInput } from '@nebulr-group/bridge-auth-core';
  import { getBridge } from '../../core/client.js';
  import { rememberSocialProvider } from '../../core/social-provider.js';
  import type { BridgeMessages } from '../../core/config.js';
  import { errorMessage, translator } from '../../core/i18n.js';
  import { PROVIDER_NAMES, inWebOrder, isDarkColour, onDarkSurface, providerWording } from '../../core/provider-buttons.js';
  import googleG from './logos/google-g.png';
  import appleOnBlack from './logos/apple-logo-white.png';
  import appleOnWhite from './logos/apple-logo-black.png';
  import linkedinBug from './logos/linkedin-in-bug.png';
  import facebookLogo from './logos/facebook-logo.png';

  interface Props {
    providers: readonly SocialProvider[];
    intent?: 'sign-in' | 'sign-up';
    /** The words: each provider's "Continue with …" (or Microsoft's "Sign in with"), or its "Sign up with …". */
    wording?: 'continue' | 'sign-up';
    returnPage?: string;
    signUp?: () => Omit<SocialStartInput, 'intent' | 'returnPage'>;
    disabled?: boolean;
    onError?: (message: string, error: unknown) => void;
    messages?: BridgeMessages;
  }

  let { providers, intent = 'sign-in', wording = 'continue', returnPage = undefined, signUp = undefined, disabled = false, onError, messages }: Props = $props();
  const t = $derived(translator(messages));
  const shown = $derived(inWebOrder(providers));
  let going = $state<SocialProvider | null>(null);
  let root = $state<HTMLElement | undefined>(undefined);
  /** The surface under the buttons is dark: Apple white, Google's and Microsoft's dark versions. Light until the browser says. */
  let dark = $state(false);
  /** GitHub's own button is dark: its white mark. */
  let githubDark = $state(false);

  $effect(() => {
    const at = root;
    if (at === undefined) return;
    const read = () => {
      dark = onDarkSurface(at.parentElement ?? at);
      const github = at.querySelector('[data-bridge-social-provider="github"]');
      githubDark = github !== null ? (isDarkColour(getComputedStyle(github).backgroundColor) ?? dark) : dark;
    };
    read();
    // A theme's CSS may arrive after the first paint, and the person's light or dark setting can change.
    const frame = requestAnimationFrame(read);
    const scheme = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)') : null;
    scheme?.addEventListener?.('change', read);
    return () => {
      cancelAnimationFrame(frame);
      scheme?.removeEventListener?.('change', read);
    };
  });

  async function pageToReturnTo(): Promise<string> {
    const back = new URL(returnPage ?? window.location.href);
    back.hash = '';
    const request = await getBridge().request.current();
    if (request !== null && !back.searchParams.has('request')) back.searchParams.set('request', request);
    return back.toString();
  }

  async function go(provider: SocialProvider) {
    if (going !== null || disabled) return;
    going = provider;
    // Which provider this tab went to, for the page it comes back to (TBP-1064: "<provider> didn't confirm this address").
    rememberSocialProvider(provider);
    try {
      const url = await getBridge().social.start(provider, { intent, returnPage: await pageToReturnTo(), ...(intent === 'sign-up' ? (signUp?.() ?? {}) : {}) });
      window.location.assign(url);
    } catch (error) {
      going = null;
      onError?.(isBridgeError(error) ? errorMessage(error, t, 'error.generic') : t('error.generic'), error);
    }
  }
</script>

{#if shown.length > 0}
  <div class="bridge-social" data-bridge-social data-bridge-social-scheme={dark ? 'dark' : 'light'} bind:this={root}>
    {#each shown as provider (provider)}
      <button
        type="button"
        class="bridge-btn bridge-social-btn bridge-social-{provider}"
        class:bridge-btn-secondary={provider === 'github' || provider === 'linkedin' || provider === 'facebook'}
        data-bridge-social-provider={provider}
        onclick={() => go(provider)}
        disabled={disabled || going !== null}
      >
        {#if provider === 'google'}
          <img class="bridge-social-logo" src={googleG} alt="" width="18" height="18" />
        {:else if provider === 'apple'}
          <img class="bridge-social-logo bridge-social-apple-logo" src={dark ? appleOnWhite : appleOnBlack} alt="" width="14" height="18" />
        {:else if provider === 'azure'}
          <svg class="bridge-social-logo" viewBox="0 0 21 21" width="18" height="18" aria-hidden="true" focusable="false"><rect x="1" y="1" width="9" height="9" fill="#f25022"/><rect x="1" y="11" width="9" height="9" fill="#00a4ef"/><rect x="11" y="1" width="9" height="9" fill="#7fba00"/><rect x="11" y="11" width="9" height="9" fill="#ffb900"/></svg>
        {:else if provider === 'github'}
          <svg class="bridge-social-logo" viewBox="0 0 98 96" width="18" height="18" aria-hidden="true" focusable="false"><path d="M41.4395 69.3848C28.8066 67.8535 19.9062 58.7617 19.9062 46.9902C19.9062 42.2051 21.6289 37.0371 24.5 33.5918C23.2559 30.4336 23.4473 23.7344 24.8828 20.959C28.7109 20.4805 33.8789 22.4902 36.9414 25.2656C40.5781 24.1172 44.4062 23.543 49.0957 23.543C53.7852 23.543 57.6133 24.1172 61.0586 25.1699C64.0254 22.4902 69.2891 20.4805 73.1172 20.959C74.457 23.543 74.6484 30.2422 73.4043 33.4961C76.4668 37.1328 78.0937 42.0137 78.0937 46.9902C78.0937 58.7617 69.1934 67.6621 56.3691 69.2891C59.623 71.3945 61.8242 75.9883 61.8242 81.252L61.8242 91.2051C61.8242 94.0762 64.2168 95.7031 67.0879 94.5547C84.4102 87.9512 98 70.6289 98 49.1914C98 22.1074 75.9883 6.69539e-07 48.9043 4.309e-07C21.8203 1.92261e-07 -1.9479e-07 22.1074 -4.3343e-07 49.1914C-6.20631e-07 70.4375 13.4941 88.0469 31.6777 94.6504C34.2617 95.6074 36.75 93.8848 36.75 91.3008L36.75 83.6445C35.4102 84.2188 33.6875 84.6016 32.1562 84.6016C25.8398 84.6016 22.1074 81.1563 19.4277 74.7441C18.375 72.1602 17.2266 70.6289 15.0254 70.3418C13.877 70.2461 13.4941 69.7676 13.4941 69.1934C13.4941 68.0449 15.4082 67.1836 17.3223 67.1836C20.0977 67.1836 22.4902 68.9063 24.9785 72.4473C26.8926 75.2227 28.9023 76.4668 31.2949 76.4668C33.6875 76.4668 35.2187 75.6055 37.4199 73.4043C39.0469 71.7773 40.291 70.3418 41.4395 69.3848Z" fill={githubDark ? '#fff' : '#000'}/></svg>
        {:else if provider === 'linkedin'}
          <img class="bridge-social-logo" src={linkedinBug} alt="" width="21" height="18" />
        {:else if provider === 'facebook'}
          <img class="bridge-social-logo" src={facebookLogo} alt="" width="18" height="18" />
        {/if}
        <span>{t(providerWording(provider, wording), { provider: PROVIDER_NAMES[provider] })}</span>
      </button>
    {/each}
  </div>
{/if}
