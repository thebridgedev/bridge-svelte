<!--
  Wrap the root layout's content in it:

    <BridgeBootstrap>{@render children()}</BridgeBootstrap>

  It runs the route guard again when the session or the flags change (a
  sign-out in another tab, a workspace switch, a flag turned off), and
  renders the dialogs the page opens: the upgrade dialog a plan limit opens,
  and the "confirm it is you" dialog `withRecheck()` and `confirmItIsYou()`
  open. While the workspace waits to be deleted, its Owner sees a notice above
  the page with the date and Restore (TBP-1165); `deletionNotice={false}`
  leaves it out for an app that shows its own.
-->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import { onDestroy } from 'svelte';
  import { afterNavigate, goto, invalidate, invalidateAll } from '$app/navigation';
  import { withReturnTo } from '@nebulr-group/bridge-auth-core';
  import { authPageAt } from '../core/routes.js';
  import { navigating } from '$app/state';
  import { bridgeClient, bridgeConfig } from '../core/client.js';
  import { closeUpgrade, upgradeRequest } from '../core/upgrade.js';
  import { cancelRecheck, recheckRequest } from '../core/recheck.js';
  import { clearNotice, notice } from '../core/notice.js';
  import { canManageBilling } from '../core/flags.js';
  import { FLAGS_DEPENDENCY, SESSION_DEPENDENCY } from '../bootstrap.js';
  import UpgradeDialog from './billing/UpgradeDialog.svelte';
  import RecheckDialog from './auth/RecheckDialog.svelte';
  import WorkspaceDeletionNotice from './WorkspaceDeletionNotice.svelte';

  let {
    children,
    deletionNotice = true,
  }: {
    children?: Snippet;
    /** The notice an Owner sees while the workspace waits to be deleted: its date, and Restore. @default true */
    deletionNotice?: boolean;
  } = $props();

  const mayUpgrade = canManageBilling();
  const Dialog = $derived(typeof $bridgeConfig?.upgradeDialog === 'function' ? $bridgeConfig.upgradeDialog : UpgradeDialog);
  const dialogOn = $derived($bridgeConfig?.upgradeDialog !== false);
  const upgradeHref = $derived($bridgeConfig?.paywall ?? `${$bridgeConfig?.billingBase ?? '/subscription'}/plan`);

  // An invalidation is a navigation to the current address, and a later navigation replaces one under way: a sign-in's
  // own `goto` would be lost to the flag results that arrive just after it. So the guard waits for a navigation to end.
  const waiting = new Set<string>();
  /**
   * Runs the guard again. In server session mode a change of session (a sign-out, a workspace switch) loads the server's
   * data again too: the hook decides the page by the rules and gives the layout the new session state.
   */
  function rerun(dependency: string) {
    if (dependency === SESSION_DEPENDENCY && $bridgeConfig?.serverSession) void invalidateAll();
    else void invalidate(dependency);
  }
  function guardAgain(dependency: string) {
    if (navigating.to !== null) waiting.add(dependency);
    else rerun(dependency);
  }
  afterNavigate(() => {
    const due = [...waiting];
    waiting.clear();
    for (const dependency of due) rerun(dependency);
  });

  let stops: (() => void)[] = [];
  let flagTimer: ReturnType<typeof setTimeout> | null = null;

  $effect(() => {
    const client = $bridgeClient;
    for (const stop of stops) stop();
    stops = [];
    if (client === null) return;
    const again = () => guardAgain(SESSION_DEPENDENCY);
    stops.push(client.on('signed-in', again), client.on('signed-out', again), client.on('workspace-changed', again));
    // Nobody is left to confirm it is them: the waiting action fails as cancelled.
    stops.push(client.on('signed-out', cancelRecheck));
    // The workspace now asks for a second step this session did not give (TBP-1078): never a quiet sign-out, on a public page
    // too. The sign-in page says why and asks for the second step, or to set one up, then comes back here.
    stops.push(client.on('signed-out', ({ reason }) => {
      const config = $bridgeConfig;
      if (reason !== 'second-step-required' || config === null || typeof location === 'undefined') return;
      if (authPageAt(location.pathname, config.authBase) !== null) return;
      const to = withReturnTo(`${config.authBase}/sign-in`, `${location.pathname}${location.search}`, config.returnToParam);
      // After the guard's own rerun for this sign-out, which would otherwise replace this navigation; a protected page's guard
      // has already gone to the sign-in page by then.
      void invalidate(SESSION_DEPENDENCY).finally(() => {
        if (authPageAt(location.pathname, config.authBase) === null) void goto(to);
      });
    }));
    // Flag results change in bursts (a reload after a notice); guard once they settle.
    let first = true;
    stops.push(
      client.flags.subscribe(() => {
        if (first) {
          first = false;
          return;
        }
        if (flagTimer !== null) clearTimeout(flagTimer);
        flagTimer = setTimeout(() => guardAgain(FLAGS_DEPENDENCY), 150);
      }),
    );
  });

  onDestroy(() => {
    for (const stop of stops) stop();
    if (flagTimer !== null) clearTimeout(flagTimer);
  });
</script>

{#if deletionNotice}
  <WorkspaceDeletionNotice />
{/if}

{@render children?.()}

{#if dialogOn && $upgradeRequest}
  <Dialog request={$upgradeRequest} {upgradeHref} canUpgrade={$mayUpgrade} onclose={closeUpgrade} />
{/if}

{#if $notice}
  <!-- A step that went well, said where the person went on to (TBP-1055), never a page of its own. -->
  {#key $notice.id}
    <div class="bridge-notice" data-bridge-notice role="status">
      <span>{$notice.text}</span>
      <button type="button" class="bridge-notice-close" aria-label="Close" data-bridge-notice-close onclick={clearNotice}>×</button>
    </div>
  {/key}
{/if}

{#if $recheckRequest}
  <RecheckDialog onconfirm={$recheckRequest.confirmed} oncancel={$recheckRequest.cancelled} />
{/if}
