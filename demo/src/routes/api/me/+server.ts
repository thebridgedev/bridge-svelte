// Who is calling, for a signed-in person: a bearer, or in server session mode the session cookies (a write needs the
// app's own Origin; bridgeHandle refuses a cross-site one).
import { json } from '@sveltejs/kit';
import { require } from '@nebulr-group/bridge-svelte/server';
import type { RequestHandler } from './$types';

const me: RequestHandler = async (event) => {
	const caller = await require(event);
	const session = event.locals.bridge.session;
	return json({ id: caller.id, workspace: caller.workspaceId, email: session?.status === 'signed-in' ? session.user.email : null });
};

export const GET = me;
export const POST = me;
