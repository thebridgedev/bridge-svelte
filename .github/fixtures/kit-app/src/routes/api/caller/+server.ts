// The app's own API, protected by the rules: a call with no credential is refused 401 before it runs (TBP-1363).
import { json, type RequestEvent } from '@sveltejs/kit';
import { require } from '@nebulr-group/bridge-svelte/server';

export const prerender = false;

export const GET = async (event: RequestEvent) => {
	const caller = await require(event);
	return json({ kind: caller.kind });
};
