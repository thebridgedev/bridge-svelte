/**
 * A role Bridge refused to assign: its heading ("Can't assign Billing") and reason ("Admins can't grant: Manage billing"),
 * as Bridge words them in the refusal. Null for any other error, which the dialog shows as before.
 */
export function assignRefusal(error: unknown): { heading: string; reason: string } | null {
  const problem = (error as { problem?: Record<string, unknown> | null } | null)?.problem;
  if (problem === null || problem === undefined || problem['code'] !== 'no-grant-above-held') return null;
  const heading = problem['heading'];
  const reason = problem['reason'];
  return typeof heading === 'string' && typeof reason === 'string' ? { heading, reason } : null;
}
