import { BridgeError } from '@nebulr-group/bridge-auth-core';
import { describe, expect, it } from 'vitest';
import { isDeletionRefusal, waitingForDeletion } from './deletion.js';
import { errorMessage, translator } from './i18n.js';

const user = { id: 'u1', email: 'owner@acme.test', emailVerified: true };

describe('a workspace waiting to be deleted (TBP-1165)', () => {
	it('is the session\'s workspace when its standing says it waits, and nothing otherwise', () => {
		expect(waitingForDeletion({ status: 'signed-in', user, workspace: { id: 'ws1', standing: 'deletion_scheduled', role: null, privileges: [] } })).toBe('ws1');
		expect(waitingForDeletion({ status: 'signed-in', user, workspace: { id: 'ws1', standing: 'active', role: null, privileges: [] } })).toBeNull();
		expect(waitingForDeletion({ status: 'signed-in', user, workspace: { id: 'ws1', standing: 'suspended', role: null, privileges: [] } })).toBeNull();
		expect(waitingForDeletion({ status: 'signed-in', user, workspace: null })).toBeNull();
		expect(waitingForDeletion({ status: 'signed-out', reason: 'never-signed-in' } as never)).toBeNull();
	});

	it('a write refused while it waits points to Restore; a suspended workspace keeps the plain refusal', () => {
		const t = translator();
		const waits = new BridgeError('forbidden', 'The workspace is deletion scheduled: it only reads.', { status: 403, code: 'workspace-not-active', problem: { type: 'urn:bridge:problem:workspace-not-active', status: 403, standing: 'deletion_scheduled' } });
		expect(errorMessage(waits, t)).toBe('This workspace is scheduled for deletion, so it can only be read. Restore it to make changes.');
		const suspended = new BridgeError('forbidden', 'The workspace is suspended: it only reads.', { status: 403, code: 'workspace-not-active', problem: { type: 'urn:bridge:problem:workspace-not-active', status: 403, standing: 'suspended' } });
		expect(errorMessage(suspended, t)).not.toContain('Restore');
	});

	it('knows an API refusal of a write while the workspace waits, and nothing else', () => {
		expect(isDeletionRefusal({ type: 'urn:bridge:problem:workspace-not-active', status: 403, standing: 'deletion_scheduled' })).toBe(true);
		expect(isDeletionRefusal({ type: 'urn:bridge:problem:workspace-not-active', status: 403, standing: 'suspended' })).toBe(false);
		expect(isDeletionRefusal({ type: 'urn:bridge:problem:forbidden', standing: 'deletion_scheduled' })).toBe(false);
		expect(isDeletionRefusal(null)).toBe(false);
		expect(isDeletionRefusal('nope')).toBe(false);
	});

	it('says the date in every language, with Restore', () => {
		for (const locale of ['en', 'sv', 'da', 'nb', 'nl', 'de', 'fi', 'fr', 'es', 'it', 'pt', 'pl']) {
			const t = translator(undefined, locale);
			expect(t('deletion.banner', { date: '6 Jan 2027' })).toContain('6 Jan 2027');
			for (const key of ['deletion.bannerNoDate', 'deletion.restore', 'deletion.restored', 'deletion.writeRefused'] as const) expect(t(key)).not.toBe('');
		}
	});
});
