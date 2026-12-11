/**
 * A role Bridge refused to assign, or a member Bridge refused to let the person act on: its heading ("Can't assign
 * Billing", "You can't change this person") and reason, as Bridge words them in the refusal. Null for any other error,
 * which the dialog shows as before.
 */
export function assignRefusal(error: unknown): { heading: string; reason: string } | null {
  const problem = (error as { problem?: Record<string, unknown> | null } | null)?.problem;
  if (problem === null || problem === undefined || (problem['code'] !== 'no-grant-above-held' && problem['code'] !== 'no-action-on-higher')) return null;
  const heading = problem['heading'];
  const reason = problem['reason'];
  return typeof heading === 'string' && typeof reason === 'string' ? { heading, reason } : null;
}
