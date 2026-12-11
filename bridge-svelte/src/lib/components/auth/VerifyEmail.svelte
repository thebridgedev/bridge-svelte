<!--
  Finishes a sign-up from its email link, in the browser that started it, and
  signs the person in right here, in the tab the link opened, whichever
  storage the app uses. The tab that started the sign-up is told it finished
  (link-relay), and goes on signed in too, or says where the person is.
  Opened in another browser or on another device it says so, offers to sign
  up again here, and the link still works in the right browser.

  Every wait has a bound: finishing fails with an error after a while, and
  once signed in the page goes on, or offers a link when it cannot.

  Signing up again with an address that already has an account, at the
  app's limit of workspaces one person can create, signs the person in: the
  page says "You already have an account, so we signed you in", then the
  usual workspace pick.
-->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { isBridgeError, type SignInOptions, type SignInStep, type WorkspaceChoice } from '@nebulr-group/bridge-auth-core';
  import { getBridge, peekConfig } from '../../core/client.js';
  import type { BridgeMessages } from '../../core/config.js';
  import { errorMessage, translator } from '../../core/i18n.js';
  import { previewLink } from '../../core/link-preview.js';
  import { announceSignUpFinished } from '../../core/link-relay.js';
  import AuthFormWrapper from '../shared/AuthFormWrapper.svelte';
  import Alert from '../shared/Alert.svelte';
  import Spinner from '../shared/Spinner.svelte';
  import PasswordInput from '../shared/PasswordInput.svelte';
  import PasswordStrength from '../shared/PasswordStrength.svelte';
  import PasswordHint from '../shared/PasswordHint.svelte';
  import { passwordHintOf } from '../../core/password-hint.js';
  import { FieldChecks } from '../../core/field-checks.svelte.js';
  import { fieldValue } from '../../core/form-check.js';
  import WorkspaceChooser from './WorkspaceChooser.svelte';
  import LinkConfirm from './LinkConfirm.svelte';
  import LinkGone from './LinkGone.svelte';
  import SecondStepForm from './SecondStepForm.svelte';
  import { takeEmailLink } from './email-link.js';
  import { bounded, handOff, heldReturn, leave } from './finish-link.js';
  import ReturnContinue from './ReturnContinue.svelte';

  interface Props extends HTMLAttributes<HTMLDivElement> {
    /** The link's token. @default read from the page's address */
    token?: string;
    headingSnippet?: Snippet;
    /** Called once signed in. Without it, the page goes to `auth.afterSignIn`. */
    onSignIn?: () => void;
    onError?: (error: unknown) => void;
    /**
     * Whether the password strength meter shows under the new password (TBP-1086). Default true; the app's own setting
     * (Bridge's `passwordStrength`, sent as `password.strengthMeter`) can hide it too. Leave it out with `false`, or place the
     * PasswordStrength component yourself.
     */
    passwordStrength?: boolean;
    messages?: BridgeMessages;
  }

  let { token = undefined, headingSnippet, onSignIn, onError, passwordStrength = true, messages, class: className, style, ...rest }: Props = $props();

  const t = $derived(translator(messages));
  const config = peekConfig();
  const authBase = config?.authBase ?? '/auth';

  type State =
    | { step: 'checking' }
    | { step: 'confirm'; token: string }
    | { step: 'gone'; state: 'used' | 'expired' }
    | { step: 'working' }
    | { step: 'return'; url: string }
    | { step: 'signed-in'; to: string }
    | { step: 'workspace'; workspaces: readonly WorkspaceChoice[]; choose: (id: string) => Promise<SignInStep> }
    | { step: 'second'; second: Extract<SignInStep, { next: 'second_step' } | { next: 'second_step_setup' }> }
    | { step: 'failed'; message: string; kind: string | null }
    | { step: 'already'; then: () => void }
    | { step: 'password'; token: string; error: string | null; sending: boolean; leaked?: string };
  let view = $state<State>({ step: 'checking' });
  /** A repeat sign-up at the workspace limit signed the person in (no workspace was made). */
  let already = $state(false);
  let rules = $state<SignInOptions['password']>(undefined);
  // The app's minimum length, for the field's hint: the same number as the checklist under it.
  const minLength = $derived(rules?.minLength ?? 8);

  async function finish() {
    if (onSignIn) {
      onSignIn();
      return;
    }
    // Signing in runs the route guard again, and that newer navigation can cancel this one: go again, then offer a link.
    const to = config?.afterSignIn ?? '/';
    const here = location.pathname;
    if (!(await leave(() => goto(to, { invalidateAll: true }), () => location.pathname !== here))) view = { step: 'signed-in', to };
  }

  /** auth-core's finish, with the password chosen at the link (from the release that takes it). */
  const finishSignUp = (link: string, password?: string, acceptLeaked = false): Promise<SignInStep> =>
    (getBridge().signUp.finish as (token: string, password?: string, options?: { acceptLeaked?: boolean }) => Promise<SignInStep>)(link, password, acceptLeaked ? { acceptLeaked: true } : {});

  /** A sign-up started with no password: the person chooses it here, and the link is finished with it. */
  let chosen = $state('');

  // TBP-1085, TBP-1045: the password's own message under it, never the browser's bubble or a greyed-out button.
  const checks = new FieldChecks();
  const chosenProblem = $derived(checks.of('password', chosen));

  async function choosePassword(event: SubmitEvent) {
    event.preventDefault();
    if (view.step !== 'password' || view.sending) return;
    const form = event.currentTarget as HTMLFormElement;
    chosen = fieldValue(form, 'password') ?? chosen;
    const hint = passwordHintOf(rules, chosen);
    if (!checks.check(form, { password: !chosen ? t('form.newPasswordMissing') : hint !== null && hint.kind === 'fix' ? t(hint.key, hint.vars) : undefined }, { password: chosen })) return;
    await sendPassword(false);
  }

  async function sendPassword(acceptLeaked: boolean) {
    if (view.step !== 'password' || view.sending) return;
    const link = view.token;
    view = { ...view, sending: true, error: null };
    try {
      await follow(await bounded(finishSignUp(link, chosen, acceptLeaked)));
    } catch (error) {
      if (isBridgeError(error) && (error.code === 'password_rules' || error.code === 'password_required')) {
        view = { step: 'password', token: link, sending: false, error: errorMessage(error, t, 'password.tooShort') };
        return;
      }
      // A password from a public leak: choose another, or on Warn use it anyway.
      if (isBridgeError(error, 'password-leaked')) {
        view = { step: 'password', token: link, sending: false, error: errorMessage(error, t), ...(error.leakedPasswords === 'warn' && !acceptLeaked ? { leaked: chosen } : {}) };
        return;
      }
      fail(error);
    }
  }

  function fail(error: unknown) {
    view = { step: 'failed', message: errorMessage(error, t, 'link.error.invalid'), kind: isBridgeError(error) ? error.kind : null };
    onError?.(error);
  }

  /** The sign-up is finished and signed in: the tab that started it stops waiting (link-relay). */
  function announce() {
    if (config?.issuer !== undefined) announceSignUpFinished(config.issuer);
  }

  async function follow(step: SignInStep) {
    if (step.done) announce();
    if (!step.done && step.next === 'workspace' && step.alreadyHadAccount === true) already = true;
    // Signed in instead of a new workspace: say so before going on.
    if (step.done && step.alreadyHadAccount === true && !already) {
      already = true;
      view = { step: 'already', then: () => void follow(step) };
      return;
    }
    const held = heldReturn(step);
    if (held !== null) view = { step: 'return', url: held };
    else if (handOff(step)) view = { step: 'working' };
    else if (step.done) await finish();
    else if (step.next === 'workspace') view = { step: 'workspace', workspaces: step.workspaces, choose: step.choose };
    // A link never answers verify_email (only a social sign-up with an unconfirmed address does, on the sign-in form).
    else if (step.next !== 'verify_email') view = { step: 'second', second: step };
  }

  onMount(() => {
    getBridge()
      .signIn.options()
      .then((found) => (rules = found.password))
      .catch(() => undefined);
    // The token given, or the page's own address.
    const found = token ?? takeEmailLink('verify-email');
    if (found === null) {
      view = { step: 'failed', message: t('verify.missingLink'), kind: null };
      return;
    }
    // One button first: nothing is used up until it is pressed, so a mail scanner spoils nothing.
    void previewLink(found).then((state) => {
      view = state === 'open' ? { step: 'confirm', token: found } : { step: 'gone', state };
    });
  });

  function confirm() {
    if (view.step !== 'confirm') return;
    const found = view.token;
    view = { step: 'working' };
    void start(found);
  }

  async function start(found: string) {
    try {
      // Finished here, in the tab the link opened, and signed in here (owner, 24 Nov): no hand-off to the first tab.
      await follow(await bounded(finishSignUp(found)));
    } catch (error) {
      // Started with no password: the person chooses it now; the link stays usable.
      if (isBridgeError(error) && error.code === 'password_required') {
        view = { step: 'password', token: found, error: null, sending: false };
        return;
      }
      fail(error);
    }
  }

  async function choose(id: string) {
    if (view.step !== 'workspace') return;
    try {
      await follow(await view.choose(id));
    } catch (error) {
      fail(error);
    }
  }
</script>

{#if view.step === 'checking'}
  <AuthFormWrapper heading={null} class={className} {style} data-bridge-verify-email="checking" {...rest}>
    <div class="bridge-auth-settling" data-bridge-auth-settling>
      <Spinner size={24} />
      <span>{t('link.checking')}</span>
    </div>
  </AuthFormWrapper>
{:else if view.step === 'confirm'}
  <LinkConfirm heading={t('link.verifyEmail.heading')} {headingSnippet} label={t('link.button.verifyEmail')} description={t('link.verifyEmail.description')} onconfirm={confirm} {messages} class={className} {style} data-bridge-verify-email="confirm" {...rest} />
{:else if view.step === 'gone'}
  <LinkGone heading={t('signup.heading')} {headingSnippet} state={view.state} href={`${authBase}/sign-up`} {messages} class={className} {style} data-bridge-verify-email={view.state} {...rest} />
{:else if view.step === 'working'}
  <AuthFormWrapper heading={null} class={className} {style} data-bridge-verify-email="working" {...rest}>
    <div class="bridge-auth-settling" data-bridge-auth-settling>
      <Spinner size={24} />
      <span>{t('verify.finishing')}</span>
    </div>
  </AuthFormWrapper>
{:else if view.step === 'return'}
  <ReturnContinue url={view.url} {headingSnippet} {messages} class={className} {style} {...rest} />
{:else if view.step === 'signed-in'}
  <AuthFormWrapper heading={t('signup.heading')} {headingSnippet} class={className} {style} data-bridge-verify-email="signed-in" {...rest}>
    <div class="bridge-form-footer">
      <a href={view.to} class="bridge-link">{t('invite.continue')}</a>
    </div>
  </AuthFormWrapper>
{:else if view.step === 'already'}
  <AuthFormWrapper heading={t('signup.heading')} {headingSnippet} class={className} {style} data-bridge-verify-email="already" {...rest}>
    <Alert variant="info" data-bridge-already-had-account>{t('signup.alreadyHadAccount')}</Alert>
    <button type="button" class="bridge-btn bridge-btn-primary" onclick={() => view.step === 'already' && view.then()}>{t('invite.continue')}</button>
  </AuthFormWrapper>
{:else if view.step === 'password'}
  <AuthFormWrapper heading={t('forgot.headingSet')} {headingSnippet} class={className} {style} data-bridge-verify-email="password" {...rest}>
    {#if view.error}
      <Alert variant="error">{view.error}</Alert>
    {/if}
    <form novalidate onsubmit={choosePassword}>
      <div class="bridge-form-group">
        <label for="verify-password">{t('field.newPassword')}</label>
        <PasswordInput
          id="verify-password"
          name="password"
          aria-describedby="verify-password-rules"
          aria-invalid={chosenProblem ? 'true' : undefined}
          autocomplete="new-password"
          placeholder={t('rules.minLength', { count: minLength })}
          bind:value={chosen}
          showLabel={t('action.showPassword')}
          hideLabel={t('action.hidePassword')}
          disabled={view.sending}
          required
        />
        <PasswordHint id="verify-password-rules" {rules} password={chosen} problem={chosenProblem} {t} />
        {#if passwordStrength && rules?.strengthMeter !== false}<PasswordStrength password={chosen} {rules} {t} />{/if}
        {#if view.leaked !== undefined && view.leaked === chosen}
          <button type="button" class="bridge-btn bridge-btn-secondary bridge-leaked-confirm" data-bridge-leaked-use-anyway onclick={() => void sendPassword(true)} disabled={view.sending}>
            {t('password.leaked.useAnyway')}
          </button>
        {/if}
      </div>
      <button type="submit" class="bridge-btn-primary" disabled={view.sending}>
        {#if view.sending}<Spinner size={16} />{/if}
        {t('forgot.setSubmit')}
      </button>
    </form>
  </AuthFormWrapper>
{:else if view.step === 'second'}
  <SecondStepForm step={view.second} onStep={(next) => void follow(next)} class={className} {style} {messages} />
{:else if view.step === 'workspace'}
  <AuthFormWrapper heading={t('workspace.chooseHeading')} {headingSnippet} class={className} {style} data-bridge-verify-email="workspace" {...rest}>
    {#if already}<Alert variant="info" data-bridge-already-had-account>{t('signup.alreadyHadAccount')}</Alert>{/if}
    <WorkspaceChooser workspaces={view.workspaces} onChoose={choose} {messages} />
  </AuthFormWrapper>
{:else}
  <AuthFormWrapper heading={t('signup.heading')} {headingSnippet} class={className} {style} data-bridge-verify-email="failed" data-error-kind={view.kind} {...rest}>
    <Alert variant="error">{view.message}</Alert>
    {#if view.kind === 'wrong-device'}
      <!-- Another browser or device: signing up again here is the way on (the link still works where it started). -->
      <div class="bridge-form-footer">
        <a href={`${authBase}/sign-up`} class="bridge-link" data-bridge-verify-sign-up-again>{t('login.signupLink')}</a>
      </div>
    {/if}
    <div class="bridge-form-footer">
      <a href={`${authBase}/sign-in`} class="bridge-link">{t('action.backToSignIn')}</a>
    </div>
  </AuthFormWrapper>
{/if}
