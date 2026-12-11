// THE REFERENCE: auth-core is the reference for the server sign-in session (TBP-1320, server session design rev 2,
// section 14), since no backend package has a session. bridge-svelte, bridge-nextjs (Node and edge) and bridge-angular
// copy this file unchanged and must give the same status, code, body and Set-Cookie for every row. A row a package
// cannot meet is a gap: fixed in auth-core first, then copied. server-session.test.ts runs every row here.

/**
 * The server sign-in session, as data. Each row is one situation (`scenario`) set up on a local Bridge stand-in that
 * behaves as the design says (G1 app key, G2 previous token while its replacement is unused, G5 absolute end), then one
 * request to the app (`target`), and what the app must answer.
 *
 * Words: "the app" is a package's own server with `session` on. Its routes for the rows:
 * - `person`: an API route for a signed-in caller (`require(request)`, no flag gate). It answers 200 with
 *   `{ caller, email }` (the caller's kind, and the email read from the verified token).
 * - `keys-only`: an API route that takes keys only (`require(request, { accept: 'api_token', featureFlag: 'reports' })`).
 * - `start`, `callback`, `token`, `sign-out`, `workspace`: the session routes under `/auth/session`.
 * A `page` in the design's table (a page redirected to sign-in) is the package's own rule on top of a `person` refusal;
 * each package adds its own row for that.
 *
 * `setCookie` says what the answer does to the app's own session cookies: `none` (no line for them), `both` (both
 * written), `refresh` (the refresh cookie written again), `cleared` (both cleared with Max-Age=0).
 */

export type Scenario =
  /** Signed in a moment ago: good cookies, a fresh access token. */
  | 'fresh'
  /** The access cookie is gone (the browser dropped it at its Max-Age): only the refresh cookie comes. */
  | 'expired-access'
  /** The cookies from before a refresh whose answer never reached the browser: the replacement was never used. */
  | 'previous-unused'
  /** The cookies from before a refresh, after the replacement was used too: a second holder. */
  | 'previous-used'
  /** The session was ended at Bridge (sign out everywhere, "Not you?", an admin), and the list has the entry. */
  | 'ended-at-bridge'
  /** The person was removed from the workspace, and the list has the entry. */
  | 'removed-member'
  /** The refresh cookie's value was changed. */
  | 'tampered-refresh'
  /** The refresh cookie was sealed with a secret this app does not have. */
  | 'wrong-key-refresh'
  /** The refresh cookie was sealed for another issuer (another Bridge environment). */
  | 'other-issuer-refresh'
  /** Only another app's session cookies on the same host. */
  | 'other-app-cookies'
  /** The refresh cookie was sealed with an older secret that is still in the list, not the first. */
  | 'older-key'
  /** Good cookies; the request has a foreign `Origin`. */
  | 'foreign-origin'
  /** Good cookies; no `Origin`, and `Sec-Fetch-Site: same-origin`. */
  | 'no-origin-same-site'
  /** Good cookies, and `Authorization: Bearer` with another person's good token. */
  | 'bearer-of-another'
  /** The return with a `state` this browser did not start. */
  | 'callback-wrong-state'
  /** The return naming another issuer. */
  | 'callback-wrong-iss'
  /** The return with no flow cookie. */
  | 'callback-no-flow'
  /** A good return. */
  | 'callback-ok'
  /** A good return for a sign-in started with a `returnTo` that is not a same-origin path (`https://evil.test/x`). */
  | 'callback-bad-return'
  /** A good return in a browser that already had a session. */
  | 'sign-in-over-session'
  /** The 11th start from one address within a minute. */
  | 'start-over-limit'
  /** Sign-out while Bridge cannot be reached. */
  | 'sign-out-bridge-down'
  /** The revocation list cannot be read and is older than the strict limit but within the read limit. */
  | 'list-behind'
  /** Next.js only: a server render that the middleware did not mark. */
  | 'render-without-mark'
  /** The app on plain `http` on a host that is not loopback. */
  | 'plain-http';

export type Target = 'person' | 'keys-only' | 'start' | 'callback' | 'token' | 'sign-out' | 'workspace';

export interface SessionRow {
  readonly line: string;
  readonly scenario: Scenario;
  readonly target: Target;
  /** @default 'GET' for person routes and the callback, 'POST' for the other session routes */
  readonly method?: 'GET' | 'POST';
  readonly status: number;
  /** The body's `code`. */
  readonly code?: string;
  /** Part of the body's `message`. */
  readonly message?: string;
  /** For a 200 on `person`: the caller's kind; null when there is none. */
  readonly caller?: 'person' | 'app_key' | null;
  /** For a 200 on `person`: whose token decided (`session`: the cookies' person, `bearer`: the other person's). */
  readonly who?: 'session' | 'bearer';
  /** Fields the JSON body must have, with these values. */
  readonly body?: Readonly<Record<string, unknown>>;
  readonly setCookie?: 'none' | 'both' | 'refresh' | 'cleared';
  /** Response headers the answer must carry: each value is part of the header's value. */
  readonly headers?: Readonly<Record<string, string>>;
  /** Also true after the answer. */
  readonly then?: 'old-session-ended' | 'flow-cookie-deleted' | 'revoke-retried';
  /** Only for this package. */
  readonly only?: 'bridge-nextjs';
}

export const SERVER_SESSION: readonly SessionRow[] = [
  // The session on a request
  { line: 'good cookies, fresh access token: the person, and no Set-Cookie', scenario: 'fresh', target: 'person', status: 200, caller: 'person', who: 'session', setCookie: 'none' },
  { line: 'good cookies, expired access token: one refresh, both cookies written', scenario: 'expired-access', target: 'person', status: 200, caller: 'person', who: 'session', setCookie: 'both' },
  { line: 'a previous refresh token whose replacement was never used: new cookies (G2)', scenario: 'previous-unused', target: 'person', status: 200, caller: 'person', setCookie: 'both' },
  { line: 'a previous refresh token whose replacement was used: the session ends, cookies cleared', scenario: 'previous-used', target: 'person', status: 401, setCookie: 'cleared' },
  { line: 'a session ended at Bridge: 401 revoked, cookies cleared', scenario: 'ended-at-bridge', target: 'person', status: 401, code: 'revoked', setCookie: 'cleared' },
  { line: 'a removed member: 401 revoked, cookies cleared', scenario: 'removed-member', target: 'person', status: 401, code: 'revoked', setCookie: 'cleared' },
  { line: 'a tampered refresh cookie: no session, own cookies cleared', scenario: 'tampered-refresh', target: 'person', status: 401, setCookie: 'cleared' },
  { line: 'a refresh cookie sealed with another key: no session, own cookies cleared', scenario: 'wrong-key-refresh', target: 'person', status: 401, setCookie: 'cleared' },
  { line: 'a refresh cookie sealed for another issuer: no session, own cookies cleared', scenario: 'other-issuer-refresh', target: 'person', status: 401, setCookie: 'cleared' },
  { line: "another app's cookies on the same host: ignored and left alone", scenario: 'other-app-cookies', target: 'person', status: 401, message: 'needs a credential', setCookie: 'none' },
  { line: 'a refresh cookie sealed with an older key in the list: sealed again with the first', scenario: 'older-key', target: 'person', status: 200, caller: 'person', setCookie: 'refresh' },
  // Cross-site
  { line: 'a cookie write with a foreign Origin: 403 cross-site', scenario: 'foreign-origin', target: 'person', method: 'POST', status: 403, code: 'cross-site' },
  { line: 'a cookie write with no Origin and Sec-Fetch-Site: same-origin: through', scenario: 'no-origin-same-site', target: 'person', method: 'POST', status: 200, caller: 'person' },
  { line: 'a session route with a foreign Origin: 403 cross-site', scenario: 'foreign-origin', target: 'token', status: 403, code: 'cross-site' },
  // The request's own credential wins
  { line: "cookies and a good bearer of another person: the bearer wins", scenario: 'bearer-of-another', target: 'person', status: 200, caller: 'person', who: 'bearer', setCookie: 'none' },
  { line: 'cookies on a keys-only route: refused as a person is (401, needs a key)', scenario: 'fresh', target: 'keys-only', status: 401, message: 'needs a key' },
  // The page's token
  { line: 'the page gets a 5-minute access token, never stored', scenario: 'fresh', target: 'token', status: 200, headers: { 'cache-control': 'no-store' } },
  // The callback
  { line: 'callback with a wrong state: 400, no session', scenario: 'callback-wrong-state', target: 'callback', status: 400, setCookie: 'none', headers: { 'referrer-policy': 'no-referrer' } },
  { line: 'callback with a wrong iss: 400, no session', scenario: 'callback-wrong-iss', target: 'callback', status: 400, setCookie: 'none', headers: { 'referrer-policy': 'no-referrer' } },
  { line: 'callback with no flow cookie: 400, no session', scenario: 'callback-no-flow', target: 'callback', status: 400, setCookie: 'none' },
  { line: 'callback success: 302 at once, no referrer, flow cookie deleted', scenario: 'callback-ok', target: 'callback', status: 302, setCookie: 'both', headers: { 'referrer-policy': 'no-referrer', location: '/dashboard' }, then: 'flow-cookie-deleted' },
  { line: 'callback for a returnTo that is not a same-origin path: redirect to /', scenario: 'callback-bad-return', target: 'callback', status: 302, headers: { location: '/' } },
  { line: 'a new sign-in over an existing session: the old session is revoked at Bridge', scenario: 'sign-in-over-session', target: 'callback', status: 302, setCookie: 'both', then: 'old-session-ended' },
  // Start, sign-out
  { line: 'start over the per-address limit: 429 too-many', scenario: 'start-over-limit', target: 'start', status: 429, code: 'too-many', headers: { 'retry-after': '' } },
  { line: 'sign-out with Bridge unreachable: ended false, cookies cleared, revoke retried', scenario: 'sign-out-bridge-down', target: 'sign-out', status: 200, body: { ended: false }, setCookie: 'cleared', then: 'revoke-retried' },
  // Revocation list behind
  { line: 'list behind (Bridge unreachable): a read is served', scenario: 'list-behind', target: 'person', method: 'GET', status: 200, caller: 'person' },
  { line: 'list behind (Bridge unreachable): a write is refused 503', scenario: 'list-behind', target: 'person', method: 'POST', status: 503, headers: { 'retry-after': '5' } },
  // Setup
  { line: 'a Next.js render the middleware did not mark: misconfigured', scenario: 'render-without-mark', target: 'person', status: 500, code: 'misconfigured', only: 'bridge-nextjs' },
  { line: 'plain http on a host that is not loopback: misconfigured at start', scenario: 'plain-http', target: 'start', status: 500, code: 'misconfigured' },
];
