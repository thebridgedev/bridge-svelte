<!--
  One metric's row in `CurrentUsage`, live from the quota store. Internal: not exported.
-->
<script lang="ts">
  import { useQuota } from '../../core/quota.js';
  import { unlimitedUsageLine, usageLine } from './quota-copy.js';

  interface Props {
    metric: string;
    label: string;
    /** What the billing facts say is used, for a metric without a limit (the quota read answers nothing for it). */
    used?: number;
  }

  let { metric, label, used }: Props = $props();

  const quota = useQuota(() => metric);
  const line = $derived(quota.snapshot ? usageLine(quota.snapshot) : quota.unlimited ? unlimitedUsageLine(used) : null);
</script>

<li
  class="bridge-billing-usage-row"
  data-bridge-usage-row={metric}
  data-state={line?.state ?? 'loading'}
  data-policy={quota.snapshot?.policy ?? (quota.unlimited ? 'none' : undefined)}
>
  <div class="bridge-billing-usage-head">
    <span class="bridge-billing-usage-name">{label}</span>
    <span class="bridge-billing-usage-amount" data-bridge-usage-amount>{line ? line.amount : '…'}</span>
  </div>
  {#if line && line.percent !== null}
    <div
      class="bridge-billing-usage-meter"
      role="progressbar"
      aria-label={`${label}: ${line.amount}`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={line.percent}
    >
      <div class="bridge-billing-usage-meter-fill" style:width="{line.percent}%"></div>
    </div>
  {/if}
  {#if line?.note}
    {#if line.state === 'full'}
      <span class="bridge-billing-usage-badge" data-bridge-usage-note>{line.note}</span>
    {:else}
      <span class="bridge-billing-usage-note" data-bridge-usage-note>{line.note}</span>
    {/if}
  {/if}
</li>
