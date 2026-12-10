// The app's own API, checked by bridgeHandle: a call with no credential is refused 401 by `require`.
import { json, type RequestEvent } from '@sveltejs/kit';
import { require } from '@nebulr-group/bridge-svelte/server';

export const prerender = false;

export const GET = async (event: RequestEvent) => {
	const caller = await require(event);
	return json({ kind: caller.kind });
};
