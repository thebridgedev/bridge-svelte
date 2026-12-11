// Copied from @nebulr-group/bridge-auth-core 1.0.0-alpha.37 (src/__tests__/v1/session-stand-in.ts, MIT): Bridge as the server
// session design says it behaves (G1, G2, G5), for the session tests. Only the imports and ORIGIN (set for the browser tests) differ. Keep in step with auth-core.
/**
 * Bridge, standing in for the server sign-in session (TBP-1320), as the server session design says Bridge behaves once
 * G1, G2 and G5 are built (TBP-1313, TBP-1314, TBP-1316). Strict, so a client that leans on anything looser fails:
 *
 * - G1: a sign-in request made with the app key marks its code and its session as started by the app key. Such a code
 *   is traded, and such a session refreshed or revoked, only with the app key. A wrong key is refused outright.
 * - G2: the refresh token rotates on every use. The previous token is accepted while its replacement has never been
 *   used: using it retires the unused replacement and issues a new one. Once the replacement was used, the previous
 *   token is a second holder: the session ends (and is put on the revocation list).
 * - G5: every app-key session has an absolute end (`absoluteEndMs`, 30 days by default); past it nothing renews.
 *
 * Access tokens are real (`at+jwt`, PS256 with the app's key), and the revocation list is real and signed, as in
 * server.test.ts, so the server's own `check` runs on them unchanged.
 */
import { createHash, randomBytes } from 'node:crypto';
import { createBridgeServer, type BridgeServerOptions } from '@nebulr-group/bridge-auth-core/server';
import { APP, makeKeyRing, mint, type KeyRing } from './fixtures.js';
import { fakeRevocationList, makeLaneKey, type LaneKey } from './revocation-fixtures.js';

// The browser tests serve it over HTTP on this machine (e2e/harness/session-bridge.ts).
export const ORIGIN = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.['SESSION_STAND_IN_ORIGIN'] ?? 'https://bridge.test';
export const ISSUER = `${ORIGIN}/identity-access/apps/${APP}`;
export const AUDIENCE = `${ORIGIN}/api`;
export const APP_KEY = 'app-key-1';
/** The app's own session secret, separate from the app key. */
export const SESSION_SECRET = 's'.repeat(32) + '-the-apps-own-session-secret';
export const APP_ORIGIN = 'https://app.example.test';
const LIST = `${ORIGIN}/v2/lanes`;
const JWKS = `${ORIGIN}/v2/identity-access/apps/${APP}/jwks.json`;
const AT = `${ORIGIN}/v2/identity-access/apps/${APP}`;
const LANES = ['identity-access', 'accounts', 'billing', 'app-registry'] as const;

export interface Person {
  readonly id: string;
  readonly email: string;
  readonly workspaces: readonly string[];
  readonly privileges?: readonly string[];
}

export const ALICE: Person = { id: 'usr-alice', email: 'alice@acme.test', workspaces: ['ws-acme', 'ws-globex'] };

interface Request_ {
  readonly challenge: string;
  readonly redirectUri: string;
  readonly state: string;
  readonly byAppKey: boolean;
}

interface Code {
  readonly request: Request_;
  readonly person: Person;
  used: boolean;
}

interface Session {
  readonly id: string;
  readonly person: Person;
  readonly byAppKey: boolean;
  readonly endsAt: number;
  workspace: string;
  ended: boolean;
  /** Refresh tokens in the order issued; the last is the current one. */
  readonly chain: { token: string; used: boolean; retired: boolean }[];
}

export interface StandInOptions {
  /** How long an access token lives, in seconds. @default 300 */
  readonly accessSeconds?: number;
  /** The app's absolute end for an app-key session (G5); Bridge holds it to 30 days at most. @default 30 days */
  readonly absoluteEndMs?: number;
  /** Whether the token answer carries `refresh_token_expires_in` (G6). @default false */
  readonly refreshLifetime?: boolean;
  /** What the token answer says for `refresh_token_expires_in`, whatever the session's end (a Bridge that does not hold the 30-day ceiling). */
  readonly reportedLifetimeS?: number;
  /** Whether Bridge lists a hosted sign-in page. @default true */
  readonly hostedPage?: boolean;
}

const hash = (value: string) => createHash('sha256').update(value).digest('base64url');
const token = () => randomBytes(32).toString('base64url');

export async function sessionStandIn(standIn: StandInOptions = {}) {
  let now = () => Date.now();
  const ring: KeyRing = await makeKeyRing();
  const laneKeys: Record<string, LaneKey> = {};
  for (const lane of LANES) laneKeys[lane] = await makeLaneKey(lane);
  const list = fakeRevocationList(laneKeys, APP, () => now(), { list: LIST, jwks: JWKS });
  list.setKeys({ keys: [ring.app.publicJwk, ...Object.values(laneKeys).map((key) => key.publicJwk)] });

  const requests = new Map<string, Request_>();
  const codes = new Map<string, Code>();
  const sessions = new Map<string, Session>();
  const accessTokens = new Map<string, string>();
  const removed = new Set<string>();
  const calls: { path: string; grant?: string; apiKey: string | null; body: Record<string, unknown> }[] = [];
  let down = false;
  let listDown = false;
  const appKeys = new Set([APP_KEY]);
  let stepUpFor: string | null = null;
  let extraPrivileges = 0;

  const metadata = {
    issuer: ISSUER,
    token_endpoint: `${AT}/token`,
    revocation_endpoint: `${AT}/revoke`,
    introspection_endpoint: `${AT}/introspect`,
    jwks_uri: JWKS,
    bridge_app: APP,
    bridge_access_token_audience: AUDIENCE,
    bridge_revocation_lanes: Object.fromEntries(LANES.map((lane) => [lane, `${LIST}/${lane}`])),
    bridge_endpoints: {
      '2': {
        sign_in: `${AT}/sign-in`,
        token: `${AT}/token`,
        revoke: `${AT}/revoke`,
        sign_in_requests: `${AT}/sign-in-requests`,
        sign_out: `${ORIGIN}/v2/identity-access/sign-out`,
        accounts: `${ORIGIN}/v2/accounts`,
        flags: `${ORIGIN}/v2/flags`,
        ...(standIn.hostedPage === false ? {} : { sign_in_page: `${ORIGIN}/sign-in/${APP}/` }),
      },
    },
  };

  const oauth = (status: number, error: string, description = error) => Response.json({ error, error_description: description }, { status });

  async function issue(session: Session): Promise<Record<string, unknown>> {
    const refresh = token();
    session.chain.push({ token: refresh, used: false, retired: false });
    const privileges = [...(session.person.privileges ?? ['billing:manage', 'users:write']), ...Array.from({ length: extraPrivileges }, (_, i) => `privilege-number-${String(i)}:write`)];
    const access = await mint(
      ring.app,
      {
        aid: APP,
        tid: session.workspace,
        mid: `mem-${session.person.id}`,
        role: 'OWNER',
        wst: 'active',
        privileges,
        sid: session.id,
        client_id: APP,
        auth_time: Math.floor(now() / 1000),
        amr: ['pwd'],
        email: session.person.email,
        email_verified: true,
        jti: token(),
      },
      { issuer: ISSUER, audience: AUDIENCE, subject: session.person.id, expiresIn: Math.floor(now() / 1000) + (standIn.accessSeconds ?? 300), issuedAt: Math.floor(now() / 1000) },
    );
    accessTokens.set(access, session.id);
    return {
      access_token: access,
      token_type: 'Bearer',
      expires_in: standIn.accessSeconds ?? 300,
      refresh_token: refresh,
      ...(standIn.reportedLifetimeS !== undefined ? { refresh_token_expires_in: standIn.reportedLifetimeS } : standIn.refreshLifetime ? { refresh_token_expires_in: Math.floor((session.endsAt - now()) / 1000) } : {}),
    };
  }

  async function end(session: Session): Promise<void> {
    if (session.ended) return;
    session.ended = true;
    await list.revoke('identity-access', { kind: 'session', id: session.id });
  }

  /** Bridge's answer to one of the session's calls. */
  async function serve(request: Request): Promise<Response | undefined> {
    const url = new URL(request.url);
    const apiKey = request.headers.get('x-api-key');
    if (apiKey !== null && !appKeys.has(apiKey)) return oauth(401, 'invalid_client', 'The app key is not valid.');
    const byKey = apiKey !== null;
    const body = (await request.clone().json().catch(() => ({}))) as Record<string, unknown>;
    const path = url.pathname;
    const watched = [`${new URL(AT).pathname}/sign-in-requests`, `${new URL(AT).pathname}/token`, `${new URL(AT).pathname}/revoke`, '/v2/identity-access/sign-out'];
    if (!watched.includes(path)) return undefined;
    calls.push({ path, apiKey, body, ...(typeof body['grant_type'] === 'string' ? { grant: body['grant_type'] } : {}) });
    if (down) throw new TypeError('fetch failed');

    if (path.endsWith('/sign-in-requests')) {
      if (body['code_challenge_method'] !== 'S256' || typeof body['code_challenge'] !== 'string' || typeof body['redirect_uri'] !== 'string') return oauth(400, 'invalid_request');
      const id = `req-${token().slice(0, 12)}`;
      requests.set(id, { challenge: body['code_challenge'], redirectUri: body['redirect_uri'], state: String(body['state'] ?? ''), byAppKey: byKey });
      return Response.json({ request: id }, { status: 201 });
    }

    if (path.endsWith('/token')) {
      if (body['grant_type'] === 'authorization_code') {
        const code = codes.get(String(body['code']));
        if (code === undefined || code.used) return oauth(400, 'invalid_grant', 'Unknown or used code.');
        if (code.request.byAppKey && !byKey) return oauth(401, 'invalid_client', 'This code was started with the app key: trade it with the app key.');
        if (body['redirect_uri'] !== code.request.redirectUri) return oauth(400, 'invalid_grant', 'Another redirect_uri.');
        if (typeof body['code_verifier'] !== 'string' || hash(body['code_verifier']) !== code.request.challenge) return oauth(400, 'invalid_grant', 'PKCE does not match.');
        code.used = true;
        const session: Session = { id: `ses-${token().slice(0, 10)}`, person: code.person, byAppKey: code.request.byAppKey, endsAt: now() + Math.min(standIn.absoluteEndMs ?? 30 * 86_400_000, 30 * 86_400_000), workspace: code.person.workspaces[0] as string, ended: false, chain: [] };
        sessions.set(session.id, session);
        return Response.json(await issue(session));
      }
      if (body['grant_type'] === 'refresh_token') {
        const presented = String(body['refresh_token']);
        const session = [...sessions.values()].find((each) => each.chain.some((link) => link.token === presented));
        if (session === undefined) return oauth(400, 'invalid_grant', 'Unknown refresh token.');
        if (session.byAppKey && !byKey) return oauth(401, 'invalid_client', 'This session was started with the app key: renew it with the app key.');
        if (session.ended) return oauth(400, 'invalid_grant', 'The session has ended.');
        if (now() >= session.endsAt) {
          await end(session);
          return oauth(400, 'invalid_grant', 'The session reached its absolute end.');
        }
        const live = session.chain.filter((link) => !link.retired);
        const current = live[live.length - 1];
        const previous = live[live.length - 2];
        if (current !== undefined && current.token === presented && !current.used) {
          current.used = true;
        } else if (previous !== undefined && previous.token === presented && current !== undefined && !current.used) {
          // G2: the reply with `current` was lost, or another renewal raced it; it was never used, so it is retired and a
          // new one issued. The retired token, used later, ends the session: one live chain.
          current.retired = true;
        } else {
          // A token used before, or older than the previous one: a second holder. The session ends.
          await end(session);
          return oauth(400, 'invalid_grant', 'Refresh token reused: the session has ended.');
        }
        const workspace = typeof body['workspace'] === 'string' ? body['workspace'] : session.workspace;
        if (!session.person.workspaces.includes(workspace) || removed.has(`${session.person.id}/${workspace}`)) return Response.json({ error: 'access_denied', error_description: 'Not a member of this workspace.' }, { status: 403 });
        if (stepUpFor === workspace) return Response.json({ error: 'insufficient_user_authentication', error_description: 'Confirm it is you first.' }, { status: 401 });
        session.workspace = workspace;
        return Response.json(await issue(session));
      }
      return oauth(400, 'unsupported_grant_type');
    }

    if (path.endsWith('/revoke')) {
      const presented = String(body['token']);
      const session = [...sessions.values()].find((each) => each.chain.some((link) => link.token === presented));
      if (session !== undefined && session.byAppKey && !byKey) return oauth(401, 'invalid_client', 'Revoke this session with the app key.');
      if (session !== undefined) await end(session);
      return new Response(null, { status: 200 });
    }

    // Sign-out with the access token.
    const bearer = request.headers.get('authorization')?.replace(/^Bearer /, '') ?? '';
    const sessionId = accessTokens.get(bearer);
    const session = sessionId === undefined ? undefined : sessions.get(sessionId);
    if (session === undefined || session.ended) return Response.json({ type: 'urn:bridge:problem:unauthorized', title: 'Unauthorized', status: 401 }, { status: 401 });
    await end(session);
    return new Response(null, { status: 204 });
  }

  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    if (request.url === `${ISSUER}/.well-known/openid-configuration`) return Response.json(metadata);
    if (request.url === `${ORIGIN}/v2/flags/ofrep/v1/evaluate/flags`) {
      if (down) throw new TypeError('fetch failed');
      return Response.json({ flags: [{ key: 'reports', value: true, reason: 'TARGETING_MATCH' }, { key: 'bridge-workspace-paid', value: true, reason: 'STATIC' }] });
    }
    if (request.url === `${ORIGIN}/v2/flags/discoveries`) return new Response(null, { status: 204 });
    const served = await serve(request);
    if (served !== undefined) return served;
    if (listDown) throw new TypeError('fetch failed');
    return list.fetch(input, init);
  }) as typeof fetch;

  return {
    ring,
    list,
    calls,
    sessions,
    /** Calls Bridge's token endpoint as the app server does (for the race tests). */
    async refreshWith(refreshToken: string) {
      const answer = await fetchFn(`${AT}/token`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': APP_KEY }, body: JSON.stringify({ grant_type: 'refresh_token', refresh_token: refreshToken }) });
      return { status: answer.status, body: (await answer.json()) as Record<string, unknown> };
    },
    fetch: fetchFn,
    /** A server on this Bridge, with the session on. */
    server(options: Partial<BridgeServerOptions> = {}) {
      return createBridgeServer({ issuer: ISSUER, fetch: fetchFn, appKey: APP_KEY, revocationUpdates: 'polling', revocationIntervalMs: 20, usageFlushMs: 60_000, session: { secret: SESSION_SECRET }, ...options });
    },
    /** The person finishes the sign-in steps on a request: Bridge sends the browser to the return with a code. */
    approve(requestId: string, person: Person = ALICE): string {
      const request = requests.get(requestId);
      if (request === undefined) throw new Error(`No sign-in request ${requestId}.`);
      const code = `code-${token().slice(0, 16)}`;
      codes.set(code, { request, person, used: false });
      const back = new URL(request.redirectUri);
      back.searchParams.set('code', code);
      back.searchParams.set('state', request.state);
      back.searchParams.set('iss', ISSUER);
      return back.toString();
    },
    request(id: string) {
      return requests.get(id);
    },
    /** Sign out everywhere, "Not you?", an admin ends sessions. */
    async endSession(id: string) {
      const session = sessions.get(id);
      if (session !== undefined) await end(session);
    },
    /** The member is removed from the workspace: Accounts puts the person on its lane. */
    async removeMember(personId: string, workspace: string) {
      removed.add(`${personId}/${workspace}`);
      await list.revoke('accounts', { kind: 'person', id: personId, workspace, before: now() + 1000 });
    },
    setDown(value: boolean) {
      down = value;
    },
    /** A new app key for the app (the old one keeps working until removed). */
    addAppKey(key: string) {
      appKeys.add(key);
    },
    /** The revocation list cannot be read (Bridge unreachable for the list). */
    setListDown(value: boolean) {
      listDown = value;
    },
    stepUp(workspace: string | null) {
      stepUpFor = workspace;
    },
    /** Makes every token from now on carry this many more privileges (the cookie size test). */
    morePrivileges(count: number) {
      extraPrivileges = count;
    },
    setNow(clock: () => number) {
      now = clock;
    },
  };
}

export type SessionStandIn = Awaited<ReturnType<typeof sessionStandIn>>;
