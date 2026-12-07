<!--
  The notice an Owner sees on every page while their workspace waits to be deleted (TBP-1165, owner 7 Dec 2026): "This
  workspace is scheduled for deletion on <date>. Restore it to keep it." with a Restore button. Only its Owners can be
  signed in to a workspace that waits (Bridge refuses everyone else), so the session's standing says when to show it;
  the date is read from the workspace. Restore brings it back at once: the session is renewed, writes work again, and
  the notice goes. Rendered by <BridgeBootstrap> unless its `deletionNotice` is false. The billing notice's rail look.
-->
<script lang="ts">
  import { getBridge } from '../core/client.js';
  import { errorMessage, screenLanguage, translator } from '../core/i18n.js';
  import { showNotice } from '../core/notice.js';
  import { session } from '../core/stores.js';
  import { waitingForDeletion } from '../core/deletion.js';
  import { formatDate } from './billing/plan-format.js';
  import Spinner from './shared/Spinner.svelte';

  const t = $derived(translator());
  /** The workspace the session is for, while it waits to be deleted; null otherwise. */
  const waiting = $derived(waitingForDeletion($session));
  let deleteAt = $state<string | null>(null);
  let busy = $state(false);
  let failure = $state<string | null>(null);
  const date = $derived(formatDate(deleteAt, screenLanguage()));

  $effect(() => {
    const id = waiting;
    deleteAt = null;
    failure = null;
    if (id === null) return;
    getBridge()
      .team.workspace.get()
      .then(
        (found) => {
          if (waiting === id) deleteAt = typeof found.deleteAt === 'string' ? found.deleteAt : null;
        },
        () => undefined,
      );
  });

  async function restore() {
    if (busy) return;
    busy = true;
    failure = null;
    try {
      await getBridge().team.workspace.restore();
      showNotice(t('deletion.restored'));
    } catch (error) {
      failure = errorMessage(error, t);
    } finally {
      busy = false;
    }
  }
</script>

{#if waiting !== null}
  <div class="bridge-deletion-notice" data-bridge-deletion-notice role="alert">
    <div class="bbn-content">
      <strong class="bbn-title" data-bridge-deletion-notice-text>{date === null ? t('deletion.bannerNoDate') : t('deletion.banner', { date })}</strong>
      {#if failure}<span class="bbn-body" data-bridge-deletion-notice-error>{failure}</span>{/if}
    </div>
    <button type="button" class="bbn-cta" data-bridge-deletion-restore onclick={() => void restore()} disabled={busy}>
      {#if busy}<Spinner size={16} />{/if} {t('deletion.restore')}
    </button>
  </div>
{/if}
