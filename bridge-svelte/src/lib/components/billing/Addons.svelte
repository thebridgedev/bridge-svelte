<!--
  The add-ons the app sells next to its plans (TBP-819): each with its price and
  Add or Remove. Add goes through the payment provider as a plan change does: a
  checkout, or the running subscription changed and paid now (the row waits
  for the payment). Remove takes effect at the end of the period, and the row
  says when it ends.

  `<BridgeBillingRoutes>` shows it on the subscription page under the current
  plan; `addons={false}` there leaves it off. It shows nothing when the app
  sells no add-ons. The buttons are for people with the `billingManage` flag.
-->
<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements';
  import { onDestroy } from 'svelte';
  import { getBridge } from '../../core/client.js';
  import { canManageBilling } from '../../core/flags.js';
  import { errorMessage, translator } from '../../core/i18n.js';
  import { watchPayment } from '../../core/payment-watch.js';
  import { billing, plans } from '../../core/stores.js';
  import { addAddon, addonPrice, addons, heldAddon, removeAddon, type Addon } from '../../core/addons.js';
  import Alert from '../shared/Alert.svelte';
  import Spinner from '../shared/Spinner.svelte';
  import { formatDate, formatPrice } from './plan-format.js';

  interface Props extends HTMLAttributes<HTMLElement> {
    /** The section heading. @default 'Add-ons' */
    heading?: string;
  }

  let { heading = 'Add-ons', class: className, style, ...rest }: Props = $props();

  const canManage = canManageBilling();
  const loaded = $derived($addons);
  const list = $derived(loaded.value ?? []);
  const facts = $derived($billing.value);
  const currentPlan = $derived(facts?.plan ? ($plans.value?.find((plan) => plan.key === facts.plan?.key) ?? null) : null);

  // The add-on being added or taken off now, one at a time; an add waiting for its payment until the facts hold it.
  let busy = $state<string | null>(null);
  let confirming = $state<string | null>(null);
  let failure = $state<string | null>(null);
  let stopWatching: (() => void) | undefined;

  function watch(key: string): void {
    stopWatching?.();
    confirming = key;
    stopWatching = watchPayment({
      refresh: async () => {
        await getBridge().billing.refresh();
        await billing.refresh();
      },
    });
  }

  $effect(() => {
    if (confirming !== null && heldAddon(facts, confirming) !== null) {
      stopWatching?.();
      stopWatching = undefined;
      confirming = null;
    }
  });

  onDestroy(() => stopWatching?.());

  async function add(addon: Addon): Promise<void> {
    if (busy !== null) return;
    busy = addon.key;
    failure = null;
    try {
      const change = await addAddon(addon.key);
      if (change.status === 'payment_required') {
        window.location.assign(change.checkout.url);
        return;
      }
      if (change.status === 'waiting_for_payment') watch(addon.key);
      await billing.refresh();
    } catch (error) {
      failure = errorMessage(error, translator(), 'error.generic');
    } finally {
      busy = null;
    }
  }

  async function remove(addon: Addon): Promise<void> {
    if (busy !== null) return;
    busy = addon.key;
    failure = null;
    try {
      await removeAddon(addon.key);
      await billing.refresh();
    } catch (error) {
      failure = errorMessage(error, translator(), 'error.generic');
    } finally {
      busy = null;
    }
  }
</script>

{#if list.length > 0 || (loaded.value === null && loaded.error)}
  <section class={['bridge-billing-section', className]} {style} data-bridge-addons {...rest}>
    <h2 class="bridge-billing-section-heading">{heading}</h2>
    {#if loaded.value === null && loaded.error}
      <Alert variant="error">{errorMessage(loaded.error, translator(), 'error.generic')}</Alert>
    {:else}
      <p class="bridge-billing-section-note">Bought on top of your plan, and billed with it.</p>
      {#if failure}
        <Alert variant="error">{failure}</Alert>
      {/if}
      <div class="bridge-billing-table-wrapper">
        <table class="bridge-billing-table">
          <thead>
            <tr>
              <th scope="col">Add-on</th>
              <th scope="col" class="bridge-billing-amount">Price</th>
              <th scope="col"><span class="bridge-billing-sr-only">Status</span></th>
            </tr>
          </thead>
          <tbody>
            {#each list as addon (addon.key)}
              {@const held = heldAddon(facts, addon.key)}
              {@const price = addonPrice(addon, currentPlan)}
              <tr data-bridge-addon-row={addon.key} data-state={confirming === addon.key ? 'confirming' : held?.endsAtPeriodEnd ? 'ending' : held ? 'added' : 'offered'}>
                <td>
                  <div class="bridge-billing-addon-name">{addon.name}</div>
                  {#if addon.description}
                    <div class="bridge-billing-addon-description">{addon.description}</div>
                  {/if}
                </td>
                <td class="bridge-billing-amount" data-bridge-addon-price>{price ? `+ ${formatPrice(price)}` : '—'}</td>
                <td class="bridge-billing-row-action">
                  {#if confirming === addon.key}
                    <span class="bridge-billing-addon-state" role="status" data-bridge-addon-confirming>
                      <Spinner size={14} /> Confirming your payment…
                    </span>
                  {:else if held?.endsAtPeriodEnd}
                    <span class="bridge-billing-addon-state" data-bridge-addon-ends>
                      {formatDate(facts?.periodEnd) ? `Ends ${formatDate(facts?.periodEnd)}` : 'Ends at the end of the period'}
                    </span>
                  {:else if held}
                    <span class="bridge-billing-addon-state" data-state="added" data-bridge-addon-added>Added</span>
                    {#if $canManage}
                      <button type="button" class="bridge-btn-secondary" data-bridge-addon-remove disabled={busy !== null} onclick={() => remove(addon)}>
                        {busy === addon.key ? 'Removing…' : 'Remove'}
                      </button>
                    {/if}
                  {:else if $canManage}
                    <button type="button" class="bridge-btn-primary" data-bridge-addon-add disabled={busy !== null || !facts?.plan} onclick={() => add(addon)}>
                      {busy === addon.key ? 'Adding…' : 'Add'}
                    </button>
                  {/if}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
  </section>
{/if}
