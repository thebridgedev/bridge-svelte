<!--
  Invites one person by email, with a role the inviter may give: every role is
  listed, those they may not assign greyed with Bridge's reason. Inviting an
  address that already has an invite sends a new one; the old link stops
  working. Bridge enforces any limit; a refusal shows its message here.
-->
<script lang="ts">
  import type { AssignableRole, Invite } from '@nebulr-group/bridge-auth-core';
  import { untrack, type Snippet } from 'svelte';
  import type { HTMLDialogAttributes } from 'svelte/elements';
  import { getBridge } from '../../core/client.js';
  import { errorMessage, translator } from '../../core/i18n.js';
  import Alert from '../shared/Alert.svelte';
  import RolePicker from './RolePicker.svelte';
  import { assignRefusal } from './refusal.js';
  import Spinner from '../shared/Spinner.svelte';
  import FieldError from '../shared/FieldError.svelte';
  import { FieldChecks } from '../../core/field-checks.svelte.js';
  import { fieldValue, looksLikeEmail } from '../../core/form-check.js';

  interface Props extends Omit<HTMLDialogAttributes, 'open' | 'onclose'> {
    open?: boolean;
    onclose?: () => void;
    oninvited?: (invite: Invite) => void;
    titleSnippet?: Snippet;
    actions?: Snippet<[{ loading: boolean; onconfirm?: () => void; oncancel?: () => void }]>;
  }

  let { open = false, onclose, oninvited, titleSnippet, actions, class: className, style, ...rest }: Props = $props();

  const t = translator();

  let dialogEl: HTMLDialogElement | undefined = $state();
  let email = $state('');
  let role = $state('');
  let roles = $state<AssignableRole[]>([]);
  let defaultRole = $state<string | null>(null);
  let loading = $state(false);
  let error = $state<string | null>(null);
  let refused = $state<{ heading: string; reason: string } | null>(null);

  // With no default role among them, the first entry leaves the role to Bridge: the workspace's join role.
  const options = $derived(defaultRole === null ? [{ key: '', name: t('team.invite.defaultRole'), assignable: true, reason: null, reasonWithKeys: null, missing: [] }, ...roles] : roles);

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
    email = '';
    role = '';
    roles = [];
    defaultRole = null;
    error = null;
    refused = null;
    checks.clear();
    void loadRoles();
  }

  async function loadRoles() {
    try {
      // Every role, with whether this person may give it and why not (Bridge's words), and the app's default role.
      const [answered, listed] = await Promise.all([getBridge().team.roles.forAssigning(), getBridge().team.roles.list()]);
      const fallback = listed.find((r) => r.isDefault)?.key ?? null;
      defaultRole = fallback !== null && answered.some((r) => r.key === fallback && r.assignable) ? fallback : null;
      roles = answered;
      role = defaultRole ?? '';
    } catch (err) {
      error = errorMessage(err, t);
    }
  }

  // TBP-1085: a missing or malformed address is said under the field (never a greyed-out button); Enter shows the same
  // pressed and busy state as a click.
  const checks = new FieldChecks();
  const emailProblem = $derived(checks.of('email', email));
  let formEl: HTMLFormElement | undefined = $state();

  async function submit() {
    if (loading) return;
    email = fieldValue(formEl, 'email') ?? email;
    const address = email.trim();
    const problem = address === '' ? t('form.emailMissing') : !looksLikeEmail(address) ? t('profile.email.invalid') : undefined;
    error = null;
    if (!checks.check(formEl, { email: problem }, { email })) return;
    loading = true;
    error = null;
    refused = null;
    try {
      const invite = await getBridge().team.invites.create(role ? { email: address, role } : { email: address });
      oninvited?.(invite);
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
      <h3 class="bridge-team-dialog-title">{t('team.invite.heading')}</h3>
      <p class="bridge-team-dialog-subtitle">{t('team.invite.subtitle')}</p>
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

    <form
      novalidate
      bind:this={formEl}
      onsubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div class="bridge-team-form-group">
        <label for="bridge-add-emails">{t('team.invite.email')}</label>
        <input
          id="bridge-add-emails"
          name="email"
          type="email"
          autocomplete="off"
          placeholder="name@example.com"
          bind:value={email}
          disabled={loading}
          aria-invalid={emailProblem ? 'true' : undefined}
          aria-describedby={emailProblem ? 'bridge-add-emails-problem' : undefined}
        />
        <FieldError id="bridge-add-emails-problem" field="email" message={emailProblem} />
      </div>

      {#if roles.length > 0}
        <div class="bridge-team-form-group">
          <span class="bridge-team-label" id="bridge-invite-role-label">{t('team.role')}</span>
          <RolePicker id="bridge-invite-role" labelledby="bridge-invite-role-label" roles={options} bind:value={role} disabled={loading} />
        </div>
      {/if}
    </form>

    {#if actions}
      {@render actions({ loading, onconfirm: submit, oncancel: onclose })}
    {:else}
      <div class="bridge-team-dialog-actions">
        <button type="button" class="bridge-btn bridge-btn-secondary" onclick={() => onclose?.()} disabled={loading}>
          {t('team.cancel')}
        </button>
        <button type="button" class="bridge-btn bridge-btn-primary" onclick={submit} disabled={loading}>
          {#if loading}<Spinner size={16} /> {t('team.invite.sending')}{:else}{t('team.invite.send')}{/if}
        </button>
      </div>
    {/if}
  </div>
</dialog>
