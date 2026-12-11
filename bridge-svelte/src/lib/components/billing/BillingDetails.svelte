<!--
  The buyer on the workspace's invoices (TBP-1016): company name, address, VAT
  number and the address invoices go to. A person with the `billingManage` flag
  edits them and saves; anyone else who may read the workspace's billing sees
  them. Changes apply from the next invoice.

  It also says who emails the invoices: the payment provider, when one issues
  them, or the app itself.

  `<BridgeBillingRoutes>` shows it on the subscription page. It shows nothing for
  a person who may not read the workspace's billing.
-->
<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements';
  import { get } from 'svelte/store';
  import { canManageBilling } from '../../core/flags.js';
  import { errorMessage, translator } from '../../core/i18n.js';
  import { invoices, isForbidden, payerDetails, updatePayer, type PayerDetails } from '../../core/invoices.js';
  import Alert from '../shared/Alert.svelte';

  interface Props extends HTMLAttributes<HTMLElement> {
    /** The section heading. @default 'Billing details', in the screen's language */
    heading?: string;
    /** The app's name, in "Invoices are sent by <app> from its own system". @default 'the app', in the screen's language */
    appName?: string;
  }

  let { heading, appName, class: className, style, ...rest }: Props = $props();

  const t = translator();

  const canManage = canManageBilling();
  const loaded = $derived($payerDetails);
  const details = $derived(loaded.value);
  const hidden = $derived(details === null && isForbidden(loaded.error));

  // Who emails invoices: the latest invoice's issuer says whether a payment provider issues them (null: the app).
  const latest = $derived($invoices.value?.[0] ?? null);
  const sender = $derived(latest === null ? null : latest.issuer !== null ? 'provider' : 'app');

  type Form = { name: string; address: string; taxId: string; invoiceEmail: string };
  const fromDetails = (d: PayerDetails | null): Form => ({ name: d?.name ?? '', address: d?.address ?? '', taxId: d?.taxId ?? '', invoiceEmail: d?.invoiceEmail ?? '' });

  // Filled at once from details already fetched, so the first render (also on the server) shows them.
  const known = get(payerDetails).value;
  let form = $state<Form>(fromDetails(known));
  let loadedFrom: PayerDetails | null = known;
  let saving = $state(false);
  let saved = $state(false);
  let failure = $state<string | null>(null);

  // Fill the form from the details when they arrive or change, unless the person is editing.
  $effect(() => {
    if (details === null || details === loadedFrom) return;
    const editing = loadedFrom !== null && JSON.stringify(form) !== JSON.stringify(fromDetails(loadedFrom));
    loadedFrom = details;
    if (!editing) form = fromDetails(details);
  });

  const initial = $derived(details === null ? form : fromDetails(details));
  const dirty = $derived(JSON.stringify(form) !== JSON.stringify(fromDetails(details)));

  async function save(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (saving || !$canManage) return;
    saving = true;
    saved = false;
    failure = null;
    try {
      const change = { name: form.name.trim(), address: form.address.trim(), taxId: form.taxId.trim(), invoiceEmail: form.invoiceEmail.trim() };
      const next = await updatePayer(change);
      loadedFrom = next;
      form = fromDetails(next);
      saved = true;
      await payerDetails.refresh();
    } catch (error) {
      failure = error instanceof Error && !('kind' in error) && error.message ? error.message : errorMessage(error, t, 'error.generic');
    } finally {
      saving = false;
    }
  }
</script>

{#if !hidden}
  <section class={['bridge-billing-section', className]} {style} data-bridge-billing-details data-editable={$canManage} {...rest}>
    <h2 class="bridge-billing-section-heading">{heading ?? t('billing.details.heading')}</h2>
    {#if details === null && loaded.error}
      <Alert variant="error">{errorMessage(loaded.error, t, 'error.generic')}</Alert>
    {:else if details === null}
      <p class="bridge-billing-section-empty" data-bridge-billing-details-loading>{t('billing.loading')}</p>
    {:else if $canManage}
      <form class="bridge-billing-details-form" onsubmit={save} data-bridge-billing-details-form>
        <div class="bridge-billing-field">
          <label class="bridge-label" for="bridge-billing-name">{t('billing.details.companyName')}</label>
          <input id="bridge-billing-name" class="bridge-input" type="text" autocomplete="organization" maxlength="200" bind:value={form.name} data-bridge-billing-details-name />
        </div>
        <div class="bridge-billing-field">
          <label class="bridge-label" for="bridge-billing-address">{t('billing.details.address')}</label>
          <textarea id="bridge-billing-address" class="bridge-input" rows="3" autocomplete="street-address" maxlength="500" bind:value={form.address} data-bridge-billing-details-address></textarea>
        </div>
        <div class="bridge-billing-field">
          <label class="bridge-label" for="bridge-billing-tax-id">{t('billing.vatNumber')}</label>
          <input id="bridge-billing-tax-id" class="bridge-input" type="text" maxlength="40" bind:value={form.taxId} data-bridge-billing-details-tax-id />
        </div>
        <div class="bridge-billing-field">
          <label class="bridge-label" for="bridge-billing-invoice-email">{t('billing.details.invoiceEmail')}</label>
          <input id="bridge-billing-invoice-email" class="bridge-input" type="email" autocomplete="email" maxlength="320" bind:value={form.invoiceEmail} data-bridge-billing-details-invoice-email />
        </div>
        {#if failure}
          <Alert variant="error">{failure}</Alert>
        {:else if saved && !dirty}
          <Alert variant="success">{t('billing.details.saved')}</Alert>
        {/if}
        <div class="bridge-billing-details-actions">
          <button type="submit" class="bridge-btn-primary" data-bridge-billing-details-save data-loading={saving} disabled={saving || !dirty}>
            {saving ? t('billing.saving') : t('billing.details.save')}
          </button>
        </div>
      </form>
    {:else}
      <dl class="bridge-billing-details-list" data-bridge-billing-details-readonly>
        <div><dt class="bridge-billing-label">{t('billing.details.companyName')}</dt><dd>{initial.name || '—'}</dd></div>
        <div><dt class="bridge-billing-label">{t('billing.details.address')}</dt><dd class="bridge-billing-address">{initial.address || '—'}</dd></div>
        <div><dt class="bridge-billing-label">{t('billing.vatNumber')}</dt><dd>{initial.taxId || '—'}</dd></div>
        <div><dt class="bridge-billing-label">{t('billing.details.invoiceEmail')}</dt><dd>{initial.invoiceEmail || '—'}</dd></div>
      </dl>
    {/if}
    {#if details !== null}
      <p class="bridge-billing-section-note" data-bridge-billing-details-note>{t('billing.details.applyNext')}</p>
      {#if sender === 'provider'}
        <p class="bridge-billing-section-note" data-bridge-billing-details-sender="provider">{t('billing.details.sentByProvider')}</p>
      {:else if sender === 'app'}
        <p class="bridge-billing-section-note" data-bridge-billing-details-sender="app">{t('billing.details.sentByApp', { app: appName ?? t('billing.details.theApp') })}</p>
      {/if}
    {/if}
  </section>
{/if}
