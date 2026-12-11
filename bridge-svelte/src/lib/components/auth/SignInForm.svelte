<!--
  Sign in with email and password, or with a sign-in link sent by email (a
  magic link), then pick a workspace when the person has several. On success
  it calls `onSignIn`, or goes to the page the person was sent here from
  (else `auth.afterSignIn`).

  The form shows the methods the app's sign-in options list: the password
  fields when it offers passwords, "Email me a sign-in link" when it offers
  links, and "Sign in with a passkey" when it offers passkeys and the browser
  can use them. With passkeys, the email field also offers the person's
  passkeys in its autofill list, where the browser supports it; the button
  stays for a phone or a security key. The social providers the app offers
  show as "Continue with …" buttons; the provider's answer comes back to this
  page and is finished here. On an app set to codes, "Email me a code" takes
  the place of the link: a code screen with the address partly hidden, a new
  code after 60 seconds and "Wrong email?". A sign-in that needs a second step
  asks for it (an authenticator app, an email code, a text, a recovery code,
  or a way to set up first). An expired password says a link to choose a new
  one is on its way. Other methods (company login) arrive as new sign-in
  steps and join the same way.

  Login security: a suspended person is told so, with the app's support
  contact; a password found in a public data leak is flagged after signing
  in (on Warn, with "Not now"), or must be replaced before signing in (on
  Refuse), through the emailed link to set a new one.
-->
<script lang="ts" module>
  /** The sign-in form that owns the page's one passkey autofill wait (TBP-1103). */
  let autofillOwner: object | null = null;
</script>

<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import { onDestroy, onMount } from 'svelte';
  import { continueOnAppPage, handOff, heldReturn } from './finish-link.js';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { emailConfirmationOf, hostedPageRedirect, readCompanyReturn, readSocialReturn, isBridgeError, isPasswordChangeRequired, isPasswordExpired, passkeyHandOver, readReturnTo, takeCompanyReturn, takeSocialReturn, type CompanyLinkRequired, type EmailCodeStep, type SignInOptions, type SignInStep, type SignUpCodeStep, type SocialProvider, type WorkspaceChoice } from '@nebulr-group/bridge-auth-core';
  import { get } from 'svelte/store';
  import { getBridge, peekConfig, takeEndedReason } from '../../core/client.js';
  import { holdSignInPage } from '../../core/guard.js';
  import { carryEmail } from '../../core/carry.js';
  import { takeSocialProvider } from '../../core/social-provider.js';
  import { providerName } from '../../core/profile.js';
  import { session } from '../../core/stores.js';
  import type { BridgeMessages } from '../../core/config.js';
  import { errorMessage, translator } from '../../core/i18n.js';
  import AuthFormWrapper from '../shared/AuthFormWrapper.svelte';
  import Alert from '../shared/Alert.svelte';
  import Spinner from '../shared/Spinner.svelte';
  import PasswordInput from '../shared/PasswordInput.svelte';
  import FieldError from '../shared/FieldError.svelte';
  import { fieldValue, looksLikeEmail, showPressed } from '../../core/form-check.js';
  import { FieldChecks } from '../../core/field-checks.svelte.js';
  import WorkspaceChooser from './WorkspaceChooser.svelte';
  import ReturnContinue from './ReturnContinue.svelte';
  import SocialButtons from './SocialButtons.svelte';
  import ProviderButtons from './ProviderButtons.svelte';
  import SecondStepForm from './SecondStepForm.svelte';
  import CheckYourEmail from './CheckYourEmail.svelte';
  import LeakedPasswordStep from './LeakedPasswordStep.svelte';
  import { supportLink } from '../../core/login-security.js';
  import { holdSignInPage as holdForLeak } from '../../core/sign-in-hold.js';
  import EmailCodeScreen from './EmailCodeScreen.svelte';
  import PasskeyOffer from './PasskeyOffer.svelte';
  import PasskeyIcon from './PasskeyIcon.svelte';
  import { showNotice } from '../../core/notice.js';
  import TermsNotice from '../shared/TermsNotice.svelte';
  import DeviceSignIn from './DeviceSignIn.svelte';
  import { chooseEmail, emailChosen, firstView, isCodePage, isTvLike, phoneSignInOf } from '../../core/phone-sign-in.js';

  interface Props extends HTMLAttributes<HTMLDivElement> {
    /** Heading on the credentials step. @default the shared "Log in to your account" copy; `null` for none */
    heading?: string | null;
    /** Replaces the heading on the credentials step only. */
    headingSnippet?: Snippet;
    /** Show the app's logo (from its App Properties in the dashboard) above the form. @default true; `false` when your page draws it itself */
    showLogo?: boolean;
    /** Show the sign-up link. @default whether the app's sign-in options allow sign-up */
    showSignupLink?: boolean;
    signupHref?: string;
    showForgotPassword?: boolean;
    forgotPasswordHref?: string;
    /** Sign straight in to this workspace. */
    workspace?: string;
    /** Called once signed in. Without it, the form goes to the return address. */
    onSignIn?: () => void;
    onError?: (error: unknown) => void;
    /** Replaces the sign-up line under the form. */
    footer?: Snippet;
    messages?: BridgeMessages;
    /**
     * Draws the form for these sign-in options (as `signIn.options()` answers them) and asks Bridge for nothing: no
     * options, no passkey wait, no provider return. A picture of the form, such as a dashboard's preview of the sign-in
     * page; put it where nobody can use it (`inert`). @default none: the form asks Bridge for the app's options
     */
    preview?: SignInOptions;
  }

  let {
    heading = undefined,
    headingSnippet,
    showLogo = true,
    showSignupLink = undefined,
    signupHref = undefined,
    showForgotPassword = true,
    forgotPasswordHref = undefined,
    workspace = undefined,
    onSignIn,
    onError,
    footer,
    messages,
    preview = undefined,
    class: className,
    style,
    ...rest
  }: Props = $props();

  const t = $derived(translator(messages));
  const config = peekConfig();
  const authBase = config?.authBase ?? '/auth';

  let email = $state('');
  let password = $state('');
  let loading = $state(false);
  let failure = $state<string | null>(null);
  /** The kind of the last refusal: a suspended person also sees the app's support contact. */
  let failureKind = $state<string | null>(null);
  /** The password used is in a public data leak: on Warn signed in, then `then` goes on; on Refuse not signed in. */
  let leaked = $state<{ mode: 'warn' | 'refuse'; then: (() => void) | null } | null>(null);
  // Signed in on Warn with a leaked password: the page is held, so the app's own route guard does not move on first (TBP-85).
  let releaseHold: (() => void) | null = null;
  let notice = $state<string | null>(null);
  let linkSent = $state(false);
  let options = $state<SignInOptions | null>(null);
  /** Until the app's options are read (or could not be): the form is not drawn with guessed ways to sign in, which would show a
      password field or leave out the providers for a moment (TBP-1083). A preview has its options from the start. */
  let optionsPending = $state(preview === undefined);
  /** The app's people sign in with a username: the password form asks for it instead of the email. */
  const byUsername = $derived(options?.signInWith === 'username');
  let choice = $state<{ workspaces: readonly WorkspaceChoice[]; choose: (id: string) => Promise<SignInStep> } | null>(null);
  let settled = $state(false);
  /**
   * Back from a social provider or a company's login (TBP-1060): one calm "Signing you in" from the first render until the
   * answer is finished, never the form. A refusal brings the form back with its message.
   */
  let returning = $state(typeof window !== 'undefined' && (readSocialReturn(window.location.hash) !== null || readCompanyReturn(window.location.hash) !== null));
  /** A finished sign-in whose return to the person's own machine waits for a click (a Continue button). */
  let heldBack = $state<string | null>(null);
  /** The right password that no longer meets the app's rules: a link to choose a new one was emailed. */
  let mustChoose = $state<'asked' | 'expired' | 'resent' | null>(null);
  /** On an app set to codes: the code emailed to sign in with, waiting to be typed. */
  let codeStep = $state<EmailCodeStep<SignInStep> | null>(null);
  /**
   * Back from a provider that did not confirm the address, on an app set to codes (TBP-1064): the code Bridge emailed, typed here.
   * Then the sign-up goes on as every provider's does (TBP-1068): the passkey offer when the app makes one, a workspace, the app.
   */
  let providerCode = $state<{ step: SignUpCodeStep; provider: string | null } | null>(null);
  /** The second step, while it waits for its code or a number. */
  let second = $state<Extract<SignInStep, { next: 'second_step' } | { next: 'second_step_setup' }> | null>(null);
  /** A social sign-up whose address the provider did not confirm: the address Bridge emailed its own link to. */
  let checkEmail = $state<string | null>(null);
  /** Why the address is checked: the provider did not confirm it (TBP-1064). */
  let checkReason = $state<string | null>(null);
  const social = $derived(options?.social ?? []);
  const support = $derived(failureKind === 'suspended' ? supportLink(options?.supportContact) : null);
  /** A social sign-in found no account for the address: the provider, for a one-click "Create an account with …". */
  let noAccountWith = $state<SocialProvider | null>(null);
  const PROVIDERS: readonly SocialProvider[] = ['google', 'linkedin', 'facebook', 'github', 'azure', 'apple'];
  /** A provider the person tried first was linked as this sign-in finished: shown once, before going on. */
  let linkedName = $state<string | null>(null);
  /** "Sign in with SSO": shown when the app has a company login on; asks only for the work email. */
  const companyOffered = $derived(options?.companyLogin === true);
  let ssoMode = $state(false);
  /** The finished step the "now connected" notice waits on: its Continue goes on with it (to the app, on the hosted page). */
  let afterLinked: SignInStep | null = null;
  // While a sign-in is under way here, or its "now connected" notice shows, the person is signed in already: the page
  // stays until the form itself goes on (the guard would otherwise leave it for the app before the notice is read).
  // Held while signing in, while a provider now connected is said, and while a passkey is offered (TBP-536).
  $effect(() => holdSignInPage(loading || linkedName !== null || offering));
  onDestroy(() => holdSignInPage(false));

  const signUpShown = $derived(showSignupLink ?? options?.signUp ?? true);
  const passwordOffered = $derived(options === null || options.methods.includes('password'));
  const linkOffered = $derived(options !== null && options.methods.includes('magicLink'));
  /** The app proves addresses with a code, not a link: "Email me a code". */
  const codeOffered = $derived(linkOffered && emailConfirmationOf(options) === 'code');
  let passkeySupported = $state(false);
  /** Signed in: a passkey is offered before going on, when Bridge says so (TBP-536). */
  let offering = $state(false);
  const passkeysOffered = $derived(passkeySupported && options !== null && options.methods.includes('passkeys'));
  const passkeyHandOverTo = (error: unknown) => passkeyHandOver(error);
  const emailAutocomplete = $derived(passkeysOffered ? 'username webauthn' : 'username');
  let autofillStarted = false;
  let destroyed = false;
  /** This form, as the owner of the page's one autofill wait (TBP-1103). */
  const autofillMark = {};

  /**
   * Waits for the person to pick a passkey from the email field's autofill list. A closed list is not an error.
   * One wait per page (TBP-1103): a form gone before its options arrived starts none, the newest form owns the wait (the
   * browser ends an older one itself), and a form that goes away ends only a wait it owns.
   */
  async function startAutofill() {
    const bridge = getBridge();
    if (autofillStarted || destroyed) return;
    autofillStarted = true;
    if (!(await bridge.passkeys.autofillSupported()) || destroyed) return;
    autofillOwner = autofillMark;
    try {
      await follow(await bridge.passkeys.signIn({ autofill: true, ...(workspace ? { workspace } : {}) }));
    } catch (error) {
      // Bridge's own page cannot offer a passkey (it belongs to the app's page): waiting for the list ends quietly.
      // A browser that refuses the app's passkey domain on this page (related origins it does not support) waits quietly too.
      if (!isBridgeError(error, 'cancelled') && !isBridgeError(error, 'origin-not-allowed') && passkeyHandOverTo(error) === null) fail(error);
    }
  }

  onMount(() => {
    // A preview (TBP-1083): the given options, the passkey button where they offer passkeys, and nothing asked or started.
    if (preview !== undefined) {
      options = preview;
      passkeySupported = preview.methods.includes('passkeys');
      return;
    }
    // Why the last session ended: told by the client as it happened, or read from the session on a fresh page.
    const now = get(session);
    const ended = takeEndedReason() ?? (now.status === 'signed-out' ? now.reason : null);
    if (ended === 'session-ended') notice = t('session.ended');
    if (ended === 'access-removed') notice = t('session.accessRemoved');
    // The workspace asks for a second step now (TBP-1078): said so, and the sign-in asks for it, or to set one up.
    if (ended === 'second-step-required') notice = t('session.secondStepRequired');
    const bridge = getBridge();
    // Back from the company's login, or sent by its portal to start one: finished, or started, here.
    const company = takeCompanyReturn();
    if (company !== null) {
      loading = true;
      ('start' in company ? bridge.companyLogin.start({ connection: company.start }).then((url) => { settled = true; location.assign(url); }) : bridge.companyLogin.finish(company).then((step) => {
          if (!step.done) returning = false;
          return step.done === false && step.next === 'link_required' ? linkFirst(step) : follow(step);
        }))
        .catch((error: unknown) => {
          returning = false;
          fail(error);
        })
        .finally(() => (loading = false));
    }
    // Back from a social provider: its answer finishes here, in the browser that started.
    const answer = takeSocialReturn();
    if (answer !== null) {
      loading = true;
      const provider = takeSocialProvider();
      bridge.social
        .finish(answer)
        .then((step) => {
          if (step.done === false && step.next === 'verify_code') {
            returning = false;
            providerCode = { step, provider };
            return;
          }
          // A step to take here (a workspace, a second step, an email check): the calm state gives way to it.
          if (!step.done) returning = false;
          if (step.done === false && step.next === 'verify_email' && provider !== null) checkReason = t('code.providerCheck', { provider: providerName(provider) });
          return follow(step);
        })
        .catch((error: unknown) => {
          returning = false;
          if (isBridgeError(error, 'cancelled')) notice = t('passkey.cancelled');
          // No account for the address: one click makes one with the same provider, when the app takes sign-ups.
          else if (isBridgeError(error) && error.code === 'no_account' && PROVIDERS.includes(error.reason as SocialProvider)) {
            noAccountWith = error.reason as SocialProvider;
            notice = t('social.noAccount');
          } else fail(error);
        })
        .finally(() => (loading = false));
    }
    bridge.signIn
      .options()
      .then(async (found) => {
        options = found;
        // Bridge's own page, opened for an app whose users sign in in the app, with no sign-in request: on to the app's
        // sign-in page. A request (an app, a program, an assistant) is always signed in here.
        // Back from a company's login or a social provider, the request this page signs in for is held at Bridge with the
        // answer (the page no longer holds it): the finish goes on here, never sent to the app's own sign-in page meanwhile.
        if (config?.signInRequests && company === null && answer === null) {
          const away = hostedPageRedirect(found, location.href, (await bridge.request.current()) !== null);
          if (away !== null) {
            settled = true;
            location.replace(away);
            return;
          }
        }
        if (!found.methods.includes('passkeys')) return;
        passkeySupported = await bridge.passkeys.supported();
        if (passkeySupported) void startAutofill();
      })
      .catch(() => undefined)
      .finally(() => (optionsPending = false));
  });

  onDestroy(() => {
    releaseHold?.();
    releaseHold = null;
    holdSignInPage(false);
    destroyed = true;
    // An autofill wait must not outlive the form; a wait another form owns now is left alone (TBP-1103).
    if (autofillOwner === autofillMark) {
      autofillOwner = null;
      void getBridge().passkeys.cancel();
    }
  });

  /** Signs in with a passkey from the browser's dialog: a phone, a security key, or this device. */
  async function signInWithPasskey() {
    if (loading) return;
    failure = null;
    notice = null;
    loading = true;
    try {
      await follow(await getBridge().passkeys.signIn({ ...(email.trim() ? { email: email.trim() } : {}), ...(workspace ? { workspace } : {}) }));
    } catch (error) {
      if (isBridgeError(error, 'cancelled')) notice = t('passkey.cancelled');
      // On Bridge's own page a passkey belongs to the app's sign-in page: the person is taken there.
      else if (continueOnAppPage(error)) notice = t('passkey.handover');
      // Bridge's page with related origins (TBP-873) in a browser that does not support them (Firefox): the browser refuses
      // the app's passkey domain here, and the person goes on to the app's own sign-in page, as without them.
      else if (isBridgeError(error, 'origin-not-allowed') && config?.signInRequests && options?.signIn?.url && /^https:\/\//.test(options.signIn.url)) {
        notice = t('passkey.handover');
        location.assign(options.signIn.url);
      } else fail(error);
    } finally {
      loading = false;
    }
  }

  /**
   * Signed in. Where the app offers passkeys, Bridge is asked first whether to offer one (TBP-536); then on. Asked here,
   * while the step the person is on still shows, so nothing comes in between when there is nothing to offer (TBP-1060).
   */
  async function finish() {
    if (!offering && options?.passkeyOffer !== undefined && passkeySupported) {
      const offer = await getBridge().passkeys.offer().catch(() => null);
      if (offer !== null && (offer.offer || offer.automatic)) {
        offering = true;
        return;
      }
    }
    await goOn();
  }

  /** The way into the app once signed in: until it has opened, a workspace list keeps its chosen row busy (TBP-1060). */
  let leaving: Promise<void> | null = null;

  function goOn(): Promise<void> {
    offering = false;
    settled = true;
    if (onSignIn) {
      onSignIn();
      return Promise.resolve();
    }
    const back = readReturnTo(page.url.href, config?.returnToParam);
    // Settled either way: a navigation the guard starts meanwhile (signed in on the sign-in page) may replace this one.
    leaving = goto(back ?? config?.afterSignIn ?? '/', { invalidateAll: true }).catch(() => undefined);
    return leaving;
  }

  function fail(error: unknown) {
    failureKind = isBridgeError(error) ? error.kind : null;
    onError?.(error);
    // The password was right but is in a public leak, on Refuse: no session; a new password is the way on.
    if (isBridgeError(error, 'password-change-required') && email.trim() !== '') {
      failure = null;
      leaked = { mode: 'refuse', then: null };
      return;
    }
    failure = errorMessage(error, t, 'login.error.invalidCredentials');
  }

  /** Sends the browser to the company's login: by the work email typed, or for a workspace that requires it. */
  async function startCompany(input: { email: string } | { workspace: string }) {
    if (loading) return;
    failure = null;
    notice = null;
    loading = true;
    try {
      const url = await getBridge().companyLogin.start(input);
      settled = true;
      location.assign(url);
    } catch (error) {
      if (isBridgeError(error) && error.code === 'no_company_login') failure = t('company.none');
      else fail(error);
    } finally {
      loading = false;
    }
  }

  /** An account already holds the address: sign in the usual way once, and the company's login is linked then. */
  function linkFirst(step: CompanyLinkRequired) {
    second = null;
    choice = null;
    ssoMode = false;
    email = step.email;
    notice = t('company.linkFirst', { company: step.name });
  }

  async function follow(step: SignInStep) {
    // Signed in with a password from a public leak, on Warn: offer to change it before going on.
    if (step.done && step.passwordLeaked === true && leaked === null) {
      releaseHold?.();
      releaseHold = holdForLeak();
      second = null;
      choice = null;
      leaked = { mode: 'warn', then: () => void followAfterLeak(step) };
      return;
    }
    await followAfterLeak(step);
  }

  async function followAfterLeak(step: SignInStep) {
    leaked = null;
    releaseHold?.();
    releaseHold = null;
    // A provider the person tried first is now linked to this account: said once, before anything else.
    if (step.done && step.linked !== undefined && afterLinked === null) {
      // Said once as a notice where the person goes on to, not a page with Continue (TBP-1055). The hosted page's
      // hand-off to another app keeps the page: the notice would not reach the app there.
      afterLinked = step;
      if (step.handoff !== undefined) {
        linkedName = step.linked.name;
        return;
      }
      showNotice(t('social.linked', { provider: step.linked.name }));
    }
    const held = heldReturn(step);
    if (held !== null) {
      heldBack = held;
      settled = true;
    } else if (handOff(step)) {
      settled = true;
    } else if (step.done) {
      await finish();
    } else if (step.next === 'verify_email') {
      second = null;
      choice = null;
      checkEmail = step.email;
    } else if (step.next === 'workspace') {
      second = null;
      choice = { workspaces: step.workspaces, choose: step.choose };
    } else {
      choice = null;
      second = step;
    }
  }

  /**
   * What blocks the form, under each field (TBP-1085, TBP-1103): our own messages, never the browser's bubble. A message
   * shows while the field still holds what was checked; typing in the field clears it.
   */
  const checks = new FieldChecks();
  /** The email and password form, whose email field the "Email me a code / link" row under it checks. */
  let passwordForm = $state<HTMLFormElement | null>(null);
  const emailProblem = $derived(checks.of('email', email));
  const passwordProblem = $derived(checks.of('password', password));

  /**
   * Reads what the fields hold (a browser that filled saved details in may not have told the page yet) and checks them.
   * Answers whether the form may be sent; if not, the messages show and the cursor is on the first field to fix.
   */
  function checkFields(form: HTMLFormElement, fields: { password?: boolean } = {}): boolean {
    email = fieldValue(form, 'email') ?? email;
    if (fields.password) password = fieldValue(form, 'password') ?? password;
    const username = byUsername && fields.password === true;
    return checks.check(
      form,
      {
        email: !email.trim() ? t(username ? 'form.usernameMissing' : 'form.emailMissing') : !username && !looksLikeEmail(email) ? t('profile.email.invalid') : undefined,
        password: fields.password && !password ? t('form.passwordMissing') : undefined,
      },
      { email, password },
    );
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (loading) return;
    if (!checkFields(event.currentTarget as HTMLFormElement, { password: true })) return;
    failure = null;
    failureKind = null;
    notice = null;
    loading = true;
    try {
      await follow(await getBridge().signIn.start({ ...(byUsername ? { email: '', username: email.trim() } : { email: email.trim() }), password, ...(workspace ? { workspace } : {}) }));
    } catch (error) {
      // The password is right, but the app's rules changed: a link to choose a new one is on its way.
      // An expired password says so; either way the link is on its way.
      if (isPasswordChangeRequired(error)) mustChoose = isPasswordExpired(error) ? 'expired' : 'asked';
      else fail(error);
    } finally {
      loading = false;
    }
  }

  /** Sends the link to choose a new password again. The answer is the same whether or not the address has an account. */
  async function resendChoose() {
    if (loading || !email.trim()) return;
    loading = true;
    try {
      await getBridge().password.forgot(email.trim(), { username: byUsername });
      mustChoose = 'resent';
    } catch (error) {
      fail(error);
    } finally {
      loading = false;
    }
  }

  /** Asks for a sign-in link to the address typed. The answer is the same whether or not it has an account. */
  async function sendLink(event?: Event) {
    event?.preventDefault();
    if (loading) return;
    // The form's own Enter or button checks its field. The "Email me a code / link" row under the password form checks that
    // form's email field, and says under it what is missing: the row is never greyed out waiting for an address (TBP-1284,
    // as TBP-1103 for the submit buttons: a browser that filled the field in may not have told the page yet).
    const form = event?.currentTarget instanceof HTMLFormElement ? event.currentTarget : passwordForm;
    if (form ? !checkFields(form) : !email.trim()) return;
    failure = null;
    notice = null;
    loading = true;
    try {
      if (codeOffered) codeStep = await getBridge().emailCode.request(email.trim());
      else {
        await getBridge().magicLink.start(email.trim());
        linkSent = true;
      }
    } catch (error) {
      fail(error);
    } finally {
      loading = false;
    }
  }

  async function choose(id: string) {
    if (choice === null) return;
    // A workspace that requires its company login: this sign-in goes through it for that workspace.
    if (choice.workspaces.find((each) => each.id === id)?.needs === 'required_connection') {
      choice = null;
      await startCompany({ workspace: id });
      return;
    }
    try {
      await follow(await choice.choose(id));
      // Going on into the app (or handed to it): the list stays with its row busy until the app's page replaces it, never
      // a blank page with a spinner in between (TBP-1060). Whichever navigation gets there, this page is left.
      if (settled) {
        await leaving;
        await new Promise<void>(() => {});
      }
    } catch (error) {
      choice = null;
      fail(error);
    }
  }

  // TBP-998: the workspace requires sign-in by code. Read without the newer auth-core's type, so an older one still compiles:
  // it gives no reason, and the second step's own email screen is shown, which works the same.
  const workspaceCode = $derived(second !== null && (second as { readonly reason?: unknown }).reason === 'workspace_code');

  // TBP-996: what the credentials step shows after its email form, and whether the one "or" sits between them.
  const stepOpen = $derived(!linkSent && !ssoMode);
  const emailFormShown = $derived(stepOpen && (passwordOffered || linkOffered));
  const passkeyButton = $derived(stepOpen && passkeysOffered);
  const linkButton = $derived(stepOpen && passwordOffered && linkOffered);
  const companyButton = $derived(stepOpen && companyOffered);
  const socialButtons = $derived(stepOpen && social.length > 0);
  // TBP-1216: "Sign in with your phone", as the app chose to show it. A TV-like screen opens on the code (`option`), `only`
  // shows no form; on the way to the code page, or signing in for another app's request, the form as usual.
  const phoneMode = $derived(phoneSignInOf(options));
  let tvLike = $state(false);
  /** A phone-sized screen: the button is not shown there (the phone is what approves). */
  let phoneSized = $state(false);
  /** Opened or closed by the person; null: as the page opens. */
  let phoneOpen = $state<boolean | null>(emailChosen() ? false : null);
  const opening = $derived(firstView(phoneMode, { tvLike, toCodePage: isCodePage(readReturnTo(page.url.href, config?.returnToParam), authBase), forRequest: config?.signInRequests === true }));
  const phoneShown = $derived(preview === undefined && (phoneOpen ?? opening === 'code'));
  const phoneButton = $derived(stepOpen && !phoneSized && (preview !== undefined ? phoneMode === 'option' || phoneMode === 'only' : opening === 'form-with-button' || (opening === 'code' && phoneMode === 'option')));
  onMount(() => {
    tvLike = isTvLike();
    const small = typeof window.matchMedia === 'function' ? window.matchMedia('(max-width: 40rem)') : null;
    phoneSized = small?.matches === true;
    const changed = () => (phoneSized = small?.matches === true);
    small?.addEventListener?.('change', changed);
    return () => small?.removeEventListener?.('change', changed);
  });
  const buttonsShown = $derived(phoneButton || passkeyButton || linkButton || companyButton || socialButtons || (noAccountWith !== null && options?.signUp !== false && !linkSent));
</script>

{#if offering}
  <PasskeyOffer onDone={goOn} {messages} class={className} {style} />
{:else if linkedName !== null}
  <AuthFormWrapper heading={null} class={className} {style} data-bridge-sign-in-step="linked" {...rest}>
    <Alert variant="success">{t('social.linked', { provider: linkedName })}</Alert>
    <button type="button" class="bridge-btn bridge-btn-primary" data-bridge-linked-continue onclick={() => { linkedName = null; const step = afterLinked; if (step === null) finish(); else void followAfterLeak(step); }}>{t('secondStep.continue')}</button>
  </AuthFormWrapper>
{:else if heldBack !== null}
  <ReturnContinue url={heldBack} {messages} class={className} {style} {...rest} />
{:else if mustChoose !== null}
  <AuthFormWrapper heading={t('login.passwordChangeHeading')} class={className} {style} data-bridge-sign-in-step="password-change" {...rest}>
    {#if failure}<Alert variant="error">{failure}</Alert>{/if}
    <Alert variant="info">{mustChoose === 'resent' ? t('login.passwordChangeSent') : mustChoose === 'expired' ? t('login.passwordExpired') : t('login.passwordChange')}</Alert>
    <button type="button" class="bridge-btn bridge-btn-secondary" data-bridge-password-change-resend onclick={resendChoose} disabled={loading}>
      {#if loading}<Spinner size={16} />{/if} {t('login.passwordChangeResend')}
    </button>
    <div class="bridge-form-footer">
      <a href={forgotPasswordHref ?? `${authBase}/forgot-password`} class="bridge-link">{t('login.forgotPassword')}</a>
    </div>
  </AuthFormWrapper>
{:else if settled && choice === null}
  <AuthFormWrapper heading={null} class={className} {style} {...rest}>
    <div class="bridge-auth-settling" data-bridge-auth-settling>
      <Spinner size={24} />
      <span>{t('login.submitting')}</span>
    </div>
  </AuthFormWrapper>
{:else if leaked !== null}
  <LeakedPasswordStep email={email.trim()} mode={leaked.mode} onNotNow={() => leaked?.then?.()} class={className} {style} {messages} />
{:else if checkEmail !== null}
  <CheckYourEmail email={checkEmail} reason={checkReason} {onSignIn} class={className} {style} {messages}>
    {#snippet footer()}
      <!-- Link required (D24): an address that already has an account signs in the way it always does, here, on this page and
           its sign-in request, so the provider tried first is linked as the sign-in finishes. Inside the card, under its text (TBP-1064). -->
      <p class="bridge-step-desc" data-bridge-check-email-sign-in>
        {t('signup.loginPrompt')} <button type="button" class="bridge-link" onclick={() => (checkEmail = null)}>{t('signup.loginLink')}</button>
      </p>
    {/snippet}
  </CheckYourEmail>
{:else if providerCode}
  <!-- TBP-1064: the provider did not confirm the address, so it is checked once, by the app's own code, right here. -->
  <EmailCodeScreen
    email={providerCode.step.email}
    resendIn={providerCode.step.resendIn}
    reason={providerCode.provider === null ? null : t('code.providerCheck', { provider: providerName(providerCode.provider) })}
    verify={async (code) => {
      if (providerCode === null) return;
      // Held while it finishes, as a provider's return is: the app's own guard must not move on before the passkey offer.
      loading = true;
      try {
        const next = await providerCode.step.verify(code);
        providerCode = null;
        await follow(next);
      } finally {
        loading = false;
      }
    }}
    resend={async () => {
      if (providerCode === null) return 60;
      providerCode = { ...providerCode, step: await providerCode.step.resend() };
      return providerCode.step.resendIn;
    }}
    onBack={() => (providerCode = null)}
    class={className}
    {style}
    {messages}
    data-bridge-sign-in-step="provider-code"
  />
{:else if codeStep}
  <EmailCodeScreen
    email={codeStep.email}
    resendIn={codeStep.resendIn}
    verify={async (code) => {
      if (codeStep === null) return;
      const next = await codeStep.verify(code);
      codeStep = null;
      await follow(next);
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
    data-bridge-sign-in-step="email-code"
  />
{:else if second && second.next === 'second_step' && workspaceCode}
  <!-- TBP-998: the workspace requires sign-in by code: the code screen a sign-in by code shows, not the second step's. -->
  <EmailCodeScreen
    email={second.email ?? ''}
    resendIn={second.resendIn ?? 60}
    verify={async (code) => {
      if (second === null || second.next !== 'second_step') return;
      await follow(await second.verify(code));
    }}
    resend={async () => {
      if (second === null || second.next !== 'second_step') return 60;
      const next = await second.resend();
      await follow(next);
      return next.done === false && next.next === 'second_step' ? (next.resendIn ?? 60) : 60;
    }}
    onBack={() => (second = null)}
    class={className}
    {style}
    {messages}
    data-bridge-sign-in-step="workspace-code"
  />
{:else if second}
  <SecondStepForm step={second} onStep={(next) => void follow(next)} class={className} {style} {messages} />
{:else if choice}
  <AuthFormWrapper heading={t('workspace.chooseHeading')} class={className} {style} data-bridge-sign-in-step="workspace" {...rest}>
    <WorkspaceChooser workspaces={choice.workspaces} onChoose={choose} {messages} />
  </AuthFormWrapper>
{:else if optionsPending && !returning}
  <AuthFormWrapper heading={heading === undefined ? t('login.heading') : heading} {headingSnippet} class={className} {style} data-bridge-sign-in-step="loading" {...rest}>
    <div class="bridge-auth-settling" data-bridge-auth-settling role="status"><Spinner size={24} /></div>
  </AuthFormWrapper>
{:else if returning}
  <AuthFormWrapper heading={null} class={className} {style} data-bridge-sign-in-step="returning" {...rest}>
    <div class="bridge-auth-settling" data-bridge-auth-settling role="status">
      <Spinner size={24} />
      <span>{t('login.submitting')}</span>
    </div>
  </AuthFormWrapper>
{:else if phoneShown}
  <DeviceSignIn class={className} {style} {messages} onUseEmail={phoneMode === 'only' ? undefined : () => { chooseEmail(); phoneOpen = false; }} onSignedIn={() => void goOn()} data-bridge-sign-in-step="phone" />
{:else}
  <AuthFormWrapper
    heading={heading === undefined ? t('login.heading') : heading}
    {headingSnippet}
    logo={showLogo ? (options?.app.logo ?? null) : null}
    class={className}
    {style}
    data-bridge-sign-in-step="credentials"
    {...rest}
  >
    {#if notice}<Alert variant="info">{notice}</Alert>{/if}
    {#if failure}
      <Alert variant="error" data-error-kind={failureKind}>
        {failure}
        {#if support}
          <span class="bridge-support-contact" data-bridge-support-contact>{t('login.suspended.contact')} <a href={support.href} class="bridge-link" rel="noopener noreferrer" target={support.href.startsWith('mailto:') ? undefined : '_blank'}>{support.label}</a></span>
        {/if}
      </Alert>
    {/if}
    {#if ssoMode}
      <form novalidate onsubmit={(event) => { event.preventDefault(); if (!loading && checkFields(event.currentTarget)) void startCompany({ email: email.trim() }); }} data-bridge-sso-form>
        <p class="bridge-step-desc">{t('company.emailPrompt')}</p>
        <div class="bridge-form-group">
          <label for="login-sso-email">{t('field.email')}</label>
          <input id="login-sso-email" name="email" type="email" autocomplete="username" placeholder={t('placeholder.email')} required bind:value={email} disabled={loading} aria-invalid={emailProblem ? 'true' : undefined} aria-describedby={emailProblem ? 'login-sso-email-problem' : undefined} />
          <FieldError id="login-sso-email-problem" field="email" message={emailProblem} />
        </div>
        <button type="submit" class="bridge-btn bridge-btn-primary" data-bridge-sso-continue disabled={loading}>
          {#if loading}<Spinner size={16} />{/if} {t('company.continue')}
        </button>
        <div class="bridge-forgot-row">
          <button type="button" class="bridge-link" data-bridge-sso-back onclick={() => { ssoMode = false; failure = null; checks.clear(); }}>{t('company.back')}</button>
        </div>
      </form>
    {:else if linkSent}
      <Alert variant="info">{t('magicLink.sent')}</Alert>
    {:else if passwordOffered}
      <form novalidate onsubmit={submit} bind:this={passwordForm}>
        <div class="bridge-form-group">
          {#if byUsername}
            <label for="login-email">{t('field.username')}</label>
            <input id="login-email" name="email" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" required bind:value={email} disabled={loading} aria-invalid={emailProblem ? 'true' : undefined} aria-describedby={emailProblem ? 'login-email-problem' : undefined} data-bridge-sign-in-username />
          {:else}
          <label for="login-email">{t('field.email')}</label>
          <input
            id="login-email"
            name="email"
            type="email"
            autocomplete={emailAutocomplete}
            placeholder={t('placeholder.email')}
            required
            bind:value={email}
            disabled={loading}
            aria-invalid={emailProblem ? 'true' : undefined}
            aria-describedby={emailProblem ? 'login-email-problem' : undefined}
          />
          {/if}
          <FieldError id="login-email-problem" field="email" message={emailProblem} />
        </div>
        <div class="bridge-form-group">
          <label for="login-password">{t('field.password')}</label>
          <PasswordInput
            id="login-password"
            name="password"
            autocomplete="current-password"
            placeholder={t('placeholder.password')}
            required
            bind:value={password}
            disabled={loading}
            showLabel={t('action.showPassword')}
            hideLabel={t('action.hidePassword')}
            aria-invalid={passwordProblem ? 'true' : undefined}
            aria-describedby={passwordProblem ? 'login-password-problem' : undefined}
          />
          <FieldError id="login-password-problem" field="password" message={passwordProblem} />
        </div>
        <button type="submit" class="bridge-btn bridge-btn-primary" disabled={loading}>
          {#if loading}<Spinner size={16} /> {t('login.submitting')}{:else}{t('login.submit')}{/if}
        </button>
        {#if showForgotPassword}
          <div class="bridge-forgot-row">
            <a href={forgotPasswordHref ?? `${authBase}/forgot-password`} class="bridge-link" data-bridge-forgot-link onclick={() => carryEmail(email)}>{t('login.forgotPassword')}</a>
          </div>
        {/if}
      </form>
    {:else if linkOffered}
      <form novalidate onsubmit={sendLink} data-bridge-magic-link-form>
        <div class="bridge-form-group">
          <label for="login-email">{t('field.email')}</label>
          <input
            id="login-email"
            name="email"
            type="email"
            autocomplete={emailAutocomplete}
            placeholder={t('placeholder.email')}
            required
            bind:value={email}
            disabled={loading}
            aria-invalid={emailProblem ? 'true' : undefined}
            aria-describedby={emailProblem ? 'login-email-problem' : undefined}
          />
          <FieldError id="login-email-problem" field="email" message={emailProblem} />
        </div>
        <button type="submit" class="bridge-btn bridge-btn-primary" data-bridge-magic-link-send disabled={loading}>
          {#if loading}<Spinner size={16} />{/if} {codeOffered ? t('magicLink.sendCode') : t('magicLink.send')}
        </button>
      </form>
    {:else if passkeysOffered}
      <form novalidate onsubmit={(event) => { event.preventDefault(); showPressed(event.currentTarget); void signInWithPasskey(); }} data-bridge-passkey-form>
        <div class="bridge-form-group">
          <label for="login-email">{t('field.email')}</label>
          <input id="login-email" name="email" type="email" autocomplete={emailAutocomplete} placeholder={t('placeholder.email')} bind:value={email} disabled={loading} />
        </div>
      </form>
    {/if}

    <!--
      TBP-996: as the sign-in screen shipped on the hosted page (bridge-svelte 0.x LoginForm) draws it: the email form, one "or",
      then every other way as a full-width row. Never an "or" between two buttons.
    -->
    {#if buttonsShown}
      {#if emailFormShown}<div class="bridge-divider" data-bridge-sign-in-or>{t('magicLink.or')}</div>{/if}
      <div class="bridge-sign-in-buttons" data-bridge-sign-in-buttons>
        {#if phoneButton}
          <div class="bridge-sso-row">
            <button type="button" class="bridge-btn bridge-btn-secondary bridge-sso-btn" data-bridge-phone-sign-in onclick={() => { if (preview === undefined) phoneOpen = true; }} disabled={loading}>
              <svg class="bridge-way-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="2" width="12" height="20" rx="2"/><path d="M11 18h2"/></svg>
              {t('phone.button')}
            </button>
          </div>
        {/if}
        {#if passkeyButton}
          <div class="bridge-sso-row">
            <button type="button" class="bridge-btn {emailFormShown ? 'bridge-btn-secondary' : 'bridge-btn-primary'} bridge-sso-btn" data-bridge-passkey-sign-in onclick={signInWithPasskey} disabled={loading}>
              <PasskeyIcon />
              {t('passkey.signIn')}
            </button>
          </div>
        {/if}
        {#if linkButton}
          <div class="bridge-sso-row">
            <button type="button" class="bridge-btn bridge-btn-secondary bridge-sso-btn" data-bridge-magic-link-send onclick={sendLink} disabled={loading}>
              <svg class="bridge-way-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>
              {codeOffered ? t('magicLink.sendCode') : t('magicLink.send')}
            </button>
          </div>
        {/if}
        {#if noAccountWith !== null && options?.signUp !== false && !linkSent}
          <div data-bridge-social-create>
            <ProviderButtons providers={[noAccountWith]} intent="sign-up" wording="sign-up" disabled={loading} onError={(message, error) => { failure = message; onError?.(error); }} {messages} />
            <!-- This button makes an account, so it is a sign-up (owner, 2 Dec, TBP-1081): the app's terms line, as on the sign-up form. -->
            <TermsNotice notice={options?.signUpNotice} appName={options?.app.name} {messages} />
          </div>
        {/if}
        {#if companyButton}
          <div class="bridge-sso-row">
            <button type="button" class="bridge-btn bridge-btn-secondary bridge-sso-btn" data-bridge-sso-sign-in onclick={() => { ssoMode = true; failure = null; notice = null; checks.clear(); }} disabled={loading}>
              <svg class="bridge-way-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z"/><path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2"/><path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2"/><path d="M10 6h4M10 10h4M10 14h4M10 18h4"/></svg>
              {t('company.signIn')}
            </button>
          </div>
        {/if}
        {#if socialButtons}
          <SocialButtons providers={social} disabled={loading} onError={(message, error) => { failure = message; onError?.(error); }} {messages} />
        {/if}
      </div>
    {/if}

    {#if footer}
      {@render footer()}
    {:else if signUpShown}
      <div class="bridge-form-footer">
        {t('login.signupPrompt')} <a href={signupHref ?? `${authBase}/sign-up`} class="bridge-link">{t('login.signupLink')}</a>
      </div>
    {/if}
  </AuthFormWrapper>
{/if}
