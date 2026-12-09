<!--
  The workspace's name and logo. Editable for someone who may manage the team
  (the `teamManage` flag); read-only for everyone else. Bridge decides the
  change; a refusal shows its message. The workspace's Owner also sees "Allow
  AI assistants" and "Require sign-in by code" (TBP-998), each saved as soon as it is switched (Bridge refuses anyone else).
-->
<script lang="ts">
  import type { Workspace, WorkspaceUpdate } from '@nebulr-group/bridge-auth-core';
  import { untrack } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import { getBridge } from '../../core/client.js';
  import { canManageTeam } from '../../core/flags.js';
  import { errorMessage, translator } from '../../core/i18n.js';
  import { resource, workspace, workspaces } from '../../core/stores.js';
  import { assistantsSwitch, emailCodeSwitch } from './workspace-assistants.js';
  import Alert from '../shared/Alert.svelte';
  import Spinner from '../shared/Spinner.svelte';
  import FieldError from '../shared/FieldError.svelte';
  import { FieldChecks } from '../../core/field-checks.svelte.js';

  interface Props extends HTMLAttributes<HTMLDivElement> {
    onError?: (error: unknown) => void;
  }

  let { onError, class: className, style, ...rest }: Props = $props();

  const t = translator();
  const canManage = canManageTeam();
  const current = resource((client) => client.team.workspace.get(), ['accounts.workspace_updated']);

  let base = $state<Workspace | null>(null);
  let name = $state('');
  let logo = $state('');
  let saving = $state(false);
  let error = $state<string | null>(null);
  let success = $state<string | null>(null);

  const changed = $derived.by(() => {
    const fields: { name?: string; logo?: string } = {};
    if (base === null) return fields;
    if (name.trim() !== (base.name ?? '')) fields.name = name.trim();
    if (logo.trim() !== (base.logo ?? '')) fields.logo = logo.trim();
    return fields;
  });
  const dirty = $derived(Object.keys(changed).length > 0);
  // "Allow AI assistants": its value for the Owner, null when not shown.
  const assistants = $derived(assistantsSwitch(base, $workspace?.role));
  // "Require sign-in by code" (TBP-998): its value for the Owner, null when not shown.
  const emailCode = $derived(emailCodeSwitch(base, $workspace?.role));

  function adopt(value: Workspace) {
    base = value;
    name = value.name ?? '';
    logo = value.logo ?? '';
  }

  // Fresh values from Bridge fill the form, unless the person is mid-edit.
  $effect(() => {
    const value = $current.value;
    if (value !== null) untrack(() => !dirty && adopt(value));
  });

  async function switchEmailCode(on: boolean) {
    saving = true;
    error = null;
    success = null;
    try {
      // The workspace field is newer than auth-core's type, which takes it as it is.
      base = await getBridge().team.workspace.update({ emailCode: on } as WorkspaceUpdate);
    } catch (err) {
      error = errorMessage(err, t);
      onError?.(err);
    } finally {
      saving = false;
    }
  }

  async function switchAssistants(on: boolean) {
    saving = true;
    error = null;
    success = null;
    try {
      // The workspace field is newer than auth-core's type, which takes it as it is.
      base = await getBridge().team.workspace.update({ assistants: on } as WorkspaceUpdate);
    } catch (err) {
      error = errorMessage(err, t);
      onError?.(err);
    } finally {
      saving = false;
    }
  }

  // TBP-1085: what blocks a field is said under it (never the browser's bubble); Enter shows the same pressed and busy state.
  const checks = new FieldChecks();
  const nameProblem = $derived(checks.of('name', name));
  const logoProblem = $derived(checks.of('logo', logo));
  const webAddress = (value: string): boolean => {
    try {
      return ['https:', 'http:'].includes(new URL(value).protocol);
    } catch {
      return false;
    }
  };

  async function save(form: HTMLFormElement | null = null) {
    if (!dirty || saving) return;
    const found = {
      name: name.trim() === '' ? t('team.workspace.nameMissing') : undefined,
      logo: logo.trim() !== '' && !webAddress(logo.trim()) ? t('team.workspace.logoInvalid') : undefined,
    };
    if (!checks.check(form, found, { name, logo })) return;
    saving = true;
    error = null;
    success = null;
    try {
      adopt(await getBridge().team.workspace.update(changed));
      success = t('team.workspace.saved');
      void workspaces.refresh();
    } catch (err) {
      error = errorMessage(err, t);
      onError?.(err);
    } finally {
      saving = false;
    }
  }
</script>

<div class={className} {style} data-bridge-team-workspace data-readonly={!$canManage} {...rest}>
  <h3 class="bridge-team-section-title">{t('team.workspace.heading')}</h3>

  {#if base === null}
    {#if $current.error}
      <div class="bridge-team-alert"><Alert variant="error">{errorMessage($current.error, t)}</Alert></div>
    {:else}
      <div class="bridge-team-loading">
        <Spinner size={32} />
        <span>{t('team.workspace.loading')}</span>
      </div>
    {/if}
  {:else}
    {#if error}
      <div class="bridge-team-alert"><Alert variant="error">{error}</Alert></div>
    {/if}
    {#if success}
      <div class="bridge-team-alert"><Alert variant="success">{success}</Alert></div>
    {/if}

    {#if base.logo}
      <div class="bridge-team-logo">
        <img src={base.logo} alt={base.name ? t('team.workspace.logoAlt', { name: base.name }) : t('team.workspace.logoAltNoName')} />
      </div>
    {/if}

    <form
      class="bridge-team-form"
      novalidate
      onsubmit={(e) => {
        e.preventDefault();
        void save(e.currentTarget);
      }}
    >
      <div class="bridge-team-form-group">
        <label for="bridge-workspace-name">{t('team.workspace.name')}</label>
        <input id="bridge-workspace-name" name="name" type="text" bind:value={name} disabled={saving || !$canManage} aria-invalid={nameProblem ? 'true' : undefined} aria-describedby={nameProblem ? 'bridge-workspace-name-problem' : undefined} />
        <FieldError id="bridge-workspace-name-problem" field="name" message={nameProblem} />
      </div>

      <div class="bridge-team-form-group">
        <label for="bridge-workspace-logo">{t('team.workspace.logo')}</label>
        <input
          id="bridge-workspace-logo"
          name="logo"
          type="url"
          class="bridge-input"
          placeholder="https://"
          bind:value={logo}
          disabled={saving || !$canManage}
          aria-invalid={logoProblem ? 'true' : undefined}
          aria-describedby={logoProblem ? 'bridge-workspace-logo-problem' : undefined}
        />
        <FieldError id="bridge-workspace-logo-problem" field="logo" message={logoProblem} />
      </div>

      {#if assistants !== null}
        <div class="bridge-team-form-group" data-bridge-workspace-assistants>
          <label>
            <input
              type="checkbox"
              role="switch"
              checked={assistants}
              aria-checked={assistants}
              disabled={saving}
              onchange={(event) => void switchAssistants(event.currentTarget.checked)}
            />
            {t('workspace.assistants')}
          </label>
          <p class="bridge-passkey-meta">{t('workspace.assistantsHelp')}</p>
        </div>
      {/if}

      {#if emailCode !== null}
        <div class="bridge-team-form-group" data-bridge-workspace-email-code>
          <label>
            <input
              type="checkbox"
              role="switch"
              checked={emailCode}
              aria-checked={emailCode}
              disabled={saving}
              onchange={(event) => void switchEmailCode(event.currentTarget.checked)}
            />
            {t('workspace.emailCode')}
          </label>
          <p class="bridge-passkey-meta">{t('workspace.emailCodeHelp')}</p>
        </div>
      {/if}

      {#if $canManage}
        <div class="bridge-team-form-actions">
          <button type="submit" class="bridge-btn bridge-btn-primary" disabled={saving || !dirty}>
            {#if saving}<Spinner size={16} /> {t('team.profile.saving')}{:else}{t('team.saveChanges')}{/if}
          </button>
        </div>
      {/if}
    </form>
  {/if}
</div>
