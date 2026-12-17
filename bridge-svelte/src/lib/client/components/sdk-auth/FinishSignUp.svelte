<script lang="ts">
  import type { MessageOverrides } from '@nebulr-group/bridge-auth-core';
  import { getBridgeAuth } from '../../../core/bridge-instance.js';
  import { getTranslator } from '../../stores/i18n.js';
  import { authErrorMessage } from './shared/auth-error.js';
  import AuthFormWrapper from './shared/AuthFormWrapper.svelte';
  import Spinner from './shared/Spinner.svelte';
  import Alert from './shared/Alert.svelte';

  /**
   * Bridge 2027's sign-up email link (`#bridge=verify-email&token=…`), finished on the device
   * that signed up: the person chooses their password here and is signed in.
   */
  interface Props {
    token: string;
    messages?: MessageOverrides;
    /** Bridge asked for a step this screen does not do: the person signs in instead. */
    onSignIn: () => void;
    onError?: (error: Error) => void;
  }

  let { token, messages, onSignIn, onError }: Props = $props();
  const t = $derived(getTranslator(messages));

  let password = $state('');
  let confirmPassword = $state('');
  let loading = $state(false);
  let error = $state<string | null>(null);
  let needsSignIn = $state(false);

  async function finish() {
    if (loading) return;
    error = null;
    if (password !== confirmPassword) { error = t('forgot.error.mismatch'); return; }
    if (password.length < 8) { error = t('forgot.error.tooShort'); return; }
    loading = true;
    try {
      const result = await getBridgeAuth().finishSignUp(token, password);
      if (!result.tokens) needsSignIn = true;
    } catch (err: any) {
      error = authErrorMessage(err, t, 'signup.error.create');
      onError?.(err);
    } finally {
      loading = false;
    }
  }
</script>

<AuthFormWrapper heading={needsSignIn ? null : t('signup.finishHeading')}>
  {#if error}
    <Alert variant="error">{error}</Alert>
  {/if}
  {#if needsSignIn}
    <Alert variant="success">{t('signup.finishNextStep')}</Alert>
    <div class="bridge-form-footer">
      <a href="#sign-in" onclick={(e) => { e.preventDefault(); onSignIn(); }}>{t('action.backToLogin')}</a>
    </div>
  {:else}
    <form onsubmit={(e) => { e.preventDefault(); finish(); }}>
      <div class="bridge-form-group">
        <label for="signupPassword">{t('field.password')}</label>
        <input id="signupPassword" type="password" placeholder={t('placeholder.newPassword')} required autocomplete="new-password" bind:value={password} disabled={loading} />
      </div>
      <div class="bridge-form-group">
        <label for="signupConfirmPassword">{t('field.confirmPassword')}</label>
        <input id="signupConfirmPassword" type="password" placeholder={t('placeholder.confirmPassword')} required autocomplete="new-password" bind:value={confirmPassword} disabled={loading} />
      </div>
      <button type="submit" class="bridge-btn bridge-btn-primary" disabled={loading || !password}>
        {#if loading}<Spinner size={16} />{:else}{t('signup.finishSubmit')}{/if}
      </button>
    </form>
  {/if}
</AuthFormWrapper>
