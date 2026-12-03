<!--
  Removing the signed-in person's password (TBP-862), where they may: a passkey and a proven address are their way in
  without it. Asked to be confirmed first. Passkeys' password row and My profile's one Password section (TBP-1141) both
  place it. `brief`: without the line that the person can sign in with their password (the section says it already).
-->
<script lang="ts">
  import { isBridgeError } from '@nebulr-group/bridge-auth-core';
  import { getBridge } from '../../core/client.js';
  import type { BridgeMessages } from '../../core/config.js';
  import { errorMessage, translator } from '../../core/i18n.js';
  import Alert from '../shared/Alert.svelte';
  import Spinner from '../shared/Spinner.svelte';

  interface Props {
    /** Whether the password may go now, and why not (`no_passkey`, `address_not_proven`). */
    password: { readonly removable: boolean; readonly why?: string };
    /** Without the line "You can sign in with your password". @default false */
    brief?: boolean;
    /** The class of its lines of text. @default "bridge-passkey-meta" for the reasons */
    textClass?: string;
    onRemoved?: () => void;
    onError?: (error: unknown) => void;
    messages?: BridgeMessages;
    locale?: string | null;
  }

  let { password, brief = false, textClass = undefined, onRemoved, onError, messages, locale = undefined }: Props = $props();
  const t = $derived(translator(messages, locale));
  let confirming = $state(false);
  let busy = $state(false);
  let failure = $state<string | null>(null);

  async function remove() {
    if (busy) return;
    busy = true;
    failure = null;
    try {
      await getBridge().passkeys.removePassword();
      confirming = false;
      onRemoved?.();
    } catch (error) {
      if (isBridgeError(error, 'conflict') && error.code === 'no_passkey') failure = t('password.removeNeedsPasskey');
      else failure = errorMessage(error, t);
      onError?.(error);
    } finally {
      busy = false;
    }
  }
</script>

<div class="bridge-password-removal" data-bridge-password-removal>
  {#if confirming}
    <p class={textClass} data-bridge-password-remove-confirm>{t('password.removeConfirm')}</p>
    <button type="button" class="bridge-btn bridge-btn-primary" data-bridge-password-remove-yes onclick={remove} disabled={busy}>{#if busy}<Spinner size={16} />{/if} {t('password.remove')}</button>
    <button type="button" class="bridge-link" onclick={() => (confirming = false)} disabled={busy}>{t('passkey.offerLater')}</button>
  {:else}
    {#if !brief}<p class={textClass}>{t('password.rowText')}</p>{/if}
    {#if password.removable}
      <button type="button" class="bridge-btn bridge-btn-secondary" data-bridge-password-remove onclick={() => (confirming = true)} disabled={busy}>{t('password.remove')}</button>
    {:else if password.why === 'no_passkey'}
      <p class={textClass ?? 'bridge-passkey-meta'} data-bridge-password-needs-passkey>{t('password.removeNeedsPasskey')}</p>
    {:else if password.why === 'address_not_proven'}
      <p class={textClass ?? 'bridge-passkey-meta'} data-bridge-password-needs-email>{t('password.removeNeedsEmail')}</p>
    {/if}
  {/if}
  {#if failure}<Alert variant="error" data-bridge-password-remove-error>{failure}</Alert>{/if}
</div>
