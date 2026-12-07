<!--
  The signed-in person's Security settings: two-step verification (whether it is on, the ways set up and which is used
  first, adding an authenticator app with a QR code drawn in the page or a phone, removing one, turning it on for
  themselves, new recovery codes, forgetting remembered devices; an authenticator app is the strongest choice) and
  changing the password. Every change needs a recent sign-in: the person is asked to confirm it is them (the recheck
  dialog), then the change goes on.
-->
<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements';
  import { onMount } from 'svelte';
  import { isBridgeError, type SecondStepMethod, type SecurityStatus } from '@nebulr-group/bridge-auth-core';
  import { getBridge } from '../../core/client.js';
  import type { BridgeMessages } from '../../core/config.js';
  import { errorMessage, translator } from '../../core/i18n.js';
  import { codeErrorMessage } from '../../core/code-errors.js';
  import { withRecheck } from '../../core/recheck.js';
  import Alert from '../shared/Alert.svelte';
  import Spinner from '../shared/Spinner.svelte';
  import CodeInput from '../shared/CodeInput.svelte';
  import PhoneInput from '../shared/PhoneInput.svelte';
  import FieldError from '../shared/FieldError.svelte';
  import { FieldChecks } from '../../core/field-checks.svelte.js';
  import QrCode from '../shared/QrCode.svelte';
  import RecoveryCodes from '../shared/RecoveryCodes.svelte';
  import ChangePassword from './ChangePassword.svelte';

  interface Props extends HTMLAttributes<HTMLDivElement> {
    /** Heading above two-step verification. @default "Two-step verification"; `null` for none */
    heading?: string | null;
    /** Show "Change password" under it. @default when the app takes passwords and the person has one */
    showPassword?: boolean;
    onChange?: (status: SecurityStatus) => void;
    onError?: (error: unknown) => void;
    messages?: BridgeMessages;
  }

  let { heading = undefined, showPassword = undefined, onChange, onError, messages, class: className, ...rest }: Props = $props();
  const t = $derived(translator(messages));

  let status = $state<SecurityStatus | null>(null);
  let offered = $state(true);
  let passwords = $state(false);
  let busy = $state(false);
  let failure = $state<string | null>(null);
  /** A wrong or expired code while adding a way: said under the code boxes, not at the top (TBP-1142). */
  let codeFailure = $state<string | null>(null);
  let notice = $state<string | null>(null);
  /** What is being added now: the authenticator app (its QR code and key), or a phone (its number, then its code). */
  let adding = $state<{ kind: 'totp'; secret: string; uri: string } | { kind: 'phone'; sent: boolean; phone: string } | null>(null);
  let phone = $state('');
  /** True while the phone field holds a number that cannot exist for its country. */
  let phoneInvalid = $state(false);
  let code = $state('');
  /** Recovery codes to show once. */
  let codes = $state<readonly string[] | null>(null);

  const WAY_KEYS = { totp: 'secondStep.way.totp', email: 'secondStep.way.email', sms: 'secondStep.way.sms' } as const;
  const has = (method: SecondStepMethod) => status?.methods.some((each) => each.method === method) === true;

  function fail(error: unknown) {
    if (isBridgeError(error, 'cancelled')) return;
    if (isBridgeError(error) && error.code === 'set_up_first') failure = t('security.setUpFirst');
    // TBP-1143: the last way, where two-step verification is required, stays; the reason, plainly.
    else if (isBridgeError(error) && error.code === 'second_step_required') failure = t('security.requiredHere');
    else if (isBridgeError(error) && (error.code === 'wrong_code' || error.code === 'code_expired')) {
      if (adding !== null) codeFailure = codeErrorMessage(error, t);
      else failure = codeErrorMessage(error, t);
    }
    else failure = errorMessage(error, t);
    onError?.(error);
  }

  function changed(next: SecurityStatus) {
    status = next;
    onChange?.(next);
  }

  async function act(action: () => Promise<void>) {
    if (busy) return;
    busy = true;
    failure = null;
    codeFailure = null;
    notice = null;
    try {
      await action();
    } catch (error) {
      fail(error);
    } finally {
      busy = false;
    }
  }

  onMount(async () => {
    const bridge = getBridge();
    // Change password only for someone who has one (TBP-1075): a person who signs in with a passkey, by email or a provider has
    // nothing to type as "Current password". An older server, with no answer about the password: as before.
    Promise.all([bridge.signIn.options(), bridge.passkeys.passwordState().catch(() => null)])
      .then(([found, state]) => (passwords = found.methods.includes('password') && state?.set !== false))
      .catch(() => undefined);
    try {
      if (!bridge.security.offered()) {
        offered = false;
        return;
      }
      status = await bridge.security.status();
    } catch (error) {
      fail(error);
    }
  });

  const startTotp = () =>
    act(async () => {
      const started = await withRecheck(() => getBridge().security.totp.start());
      code = '';
      adding = { kind: 'totp', secret: started.secret, uri: started.uri };
    });

  // TBP-1085: each form says under its field what blocks it (never the browser's bubble, never a greyed-out button), and
  // Enter shows the same pressed and busy state as a click.
  const checks = new FieldChecks();
  const codeProblem = $derived(checks.of('code', code));
  const phoneProblem = $derived(checks.of('phone', phone));
  /** The phone's Add button shows the busy state only while it is the one sending (TBP-1085). */
  let phoneSending = $state(false);
  const formOf = (event?: Event): HTMLFormElement | null => (event?.currentTarget instanceof HTMLFormElement ? event.currentTarget : null);

  const sendPhone = (event: SubmitEvent) => {
    event.preventDefault();
    if (busy) return;
    // An empty field, or a number that cannot exist for the chosen country, is caught here, before any code is sent.
    const problem = !phone.trim() ? t('form.phoneMissing') : phoneInvalid ? t('phone.invalid') : undefined;
    if (!checks.check(formOf(event), { phone: problem }, { phone })) return;
    phoneSending = true;
    return act(async () => {
      const sent = await withRecheck(() => getBridge().security.sms.start(phone.trim()));
      code = '';
      adding = { kind: 'phone', sent: sent.sent, phone: sent.phone };
    }).finally(() => (phoneSending = false));
  };

  const confirm = (event?: Event) => {
    event?.preventDefault();
    if (adding === null || busy) return;
    if (!checks.check(formOf(event), { code: code.length === 6 ? undefined : t('form.anyCodeMissing') }, { code })) return;
    const kind = adding.kind;
    return act(async () => {
      const security = getBridge().security;
      const added = await withRecheck(() => (kind === 'totp' ? security.totp.confirm(code) : security.sms.confirm(code)));
      adding = null;
      phone = '';
      code = '';
      changed(added);
      if (added.recoveryCodes !== undefined) codes = added.recoveryCodes;
    });
  };

  const useFirst = (method: SecondStepMethod) => act(async () => changed(await withRecheck(() => getBridge().security.change({ first: method }))));
  const turn = (on: boolean) => act(async () => changed(await withRecheck(() => getBridge().security.change({ on }))));
  const remove = (method: 'totp' | 'sms') => act(async () => changed(await withRecheck(() => getBridge().security.remove(method))));
  const renew = () =>
    act(async () => {
      codes = await withRecheck(() => getBridge().security.newRecoveryCodes());
      changed(await getBridge().security.status());
    });
  const forget = () =>
    act(async () => {
      await withRecheck(() => getBridge().security.forgetDevices());
      notice = t('security.devicesForgotten');
      changed(await getBridge().security.status());
    });
</script>

<div class="bridge-security {className ?? ''}" data-bridge-security {...rest}>
  {#if heading !== null}<h3>{heading ?? t('security.heading')}</h3>{/if}
  {#if failure}<Alert variant="error" data-bridge-security-error>{failure}</Alert>{/if}
  {#if notice}<Alert variant="info">{notice}</Alert>{/if}
  {#if !offered}
    <p data-bridge-security-unavailable>{t('security.notAvailable')}</p>
  {:else if status === null}
    <Spinner size={16} />
  {:else if !status.available}
    <p data-bridge-security-unavailable>{t('security.notAvailable')}</p>
  {:else if codes !== null}
    <h4>{t('recovery.heading')}</h4>
    <RecoveryCodes {codes} {t} onDone={() => (codes = null)} doneLabel={t('action.done')} />
  {:else}
    <!-- TBP-999: the status and its switch on one row, as the dashboard's settings put a setting and its control.
         TBP-1143: adding the first way turns it on and removing the last turns it off, so there is no separate switch while
         a way is set up. The switch stays only to stop email codes (nothing to remove), and to turn it on for a way set up
         before adding turned it on. -->
    {@const noWay = !status.on && !status.setUp}
    {@const switchable = status.requiredIn !== 'all' && (status.self ? !status.setUp : status.setUp)}
    <!-- TBP-1164: the emailed code is the address's, not a way the person set up: beside an app or a phone it is a line,
         never a listed way with "Used first". -->
    {@const emailFallback = status.on && status.allowed.includes('email') && !has('email') && status.methods.length > 0}
    <div class="bridge-security-row bridge-security-status-row">
      <p data-bridge-security-status={status.on ? 'on' : 'off'}>
        {status.on ? t('security.statusOn') : noWay ? t('security.statusOffAddWay') : t('security.statusOff')}
        {#if status.requiredIn === 'all'}<span class="bridge-security-meta"> {t('security.required')}</span>{/if}
      </p>
      {#if switchable}
        <button type="button" class="bridge-btn {status.self ? 'bridge-btn-secondary' : 'bridge-btn-primary'}" data-bridge-security-turn={status.self ? 'off' : 'on'} onclick={() => turn(!status?.self)} disabled={busy}>
          {status.self ? t('security.turnOff') : t('security.turnOn')}
        </button>
      {/if}
    </div>
    <p class="bridge-security-meta" data-bridge-security-strongest>{t('security.strongest')}</p>

    <ul class="bridge-security-ways" hidden={noWay}>
      {#each noWay ? [] : status.methods as way (way.method)}
        <li data-bridge-security-way={way.method}>
          <div>
            <strong>{t(WAY_KEYS[way.method])}</strong>
            {#if way.phone}<div class="bridge-security-meta">{way.phone}</div>{/if}
            {#if way.email}<div class="bridge-security-meta">{way.email}</div>{/if}
          </div>
          {#if way.first}
            <span class="bridge-security-badge" data-bridge-security-first>{t('security.first')}</span>
          {:else}
            <button type="button" class="bridge-btn bridge-btn-secondary" data-bridge-security-use-first={way.method} onclick={() => useFirst(way.method)} disabled={busy}>{t('security.useFirst')}</button>
          {/if}
          {#if way.method !== 'email'}
            <button type="button" class="bridge-btn bridge-btn-secondary" data-bridge-security-remove={way.method} onclick={() => remove(way.method as 'totp' | 'sms')} disabled={busy}>{t('security.remove')}</button>
          {/if}
        </li>
      {/each}
    </ul>
    {#if emailFallback}
      <p class="bridge-security-meta" data-bridge-security-email-fallback>{t('security.emailFallback')}</p>
    {/if}

    {#if adding?.kind === 'totp'}
      <div class="bridge-security-add" data-bridge-security-adding="totp">
        <p class="bridge-step-desc">{t('secondStep.scanIntro')}</p>
        <QrCode value={adding.uri} label={t('secondStep.qrLabel')} />
        <span class="bridge-security-meta">{t('secondStep.keyLabel')}</span>
        <code class="bridge-totp-key" data-bridge-totp-key>{adding.secret}</code>
        <form novalidate onsubmit={confirm}>
          <CodeInput id="security-totp-code" name="code" label={t('field.authenticatorCode')} bind:value={code} disabled={busy} invalid={codeProblem !== null || codeFailure !== null} describedBy={codeProblem || codeFailure ? 'security-totp-code-problem' : undefined} error={codeFailure} onComplete={() => confirm()} />
          <FieldError id="security-totp-code-problem" field="code" message={codeProblem ?? codeFailure} data-bridge-security-code-error={codeFailure ? '' : undefined} />
          <button type="submit" class="bridge-btn bridge-btn-primary" disabled={busy}>{#if busy}<Spinner size={16} />{/if} {t('security.confirm')}</button>
          <button type="button" class="bridge-btn bridge-btn-secondary" onclick={() => { adding = null; codeFailure = null; }} disabled={busy}>{t('security.cancel')}</button>
        </form>
      </div>
    {:else if adding?.kind === 'phone'}
      <div class="bridge-security-add" data-bridge-security-adding="phone">
        <p class="bridge-step-desc">{adding.sent ? t('secondStep.codeSent', { phone: adding.phone }) : t('secondStep.notSent')}</p>
        <form novalidate onsubmit={confirm}>
          <CodeInput id="security-sms-code" name="code" label={t('field.code')} bind:value={code} disabled={busy} invalid={codeProblem !== null || codeFailure !== null} describedBy={codeProblem || codeFailure ? 'security-sms-code-problem' : undefined} error={codeFailure} onComplete={() => confirm()} />
          <FieldError id="security-sms-code-problem" field="code" message={codeProblem ?? codeFailure} data-bridge-security-code-error={codeFailure ? '' : undefined} />
          <button type="submit" class="bridge-btn bridge-btn-primary" disabled={busy}>{#if busy}<Spinner size={16} />{/if} {t('security.confirm')}</button>
          <button type="button" class="bridge-btn bridge-btn-secondary" onclick={() => { adding = null; codeFailure = null; }} disabled={busy}>{t('security.cancel')}</button>
        </form>
      </div>
    {:else}
      <div class="bridge-security-actions">
        {#if status.allowed.includes('totp') && !has('totp')}
          <button type="button" class="bridge-btn bridge-btn-primary" data-bridge-security-add="totp" onclick={startTotp} disabled={busy}>{t('security.addTotp')}</button>
        {/if}
        {#if status.allowed.includes('sms') && !has('sms')}
          <form novalidate onsubmit={sendPhone} class="bridge-security-phone" data-bridge-security-add="sms">
            <div class="bridge-form-group">
              <label for="security-phone">{t('field.phone')}</label>
              <PhoneInput id="security-phone" name="phone" bind:value={phone} bind:invalid={phoneInvalid} disabled={busy} problem={phoneProblem} {messages} />
            </div>
            <button type="submit" class="bridge-btn bridge-btn-secondary" disabled={busy}>{#if phoneSending}<Spinner size={16} />{/if} {t('security.addPhone')}</button>
          </form>
        {/if}
        {#if noWay && status.allowed.includes('email')}
          <button type="button" class="bridge-btn bridge-btn-secondary" data-bridge-security-add="email" onclick={() => turn(true)} disabled={busy}>{t('security.useEmail')}</button>
        {/if}
      </div>
    {/if}


    {#if status.setUp}
      <div class="bridge-security-row" data-bridge-security-recovery>
        <span>{t('security.codesLeft', { count: status.recoveryCodesLeft })}</span>
        <button type="button" class="bridge-btn bridge-btn-secondary" data-bridge-security-new-codes onclick={renew} disabled={busy}>{t('security.newCodes')}</button>
      </div>
    {/if}
    {#if status.rememberedDevices > 0}
      <div class="bridge-security-row" data-bridge-security-devices>
        <span>{t('security.devices', { count: status.rememberedDevices })}</span>
        <button type="button" class="bridge-btn bridge-btn-secondary" data-bridge-security-forget onclick={forget} disabled={busy}>{t('security.forgetDevices')}</button>
      </div>
    {/if}
  {/if}

  {#if showPassword ?? passwords}
    <ChangePassword {messages} {onError} />
  {/if}
</div>

<style>
  @layer bridge {
    .bridge-security-ways {
      list-style: none;
      margin: 0.5rem 0 1rem;
      padding: 0;
    }
    .bridge-security-ways li,
    .bridge-security-row {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      justify-content: space-between;
      padding: 0.5rem 0;
      border-bottom: 1px solid var(--bridge-border, #d1d5db);
    }
    .bridge-security-ways li > div {
      flex: 1;
    }
    .bridge-security-ways .bridge-btn,
    .bridge-security-row .bridge-btn {
      width: auto;
    }
    .bridge-security-meta {
      font-size: 0.8125rem;
      color: var(--bridge-muted, #6b7280);
    }
    .bridge-security-badge {
      font-size: 0.75rem;
      padding: 0.125rem 0.5rem;
      border-radius: 999px;
      background: var(--bridge-alert-success-bg, #f0fdf4);
      color: var(--bridge-alert-success-fg, #166534);
    }
    .bridge-security-actions {
      display: grid;
      gap: 0.75rem;
      margin-bottom: 1rem;
    }
    .bridge-security-add {
      margin-bottom: 1rem;
    }
    .bridge-totp-key {
      display: block;
      margin-bottom: 0.75rem;
      word-break: break-all;
      user-select: all;
    }
    .bridge-change-password {
      margin-top: 1.5rem;
    }
  }
</style>
