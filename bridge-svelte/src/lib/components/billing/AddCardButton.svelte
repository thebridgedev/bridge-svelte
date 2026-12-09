<!--
  "Add a card" (TBP-1016): for a workspace waiting for a card (it pays by card,
  and none is saved yet). Opens the payment provider's own card page, which
  returns here; the card is then confirmed with Bridge and the page says so.
  Renders only for a person with the `billingManage` flag, and only while the
  workspace waits for a card.
-->
<script module lang="ts">
  // One confirmation per return, however many buttons are on the page.
  let lastConfirmation: { readonly session: string; readonly done: Promise<unknown> } | null = null;
</script>

<script lang="ts">
  import type { Snippet } from 'svelte';
  import { onMount } from 'svelte';
  import type { HTMLButtonAttributes } from 'svelte/elements';
  import { replaceState } from '$app/navigation';
  import { page } from '$app/state';
  import { getBridge } from '../../core/client.js';
  import { canManageBilling } from '../../core/flags.js';
  import { errorMessage, translator } from '../../core/i18n.js';
  import { payerDetails, readCardSaved, startCardSetup } from '../../core/invoices.js';
  import { billing } from '../../core/stores.js';
  import Alert from '../shared/Alert.svelte';

  interface Props extends Omit<HTMLButtonAttributes, 'onclick'> {
    /** The button text. @default 'Add a card', in the screen's language */
    label?: string;
    /** Replaces the button text. */
    children?: Snippet;
  }

  let { label, children, class: className, style, ...rest }: Props = $props();

  const t = translator();
  const canManage = canManageBilling();
  const waiting = $derived($payerDetails.value?.paysBy?.method === 'card_pending');
  let opening = $state(false);
  let failure = $state<string | null>(null);
  let outcome = $state<'confirming' | 'saved' | null>(null);

  async function addCard() {
    if (opening) return;
    opening = true;
    failure = null;
    try {
      const { url } = await startCardSetup(location.href);
      window.location.assign(url);
    } catch (error) {
      failure = errorMessage(error, t, 'error.generic');
      opening = false;
    }
  }

  function cleanAddress() {
    const url = new URL(location.href);
    url.searchParams.delete('stripe_card_saved');
    url.searchParams.delete('session_id');
    try {
      replaceState(url, page.state);
    } catch {
      // The router is not ready yet: the address keeps the parameters.
    }
  }

  // Back from the provider's card page: confirm the card with Bridge, once.
  onMount(() => {
    const saved = readCardSaved(location.href);
    if (saved === null) return;
    let alive = true;
    outcome = 'confirming';
    const first = lastConfirmation === null || lastConfirmation.session !== saved.session;
    if (first) lastConfirmation = { session: saved.session, done: getBridge().billing.confirmCheckout(saved.session) };
    lastConfirmation!.done
      .then(
        () => {
          if (alive) outcome = 'saved';
        },
        (error: unknown) => {
          if (!alive) return;
          outcome = null;
          failure = errorMessage(error, t, 'error.generic');
        },
      )
      .finally(() => {
        if (!first) return;
        cleanAddress();
        void payerDetails.refresh();
        void billing.refresh();
      });
    return () => {
      alive = false;
    };
  });
</script>

{#if $canManage}
  {#if failure}
    <Alert variant="error">{failure}</Alert>
  {/if}
  {#if outcome === 'confirming'}
    <Alert variant="info" data-bridge-add-card-outcome="confirming">{t('billing.card.saving')}</Alert>
  {:else if outcome === 'saved'}
    <Alert variant="success" data-bridge-add-card-outcome="saved">{t('billing.card.saved')}</Alert>
  {/if}
  {#if waiting && outcome === null}
    <button
      type="button"
      class={['bridge-btn-secondary', 'bridge-billing-portal-btn', className]}
      {style}
      data-bridge-add-card
      data-loading={opening}
      disabled={opening}
      onclick={addCard}
      {...rest}
    >
      {#if children}{@render children()}{:else}{label ?? t('billing.card.add')}{/if}
    </button>
  {/if}
{/if}
