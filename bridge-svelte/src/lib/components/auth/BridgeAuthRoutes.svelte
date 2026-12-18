<!--
  Every sign-in page from one file:

    src/routes/auth/[...bridge]/+page.svelte
    <BridgeAuthRoutes />

  Serves sign-in (also at `login`, the app's own sign-in path), sign-up, verify-email, forgot-password, set-password,
  invite, workspaces, handoff, magic-link (a sign-in link's landing), passkey-setup (a passkey setup link's landing),
  email-change and email-revert (the email change's links, and "This wasn't me"), callback (hosted mode's return from Bridge's page),
  profile (`<MyProfile>`: the signed-in person's details and Security settings, passkeys and password; signed out, sign-in
  first and then back, TBP-1074), security (`<ProfileSecuritySettings>`: two-step verification, password, passkeys) and team
  (`<TeamPanel>`), both signed in only as profile (TBP-1242: the profile menu's Security and Team rows), and device (`<DeviceApproval>`: a TV's or other device's code, approved by the signed-in
  person; signed out, sign-in first and then back), and phone (`<DeviceSignIn>`: "Sign in with your phone", the code and QR
  code, while the app has it on, TBP-1216). An app with its own profile page keeps it. An unknown page gets the app's own 404.

  Customising, in rungs:
    1. `--bridge-*` CSS tokens restyle the forms.
    2. `frame(page, form)` replaces everything around the form on every page;
       `heading(page)` replaces the form's heading on each page.
    3. To own one page, create it (`src/routes/auth/sign-in/+page.svelte`):
       SvelteKit prefers the specific route, and the other pages keep working.
    4. Headless: build on `getBridge()`.
-->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { onMount } from 'svelte';
  import { readReturnTo, signInPlaceOf, signsInOnHostedPage, withReturnTo } from '@nebulr-group/bridge-auth-core';
  import { getBridge } from '../../core/client.js';
  import Spinner from '../shared/Spinner.svelte';
  import { peekConfig } from '../../core/client.js';
  import type { BridgeMessages } from '../../core/config.js';
  import { errorMessage, translator } from '../../core/i18n.js';
  import { useServerSignIn } from '../../core/server-sign-in.js';
  import { parseAuthPage, ROUTE_PARAM, type AuthPage } from '../../core/routes.js';
  import { me, session, signedIn } from '../../core/stores.js';
  import MyProfile from '../profile/MyProfile.svelte';
  import ProfileSecuritySettings from '../profile/SecuritySettings.svelte';
  import TeamPanel from '../team/TeamPanel.svelte';
  import AuthFormWrapper from '../shared/AuthFormWrapper.svelte';
  import Alert from '../shared/Alert.svelte';
  import SignInForm from './SignInForm.svelte';
  import SignUpForm from './SignUpForm.svelte';
  import VerifyEmail from './VerifyEmail.svelte';
  import ForgotPassword from './ForgotPassword.svelte';
  import SetPassword from './SetPassword.svelte';
  import InviteLanding from './InviteLanding.svelte';
  import WorkspaceChooser from './WorkspaceChooser.svelte';
  import HandoffSignIn from './HandoffSignIn.svelte';
  import MagicLinkLanding from './MagicLinkLanding.svelte';
  import PasskeySetupLanding from './PasskeySetupLanding.svelte';
  import EmailChangeLanding from './EmailChangeLanding.svelte';
  import HostedSignIn from './HostedSignIn.svelte';
  import HostedCallback from './HostedCallback.svelte';
  import DeviceApproval from './DeviceApproval.svelte';
  import DeviceSignIn from './DeviceSignIn.svelte';
  import { chooseEmail, emailChosen, firstView, isCodePage, isTvLike, phoneSignInOf, type PhoneSignIn } from '../../core/phone-sign-in.js';
  import { mismatchBlocks, mismatchOf, mismatchText, warnMismatch } from '../../core/sign-in-mismatch.js';
  import type { SignInMismatch } from '@nebulr-group/bridge-auth-core';

  interface Props {
    /** Replaces everything around the form, on every page. */
    frame?: Snippet<[AuthPage, Snippet]>;
    /** Replaces the form's heading, per page. */
    heading?: Snippet<[AuthPage]>;
    messages?: BridgeMessages;
  }

  let { frame, heading, messages }: Props = $props();

  const t = $derived(translator(messages));
  const current = $derived(parseAuthPage(page.params[ROUTE_PARAM]));
  const config = peekConfig();

  /**
   * Where users sign in, as the app's "Your app" setting says (TBP-871): on Bridge's pages, the sign-in and sign-up
   * pages hand over to Bridge's hosted page, with no code change. Asked once; an app whose code sets `hosted`, or a page
   * that signs in for other apps, decides by its config as before. Null while asked.
   */
  const asks = !config?.hosted && !config?.signInRequests;
  let onHosted = $state<boolean | null>(asks ? null : false);
  /** Where Bridge's page sends the person back then: the app's return path, which is valid on every address it lists. */
  let hostedReturn = $state<string | undefined>(undefined);
  /**
   * How the app shows "Sign in with your phone" (TBP-1216), null when it has it off; undefined while asked. A page that signs
   * in for other apps' requests (Bridge's hosted page) never offers it: the code would sign in this page, not the app.
   */
  let phone = $state<PhoneSignIn | null | undefined>(config?.signInRequests || config?.serverSession ? null : undefined);
  let tvLike = $state(false);
  let usesEmail = $state(emailChosen());
  /**
   * Whether the app's "Users sign in" setting and this code disagree (one console warning either way). A hosted page that
   * is off: the sign-in pages say so instead of handing over to it (the developer's message in development, "Sign-in
   * isn't set up yet." otherwise). The code's `hosted` while the app signs in on its own pages: the developer's message
   * in development; in production the page hands over as before. Undefined while asked; never on a page that signs in
   * for other apps.
   */
  const checksSetting = !config?.signInRequests;
  let mismatch = $state<SignInMismatch | null | undefined>(checksSetting ? undefined : null);
  onMount(() => {
    tvLike = isTvLike();
    if (!asks && phone === null && !checksSetting) return;
    getBridge()
      .signIn.options()
      .then((found) => {
        // In server session mode the phone's code would sign in this page, not the app's server: not offered.
        phone = config?.serverSession ? null : phoneSignInOf(found);
        if (checksSetting) {
          mismatch = mismatchOf(found, config?.hosted);
          if (mismatch !== null) warnMismatch(mismatch);
        }
        if (!asks) return;
        const place = signInPlaceOf(found);
        if (place !== null) hostedReturn = new URL(place.returnPath, location.origin).toString();
        onHosted = signsInOnHostedPage(found);
      })
      .catch(() => {
        phone = null;
        onHosted = false;
        mismatch = null;
      });
  });
  /**
   * An app that signs in on Bridge's hosted page (TBP-871) signs in with the phone here, in the app: the code view first on a
   * TV-like screen or when it is the only way, the hosted page one tap away. Its own forms decide in `<SignInForm>`.
   */
  const hostedPhoneFirst = $derived(
    !usesEmail &&
      phone !== undefined &&
      firstView(phone, { tvLike, toCodePage: isCodePage(readReturnTo(page.url.href, config?.returnToParam), config?.authBase ?? '/auth') }) === 'code',
  );
  function useEmail() {
    chooseEmail();
    usesEmail = true;
  }

  // The profile page or a device's code page signed out (TBP-1074): to sign-in, coming back here after, the code kept in the
  // address. Once the session is known, never while it loads.
  $effect(() => {
    if ((current !== 'profile' && current !== 'device' && current !== 'security' && current !== 'team') || $session.status === 'loading' || $signedIn) return;
    const authBase = config?.authBase ?? '/auth';
    void goto(withReturnTo(`${authBase}/sign-in`, `${page.url.pathname}${page.url.search}`, config?.returnToParam), { replaceState: true });
  });

  /**
   * Server session mode (TBP-1318): the app's server starts the sign-in, and the forms sign in on its request, so a
   * finished sign-in goes to the server's callback with the code. 'ready' once the request is in use; a message when it
   * could not start.
   */
  const serverBase = config?.serverSession ?? null;
  let serverRequest = $state<'starting' | 'ready' | { failed: string }>(serverBase === null ? 'ready' : 'starting');
  // Not reactive: the effect runs again as the page settles, and one page view starts one sign-in, not one per run.
  let serverStarted = false;
  $effect(() => {
    if (serverBase === null || serverRequest !== 'starting' || (current !== 'sign-in' && current !== 'sign-up') || onHosted !== false || config?.hosted) return;
    if (serverStarted) return;
    serverStarted = true;
    useServerSignIn(getBridge(), serverBase, readReturnTo(page.url.href, config?.returnToParam) ?? config?.afterSignIn ?? '/')
      .then(() => (serverRequest = 'ready'))
      .catch((error: unknown) => (serverRequest = { failed: errorMessage(error, t, 'error.unavailable') }));
  });

  /** Whether this page hands over to Bridge's hosted page, as the branches below decide. */
  function handsOver(p: AuthPage): boolean {
    return p === 'sign-in' ? Boolean(config?.hosted || onHosted) : p === 'sign-up' && Boolean(onHosted);
  }

  function afterSwitch() {
    void goto(readReturnTo(page.url.href, config?.returnToParam) ?? config?.afterSignIn ?? '/', { invalidateAll: true });
  }
</script>

{#snippet body(p: AuthPage)}
  {#snippet boundHeading()}
    {@render heading?.(p)}
  {/snippet}
  {@const pageHeading = heading ? boundHeading : undefined}
  {#if ((p === 'sign-in' || p === 'sign-up') && (onHosted === null || mismatch === undefined)) || ((p === 'phone' || (p === 'sign-in' && (config?.hosted || onHosted))) && phone === undefined)}
    <div class="bridge-auth-settling" data-bridge-auth-settling><Spinner size={24} /></div>
  {:else if mismatch && mismatchBlocks(mismatch, handsOver(p))}
    <AuthFormWrapper heading={t('login.heading')} headingSnippet={pageHeading} data-bridge-sign-in-mismatch={mismatch}>
      <Alert variant="error">{mismatchText(mismatch, t)}</Alert>
    </AuthFormWrapper>
  {:else if p === 'phone'}
    {#if phone === null}
      <AuthFormWrapper heading={t('phone.heading')} headingSnippet={pageHeading} data-bridge-phone-off>
        <Alert variant="info">{t('phone.off')}</Alert>
        <a class="bridge-btn bridge-btn-primary" href={`${config?.authBase ?? '/auth'}/sign-in`}>{t('login.submit')}</a>
      </AuthFormWrapper>
    {:else}
      <DeviceSignIn headingSnippet={pageHeading} {messages} onUseEmail={phone === 'only' ? undefined : () => { chooseEmail(); void goto(withReturnTo(`${config?.authBase ?? '/auth'}/sign-in`, readReturnTo(page.url.href, config?.returnToParam) ?? '', config?.returnToParam)); }} onSignedIn={afterSwitch} />
    {/if}
  {:else if p === 'sign-in' && (config?.hosted || onHosted) && hostedPhoneFirst}
    <DeviceSignIn headingSnippet={pageHeading} {messages} onUseEmail={phone === 'only' ? undefined : useEmail} onSignedIn={afterSwitch} />
  {:else if p === 'sign-in' && config?.hosted}
    <HostedSignIn headingSnippet={pageHeading} {messages} />
  {:else if (p === 'sign-in' || p === 'sign-up') && onHosted}
    <HostedSignIn headingSnippet={pageHeading} {messages} page={p} redirectUri={hostedReturn} />
  {:else if (p === 'sign-in' || p === 'sign-up') && serverRequest !== 'ready'}
    {#if serverRequest === 'starting'}
      <div class="bridge-auth-settling" data-bridge-auth-settling><Spinner size={24} /></div>
    {:else}
      <AuthFormWrapper heading={t('login.heading')} headingSnippet={pageHeading} data-bridge-server-sign-in="failed">
        <Alert variant="error">{serverRequest.failed}</Alert>
      </AuthFormWrapper>
    {/if}
  {:else if p === 'sign-in'}
    <SignInForm headingSnippet={pageHeading} {messages} />
  {:else if p === 'callback'}
    <HostedCallback headingSnippet={pageHeading} {messages} />
  {:else if p === 'sign-up'}
    <SignUpForm headingSnippet={pageHeading} {messages} />
  {:else if p === 'verify-email'}
    <VerifyEmail headingSnippet={pageHeading} {messages} />
  {:else if p === 'forgot-password'}
    <ForgotPassword headingSnippet={pageHeading} {messages} />
  {:else if p === 'set-password'}
    <SetPassword headingSnippet={pageHeading} {messages} />
  {:else if p === 'invite'}
    <InviteLanding headingSnippet={pageHeading} {messages} />
  {:else if p === 'magic-link'}
    <MagicLinkLanding headingSnippet={pageHeading} {messages} />
  {:else if p === 'passkey-setup'}
    <PasskeySetupLanding headingSnippet={pageHeading} {messages} />
  {:else if p === 'email-change' || p === 'email-revert'}
    <EmailChangeLanding kind={p} headingSnippet={pageHeading} {messages} />
  {:else if p === 'handoff'}
    <HandoffSignIn headingSnippet={pageHeading} {messages} />
  {:else if p === 'profile'}
    {#if $signedIn}
      <div class="bridge-auth-profile" data-bridge-auth-profile><MyProfile {messages} /></div>
    {:else}
      <div class="bridge-auth-settling" data-bridge-auth-settling><Spinner size={24} /></div>
    {/if}
  {:else if p === 'security'}
    {#if $signedIn && $me.value}
      <div class="bridge-auth-profile" data-bridge-auth-security><ProfileSecuritySettings email={$me.value.email} {messages} /></div>
    {:else}
      <div class="bridge-auth-settling" data-bridge-auth-settling><Spinner size={24} /></div>
    {/if}
  {:else if p === 'team'}
    {#if $signedIn}
      <div class="bridge-auth-team" data-bridge-auth-team><TeamPanel /></div>
    {:else}
      <div class="bridge-auth-settling" data-bridge-auth-settling><Spinner size={24} /></div>
    {/if}
  {:else if p === 'device'}
    {#if $signedIn}
      <DeviceApproval headingSnippet={pageHeading} {messages} />
    {:else}
      <div class="bridge-auth-settling" data-bridge-auth-settling><Spinner size={24} /></div>
    {/if}
  {:else if p === 'workspaces'}
    {#if $signedIn}
      <AuthFormWrapper heading={t('workspace.chooseHeading')} headingSnippet={pageHeading}>
        <WorkspaceChooser onSwitch={afterSwitch} {messages} />
      </AuthFormWrapper>
    {:else}
      <SignInForm headingSnippet={pageHeading} {messages} />
    {/if}
  {/if}
{/snippet}

{#if current}
  {@const p = current}
  {#snippet form()}
    {@render body(p)}
  {/snippet}
  <div data-bridge-auth-route={p} style="display: contents">
    {#if frame}
      {@render frame(p, form)}
    {:else}
      <div class="bridge-auth-page">
        {@render form()}
      </div>
    {/if}
  </div>
{/if}

<style>
  /* In the `bridge` layer with the stylesheet, so any CSS of the app wins. */
  @layer bridge {
    .bridge-auth-page {
      display: flex;
      justify-content: center;
      padding: var(--bridge-auth-page-padding, 3rem 1rem);
    }
    .bridge-auth-profile {
      width: 100%;
      max-width: var(--bridge-auth-profile-width, 40rem);
    }
    .bridge-auth-team {
      width: 100%;
      max-width: var(--bridge-billing-page-width, 60rem);
    }
  }
</style>
