<!--
  The workspace's activity (TBP-73): what happened in it and who did it, newest first, from Bridge's audit log. Bridge
  decides what each person sees: the whole workspace for those whose role reads its audit log (by default Owner and
  Admin), else only their own activity. The title says which, from Bridge's answer; nothing here reads a role or a
  privilege. Read only. "Show more" pages back through the log.
-->
<script lang="ts">
  import type { ActivityEvent, ActivityScope, Member, Role } from '@nebulr-group/bridge-auth-core';
  import { onDestroy, onMount } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import { getBridge } from '../../core/client.js';
  import { errorMessage, translator } from '../../core/i18n.js';
  import { me, resource } from '../../core/stores.js';
  import Alert from '../shared/Alert.svelte';
  import Spinner from '../shared/Spinner.svelte';
  import { activitySearch, activityWhen } from './activity.js';
  import { whatOf, whoOf, type WordsLookup } from './activity-words.js';

  interface Props extends HTMLAttributes<HTMLDivElement> {
    onError?: (error: unknown) => void;
  }

  let { onError, class: className, style, ...rest }: Props = $props();

  const PAGE = 50;
  const t = translator();

  // Names for the people and roles the log names. Someone who may not list the team sees names from the events alone.
  const people = resource<readonly Member[]>((client) => client.team.members.list({ limit: 500 }).catch(() => []), ['accounts.']);
  const roles = resource<readonly Role[]>((client) => client.team.roles.list().catch(() => []), ['accounts.']);

  let search = $state('');
  let rows = $state<ActivityEvent[]>([]);
  let next = $state<string | null>(null);
  let scope = $state<ActivityScope | null>(null);
  let loading = $state(true);
  let more = $state(false);
  let failure = $state<unknown>(null);
  let asked = $state('');
  let run = 0;

  const lookup: WordsLookup = {
    person: (id) => {
      const member = ($people.value ?? []).find((each) => each.user.id === id);
      if (member) return [member.user.firstName, member.user.lastName].filter((part) => part && part.trim() !== '').join(' ') || member.user.email;
      const self = $me.value;
      if (self && self.id === id) return [self.firstName, self.lastName].filter((part) => part && part.trim() !== '').join(' ') || self.email;
      return null;
    },
    role: (key) => ($roles.value ?? []).find((each) => each.key === key)?.name ?? null,
  };

  async function load(append: boolean) {
    const mine = ++run;
    const query = activitySearch(search, $people.value ?? []);
    if (append) more = true;
    else loading = true;
    try {
      const page = await getBridge().activity.list({ limit: PAGE, search: query, cursor: append ? (next ?? undefined) : undefined });
      if (mine !== run) return;
      rows = append ? [...rows, ...page.events] : [...page.events];
      next = page.next;
      scope = page.scope;
      asked = query ?? '';
      failure = null;
    } catch (error) {
      if (mine !== run) return;
      failure = error;
      onError?.(error);
    } finally {
      if (mine === run) {
        loading = false;
        more = false;
      }
    }
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  function onSearch() {
    clearTimeout(timer);
    timer = setTimeout(() => void load(false), 250);
  }

  onMount(() => void load(false));
  onDestroy(() => clearTimeout(timer));
</script>

<div class={className} {style} data-bridge-team-activity data-scope={scope ?? undefined} {...rest}>
  <div class="bridge-team-users-header">
    <h3 class="bridge-team-users-title">{scope === null ? 'Activity' : scope === 'own' ? 'Your Activity' : 'Workspace Activity'}</h3>
  </div>

  <div class="bridge-team-form-group">
    <input
      type="search"
      class="bridge-input"
      data-bridge-activity-search
      placeholder="Search by name, email or event"
      aria-label="Search activity"
      bind:value={search}
      oninput={onSearch}
    />
  </div>

  {#if failure}
    <div class="bridge-team-alert"><Alert variant="error">{errorMessage(failure, t)}</Alert></div>
  {/if}

  {#if loading && rows.length === 0}
    <div class="bridge-team-loading">
      <Spinner size={32} />
      <span>Loading activity...</span>
    </div>
  {:else if !failure && rows.length === 0}
    <div class="bridge-team-empty">
      <p>{asked ? 'Nothing matches your search.' : 'Nothing has happened here yet.'}</p>
    </div>
  {:else if rows.length > 0}
    <div class="bridge-team-table-wrapper">
      <table class="bridge-team-table">
        <thead>
          <tr>
            <th>When</th>
            <th>Who</th>
            <th>What</th>
          </tr>
        </thead>
        <tbody>
          {#each rows as event (event.id)}
            <tr data-activity-type={event.type}>
              <td><span class="bridge-team-user-email">{activityWhen(event.time)}</span></td>
              <td><div class="bridge-team-user-name">{whoOf(event, lookup)}</div></td>
              <td>{whatOf(event, lookup)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    {#if next !== null}
      <button type="button" class="bridge-btn bridge-btn-secondary" data-bridge-team-more disabled={more} onclick={() => void load(true)}>
        {more ? 'Loading...' : 'Show more'}
      </button>
    {/if}
  {/if}
</div>
