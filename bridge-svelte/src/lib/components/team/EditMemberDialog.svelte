<!--
  Changes a member's role, or turns their access off and on. Every role is
  listed; those the editor may not assign are greyed with Bridge's reason.
  Bridge decides; a refusal shows here, with the same words.
-->
<script lang="ts">
  import type { AssignableRole, MemberActions, Member, MemberUpdate } from '@nebulr-group/bridge-auth-core';
  import { untrack, type Snippet } from 'svelte';
  import type { HTMLDialogAttributes } from 'svelte/elements';
  import { getBridge } from '../../core/client.js';
  import { errorMessage, translator } from '../../core/i18n.js';
  import Alert from '../shared/Alert.svelte';
  import { rowActions } from './actions.js';
  import RolePicker from './RolePicker.svelte';
  import { assignRefusal } from './refusal.js';

  interface Props extends Omit<HTMLDialogAttributes, 'open' | 'onclose'> {
    open?: boolean;
    member?: Member | null;
    onclose?: () => void;
    onupdated?: (member: Member) => void;
    titleSnippet?: Snippet;
    actions?: Snippet<[{ loading: boolean; onconfirm?: () => void; oncancel?: () => void }]>;
  }

  let {
    open = false,
    member = null,
    onclose,
    onupdated,
    titleSnippet,
    actions,
    class: className,
    style,
    ...rest
  }: Props = $props();

  const t = translator();

  let dialogEl: HTMLDialogElement | undefined = $state();
  let role = $state('');
  let enabled = $state(true);
  let roles = $state<AssignableRole[]>([]);
  // Whether the person may turn this member's access off or on: Bridge's answer, as the member list's.
  let memberActions = $state<MemberActions | null>(null);
  const access = $derived(rowActions(memberActions).access);
  let loading = $state(false);
  let error = $state<string | null>(null);
  let refused = $state<{ heading: string; reason: string } | null>(null);

  // A member whose access is off reads as disabled or suspended.
  const isOff = (m: Member) => m.status === 'disabled' || m.status === 'suspended';

  // Keep the member's current role listed even when the app no longer has it.
  const options = $derived.by(() => {
    const current = member?.role;
    if (!current || roles.some((r) => r.key === current)) return roles;
    return [{ key: current, name: current, assignable: true, reason: null, reasonWithKeys: null, missing: [] }, ...roles];
  });

  $effect(() => {
    if (!dialogEl) return;
    if (open && !dialogEl.open) {
      untrack(reset);
      dialogEl.showModal();
    } else if (!open && dialogEl.open) {
      dialogEl.close();
    }
  });

  function reset() {
    role = member?.role ?? '';
    enabled = member ? !isOff(member) : true;
    roles = [];
    memberActions = null;
    error = null;
    refused = null;
    void loadRoles();
  }

  async function loadRoles() {
    try {
      // Every role, with whether this person may assign it to this member and why not: Bridge's answer, shown as it is.
      roles = await getBridge().team.roles.forAssigning(member ? { memberId: member.id } : {});
    } catch (err) {
      error = errorMessage(err, t);
    }
    if (!member) return;
    try {
      memberActions = await getBridge().team.members.actions(member.id);
    } catch {
      // The answer is a courtesy: the switch stays, and Bridge decides on save.
    }
  }

  async function submit() {
    if (!member) return;
    const fields: MemberUpdate = {
      ...(role && role !== member.role ? { role } : {}),
      ...(enabled === isOff(member) ? { enabled } : {}),
    };
    if (Object.keys(fields).length === 0) {
      onclose?.();
      return;
    }
    loading = true;
    error = null;
    refused = null;
    try {
      const updated = await getBridge().team.members.update(member.id, fields);
      onupdated?.(updated);
      onclose?.();
    } catch (err) {
      refused = assignRefusal(err);
      error = refused === null ? errorMessage(err, t) : null;
    } finally {
      loading = false;
    }
  }
</script>

<dialog bind:this={dialogEl} class={className} {style} data-bridge-team-dialog onclose={() => onclose?.()} {...rest}>
  <div class="bridge-team-dialog-content">
    {#if titleSnippet}
      {@render titleSnippet()}
    {:else}
      <h3 class="bridge-team-dialog-title">{t('team.edit.heading')}</h3>
      {#if member}
        <p class="bridge-team-dialog-subtitle">{member.user.email}</p>
      {/if}
    {/if}

    {#if error}
      <div class="bridge-team-dialog-error">
        <Alert variant="error">{error}</Alert>
      </div>
    {:else if refused}
      <div class="bridge-team-dialog-error">
        <Alert variant="error" data-bridge-assign-refused><span class="bridge-team-refusal-heading">{refused.heading}</span>{refused.reason}</Alert>
      </div>
    {/if}

    <div class="bridge-team-form-group">
      <span class="bridge-team-label" id="bridge-edit-role-label">{t('team.role')}</span>
      <RolePicker id="bridge-edit-role" labelledby="bridge-edit-role-label" roles={options} bind:value={role} current={member?.role ?? null} disabled={loading} />
    </div>

    <div class="bridge-team-form-group">
      <label class="bridge-team-checkbox-label">
        <input type="checkbox" bind:checked={enabled} disabled={loading || !access.allowed} />
        <span>{t('team.edit.enabled')}</span>
      </label>
      {#if access.reason}<span class="bridge-role-picker-reason" data-bridge-action-reason>{access.reason}</span>{/if}
    </div>

    {#if actions}
      {@render actions({ loading, onconfirm: submit, oncancel: onclose })}
    {:else}
      <div class="bridge-team-dialog-actions">
        <button type="button" class="bridge-btn bridge-btn-secondary" onclick={() => onclose?.()} disabled={loading}>
          {t('team.cancel')}
        </button>
        <button type="button" class="bridge-btn bridge-btn-primary" onclick={submit} disabled={loading}>
          {loading ? t('team.edit.saving') : t('team.saveChanges')}
        </button>
      </div>
    {/if}
  </div>
</dialog>
