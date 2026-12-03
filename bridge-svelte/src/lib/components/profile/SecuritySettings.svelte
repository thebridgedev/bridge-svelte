<!--
  Security settings, the second part of My profile: two-step verification (the
  ready-made `<SecuritySettings>`, TBP-848/869), one Password section (TBP-1141):
  with no password, "Set a password" by an emailed link; with one, changing it,
  a link for someone who does not know the current one, and removing it where
  they may; and passkeys, when the app offers them (`<PasskeyManager>`).
  Every change wants a recent sign-in: when Bridge says the sign-in is too
  old, the "confirm it is you" dialog asks for it, then the change goes on.
  Changing the password also asks for the current one.

  `extra` is a place for more settings below these. Past "View as" sessions
  will go there once Bridge offers them: coming later, nothing shows yet.
-->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import { onMount } from 'svelte';
  import { getBridge } from '../../core/client.js';
  import type { BridgeMessages } from '../../core/config.js';
  import { errorMessage, translator } from '../../core/i18n.js';
  import PasskeyManager from '../auth/PasskeyManager.svelte';
  import TwoStepAndPassword from '../auth/SecuritySettings.svelte';
  import ChangePassword from '../auth/ChangePassword.svelte';
  import PasswordRemoval from '../auth/PasswordRemoval.svelte';
  import Alert from '../shared/Alert.svelte';
  import Spinner from '../shared/Spinner.svelte';

  interface Props extends HTMLAttributes<HTMLElement> {
    /** The address a password link goes to. */
    email: string;
    /** The language to show in. @default the app's */
    locale?: string | null;
    /** More settings, below the others (past "View as" sessions: coming later). */
    extra?: Snippet;
    onError?: (error: unknown) => void;
    messages?: BridgeMessages;
  }

  let { email, locale = undefined, extra, onError, messages, class: className, ...rest }: Props = $props();

  const t = $derived(translator(messages, locale));
  let methods = $state<readonly string[] | null>(null);
  /** Whether the person has a password (TBP-1075): without one, "Set a password" by an emailed link, not "Change password". Null: not known (an older server), as before. */
  let passwordSet = $state<boolean | null>(null);
  /** Whether it may be removed now, and why not (TBP-862), for the one Password section (TBP-1141). */
  let passwordState = $state<{ set: boolean; removable: boolean; why?: string } | null>(null);
  /** Said once the password was removed here. */
  let removed = $state(false);
  let sending = $state(false);
  let sent = $state(false);
  let failure = $state<string | null>(null);

  onMount(() => {
    getBridge()
      .signIn.options()
      .then(
        (options) => (methods = options.methods),
        () => (methods = []),
      );
    getBridge()
      .passkeys.passwordState()
      .then(
        (state) => {
          passwordSet = state.set;
          passwordState = state;
        },
        () => (passwordSet = null),
      );
  });

  function passwordRemoved() {
    removed = true;
    sent = false;
    passwordSet = false;
    passwordState = passwordState === null ? null : { ...passwordState, set: false, removable: false };
  }

  async function sendPasswordLink() {
    if (sending) return;
    sending = true;
    failure = null;
    try {
      await getBridge().password.forgot(email);
      sent = true;
    } catch (error) {
      failure = errorMessage(error, t);
      onError?.(error);
    } finally {
      sending = false;
    }
  }
</script>

<section class="bridge-profile-section {className ?? ''}" data-bridge-profile-security {...rest}>
  <h4 class="bridge-profile-section-title">{t('profile.security')}</h4>
  {#if methods === null}
    <Spinner size={16} />
  {:else}
    <div class="bridge-profile-setting" data-bridge-profile-two-step>
      <h5>{t('security.heading')}</h5>
      <TwoStepAndPassword heading={null} showPassword={false} {messages} {onError} />
    </div>
    {#if methods.includes('password') && passwordSet === false}
      <div class="bridge-profile-setting" data-bridge-profile-password="none">
        <h5>{t('password.rowHeading')}</h5>
        {#if removed && !sent}<Alert variant="success" data-bridge-password-removed>{t('password.removed')}</Alert>{/if}
        {#if sent}
          <Alert variant="success" data-bridge-profile-password-sent>{t('profile.password.setSent', { email })}</Alert>
        {:else}
          <p class="bridge-profile-hint">{t('profile.password.noneText')}</p>
          <button type="button" class="bridge-btn bridge-btn-secondary" data-bridge-profile-password-set onclick={sendPasswordLink} disabled={sending}>
            {#if sending}<Spinner size={16} />{/if} {t('profile.password.set')}
          </button>
        {/if}
        {#if failure}<Alert variant="error">{failure}</Alert>{/if}
      </div>
    {:else if methods.includes('password')}
      <div class="bridge-profile-setting" data-bridge-profile-password>
        <h5>{t('password.rowHeading')}</h5>
        <ChangePassword heading={null} {messages} {onError} />
        {#if failure}<Alert variant="error">{failure}</Alert>{/if}
        {#if sent}
          <Alert variant="success" data-bridge-profile-password-sent>{t('profile.password.sent', { email })}</Alert>
        {:else}
          <p class="bridge-profile-hint">{t('profile.password.forgot')}</p>
          <button type="button" class="bridge-btn bridge-btn-secondary" data-bridge-profile-password-send onclick={sendPasswordLink} disabled={sending}>
            {#if sending}<Spinner size={16} />{/if} {t('profile.password.send')}
          </button>
        {/if}
        {#if passwordState?.set}
          <PasswordRemoval password={passwordState} brief textClass="bridge-profile-hint" {messages} {locale} {onError} onRemoved={passwordRemoved} />
        {/if}
      </div>
    {/if}
    {#if methods.includes('passkeys')}
      <div class="bridge-profile-setting" data-bridge-passkeys-setting>
        <PasskeyManager showPassword={false} {locale} {messages} {onError} />
      </div>
    {/if}
  {/if}
  {@render extra?.()}
</section>
