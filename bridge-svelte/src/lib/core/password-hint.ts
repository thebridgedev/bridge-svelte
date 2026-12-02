/**
 * The one short line under a new password's field (TBP-1045): before anything is typed, the main rule in grey ("At least
 * 12 characters"); while typing, only the first rule the password still breaks, as what to do ("Add a number."); nothing once
 * the page can find nothing wrong. Bridge checks every rule again when the password is saved, and the rules only it can
 * check (a common password, the app's name, a leaked password) answer under the same field then.
 */
import type { PasswordRules } from '@nebulr-group/bridge-auth-core';
import type { PluginMessageKey } from './messages.js';
import { checklistOf } from './password-rules.js';

export interface PasswordHint {
  readonly key: PluginMessageKey;
  readonly vars?: Readonly<Record<string, number>>;
  /** `rule`: the main rule, before typing; `fix`: what the password typed still needs. */
  readonly kind: 'rule' | 'fix';
}

const FIX_KEYS: Readonly<Record<string, PluginMessageKey>> = {
  minLength: 'password.tooShort',
  requireUpper: 'hint.upper',
  requireLower: 'hint.lower',
  requireDigit: 'hint.digit',
  requireSymbol: 'hint.symbol',
  blockEmail: 'hint.email',
};

/** The line to show for `password` under the app's `rules`, or null for none. */
export function passwordHintOf(rules: PasswordRules | null | undefined, password: string, email: string | null = null): PasswordHint | null {
  const minLength = rules?.minLength ?? 8;
  if (password === '') return { key: 'rules.minLength', vars: { count: minLength }, kind: 'rule' };
  const broken = checklistOf(rules, password, email).find((item) => item.met === false);
  if (broken === undefined) return null;
  const key = FIX_KEYS[broken.rule];
  if (key === undefined) return null;
  return { key, ...(broken.rule === 'minLength' ? { vars: { count: minLength } } : {}), kind: 'fix' };
}
