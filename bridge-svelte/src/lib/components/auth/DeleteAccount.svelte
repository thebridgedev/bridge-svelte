<!--
  Deleting one's own account (TBP-985): what goes, said plainly, the person types their email to confirm, and a recent sign-in is
  asked (the recheck dialog). Bridge refuses a workspace's last Owner, with its own words. Once deleted, the person is signed out
  everywhere and `onDeleted` runs (default: the app's home).
-->
<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements';
  import { goto } from '$app/navigation';
  import { get } from 'svelte/store';
  import { isBridgeError } from '@nebulr-group/bridge-auth-core';
  import { getBridge } from '../../core/client.js';
  import type { BridgeMessages } from '../../core/config.js';
  import { errorMessage, translator } from '../../core/i18n.js';
  import { withRecheck } from '../../core/recheck.js';
  import { user } from '../../core/stores.js';
  import Alert from '../shared/Alert.svelte';

  interface Props extends HTMLAttributes<HTMLDivElement> {
    /** Called once the account is deleted and the person signed out. @default the app's home page */
    onDeleted?: () => void;
    onError?: (error: unknown) => void;
    messages?: BridgeMessages;
  }

  let { onDeleted, onError, messages, class: className, ...rest }: Props = $props();
  const t = $derived(translator(messages));
  let open = $state(false);
  let typed = $state('');
  let busy = $state(false);
  let failure = $state<string | null>(null);
  const email = $derived(get(user)?.email ?? '');

  async function remove() {
    if (busy || email === '' || typed.trim().toLowerCase() !== email.toLowerCase()) return;
    busy = true;
    failure = null;
    try {
      await withRecheck(() => getBridge().me.delete());
      if (onDeleted) onDeleted();
      else void goto('/', { invalidateAll: true });
    } catch (error) {
      if (!isBridgeError(error, 'cancelled')) {
        failure = errorMessage(error, t);
        onError?.(error);
      }
    } finally {
      busy = false;
    }
  }
</script>

<div class="bridge-delete-account {className ?? ''}" data-bridge-delete-account {...rest}>
  <h3 class="bridge-step-title">Delete account</h3>
  {#if !open}
    <p class="bridge-step-desc">Deletes your account in this app for good: your workspaces' memberships, every sign-in and connected tool, and your personal data.</p>
    <button type="button" class="bridge-button bridge-button-danger" data-bridge-delete-account-start onclick={() => (open = true)}>Delete my account</button>
  {:else}
    <p class="bridge-step-desc" data-bridge-delete-account-warning>
      This cannot be undone. You leave every workspace of this app, every session and connected tool (CLI, AI assistants) stops, and the
      app's sign-in service erases what it keeps about you. Type your email, {email}, to confirm.
    </p>
    {#if failure}<Alert variant="error" data-bridge-delete-account-error>{failure}</Alert>{/if}
    <form
      onsubmit={(event) => {
        event.preventDefault();
        void remove();
      }}
    >
      <label class="bridge-label" for="bridge-delete-account-email">Your email</label>
      <input id="bridge-delete-account-email" class="bridge-input" type="email" autocomplete="off" bind:value={typed} disabled={busy} />
      <div class="bridge-actions">
        <button type="submit" class="bridge-button bridge-button-danger" data-bridge-delete-account-confirm disabled={busy || typed.trim().toLowerCase() !== email.toLowerCase() || email === ''}>Delete my account</button>
        <button type="button" class="bridge-link" onclick={() => { open = false; typed = ''; failure = null; }} disabled={busy}>Cancel</button>
      </div>
    </form>
  {/if}
</div>
