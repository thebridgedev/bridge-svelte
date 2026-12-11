<!--
  The menu at the top right of an app (TBP-1242).

  Signed out: Sign in and Sign up. Signed in: the person's initials and name; a click opens their name and email, the
  workspace switch (only with two or more workspaces, the list opening in the menu), Profile, Security, Team, Subscription,
  your own rows (`items`) and Sign out. Team shows only to people who may manage the team (the `bridge-team-manage` flag,
  `teamFlag` to name another), Subscription only to people who may manage billing (`bridge-billing-manage`,
  `subscriptionFlag`). Every gate is a flag; the menu never reads a role or the plan.

  Each row opens the package's own page (`<BridgeAuthRoutes>`: `/auth/profile`, `/auth/security`, `/auth/team`;
  `<BridgeBillingRoutes>`: `/subscription`) unless you give its address: `profileHref`, `securityHref`, `teamHref`,
  `subscriptionHref`, `signInHref`, `signUpHref`. `null` or `false` leaves that row out.

  Sign out is `<SignOutButton>`: `redirectTo`, `silent` and `onSignOut` are passed to it.

  On a phone-sized screen (below 480px) the trigger is the initials only and the menu a sheet from the bottom;
  `sheet={true}` or `sheet={false}` decides it yourself. Keyboard: Enter, Space or the arrows open it, the arrows, Home and
  End move, Escape closes and puts focus back on the trigger, Tab leaves.

  Your own rows: give them `role="menuitem"` and `data-bridge-profile-menu-item`, so they look and move like the others:

    {#snippet items()}
      <a href="/settings/notifications" role="menuitem" data-bridge-profile-menu-item>Notifications</a>
    {/snippet}
    <ProfileMenu {items} />
-->
<script lang="ts" module>
  let counter = 0;
</script>

<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import { onMount, tick } from 'svelte';
  import { bridgeClient, peekConfig } from '../../core/client.js';
  import type { BridgeMessages } from '../../core/config.js';
  import { translator } from '../../core/i18n.js';
  import { displayName, initials, menuRows, moveFocus, openingFocus, signedOutLinks, type MenuHref } from '../../core/profile-menu.js';
  import { flags, me, session, user, workspace, workspaces as myWorkspaces } from '../../core/stores.js';
  import SignOutButton from '../auth/SignOutButton.svelte';
  import WorkspaceChooser from '../auth/WorkspaceChooser.svelte';

  interface Props extends HTMLAttributes<HTMLDivElement> {
    /** Signed out: the sign-in link. @default the package's sign-in page; `null` or `false` leaves it out */
    signInHref?: MenuHref;
    /** Signed out: the sign-up button. @default the package's sign-up page; `null` or `false` leaves it out */
    signUpHref?: MenuHref;
    /** @default the package's profile page (`/auth/profile`); `null` or `false` leaves the row out */
    profileHref?: MenuHref;
    /** @default the package's security page (`/auth/security`); `null` or `false` leaves the row out */
    securityHref?: MenuHref;
    /** @default the package's team page (`/auth/team`); `null` or `false` leaves the row out */
    teamHref?: MenuHref;
    /** @default the package's subscription page (`/subscription`); `null` or `false` leaves the row out */
    subscriptionHref?: MenuHref;
    /** The flag that shows Team. @default the app's team flag (`bridge-team-manage`) */
    teamFlag?: string;
    /** The flag that shows Subscription. @default the app's billing flag (`bridge-billing-manage`) */
    subscriptionFlag?: string;
    /** The workspace switch, shown only with two or more workspaces. `false` leaves it out. */
    workspaces?: boolean;
    /** Passed to `<SignOutButton>`. */
    redirectTo?: string;
    /** Passed to `<SignOutButton>`. */
    silent?: boolean;
    /** Passed to `<SignOutButton>`. */
    onSignOut?: () => void;
    /** `'auto'`: a sheet from the bottom below 480px. */
    sheet?: 'auto' | boolean;
    /** Whether the menu is open; bind to it to open or close it from your code. */
    open?: boolean;
    /** Your own rows, between the built-in rows and Sign out. */
    items?: Snippet;
    /** Replaces the name and email at the top of the menu. */
    header?: Snippet;
    messages?: BridgeMessages;
  }

  let {
    signInHref = undefined,
    signUpHref = undefined,
    profileHref = undefined,
    securityHref = undefined,
    teamHref = undefined,
    subscriptionHref = undefined,
    teamFlag = undefined,
    subscriptionFlag = undefined,
    workspaces = true,
    redirectTo = undefined,
    silent = false,
    onSignOut = undefined,
    sheet = 'auto',
    open = $bindable(false),
    items,
    header,
    messages,
    class: className,
    style,
    ...rest
  }: Props = $props();

  const id = `bridge-profile-menu-${++counter}`;
  const t = $derived(translator(messages));
  const config = peekConfig();
  const authBase = config?.authBase ?? '/auth';
  const billingBase = config?.billingBase ?? '/subscription';

  const person = $derived($me.value ?? $user ?? null);
  const name = $derived(displayName(person));
  const letters = $derived(initials(person));
  const email = $derived($me.value?.email ?? $user?.email ?? '');

  // Read with the flags store, so a flag that changes (Live updates) shows or hides its row at once.
  function flagOn(key: string): boolean {
    void $flags;
    return $bridgeClient !== null && $bridgeClient.flags.enabled(key);
  }
  const mayManageTeam = $derived(flagOn(teamFlag ?? config?.flagKeys.teamManage ?? 'bridge-team-manage'));
  const mayManageBilling = $derived(flagOn(subscriptionFlag ?? config?.flagKeys.billingManage ?? 'bridge-billing-manage'));
  const rows = $derived(menuRows({ authBase, billingBase, profileHref, securityHref, teamHref, subscriptionHref, mayManageTeam, mayManageBilling }));
  const links = $derived(signedOutLinks(authBase, signInHref, signUpHref));

  const myList = $derived($myWorkspaces.value ?? []);
  const showWorkspaces = $derived(workspaces !== false && myList.length >= 2);
  const currentName = $derived($workspace?.name ?? '');
  let switching = $state(false);

  let narrow = $state(false);
  onMount(() => {
    const query = window.matchMedia('(max-width: 480px)');
    narrow = query.matches;
    const changed = () => (narrow = query.matches);
    query.addEventListener('change', changed);
    return () => query.removeEventListener('change', changed);
  });
  const asSheet = $derived(sheet === true || (sheet === 'auto' && narrow));

  let root = $state<HTMLDivElement | undefined>();
  let trigger = $state<HTMLButtonElement | undefined>();
  let list = $state<HTMLDivElement | undefined>();

  const focusable = (): HTMLElement[] =>
    list ? Array.from(list.querySelectorAll<HTMLElement>('[role="menuitem"], [data-bridge-workspace-item]:not(:disabled)')) : [];

  async function show(focus: 'first' | 'last' | null) {
    open = true;
    await tick();
    const all = focusable();
    if (focus === 'first') all[0]?.focus();
    else if (focus === 'last') all[all.length - 1]?.focus();
    else list?.focus();
  }

  function close(returnFocus: boolean) {
    open = false;
    switching = false;
    if (returnFocus) trigger?.focus();
  }

  function onTriggerClick(event: MouseEvent) {
    if (open) return close(false);
    // A click from Enter or Space (detail 0) puts focus on the first row, as a menu button does.
    void show(event.detail === 0 ? 'first' : null);
  }

  function onTriggerKeydown(event: KeyboardEvent) {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    void show(openingFocus(event.key));
  }

  function onListKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault();
      return close(true);
    }
    if (event.key === 'Tab') return close(false);
    const all = focusable();
    const next = moveFocus(event.key, all.indexOf(document.activeElement as HTMLElement), all.length);
    if (next === null) return;
    event.preventDefault();
    all[next]?.focus();
  }

  function onListClick(event: MouseEvent) {
    const link = (event.target as HTMLElement).closest('a[role="menuitem"]');
    if (link) close(false);
  }

  function onFocusIn(event: FocusEvent) {
    for (const item of focusable()) item.dataset.highlighted = String(item === event.target);
  }

  async function openSwitch() {
    switching = true;
    await tick();
    focusable().find((item) => item.matches('[data-bridge-workspace-item]'))?.focus();
  }

  // A click outside closes it.
  $effect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (root && !root.contains(event.target as Node)) close(false);
    };
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  });
</script>

{#if $session.status === 'signed-in'}
  <div
    bind:this={root}
    class={className}
    {style}
    data-bridge-profile-menu
    data-open={open}
    data-compact={narrow}
    data-sheet={asSheet && open}
    {...rest}
  >
    <button
      bind:this={trigger}
      type="button"
      data-bridge-profile-menu-trigger
      aria-haspopup="menu"
      aria-expanded={open}
      aria-controls={id}
      aria-label={t('profileMenu.open', { name })}
      onclick={onTriggerClick}
      onkeydown={onTriggerKeydown}
    >
      <span data-bridge-profile-avatar aria-hidden="true">{letters}</span>
      <span data-bridge-profile-name>{name}</span>
      <svg data-bridge-profile-menu-chevron viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M4 6l4 4 4-4" /></svg>
    </button>

    {#if open}
      {#if asSheet}
        <div data-bridge-profile-menu-backdrop aria-hidden="true" onclick={() => close(true)}></div>
      {/if}
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <div
        bind:this={list}
        id={id}
        role="menu"
        tabindex="-1"
        aria-label={name}
        data-bridge-profile-menu-list
        onkeydown={onListKeydown}
        onclick={onListClick}
        onfocusin={onFocusIn}
      >
        <div data-bridge-profile-menu-grip aria-hidden="true"></div>
        {#if header}
          {@render header()}
        {:else}
          <div data-bridge-profile-menu-header>
            <span data-bridge-profile-avatar aria-hidden="true">{letters}</span>
            <span data-bridge-profile-menu-who><strong>{name}</strong>{#if email && email !== name}<span>{email}</span>{/if}</span>
          </div>
        {/if}
        <hr data-bridge-profile-menu-separator />

        {#if showWorkspaces}
          {#if switching}
            <div data-bridge-profile-menu-label>{t('profileMenu.switchWorkspace')}</div>
            <WorkspaceChooser {messages} onSwitch={() => close(true)} />
          {:else}
            <button type="button" role="menuitem" tabindex="-1" data-bridge-profile-menu-item data-bridge-profile-menu-workspace aria-haspopup="true" onclick={openSwitch}>
              <span data-bridge-workspace-avatar aria-hidden="true">{(currentName || '?').trim().charAt(0).toUpperCase()}</span>
              <span>{currentName}</span>
              <span data-bridge-profile-menu-hint>{t('profileMenu.switch')} ›</span>
            </button>
          {/if}
          <hr data-bridge-profile-menu-separator />
        {/if}

        {#each rows as row (row.key)}
          <a role="menuitem" tabindex="-1" href={row.href} data-bridge-profile-menu-item data-bridge-profile-menu-row={row.key}>{t(`profileMenu.${row.key}`)}</a>
        {/each}
        {@render items?.()}

        <hr data-bridge-profile-menu-separator />
        <SignOutButton role="menuitem" tabindex={-1} data-bridge-profile-menu-item {redirectTo} {silent} {onSignOut} {messages} />
      </div>
    {/if}
  </div>
{:else if $session.status === 'signed-out' && (links.signIn !== null || links.signUp !== null)}
  <div class={className} {style} data-bridge-profile-menu data-signed-out="true" {...rest}>
    {#if links.signIn !== null}<a href={links.signIn} data-bridge-profile-menu-sign-in>{t('profileMenu.signIn')}</a>{/if}
    {#if links.signUp !== null}<a href={links.signUp} class="bridge-btn-primary" data-bridge-profile-menu-sign-up>{t('profileMenu.signUp')}</a>{/if}
  </div>
{/if}
