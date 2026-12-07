<!--
  Sign up with email and password. Nothing is made until the person proves
  the address: Bridge emails a link to the app's verify-email page, which
  finishes the sign-up in this browser and signs in in the tab the link
  opened. This tab is told, and goes on signed in too (or, when the session
  lives in that tab only, says so). The answer is the same whether or not
  the address already has an account, so the form never says which.

  On an app set to codes, the form asks for the address (and names) first:
  Bridge emails a six-digit code, typed here on a code screen, and then, when
  the app takes passwords, the person chooses one against the app's
  checklist. The sign-up finishes signed in, in this tab.

  Passkey first (TBP-862): on an app with passkeys, in a browser that can make
  them, the step after the code is "Create a passkey", with "Set a password
  instead" underneath (or, on an app without passwords, going on without one).
  A passkey made here is the account's only credential: no password at all.
  Where the browser cannot make passkeys, the password is asked as before.

  With `invite`, it signs the person up from an invite instead: the invite's
  link proved the address, so there is no email field and no email to wait
  for, and the person lands signed in, in the inviting workspace.

  Login security: when the app's sign-up protection is on Block, the form
  runs the invisible bot check (Cloudflare Turnstile) and sends its answer;
  it also sends how long the form took and a field people never see, which
  Bridge scores on its servers. A password from a public data leak is
  refused, or on Warn taken once the person confirms. A meter shows how
  strong the password is, never "strong" for one the app's rules refuse.
-->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import { onDestroy, onMount, tick } from 'svelte';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { emailConfirmationOf, hostedPageRedirect, isBridgeError, type SignInOptions, type SignUpFields, type SignInStep, type SignUpCodeStep, type WorkspaceChoice } from '@nebulr-group/bridge-auth-core';
  import { getBridge, peekConfig } from '../../core/client.js';
  import type { BridgeMessages } from '../../core/config.js';
  import { errorMessage, translator } from '../../core/i18n.js';
  import { onSignUpFinished } from '../../core/link-relay.js';
  import { session } from '../../core/stores.js';
  import AuthFormWrapper from '../shared/AuthFormWrapper.svelte';
  import Alert from '../shared/Alert.svelte';
  import Spinner from '../shared/Spinner.svelte';
  import PasswordInput from '../shared/PasswordInput.svelte';
  import PasswordHint from '../shared/PasswordHint.svelte';
  import FieldError from '../shared/FieldError.svelte';
  import { passwordHintOf } from '../../core/password-hint.js';
  import { FieldChecks } from '../../core/field-checks.svelte.js';
  import { fieldValue, looksLikeEmail, numbersOnly } from '../../core/form-check.js';
  import TermsNotice from '../shared/TermsNotice.svelte';
  import SocialButtons from './SocialButtons.svelte';
  import BotCheck from './BotCheck.svelte';
  import PasswordStrength from '../shared/PasswordStrength.svelte';
  import { botAnswer } from '../../core/login-security.js';
  import EmailCodeScreen from './EmailCodeScreen.svelte';
  import SecondStepForm from './SecondStepForm.svelte';
  import WorkspaceChooser from './WorkspaceChooser.svelte';
  import ReturnContinue from './ReturnContinue.svelte';
  import { handOff, heldReturn } from './finish-link.js';

  /** Where a visit came from: campaign tags as strings, and the visitor's marketing consent (auth-core's sign-up attribution). */
  interface SignUpAttribution {
    readonly first: Readonly<Record<string, string>>;
    readonly last?: Readonly<Record<string, string>>;
    readonly marketingConsent: boolean;
  }

  interface Props extends HTMLAttributes<HTMLDivElement> {
    heading?: string | null;
    headingSnippet?: Snippet;
    /** Show the app's logo (from its App Properties in the dashboard) above the form. @default true; `false` when your page draws it itself */
    showLogo?: boolean;
    /** Ask for first and last name. @default true */
    showNameFields?: boolean;
    /**
     * The new person's own workspace: `true` makes one with no name yet,
     * `'ask'` asks for its name, `false` makes none. @default true
     */
    workspace?: boolean | 'ask';
    /**
     * An invite's token: sign the person up from the invite. The address is
     * the invite's, so no email field is shown and no email is sent.
     */
    invite?: string;
    /** With `invite`: called once signed in. Without it, the page goes to `auth.afterSignIn`. */
    onSignIn?: () => void;
    showLoginLink?: boolean;
    loginHref?: string;
    /**
     * Where the visit came from, sent with the sign-up for your sign-up reports: campaign tags and the visitor's
     * marketing consent. A function is read when the form is sent. Leave out for none.
     */
    attribution?: SignUpAttribution | (() => SignUpAttribution | undefined);
    /**
     * The sign-in request this page answers for a CLI or an assistant being connected, if any (a function is read when the
     * form is sent). The address is then proved by an emailed code typed here, whatever the app's emails carry, so the
     * sign-up works whichever device reads the email; the request is approved after, as before. Leave out for none.
     */
    connectRequest?: string | (() => string | undefined | null);
    /**
     * The plan the new workspace starts on, by its key: a plan-specific sign-up link. Bridge applies it when the app
     * offers that plan, and otherwise ignores it. @default the page address's `signupPlan` (or `plan`), if any
     */
    plan?: string;
    /**
     * With a plan, which of its prices: its currency (`EUR`) and interval (`month`), both or neither.
     * @default the page address's `signupCurrency` (or `currency`) and `signupRecurrenceInterval` (or `recurrenceInterval`)
     */
    currency?: string;
    interval?: 'day' | 'week' | 'month' | 'year';
    /** Called once the email is sent. */
    onSent?: (email: string) => void;
    onError?: (error: unknown) => void;
    footer?: Snippet;
    /**
     * Whether the password strength meter shows under the new password (TBP-1086). Default true; the app's own setting
     * (Bridge's `passwordStrength`, sent as `password.strengthMeter`) can hide it too. Leave it out with `false`, or place the
     * PasswordStrength component yourself.
     */
    passwordStrength?: boolean;
    messages?: BridgeMessages;
    /**
     * Draws the form for these sign-in options (as `signIn.options()` answers them) and asks Bridge for nothing: no
     * options, no passkey wait, no provider return. A picture of the form, such as a dashboard's preview of the sign-in
     * page; put it where nobody can use it (`inert`). @default none: the form asks Bridge for the app's options
     */
    preview?: SignInOptions;
    /** With `preview`: the fields the sign-up asks, as `signUp.fields()` answers them. @default first and last name, optional */
    previewFields?: SignUpFields;
  }

  let {
    heading = undefined,
    headingSnippet,
    showLogo = true,
    showNameFields = true,
    workspace = true,
    invite = undefined,
    onSignIn,
    showLoginLink = true,
    loginHref = undefined,
    attribution = undefined,
    connectRequest = undefined,
    plan = undefined,
    currency = undefined,
    interval = undefined,
    onSent,
    onError,
    footer,
    passwordStrength = true,
    messages,
    preview = undefined,
    previewFields = undefined,
    class: className,
    style,
    ...rest
  }: Props = $props();

  const t = $derived(translator(messages));

  function attributionOf(): { attribution?: SignUpAttribution } {
    const given = typeof attribution === 'function' ? attribution() : attribution;
    return given === undefined ? {} : { attribution: given };
  }

  function connectRequestOf(): { connectRequest?: string } {
    const given = typeof connectRequest === 'function' ? connectRequest() : connectRequest;
    return typeof given === 'string' && given !== '' ? { connectRequest: given } : {};
  }

  /** The plan to sign up for: the `plan` prop, else the address's `signupPlan` or `plan`, as plan-specific links name it. */
  function planOf(): { plan?: string; currency?: string; interval?: 'day' | 'week' | 'month' | 'year' } {
    const params = page.url.searchParams;
    const chosen = plan ?? params.get('signupPlan') ?? params.get('plan') ?? '';
    if (chosen === '') return {};
    const money = currency ?? params.get('signupCurrency') ?? params.get('currency') ?? '';
    const every = (interval ?? params.get('signupRecurrenceInterval') ?? params.get('recurrenceInterval') ?? '').toLowerCase();
    const known = (['day', 'week', 'month', 'year'] as const).find((each) => each === every);
    return money === '' || known === undefined ? { plan: chosen } : { plan: chosen, currency: money, interval: known };
  }
  const config = peekConfig();
  const authBase = config?.authBase ?? '/auth';
  /** The sign-in page as an address, with this page's query (a hosted sign-in's request): where a provider's answer is finished. */
  function signInPage(): string {
    const at = new URL(loginHref ?? `${authBase}/sign-in`, page.url.href);
    if (at.search === '') at.search = page.url.search;
    return `${at.origin}${at.pathname}${at.search}`;
  }

  let email = $state('');
  let password = $state('');
  let firstName = $state('');
  let lastName = $state('');
  let workspaceName = $state('');
  let loading = $state(false);
  let failure = $state<string | null>(null);
  let sentTo = $state<string | null>(null);
  let options = $state<SignInOptions | null>(null);
  /** Until the app's options are read (or could not be): the form is not drawn with guessed fields, which would show a password
      field to a code app or leave out the providers for a moment (TBP-1083). An invite and a preview are drawn at once. */
  let optionsPending = $state(preview === undefined && !invite);
  /** The bot check's answer, when the app asks for one; a new one is made after each sign-up sent. */
  const bot = botAnswer();
  let botRound = $state(0);
  // A preview loads no bot check: it is invisible on the page, and the preview starts nothing.
  const botCheck = $derived(invite || preview !== undefined ? undefined : options?.botCheck);
  /** A field people never see: a script that fills in every field fills it in too. */
  let website = $state('');
  let openedAt = Date.now();
  /** The password Bridge said is in a public leak, on Warn: the person may use it anyway. */
  let leakedFor = $state<string | null>(null);
  const confirmLeak = $derived(leakedFor !== null && leakedFor === password);
  // The app's user fields: which built-in ones the form asks, and the app's own that are on. Until read: as before.
  let fields = $state<SignUpFields | null>(null);
  let username = $state('');
  let phoneNumber = $state('');
  let ownValues = $state<Record<string, string>>({});
  const asked = $derived(fields?.builtIn ?? { firstName: 'optional', lastName: 'optional', username: 'off', phoneNumber: 'off' });
  const askFirst = $derived(showNameFields && asked.firstName !== 'off');
  const askLast = $derived(showNameFields && asked.lastName !== 'off');
  type OwnField = SignUpFields['own'][number];
  /** What each own field takes: the right keypad on a phone; numbers only as typed (numbersOnly); never type="number" (its spinner). */
  const inputOf = (type: OwnField['type']) =>
    type === 'integer' ? { type: 'text', inputmode: 'numeric' as const } : type === 'number' ? { type: 'text', inputmode: 'decimal' as const } : type === 'email' ? { type: 'email' } : type === 'phone' ? { type: 'tel' } : { type: 'text' };
  /** An own field's label as the app's developer typed it, starting with a capital (TBP-1085): "size" shows as "Size". */
  const labelOf = (field: OwnField): string => {
    const label = (field.userLabel || field.label).trim();
    return label.charAt(0).toLocaleUpperCase() + label.slice(1);
  };
  /** Our own check of an own field's value (TBP-1085); Bridge checks it again. */
  function ownProblem(field: OwnField): string | undefined {
    const label = labelOf(field);
    const raw = ownValues[field.label] ?? '';
    if (field.type === 'boolean') return field.asked === 'required' && raw !== 'true' ? t('form.fieldMissing', { label }) : undefined;
    const value = raw.trim();
    if (value === '') return field.asked === 'required' ? t('form.fieldMissing', { label }) : undefined;
    if (field.type === 'integer' && !/^-?[0-9]+$/.test(value)) return t('form.wholeNumber', { label });
    if (field.type === 'number' && !/^-?[0-9]+(\.[0-9]+)?$/.test(value)) return t('form.number', { label });
    if (field.type === 'email' && !looksLikeEmail(value)) return t('form.emailField', { label });
    if (field.type === 'phone' && !/^\+?[0-9 ()-]{5,}$/.test(value)) return t('form.phoneField', { label });
    return undefined;
  }

  // TBP-1085: every field's own message under it, never the browser's bubble; the button is never greyed out waiting for one.
  const checks = new FieldChecks();
  /** What blocks a new password before it is sent: missing, or the first rule it still breaks (TBP-1045). */
  function passwordBlock(): string | undefined {
    if (!password) return t('form.newPasswordMissing');
    const hint = passwordHintOf(options?.password, password, email.trim() || null);
    return hint !== null && hint.kind === 'fix' ? t(hint.key, hint.vars) : undefined;
  }
  /** The app's minimum password length, for the new-password hint (TBP-1042). */
  const minLength = $derived(options?.password?.minLength ?? 8);

  /** Bridge's answer about the password (its rules, a leaked password): under the password field, not at the top. */
  function passwordAnswer(error: unknown): boolean {
    if (!(isBridgeError(error, 'password-leaked') || (isBridgeError(error) && error.code === 'password_rules'))) return false;
    checks.add('password', errorMessage(error, t, 'signup.error.create'), password);
    return true;
  }

  /** An app that offers sign-in links only takes no password: the person signs in by link. */
  const passwordTaken = $derived(options === null || options.methods.includes('password'));
  /** An app set to codes: the address first, its code, then the password (when the app takes one). Never with an invite. */
  const codeApp = $derived(!invite && options !== null && emailConfirmationOf(options) === 'code');
  /** Whether the first form asks for the password: not on a code app, where it comes after the code. */
  const passwordOffered = $derived(passwordTaken && !codeApp);
  /** The sign-up's code, waiting to be typed; then the password it asks for; then the steps that follow. */
  let codeStep = $state<SignUpCodeStep | null>(null);
  let choosingPassword = $state(false);
  /** The code was right, and the app and this browser can make passkeys: one first, or a password instead (TBP-862). */
  let offeringPasskey = $state(false);
  /** Whether to ask for a passkey first: the app offers passkeys and this browser can make them. */
  async function passkeyFirst(): Promise<boolean> {
    return options !== null && options.methods.includes('passkeys') && (await getBridge().passkeys.supported());
  }
  let after = $state<Extract<SignInStep, { next: 'second_step' } | { next: 'second_step_setup' }> | null>(null);
  let choice = $state<{ workspaces: readonly WorkspaceChoice[]; choose: (id: string) => Promise<SignInStep> } | null>(null);
  let heldBack = $state<string | null>(null);
  let settled = $state(false);

  /** Where a finished code sign-up goes: as a sign-in does (the request's return, a workspace, a second step, the app). */
  function follow(step: SignInStep) {
    const held = heldReturn(step);
    if (held !== null) {
      heldBack = held;
      return;
    }
    if (handOff(step)) {
      settled = true;
      return;
    }
    if (step.done) {
      settled = true;
      if (onSignIn) onSignIn();
      else void goto(config?.afterSignIn ?? '/', { invalidateAll: true });
      return;
    }
    codeStep = null;
    choosingPassword = false;
    offeringPasskey = false;
    if (step.next === 'workspace') choice = { workspaces: step.workspaces, choose: step.choose };
    else if (step.next === 'second_step' || step.next === 'second_step_setup') after = step;
  }

  async function verifyCode(code: string) {
    if (codeStep === null) return;
    try {
      follow(await codeStep.verify(code, undefined, { passkeyFirst: await passkeyFirst() }));
    } catch (error) {
      // The code was right: the address is proved, and a passkey comes next, or the password.
      if (isBridgeError(error) && error.code === 'passkey_offered') {
        offeringPasskey = true;
        return;
      }
      if (isBridgeError(error) && error.code === 'password_required') {
        choosingPassword = true;
        return;
      }
      throw error;
    }
  }

  /** Makes the new account's passkey on this device: signed up with it, no password. A closed dialog makes nothing. */
  async function createPasskey() {
    if (loading || codeStep === null) return;
    failure = null;
    loading = true;
    try {
      follow(await codeStep.createPasskey());
    } catch (error) {
      failure = isBridgeError(error, 'cancelled') || isBridgeError(error, 'not-supported') ? t('signup.passkeyFailed') : errorMessage(error, t, 'signup.passkeyFailed');
      onError?.(error);
    } finally {
      loading = false;
    }
  }

  /** On an app without passwords: signed up with neither; the person signs in by email next time. */
  async function withoutPasskey() {
    if (loading || codeStep === null) return;
    failure = null;
    loading = true;
    try {
      follow(await codeStep.finishWithoutPasskey());
    } catch (error) {
      // A field Bridge refused: the username taken, or a value not of its field's type, said as Bridge says it.
      failure = isBridgeError(error) && error.code === 'username_taken' ? t('signup.error.usernameTaken') : isBridgeError(error) && error.code === 'invalid_field' ? error.message : errorMessage(error, t, 'signup.error.create');
      onError?.(error);
    } finally {
      loading = false;
    }
  }

  async function choosePassword(event: SubmitEvent) {
    event.preventDefault();
    if (loading) return;
    const form = event.currentTarget as HTMLFormElement;
    password = fieldValue(form, 'password') ?? password;
    if (!checks.check(form, { password: passwordBlock() }, { password })) return;
    await sendChosenPassword(false);
  }

  /** The password chosen after the code; one from a public leak is caught here too, and on Warn may be used anyway (TBP-85). */
  async function sendChosenPassword(acceptLeaked: boolean) {
    if (loading || codeStep === null) return;
    failure = null;
    loading = true;
    try {
      follow(await codeStep.choosePassword(password, acceptLeaked ? { acceptLeaked: true } : {}));
    } catch (error) {
      leakedFor = isBridgeError(error, 'password-leaked') && error.leakedPasswords === 'warn' && !acceptLeaked ? password : null;
      if (!passwordAnswer(error)) failure = errorMessage(error, t, 'signup.error.create');
      onError?.(error);
    } finally {
      loading = false;
    }
  }
  // An invite is its own way in, whether or not the app takes sign-ups.
  const closed = $derived(!invite && options !== null && !options.signUp);
  /** The email link finished the sign-up in another tab of this browser (link-relay). */
  let confirmed = $state(false);
  let stopRelay: (() => void) | null = null;
  let stopSession: (() => void) | null = null;
  onDestroy(() => {
    stopRelay?.();
    stopSession?.();
  });

  /** Once the link finished the sign-up in another tab: on, signed in, when the session reached this tab too. */
  function afterConfirmed() {
    confirmed = true;
    stopSession?.();
    // The session reaches this tab on its own, in memory mode too (the tabs hand each other the access token): when it does, go on signed in.
    let left = false;
    stopSession = session.subscribe((state) => {
      if (left || state.status !== 'signed-in') return;
      left = true;
      if (onSignIn) onSignIn();
      else void goto(config?.afterSignIn ?? '/', { invalidateAll: true });
    });
  }

  onMount(() => {
    openedAt = Date.now();
    // A preview (TBP-1083): the given options and fields, and nothing asked.
    if (preview !== undefined) {
      options = preview;
      if (previewFields !== undefined) fields = previewFields;
      return;
    }
    const bridge = getBridge();
    if (!invite) {
      bridge.signUp
        .fields()
        .then((found) => {
          fields = found;
        })
        .catch(() => undefined);
    }
    optionsArrived = bridge.signIn
      .options()
      .then(async (found) => {
        // Bridge's own page, opened for an app whose users sign in in the app, with no sign-in request and no invite:
        // on to the app's own sign-in page.
        if (config?.signInRequests && !invite) {
          const away = hostedPageRedirect(found, location.href, (await bridge.request.current()) !== null);
          if (away !== null) {
            location.replace(away);
            return;
          }
        }
        options = found;
      })
      .catch(() => undefined)
      .finally(() => (optionsPending = false));
  });

  /** The app's sign-in options, once asked: they decide which fields the form asks (a code app asks no password at first). */
  let optionsArrived: Promise<unknown> = Promise.resolve();

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (loading) return;
    const form = event.currentTarget as HTMLFormElement;
    // Pressed before the app's options arrived: wait for them, so the form checks the fields it really asks.
    if (options === null) {
      await optionsArrived.catch(() => undefined);
      await tick();
    }
    if (!checkForm(form)) return;
    await send(false);
  }

  /**
   * Reads what the fields hold (a browser that filled saved details in may not have told the page yet, TBP-1103) and checks
   * each one (TBP-1085). Answers whether the form may be sent; if not, each field says what blocks it and the cursor is on the first.
   */
  function checkForm(form: HTMLFormElement): boolean {
    const read = (name: string, value: string): string => fieldValue(form, name) ?? value;
    if (!invite) email = read('email', email);
    if (passwordOffered) password = read('password', password);
    if (askFirst) firstName = read('firstName', firstName);
    if (askLast) lastName = read('lastName', lastName);
    const found: Record<string, string | undefined> = {};
    const values: Record<string, string> = {};
    if (askFirst && !invite) {
      found['firstName'] = asked.firstName === 'required' && !firstName.trim() ? t('form.firstNameMissing') : undefined;
      values['firstName'] = firstName;
    }
    if (askLast && !invite) {
      found['lastName'] = asked.lastName === 'required' && !lastName.trim() ? t('form.lastNameMissing') : undefined;
      values['lastName'] = lastName;
    }
    if (!invite && asked.username !== 'off') {
      const name = username.trim();
      found['username'] = name === '' ? (asked.username === 'required' ? t('form.usernameMissing') : undefined) : /^[A-Za-z0-9_-]{2,40}$/.test(name) ? undefined : t('form.usernameInvalid');
      values['username'] = username;
    }
    if (!invite) {
      found['email'] = !email.trim() ? t('form.emailMissing') : looksLikeEmail(email) ? undefined : t('profile.email.invalid');
      values['email'] = email;
    }
    if (passwordOffered) {
      found['password'] = passwordBlock();
      values['password'] = password;
    }
    if (!invite && asked.phoneNumber === 'required') {
      found['phoneNumber'] = phoneNumber.trim() ? undefined : t('form.phoneMissing');
      values['phoneNumber'] = phoneNumber;
    }
    if (!invite) {
      for (const field of fields?.own ?? []) {
        found[`own-${field.label}`] = ownProblem(field);
        values[`own-${field.label}`] = ownValues[field.label] ?? '';
      }
    }
    return checks.check(form, found, values);
  }
  const problemOf = (name: string, value: string | undefined): string | null => checks.of(name, value ?? '');

  async function send(acceptLeaked: boolean) {
    if (loading) return;
    failure = null;
    loading = true;
    const secret = passwordOffered ? { password } : {};
    const address = email.trim();
    const names = {
      ...(firstName.trim() ? { firstName: firstName.trim() } : {}),
      ...(lastName.trim() ? { lastName: lastName.trim() } : {}),
    };
    try {
      const leak = acceptLeaked ? { acceptLeaked: true } : {};
      if (invite) {
        // Signed in at once, in the inviting workspace: the invite's link proved the address.
        await getBridge().invites.signUp({ token: invite, ...secret, ...names, ...leak });
        if (onSignIn) onSignIn();
        else void goto(config?.afterSignIn ?? '/', { invalidateAll: true });
        return;
      }
      // On Block, the bot check's answer (it waits a moment for one); without one Bridge refuses, and the form says so.
      const turnstileToken = botCheck === undefined ? '' : await bot.take();
      const own = (fields?.own ?? []).flatMap((field) => {
        const value = field.type === 'boolean' ? (ownValues[field.label] === 'true' ? 'true' : ownValues[field.label] === undefined ? '' : 'false') : (ownValues[field.label] ?? '').trim();
        return value === '' ? [] : [{ label: field.label, value }];
      });
      const started = await getBridge().signUp.start({
        email: address,
        ...secret,
        ...names,
        ...leak,
        ...(turnstileToken === '' ? {} : { turnstileToken }),
        formMs: Date.now() - openedAt,
        website,
        ...(asked.username !== 'off' && username.trim() ? { username: username.trim() } : {}),
        ...(asked.phoneNumber !== 'off' && phoneNumber.trim() ? { phoneNumber: phoneNumber.trim() } : {}),
        ...(own.length === 0 ? {} : { customParams: own }),
        ...(workspace === 'ask' ? { workspace: workspaceName.trim() || true } : workspace ? { workspace: true } : {}),
        ...attributionOf(),
        ...planOf(),
        ...connectRequestOf(),
      });
      onSent?.(address);
      // An app set to codes: the code is typed here.
      if ('verify' in started) {
        codeStep = started;
        return;
      }
      sentTo = address;
      // The email link opens in a new tab, which finishes the sign-up there and tells this one.
      if (config !== null && config !== undefined && stopRelay === null) stopRelay = onSignUpFinished(config.issuer, afterConfirmed);
    } catch (error) {
      leakedFor = isBridgeError(error, 'password-leaked') && error.leakedPasswords === 'warn' && !acceptLeaked ? password : null;
      if (!passwordAnswer(error)) failure = errorMessage(error, t, 'signup.error.create');
      onError?.(error);
    } finally {
      loading = false;
      // Each answer of the bot check works once.
      if (botCheck !== undefined) botRound += 1;
    }
  }
</script>

{#if heldBack !== null}
  <ReturnContinue url={heldBack} {messages} class={className} {style} {...rest} />
{:else if settled}
  <AuthFormWrapper heading={null} class={className} {style} {...rest}>
    <div class="bridge-auth-settling" data-bridge-auth-settling><Spinner size={24} /></div>
  </AuthFormWrapper>
{:else if after}
  <SecondStepForm step={after} onStep={follow} class={className} {style} {messages} />
{:else if choice}
  <AuthFormWrapper heading={t('workspace.chooseHeading')} class={className} {style} data-bridge-sign-up-step="workspace" {...rest}>
    <WorkspaceChooser workspaces={choice.workspaces} onChoose={async (id) => { if (choice) follow(await choice.choose(id)); }} {messages} />
  </AuthFormWrapper>
{:else if codeStep && offeringPasskey && !choosingPassword}
  <AuthFormWrapper heading={t('passkey.create')} description={t('signup.passkeyIntro')} class={className} {style} data-bridge-sign-up-step="passkey" {...rest}>
    {#if failure}<Alert variant="error" data-bridge-sign-up-passkey-failed>{failure}</Alert>{/if}
    <button type="button" class="bridge-btn bridge-btn-primary" data-bridge-sign-up-passkey-create onclick={createPasskey} disabled={loading}>
      {#if loading}<Spinner size={16} />{:else}{t('passkey.create')}{/if}
    </button>
    <div class="bridge-form-footer">
      {#if passwordTaken}
        <button type="button" class="bridge-link" data-bridge-sign-up-password-instead onclick={() => { failure = null; choosingPassword = true; }} disabled={loading}>{t('signup.passwordInstead')}</button>
      {:else}
        <button type="button" class="bridge-link" data-bridge-sign-up-without-passkey onclick={withoutPasskey} disabled={loading}>{t('signup.withoutPasskey')}</button>
      {/if}
    </div>
  </AuthFormWrapper>
{:else if codeStep && choosingPassword}
  <AuthFormWrapper heading={t('signup.choosePasswordHeading')} description={t('signup.choosePasswordIntro')} class={className} {style} data-bridge-sign-up-step="password" {...rest}>
    {#if failure}<Alert variant="error">{failure}</Alert>{/if}
    <form novalidate onsubmit={choosePassword}>
      <div class="bridge-form-group">
        <label for="signup-password">{t('field.password')}</label>
        <PasswordInput
          id="signup-password"
          autocomplete="new-password"
          name="password"
          placeholder={t('rules.minLength', { count: minLength })}
          required
          bind:value={password}
          disabled={loading}
          aria-describedby="signup-password-rules"
          aria-invalid={problemOf('password', password) ? 'true' : undefined}
          showLabel={t('action.showPassword')}
          hideLabel={t('action.hidePassword')}
        />
        <PasswordHint id="signup-password-rules" rules={options?.password} {password} email={email.trim() || null} problem={problemOf('password', password)} {t} />
        {#if passwordStrength && options?.password?.strengthMeter !== false}<PasswordStrength {password} rules={options?.password} userInputs={[email, firstName, lastName].filter((each) => each.trim() !== '')} {t} />{/if}
        {#if confirmLeak}
          <button type="button" class="bridge-btn bridge-btn-secondary bridge-leaked-confirm" data-bridge-leaked-use-anyway onclick={() => void sendChosenPassword(true)} disabled={loading}>
            {t('password.leaked.useAnyway')}
          </button>
        {/if}
      </div>
      <button type="submit" class="bridge-btn bridge-btn-primary" disabled={loading}>
        {#if loading}<Spinner size={16} />{:else}{t('signup.finish')}{/if}
      </button>
    </form>
  </AuthFormWrapper>
{:else if codeStep}
  <EmailCodeScreen
    email={codeStep.email}
    resendIn={codeStep.resendIn}
    verify={verifyCode}
    resend={async () => {
      if (codeStep === null) return 60;
      codeStep = await codeStep.resend();
      return codeStep.resendIn;
    }}
    onBack={() => (codeStep = null)}
    class={className}
    {style}
    {messages}
    data-bridge-sign-up-step="code"
  />
{:else if sentTo !== null}
  <AuthFormWrapper heading={t('signup.successHeading')} class={className} {style} data-bridge-sign-up-step="sent" {...rest}>
    {#snippet descriptionSnippet()}
      <p class="bridge-step-desc" data-bridge-sign-up-sent>{t('signup.successDescription', { email: sentTo ?? '' })}</p>
    {/snippet}
    {#if confirmed}
      <Alert variant="success" data-bridge-sign-up-confirmed>{t('signup.confirmedElsewhere')}</Alert>
    {/if}
  </AuthFormWrapper>
{:else if optionsPending}
  <AuthFormWrapper heading={heading === undefined ? t('signup.heading') : heading} {headingSnippet} class={className} {style} data-bridge-sign-up-step="loading" {...rest}>
    <div class="bridge-auth-settling" data-bridge-auth-settling role="status"><Spinner size={24} /></div>
  </AuthFormWrapper>
{:else if closed}
  <AuthFormWrapper heading={heading === undefined ? t('signup.heading') : heading} {headingSnippet} class={className} {style} data-bridge-sign-up-step="closed" {...rest}>
    <Alert variant="info">{t('signup.closed')}</Alert>
    <div class="bridge-form-footer">
      <a href={loginHref ?? `${authBase}/sign-in`} class="bridge-link">{t('action.backToSignIn')}</a>
    </div>
  </AuthFormWrapper>
{:else}
  <AuthFormWrapper heading={heading === undefined ? t('signup.heading') : heading} {headingSnippet} logo={showLogo ? (options?.app.logo ?? null) : null} class={className} {style} data-bridge-sign-up-step="form" {...rest}>
    {#if failure}<Alert variant="error">{failure}</Alert>{/if}
    <form novalidate onsubmit={submit}>
      {#if !invite}
        <!-- People never see this field; Bridge treats a sign-up that fills it in as a script's. -->
        <div class="bridge-hp-field" aria-hidden="true">
          <!-- A name no browser fills in by itself, so a person's autofill never trips it. -->
          <label for="signup-hp">Leave this empty</label>
          <input id="signup-hp" name="bridge-hp" type="text" tabindex="-1" autocomplete="off" data-1p-ignore data-lpignore="true" bind:value={website} />
        </div>
      {/if}
      {#if askFirst || askLast}
        <div class="bridge-form-row">
          {#if askFirst}
          <div class="bridge-form-group">
            <label for="signup-first-name">{t('field.firstName')}{#if !invite && asked.firstName !== 'required'}&nbsp;<span class="bridge-optional">{t('form.optional')}</span>{/if}</label>
            <input id="signup-first-name" name="firstName" type="text" autocomplete="given-name" placeholder={t('placeholder.firstName')} required={!invite && asked.firstName === 'required'} bind:value={firstName} disabled={loading} aria-invalid={problemOf('firstName', firstName) ? 'true' : undefined} aria-describedby={problemOf('firstName', firstName) ? 'signup-first-name-problem' : undefined} />
            <FieldError id="signup-first-name-problem" field="firstName" message={problemOf('firstName', firstName)} />
          </div>
          {/if}
          {#if askLast}
          <div class="bridge-form-group">
            <label for="signup-last-name">{t('field.lastName')}{#if !invite && asked.lastName !== 'required'}&nbsp;<span class="bridge-optional">{t('form.optional')}</span>{/if}</label>
            <input id="signup-last-name" name="lastName" type="text" autocomplete="family-name" placeholder={t('placeholder.lastName')} required={!invite && asked.lastName === 'required'} bind:value={lastName} disabled={loading} aria-invalid={problemOf('lastName', lastName) ? 'true' : undefined} aria-describedby={problemOf('lastName', lastName) ? 'signup-last-name-problem' : undefined} />
            <FieldError id="signup-last-name-problem" field="lastName" message={problemOf('lastName', lastName)} />
          </div>
          {/if}
        </div>
      {/if}
      {#if !invite && asked.username !== 'off'}
        <div class="bridge-form-group">
          <label for="signup-username">{t('field.username')}{#if !invite && asked.username !== 'required'}&nbsp;<span class="bridge-optional">{t('form.optional')}</span>{/if}</label>
          <input id="signup-username" name="username" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" required={asked.username === 'required'} bind:value={username} disabled={loading} aria-invalid={problemOf('username', username) ? 'true' : undefined} aria-describedby={problemOf('username', username) ? 'signup-username-problem' : undefined} data-bridge-sign-up-field="username" />
          <FieldError id="signup-username-problem" field="username" message={problemOf('username', username)} />
        </div>
      {/if}
      {#if !invite}
        <div class="bridge-form-group">
          <label for="signup-email">{t('field.email')}</label>
          <input id="signup-email" name="email" type="email" autocomplete="email" placeholder={t('placeholder.email')} required bind:value={email} disabled={loading} aria-invalid={problemOf('email', email) ? 'true' : undefined} aria-describedby={problemOf('email', email) ? 'signup-email-problem' : undefined} />
          <FieldError id="signup-email-problem" field="email" message={problemOf('email', email)} />
        </div>
      {/if}
      {#if passwordOffered}
      <div class="bridge-form-group">
        <label for="signup-password">{t('field.password')}</label>
        <PasswordInput
          id="signup-password"
          autocomplete="new-password"
          name="password"
          placeholder={t('rules.minLength', { count: minLength })}
          required
          bind:value={password}
          disabled={loading}
          aria-describedby="signup-password-rules"
          aria-invalid={problemOf('password', password) ? 'true' : undefined}
          showLabel={t('action.showPassword')}
          hideLabel={t('action.hidePassword')}
        />
        <PasswordHint id="signup-password-rules" rules={options?.password} {password} email={email.trim() || null} problem={problemOf('password', password)} {t} />
        {#if passwordStrength && options?.password?.strengthMeter !== false}<PasswordStrength {password} rules={options?.password} userInputs={[email, firstName, lastName].filter((each) => each.trim() !== '')} {t} />{/if}
        {#if confirmLeak}
          <button type="button" class="bridge-btn bridge-btn-secondary bridge-leaked-confirm" data-bridge-leaked-use-anyway onclick={() => void send(true)} disabled={loading}>
            {t('password.leaked.useAnyway')}
          </button>
        {/if}
      </div>
      {/if}
      {#if !invite && asked.phoneNumber !== 'off'}
        <div class="bridge-form-group">
          <label for="signup-phone-number">{t('field.phoneNumber')}{#if !invite && asked.phoneNumber !== 'required'}&nbsp;<span class="bridge-optional">{t('form.optional')}</span>{/if}</label>
          <input id="signup-phone-number" name="phoneNumber" type="tel" autocomplete="tel" placeholder={t('placeholder.phoneNumber')} required={asked.phoneNumber === 'required'} bind:value={phoneNumber} disabled={loading} aria-invalid={problemOf('phoneNumber', phoneNumber) ? 'true' : undefined} aria-describedby={problemOf('phoneNumber', phoneNumber) ? 'signup-phone-number-problem' : undefined} data-bridge-sign-up-field="phoneNumber" />
          <FieldError id="signup-phone-number-problem" field="phoneNumber" message={problemOf('phoneNumber', phoneNumber)} />
        </div>
      {/if}
      {#if !invite}
        {#each fields?.own ?? [] as field (field.label)}
          <div class="bridge-form-group">
            {#if field.type === 'boolean'}
              <label class="bridge-checkbox">
                <input type="checkbox" name={`own-${field.label}`} checked={ownValues[field.label] === 'true'} onchange={(event) => (ownValues = { ...ownValues, [field.label]: event.currentTarget.checked ? 'true' : 'false' })} required={field.asked === 'required'} disabled={loading} aria-invalid={problemOf(`own-${field.label}`, ownValues[field.label]) ? 'true' : undefined} aria-describedby={problemOf(`own-${field.label}`, ownValues[field.label]) ? `signup-own-${field.label}-problem` : undefined} data-bridge-sign-up-field={field.label} />
                {labelOf(field)}{#if field.asked !== 'required'}&nbsp;<span class="bridge-optional">{t('form.optional')}</span>{/if}
              </label>
            {:else}
              <label for={`signup-own-${field.label}`}>{labelOf(field)}{#if field.asked !== 'required'}&nbsp;<span class="bridge-optional">{t('form.optional')}</span>{/if}</label>
              {#if field.type === 'integer' || field.type === 'number'}
                <input id={`signup-own-${field.label}`} name={`own-${field.label}`} {...inputOf(field.type)} use:numbersOnly={field.type} required={field.asked === 'required'} bind:value={ownValues[field.label]} disabled={loading} aria-invalid={problemOf(`own-${field.label}`, ownValues[field.label]) ? 'true' : undefined} aria-describedby={problemOf(`own-${field.label}`, ownValues[field.label]) ? `signup-own-${field.label}-problem` : undefined} data-bridge-sign-up-field={field.label} />
              {:else}
                <input id={`signup-own-${field.label}`} name={`own-${field.label}`} {...inputOf(field.type)} required={field.asked === 'required'} bind:value={ownValues[field.label]} disabled={loading} aria-invalid={problemOf(`own-${field.label}`, ownValues[field.label]) ? 'true' : undefined} aria-describedby={problemOf(`own-${field.label}`, ownValues[field.label]) ? `signup-own-${field.label}-problem` : undefined} data-bridge-sign-up-field={field.label} />
              {/if}
            {/if}
            <FieldError id={`signup-own-${field.label}-problem`} field={`own-${field.label}`} message={problemOf(`own-${field.label}`, ownValues[field.label])} />
          </div>
        {/each}
      {/if}
      {#if workspace === 'ask' && !invite}
        <div class="bridge-form-group">
          <label for="signup-workspace">{t('field.workspaceName')}&nbsp;<span class="bridge-optional">{t('form.optional')}</span></label>
          <input id="signup-workspace" name="workspace" type="text" autocomplete="organization" bind:value={workspaceName} disabled={loading} />
        </div>
      {/if}
      {#if botCheck !== undefined}
        <BotCheck siteKey={botCheck.siteKey} answer={bot} round={botRound} />
      {/if}
      <button type="submit" class="bridge-btn bridge-btn-primary" disabled={loading}>
        {#if loading}<Spinner size={16} />{:else}{t('signup.submit')}{/if}
      </button>
    </form>
    {#if !invite && (options?.social ?? []).length > 0}
      <div class="bridge-divider" data-bridge-sign-up-or>{t('magicLink.or')}</div>
      <!-- The provider's answer is finished on the sign-in page, which also asks for a workspace or a second step. -->
      <SocialButtons
        providers={options?.social ?? []}
        intent="sign-up"
        returnPage={signInPage()}
        signUp={() => ({ ...planOf(), ...attributionOf(), ...(workspace === 'ask' ? { workspace: workspaceName.trim() || true } : workspace ? { workspace: true } : {}) })}
        disabled={loading}
        onError={(message, error) => { failure = message; onError?.(error); }}
        {messages}
      />
    {/if}
    <TermsNotice notice={options?.signUpNotice} appName={options?.app.name} {messages} />
    {#if footer}
      {@render footer()}
    {:else if showLoginLink}
      <div class="bridge-form-footer">
        {t('signup.loginPrompt')} <a href={loginHref ?? `${authBase}/sign-in`} class="bridge-link">{t('signup.loginLink')}</a>
      </div>
    {/if}
  </AuthFormWrapper>
{/if}
