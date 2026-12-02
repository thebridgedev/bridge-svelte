<!--
  Changing the signed-in person's password: the current one, the new one against the app's checklist, and Bridge's
  answer: a wrong current password, a password used recently ("You've used this password recently"), or done. The
  person's other devices are signed out; this one stays signed in.
-->
<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements';
  import { onMount } from 'svelte';
  import { isBridgeError, type PasswordRules } from '@nebulr-group/bridge-auth-core';
  import { getBridge } from '../../core/client.js';
  import type { BridgeMessages } from '../../core/config.js';
  import { errorMessage, translator } from '../../core/i18n.js';
  import { passwordHintOf } from '../../core/password-hint.js';
  import { FieldChecks } from '../../core/field-checks.svelte.js';
  import { fieldValue } from '../../core/form-check.js';
  import { withRecheck } from '../../core/recheck.js';
  import { session } from '../../core/stores.js';
  import Alert from '../shared/Alert.svelte';
  import Spinner from '../shared/Spinner.svelte';
  import PasswordInput from '../shared/PasswordInput.svelte';
  import PasswordHint from '../shared/PasswordHint.svelte';
  import FieldError from '../shared/FieldError.svelte';

  interface Props extends HTMLAttributes<HTMLDivElement> {
    /** Heading above the form. @default "Change password"; `null` for none */
    heading?: string | null;
    onChange?: () => void;
    onError?: (error: unknown) => void;
    messages?: BridgeMessages;
  }

  let { heading = undefined, onChange, onError, messages, class: className, ...rest }: Props = $props();
  const t = $derived(translator(messages));

  let current = $state('');
  let password = $state('');
  let rules = $state<PasswordRules | null>(null);
  let loading = $state(false);
  let failure = $state<string | null>(null);
  let done = $state(false);
  const email = $derived($session.status === 'signed-in' ? $session.user.email : null);
  // TBP-1085: each field's own message under it, never the browser's bubble; the button is never greyed out waiting for one.
  const checks = new FieldChecks();
  const currentProblem = $derived(checks.of('current', current));
  const passwordProblem = $derived(checks.of('password', password));

  onMount(() => {
    getBridge()
      .signIn.options()
      .then((found) => (rules = found.password ?? null))
      .catch(() => undefined);
  });

  /** A refused change, in the person's words. */
  function changeError(error: unknown): string {
    if (isBridgeError(error) && error.code === 'wrong_password') return t('password.wrongCurrent');
    if (isBridgeError(error) && error.code === 'password_rules' && error.failed?.includes('history')) return t('password.history');
    return errorMessage(error, t, 'error.generic');
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (loading) return;
    const form = event.currentTarget as HTMLFormElement;
    current = fieldValue(form, 'current') ?? current;
    password = fieldValue(form, 'password') ?? password;
    const hint = passwordHintOf(rules, password, email);
    const found = {
      current: current ? undefined : t('form.currentPasswordMissing'),
      password: !password ? t('form.newPasswordMissing') : hint !== null && hint.kind === 'fix' ? t(hint.key, hint.vars) : undefined,
    };
    if (!checks.check(form, found, { current, password })) return;
    failure = null;
    done = false;
    loading = true;
    try {
      await withRecheck(() => getBridge().password.change({ current, password }));
      current = '';
      password = '';
      done = true;
      onChange?.();
    } catch (error) {
      // The current password, the app's rules or a leaked password: said under that field (TBP-1085); the rest at the top.
      if (isBridgeError(error, 'cancelled')) failure = null;
      else if (isBridgeError(error) && error.code === 'wrong_password') checks.add('current', changeError(error), current);
      else if (isBridgeError(error, 'password-leaked') || (isBridgeError(error) && error.code === 'password_rules')) checks.add('password', changeError(error), password);
      else failure = changeError(error);
      onError?.(error);
    } finally {
      loading = false;
    }
  }
</script>

<div class="bridge-change-password {className ?? ''}" data-bridge-change-password {...rest}>
  {#if heading !== null}<h3>{heading ?? t('password.changeHeading')}</h3>{/if}
  {#if done}<Alert variant="success" data-bridge-password-changed>{t('password.changed')}</Alert>{/if}
  {#if failure}<Alert variant="error" data-bridge-password-change-error>{failure}</Alert>{/if}
  <form novalidate onsubmit={submit}>
    <div class="bridge-form-group">
      <label for="change-password-current">{t('field.currentPassword')}</label>
      <PasswordInput id="change-password-current" name="current" autocomplete="current-password" required bind:value={current} disabled={loading} aria-invalid={currentProblem ? 'true' : undefined} aria-describedby={currentProblem ? 'change-password-current-problem' : undefined} showLabel={t('action.showPassword')} hideLabel={t('action.hidePassword')} />
      <FieldError id="change-password-current-problem" field="current" message={currentProblem} data-bridge-password-change-error />
    </div>
    <div class="bridge-form-group">
      <label for="change-password-new">{t('field.newPassword')}</label>
      <PasswordInput id="change-password-new" name="password" autocomplete="new-password" required bind:value={password} disabled={loading} aria-describedby="change-password-rules" aria-invalid={passwordProblem ? 'true' : undefined} showLabel={t('action.showPassword')} hideLabel={t('action.hidePassword')} />
      <PasswordHint id="change-password-rules" {rules} {password} {email} problem={passwordProblem} {t} data-bridge-password-change-error />
    </div>
    <button type="submit" class="bridge-btn bridge-btn-primary" disabled={loading}>
      {#if loading}<Spinner size={16} />{/if} {t('password.changeSubmit')}
    </button>
  </form>
</div>
