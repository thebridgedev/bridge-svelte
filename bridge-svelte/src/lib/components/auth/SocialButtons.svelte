<!--
  "Continue with Google" and the other social providers the app offers (its
  sign-in options' `social`), each with its provider's logo, colours and words
  (TBP-1284). A click sends the browser to the provider; its answer comes back
  to the sign-in page (`returnPage`), where SignInForm finishes it in this
  browser. On the sign-up form, `intent="sign-up"` makes an account for an
  address that has none, with the form's plan and attribution.
-->
<script module lang="ts">
  /** One warning per page for the deprecated `label`. */
  let warned = false;
</script>

<script lang="ts">
  import type { SocialProvider, SocialStartInput } from '@nebulr-group/bridge-auth-core';
  import type { BridgeMessages } from '../../core/config.js';
  import ProviderButtons from './ProviderButtons.svelte';

  interface Props {
    /** The providers to show: the app's sign-in options' `social`. Shown in the web's order: Google, Apple, Microsoft, GitHub, LinkedIn, Facebook. */
    providers: readonly SocialProvider[];
    intent?: 'sign-in' | 'sign-up';
    /** The page the provider's answer comes back to. @default this page */
    returnPage?: string;
    /** For a sign-up: what the sign-up form would send, read at the click. */
    signUp?: () => Omit<SocialStartInput, 'intent' | 'returnPage'>;
    disabled?: boolean;
    onError?: (message: string, error: unknown) => void;
    /**
     * @deprecated since 1.0.0-alpha.39 (TBP-1284): each provider's button says the words its provider allows ("Continue
     * with Google", "Sign in with Microsoft"), so this is no longer read. Change the words through `messages`
     * (`social.continueWith`, `social.signInWith`) for another language.
     */
    label?: (name: string) => string;
    messages?: BridgeMessages;
  }

  let { providers, intent = 'sign-in', returnPage = undefined, signUp = undefined, disabled = false, onError, label = undefined, messages }: Props = $props();

  $effect(() => {
    if (label !== undefined && !warned) {
      warned = true;
      console.warn('[bridge] SocialButtons: `label` is deprecated and no longer read: each provider\'s button says the words its provider allows (TBP-1284).');
    }
  });
</script>

<ProviderButtons {providers} {intent} {returnPage} {signUp} {disabled} {onError} {messages} />
