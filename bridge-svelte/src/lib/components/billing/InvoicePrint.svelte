<!--
  One period's billing details, printable (TBP-1016): the lines with their
  discounts, the deal's discount, tax and totals, and the buyer. It is not an
  invoice, and says so: the invoice comes from the issuing system. Print prints
  this page only.

  `<BridgeBillingRoutes>` serves it at `<billing base>/invoices/<id>`; elsewhere,
  pass the basis's `id`.
-->
<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements';
  import { getBridge } from '../../core/client.js';
  import { errorMessage, translator, type BridgeMessageKey } from '../../core/i18n.js';
  import { getInvoice, invoices, invoiceStatusLabel, type InvoiceBasis, type InvoiceLine } from '../../core/invoices.js';
  import { get } from 'svelte/store';
  import Alert from '../shared/Alert.svelte';
  import Spinner from '../shared/Spinner.svelte';
  import { formatAmount, formatDate } from './plan-format.js';

  interface Props extends HTMLAttributes<HTMLElement> {
    /** The invoice basis to show. */
    id: string;
  }

  let { id, class: className, style, ...rest }: Props = $props();

  const t = translator();

  // Already in the list when the person came from it; otherwise fetched on its own.
  const listed = (wanted: string): InvoiceBasis | null => get(invoices).value?.find((each) => each.id === wanted) ?? null;
  let fetched = $state<InvoiceBasis | null>(null);
  let failure = $state<string | null>(null);
  const invoice = $derived(fetched?.id === id ? fetched : listed(id));

  $effect(() => {
    const wanted = id;
    if (listed(wanted) !== null) return;
    let alive = true;
    failure = null;
    getInvoice(wanted, getBridge()).then(
      (found) => {
        if (alive) fetched = found;
      },
      (error: unknown) => {
        if (alive) failure = (error as { status?: number } | null)?.status === 404 ? t('billing.invoice.notFound') : errorMessage(error, t, 'error.generic');
      },
    );
    return () => {
      alive = false;
    };
  });

  const money = (amount: number | null | undefined, basis: InvoiceBasis): string => formatAmount(amount ?? 0, basis.currency);
  const percent = (basisPoints: number): string => `${(basisPoints / 100).toLocaleString(undefined, { maximumFractionDigits: 2 })}%`;
  const lineKind: Record<InvoiceLine['kind'], BridgeMessageKey> = { plan: 'billing.line.plan', addon: 'billing.line.addon', usage: 'billing.line.usage', proration: 'billing.line.proration' };

  function period(basis: InvoiceBasis): string {
    const start = formatDate(basis.period.start);
    const end = formatDate(basis.period.end);
    return start && end ? `${start} – ${end}` : (start ?? end ?? '—');
  }
</script>

<article class={['bridge-billing-section', 'bridge-invoice', className]} {style} data-bridge-invoice={id} {...rest}>
  {#if invoice}
    <header class="bridge-invoice-header">
      <div>
        <h2 class="bridge-billing-section-heading">{t('billing.invoice.heading', { period: period(invoice) })}</h2>
        <p class="bridge-invoice-not" data-bridge-invoice-not-an-invoice>{t('billing.invoice.notAnInvoice')}</p>
      </div>
      <button type="button" class="bridge-btn-secondary" data-bridge-invoice-print onclick={() => window.print()}>{t('billing.invoice.print')}</button>
    </header>

    <dl class="bridge-billing-details-list bridge-invoice-facts">
      <div><dt class="bridge-billing-label">{t('billing.invoice.number')}</dt><dd>{invoice.issued?.number ?? '—'}</dd></div>
      <div><dt class="bridge-billing-label">{t('billing.status')}</dt><dd data-bridge-invoice-status={invoice.status}>{invoiceStatusLabel(invoice.status)}</dd></div>
      {#if invoice.issued?.issuedAt}
        <div><dt class="bridge-billing-label">{t('billing.invoice.issued')}</dt><dd>{formatDate(invoice.issued.issuedAt)}</dd></div>
      {/if}
      {#if invoice.issued?.dueAt}
        <div><dt class="bridge-billing-label">{t('billing.invoice.due')}</dt><dd>{formatDate(invoice.issued.dueAt)}</dd></div>
      {/if}
      {#if invoice.paidAt}
        <div><dt class="bridge-billing-label">{t('billing.invoice.paid')}</dt><dd>{formatDate(invoice.paidAt)}</dd></div>
      {/if}
    </dl>

    {#if invoice.buyer}
      <div class="bridge-invoice-buyer" data-bridge-invoice-buyer>
        <span class="bridge-billing-label">{t('billing.invoice.billedTo')}</span>
        {#if invoice.buyer.name}<strong>{invoice.buyer.name}</strong>{/if}
        {#if invoice.buyer.address}<span class="bridge-billing-address">{invoice.buyer.address}</span>{/if}
        {#if invoice.buyer.country}<span>{invoice.buyer.country}</span>{/if}
        {#if invoice.buyer.taxId}<span>{t('billing.invoice.vatNumber', { taxId: invoice.buyer.taxId })}</span>{/if}
        {#if invoice.buyer.invoiceEmail}<span>{invoice.buyer.invoiceEmail}</span>{/if}
      </div>
    {/if}

    <div class="bridge-billing-table-wrapper">
      <table class="bridge-billing-table" data-bridge-invoice-lines>
        <thead>
          <tr>
            <th scope="col">{t('billing.invoice.item')}</th>
            <th scope="col" class="bridge-billing-amount">{t('billing.invoice.quantity')}</th>
            <th scope="col" class="bridge-billing-amount">{t('billing.invoice.listPrice')}</th>
            <th scope="col" class="bridge-billing-amount">{t('billing.invoice.discount')}</th>
            <th scope="col" class="bridge-billing-amount">{t('billing.amount')}</th>
          </tr>
        </thead>
        <tbody>
          {#each invoice.lines as line, index (index)}
            <tr data-bridge-invoice-line={line.kind}>
              <td><span class="bridge-invoice-line-name">{line.name}</span> <span class="bridge-invoice-line-kind">{lineKind[line.kind] === undefined ? line.kind : t(lineKind[line.kind])}</span></td>
              <td class="bridge-billing-amount">{line.quantity}</td>
              <td class="bridge-billing-amount">{money(line.listAmount, invoice)}</td>
              <td class="bridge-billing-amount">{line.listAmount * line.quantity > line.amount ? `−${money(line.listAmount * line.quantity - line.amount, invoice)}` : '—'}</td>
              <td class="bridge-billing-amount">{money(line.amount, invoice)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>

    <dl class="bridge-invoice-totals" data-bridge-invoice-totals>
      {#if invoice.dealDiscount}
        <div data-bridge-invoice-deal-discount><dt>{t('billing.dealDiscount')}</dt><dd>−{money(invoice.dealDiscount, invoice)}</dd></div>
      {/if}
      <div><dt>{t('billing.subtotal')}</dt><dd>{money(invoice.subtotal, invoice)}</dd></div>
      {#if invoice.tax && invoice.tax.basisPoints !== null}
        <div data-bridge-invoice-tax><dt>{t('billing.invoice.tax', { rate: percent(invoice.tax.basisPoints) })}</dt><dd>{money(invoice.tax.amount, invoice)}</dd></div>
      {/if}
      <div class="bridge-invoice-total" data-bridge-invoice-total><dt>{t('billing.invoice.total')}</dt><dd>{money(invoice.total, invoice)}</dd></div>
    </dl>
  {:else if failure}
    <Alert variant="error">{failure}</Alert>
  {:else}
    <Spinner />
  {/if}
</article>
