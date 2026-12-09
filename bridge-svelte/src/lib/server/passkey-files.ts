/**
 * The passkey association files, served on the developer's own site (TBP-1247). Passkeys belong to the app's main domain,
 * and the app's own iPhone and Android apps may use them only when that domain serves two files naming the apps:
 * Apple's `/.well-known/apple-app-site-association` and Android's `/.well-known/assetlinks.json`. Bridge builds both from
 * the native apps registered in the dashboard; `bridgeHandle` answers the two paths with them, so the developer hosts
 * nothing. Apple's and Google's rules: https, the exact path, no redirect, `application/json`.
 *
 * Bridge is asked at most once every five minutes. When Bridge has no file for the path (no app of that platform is
 * registered) or cannot be reached and nothing was read before, the request goes on to the app's own routes, so an app's
 * own file still answers, or its normal 404. A file read before is served for up to a day while Bridge cannot be reached.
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

/** Answers the two paths, or null for every other request (and when there is no file to serve). */
export type PasskeyFileServer = (method: string, pathname: string) => Promise<Response | null>;

export function passkeyFileServer(read: () => Promise<PasskeyFilesAnswer>): PasskeyFileServer {
	let kept: { files: PasskeyFilesAnswer; at: number } | null = null;
	let failedAt: number | null = null;
	let reading: Promise<PasskeyFilesAnswer | null> | null = null;

	const stale = (): PasskeyFilesAnswer | null => (kept !== null && Date.now() - kept.at < STALE_MS ? kept.files : null);

	function current(): Promise<PasskeyFilesAnswer | null> {
		if (kept !== null && Date.now() - kept.at < PASSKEY_FILES_FRESH_MS) return Promise.resolve(kept.files);
		if (failedAt !== null && Date.now() - failedAt < RETRY_MS) return Promise.resolve(stale());
		reading ??= read()
			.then(
				(files) => {
					kept = { files, at: Date.now() };
					failedAt = null;
					return files;
				},
				() => {
					failedAt = Date.now();
					return stale();
				},
			)
			.finally(() => {
				reading = null;
			});
		return reading;
	}

	return async (method, pathname) => {
		const which = PASSKEY_FILE_PATHS[pathname];
		if (which === undefined || (method !== 'GET' && method !== 'HEAD')) return null;
		const contents = (await current())?.[which];
		if (contents === null || contents === undefined) return null;
		const body = JSON.stringify(contents);
		const headers = {
			'content-type': 'application/json',
			'content-length': String(new TextEncoder().encode(body).byteLength),
			'cache-control': `public, max-age=${String(PASSKEY_FILES_FRESH_MS / 1000)}`,
		};
		return new Response(method === 'HEAD' ? null : body, { status: 200, headers });
	};
}
