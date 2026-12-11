<!--
  The workspace's activity (TBP-73): what happened in it and who did it, newest first, from Bridge's audit log. Bridge
  decides what each person sees: the whole workspace for those whose role reads its audit log (by default Owner and
  Admin), else only their own activity. The title says which, from Bridge's answer; nothing here reads a role or a
  privilege. Read only. "Show more" pages back through the log. A person filter (also a click on a name), a date range
  and Export CSV narrow and take out what is shown (TBP-1098).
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
  import { activityCsv, activitySearch, activityWhen, dayEnd, dayStart } from './activity.js';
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
  let person = $state('');
  let fromDay = $state('');
  let toDay = $state('');
  let exporting = $state(false);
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

  /** The filters as Bridge takes them: the search, one person, and whole days in the reader's own time. */
  function filters(): { search: string | undefined; person?: string; from?: string; to?: string } {
    const from = dayStart(fromDay);
    const to = dayEnd(toDay);
    return {
      search: activitySearch(search, $people.value ?? []),
      ...(person === '' ? {} : { person }),
      ...(from === undefined ? {} : { from }),
      ...(to === undefined ? {} : { to }),
    };
  }

  const nameOf = (member: Member) => [member.user.firstName, member.user.lastName].filter((part) => part && part.trim() !== '').join(' ') || member.user.email;
  const choices = $derived([...($people.value ?? [])].sort((a, b) => nameOf(a).localeCompare(nameOf(b))));

  /** A click on a person's name keeps only their activity. */
  function onlyPerson(id: string) {
    person = id;
    void load(false);
  }

  async function load(append: boolean) {
    const mine = ++run;
    const asking = filters();
    const query = asking.search;
    if (append) more = true;
    else loading = true;
    try {
      const page = await getBridge().activity.list({ limit: PAGE, ...asking, cursor: append ? (next ?? undefined) : undefined });
      if (mine !== run) return;
      rows = append ? [...rows, ...page.events] : [...page.events];
      next = page.next;
      scope = page.scope;
      asked = [query, asking.person, asking.from, asking.to].filter(Boolean).join(' ');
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

  /** Everything the filters keep, as a CSV file the browser saves: every page, up to 5,000 rows. */
  async function exportCsv() {
    exporting = true;
    try {
      const asking = filters();
      const all: ActivityEvent[] = [];
      let cursor: string | undefined;
      do {
        const page = await getBridge().activity.list({ limit: 100, ...asking, cursor });
        all.push(...page.events);
        cursor = page.next ?? undefined;
      } while (cursor !== undefined && all.length < 5000);
      const csv = activityCsv(all, (event) => whoOf(event, lookup), (event) => whatOf(event, lookup));
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      link.download = `activity-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } catch (error) {
      failure = error;
      onError?.(error);
    } finally {
      exporting = false;
    }
  }

  onMount(() => void load(false));
  onDestroy(() => clearTimeout(timer));
</script>

<div class={className} {style} data-bridge-team-activity data-scope={scope ?? undefined} {...rest}>
  <div class="bridge-team-users-header">
    <h3 class="bridge-team-users-title">{scope === null ? t('team.activity.heading') : scope === 'own' ? t('team.activity.own') : t('team.activity.workspace')}</h3>
    <button type="button" class="bridge-btn bridge-btn-secondary" data-bridge-activity-export disabled={exporting || rows.length === 0} onclick={() => void exportCsv()}>
      {exporting ? t('team.activity.exporting') : t('team.activity.export')}
    </button>
  </div>

  <div class="bridge-team-activity-filters">
    <div class="bridge-team-form-group bridge-team-activity-search">
      <label for="bridge-activity-search">{t('team.activity.search')}</label>
      <input
        id="bridge-activity-search"
        type="search"
        class="bridge-input"
        data-bridge-activity-search
        placeholder={t('team.activity.searchPlaceholder')}
        bind:value={search}
        oninput={onSearch}
      />
    </div>
    <div class="bridge-team-form-group">
      <label for="bridge-activity-person">{t('team.activity.person')}</label>
      <select id="bridge-activity-person" class="bridge-input" data-bridge-activity-person bind:value={person} onchange={() => void load(false)}>
        <option value="">{t('team.activity.everyone')}</option>
        {#each choices as member (member.user.id)}
          <option value={member.user.id}>{nameOf(member)}</option>
        {/each}
      </select>
    </div>
    <div class="bridge-team-form-group">
      <label for="bridge-activity-from">{t('team.activity.from')}</label>
      <input id="bridge-activity-from" type="date" class="bridge-input" data-bridge-activity-from bind:value={fromDay} max={toDay || undefined} onchange={() => void load(false)} />
    </div>
    <div class="bridge-team-form-group">
      <label for="bridge-activity-to">{t('team.activity.to')}</label>
      <input id="bridge-activity-to" type="date" class="bridge-input" data-bridge-activity-to bind:value={toDay} min={fromDay || undefined} onchange={() => void load(false)} />
    </div>
  </div>

  {#if failure}
    <div class="bridge-team-alert"><Alert variant="error">{errorMessage(failure, t)}</Alert></div>
  {/if}

  {#if loading && rows.length === 0}
    <div class="bridge-team-loading">
      <Spinner size={32} />
      <span>{t('team.activity.loading')}</span>
    </div>
  {:else if !failure && rows.length === 0}
    <div class="bridge-team-empty">
      <p>{asked ? t('team.activity.noMatch') : t('team.activity.empty')}</p>
    </div>
  {:else if rows.length > 0}
    <div class="bridge-team-table-wrapper">
      <table class="bridge-team-table">
        <thead>
          <tr>
            <th>{t('team.activity.when')}</th>
            <th>{t('team.activity.who')}</th>
            <th>{t('team.activity.what')}</th>
          </tr>
        </thead>
        <tbody>
          {#each rows as event (event.id)}
            <tr data-activity-type={event.type}>
              <td><span class="bridge-team-user-email">{activityWhen(event.time)}</span></td>
              <td>
                {#if event.actor?.kind === 'person' && event.actor.id && event.actor.id !== person}
                  <button type="button" class="bridge-team-user-name bridge-team-activity-person" data-bridge-activity-who title={t('team.activity.onlyPerson')} onclick={() => onlyPerson(event.actor!.id!)}>{whoOf(event, lookup)}</button>
                {:else}
                  <div class="bridge-team-user-name">{whoOf(event, lookup)}</div>
                {/if}
              </td>
              <td>{whatOf(event, lookup)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    {#if next !== null}
      <button type="button" class="bridge-btn bridge-btn-secondary" data-bridge-team-more disabled={more} onclick={() => void load(true)}>
        {more ? t('team.activity.loadingMore') : t('team.showMore')}
      </button>
    {/if}
  {/if}
</div>
