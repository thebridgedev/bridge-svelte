<!--
  The signed-in person's approval requests, for the app's own pages:
  agents acting for them (an AI assistant, the app's command-line tool, or the
  app itself) ask before a sensitive action, such as sending 230 invoices.
  Each request names the agent, what it wants to do and the workspace, with
  Approve and Deny, one tap each; past requests show how they were answered.
  It looks again every few seconds while a request waits, and when the tab
  comes back. Bridge decides who may answer: only the person, in their own
  session of the app, never an assistant's or a tool's.
-->
<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements';
  import { onDestroy, onMount } from 'svelte';
  import { getBridge } from '../../core/client.js';
  import type { BridgeMessages } from '../../core/config.js';
  import { errorMessage, translator } from '../../core/i18n.js';
  import Alert from '../shared/Alert.svelte';
  import Spinner from '../shared/Spinner.svelte';
  import { approvalRows, withAnswer, type ApprovalRow, type ListedApproval } from './approvals.js';

  interface Props extends HTMLAttributes<HTMLDivElement> {
    /** Heading above the list. @default "Approval requests"; `null` for none */
    heading?: string | null;
    /** Show only the waiting requests. @default false */
    pendingOnly?: boolean;
    /** How often to look again while a request waits, in ms; 0 never. @default 5000 */
    refreshMs?: number;
    /** Called after the person answered one. */
    onAnswer?: (approval: ApprovalRow) => void;
    onError?: (error: unknown) => void;
    messages?: BridgeMessages;
  }

  let { heading = undefined, pendingOnly = false, refreshMs = 5000, onAnswer, onError, messages, class: className, ...rest }: Props = $props();

  const t = $derived(translator(messages));
  let rows = $state<ApprovalRow[] | null>(null);
  let busy = $state<string | null>(null);
  let failure = $state<string | null>(null);
  let timer: ReturnType<typeof setInterval> | null = null;

  const shown = $derived(rows === null ? null : pendingOnly ? rows.filter((each) => each.status === 'pending') : rows);
  const agentKind = (row: ApprovalRow) => (row.agentKind === 'assistant' ? t('approvals.agent.assistant') : row.agentKind === 'cli' ? t('approvals.agent.cli') : t('approvals.agent.app'));

  async function load() {
    try {
      const answer = (await getBridge().approvals.list()) as { approvals: readonly ListedApproval[] };
      rows = approvalRows(answer.approvals);
    } catch (error) {
      if (rows === null) rows = [];
      onError?.(error);
    }
  }

  function visible() {
    if (document.visibilityState === 'visible') void load();
  }

  onMount(() => {
    void load();
    if (refreshMs > 0) timer = setInterval(() => {
      if (rows?.some((each) => each.status === 'pending') && document.visibilityState === 'visible') void load();
    }, refreshMs);
    document.addEventListener('visibilitychange', visible);
  });

  onDestroy(() => {
    if (timer !== null) clearInterval(timer);
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', visible);
  });

  async function answer(row: ApprovalRow, approve: boolean) {
    if (busy !== null) return;
    busy = row.id;
    failure = null;
    try {
      const answered = (await getBridge().approvals.answer(row.id, approve)) as { approval: ListedApproval };
      rows = withAnswer(rows ?? [], answered.approval);
      const updated = rows.find((each) => each.id === row.id);
      if (updated !== undefined) onAnswer?.(updated);
    } catch (error) {
      failure = errorMessage(error, t);
      onError?.(error);
      await load();
    } finally {
      busy = null;
    }
  }
</script>

<div class="bridge-approvals {className ?? ''}" data-bridge-approvals {...rest}>
  {#if heading !== null}<h3>{heading ?? t('approvals.heading')}</h3>{/if}
  <p class="bridge-passkey-meta">{t('approvals.intro')}</p>
  {#if failure}<Alert variant="error">{failure}</Alert>{/if}
  {#if shown === null}
    <Spinner size={16} />
  {:else if shown.length === 0}
    <p data-bridge-approvals-empty>{t('approvals.empty')}</p>
  {:else}
    <ul class="bridge-passkey-list">
      {#each shown as row (row.id)}
        <li data-bridge-approval={row.id} data-status={row.status} data-action={row.action}>
          <div>
            <strong data-bridge-approval-agent>{t('approvals.asks', { agent: row.agent })}</strong>
            <p data-bridge-approval-message>{row.message}</p>
            <div class="bridge-passkey-meta">
              {[agentKind(row), row.workspace === null ? null : t('approvals.workspace', { name: row.workspace }), new Date(row.requestedAt).toLocaleString()].filter(Boolean).join(' · ')}
            </div>
            {#if row.status !== 'pending'}
              <div class="bridge-passkey-meta" data-bridge-approval-status>{t(`approvals.status.${row.status}`)}</div>
            {/if}
          </div>
          {#if row.status === 'pending'}
            <div>
              <button type="button" class="bridge-btn bridge-btn-primary" data-bridge-approval-approve onclick={() => answer(row, true)} disabled={busy !== null}>
                {#if busy === row.id}<Spinner size={16} />{/if} {t('approvals.approve')}
              </button>
              <button type="button" class="bridge-btn bridge-btn-secondary" data-bridge-approval-deny onclick={() => answer(row, false)} disabled={busy !== null}>{t('approvals.deny')}</button>
            </div>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</div>
