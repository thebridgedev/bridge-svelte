<!--
  The role picker of the team dialogs. Every role is listed; one the signed-in
  person may not assign stays in the list, greyed, with Bridge's one-line
  reason under it ("Admins can't grant: Manage billing", "Only an Owner can
  make someone Owner"). Bridge decides who may assign what and says why; this
  only shows it. The role the member has now stays selectable.
-->
<script lang="ts">
  import type { AssignableRole } from '@nebulr-group/bridge-auth-core';

  interface Props {
    id: string;
    /** The roles as Bridge answered them (`team.roles.forAssigning`), plus any entry the dialog adds. */
    roles: readonly Pick<AssignableRole, 'key' | 'name' | 'assignable' | 'reason'>[];
    value?: string;
    /** The member's role now: selectable whatever Bridge says, since keeping it changes nothing. */
    current?: string | null;
    disabled?: boolean;
    labelledby?: string;
  }

  let { id, roles, value = $bindable(''), current = null, disabled = false, labelledby }: Props = $props();

  let open = $state(false);
  let active = $state(-1);
  let root: HTMLDivElement | undefined = $state();
  let button: HTMLButtonElement | undefined = $state();

  const selectable = (role: Props['roles'][number]) => role.assignable || role.key === current;
  const chosen = $derived(roles.find((role) => role.key === value));

  function toggle() {
    if (disabled) return;
    open = !open;
    if (open) active = Math.max(0, roles.findIndex((role) => role.key === value));
  }

  function choose(role: Props['roles'][number]) {
    if (!selectable(role)) return;
    value = role.key;
    open = false;
    button?.focus();
  }

  function move(step: 1 | -1) {
    if (roles.length === 0) return;
    let at = active;
    for (let tries = 0; tries < roles.length; tries++) {
      at = (at + step + roles.length) % roles.length;
      if (selectable(roles[at] as Props['roles'][number])) break;
    }
    active = at;
  }

  function onkeydown(event: KeyboardEvent) {
    if (disabled) return;
    if (!open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      toggle();
      return;
    }
    if (!open) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      move(event.key === 'ArrowDown' ? 1 : -1);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      const role = roles[active];
      if (role !== undefined) choose(role);
    } else if (event.key === 'Escape') {
      // Close the list only, never the dialog around it.
      event.preventDefault();
      event.stopPropagation();
      open = false;
    } else if (event.key === 'Tab') {
      open = false;
    }
  }

  function onfocusout(event: FocusEvent) {
    if (root !== undefined && !root.contains(event.relatedTarget as Node | null)) open = false;
  }
</script>

<div class="bridge-role-picker" data-bridge-role-picker bind:this={root} {onfocusout}>
  <button
    {id}
    bind:this={button}
    type="button"
    class="bridge-role-picker-button"
    aria-haspopup="listbox"
    aria-expanded={open}
    aria-controls="{id}-list"
    aria-labelledby={labelledby === undefined ? undefined : `${labelledby} ${id}`}
    {disabled}
    onclick={toggle}
    {onkeydown}
  >
    <span>{chosen?.name ?? value}</span><span aria-hidden="true">▾</span>
  </button>
  {#if open}
    <ul id="{id}-list" class="bridge-role-picker-list" role="listbox" aria-labelledby={labelledby} tabindex="-1" aria-activedescendant={active >= 0 ? `${id}-option-${active}` : undefined} {onkeydown}>
      {#each roles as role, at (role.key)}
        {@const can = selectable(role)}
        <!-- svelte-ignore a11y_click_events_have_key_events (the list's keys are on the button and the list) -->
        <li
          id="{id}-option-{at}"
          role="option"
          class="bridge-role-picker-option"
          aria-selected={role.key === value}
          aria-disabled={can ? undefined : 'true'}
          data-role={role.key}
          data-active={at === active ? '' : undefined}
          onclick={() => choose(role)}
          onmousemove={() => {
            if (can) active = at;
          }}
        >
          <span class="bridge-role-picker-name">{role.name}</span>
          {#if role.key === value}<span class="bridge-role-picker-check" aria-hidden="true">✓</span>{/if}
          {#if !can && role.reason}
            <span class="bridge-role-picker-reason" data-bridge-role-reason>{role.reason}</span>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</div>
