<!--
  Sign-in on a device such as a TV, approved here: the page a device's QR code or address opens (`/auth/device`, with
  `?code=` when scanned). The signed-in person types the code the device shows (or finds it filled in), sees
  "“Living room TV” wants to sign in as you" with the code and the warning to approve only a code they started, and
  allows or denies it in their own session. Signed out, `<BridgeAuthRoutes>` sends them to sign in first and back here.
  The device waits with auth-core's `deviceSignIn.start({ name, page })`.
-->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import { onMount } from 'svelte';
  import { isBridgeError, type DeviceSignInAsk } from '@nebulr-group/bridge-auth-core';
  import { getBridge } from '../../core/client.js';
  import type { BridgeMessages } from '../../core/config.js';
  import { errorMessage, translator } from '../../core/i18n.js';
  import AuthFormWrapper from '../shared/AuthFormWrapper.svelte';
  import Alert from '../shared/Alert.svelte';
  import Spinner from '../shared/Spinner.svelte';

  interface Props extends HTMLAttributes<HTMLDivElement> {
    heading?: string | null;
    headingSnippet?: Snippet;
    /** The code to start with. @default the page address's `code` */
    code?: string;
    /** Called once the person answered: `true` allowed, `false` denied. */
    onAnswer?: (approved: boolean) => void;
    messages?: BridgeMessages;
  }

  let { heading = undefined, headingSnippet, code: given = undefined, onAnswer, messages, class: className, style, ...rest }: Props = $props();

  const t = $derived(translator(messages));
  let code = $state('');
  let ask = $state<DeviceSignInAsk | null>(null);
  let busy = $state(false);
  let failure = $state<string | null>(null);
  let answered = $state<'approved' | 'denied' | null>(null);

  /** As the device shows it: letters only, upper case, a hyphen after the fourth. */
  function tidy(value: string): string {
    const letters = value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 8);
    return letters.length > 4 ? `${letters.slice(0, 4)}-${letters.slice(4)}` : letters;
  }

  onMount(() => {
    const fromAddress = given ?? new URL(location.href).searchParams.get('code') ?? '';
    code = tidy(fromAddress);
    // Scanned: the code is filled in, so the question comes at once; the answer is still the person's own tap.
    if (code.length === 9) void open();
  });

  async function open(event?: SubmitEvent) {
    event?.preventDefault();
    if (busy) return;
    failure = null;
    if (tidy(code).length !== 9) {
      failure = t('device.invalid');
      return;
    }
    busy = true;
    try {
      ask = await getBridge().deviceSignIn.open(tidy(code));
    } catch (error) {
      failure = isBridgeError(error) && error.kind === 'link-invalid' ? t('device.invalid') : errorMessage(error, t);
    } finally {
      busy = false;
    }
  }

  async function answer(approve: boolean) {
    if (busy || ask === null) return;
    busy = true;
    failure = null;
    try {
      if (approve) await ask.approve();
      else await ask.deny();
      answered = approve ? 'approved' : 'denied';
      onAnswer?.(approve);
    } catch (error) {
      failure = errorMessage(error, t);
    } finally {
      busy = false;
    }
  }
</script>

{#if answered !== null}
  <AuthFormWrapper heading={answered === 'approved' ? t('device.approvedHeading') : t('device.deniedHeading')} class={className} {style} data-bridge-device-approval={answered} {...rest}>
    <Alert variant={answered === 'approved' ? 'success' : 'info'}>{answered === 'approved' ? t('device.approved') : t('device.denied')}</Alert>
  </AuthFormWrapper>
{:else if ask !== null}
  <AuthFormWrapper heading={ask.name === null ? t('device.asksUnnamed') : t('device.asks', { device: ask.name })} class={className} {style} data-bridge-device-approval="ask" {...rest}>
    {#if failure}<Alert variant="error">{failure}</Alert>{/if}
    <p class="bridge-device-code" data-bridge-device-code>{t('device.code', { code: ask.code })}</p>
    <p class="bridge-device-warning" role="note" data-bridge-device-warning>{t('device.warning')}</p>
    <div class="bridge-device-actions">
      <button type="button" class="bridge-btn bridge-btn-primary" data-bridge-device-allow disabled={busy} onclick={() => answer(true)}>
        {#if busy}<Spinner size={16} />{/if}
        {t('device.allow')}
      </button>
      <button type="button" class="bridge-btn bridge-btn-secondary" data-bridge-device-deny disabled={busy} onclick={() => answer(false)}>{t('device.deny')}</button>
    </div>
  </AuthFormWrapper>
{:else}
  <AuthFormWrapper heading={heading === undefined ? t('device.heading') : heading} {headingSnippet} description={t('device.intro')} class={className} {style} data-bridge-device-approval="code" {...rest}>
    {#if failure}<Alert variant="error">{failure}</Alert>{/if}
    <form novalidate onsubmit={open}>
      <div class="bridge-form-group">
        <label for="bridge-device-code">{t('device.codeLabel')}</label>
        <input
          id="bridge-device-code"
          name="code"
          type="text"
          inputmode="text"
          autocomplete="one-time-code"
          autocapitalize="characters"
          spellcheck="false"
          placeholder="XXXX-XXXX"
          maxlength="12"
          required
          bind:value={code}
          disabled={busy}
          data-bridge-device-code-input
        />
      </div>
      <button type="submit" class="bridge-btn bridge-btn-primary" disabled={busy} data-bridge-device-continue>
        {#if busy}<Spinner size={16} />{/if}
        {t('device.continue')}
      </button>
    </form>
  </AuthFormWrapper>
{/if}
