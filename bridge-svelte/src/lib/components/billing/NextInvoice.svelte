<!--
  What the next invoice comes to so far (TBP-1221): the plan, each add-on and
  the usage above what is included at the prices Billing charges (a deal's own
  prices and discounts applied), the total and the date it is made.

    <NextInvoice />

  "Next invoice on Jan 8, 2027: about €12.00 so far, excl. tax". It moves with
  the usage: read again whenever a metric's count changes (the same live
  updates as `CurrentUsage`) and on every billing change. An extra nothing
  prices says why: "Not billed" for a hard limit, "No price set" for a metered
  one. Tax is in when Billing knows it; otherwise the total is before tax.
  It shows nothing when nothing is billed, or for a person who may not read
  the workspace's billing. An estimate, never the invoice.

  `<BridgeBillingRoutes>` shows it on the subscription page under the usage;
  `nextInvoice={false}` there leaves it off.
-->
<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements';
  import { nextInvoice, watchUsageForNextInvoice } from '../../core/next-invoice.js';
  import { translator } from '../../core/i18n.js';
  import { isForbidden } from '../../core/invoices.js';
  import { nextInvoiceCopy, rowKind } from './next-invoice-copy.js';

  interface Props extends HTMLAttributes<HTMLElement> {
    /** The section heading. @default 'Next invoice', in the screen's language */
    heading?: string;
    /** Each metric's name, by its key, such as `{ qr_codes: 'QR codes' }`, over the name set in Bridge. @default the metric's name in Bridge, else the key as words */
    labels?: Readonly<Record<string, string>>;
  }

  let { heading, labels, class: className, style, ...rest }: Props = $props();

  const t = translator();

  $effect(() => watchUsageForNextInvoice());

  // A person who may not read the workspace's billing sees nothing, even after an earlier answer.
  const copy = $derived($nextInvoice.value && !isForbidden($nextInvoice.error) ? nextInvoiceCopy($nextInvoice.value, labels) : null);
</script>

{#if copy}
  <section class={['bridge-billing-section', className]} {style} data-bridge-next-invoice {...rest}>
    <h2 class="bridge-billing-section-heading">{heading ?? t('billing.next.heading')}</h2>
    <p class="bridge-billing-section-note" data-bridge-next-invoice-summary>{copy.summary}</p>
    <ul class="bridge-billing-usage">
      {#each copy.rows as row (`${row.kind}:${row.key}`)}
        <li class="bridge-billing-usage-row" data-bridge-next-invoice-line={row.key} data-kind={row.kind} data-priced={row.priced}>
          <div class="bridge-billing-usage-head">
            <span class="bridge-billing-usage-name">{row.name} <span class="bridge-invoice-line-kind">{rowKind(row)}</span></span>
            <span class="bridge-billing-usage-amount" data-bridge-next-invoice-amount>{row.amount}</span>
          </div>
          {#if row.detail}
            <span class="bridge-billing-usage-note" data-bridge-next-invoice-detail>{row.detail}</span>
          {/if}
        </li>
      {/each}
    </ul>
    <dl class="bridge-invoice-totals" data-bridge-next-invoice-totals>
      {#if copy.dealDiscount}
        <div data-bridge-next-invoice-deal-discount><dt>{t('billing.dealDiscount')}</dt><dd>{copy.dealDiscount}</dd></div>
      {/if}
      {#if copy.tax}
        <div><dt>{t('billing.subtotal')}</dt><dd>{copy.subtotal}</dd></div>
        <div data-bridge-next-invoice-tax><dt>{copy.tax.label}</dt><dd>{copy.tax.amount}</dd></div>
      {/if}
      <div class="bridge-invoice-total" data-bridge-next-invoice-total>
        <dt>{t('billing.next.totalSoFar')}{#if copy.taxNote}<span class="bridge-billing-sr-only">, </span> <span class="bridge-invoice-line-kind">{copy.taxNote}</span>{/if}</dt>
        <dd>{copy.total}</dd>
      </div>
    </dl>
  </section>
{/if}
