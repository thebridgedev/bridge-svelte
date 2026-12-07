/**
 * `bridgeFetch`: `fetch` for your own API, with the person's token.
 *
 * - It adds `Authorization: Bearer <access token>`, and after a 401 refreshes
 *   once and tries again.
 * - The token goes only to this page's origin, Bridge, and the
 *   `tokenOrigins` you list; any other address is refused before anything
 *   is sent.
 * - A 402 that is a plan limit or a missing plan feature opens the upgrade
 *   dialog, when it came straight from your page's origin, your
 *   `tokenOrigins` or Bridge (never after a redirect), and tells
 *   `onBridgeQuotaExceeded` listeners of a limit. The response is
 *   returned as it came, either way. A 402 for a workspace locked for
 *   payment shows the lock (`BillingNotice`) and opens no dialog.
 * - A 403 for a write in a workspace waiting to be deleted shows a short notice
 *   pointing to Restore (TBP-1165), from the same trusted origins.
 *
 * There is no global fetch patch: only calls made through this carry a token.
 */
import type { Bridge } from '@nebulr-group/bridge-auth-core';
import { getBridge, peekConfig } from './client.js';
import { openUpgrade, parseQuotaRefusal, readPaymentRequired, reportQuotaRefusal } from './upgrade.js';
import { isDeletionRefusal } from './deletion.js';
import { translator } from './i18n.js';
import { showNotice } from './notice.js';

function originOf(url: string): string | null {
	try {
		return new URL(url, typeof location === 'undefined' ? undefined : location.href).origin;
	} catch {
		return null;
	}
}

/**
 * Whether a 402 may open the upgrade dialog: it came, with no redirect on the
 * way, from this page's origin, one of the `tokenOrigins` your API runs on,
 * or Bridge. A response another host sent cannot put its text or its link in
 * a dialog inside your app.
 */
function mayExplain(bridge: Bridge, requested: string, response: Response): boolean {
	if (response.redirected) return false;
	const origin = originOf(response.url !== '' ? response.url : requested);
	if (origin === null) return false;
	const trusted = new Set<string>(peekConfig()?.tokenOrigins.map((o) => originOf(o) ?? '') ?? []);
	if (typeof location !== 'undefined') trusted.add(location.origin);
	try {
		for (const endpoint of Object.values(bridge.metadata().endpoints)) if (endpoint) trusted.add(originOf(endpoint) ?? '');
	} catch {
		// Not started yet: Bridge's own origins are not known, and nothing of Bridge's answered.
	}
	return trusted.has(origin);
}

export async function bridgeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
	const bridge = getBridge();
	const response = await bridge.fetch(input, init);
	const requested = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
	if (response.status === 402 && mayExplain(bridge, requested, response)) {
		try {
			const body: unknown = await response.clone().json();
			const request = readPaymentRequired(body);
			if (request !== null) openUpgrade(request);
			const refusal = parseQuotaRefusal(body, response.url !== '' ? response.url : requested);
			if (refusal !== null) reportQuotaRefusal(refusal);
		} catch {
			// Not JSON: not a refusal the dialog can explain.
		}
	}
	if (response.status === 403 && mayExplain(bridge, requested, response)) {
		try {
			if (isDeletionRefusal(await response.clone().json())) showNotice(translator()('deletion.writeRefused'));
		} catch {
			// Not JSON: not a refusal to explain.
		}
	}
	return response;
}
