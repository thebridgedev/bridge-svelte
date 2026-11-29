/**
 * The person's approval requests: agents acting for them (an AI assistant, the app's command-line tool, or the
 * app itself) asking before a sensitive action. From auth-core's `approvals.list()`; answered with `approvals.answer()`.
 * Bridge decides who may answer: only the person, in their own session of the app.
 */

export type ApprovalStatus = 'pending' | 'approved' | 'denied' | 'expired' | 'used';

/** One request as Identity and Access lists it. */
export interface ListedApproval {
	readonly id: string;
	readonly agent: { readonly kind: 'assistant' | 'cli' | 'app' | string; readonly name: string };
	readonly action: string;
	readonly message: string;
	readonly workspace: { readonly id: string; readonly name: string | null };
	readonly status: ApprovalStatus | string;
	readonly requestedAt: string;
	readonly expiresAt: string;
	readonly answeredAt: string | null;
}

/** One request as the list shows it. */
export interface ApprovalRow {
	readonly id: string;
	readonly agent: string;
	readonly agentKind: 'assistant' | 'cli' | 'app';
	readonly message: string;
	readonly action: string;
	readonly workspace: string | null;
	readonly status: ApprovalStatus;
	readonly requestedAt: string;
	readonly expiresAt: string;
}

const STATUSES: readonly ApprovalStatus[] = ['pending', 'approved', 'denied', 'expired', 'used'];

/**
 * The rows: pending ones first (the oldest first, as they expire first), then the past ones, newest first. A pending
 * one past its time reads expired, before the server says so.
 */
export function approvalRows(listed: readonly ListedApproval[], now: number = Date.now()): ApprovalRow[] {
	const rows = listed.map((each): ApprovalRow => {
		const given = STATUSES.includes(each.status as ApprovalStatus) ? (each.status as ApprovalStatus) : 'expired';
		const status = given === 'pending' && new Date(each.expiresAt).getTime() <= now ? 'expired' : given;
		const kind = each.agent.kind === 'assistant' || each.agent.kind === 'cli' ? each.agent.kind : 'app';
		return { id: each.id, agent: each.agent.name, agentKind: kind, message: each.message, action: each.action, workspace: each.workspace.name ?? null, status, requestedAt: each.requestedAt, expiresAt: each.expiresAt };
	});
	const pending = rows.filter((each) => each.status === 'pending').sort((a, b) => (a.requestedAt < b.requestedAt ? -1 : 1));
	const past = rows.filter((each) => each.status !== 'pending').sort((a, b) => (a.requestedAt < b.requestedAt ? 1 : -1));
	return [...pending, ...past];
}

/** The list once one request was answered (or found answered already): that row with its new status. */
export function withAnswer(rows: readonly ApprovalRow[], answered: ListedApproval): ApprovalRow[] {
	const updated = approvalRows([answered])[0];
	return updated === undefined ? [...rows] : rows.map((each) => (each.id === answered.id ? updated : each));
}
