<!--
  The dialog a plan limit or a missing plan feature opens. `<BridgeBootstrap>`
  renders it whenever a request is open (a 402 through `bridgeFetch`, or an
  upgrade prompt). A person who may manage billing (the `billingManage` flag)
  gets a link to the plan page; anyone else is told to ask the owner.
-->
<script lang="ts">
  import type { HTMLDialogAttributes } from 'svelte/elements';
  import { sanitizeReturnTo } from '@nebulr-group/bridge-auth-core';
  import { translator } from '../../core/i18n.js';
  import { keep, textParts } from '../../core/text-parts.js';
  import type { UpgradeDialogProps } from '../../core/upgrade.js';

  interface Props extends UpgradeDialogProps, Omit<HTMLDialogAttributes, 'onclose'> {}

  let { request, upgradeHref, canUpgrade, onclose, class: className, style, ...rest }: Props = $props();

  const t = translator();
  let dialog: HTMLDialogElement | undefined = $state();

  $effect(() => {
    if (dialog && !dialog.open) dialog.showModal();
  });

  const hasNumbers = $derived(typeof request.used === 'number' && typeof request.limit === 'number');
  // A link from the request is used only when it is a path on this site.
  const href = $derived(sanitizeReturnTo(request.upgradeHref) ?? upgradeHref);
  // The numbers and the metric are in bold wherever the language puts them.
  const usedParts = $derived(textParts(t('billing.upgrade.usedOf', keep(['used', 'limit', 'metric'])), ['used', 'limit', 'metric']));
  const reachedParts = $derived(textParts(t('billing.upgrade.reachedMetric', keep(['metric'])), ['metric']));
  const valueOf = (name: string): string =>
    name === 'used' ? (request.used?.toLocaleString() ?? '') : name === 'limit' ? (request.limit?.toLocaleString() ?? '') : (request.metric ?? '');
</script>

<dialog
  bind:this={dialog}
  class={['bridge-team-dialog', 'bridge-upgrade-dialog', className]}
  {style}
  data-bridge-upgrade-dialog
  data-variant={request.kind}
  data-metric={request.metric ?? undefined}
  data-feature={request.entitlement ?? request.flag ?? undefined}
  aria-labelledby="bridge-upgrade-dialog-title"
  onclose={() => onclose()}
  {...rest}
>
  <div class="bridge-team-dialog-content">
    {#if request.kind === 'feature'}
      <h3 id="bridge-upgrade-dialog-title" class="bridge-team-dialog-title">{t('billing.upgrade.featureTitle')}</h3>
      <p class="bridge-team-dialog-message" data-bridge-upgrade-dialog-message data-variant={canUpgrade ? 'admin' : 'member'}>
        {canUpgrade ? t('billing.upgrade.featureAdmin') : t('billing.upgrade.featureMember')}
      </p>
    {:else}
      <h3 id="bridge-upgrade-dialog-title" class="bridge-team-dialog-title">{t('billing.upgrade.limitTitle')}</h3>
      <p class="bridge-team-dialog-message" data-bridge-upgrade-dialog-message data-variant={canUpgrade ? 'admin' : 'member'}>
        {#if hasNumbers && request.metric}
          {#each usedParts as part}{#if 'text' in part}{part.text}{:else if part.value === 'metric'}<strong data-bridge-upgrade-dialog-metric>{valueOf(part.value)}</strong>{:else}<strong>{valueOf(part.value)}</strong>{/if}{/each}
        {:else if request.metric}
          {#each reachedParts as part}{#if 'text' in part}{part.text}{:else}<strong data-bridge-upgrade-dialog-metric>{valueOf(part.value)}</strong>{/if}{/each}
        {:else}
          {t('billing.upgrade.reached')}
        {/if}
        {canUpgrade ? t('billing.upgrade.limitAdmin') : t('billing.upgrade.limitMember')}
      </p>
    {/if}
    <div class="bridge-team-dialog-actions">
      {#if canUpgrade}
        <button type="button" class="bridge-btn bridge-btn-secondary" onclick={() => onclose()}>{t('billing.upgrade.notNow')}</button>
        <a class="bridge-btn bridge-btn-primary" {href} data-bridge-upgrade-dialog-cta onclick={() => onclose()}>{t('billing.upgrade.cta')}</a>
      {:else}
        <button type="button" class="bridge-btn bridge-btn-primary" onclick={() => onclose()}>{t('billing.upgrade.ok')}</button>
      {/if}
    </div>
  </div>
</dialog>
