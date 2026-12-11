// A private page rendered on the server with the person's data (server session mode): the hook has sent a signed-out
// visitor to sign in before this runs; require(event) is the same check an API route makes.
import { require } from '@nebulr-group/bridge-svelte/server';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const caller = await require(event);
	const session = event.locals.bridge.session;
	return { email: session?.status === 'signed-in' ? session.user.email : null, workspace: caller.workspaceId };
};
