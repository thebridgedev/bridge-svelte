<!--
  Asks for a reset link. Bridge answers the same whether or not the address
  has an account, so the page always says the email is on its way.
  On an app set to codes it asks for a code instead: the code screen, then
  "Choose a new password" with the app's checklist, then "Password changed"
  with a way to sign in. A code reset never signs anyone in.
-->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import { onMount } from 'svelte';
  import { emailConfirmationOf, type EmailCodeStep, type PasswordResetToken, type SignInOptions } from '@nebulr-group/bridge-auth-core';
  import { takeCarriedEmail } from '../../core/carry.js';
  import { getBridge, peekConfig } from '../../core/client.js';
  import type { BridgeMessages } from '../../core/config.js';
  import { errorMessage, translator } from '../../core/i18n.js';
  import AuthFormWrapper from '../shared/AuthFormWrapper.svelte';
  import Alert from '../shared/Alert.svelte';
  import Spinner from '../shared/Spinner.svelte';
  import FieldError from '../shared/FieldError.svelte';
  import { FieldChecks } from '../../core/field-checks.svelte.js';
  import { fieldValue, looksLikeEmail } from '../../core/form-check.js';
  import EmailCodeScreen from './EmailCodeScreen.svelte';
  import SetPassword from './SetPassword.svelte';

  interface Props extends HTMLAttributes<HTMLDivElement> {
    heading?: string | null;
    headingSnippet?: Snippet;
    description?: string | null;
    loginHref?: string;
    onSent?: (email: string) => void;
    /** On an app set to codes: called once the new password is set. */
    onDone?: () => void;
    messages?: BridgeMessages;
    /**
     * Draws the form for these sign-in options (as `signIn.options()` answers them) and asks Bridge for nothing: no
     * options, no passkey wait, no provider return. A picture of the form, such as a dashboard's preview of the sign-in
     * page; put it where nobody can use it (`inert`). @default none: the form asks Bridge for the app's options
     */
    preview?: SignInOptions;
  }

  let { heading = undefined, headingSnippet, description = undefined, loginHref = undefined, onSent, onDone, messages, preview = undefined, class: className, style, ...rest }: Props = $props();

  const t = $derived(translator(messages));
  const authBase = peekConfig()?.authBase ?? '/auth';

  // The address typed on the sign-in screen, when the person came from there: shown, and still theirs to change.
  let email = $state(preview === undefined ? takeCarriedEmail() : '');
  let loading = $state(false);
  let sent = $state(false);
  let failure = $state<string | null>(null);
  /** On an app set to codes: the code screen, then the token to choose a new password with. */
  let codes = $state(false);
  /** An app whose people sign in with a username: asked for it here too; the code still goes to the email. */
  let byUsername = $state(false);
  /** Until the app's options are read (or could not be): the form is not drawn with a guessed button ("Send reset link" on an app
      set to codes) for a moment (TBP-1083). A preview has its options from the start. */
  let optionsPending = $state(preview === undefined);
  let codeStep = $state<EmailCodeStep<PasswordResetToken> | null>(null);
  let resetToken = $state<string | null>(null);

  onMount(() => {
    // A preview (TBP-1083): the given options, and nothing asked.
    if (preview !== undefined) {
      codes = emailConfirmationOf(preview) === 'code';
      byUsername = preview.signInWith === 'username';
      return;
    }
    getBridge()
      .signIn.options()
      .then((found) => {
        codes = emailConfirmationOf(found) === 'code';
        byUsername = found.signInWith === 'username';
      })
      .catch(() => undefined)
      .finally(() => (optionsPending = false));
  });

  const checks = new FieldChecks();
  const emailProblem = $derived(checks.of('email', email));

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (loading) return;
    // Our own check, under the field (TBP-1085): what the field holds now, also when the browser filled it in (TBP-1103).
    const form = event.currentTarget as HTMLFormElement;
    email = fieldValue(form, 'email') ?? email;
    const missing = !email.trim() ? t(byUsername ? 'form.usernameMissing' : 'form.emailMissing') : !byUsername && !looksLikeEmail(email) ? t('profile.email.invalid') : undefined;
    if (!checks.check(form, { email: missing }, { email })) return;
    failure = null;
    loading = true;
    try {
      const step = await getBridge().password.forgot(email.trim(), { username: byUsername });
      if (step !== undefined) codeStep = step;
      else sent = true;
      onSent?.(email.trim());
    } catch (error) {
      failure = errorMessage(error, t, 'forgot.error.send');
    } finally {
      loading = false;
    }
  }
</script>

{#if resetToken !== null}
  <SetPassword token={resetToken} heading={t('forgot.chooseHeading')} doneHeading={t('forgot.changedHeading')} doneDescription={t('forgot.changedSignIn')} {loginHref} {onDone} class={className} {style} {messages} data-bridge-forgot-password="choose" />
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
    data-bridge-forgot-password="code"
  />
{:else if optionsPending}
  <AuthFormWrapper heading={heading === undefined ? t('forgot.headingRequest') : heading} {headingSnippet} class={className} {style} data-bridge-forgot-password="loading" {...rest}>
    <div class="bridge-auth-settling" data-bridge-auth-settling role="status"><Spinner size={24} /></div>
  </AuthFormWrapper>
{:else}
<AuthFormWrapper
  heading={sent ? null : heading === undefined ? t('forgot.headingRequest') : heading}
  headingSnippet={sent ? undefined : headingSnippet}
  description={sent ? null : description === undefined ? (codes ? t('forgot.codeDescription') : t('forgot.description')) : description}
  class={className}
  {style}
  data-bridge-forgot-password={sent ? 'sent' : 'form'}
  {...rest}
>
  {#if failure}<Alert variant="error">{failure}</Alert>{/if}
  {#if sent}
    <Alert variant="success">{t('forgot.emailSent')}</Alert>
  {:else}
    <form novalidate onsubmit={submit}>
      <div class="bridge-form-group">
        {#if byUsername}
          <label for="forgot-email">{t('field.username')}</label>
          <input id="forgot-email" name="email" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" required bind:value={email} disabled={loading} aria-invalid={emailProblem ? 'true' : undefined} aria-describedby={emailProblem ? 'forgot-email-problem' : undefined} data-bridge-forgot-username />
        {:else}
          <label for="forgot-email">{t('field.email')}</label>
          <input id="forgot-email" name="email" type="email" autocomplete="email" placeholder={t('placeholder.email')} required bind:value={email} disabled={loading} aria-invalid={emailProblem ? 'true' : undefined} aria-describedby={emailProblem ? 'forgot-email-problem' : undefined} />
        {/if}
        <FieldError id="forgot-email-problem" field="email" message={emailProblem} />
      </div>
      <button type="submit" class="bridge-btn bridge-btn-primary" disabled={loading}>
        {#if loading}<Spinner size={16} />{:else}{codes ? t('forgot.sendCode') : t('forgot.submit')}{/if}
      </button>
    </form>
  {/if}
  <div class="bridge-form-footer">
    <a href={loginHref ?? `${authBase}/sign-in`} class="bridge-link">{t('action.backToSignIn')}</a>
  </div>
</AuthFormWrapper>
{/if}
