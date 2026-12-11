/**
 * Signing in in server session mode (TBP-1318): the app's server starts the sign-in, never this page. The page asks its
 * own server's `start` route for a sign-in request, then signs in on that request: with the app's own forms
 * (`signIn.request.use(id)`, so every finished step hands the browser to the server's callback with the code), or on
 * Bridge's hosted page (the answer's `url`). The page never holds a verifier and never trades a code.
 */
import { BridgeError, type Bridge } from '@nebulr-group/bridge-auth-core';

/** What the server's `start` route answers: the sign-in request, and Bridge's hosted page on it (null when it has none). */
export interface ServerSignInStart {
	readonly request: string;
	readonly url: string | null;
}

/** Asks the app's server to start a sign-in that comes back to `returnTo` (a path on this app). */
export async function startServerSignIn(base: string, returnTo: string | null, fetchFn: typeof fetch = fetch): Promise<ServerSignInStart> {
	let response: Response;
	try {
		response = await fetchFn(`${base}/start`, {
			method: 'POST',
			headers: { accept: 'application/json', 'content-type': 'application/json' },
			body: JSON.stringify(returnTo === null ? {} : { returnTo }),
			credentials: 'same-origin',
		});
	} catch (cause) {
		throw new BridgeError('network', "The app's server could not be reached to start signing in.", { cause });
	}
	const answer = (await response.json().catch(() => null)) as Record<string, unknown> | null;
	const code = typeof answer?.['code'] === 'string' ? answer['code'] : null;
	const message = typeof answer?.['message'] === 'string' ? answer['message'] : `The app's server answered ${String(response.status)} to start signing in.`;
	if (response.status === 429) {
		const retry = Number(response.headers.get('retry-after'));
		throw new BridgeError('rate-limited', message, { status: 429, code, ...(Number.isFinite(retry) && retry > 0 ? { retryAfterSeconds: retry } : {}) });
	}
	if (!response.ok || answer === null || typeof answer['request'] !== 'string') {
		throw new BridgeError(response.status === 500 && code === 'misconfigured' ? 'misconfigured' : 'unavailable', message, { status: response.status, code });
	}
	return { request: answer['request'], url: typeof answer['url'] === 'string' ? answer['url'] : null };
}

/**
 * Makes the page's forms sign in on a request the app's server started, once per page client: a request already in use
 * is kept, so moving between the sign-in and sign-up forms starts no second one.
 */
export async function useServerSignIn(client: Bridge, base: string, returnTo: string | null, fetchFn: typeof fetch = fetch): Promise<void> {
	if ((await client.request.current()) !== null) return;
	const { request } = await startServerSignIn(base, returnTo, fetchFn);
	await client.request.use(request);
}

/** Bridge's hosted page on a request the server started, on its sign-up form when asked. */
export function hostedPageOn(start: ServerSignInStart, page: 'sign-in' | 'sign-up'): string | null {
	if (start.url === null) return null;
	const url = new URL(start.url);
	if (page === 'sign-up') url.searchParams.set('page', 'sign-up');
	return url.toString();
}
