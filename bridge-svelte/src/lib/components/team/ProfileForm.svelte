<!-- The signed-in person's own profile: name and phone number. -->
<script lang="ts">
  import type { Me } from '@nebulr-group/bridge-auth-core';
  import { untrack } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import { getBridge } from '../../core/client.js';
  import { errorMessage, translator } from '../../core/i18n.js';
  import { me } from '../../core/stores.js';
  import { signalNewName } from '../../core/name-signal.js';
  import Alert from '../shared/Alert.svelte';
  import PhoneInput from '../shared/PhoneInput.svelte';
  import Spinner from '../shared/Spinner.svelte';
  import { FieldChecks } from '../../core/field-checks.svelte.js';

  type Profile = Pick<Me, 'email' | 'firstName' | 'lastName' | 'phoneNumber'>;

  interface Props extends HTMLAttributes<HTMLDivElement> {
    onError?: (error: unknown) => void;
  }

  let { onError, class: className, style, ...rest }: Props = $props();

  const t = translator();

  let base = $state<Profile | null>(null);
  let firstName = $state('');
  let lastName = $state('');
  let phoneNumber = $state('');
  let phoneInvalid = $state(false);
  let saving = $state(false);
  let error = $state<string | null>(null);
  let success = $state<string | null>(null);

  const changed = $derived.by(() => {
    const fields: { firstName?: string; lastName?: string; phoneNumber?: string } = {};
    if (base === null) return fields;
    if (firstName.trim() !== (base.firstName ?? '')) fields.firstName = firstName.trim();
    if (lastName.trim() !== (base.lastName ?? '')) fields.lastName = lastName.trim();
    if (phoneNumber.trim() !== (base.phoneNumber ?? '')) fields.phoneNumber = phoneNumber.trim();
    return fields;
  });
  const dirty = $derived(Object.keys(changed).length > 0);

  function adopt(value: Profile) {
    base = value;
    firstName = value.firstName ?? '';
    lastName = value.lastName ?? '';
    phoneNumber = value.phoneNumber ?? '';
  }

  // Fresh values from Bridge fill the form, unless the person is mid-edit.
  $effect(() => {
    const value = $me.value;
    if (value !== null) untrack(() => !dirty && adopt(value));
  });

  // TBP-1085: a phone number that cannot exist is said under its field; Enter shows the same pressed and busy state as a click.
  const checks = new FieldChecks();
  const phoneProblem = $derived(checks.of('phone', phoneNumber));

  async function save(form: HTMLFormElement | null = null) {
    if (!dirty || saving) return;
    // A number that cannot exist for the chosen country is caught here, before anything is saved.
    if (!checks.check(form, { phone: phoneInvalid ? t('phone.invalid') : undefined }, { phone: phoneNumber })) return;
    saving = true;
    error = null;
    success = null;
    try {
      const nameChanged = changed.firstName !== undefined || changed.lastName !== undefined;
      const saved = await getBridge().me.update(changed);
      adopt(saved);
      success = t('team.profile.saved');
      // Their passkeys show the new name in the password manager too.
      void signalNewName(getBridge(), saved, nameChanged);
      await me.refresh();
    } catch (err) {
      error = errorMessage(err, t);
      onError?.(err);
    } finally {
      saving = false;
    }
  }
</script>

<div class={className} {style} data-bridge-team-profile {...rest}>
  <h3 class="bridge-team-section-title">{t('team.profile.heading')}</h3>

  {#if base === null}
    {#if $me.error}
      <div class="bridge-team-alert"><Alert variant="error">{errorMessage($me.error, t)}</Alert></div>
    {:else}
      <div class="bridge-team-loading">
        <Spinner size={32} />
        <span>{t('team.profile.loading')}</span>
      </div>
    {/if}
  {:else}
    {#if error}
      <div class="bridge-team-alert"><Alert variant="error">{error}</Alert></div>
    {/if}
    {#if success}
      <div class="bridge-team-alert"><Alert variant="success">{success}</Alert></div>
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
        <label for="bridge-profile-email">{t('team.email')}</label>
        <input id="bridge-profile-email" type="email" value={base.email} disabled />
      </div>

      <div class="bridge-team-form-row">
        <div class="bridge-team-form-group">
          <label for="bridge-profile-first-name">{t('team.profile.firstName')}</label>
          <input id="bridge-profile-first-name" type="text" autocomplete="given-name" bind:value={firstName} disabled={saving} />
        </div>

        <div class="bridge-team-form-group">
          <label for="bridge-profile-last-name">{t('team.profile.lastName')}</label>
          <input id="bridge-profile-last-name" type="text" autocomplete="family-name" bind:value={lastName} disabled={saving} />
        </div>
      </div>

      <div class="bridge-team-form-group">
        <label for="bridge-profile-phone">{t('team.profile.phone')}</label>
        <PhoneInput id="bridge-profile-phone" name="phone" bind:value={phoneNumber} bind:invalid={phoneInvalid} disabled={saving} problem={phoneProblem} />
      </div>

      <div class="bridge-team-form-actions">
        <button type="submit" class="bridge-btn bridge-btn-primary" disabled={saving || !dirty}>
          {#if saving}<Spinner size={16} /> {t('team.profile.saving')}{:else}{t('team.saveChanges')}{/if}
        </button>
      </div>
    </form>
  {/if}
</div>
