import type { MemberActions } from '@nebulr-group/bridge-auth-core';

/**
 * A member row's actions as Bridge answers them for the signed-in person (`team.members.actions`): each one allowed or
 * greyed with Bridge's reason. Edit is greyed only when neither the role nor the access may change. While Bridge has
 * not answered, or answers nothing (an older Bridge), every action shows as before: Bridge still decides on save.
 */
export interface RowActions {
  readonly edit: { readonly allowed: boolean; readonly reason: string | null };
  readonly access: { readonly allowed: boolean; readonly reason: string | null };
  readonly remove: { readonly allowed: boolean; readonly reason: string | null };
}

const open = { allowed: true, reason: null } as const;

export function rowActions(actions: MemberActions | null | undefined): RowActions {
  if (actions === null || actions === undefined) return { edit: open, access: open, remove: open };
  const one = (each: { readonly allowed: boolean; readonly reason: string | null }) => ({ allowed: each.allowed, reason: each.allowed ? null : each.reason });
  const edit = actions.role.allowed || actions.suspend.allowed ? open : one(actions.role);
  return { edit, access: one(actions.suspend), remove: one(actions.remove) };
}
