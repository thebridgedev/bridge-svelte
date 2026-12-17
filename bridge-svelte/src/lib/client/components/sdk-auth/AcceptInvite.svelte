<script lang="ts">
  import { onMount } from 'svelte';
  import type { InvitePreview, MessageOverrides } from '@nebulr-group/bridge-auth-core';
  import { getBridgeAuth, joinInviteAfterSignIn } from '../../../core/bridge-instance.js';
  import { getTranslator } from '../../stores/i18n.js';
  import { authErrorMessage } from './shared/auth-error.js';
  import AuthFormWrapper from './shared/AuthFormWrapper.svelte';
  import Spinner from './shared/Spinner.svelte';
  import Alert from './shared/Alert.svelte';

  /**
   * Bridge 2027's invite link (`#bridge=invite&token=…`), accepted in the app. A new person
   * chooses a password and is signed in to the workspace; someone with an account signs in
   * first and joins straight after.
   */
  interface Props {
    token: string;
    messages?: MessageOverrides;
    /** Back to the sign-in step (an account that exists, or an invite that is closed). */
    onSignIn: () => void;
    onError?: (error: Error) => void;
  }

  let { token, messages, onSignIn, onError }: Props = $props();
  const t = $derived(getTranslator(messages));

  let preview = $state<InvitePreview | null>(null);
  let firstName = $state('');
  let lastName = $state('');
  let password = $state('');
  let loading = $state(true);
  let error = $state<string | null>(null);
  let needsSignIn = $state(false);

  const workspace = $derived(preview?.workspace?.name ?? '');

  onMount(async () => {
    try {
      preview = await getBridgeAuth().previewInvite(token);
      if (preview.state === 'open' && preview.account) haveAccount();
    } catch (err: any) {
      error = authErrorMessage(err, t, 'invite.error');
      onError?.(err);
    } finally {
      loading = false;
    }
  });

  /** The address has an account: sign in, and the invite is accepted right after. */
  function haveAccount() {
    joinInviteAfterSignIn(token);
    needsSignIn = true;
  }

  async function accept() {
    if (loading) return;
    error = null;
    if (password.length < 8) { error = t('forgot.error.tooShort'); return; }
    loading = true;
    try {
      const result = await getBridgeAuth().acceptInvite(token, { password, firstName: firstName.trim(), lastName: lastName.trim() });
      if (!result.tokens) haveAccount();
    } catch (err: any) {
      const code = (err?.body as { code?: string; error?: string } | undefined);
      if (code?.code === 'account_exists' || code?.error === 'account_exists') haveAccount();
      else {
        error = authErrorMessage(err, t, 'invite.error');
        onError?.(err);
      }
    } finally {
      loading = false;
    }
  }
</script>

<AuthFormWrapper
  heading={workspace && !needsSignIn ? t('invite.heading', { workspace }) : null}
  description={preview?.state === 'open' && !needsSignIn ? t('invite.description') : null}
>
  {#if error}
    <Alert variant="error">{error}</Alert>
  {/if}
  {#if loading && !preview}
    <Spinner size={24} />
  {:else if needsSignIn}
    <Alert variant="success">{t('invite.hasAccount', { workspace })}</Alert>
    <button type="button" class="bridge-btn bridge-btn-primary" onclick={onSignIn}>{t('action.backToLogin')}</button>
  {:else if preview && preview.state !== 'open'}
    <Alert variant="error">{t('invite.closed')}</Alert>
    <div class="bridge-form-footer">
      <a href="#sign-in" onclick={(e) => { e.preventDefault(); onSignIn(); }}>{t('action.backToLogin')}</a>
    </div>
  {:else if preview}
    <form onsubmit={(e) => { e.preventDefault(); accept(); }}>
      <div class="bridge-form-group">
        <label for="inviteFirstName">{t('field.firstName')}</label>
        <input id="inviteFirstName" type="text" autocomplete="given-name" bind:value={firstName} disabled={loading} />
      </div>
      <div class="bridge-form-group">
        <label for="inviteLastName">{t('field.lastName')}</label>
        <input id="inviteLastName" type="text" autocomplete="family-name" bind:value={lastName} disabled={loading} />
      </div>
      <div class="bridge-form-group">
        <label for="invitePassword">{t('field.password')}</label>
        <input id="invitePassword" type="password" placeholder={t('placeholder.newPassword')} required autocomplete="new-password" bind:value={password} disabled={loading} />
      </div>
      <button type="submit" class="bridge-btn bridge-btn-primary" disabled={loading || !password}>
        {#if loading}<Spinner size={16} />{:else}{t('invite.submit')}{/if}
      </button>
    </form>
    <div class="bridge-form-footer">
      {t('signup.loginPrompt')} <a href="#sign-in" onclick={(e) => { e.preventDefault(); haveAccount(); }}>{t('signup.loginLink')}</a>
    </div>
  {/if}
</AuthFormWrapper>
