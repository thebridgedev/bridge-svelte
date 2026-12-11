<!--
  Sets a new password from a reset link. It signs nobody in and ends every
  session of the account, so the page goes on to sign-in. A password from a
  public data leak is refused, or on Warn taken once the person confirms;
  a meter shows how strong the new one is.
-->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import { onMount } from 'svelte';
  import { isBridgeError } from '@nebulr-group/bridge-auth-core';
  import { getBridge, peekConfig } from '../../core/client.js';
  import type { BridgeMessages } from '../../core/config.js';
  import { errorMessage, translator } from '../../core/i18n.js';
  import AuthFormWrapper from '../shared/AuthFormWrapper.svelte';
  import Alert from '../shared/Alert.svelte';
  import Spinner from '../shared/Spinner.svelte';
  import PasswordInput from '../shared/PasswordInput.svelte';
  import PasswordStrength from '../shared/PasswordStrength.svelte';
  import PasswordHint from '../shared/PasswordHint.svelte';
  import FieldError from '../shared/FieldError.svelte';
  import type { PasswordRules } from '@nebulr-group/bridge-auth-core';
  import { passwordHintOf } from '../../core/password-hint.js';
  import { FieldChecks } from '../../core/field-checks.svelte.js';
  import { fieldValue } from '../../core/form-check.js';
  import { takeEmailLink } from './email-link.js';
  import { previewLink } from '../../core/link-preview.js';
  import LinkGone from './LinkGone.svelte';
  import NoReferrer from '../shared/NoReferrer.svelte';

  interface Props extends HTMLAttributes<HTMLDivElement> {
    /** The reset link's token. @default read from the page's address */
    token?: string;
    heading?: string | null;
    headingSnippet?: Snippet;
    loginHref?: string;
    /** The heading and line once the password is set. @default "Password set" and "Your password is set. Sign in with your new password." */
    doneHeading?: string;
    doneDescription?: string;
    onDone?: () => void;
    /**
     * Whether the password strength meter shows under the new password (TBP-1086). Default true; the app's own setting
     * (Bridge's `passwordStrength`, sent as `password.strengthMeter`) can hide it too. Leave it out with `false`, or place the
     * PasswordStrength component yourself.
     */
    passwordStrength?: boolean;
    messages?: BridgeMessages;
  }

  let { token = undefined, heading = undefined, headingSnippet, loginHref = undefined, doneHeading = undefined, doneDescription = undefined, onDone, passwordStrength = true, messages, class: className, style, ...rest }: Props = $props();

  const t = $derived(translator(messages));
  const authBase = peekConfig()?.authBase ?? '/auth';

  let linkToken = $state<string | null>(null);
  let checked = $state(false);
  let password = $state('');
  let confirm = $state('');
  let rules = $state<PasswordRules | null>(null);
  /** The app's minimum password length, for the new-password hint (TBP-1042). */
  const minLength = $derived(rules?.minLength ?? 8);
  let loading = $state(false);
  let done = $state(false);
  /** What the reset handed back to add one passkey on this browser (TBP-536), and how that went. */
  let afterReset = $state<{ readonly pass: string; readonly verifier: string } | null>(null);
  let passkey = $state<'offer' | 'working' | 'made' | 'failed' | null>(null);
  let failure = $state<string | null>(null);
  /** The password Bridge said is in a public leak, on Warn: the person may use it anyway. */
  let leakedFor = $state<string | null>(null);
  /** The link was used already or has expired: told on opening, before a new password is typed for nothing. */
  let gone = $state<'used' | 'expired' | null>(null);

  onMount(() => {
    linkToken = token ?? takeEmailLink('reset-password');
    checked = true;
    // The page's one button is the only thing that uses the link: looking at it first spends nothing.
    if (linkToken !== null) void previewLink(linkToken).then((state) => (gone = state === 'open' ? null : state));
    getBridge()
      .signIn.options()
      .then((found) => (rules = found.password ?? null))
      .catch(() => undefined);
  });

  /** One passkey on this browser, with what the reset handed back; signs nobody in. Never stops the way to sign-in. */
  async function addPasskey() {
    if (afterReset === null) return;
    passkey = 'working';
    try {
      await getBridge().passkeys.addAfterReset(afterReset);
      passkey = 'made';
    } catch {
      passkey = 'failed';
    }
    afterReset = null;
  }

  // TBP-1085: each field's own message under it, never the browser's bubble; the button is never greyed out waiting for one.
  const checks = new FieldChecks();
  const passwordProblem = $derived(checks.of('password', password));
  const confirmProblem = $derived(checks.of('confirm', confirm));

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (loading || !checked) return;
    const form = event.currentTarget as HTMLFormElement;
    password = fieldValue(form, 'password') ?? password;
    confirm = fieldValue(form, 'confirm') ?? confirm;
    const hint = passwordHintOf(rules, password);
    const found = {
      password: !password ? t('form.newPasswordMissing') : hint !== null && hint.kind === 'fix' ? t(hint.key, hint.vars) : undefined,
      confirm: !confirm ? t('form.confirmMissing') : password && confirm !== password ? t('forgot.error.mismatch') : undefined,
    };
    if (!checks.check(form, found, { password, confirm })) return;
    await send(false);
  }

  async function send(acceptLeaked: boolean) {
    if (loading || linkToken === null) return;
    failure = null;
    loading = true;
    try {
      const answered = await getBridge().password.set(linkToken, password, acceptLeaked ? { acceptLeaked: true } : {});
      afterReset = answered?.afterReset ?? null;
      passkey = afterReset !== null && getBridge().passkeys.supported !== undefined && (await getBridge().passkeys.supported()) ? 'offer' : null;
      done = true;
      onDone?.();
    } catch (error) {
      leakedFor = isBridgeError(error, 'password-leaked') && error.leakedPasswords === 'warn' && !acceptLeaked ? password : null;
      // Bridge's answer about the password (its rules, a leaked password): under the password field (TBP-1085).
      if (isBridgeError(error, 'password-leaked') || (isBridgeError(error) && error.code === 'password_rules')) checks.add('password', errorMessage(error, t, 'forgot.error.update'), password);
      else failure = errorMessage(error, t, 'forgot.error.update');
    } finally {
      loading = false;
    }
  }
</script>

<NoReferrer />
{#if gone !== null}
  <LinkGone heading={t('forgot.headingSet')} {headingSnippet} state={gone} href={`${authBase}/forgot-password`} {messages} class={className} {style} data-bridge-set-password={gone} {...rest} />
{:else if done && passkey === 'offer' && afterReset !== null}
  <AuthFormWrapper heading={t('forgot.successHeading')} description={t('passkey.afterReset')} class={className} {style} data-bridge-set-password="passkey-offer" {...rest}>
    <button type="button" class="bridge-btn bridge-btn-primary" data-bridge-passkey-offer-create onclick={addPasskey}>{t('passkey.create')}</button>
    <div class="bridge-form-footer">
      <button type="button" class="bridge-link" data-bridge-passkey-offer-later onclick={() => (passkey = null)}>{t('passkey.offerLater')}</button>
    </div>
  </AuthFormWrapper>
{:else if done}
  <AuthFormWrapper heading={doneHeading ?? t('forgot.successHeading')} description={doneDescription ?? t('forgot.setDone')} class={className} {style} data-bridge-set-password="done" {...rest}>
    {#if passkey === 'made'}<Alert variant="success">{t('passkey.offerDone')}</Alert>{/if}
    {#if passkey === 'failed'}<Alert variant="info">{t('passkey.offerFailed')}</Alert>{/if}
    <a href={loginHref ?? `${authBase}/sign-in`} class="bridge-btn bridge-btn-primary">{t('login.submit')}</a>
  </AuthFormWrapper>
{:else if checked && linkToken === null}
  <AuthFormWrapper heading={t('forgot.headingSet')} class={className} {style} data-bridge-set-password="missing" {...rest}>
    <Alert variant="error">{t('verify.missingLink')}</Alert>
    <div class="bridge-form-footer">
      <a href={`${authBase}/forgot-password`} class="bridge-link">{t('login.forgotPassword')}</a>
    </div>
  </AuthFormWrapper>
{:else}
  <AuthFormWrapper heading={heading === undefined ? t('forgot.headingSet') : heading} {headingSnippet} class={className} {style} data-bridge-set-password="form" {...rest}>
    {#if failure}<Alert variant="error">{failure}</Alert>{/if}
    <form novalidate onsubmit={submit}>
      <div class="bridge-form-group">
        <label for="set-password">{t('field.newPassword')}</label>
        <PasswordInput
          id="set-password"
          name="password"
          autocomplete="new-password"
          placeholder={t('rules.minLength', { count: minLength })}
          required
          bind:value={password}
          disabled={loading || !checked}
          aria-describedby="set-password-rules"
          aria-invalid={passwordProblem ? 'true' : undefined}
          showLabel={t('action.showPassword')}
          hideLabel={t('action.hidePassword')}
        />
        <PasswordHint id="set-password-rules" {rules} {password} problem={passwordProblem} {t} />
        {#if passwordStrength && rules?.strengthMeter !== false}<PasswordStrength {password} rules={rules ?? undefined} {t} />{/if}
        {#if leakedFor !== null && leakedFor === password}
          <button type="button" class="bridge-btn bridge-btn-secondary bridge-leaked-confirm" data-bridge-leaked-use-anyway onclick={() => void send(true)} disabled={loading}>
            {t('password.leaked.useAnyway')}
          </button>
        {/if}
      </div>
      <div class="bridge-form-group">
        <label for="set-password-confirm">{t('field.confirmPassword')}</label>
        <PasswordInput
          id="set-password-confirm"
          name="confirm"
          autocomplete="new-password"
          placeholder={t('placeholder.confirmPassword')}
          required
          bind:value={confirm}
          disabled={loading || !checked}
          aria-invalid={confirmProblem ? 'true' : undefined}
          aria-describedby={confirmProblem ? 'set-password-confirm-problem' : undefined}
          showLabel={t('action.showPassword')}
          hideLabel={t('action.hidePassword')}
        />
        <FieldError id="set-password-confirm-problem" field="confirm" message={confirmProblem} />
      </div>
      <button type="submit" class="bridge-btn bridge-btn-primary" disabled={loading || !checked}>
        {#if loading}<Spinner size={16} />{:else}{t('forgot.setSubmit')}{/if}
      </button>
    </form>
    <div class="bridge-form-footer">
      <a href={loginHref ?? `${authBase}/sign-in`} class="bridge-link">{t('action.backToSignIn')}</a>
    </div>
  </AuthFormWrapper>
{/if}
