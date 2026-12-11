<!--
  The workspace's members, with search. Someone who may manage the team (the
  `teamManage` flag) also gets Add Member and each row's actions: edit, enable
  or disable, and remove. Bridge decides every change; a refusal shows its
  message. The list fetches again on Live notices about accounts.
-->
<script lang="ts">
  import type { Member, MemberActions } from '@nebulr-group/bridge-auth-core';
  import { onDestroy } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import { getBridge } from '../../core/client.js';
  import { canManageTeam } from '../../core/flags.js';
  import { errorMessage, translator } from '../../core/i18n.js';
  import { resource } from '../../core/stores.js';
  import Alert from '../shared/Alert.svelte';
  import Spinner from '../shared/Spinner.svelte';
  import { rowActions } from './actions.js';
  import { assignRefusal } from './refusal.js';
  import ConfirmDialog from './ConfirmDialog.svelte';
  import EditMemberDialog from './EditMemberDialog.svelte';
  import InviteDialog from './InviteDialog.svelte';

  interface Props extends HTMLAttributes<HTMLDivElement> {
    onError?: (error: unknown) => void;
  }

  let { onError, class: className, style, ...rest }: Props = $props();

  const PAGE = 100;
  const MAX = 500;

  const t = translator();
  const canManage = canManageTeam();

  let search = $state('');
  let query = $state('');
  let limit = $state(PAGE);
  const list = resource((client) => client.team.members.list({ limit, search: query || undefined }), ['accounts.']);

  const members = $derived($list.value ?? []);
  const loadingList = $derived($list.value === null && $list.error === null);
  const hasMore = $derived(members.length >= limit && limit < MAX);

  let timer: ReturnType<typeof setTimeout> | undefined;
  onDestroy(() => clearTimeout(timer));

  function onSearch() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      query = search.trim();
      void list.refresh();
    }, 250);
  }

  function showMore() {
    limit = Math.min(MAX, limit + PAGE);
    void list.refresh();
  }

  let openMenu = $state<string | null>(null);
  let busyId = $state<string | null>(null);
  let failure = $state<string | null>(null);
  let inviting = $state(false);
  let editing = $state<Member | null>(null);
  let removing = $state<Member | null>(null);
  let removeDetail = $state<string | null>(null);
  let removeError = $state<string | null>(null);
  let removeBusy = $state(false);

  const nameOf = (m: Member) =>
    [m.user.firstName, m.user.lastName].filter((part) => part && part.trim() !== '').join(' ') || m.user.email;

  // A member whose access is off reads as disabled or suspended.
  const isOff = (m: Member) => m.status === 'disabled' || m.status === 'suspended';

  function statusLabel(m: Member): string {
    if (isOff(m)) return t('team.status.disabled');
    if (m.status === 'active') return t('team.status.active');
    if (m.status === 'invited') return t('team.status.invited');
    // Any other status Bridge names reads as its own words.
    const words = m.status.replace(/_/g, ' ');
    return words.charAt(0).toUpperCase() + words.slice(1);
  }

  /** The counts in a deletion preview as one line, or null when it has none. */
  function previewLine(preview: unknown): string | null {
    if (preview === null || typeof preview !== 'object') return null;
    const p = preview as Record<string, unknown>;
    const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object';
    const source = [p['affects'], p['counts']].find(isObject) ?? p;
    const parts = Object.entries(source)
      .filter((entry): entry is [string, number] => typeof entry[1] === 'number' && entry[1] > 0)
      .map(([key, n]) => `${n.toLocaleString()} ${key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').toLowerCase()}`);
    // The counted things are Bridge's own names for them, as words.
    return parts.length > 0 ? t('team.remove.alsoRemoves', { items: parts.join(', ') }) : null;
  }

  function fail(error: unknown): string {
    onError?.(error);
    // A refusal Bridge words for people (a member not theirs to act on): its heading and plain reason, not the keys.
    const refused = assignRefusal(error);
    return refused === null ? errorMessage(error, t) : `${refused.heading}. ${refused.reason}`;
  }

  // What the person may do to the member whose menu is open: Bridge's answer, asked each time a menu opens.
  let menuActions = $state<{ id: string; actions: MemberActions | null } | null>(null);
  const row = $derived(rowActions(menuActions?.id === openMenu ? menuActions?.actions : null));

  async function loadActions(member: Member) {
    menuActions = { id: member.id, actions: null };
    try {
      const actions = await getBridge().team.members.actions(member.id);
      if (menuActions?.id === member.id) menuActions = { id: member.id, actions };
    } catch {
      // The answer is a courtesy: every action stays, and Bridge decides on save.
    }
  }

  // Where the open menu sits on the screen: fixed under its button, so the table's scrolling box never cuts it off.
  let menuAt = $state<{ top: number; right: number } | null>(null);

  function toggleMenu(event: MouseEvent, member: Member) {
    event.stopPropagation();
    openMenu = openMenu === member.id ? null : member.id;
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    menuAt = { top: box.bottom + 4, right: Math.max(0, window.innerWidth - box.right) };
    if (openMenu !== null) void loadActions(member);
  }

  function openEdit(member: Member) {
    openMenu = null;
    editing = member;
  }

  async function setEnabled(member: Member, enabled: boolean) {
    openMenu = null;
    failure = null;
    busyId = member.id;
    try {
      await getBridge().team.members.update(member.id, { enabled });
      await list.refresh();
    } catch (error) {
      failure = fail(error);
    } finally {
      busyId = null;
    }
  }

  async function openRemove(member: Member) {
    openMenu = null;
    removing = member;
    removeDetail = null;
    removeError = null;
    try {
      const preview = await getBridge().team.members.deletionPreview(member.id);
      if (removing?.id === member.id) removeDetail = previewLine(preview);
    } catch {
      // The preview is a courtesy: the removal itself reports a refusal.
    }
  }

  async function confirmRemove() {
    if (removing === null) return;
    const id = removing.id;
    removeBusy = true;
    removeError = null;
    try {
      await getBridge().team.members.remove(id);
      removing = null;
      await list.refresh();
    } catch (error) {
      removeError = fail(error);
    } finally {
      removeBusy = false;
    }
  }
</script>

<svelte:document onclick={() => (openMenu = null)} />
<svelte:window onresize={() => (openMenu = null)} onscroll={() => (openMenu = null)} />

{#snippet addButton(label: string)}
  <button type="button" class="bridge-btn bridge-btn-primary" onclick={() => (inviting = true)}>{label}</button>
{/snippet}

<div class={className} {style} data-bridge-team-users data-loading={$list.loading} {...rest}>
  <div class="bridge-team-users-header">
    <h3 class="bridge-team-users-title">{t('team.members.heading')}</h3>
    {#if $canManage}
      {@render addButton(t('team.members.add'))}
    {/if}
  </div>

  <div class="bridge-team-form-group">
    <input
      type="search"
      class="bridge-input"
      data-bridge-team-search
      placeholder={t('team.members.search')}
      aria-label={t('team.members.search')}
      bind:value={search}
      oninput={onSearch}
    />
  </div>

  {#if failure}
    <div class="bridge-team-alert"><Alert variant="error">{failure}</Alert></div>
  {:else if $list.error}
    <div class="bridge-team-alert"><Alert variant="error">{errorMessage($list.error, t)}</Alert></div>
  {/if}

  {#if loadingList}
    <div class="bridge-team-loading">
      <Spinner size={32} />
      <span>{t('team.members.loading')}</span>
    </div>
  {:else if $list.value !== null && members.length === 0}
    <div class="bridge-team-empty">
      {#if query}
        <p>{t('team.members.noMatch')}</p>
      {:else}
        <p>{t('team.members.empty')}</p>
        {#if $canManage}
          {@render addButton(t('team.members.addFirst'))}
        {/if}
      {/if}
    </div>
  {:else if members.length > 0}
    <div class="bridge-team-table-wrapper">
      <table class="bridge-team-table">
        <thead>
          <tr>
            <th>{t('team.members.user')}</th>
            <th>{t('team.role')}</th>
            <th>{t('team.members.status')}</th>
            {#if $canManage}<th></th>{/if}
          </tr>
        </thead>
        <tbody>
          {#each members as member (member.id)}
            {@const off = isOff(member)}
            <tr data-member-id={member.id} data-loading={busyId === member.id}>
              <td>
                <div class="bridge-team-user-cell">
                  <div class="bridge-team-user-name">{nameOf(member)}</div>
                  <div class="bridge-team-user-email">{member.user.email}</div>
                </div>
              </td>
              <td>
                <span class="bridge-team-badge">{member.role || '—'}</span>
              </td>
              <td>
                <span class="bridge-team-status" data-state={off ? 'disabled' : member.status}>{statusLabel(member)}</span>
              </td>
              {#if $canManage}
                <td class="bridge-team-actions-cell">
                  <div class="bridge-team-actions" data-bridge-team-actions>
                    <button
                      type="button"
                      class="bridge-team-actions-trigger"
                      aria-label={t('team.members.actions')}
                      aria-expanded={openMenu === member.id}
                      disabled={busyId === member.id}
                      onclick={(e) => toggleMenu(e, member)}
                    >
                      <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                        <circle cx="8" cy="3" r="1.5" />
                        <circle cx="8" cy="8" r="1.5" />
                        <circle cx="8" cy="13" r="1.5" />
                      </svg>
                    </button>
                    {#if openMenu === member.id}
                      <div class="bridge-team-actions-menu" data-fixed={menuAt !== null} style={menuAt ? `position: fixed; top: ${menuAt.top}px; right: ${menuAt.right}px;` : undefined}>
                        <button type="button" class="bridge-team-actions-item" data-bridge-action="edit" disabled={!row.edit.allowed} onclick={() => openEdit(member)}>
                          {t('team.members.edit')}
                          {#if row.edit.reason}<span class="bridge-team-actions-reason" data-bridge-action-reason>{row.edit.reason}</span>{/if}
                        </button>
                        <button type="button" class="bridge-team-actions-item" data-bridge-action="access" disabled={!row.access.allowed} onclick={() => setEnabled(member, off)}>
                          {off ? t('team.members.enable') : t('team.members.disable')}
                          {#if row.access.reason}<span class="bridge-team-actions-reason" data-bridge-action-reason>{row.access.reason}</span>{/if}
                        </button>
                        <button
                          type="button"
                          class="bridge-team-actions-item bridge-team-actions-item--danger"
                          data-variant="danger"
                          data-bridge-action="remove"
                          disabled={!row.remove.allowed}
                          onclick={() => openRemove(member)}
                        >
                          {t('team.members.remove')}
                          {#if row.remove.reason}<span class="bridge-team-actions-reason" data-bridge-action-reason>{row.remove.reason}</span>{/if}
                        </button>
                      </div>
                    {/if}
                  </div>
                </td>
              {/if}
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    {#if hasMore}
      <button type="button" class="bridge-btn bridge-btn-secondary" data-bridge-team-more disabled={$list.loading} onclick={showMore}>
        {t('team.showMore')}
      </button>
    {/if}
  {/if}
</div>

{#if $canManage}
  <InviteDialog open={inviting} onclose={() => (inviting = false)} oninvited={() => void list.refresh()} />

  <EditMemberDialog
    open={editing !== null}
    member={editing}
    onclose={() => (editing = null)}
    onupdated={() => void list.refresh()}
  />

  <ConfirmDialog
    open={removing !== null}
    title={t('team.remove.title')}
    message={t('team.remove.message', { name: removing ? nameOf(removing) : t('team.remove.thisMember') })}
    detail={removeDetail}
    error={removeError}
    confirmLabel={t('team.members.remove')}
    variant="danger"
    loading={removeBusy}
    onconfirm={confirmRemove}
    oncancel={() => (removing = null)}
  />
{/if}
