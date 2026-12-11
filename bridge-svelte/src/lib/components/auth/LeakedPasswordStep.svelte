<!--
  The password the person signed in with appeared in a public data leak.

  On Warn they are signed in already: they can change it now (Bridge emails a
  link to set a new one) or go on with "Not now". On Refuse no session was
  made: the only way on is a new password, through the same link. On an app
  set to codes (TBP-70) the email holds a code instead: it is typed here, then
  the new password is chosen here, as on Forgot password. The
  password itself never leaves Bridge; only a short piece of its hash is
  checked against the leak list.
-->
<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements';
  import type { EmailCodeStep, PasswordResetToken } from '@nebulr-group/bridge-auth-core';
  import { getBridge } from '../../core/client.js';
  import type { BridgeMessages } from '../../core/config.js';
  import { errorMessage, translator } from '../../core/i18n.js';
  import AuthFormWrapper from '../shared/AuthFormWrapper.svelte';
  import Alert from '../shared/Alert.svelte';
  import Spinner from '../shared/Spinner.svelte';
  import EmailCodeScreen from './EmailCodeScreen.svelte';
  import SetPassword from './SetPassword.svelte';

  interface Props extends HTMLAttributes<HTMLDivElement> {
    /** The address the person signed in with: the link goes there. */
    email: string;
    /** `warn`: signed in, may skip. `refuse`: not signed in, must set a new password. */
    mode: 'warn' | 'refuse';
    /** On Warn: go on without changing it. */
    onNotNow?: () => void;
    /** On an app set to codes: where "Sign in" goes once the new password is set. */
    loginHref?: string;
    messages?: BridgeMessages;
  }

  let { email, mode, onNotNow, loginHref = undefined, messages, class: className, style, ...rest }: Props = $props();
  const t = $derived(translator(messages));

  let sending = $state(false);
  let sent = $state(false);
  let failure = $state<string | null>(null);
  /** On an app set to codes: the code screen, then the token to choose the new password with. */
  let codeStep = $state<EmailCodeStep<PasswordResetToken> | null>(null);
  let resetToken = $state<string | null>(null);

  async function sendLink() {
    if (sending) return;
    sending = true;
    failure = null;
    try {
      const step = await getBridge().password.forgot(email);
      if (step !== undefined) codeStep = step;
      else sent = true;
    } catch (error) {
      failure = errorMessage(error, t, 'forgot.error.send');
    } finally {
      sending = false;
    }
  }
</script>

{#if resetToken !== null}
  <SetPassword token={resetToken} heading={t('forgot.chooseHeading')} doneHeading={t('forgot.changedHeading')} doneDescription={t('forgot.changedSignIn')} {loginHref} class={className} {style} {messages} data-bridge-sign-in-step="leaked-password" data-leaked-mode={mode} data-bridge-leaked-choose />
{:else if codeStep !== null}
  <EmailCodeScreen
    email={codeStep.email}
    resendIn={codeStep.resendIn}
    verify={async (code) => {
      if (codeStep === null) return;
      resetToken = (await codeStep.verify(code)).token;
    }}
    resend={async () => {
      if (codeStep === null) return 60;
      codeStep = await codeStep.resend();
      return codeStep.resendIn;
    }}
    onBack={() => (codeStep = null)}
    class={className}
    {style}
    {messages}
    data-bridge-sign-in-step="leaked-password"
    data-leaked-mode={mode}
    data-bridge-leaked-code
  />
{:else}
<AuthFormWrapper heading={t('login.leaked.heading')} class={className} {style} data-bridge-sign-in-step="leaked-password" data-leaked-mode={mode} {...rest}>
  <Alert variant={mode === 'refuse' ? 'error' : 'info'}>{t(mode === 'refuse' ? 'login.leaked.refuse' : 'login.leaked.warn')}</Alert>
  {#if failure}<Alert variant="error">{failure}</Alert>{/if}
  {#if sent}
    <Alert variant="success" data-bridge-leaked-sent>{t('login.leaked.sent', { email })}</Alert>
  {:else}
    <button type="button" class="bridge-btn bridge-btn-primary" data-bridge-leaked-change onclick={sendLink} disabled={sending}>
      {#if sending}<Spinner size={16} />{/if}
      {t('login.leaked.change')}
    </button>
  {/if}
  {#if mode === 'warn'}
    <div class="bridge-forgot-row">
      <button type="button" class="bridge-link" data-bridge-leaked-not-now onclick={() => onNotNow?.()}>{sent ? t('invite.continue') : t('login.leaked.notNow')}</button>
    </div>
  {/if}
</AuthFormWrapper>
{/if}
