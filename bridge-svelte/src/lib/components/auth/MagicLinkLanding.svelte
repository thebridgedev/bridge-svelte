<!--
  Signs in from a sign-in link (a magic link), on the device that asked for
  it. Opened on another device it says so, and the link still works on the
  right one. The link works once: opened again, it says the link is no
  longer valid.
  A link sent to confirm it is you (`bridge.recheck.email`) signs nobody in:
  it renews the session the page that asked is waiting in, and this page says
  to close the tab and go back.
  With `storage: 'memory'` the verifier waited in localStorage, which every
  tab of the origin shares, so the tab the link opens in signs in itself and
  holds the session in its own memory.
-->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { isBridgeError, type SignInStep, type WorkspaceChoice } from '@nebulr-group/bridge-auth-core';
  import { getBridge, peekConfig } from '../../core/client.js';
  import type { BridgeMessages } from '../../core/config.js';
  import { errorMessage, translator } from '../../core/i18n.js';
  import AuthFormWrapper from '../shared/AuthFormWrapper.svelte';
  import Alert from '../shared/Alert.svelte';
  import Spinner from '../shared/Spinner.svelte';
  import PasskeyOffer from './PasskeyOffer.svelte';
  import WorkspaceChooser from './WorkspaceChooser.svelte';
  import SecondStepForm from './SecondStepForm.svelte';
  import { takeEmailLink } from './email-link.js';
  import { previewLink } from '../../core/link-preview.js';
  import LinkConfirm from './LinkConfirm.svelte';
  import LinkGone from './LinkGone.svelte';
  import { bounded, handOff, heldReturn, leave } from './finish-link.js';
  import ReturnContinue from './ReturnContinue.svelte';

  interface Props extends HTMLAttributes<HTMLDivElement> {
    /** The link's token. @default read from the page's address */
    token?: string;
    headingSnippet?: Snippet;
    /** Called once signed in. Without it, the page goes to `auth.afterSignIn`. */
    onSignIn?: () => void;
    onError?: (error: unknown) => void;
    messages?: BridgeMessages;
  }

  let { token = undefined, headingSnippet, onSignIn, onError, messages, class: className, style, ...rest }: Props = $props();

  const t = $derived(translator(messages));
  const config = peekConfig();
  const authBase = config?.authBase ?? '/auth';

  type State =
    | { step: 'checking' }
    | { step: 'confirm'; token: string }
    | { step: 'gone'; state: 'used' | 'expired' }
    | { step: 'working' }
    | { step: 'signed-in'; to: string }
    | { step: 'rechecked' }
    | { step: 'return'; url: string }
    | { step: 'workspace'; workspaces: readonly WorkspaceChoice[]; choose: (id: string) => Promise<SignInStep> }
    | { step: 'second'; second: Extract<SignInStep, { next: 'second_step' } | { next: 'second_step_setup' }> }
    | { step: 'failed'; message: string; kind: string | null }
    | { step: 'offer' };
  let view = $state<State>({ step: 'checking' });

  /** Signed in by the link: a passkey is offered first when Bridge says so (TBP-536), then on. */
  async function finish() {
    view = { step: 'offer' };
  }

  async function goOn() {
    if (onSignIn) {
      onSignIn();
      return;
    }
    // Signing in runs the route guard again, and that newer navigation can cancel this one: go again, then offer a link.
    const to = config?.afterSignIn ?? '/';
    const here = location.pathname;
    if (!(await leave(() => goto(to, { invalidateAll: true }), () => location.pathname !== here))) view = { step: 'signed-in', to };
  }

  function fail(error: unknown) {
    const kind = isBridgeError(error) ? error.kind : null;
    view = { step: 'failed', message: kind === 'wrong-device' ? t('magicLink.wrongDevice') : errorMessage(error, t, 'link.error.invalid'), kind };
    onError?.(error);
  }

  async function follow(step: SignInStep) {
    const held = heldReturn(step);
    if (held !== null) view = { step: 'return', url: held };
    else if (step.done && step.rechecked === true) view = { step: 'rechecked' };
    else if (handOff(step)) view = { step: 'working' };
    else if (step.done) await finish();
    else if (step.next === 'workspace') view = { step: 'workspace', workspaces: step.workspaces, choose: step.choose };
    // A link never answers verify_email (only a social sign-up with an unconfirmed address does, on the sign-in form).
    else if (step.next !== 'verify_email') view = { step: 'second', second: step };
  }

  onMount(() => {
    const found = token ?? takeEmailLink('magic-link');
    if (found === null) {
      view = { step: 'failed', message: t('verify.missingLink'), kind: null };
      return;
    }
    // One button first: nothing is used up until it is pressed, so a mail scanner that opens the link spoils nothing.
    void previewLink(found).then((state) => {
      view = state === 'open' ? { step: 'confirm', token: found } : { step: 'gone', state };
    });
  });

  function confirm() {
    if (view.step !== 'confirm') return;
    const found = view.token;
    view = { step: 'working' };
    bounded(getBridge().magicLink.finish(found)).then(follow).catch(fail);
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

{#if view.step === 'offer'}
  <PasskeyOffer onDone={() => void goOn()} {messages} class={className} {style} />
{:else if view.step === 'checking'}
  <AuthFormWrapper heading={null} class={className} {style} data-bridge-magic-link="checking" {...rest}>
    <div class="bridge-auth-settling" data-bridge-auth-settling>
      <Spinner size={24} />
      <span>{t('link.checking')}</span>
    </div>
  </AuthFormWrapper>
{:else if view.step === 'confirm'}
  <LinkConfirm heading={t('login.heading')} {headingSnippet} label={t('login.submit')} onconfirm={confirm} {messages} class={className} {style} data-bridge-magic-link="confirm" {...rest} />
{:else if view.step === 'gone'}
  <LinkGone heading={t('login.heading')} {headingSnippet} state={view.state} href={`${authBase}/sign-in`} {messages} class={className} {style} data-bridge-magic-link={view.state} {...rest} />
{:else if view.step === 'working'}
  <AuthFormWrapper heading={null} class={className} {style} data-bridge-magic-link="working" {...rest}>
    <div class="bridge-auth-settling" data-bridge-auth-settling>
      <Spinner size={24} />
      <span>{t('magicLink.finishing')}</span>
    </div>
  </AuthFormWrapper>
{:else if view.step === 'return'}
  <ReturnContinue url={view.url} {headingSnippet} {messages} class={className} {style} {...rest} />
{:else if view.step === 'rechecked'}
  <AuthFormWrapper heading={t('recheck.heading')} {headingSnippet} class={className} {style} data-bridge-magic-link="rechecked" {...rest}>
    <Alert variant="success">{t('recheck.confirmed')}</Alert>
  </AuthFormWrapper>
{:else if view.step === 'signed-in'}
  <AuthFormWrapper heading={t('login.heading')} {headingSnippet} class={className} {style} data-bridge-magic-link="signed-in" {...rest}>
    <div class="bridge-form-footer">
      <a href={view.to} class="bridge-link">{t('invite.continue')}</a>
    </div>
  </AuthFormWrapper>
{:else if view.step === 'second'}
  <SecondStepForm step={view.second} onStep={(next) => void follow(next)} class={className} {style} {messages} />
{:else if view.step === 'workspace'}
  <AuthFormWrapper heading={t('workspace.chooseHeading')} {headingSnippet} class={className} {style} data-bridge-magic-link="workspace" {...rest}>
    <WorkspaceChooser workspaces={view.workspaces} onChoose={choose} {messages} />
  </AuthFormWrapper>
{:else}
  <AuthFormWrapper heading={t('login.heading')} {headingSnippet} class={className} {style} data-bridge-magic-link="failed" data-error-kind={view.kind} {...rest}>
    <Alert variant="error">{view.message}</Alert>
    <div class="bridge-form-footer">
      <a href={`${authBase}/sign-in`} class="bridge-link">{t('action.backToSignIn')}</a>
    </div>
  </AuthFormWrapper>
{/if}
