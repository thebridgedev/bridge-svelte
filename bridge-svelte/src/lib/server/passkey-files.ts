/**
 * The passkey association files, served on the developer's own site (TBP-1247). Passkeys belong to the app's main domain,
 * and the app's own iPhone and Android apps may use them only when that domain serves two files naming the apps:
 * Apple's `/.well-known/apple-app-site-association` and Android's `/.well-known/assetlinks.json`. Bridge builds both from
 * the native apps registered in the dashboard; `bridgeHandle` answers the two paths with them when the app does not
 * answer them itself, so the developer hosts nothing. Apple's and Google's rules: https, the exact path, no redirect,
 * `application/json`.
 *
 * The app comes first: a file of its own (a route, or one in `static/`) answers, and Bridge's file is served only where
 * the app would answer 404. Bridge is asked at most once every five minutes, in the background once a copy is held (a
 * copy is served for up to a day while Bridge cannot be reached). With no file for the path, the app's 404 stays.
 */

/** What auth-core's `server.passkeyFiles()` answers. */
export interface PasskeyFilesAnswer {
	readonly rpId: string | null;
	readonly appleAppSiteAssociation: unknown;
	readonly assetLinks: unknown;
}

/** The two paths, exactly, and which file each serves. */
export const PASSKEY_FILE_PATHS: Readonly<Record<string, 'appleAppSiteAssociation' | 'assetLinks'>> = Object.freeze({
	'/.well-known/apple-app-site-association': 'appleAppSiteAssociation',
	'/.well-known/assetlinks.json': 'assetLinks',
});

/** How long a read is used before Bridge is asked again; also the files' own `max-age`. */
export const PASSKEY_FILES_FRESH_MS = 5 * 60_000;
/** After a failed read, how long before Bridge is asked again. */
const RETRY_MS = 30_000;
/** How long a file read before is still served while Bridge cannot be reached. */
const STALE_MS = 24 * 60 * 60_000;

/** Whether a request is one of the two files' (GET or HEAD on the exact path). */
export function isPasskeyFileRequest(method: string, pathname: string): boolean {
	return PASSKEY_FILE_PATHS[pathname] !== undefined && (method === 'GET' || method === 'HEAD');
}

export interface PasskeyFileServer {
	/** Bridge's file for the request, or null (another request, or no file). */
	serve(method: string, url: URL): Promise<Response | null>;
	/** The app answered the path itself: says once, in the log, when Bridge has a file it is not serving there. */
	appAnswered(url: URL): void;
}

const said = new Set<string>();
function sayOnce(key: string, message: string): void {
	if (said.has(key)) return;
	said.add(key);
	console.warn(`[bridge] ${message}`);
}

/** For tests: forget what was said. */
export function forgetPasskeyFileWarnings(): void {
	said.clear();
}

const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);

export function passkeyFileServer(read: () => Promise<PasskeyFilesAnswer>): PasskeyFileServer {
	let kept: { files: PasskeyFilesAnswer; at: number } | null = null;
	let failedAt: number | null = null;
	let reading: Promise<PasskeyFilesAnswer | null> | null = null;

	const usable = (): PasskeyFilesAnswer | null => (kept !== null && Date.now() - kept.at < STALE_MS ? kept.files : null);

	function refresh(): Promise<PasskeyFilesAnswer | null> {
		reading ??= read()
			.then(
				(files) => {
					kept = { files, at: Date.now() };
					failedAt = null;
					return files;
				},
				() => {
					failedAt = Date.now();
					return usable();
				},
			)
			.finally(() => {
				reading = null;
			});
		return reading;
	}

	function current(): Promise<PasskeyFilesAnswer | null> {
		const held = usable();
		const fresh = kept !== null && Date.now() - kept.at < PASSKEY_FILES_FRESH_MS;
		const waiting = failedAt !== null && Date.now() - failedAt < RETRY_MS;
		if (fresh || waiting) return Promise.resolve(held);
		// A copy in hand is served at once and refreshed behind it: the phones' fetchers never wait on a slow Bridge.
		if (held !== null) {
			void refresh();
			return Promise.resolve(held);
		}
		return refresh();
	}

	return {
		async serve(method, url) {
			if (!isPasskeyFileRequest(method, url.pathname)) return null;
			const files = await current();
			const contents = files?.[PASSKEY_FILE_PATHS[url.pathname]!];
			if (files === null || contents === null || contents === undefined) return null;
			if (files.rpId !== null && url.hostname !== files.rpId && !LOCAL.has(url.hostname)) {
				sayOnce(
					`host:${url.hostname}`,
					`The passkey files are served on ${url.hostname}, but phones read them only from https://${files.rpId}/.well-known/, the app's passkey domain. Serve them there too (this plugin on that site, or the files from the dashboard).`,
				);
			}
			const body = JSON.stringify(contents);
			const headers = {
				'content-type': 'application/json',
				'content-length': String(new TextEncoder().encode(body).byteLength),
				'cache-control': `public, max-age=${String(PASSKEY_FILES_FRESH_MS / 1000)}`,
			};
			return new Response(method === 'HEAD' ? null : body, { status: 200, headers });
		},
		appAnswered(url) {
			const which = PASSKEY_FILE_PATHS[url.pathname];
			if (which === undefined) return;
			void current().then((files) => {
				if (files?.[which] === null || files?.[which] === undefined) return;
				sayOnce(
					`own:${url.pathname}`,
					`The app answers ${url.pathname} itself, so Bridge's file for the app's registered native apps is not served there. Make sure the app's own file has Bridge's entries (the dashboard's Native apps section shows them), or remove it to let bridgeHandle serve Bridge's.`,
				);
			});
		},
	};
}
