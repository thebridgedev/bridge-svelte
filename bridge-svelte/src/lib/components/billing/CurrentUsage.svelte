<!--
  This period's usage of each metric the plan counts (TBP-1208): what is used,
  what the plan includes, a bar, and for a metered metric what the extra comes
  to on the next invoice ("1 extra · $1.00 on the next invoice"). A hard limit
  shows "4 of 5" without a price.

    <CurrentUsage labels={{ qr_codes: 'QR codes' }} />

  The rows move by themselves, with the same live updates as `QuotaBanner`.
  It shows nothing when the plan counts nothing, or for a person who may not
  read the workspace's billing. Numbers only, never a gate.

  `<BridgeBillingRoutes>` shows it on the subscription page under the current
  plan; `usage={false}` there leaves it off.
-->
<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements';
  import { billing } from '../../core/stores.js';
  import { formatDate } from './plan-format.js';
  import { metricName } from './quota-copy.js';
  import UsageRow from './UsageRow.svelte';

  interface Props extends HTMLAttributes<HTMLElement> {
    /** The section heading. @default 'Usage' */
    heading?: string;
    /** Each metric's name, by its key, such as `{ qr_codes: 'QR codes' }`. @default the key, as words */
    labels?: Readonly<Record<string, string>>;
  }

  let { heading = 'Usage', labels, class: className, style, ...rest }: Props = $props();

  const facts = $derived($billing.value);
  const metrics = $derived(facts ? Object.keys(facts.limits ?? {}).sort((a, b) => a.localeCompare(b)) : []);
  const period = $derived.by(() => {
    const start = formatDate(facts?.periodStart);
    const end = formatDate(facts?.periodEnd);
    return start && end ? `This period: ${start} – ${end}` : null;
  });
</script>

{#if facts && metrics.length > 0}
  <section class={['bridge-billing-section', className]} {style} data-bridge-usage {...rest}>
    <h2 class="bridge-billing-section-heading">{heading}</h2>
    {#if period}
      <p class="bridge-billing-section-note" data-bridge-usage-period>{period}</p>
    {/if}
    <ul class="bridge-billing-usage">
      {#each metrics as metric (metric)}
        <UsageRow {metric} label={labels?.[metric] ?? metricName(metric)} used={facts.usage?.[metric]} />
      {/each}
    </ul>
  </section>
{/if}
