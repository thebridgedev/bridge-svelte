<!--
  The one short line under a new password's field (TBP-1045), in place of a list of rules: the main rule before anything is
  typed, then only the first rule the password still breaks, as what to do. With `problem` (the form was sent and something
  blocks it: a rule, or Bridge's answer such as a leaked password), that message shows instead, as an error.
-->
<script lang="ts">
  import type { PasswordRules } from '@nebulr-group/bridge-auth-core';
  import type { BridgeTranslator } from '../../core/i18n.js';
  import { passwordHintOf } from '../../core/password-hint.js';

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
</script>

{#if problem}
  <p class="bridge-field-error" {id} role="alert" data-bridge-field-error="password" data-bridge-password-hint="problem" {...rest}>{problem}</p>
{:else if hint}
  <p class="bridge-password-hint" {id} aria-live="polite" data-bridge-password-hint={hint.kind}>{t(hint.key, hint.vars)}</p>
{/if}

<style>
  @layer bridge {
    .bridge-password-hint {
      margin: var(--bridge-field-error-spacing, 0.375rem) 0 0;
      font-size: calc(0.8125 * var(--bridge-text-base, 1rem));
      line-height: 1.4;
      color: var(--bridge-muted, #555);
    }
  }
</style>
