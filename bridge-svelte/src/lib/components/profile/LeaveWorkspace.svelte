<!--
  My profile's last card (TBP-1148, owner 3 Dec 2026): the person removes their own user from the workspace they are
  signed in to, and only that one. It says so, names the workspace, and asks once more before it acts; Bridge asks for a
  recent sign-in (the recheck dialog). The workspace's only Owner is refused, with the workspace named. Once removed, the
  person is signed out (their access there ended at Bridge), a short notice says what happened, and they go to the app's
  home, which sends them to sign in. Deleting the whole account stays the app owner's action.
-->
<script lang="ts">
  import { goto } from '$app/navigation';
  import { isBridgeError, type BridgeError } from '@nebulr-group/bridge-auth-core';
  import { getBridge } from '../../core/client.js';
  import type { BridgeTranslator } from '../../core/i18n.js';
  import { errorMessage } from '../../core/i18n.js';
  import { showNotice } from '../../core/notice.js';
  import { withRecheck } from '../../core/recheck.js';
  import Alert from '../shared/Alert.svelte';
  import Spinner from '../shared/Spinner.svelte';

  interface Props {
    /** The workspace the person is signed in to. */
    workspace: { readonly id: string; readonly name: string | null };
    t: BridgeTranslator;
    onError?: (error: unknown) => void;
  }

  let { workspace, t, onError }: Props = $props();
  const name = $derived(workspace.name ?? workspace.id);
  let confirming = $state(false);
  let busy = $state(false);
  let failure = $state<string | null>(null);

  async function leave() {
    if (busy) return;
    busy = true;
    failure = null;
    try {
      await withRecheck(() => getBridge().workspaces.leave(workspace.id));
      showNotice(t('leave.done', { workspace: name }));
      void goto('/', { invalidateAll: true });
    } catch (error) {
      if (!isBridgeError(error, 'cancelled')) {
        failure = isBridgeError(error) && (error as BridgeError).status === 409 ? t('leave.onlyOwner', { workspace: name }) : errorMessage(error, t);
        onError?.(error);
      }
    } finally {
      busy = false;
    }
  }
</script>

<section class="bridge-profile-section" data-bridge-profile-leave={confirming ? 'confirming' : 'ready'}>
  <h4 class="bridge-profile-section-title">{t('leave.heading')}</h4>
  <p class="bridge-step-desc" data-bridge-profile-leave-intro>{t('leave.intro', { workspace: name })}</p>
  {#if failure}<Alert variant="error" data-bridge-profile-leave-error>{failure}</Alert>{/if}
  {#if !confirming}
    <button type="button" class="bridge-btn bridge-btn-danger" data-bridge-profile-leave-start onclick={() => (confirming = true)}>{t('leave.start', { workspace: name })}</button>
  {:else}
    <div role="alertdialog" aria-label={t('leave.heading')} data-bridge-profile-leave-confirm>
      <p class="bridge-step-desc">{t('leave.confirm', { workspace: name })}</p>
      <div class="bridge-actions">
        <button type="button" class="bridge-btn bridge-btn-danger" data-bridge-profile-leave-confirm-button onclick={() => void leave()} disabled={busy}>
          {#if busy}<Spinner size={16} />{/if} {t('leave.confirmButton')}
        </button>
        <button type="button" class="bridge-btn bridge-btn-secondary" onclick={() => { confirming = false; failure = null; }} disabled={busy}>{t('tools.cancel')}</button>
      </div>
    </div>
  {/if}
</section>
