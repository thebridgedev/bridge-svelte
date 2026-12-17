<script lang="ts">
  import { takeMagicLinkToken, takeEmailLinkToken } from '@nebulr-group/bridge-auth-core';
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import type { AppConfig, FederationConnection, MessageOverrides } from '@nebulr-group/bridge-auth-core';
  import { onMount } from 'svelte';
  import { getBridgeAuth, authState, appConfigStore, ensureAppConfig, takePendingInvite } from '../../../core/bridge-instance.js';
  import { getConfig } from '../../stores/config.store.js';
  import { getTranslator } from '../../stores/i18n.js';
  import AuthFormWrapper from './shared/AuthFormWrapper.svelte';
  import Spinner from './shared/Spinner.svelte';
  import Alert from './shared/Alert.svelte';
  import SsoButton from './SsoButton.svelte';
  import SsoProviderIcon from './SsoProviderIcon.svelte';
  import MfaChallenge from './MfaChallenge.svelte';
  import MfaSetup from './MfaSetup.svelte';
  import TenantSelector from './TenantSelector.svelte';
  import ForgotPassword from './ForgotPassword.svelte';
  import FinishSignUp from './FinishSignUp.svelte';
  import AcceptInvite from './AcceptInvite.svelte';
  import PasskeyLogin from './PasskeyLogin.svelte';
  import PasskeyRequestSetupLink from './PasskeyRequestSetupLink.svelte';
  import { authErrorMessage, isOriginNotAllowed } from './shared/auth-error.js';

  interface Props extends HTMLAttributes<HTMLDivElement> {
    /** Override signup link visibility. Default: derived from app config (signupEnabled). */
    showSignupLink?: boolean | undefined;
    /** Override signup page URL. Default: derived from BridgeConfig signupRoute. */
    signupHref?: string | undefined;
    /** Override forgot password visibility. Default: derived from app config (true when password auth is available). */
    showForgotPassword?: boolean | undefined;
    forgotPasswordHref?: string;
    /** Override magic link visibility. Default: derived from app config (magicLinkEnabled). */
    showMagicLink?: boolean | undefined;
    /** Override passkey visibility. Default: derived from app config (passkeysEnabled). */
    showPasskeys?: boolean | undefined;
    onLogin?: () => void;
    onError?: (error: Error) => void;
    onSsoClick?: (connectionType: string) => void;
    heading?: string;
    /**
     * TBP-537 — renders in place of `heading` on the CREDENTIALS step only.
     *
     * Sub-steps (forgot-password, magic-link, passkey-request) each own their
     * heading, so a consumer that wraps this component in its own titled layout
     * ends up stacking two headings the moment the user leaves the credentials
     * step — "Log in to your account" sitting above "Create a passkey".
     *
     * Passing the outer title down as a snippet puts every step's heading under
     * this component's control: the consumer's markup (title + subtitle, or
     * whatever it needs) appears on the credentials step and disappears on the
     * others, without the consumer having to track which step is active.
     */
    headingSnippet?: Snippet;
    ssoConnections?: FederationConnection[];
    /**
     * SSO kickoff strategy for the built-in SsoButtons.
     * - 'redirect' (default): full-page navigation to the federation endpoint.
     * - 'popup': opens window.open and resolves via postMessage.
     * Ignored when `onSsoClick` is provided (the caller handles the click).
     */
    ssoMode?: 'redirect' | 'popup';
    footer?: Snippet;
    /** Per-key copy overrides for this component only (TBP-630). */
    messages?: MessageOverrides;
  }

  let {
    showSignupLink = undefined,
    signupHref = undefined,
    showForgotPassword = undefined,
    forgotPasswordHref,
    showMagicLink = undefined,
    showPasskeys = undefined,
    onLogin,
    onError,
    onSsoClick,
    heading = '',
    headingSnippet,
    ssoConnections = [],
    ssoMode = 'redirect',
    footer,
    messages,
    class: className,
    style,
    ...rest
  }: Props = $props();

  const t = $derived(getTranslator(messages));

  type Step = 'credentials' | 'forgot-password' | 'set-password' | 'finish-signup' | 'invite' | 'magic-link' | 'passkey-request';
  // A password-reset link from Bridge's email (`#bridge=reset-password&token=…`) opens the set-password step.
  let resetToken = $state<string | null>(null);
  // Bridge 2027's sign-up link (`#bridge=verify-email`) and invite link (`#bridge=invite`) finish here too.
  let signUpToken = $state<string | null>(null);
  let inviteToken = $state<string | null>(null);

  let step = $state<Step>('credentials');
  let email = $state('');
  let password = $state('');
  let loading = $state(false);
  let error = $state<string | null>(null);
  /**
   * The auth state `error` was raised in (TBP-669). A failure that leaves the
   * state where it was — an older auth-core keeps `credentials-validated`
   * after a failed token exchange — must show the error, not the settling
   * spinner; an error left over from an earlier attempt must not hijack a
   * later sign-in that moved the state on. See the settling branch.
   */
  let errorAtState = $state<string | null>(null);
  let showPassword = $state(false);

  // Forgot password inline state
  let fpEmailSent = $state(false);
  let fpLoading = $state(false);

  // Magic link inline state
  let mlSent = $state(false);
  let mlExpiresIn = $state(0);
  let mlLoading = $state(false);

  function buildSsoConnections(appConfig: AppConfig | null): FederationConnection[] {
    if (!appConfig) return [];
    const out: FederationConnection[] = [];
    if (appConfig.googleSsoEnabled) out.push({ id: 'google', type: 'google', name: 'Google' });
    if (appConfig.azureSsoEnabled)  out.push({ id: 'azure', type: 'ms-azure-ad', name: 'Microsoft' });
    // Remaining providers (LinkedIn, GitHub, Facebook, Apple, custom SAML/OIDC)
    // come from the canonical federationConnections list. Skip google/azure so
    // they don't duplicate the built-in toggles above.
    for (const conn of appConfig.federationConnections ?? []) {
      if (conn.type === 'google' || conn.type === 'ms-azure-ad') continue;
      out.push(conn);
    }
    return out;
  }

  // ssoConnections prop overrides auto-derived; when empty, derive from app config
  let effectiveSsoConnections = $derived(
    ssoConnections.length > 0 ? ssoConnections : buildSsoConnections($appConfigStore)
  );

  // Derive auth method visibility from app config when props are not explicitly set
  let effectiveShowMagicLink = $derived(showMagicLink ?? ($appConfigStore?.magicLinkEnabled ?? false));
  let effectiveShowPasskeys = $derived(showPasskeys ?? ($appConfigStore?.passkeysEnabled ?? false));
  let effectiveShowForgotPassword = $derived(showForgotPassword ?? true);
  let effectiveShowSignupLink = $derived(showSignupLink ?? ($appConfigStore?.signupEnabled ?? true));
  let effectiveSignupHref = $derived(signupHref ?? getConfig().signupRoute);

  // State-driven rendering: when authState changes, override local step
  let currentAuthState = $derived($authState);

  async function handleSubmit() {
    if (loading) return;
    error = null;
    loading = true;
    try {
      await getBridgeAuth().authenticate(email, password);
      // authState store will drive MFA / tenant-selection / authenticated transitions
    } catch (err: any) {
      error = authErrorMessage(err, t, 'login.error.invalidCredentials');
      errorAtState = currentAuthState;
      onError?.(err);
      loading = false;
    }
  }

  async function handleForgotSend() {
    if (fpLoading) return;
    error = null;
    fpLoading = true;
    try {
      await getBridgeAuth().sendResetPasswordLink(email);
      fpEmailSent = true;
    } catch (err: any) {
      error = authErrorMessage(err, t, 'forgot.error.send');
      errorAtState = currentAuthState;
    } finally {
      fpLoading = false;
    }
  }

  async function handleMagicLinkSend() {
    if (mlLoading) return;
    error = null;
    mlLoading = true;
    try {
      const result = await getBridgeAuth().sendMagicLink(email);
      mlExpiresIn = result.expiresIn;
      mlSent = true;
    } catch (err: any) {
      error = authErrorMessage(err, t, 'magicLink.error.send');
      errorAtState = currentAuthState;
    } finally {
      mlLoading = false;
    }
  }

  /**
   * TBP-669 — an origin refusal inside MFA or workspace selection ends the
   * sign-in: auth-core returns to `unauthenticated`, which unmounts the child
   * that caught the error. LoginForm keeps the message so the credentials
   * form can show it. Other child errors stay with the child.
   */
  function handleChildError(err: Error) {
    if (isOriginNotAllowed(err)) {
      error = authErrorMessage(err, t, 'login.error.invalidCredentials');
      errorAtState = currentAuthState;
    }
    onError?.(err);
  }

  function goBackToCredentials() {
    error = null;
    fpEmailSent = false;
    mlSent = false;
    step = 'credentials';
  }

  function formatExpiry(seconds: number): string {
    if (seconds >= 60) {
      const count = Math.floor(seconds / 60);
      return t(count === 1 ? 'magicLink.expiryMinute' : 'magicLink.expiryMinutes', { count });
    }
    return t('magicLink.expirySeconds', { count: seconds });
  }

  $effect(() => {
    if (currentAuthState === 'authenticated') {
      onLogin?.();
    }
  });

  onMount(async () => {
    if (typeof window === 'undefined') return;

    // Ensure the anonymous app config is loaded. `initBridge()` kicks off the
    // same fetch on startup, but LoginForm can mount before that promise
    // settles (slow network, failed init, etc.), so we call it again here.
    // `ensureAppConfig()` is idempotent and logs errors — the store update
    // triggers reactivity and the SSO buttons / magic-link / passkey toggles
    // render when it resolves.
    void ensureAppConfig();

    // Bridge 2027's password-reset link lands on the sign-in page: show the set-password step.
    const reset = takeEmailLinkToken('reset-password');
    if (reset) {
      resetToken = reset;
      step = 'set-password';
      return;
    }

    const signUp = takeEmailLinkToken('verify-email');
    if (signUp) {
      signUpToken = signUp;
      step = 'finish-signup';
      return;
    }

    const invite = takePendingInvite();
    if (invite) {
      inviteToken = invite;
      step = 'invite';
      return;
    }

    // TBP-918: today's ?bridge_magic_link_token or Bridge 2027's #bridge=magic-link&token=, taken off the URL.
    const magicToken = takeMagicLinkToken();
    if (!magicToken) return;

    loading = true;
    error = null;
    try {
      await getBridgeAuth().authenticateWithMagicLinkToken(magicToken);
      // authState effect handles onLogin callback
    } catch (err: any) {
      error = authErrorMessage(err, t, 'magicLink.error.auth');
      errorAtState = currentAuthState;
      onError?.(err);
      loading = false;
    }
  });
</script>

<!-- Auth state overrides: MFA / Tenant Selection -->
{#if currentAuthState === 'mfa-required'}
  <MfaChallenge onError={handleChildError} {messages} />

{:else if currentAuthState === 'mfa-setup-required'}
  <MfaSetup onError={handleChildError} {messages} />

{:else if currentAuthState === 'tenant-selection'}
  <TenantSelector onError={handleChildError} {messages} />

<!--
  Settling: the session is real and the host app has not navigated yet.

  This branch is `!== 'unauthenticated'` rather than an explicit list of
  `authenticated | credentials-validated` on purpose. Those two used to fall
  through to the credentials form below, so somebody who had just typed their
  password correctly was shown the password form again — which reads as a
  refusal, and the reasonable response is to type it again (TBP-635). The window
  opens when the token exchange resolves and closes only when the consumer's
  router lands, because LoginForm fires `onLogin` and deliberately does not
  navigate. Measured at 600ms against a local stack; longer anywhere real.

  Listing the two states would fix the two we know about and leave the next
  `AuthState` member falling into the same hole. Inverting the test means the
  credentials form renders ONLY for `unauthenticated`, and anything else lands
  on a spinner — wrong-but-harmless instead of wrong-and-alarming.

  `login.submitting` is reused rather than given its own key: it already says
  "Signing in…" in all twelve locales, and a second key rendering the same words
  would be a translation burden that buys nothing.

  TBP-669: the one exception is a failure raised in the current state. With an
  auth-core that leaves the state at `credentials-validated` when the token
  exchange fails (a 403 "Origin not allowed" on stage), this branch showed
  "Signing in…" forever and the error never rendered. An error raised at this
  very state falls through to the credentials form, which shows it.
-->
{:else if currentAuthState !== 'unauthenticated' && !(error && errorAtState === currentAuthState)}
  <AuthFormWrapper heading={null} class={className} {style} {...rest}>
    <div class="bridge-auth-settling" data-bridge-auth-settling>
      <Spinner size={24} />
      <span>{t('login.submitting')}</span>
    </div>
  </AuthFormWrapper>

{:else if step === 'set-password' && resetToken}
  <ForgotPassword
    token={resetToken}
    {messages}
    loginHref={typeof window === 'undefined' ? '/login' : window.location.pathname}
    onBackToLogin={() => { resetToken = null; goBackToCredentials(); }}
    onError={handleChildError}
  />

{:else if step === 'finish-signup' && signUpToken}
  <FinishSignUp
    token={signUpToken}
    {messages}
    onSignIn={() => { signUpToken = null; goBackToCredentials(); }}
    onError={handleChildError}
  />

{:else if step === 'invite' && inviteToken}
  <AcceptInvite
    token={inviteToken}
    {messages}
    onSignIn={() => { inviteToken = null; goBackToCredentials(); }}
    onError={handleChildError}
  />

<!-- Inline forgot password -->
{:else if step === 'forgot-password'}
  <AuthFormWrapper heading={fpEmailSent ? null : t('forgot.headingRequest')}>
    {#if error}
      <Alert variant="error">{error}</Alert>
    {/if}
    {#if fpEmailSent}
      <Alert variant="success">{t('forgot.emailSent')}</Alert>
      <div class="bridge-form-footer">
        <button type="button" class="bridge-link" onclick={goBackToCredentials}>{t('action.backToLogin')}</button>
      </div>
    {:else}
      <form onsubmit={(e) => { e.preventDefault(); handleForgotSend(); }}>
        <div class="bridge-form-group">
          <label for="forgot-email">{t('field.email')}</label>
          <input
            id="forgot-email"
            type="email"
            placeholder={t('placeholder.email')}
            required
            bind:value={email}
            disabled={fpLoading}
          />
        </div>
        <button
          type="submit"
          class="bridge-btn bridge-btn-primary"
          disabled={fpLoading || !email.trim()}
        >
          {#if fpLoading}<Spinner size={16} />{:else}{t('forgot.submit')}{/if}
        </button>
      </form>
      <div class="bridge-form-footer">
        <button type="button" class="bridge-link" onclick={goBackToCredentials}>{t('action.backToLogin')}</button>
      </div>
    {/if}
  </AuthFormWrapper>

<!-- Inline magic link -->
{:else if step === 'magic-link'}
  <AuthFormWrapper heading={mlSent ? null : t('magicLink.heading')}>
    {#if error}
      <Alert variant="error">{error}</Alert>
    {/if}
    {#if mlSent}
      <Alert variant="success">{t('magicLink.sent', { expiry: formatExpiry(mlExpiresIn) })}</Alert>
      <div class="bridge-form-footer">
        <button type="button" class="bridge-link" onclick={goBackToCredentials}>{t('action.backToLogin')}</button>
      </div>
    {:else}
      <form onsubmit={(e) => { e.preventDefault(); handleMagicLinkSend(); }}>
        <div class="bridge-form-group">
          <label for="magic-link-email">{t('field.email')}</label>
          <input
            id="magic-link-email"
            type="email"
            placeholder={t('placeholder.email')}
            required
            bind:value={email}
            disabled={mlLoading}
          />
        </div>
        <button
          type="submit"
          class="bridge-btn bridge-btn-primary"
          disabled={mlLoading || !email.trim()}
        >
          {#if mlLoading}<Spinner size={16} />{:else}{t('magicLink.submit')}{/if}
        </button>
      </form>
      <div class="bridge-form-footer">
        <button type="button" class="bridge-link" onclick={goBackToCredentials}>{t('action.backToLogin')}</button>
      </div>
    {/if}
  </AuthFormWrapper>

<!-- Inline passkey request -->
{:else if step === 'passkey-request'}
  <PasskeyRequestSetupLink initialEmail={email} onBack={goBackToCredentials} {messages} />

<!-- Credentials step (email + password together) -->
{:else}
  <AuthFormWrapper {heading} {headingSnippet} class={className} {style} {...rest}>
    {#if error}
      <Alert variant="error">{error}</Alert>
    {/if}
    <form onsubmit={(e) => { e.preventDefault(); handleSubmit(); }}>
      <div class="bridge-form-group">
        <label for="login-email">{t('field.email')}</label>
        <input
          id="login-email"
          type="email"
          placeholder={t('placeholder.email')}
          required
          bind:value={email}
          disabled={loading}
        />
      </div>

      <div class="bridge-form-group">
        <label for="login-password">{t('field.password')}</label>
        <div class="bridge-password-wrapper">
          <input
            id="login-password"
            type={showPassword ? 'text' : 'password'}
            placeholder={t('placeholder.password')}
            required
            bind:value={password}
            disabled={loading}
          />
          <button
            type="button"
            class="bridge-password-toggle"
            onclick={() => showPassword = !showPassword}
            tabindex={-1}
            aria-label={showPassword ? t('action.hidePassword') : t('action.showPassword')}
          >
            {#if showPassword}
              <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>
            {:else}
              <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
            {/if}
          </button>
        </div>
      </div>

      <button type="submit" class="bridge-btn bridge-btn-primary" disabled={loading || !email.trim() || !password}>
        {#if loading}<Spinner size={16} /> {t('login.submitting')}{:else}{t('login.submit')}{/if}
      </button>

      {#if effectiveShowForgotPassword}
        <div class="bridge-forgot-row">
          {#if forgotPasswordHref}
            <a href={forgotPasswordHref} class="bridge-link">{t('login.forgotPassword')}</a>
          {:else}
            <button type="button" class="bridge-link" onclick={() => { step = 'forgot-password'; error = null; }}>
              {t('login.forgotPassword')}
            </button>
          {/if}
        </div>
      {/if}
    </form>

    {#if effectiveShowPasskeys || effectiveShowMagicLink || effectiveSsoConnections.length > 0}
      <div class="bridge-divider">{t('divider.or')}</div>
    {/if}

    {#if effectiveShowPasskeys}
      <div class="bridge-sso-row">
        <PasskeyLogin onLogin={onLogin} onError={onError} onSetupPasskey={() => { step = 'passkey-request'; error = null; }} {messages} class="bridge-btn bridge-btn-secondary bridge-sso-btn" />
      </div>
    {/if}

    {#if effectiveShowMagicLink}
      <div class="bridge-sso-row">
        <button
          type="button"
          class="bridge-btn bridge-btn-secondary bridge-sso-btn"
          onclick={() => { step = 'magic-link'; error = null; }}
        >
          <span class="bridge-sso-btn-inner">
            <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/>
              <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>
              <g transform="translate(0, 0) scale(0.3)">
                <path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z" fill="currentColor" stroke="none"/>
              </g>
              <g transform="translate(15, 17) scale(0.25)">
                <path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z" fill="currentColor" stroke="none"/>
              </g>
              <g transform="translate(19, 15) scale(0.14)">
                <path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z" fill="currentColor" stroke="none"/>
              </g>
            </svg>
            <span>{t('login.magicLink')}</span>
          </span>
        </button>
      </div>
    {/if}

    {#each effectiveSsoConnections as conn (conn.id)}
      <div class="bridge-sso-row">
        {#if onSsoClick}
          <button
            type="button"
            class="bridge-btn bridge-btn-secondary bridge-sso-btn"
            onclick={() => onSsoClick(conn.type)}
          >
            <SsoProviderIcon type={conn.type} />
            <span>{conn.name}</span>
          </button>
        {:else}
          <SsoButton
            connection={conn}
            mode={ssoMode}
            onSuccess={onLogin}
            onError={onError}
            {messages}
            class="bridge-btn bridge-btn-secondary bridge-sso-btn"
          >
            {#snippet icon()}
              <SsoProviderIcon type={conn.type} />
            {/snippet}
          </SsoButton>
        {/if}
      </div>
    {/each}

    {#if footer}
      {@render footer()}
    {:else if effectiveShowSignupLink}
      <div class="bridge-form-footer">
        {t('login.signupPrompt')} <a href={effectiveSignupHref} class="bridge-link">{t('login.signupLink')}</a>
      </div>
    {/if}
  </AuthFormWrapper>
{/if}
