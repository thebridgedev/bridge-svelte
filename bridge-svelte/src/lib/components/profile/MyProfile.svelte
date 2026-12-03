<!--
  My profile: a ready-made page where a signed-in person sees and changes
  their own details and security.

    <MyProfile />

  Details: their names (unless the app collects none: `names={false}`), the
  app's own fields that Bridge sends with the profile (editable where the app
  lets the person change them, read-only otherwise; a value Bridge refuses
  shows Bridge's reason under its own field), and their own language,
  one of the 12 screen languages. A saved change shows at once: the page
  switches to the chosen language, and `<ProfileName>` and every `me` reader
  see the new values.

  Email: the address they sign in with and "Change email" (`<EmailSettings>`),
  or "Managed by Google" for an address a provider manages.

  Security settings: two-step verification and changing the password (the
  ready-made `<SecuritySettings>`), the emailed password link and passkeys;
  `securityExtra` adds more below them.

  Connected tools: the AI assistants and command-line tools signed in to
  their account, each with Disconnect (the ready-made `<ConnectedTools>`).

  Remove my user (TBP-1148): the person removes their own user from the
  workspace they are signed in to, and only that one; their other workspaces
  stay. The workspace's only Owner is refused.
-->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import { untrack } from 'svelte';
  import { fieldProblems, type Me, type UserLanguage } from '@nebulr-group/bridge-auth-core';
  import type { BridgeMessages } from '../../core/config.js';
  import { errorMessage, setUserLocale, translator } from '../../core/i18n.js';
  import { detailsChange, formOf, isProfileLanguage, PROFILE_LANGUAGES, saveDetails, shownFields, type DetailsForm } from '../../core/profile.js';
  import { me, workspace } from '../../core/stores.js';
  import ConnectedTools from '../auth/ConnectedTools.svelte';
  import Alert from '../shared/Alert.svelte';
  import Spinner from '../shared/Spinner.svelte';
  import { focusFirstProblem, looksLikeEmail, numbersOnly, showPressed } from '../../core/form-check.js';
  import EmailSettings from './EmailSettings.svelte';
  import LeaveWorkspace from './LeaveWorkspace.svelte';
  import SecuritySettings from './SecuritySettings.svelte';

  interface Props extends HTMLAttributes<HTMLDivElement> {
    /** The page's heading. @default "My profile"; `null` for none */
    heading?: string | null;
    /** Whether the app collects names: false shows no name fields. @default true */
    names?: boolean;
    /** Whether the profile shows the phone number. @default false */
    phone?: boolean;
    /** Whether to show the Security settings. @default true */
    showSecurity?: boolean;
    /** More security settings, below the password and passkeys. */
    securityExtra?: Snippet;
    /** Called after the details were saved. */
    onSave?: (profile: Omit<Me, 'workspaces'>) => void;
    /** Called when the person chose another language and it was saved: switch the app's own language too, if it has one. */
    onLanguageChange?: (language: UserLanguage | null) => void;
    onError?: (error: unknown) => void;
    messages?: BridgeMessages;
  }

  let {
    heading = undefined,
    names = true,
    phone = false,
    showSecurity = true,
    securityExtra,
    onSave,
    onLanguageChange,
    onError,
    messages,
    class: className,
    ...rest
  }: Props = $props();

  // The person's own language, once saved: this page shows in it at once.
  let language = $state<string | null>(null);
  const t = $derived(translator(messages, language));

  let base = $state<Me | null>(null);
  let form = $state<DetailsForm>({ firstName: '', lastName: '', phoneNumber: '', language: '', fields: {} });
  let saving = $state(false);
  let failure = $state<string | null>(null);
  let saved = $state(false);
  // Why Bridge refused each of the app's fields, by label, from the last save; a field's goes when it is edited.
  let problems = $state<Record<string, string>>({});

  const fields = $derived(base === null ? [] : shownFields(base));
  /** The workspace the person is signed in to, named from their profile while the workspace list loads. */
  const here = $derived($workspace === null ? null : { id: $workspace.id, name: $workspace.name ?? base?.workspaces.find((each) => each.id === $workspace?.id)?.name ?? null });
  const change = $derived(base === null ? {} : detailsChange(base, form, { names, phone }));
  const dirty = $derived(Object.keys(change).length > 0);

  function adopt(value: Me) {
    base = value;
    form = formOf(value);
    if (isProfileLanguage(value.language)) {
      language = value.language;
      setUserLocale(value.language);
    }
  }

  // What is loaded already fills the form before the first paint.
  untrack(() => {
    const loaded = $me.value;
    if (loaded !== null) adopt(loaded);
  });

  // Fresh values from Bridge fill the form, unless the person is mid-edit.
  $effect(() => {
    const value = $me.value;
    if (value !== null) untrack(() => !dirty && !saving && adopt(value));
  });

  function forget(label: string) {
    if (label in problems) {
      const { [label]: _gone, ...rest } = problems;
      problems = rest;
    }
  }

  /** An own field's label as the app's developer typed it, starting with a capital (TBP-1085): "size" shows as "Size". */
  const labelOf = (field: { label: string; userLabel?: string }): string => {
    const label = (field.userLabel || field.label).trim();
    return label.charAt(0).toLocaleUpperCase() + label.slice(1);
  };

  /** Our own check of each editable field before it is sent (TBP-1085), keyed like Bridge's answers: by the field's label. Bridge checks again. */
  function ownProblems(): Record<string, string> {
    const found: Record<string, string> = {};
    for (const field of fields) {
      if (field.editable === false || field.type === 'boolean') continue;
      const value = String(form.fields[field.label] ?? '').trim();
      if (value === '') continue;
      const label = labelOf(field);
      if (field.type === 'integer' && !/^-?[0-9]+$/.test(value)) found[field.label] = t('form.wholeNumber', { label });
      else if (field.type === 'number' && !/^-?[0-9]+(\.[0-9]+)?$/.test(value)) found[field.label] = t('form.number', { label });
      else if (field.type === 'email' && !looksLikeEmail(value)) found[field.label] = t('form.emailField', { label });
      else if (field.type === 'phone' && !/^\+?[0-9 ()-]{5,}$/.test(value)) found[field.label] = t('form.phoneField', { label });
    }
    if (phone && form.phoneNumber.trim() !== '' && !/^\+?[0-9 ()-]{5,}$/.test(form.phoneNumber.trim())) found[PHONE_KEY] = t('form.phoneField', { label: t('field.phoneNumber') });
    return found;
  }

  /** The built-in phone number's key among the problems, apart from any own field's label. */
  const PHONE_KEY = '\u0000phoneNumber';
  let formElement = $state<HTMLFormElement | null>(null);

  async function save() {
    if (!dirty || saving) return;
    showPressed(formElement);
    const own = ownProblems();
    if (Object.keys(own).length > 0) {
      problems = own;
      saved = false;
      focusFirstProblem(formElement, Object.fromEntries(Object.entries(own).map(([key, message]) => [key === PHONE_KEY ? 'phoneNumber' : key, message])));
      return;
    }
    saving = true;
    failure = null;
    problems = {};
    saved = false;
    const sent = change;
    try {
      const profile = await saveDetails(sent);
      if (base !== null) adopt({ ...base, ...profile, workspaces: base.workspaces });
      if ('language' in sent) {
        const chosen = isProfileLanguage(sent.language) ? sent.language : null;
        language = chosen;
        setUserLocale(chosen);
        onLanguageChange?.(chosen);
      }
      saved = true;
      onSave?.(profile);
      // `<ProfileName>` and every other reader of `me` see it at once.
      await me.refresh();
    } catch (error) {
      problems = { ...fieldProblems(error) };
      // Each refused field says why under itself; anything else, above the form.
      if (Object.keys(problems).length === 0) failure = errorMessage(error, t);
      onError?.(error);
    } finally {
      saving = false;
    }
  }
</script>

<div class="bridge-my-profile {className ?? ''}" data-bridge-my-profile lang={language ?? undefined} {...rest}>
  {#if heading !== null}<h3 class="bridge-team-section-title">{heading ?? t('profile.heading')}</h3>{/if}

  {#if base === null}
    {#if $me.error}
      <Alert variant="error">{errorMessage($me.error, t)}</Alert>
    {:else}
      <div class="bridge-team-loading" data-bridge-my-profile-loading>
        <Spinner size={24} />
        <span>{t('profile.loading')}</span>
      </div>
    {/if}
  {:else}
    <section class="bridge-profile-section" data-bridge-profile-details>
      <h4 class="bridge-profile-section-title">{t('profile.details')}</h4>
      {#if failure}<Alert variant="error" data-bridge-profile-details-error>{failure}</Alert>{/if}
      {#if saved && !dirty}<Alert variant="success" data-bridge-profile-saved>{t('profile.saved')}</Alert>{/if}
      <form
        class="bridge-team-form"
        novalidate
        bind:this={formElement}
        onsubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        {#if names}
          <div class="bridge-team-form-row">
            <div class="bridge-team-form-group">
              <label for="bridge-profile-first-name">{t('field.firstName')}</label>
              <input id="bridge-profile-first-name" type="text" autocomplete="given-name" bind:value={form.firstName} disabled={saving} />
            </div>
            <div class="bridge-team-form-group">
              <label for="bridge-profile-last-name">{t('field.lastName')}</label>
              <input id="bridge-profile-last-name" type="text" autocomplete="family-name" bind:value={form.lastName} disabled={saving} />
            </div>
          </div>
        {/if}
        {#if phone}
          <div class="bridge-team-form-group">
            <label for="bridge-profile-phone">{t('field.phoneNumber')}</label>
            <input
              id="bridge-profile-phone"
              name="phoneNumber"
              type="tel"
              autocomplete="tel"
              bind:value={form.phoneNumber}
              disabled={saving}
              aria-invalid={problems[PHONE_KEY] === undefined ? undefined : 'true'}
              aria-describedby={problems[PHONE_KEY] === undefined ? undefined : 'bridge-profile-phone-problem'}
              oninput={() => forget(PHONE_KEY)}
            />
            {#if problems[PHONE_KEY] !== undefined}
              <p class="bridge-field-error" id="bridge-profile-phone-problem" role="alert" data-bridge-field-error="phoneNumber">{problems[PHONE_KEY]}</p>
            {/if}
          </div>
        {/if}
        {#each fields as field (field.label)}
          {@const id = `bridge-profile-field-${field.label.replace(/[^a-zA-Z0-9_-]/g, '-')}`}
          {@const problem = problems[field.label]}
          <div class="bridge-team-form-group" data-bridge-profile-field={field.label} data-bridge-profile-field-editable={field.editable !== false}>
            <label for={id}>{labelOf(field)}</label>
            {#if field.editable === false}
              <input {id} type="text" value={field.value ?? ''} readonly aria-readonly="true" />
            {:else if field.type === 'boolean'}
              <select
                {id}
                class="bridge-input"
                bind:value={form.fields[field.label]}
                disabled={saving}
                aria-invalid={problem === undefined ? undefined : 'true'}
                aria-describedby={problem === undefined ? undefined : `${id}-problem`}
                onchange={() => forget(field.label)}
              >
                <option value=""></option>
                <option value="true">✓</option>
                <option value="false">✗</option>
              </select>
            {:else if field.type === 'number' || field.type === 'integer'}
              <!-- Number fields take only numbers as typed, with the phone's number keypad, never type="number" (its spinner) (TBP-1085). -->
              <input
                {id}
                name={field.label}
                type="text"
                inputmode={field.type === 'integer' ? 'numeric' : 'decimal'}
                use:numbersOnly={field.type === 'number' ? 'number' : 'integer'}
                data-bridge-numbers-only={field.type}
                bind:value={form.fields[field.label]}
                disabled={saving}
                aria-invalid={problem === undefined ? undefined : 'true'}
                aria-describedby={problem === undefined ? undefined : `${id}-problem`}
                oninput={() => forget(field.label)}
              />
            {:else}
              <input
                {id}
                name={field.label}
                type={field.type === 'email' ? 'email' : field.type === 'phone' ? 'tel' : 'text'}
                pattern={field.type === 'regex' ? field.regex : undefined}
                bind:value={form.fields[field.label]}
                disabled={saving}
                aria-invalid={problem === undefined ? undefined : 'true'}
                aria-describedby={problem === undefined ? undefined : `${id}-problem`}
                oninput={() => forget(field.label)}
              />
            {/if}
            {#if problem !== undefined}
              <p class="bridge-field-error" id="{id}-problem" role="alert" data-bridge-profile-field-error={field.label}>{problem}</p>
            {/if}
          </div>
        {/each}
        <div class="bridge-team-form-group">
          <label for="bridge-profile-language">{t('profile.language')}</label>
          <select id="bridge-profile-language" class="bridge-input" bind:value={form.language} disabled={saving} data-bridge-profile-language>
            <option value="">{t('profile.languageNone')}</option>
            {#each PROFILE_LANGUAGES as each (each.code)}
              <option value={each.code} lang={each.code}>{each.name}</option>
            {/each}
          </select>
        </div>
        <div class="bridge-team-form-actions">
          <button type="submit" class="bridge-btn bridge-btn-primary" data-bridge-profile-save disabled={saving || !dirty}>
            {#if saving}<Spinner size={16} /> {t('profile.saving')}{:else}{t('profile.save')}{/if}
          </button>
        </div>
      </form>
    </section>

    <EmailSettings email={base.email} locale={language} {messages} {onError} onChange={() => void me.refresh()} />

    {#if showSecurity}
      <SecuritySettings email={base.email} locale={language} extra={securityExtra} {messages} {onError} />
    {/if}

    <section class="bridge-profile-section bridge-profile-tools" data-bridge-profile-tools>
      <h4 class="bridge-profile-section-title">{t('tools.heading')}</h4>
      <ConnectedTools heading={null} {messages} {onError} />
    </section>

    {#if here !== null}
      <LeaveWorkspace workspace={here} {t} {onError} />
    {/if}
  {/if}
</div>
