<!--
  The one short line under a new password's field (TBP-1045), in place of a list of rules: the main rule before anything is
  typed, then only the first rule the password still breaks, as what to do. With `problem` (the form was sent and something
  blocks it: a rule, or Bridge's answer such as a leaked password), that message shows instead, as an error.
-->
<script lang="ts">
  import type { PasswordRules } from '@nebulr-group/bridge-auth-core';
  import type { BridgeTranslator } from '../../core/i18n.js';
  import { passwordHintOf } from '../../core/password-hint.js';
  import { getBridge } from '../../core/client.js';

  interface Props extends Record<`data-${string}`, unknown> {
    rules: PasswordRules | null | undefined;
    password: string;
    /** The address the password is for, when the page knows it. */
    email?: string | null;
    /** What blocks the form at the password, once it was sent. */
    problem?: string | null;
    t: BridgeTranslator;
    /** The id the field's aria-describedby names. */
    id: string;
  }

  /** Other `data-` attributes go on the problem's message, e.g. a component's own hook for its error. */
  let { rules, password, email = null, problem = null, t, id, ...rest }: Props = $props();
  const hint = $derived(passwordHintOf(rules, password, email));

  // TBP-1046: on Warn or Block, a password that meets the rules is checked against public leaks as it is typed (a moment after
  // the last key; only the first five characters of its SHA-1 leave the browser). Warn says so and stops nobody; Block says to
  // choose another, and Bridge refuses it when sent. Off, or an older Bridge that does not say, checks nothing here.
  const mode = $derived((rules as { readonly leakedPasswords?: string } | null | undefined)?.leakedPasswords);
  let leakedFor = $state<string | null>(null);
  $effect(() => {
    const typed = password;
    if ((mode !== 'warn' && mode !== 'refuse') || typed === '' || passwordHintOf(rules, typed, email) !== null) return;
    let alive = true;
    const timer = setTimeout(() => {
      const check = (getBridge().password as { leaked?: (password: string) => Promise<boolean | null> }).leaked;
      if (typeof check !== 'function') return;
      void check(typed).then((found) => {
        if (alive && found === true) leakedFor = typed;
      });
    }, 350);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  });
  const leaked = $derived(leakedFor !== null && leakedFor === password);
</script>

{#if problem}
  <p class="bridge-field-error" {id} role="alert" data-bridge-field-error="password" data-bridge-password-hint="problem" {...rest}>{problem}</p>
{:else if hint}
  <p class="bridge-password-hint" {id} aria-live="polite" data-bridge-password-hint={hint.kind}>{t(hint.key, hint.vars)}</p>
{:else if leaked}
  <p class="bridge-password-hint" {id} aria-live="polite" data-bridge-password-hint="leaked" data-mode={mode}>{mode === 'refuse' ? t('password.leaked.refuse') : t('password.leaked.inline')}</p>
{/if}

<style>
  @layer bridge {
    .bridge-password-hint {
      margin: var(--bridge-field-error-spacing, 0.375rem) 0 0;
      font-size: calc(0.8125 * var(--bridge-text-base, 1rem));
      line-height: 1.4;
      color: var(--bridge-muted, #555);
    }
    .bridge-password-hint[data-mode='refuse'] {
      color: var(--bridge-alert-error-fg);
    }
  }
</style>
