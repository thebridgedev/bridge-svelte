import { afterEach, describe, expect, it } from 'vitest';
import { get } from 'svelte/store';
import { memoryStorage } from '@nebulr-group/bridge-auth-core';
import { createFakeIssuer } from '@nebulr-group/bridge-auth-core/testing';
import { resetClient, startClient } from './client.js';
import { resolveConfig } from './config.js';
import { session } from './stores.js';

const PASSWORD = 'correct horse battery';

async function signedIn() {
	const fake = createFakeIssuer();
	fake.addPerson({
		email: 'carol@acme.test',
		password: PASSWORD,
		workspaces: [
			{ id: 'ws-acme', name: 'Acme', role: 'ADMIN', privileges: ['users:write'] },
			{ id: 'ws-globex', name: 'Globex', role: 'MEMBER', privileges: ['reports:read'] },
		],
	});
	const client = startClient(resolveConfig({ issuer: fake.issuer }, undefined), { fetch: fake.fetch, storage: memoryStorage(), autoRefresh: false, locks: null, tabChannel: null, live: false });
	await client.ready;
	const step = await client.signIn.start({ email: 'carol@acme.test', password: PASSWORD });
	if (!step.done && step.next === 'workspace') await step.choose('ws-acme');
	return { fake, client };
}

afterEach(() => resetClient());

describe("the session store: the signed-in person's role and privileges", () => {
	it('carries them from the access token, and reads them again on a workspace switch', async () => {
		const { client } = await signedIn();
		expect(get(session)).toMatchObject({ status: 'signed-in', workspace: { id: 'ws-acme', standing: 'active', role: 'ADMIN', privileges: ['users:write'] } });
		await client.workspaces.switch('ws-globex');
		expect(get(session)).toMatchObject({ status: 'signed-in', workspace: { id: 'ws-globex', role: 'MEMBER', privileges: ['reports:read'] } });
	});
});
