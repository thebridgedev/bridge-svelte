<!--
  "Sign in with your phone" on this screen (TBP-1216): the code view. Shows a short code, a QR code of the address with the
  code filled in (drawn here, nothing is sent anywhere to draw it), the address, Copy link and Cancel, and waits while the
  person approves on their phone; then this screen is signed in, as for any sign-in. For TVs and other shared screens, and
  the sign-in page's "Sign in with your phone" (`/auth/phone` of `<BridgeAuthRoutes>`).

    <DeviceSignIn name="Living room TV" />

  The person approves on the app's code page (`<DeviceApproval>`, `/auth/device`) or, for an app that signs in on Bridge's
  hosted page, on Bridge's. The app switches phone sign-in on in Bridge (Authentication › Login); off, this says so.
  Built on auth-core's `deviceSignIn.start({ name, page })`.
-->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import { onDestroy, onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { isBridgeError, readReturnTo, signsInOnHostedPage, type DeviceSignInStarted } from '@nebulr-group/bridge-auth-core';
  import { getBridge, peekConfig } from '../../core/client.js';
  import type { BridgeMessages } from '../../core/config.js';
  import { translator } from '../../core/i18n.js';
  import { defaultDeviceName, isTvLike } from '../../core/phone-sign-in.js';
  import AuthFormWrapper from '../shared/AuthFormWrapper.svelte';
  import Alert from '../shared/Alert.svelte';
  import Spinner from '../shared/Spinner.svelte';
  import QrCode from '../shared/QrCode.svelte';

  interface Props extends HTMLAttributes<HTMLDivElement> {
    /**
     * The name this screen gives itself, shown on the phone's approval and in the person's connected devices.
     * @default the browser and computer, "Chrome on Mac" (a TV by its kind, "Samsung TV")
     */
    name?: string;
    /** The app's code page. @default `<origin><authBase>/device`; Bridge's hosted page for an app that signs in there */
    page?: string;
    /** The TV-like layout: bigger code and QR code, side by side. @default whether the screen is TV-like (no mouse or touch, large) */
    large?: boolean;
    /** Heading text. @default "Sign in with your phone"; `null` for none */
    heading?: string | null;
    headingSnippet?: Snippet;
    /** Shows "Use email instead" when given, and is called when it is pressed. */
    onUseEmail?: () => void;
    /** Called once signed in, instead of the "Signed in as …" screen. @default that screen, whose Continue goes where the sign-in page would */
    onSignedIn?: () => void;
    messages?: BridgeMessages;
  }

  let { name = undefined, page = undefined, large = undefined, heading = undefined, headingSnippet, onUseEmail, onSignedIn, messages, class: className, style, ...rest }: Props = $props();

  const t = $derived(translator(messages));
  const config = peekConfig();

  type Status = 'starting' | 'waiting' | 'stopped' | 'failed' | 'signed-in';
  let status = $state<Status>('starting');
  let started = $state<DeviceSignInStarted | null>(null);
  let failure = $state<string | null>(null);
  let email = $state<string | null>(null);
  let copied = $state(false);
  let tvLike = $state(false);
  let shownName = $state('');
  let destroyed = false;

  const big = $derived(large ?? tvLike);
  /** The address as the person reads it: no scheme, no query. */
  const readable = (url: string) => url.replace(/^https?:\/\//, '').replace(/[?#].*$/, '');
  const until = (date: Date) => date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const intro = $derived(t('phone.intro', { address: '\u0000' }).split('\u0000'));

  function plain(error: unknown): string {
    if (isBridgeError(error)) {
      if (error.kind === 'cancelled') return t('phone.denied');
      if (error.kind === 'flow-expired') return t('phone.expired');
      if (error.kind === 'not-offered') return t('phone.off');
    }
    return t('phone.failed');
  }

  /** The approval page: the app's own, unless it signs in on Bridge's hosted page (auth-core's default then). */
  async function codePage(): Promise<string | undefined> {
    if (page !== undefined) return page;
    if (config?.hosted) return undefined;
    try {
      if (signsInOnHostedPage(await getBridge().signIn.options())) return undefined;
    } catch {
      // The options could not be read: the app's own page, which every `<BridgeAuthRoutes>` app has.
    }
    return `${location.origin}${config?.authBase ?? '/auth'}/device`;
  }

  async function start() {
    failure = null;
    copied = false;
    status = 'starting';
    try {
      const bridge = getBridge();
      const s = await bridge.deviceSignIn.start({ name: shownName, page: await codePage() });
      if (destroyed) return s.cancel();
      started = s;
      status = 'waiting';
      await s.wait();
      const session = bridge.session.get();
      email = session.status === 'signed-in' ? (session.user.email ?? null) : null;
      status = 'signed-in';
      onSignedIn?.();
    } catch (error) {
      if ((status as Status) === 'stopped' || destroyed) return;
      failure = plain(error);
      status = 'failed';
    } finally {
      started = null;
    }
  }

  function cancel() {
    status = 'stopped';
    started?.cancel();
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
    } catch {
      copied = false;
    }
  }

  function goOn() {
    const back = readReturnTo(location.href, config?.returnToParam);
    void goto(back ?? config?.afterSignIn ?? '/', { invalidateAll: true });
  }

  onMount(() => {
    tvLike = isTvLike();
    shownName = name ?? defaultDeviceName(navigator.userAgent, (browser, system) => t('phone.deviceName', { browser, system }));
    void start();
  });
  onDestroy(() => {
    destroyed = true;
    started?.cancel();
  });
</script>

<div class="bridge-device-sign-in {big ? 'bridge-device-sign-in-large' : ''} {className ?? ''}" {style} data-bridge-device-sign-in={status} {...rest}>
  {#if status === 'signed-in' && !onSignedIn}
    <AuthFormWrapper heading={email === null ? t('phone.signedIn') : t('phone.signedInAs', { email })}>
      <p class="bridge-step-desc">{t('phone.signedInNote', { device: shownName })}</p>
      <button type="button" class="bridge-btn bridge-btn-primary" data-bridge-device-sign-in-continue onclick={goOn}>{t('phone.continue')}</button>
    </AuthFormWrapper>
  {:else}
    <AuthFormWrapper heading={heading === undefined ? t('phone.heading') : heading} {headingSnippet}>
      {#if status === 'starting' || status === 'signed-in'}
        <div class="bridge-auth-settling" role="status"><Spinner size={24} /><span>{t('phone.starting')}</span></div>
      {:else if status === 'waiting' && started}
        <p class="bridge-step-desc" data-bridge-device-sign-in-intro>{intro[0]}<strong class="bridge-device-address" data-bridge-device-sign-in-address>{readable(started.url)}</strong>{intro[1] ?? ''}</p>
        <div class="bridge-device-pair">
          <div class="bridge-device-big-code" aria-label={t('device.codeLabel')} data-bridge-device-sign-in-code>{started.code}</div>
          <QrCode value={started.urlWithCode} label={t('phone.qrLabel')} size={big ? 240 : 176} />
        </div>
        <p class="bridge-device-until">{t('phone.until', { time: until(started.expiresAt) })}</p>
        <div class="bridge-device-actions">
          <button type="button" class="bridge-btn bridge-btn-secondary" data-bridge-device-sign-in-copy onclick={() => copy(started!.urlWithCode)}>{copied ? t('phone.copied') : t('phone.copy')}</button>
          <button type="button" class="bridge-btn bridge-btn-secondary" data-bridge-device-sign-in-cancel onclick={cancel}>{t('phone.cancel')}</button>
        </div>
        <div class="bridge-device-waiting" role="status"><Spinner size={16} /><span>{t('phone.waiting')}</span></div>
      {:else}
        {#if status === 'failed' && failure}<Alert variant="error">{failure}</Alert>{/if}
        {#if status === 'stopped'}<p class="bridge-step-desc" data-bridge-device-sign-in-stopped>{t('phone.stopped')}</p>{/if}
        <button type="button" class="bridge-btn bridge-btn-primary" data-bridge-device-sign-in-again onclick={start}>{t('phone.again')}</button>
      {/if}
      {#if onUseEmail}
        <div class="bridge-form-footer"><button type="button" class="bridge-link" data-bridge-device-sign-in-email onclick={onUseEmail}>{t('phone.useEmail')}</button></div>
      {/if}
    </AuthFormWrapper>
  {/if}
</div>

<style>
  @layer bridge {
    .bridge-device-sign-in {
      display: contents;
    }
    .bridge-device-pair {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.75rem;
      margin: 0.5rem 0 0.25rem;
    }
    .bridge-device-big-code {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: calc(2.25 * var(--bridge-text-base, 1rem));
      font-weight: 600;
      letter-spacing: 0.08em;
      padding: 0.5rem 1rem;
      border: 1px solid var(--bridge-border, #d1d5db);
      border-radius: var(--bridge-border-radius, 6px);
      background: var(--bridge-bg, #fff);
      color: var(--bridge-foreground, #111827);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .bridge-device-address {
      font-weight: 600;
      overflow-wrap: anywhere;
    }
    .bridge-device-until {
      text-align: center;
      color: var(--bridge-muted, #6b7280);
      font-size: calc(0.875 * var(--bridge-text-base, 1rem));
      margin: 0 0 1rem;
    }
    .bridge-device-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.75rem;
    }
    .bridge-device-actions .bridge-btn {
      flex: 1 1 8rem;
    }
    .bridge-device-waiting {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 0.5rem;
      margin-top: 1rem;
      color: var(--bridge-muted, #6b7280);
    }
    /* TV-like: wider, code and QR code side by side, everything bigger, readable from the sofa. */
    .bridge-device-sign-in-large :global([data-bridge-auth-form]) {
      max-width: 56rem;
      --bridge-text-base: 1.5rem;
      font-size: 1.5rem;
      text-align: center;
    }
    .bridge-device-sign-in-large .bridge-device-pair {
      flex-direction: row;
      justify-content: center;
      gap: 3rem;
      margin: 1.5rem 0 1rem;
    }
    .bridge-device-sign-in-large .bridge-device-big-code {
      font-size: 4.5rem;
      padding: 1rem 2rem;
    }
    .bridge-device-sign-in-large .bridge-device-actions {
      justify-content: center;
    }
    .bridge-device-sign-in-large .bridge-device-actions .bridge-btn {
      flex: 0 0 14rem;
    }
  }
</style>
