import type { SessionState } from '@nebulr-group/bridge-auth-core';

/** The standing Bridge gives a workspace waiting to be deleted: only its Owners come in, and only read, until one restores it. */
export const DELETION_SCHEDULED = 'deletion_scheduled';

/**
 * Whether a refusal body (Bridge's, or your API's through the server SDK) is a write refused because the workspace waits to be
 * deleted: `workspace-not-active` with the standing `deletion_scheduled`.
 */
export function isDeletionRefusal(body: unknown): boolean {
	if (typeof body !== 'object' || body === null) return false;
	const record = body as Record<string, unknown>;
	return record['type'] === 'urn:bridge:problem:workspace-not-active' && record['standing'] === DELETION_SCHEDULED;
}

/** The id of the workspace the session is for when it waits to be deleted (TBP-1165), else null. */
export function waitingForDeletion(state: SessionState): string | null {
	if (state.status !== 'signed-in' || state.workspace === null) return null;
	return state.workspace.standing === DELETION_SCHEDULED ? state.workspace.id : null;
}
