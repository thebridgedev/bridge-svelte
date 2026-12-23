import { describe, expect, it } from 'vitest';
import type { Actor } from '@nebulr-group/bridge-auth-core/server';
import { sessionStateOf } from './session.js';

// The session state the server builds for the page carries the person's role and privileges, read from the verified token.
const person: Actor = { kind: 'person', id: 'usr-alice', personId: 'usr-alice', workspaceId: 'ws-acme', sessionId: 'ses-1', appId: 'app-1', standing: 'active', email: 'alice@acme.test', role: 'ADMIN', privileges: ['users:write'] };

describe('sessionStateOf: role and privileges', () => {
	it("gives the page the person's role and privileges from the verified actor", () => {
		expect(sessionStateOf(person, null, false)).toEqual({
			status: 'signed-in',
			user: { id: 'usr-alice', email: 'alice@acme.test', emailVerified: false },
			workspace: { id: 'ws-acme', standing: 'active', role: 'ADMIN', privileges: ['users:write'] },
		});
	});

	it('reads an Actor built without them (a test fake) as no role and no privileges', () => {
		const { role: _role, privileges: _privileges, ...bare } = person;
		expect(sessionStateOf(bare, null, false)).toMatchObject({ workspace: { id: 'ws-acme', role: null, privileges: [] } });
	});

	it('has no workspace, so no role and no privileges, without one', () => {
		expect(sessionStateOf({ ...person, workspaceId: null }, null, false)).toMatchObject({ status: 'signed-in', workspace: null });
	});
});
