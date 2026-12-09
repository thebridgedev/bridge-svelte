<!--
  The workspace's invoices (TBP-1016): number, period, amount and status, newest
  first. A row opens the invoice the issuing system made (its own page, in a new
  tab) when there is one, and otherwise the printable billing details of that
  period, at `<billing base>/invoices/<id>`.

  `<BridgeBillingRoutes>` shows it on the subscription page. It shows nothing for
  a person who may not read the workspace's billing.
-->
<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements';
  import { peekConfig } from '../../core/client.js';
  import { errorMessage, translator } from '../../core/i18n.js';
  import { invoices, invoiceStatusLabel, isForbidden, type InvoiceBasis } from '../../core/invoices.js';
  import Alert from '../shared/Alert.svelte';
  import { formatAmount, formatDate } from './plan-format.js';

  interface Props extends HTMLAttributes<HTMLElement> {
    /** The section heading. @default 'Invoices', in the screen's language */
    heading?: string;
  }

  let { heading, class: className, style, ...rest }: Props = $props();

  const t = translator();

  const base = peekConfig()?.billingBase ?? '/subscription';
  const loaded = $derived($invoices);
  const list = $derived(loaded.value ?? []);
  const hidden = $derived(loaded.value === null && isForbidden(loaded.error));

  function period(invoice: InvoiceBasis): string {
    const start = formatDate(invoice.period.start);
    const end = formatDate(invoice.period.end);
    if (start && end) return `${start} – ${end}`;
    return start ?? end ?? '—';
  }

  const printable = (invoice: InvoiceBasis): string => `${base}/invoices/${encodeURIComponent(invoice.id)}`;
</script>

{#if !hidden}
  <section class={['bridge-billing-section', className]} {style} data-bridge-invoices {...rest}>
    <h2 class="bridge-billing-section-heading">{heading ?? t('billing.invoices.heading')}</h2>
    {#if loaded.value === null && loaded.error}
      <Alert variant="error">{errorMessage(loaded.error, t, 'error.generic')}</Alert>
    {:else if loaded.value === null}
      <p class="bridge-billing-section-empty" data-bridge-invoices-loading>{t('billing.loading')}</p>
    {:else if list.length === 0}
      <p class="bridge-billing-section-empty" data-bridge-invoices-empty>{t('billing.invoices.empty')}</p>
    {:else}
      <div class="bridge-billing-table-wrapper">
        <table class="bridge-billing-table">
          <thead>
            <tr>
              <th scope="col">{t('billing.invoices.number')}</th>
              <th scope="col">{t('billing.invoices.period')}</th>
              <th scope="col" class="bridge-billing-amount">{t('billing.amount')}</th>
              <th scope="col">{t('billing.status')}</th>
              <th scope="col"><span class="bridge-billing-sr-only">{t('billing.invoices.open')}</span></th>
            </tr>
          </thead>
          <tbody>
            {#each list as invoice (invoice.id)}
              <tr data-bridge-invoice-row={invoice.id} data-status={invoice.status}>
                <td data-bridge-invoice-number>{invoice.issued?.number ?? '—'}</td>
                <td>{period(invoice)}</td>
                <td class="bridge-billing-amount">{formatAmount(invoice.total, invoice.currency)}</td>
                <td><span class="bridge-billing-invoice-status" data-status={invoice.status}>{invoiceStatusLabel(invoice.status)}</span></td>
                <td class="bridge-billing-row-action">
                  {#if invoice.issued?.url}
                    <a href={invoice.issued.url} target="_blank" rel="noopener noreferrer" data-bridge-invoice-open="issued">{t('billing.invoices.viewInvoice')}</a>
                  {:else}
                    <a href={printable(invoice)} data-bridge-invoice-open="details">{t('billing.invoices.viewDetails')}</a>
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
