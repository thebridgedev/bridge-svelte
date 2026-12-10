/**
 * Bridge core runtime — the realtime + reactive-identity wiring that every
 * Bridge capability (auth, flags, billing, ...) rides on top of.
 *
 * Until TBP-Live-Channel-Unification this lived inside `/flags/bootstrap.ts`,
 * which was misleading: the realtime client, the per-channel auth scoping,
 * the session.snapshot fanout and the billing-family event dispatch are not
 * flag-specific. Hoisting them here lets `<BridgeBootstrap />` mount the
 * runtime once and any capability (flags, billing) attach onto the same
 * RealtimeClient instance.
 *
 * What this module does on `startBridgeRuntime()`:
 *
 *   1. Constructs a single `RealtimeClient` using `appId` + `apiBaseUrl` from
 *      `bridgeConfig.initConfig({...})` (auth's `getConfig()` is the single
 *      source of truth — no separate API base URL config for flags).
 *   2. Calls `useBridge().attachToRealtimeClient(realtime)` so the billing
 *      stores (subscription, quotas, entitlements) react to live pushes.
 *   3. Wires `setOnOpen` / `setOnClose` to mirror connection state into the
 *      reactive `realtimeStatus` store.
 *   4. Wires `setOnSnapshot` to call `applySessionSnapshot(...)` (drives every
 *      `useBridge()` reactive store) and dispatch the snapshot event through
 *      `bridgeEvents`.
 *   5. Wires `setOnUserState` so a server-side claims-change signal forces a
 *      `refreshTokens()` on BridgeAuth — the fresh JWT then flows back through
 *      the tokenStore subscription below.
 *   6. Subscribes to `tokenStore`: identity tracking for the realtime channel
 *      (setAppId/setWorkspaceId/setUserId), explicit reauthorize on
 *      token-only refresh, and re-configuration of the `useBridge().quotas`
 *      HTTP options so quota hydrate requests carry the current access token.
 *   7. Registers the canonical billing-family event handlers via
 *      `useBridge().handle({...})` so `subscription.*` / `payment.*` /
 *      `dunning.*` / `quota.updated` / `entitlements.changed` flow into
 *      `bridgeEvents._dispatch()`.
 *   8. Exposes chainable `onBridgeRealtimeOpen` / `onBridgeRealtimeClose` /
 *      `onBridgeRealtimeSnapshot` subscriber sets so individual capability
 *      bootstrappers (flag attach, etc.) can layer their own behavior without
 *      clobbering the core handlers (`setOn*` on RealtimeClient is single-slot).
 *
 * `startBridgeRuntime()` is idempotent — repeated calls return the existing
 * instance. Call `stopBridgeRuntime()` (e.g. on `<BridgeBootstrap />` destroy)
 * to flush the realtime client and unsubscribe from the token store.
 */
import { PRODUCTION_API_BASE_URL } from '../shared/api-address.js';
import {
  RealtimeClient,
  type FlagChange,
  type QuotaSnapshot,
  type RealtimeClientConfig,
  type RealtimeStatus,
  type SessionSnapshotMessage,
  type UserStateMessage,
  useBridge,
} from '@nebulr-group/bridge-auth-core';

import { getConfig } from '../client/stores/config.store.js';
import { getBridgeAuth, tokenStore } from './bridge-instance.js';
import { wrapFetchWithBridgeAuth } from './bridge-fetch.js';
import {
  applyCatchUpSnapshot,
  applyEntitlementsChanged,
  applySessionSnapshot,
  applySubscriptionPlanChanged,
  type SessionSnapshotData,
} from './snapshot-stores.js';
import { bridgeEvents } from './events.js';
import { billingEventReceived, tokenStaleHandlerOf } from './billing-store.js';
import { _setRealtimeStatus, _setRealtimeStatusDetail } from './realtime-status.js';
import {
  clearPendingAuthorizationChange,
  invalidateRouteGuardCache,
  pendingAuthorizationChange,
  trackAuthorizationChange,
} from '../auth/guard-cache.js';

/**
 * Why the route-guard cache was invalidated (TBP-654): a plan change, an
 * entitlements change, a server-side user state change, or a new access token
 * (sign-in, refresh, sign-out).
 */
export type BridgeAuthorizationChangeReason =
  | 'subscription.plan_changed'
  | 'entitlements.changed'
  | 'user.state_changed'
  | 'token';

let _realtime: RealtimeClient | undefined;
let _unsubscribeAuth: (() => void) | undefined;
let _currentAuthToken: string | undefined;
let _originalFetch: typeof fetch | undefined;

const _onOpenSubs: Set<() => void> = new Set();
const _onCloseSubs: Set<() => void> = new Set();
const _onSnapshotSubs: Set<(msg: SessionSnapshotMessage) => void> = new Set();
// TBP-575 — realtime flag mutations, fanned out so the route guard can
// invalidate its (separate) cache and re-evaluate the current route.
const _onFlagChangeSubs: Set<(change: FlagChange) => void> = new Set();
const _onUserStateSubs: Set<(event: { reason: string }) => void> = new Set();
// TBP-644 — full realtime status (state + reason + whose side + retrying).
const _onStatusSubs: Set<(status: RealtimeStatus) => void> = new Set();
// TBP-654 — anything that can change a route verdict without changing a flag.
const _onAuthorizationChangeSubs: Set<(reason: BridgeAuthorizationChangeReason) => void> = new Set();

// TBP-654 — route guards read auth-core's FeatureFlagService (5-min TTL), and
// a plan-targeted rule's verdict depends on the user's plan and token, not on
// the flag definition. Before this, only a realtime FLAG change cleared that
// cache, so an upgraded user stayed locked out of the page they had just paid
// for until the TTL ran out or they reloaded.
//
// Called exactly once per triggering event, and always BEFORE the event is
// dispatched to app handlers, so a handler that navigates is evaluated
// against fresh state. Invalidation is free (no fetch); the refetch happens at
// the next route evaluation, and the re-check subscribers debounce bursts
// (plan_changed + entitlements.changed + user.state_changed + the token
// refresh they cause all arrive within a second).
function authorizationChanged(reason: BridgeAuthorizationChangeReason): void {
  invalidateRouteGuardCache();
  // A new token IS the refreshed state; every other reason needs one.
  if (reason !== 'token') refreshForAuthorizationChange();
  for (const fn of _onAuthorizationChangeSubs) {
    try { fn(reason); } catch { /* subscriber errors swallowed */ }
  }
}

// TBP-654 (upgrade race) — the page shows a new plan as soon as
// `subscription.plan_changed` patches the store, but the access token that
// carries the new plan only arrives with the next refresh. That refresh used to
// start on `user.state_changed`, which the server publishes AFTER
// `plan_changed` (TBP-660), so a user who clicked into a plan-gated route the
// moment the page said "Pro" was judged on the old token and refused (2 of 6
// stage runs; refresh landed ~300 ms after the click).
//
// So every authorization-affecting event starts the refresh immediately, and
// registers it as the pending authorization change the route guards wait for
// (bounded) before deciding. One refresh per burst: an event that arrives while
// one is in flight joins it — and auth-core's refreshTokens() dedupes as well.
// No loop: the refreshed token only re-runs `authorizationChanged('token')`,
// which never refreshes, and the reconnect it causes is flagged self-induced.
// A signed-out session has no token to refresh and no pending change.
function refreshForAuthorizationChange(): Promise<void> | undefined {
  if (!_currentAuthToken) return undefined;
  const pending = pendingAuthorizationChange();
  if (pending) return pending;
  let auth: ReturnType<typeof getBridgeAuth>;
  try {
    auth = getBridgeAuth();
  } catch {
    return undefined; // BridgeAuth not constructed — nothing to refresh with.
  }
  let refresh: Promise<unknown>;
  try {
    refresh = Promise.resolve(auth.refreshTokens());
  } catch (err) {
    refresh = Promise.reject(err);
  }
  return trackAuthorizationChange(refresh);
}

/**
 * Advanced runtime overrides. Product consumers never pass these; tests,
 * Storybook harnesses, and the demo workspace use them to override the
 * realtime transport (e.g. inject a debug-instrumented WebSocket) or watch
 * `user.state_changed` signals for visualization.
 */
export interface StartBridgeRuntimeOptions {
  /**
   * Pass-through realtime overrides. `apiBaseUrl`, `apiKey`, `appId`, and
   * `getAuthToken` are owned by the runtime and ignored here.
   */
  realtime?: Partial<Omit<RealtimeClientConfig, 'apiBaseUrl' | 'apiKey' | 'appId' | 'getAuthToken'>>;
}

/**
 * Start the Bridge runtime. Idempotent — repeated calls are a no-op. Reads
 * `appId` + `apiBaseUrl` from the auth config store (`bridgeConfig.initConfig`).
 * Must be called AFTER `bridgeConfig.initConfig({...})` runs — typically from
 * `<BridgeBootstrap />`'s onMount.
 */
/**
 * Patch globalThis.fetch so every request to the bridge API automatically
 * gets the current access token injected as Authorization: Bearer, and
 * TOKEN_VERSION_STALE responses are retried with a fresh token.
 *
 * Idempotent — safe to call from both bridgeBootstrap() (load-function context,
 * before any component mounts) and startBridgeRuntime() (onMount). Whichever
 * runs first installs the patch; the second call is a no-op.
 * Restored by stopBridgeRuntime().
 */
export function installBridgeAuthFetch(): void {
  if (_originalFetch) return; // already installed
  if (typeof globalThis === 'undefined' || typeof globalThis.fetch === 'undefined') return;
  const config = getConfig();
  _originalFetch = globalThis.fetch;
  globalThis.fetch = wrapFetchWithBridgeAuth(_originalFetch, config.apiBaseUrl ?? PRODUCTION_API_BASE_URL);
}

export function startBridgeRuntime(options: StartBridgeRuntimeOptions = {}): void {
  if (_realtime) return;

  const config = getConfig();

  installBridgeAuthFetch();

  // `appId` may come from BridgeAuth's API context if available; falls back
  // to the value from `getConfig()`. The auth context one is what gets bound
  // to the per-app channel scope at boot, before any user JWT arrives.
  let _bootstrapAppId: string | undefined = config.appId;
  try {
    _bootstrapAppId = getBridgeAuth().getApiContext().appId ?? config.appId;
  } catch {
    // BridgeAuth singleton not constructed yet — fall through with config.appId.
  }

  _realtime = new RealtimeClient({
    ...(options.realtime ?? {}),
    apiBaseUrl: config.apiBaseUrl ?? PRODUCTION_API_BASE_URL,
    apiKey: config.appId,
    appId: _bootstrapAppId,
    getAuthToken: () => _currentAuthToken,
    // TBP-644 — a refused connection gets ONE session refresh per episode
    // (auth-core enforces the once) and reconnects with the new token instead
    // of parking. A signed-out session has nothing to refresh. Loop safety:
    // the refreshed token lands in the tokenStore subscription below, whose
    // reauthorize() is a no-op while that episode is still connecting, and
    // the reconcile after the reconnect (TBP-700) mints once more and stops
    // there — a token that changes nothing does not replace the socket.
    refreshAuthToken:
      options.realtime?.refreshAuthToken ??
      (async () => {
        if (!_currentAuthToken) return undefined;
        try {
          const tokens = await getBridgeAuth().refreshTokens();
          return tokens?.accessToken ?? undefined;
        } catch {
          return undefined;
        }
      }),
  });

  // TBP-700 — bookkeeping for reconcileUserState() below.
  let _reconciling = 0;
  let _reconcileSawChange = false;
  let _reconcileSwapsInARow = 0;

  // TBP-660 — catch up after ANY reconnect, including the one our own
  // reauthorize() causes. AppSync Events has no replay, so a push published
  // while the socket is being replaced is gone for good — and a plan change
  // publishes exactly then: user.state_changed → token refresh → reauthorize,
  // with subscription.plan_changed still on its way. The server's own repair
  // (a session.snapshot sent on authorize) is published fire-and-forget during
  // authorize, before the new subscription is live, so it can be lost in the
  // same window. setOnOpen fires only once the subscribe is acknowledged:
  // anything published before that is already in the database, so the REST
  // snapshot sees it, and anything published after arrives on the socket.
  //
  // Storm safety: one GET per open. Opens that land while one is in flight
  // coalesce into ONE follow-up — the in-flight answer may predate the newest
  // socket going live, so it cannot stand in for it. The request uses the
  // unwrapped fetch and never refreshes tokens, so it cannot feed the
  // token → reauthorize → open loop described in setOnOpen below.
  const rt = _realtime;
  let _catchUpInFlight = false;
  let _catchUpQueued = false;
  const catchUpSessionSnapshot = async (): Promise<void> => {
    // A stopped (or replaced) runtime must never fetch: its queued follow-up
    // would read the module-level token and fetch of the NEXT session.
    if (_realtime !== rt) return;
    const token = _currentAuthToken;
    const doFetch = _originalFetch ?? globalThis.fetch;
    if (!token || typeof doFetch !== 'function') return;
    let appId = config.appId;
    try {
      appId = getBridgeAuth().getApiContext().appId ?? appId;
    } catch {
      // BridgeAuth not constructed — config.appId it is.
    }
    try {
      const res = await doFetch(`${config.apiBaseUrl ?? PRODUCTION_API_BASE_URL}/session/init`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}`, 'x-app-id': appId ?? '' },
      });
      if (!res.ok) return;
      const data = (await res.json()) as SessionSnapshotData;
      // Stopped, or the session changed while this was in flight: the answer
      // describes a session we no longer have. A new token for the SAME user,
      // workspace and app is not a new session — the reconcile below rotates
      // the token on every open, concurrently with this read (TBP-700).
      if (_realtime !== rt || !sameSession(token, _currentAuthToken)) return;
      const { planChanged, entitlementsChanged, initial } = applyCatchUpSnapshot(data);
      if (entitlementsChanged && data?.tenant?.entitlements) {
        // Keep auth-core's copy (what flag targeting reads) in step too.
        try { useBridge().entitlementsStore?.applyEntitlementsChanged(data.tenant.entitlements); } catch { /* defensive */ }
      }
      // TBP-654 — a recovered change must reach the route guard exactly like
      // the push it replaces would have. Nothing changed → nothing to redo.
      //
      // TBP-700 — and filling empty stores for the first time recovers no
      // change: nothing was decided against a plan this page never knew. It
      // used to count as a plan change, which refreshed the token and swapped
      // the socket right after every first connect — the window a role change
      // was lost in on stage. The access token is reconciled below instead.
      if (initial) return;
      if (planChanged) authorizationChanged('subscription.plan_changed');
      else if (entitlementsChanged) authorizationChanged('entitlements.changed');
    } catch {
      // Best-effort: the next reconnect or push repairs it.
    }
  };
  // `GET /usage/quota/:metric` — the same body auth-core's own lazy hydrate
  // reads, and the same shape `applyInitialSnapshot` takes. `policy` and the
  // TBP-275 overage fields are optional because an older bridge-api omits them.
  type QuotaCatchUpBody =
    | (Omit<QuotaSnapshot, 'percent_used' | 'policy' | 'label'> & {
        policy?: 'hard' | 'metered';
      })
    | null;

  // TBP-686 — the same repair, for the one live payload the session snapshot
  // does not carry: `quota.updated`.
  //
  // `GET /session/init` has no quota slice (nothing in bridge-api's
  // session-snapshot types mentions it), and auth-core's QuotaStore fills
  // itself from exactly two places: a one-shot lazy `GET /usage/quota/:metric`
  // on the FIRST read of a metric, and live `quota.updated` pushes. It never
  // re-reads — `ensureHydrated()` returns the cached snapshot on every
  // subsequent call. So a push lost across a socket swap leaves `used` frozen
  // at whatever it was when the metric was first read, for the rest of the
  // session, with no error anywhere: the ingest returns 201, the server
  // computes correctly and AppSync accepts the publish.
  //
  // That is what `metered-display` and `metered-plan-switch` hit on stage: a
  // token refresh reauthorized mid-test, and the server published `used`
  // 5-160ms before the replacement subscription was acknowledged.
  //
  // The ordering guarantee is the one stated above for the session snapshot,
  // and it is what makes this deterministic rather than lucky: setOnOpen fires
  // from markOpen(), which AppSync's `subscribe_success` drives — so anything
  // published before this point is already durable and the REST read sees it,
  // and anything published after arrives on the live socket.
  //
  // Scope: only metrics the store has already hydrated. A page that never
  // asked about a metric has nothing stale to repair, so this costs one GET
  // per watched metric per open and nothing at all for apps that do not use
  // quotas.
  const catchUpQuotaSnapshots = async (): Promise<void> => {
    if (_realtime !== rt) return;
    const token = _currentAuthToken;
    const doFetch = _originalFetch ?? globalThis.fetch;
    if (!token || typeof doFetch !== 'function') return;

    // One try over BOTH the lookup and the read: `requestCatchUp` fires this
    // without a `.catch()`, so anything thrown out here becomes an unhandled
    // rejection in the host app rather than a swallowed best-effort repair.
    let quotas: ReturnType<typeof useBridge>['quotas'] | undefined;
    let metrics: string[] = [];
    try {
      quotas = useBridge().quotas;
      metrics = [...quotas.getAll().keys()];
    } catch {
      return; // useBridge() not constructed, or no quota surface — nothing to repair.
    }
    if (metrics.length === 0) return;

    let appId = config.appId;
    try {
      appId = getBridgeAuth().getApiContext().appId ?? appId;
    } catch {
      // BridgeAuth not constructed — config.appId it is.
    }
    const base = (config.apiBaseUrl ?? PRODUCTION_API_BASE_URL).replace(/\/+$/, '');

    await Promise.all(
      metrics.map(async (metric) => {
        // The value this repair is replacing. If a live push lands while the
        // GET is in flight, the push is NEWER than the answer coming back and
        // must win — otherwise the repair itself would reintroduce a stale
        // `used`, which is the very bug it exists to fix.
        const before = quotas!.getAll().get(metric);
        try {
          const res = await doFetch(`${base}/usage/quota/${encodeURIComponent(metric)}`, {
            method: 'GET',
            headers: { Authorization: `Bearer ${token}`, 'x-app-id': appId ?? '' },
          });
          if (!res.ok) return;
          const data = (await res.json()) as QuotaCatchUpBody;
          // Stopped, or the session changed while this was in flight: the
          // answer describes a workspace we no longer have.
          if (_realtime !== rt || !sameSession(token, _currentAuthToken)) return;
          if (quotas!.getAll().get(metric) !== before) return; // a push won the race
          // `null` is a real answer — "no quota configured for this metric" —
          // and applyInitialSnapshot drops the cached entry for it.
          quotas!.applyInitialSnapshot(metric, data ?? null);
        } catch {
          // Best-effort, per metric: one failure must not skip the others.
        }
      }),
    );
  };

  // TBP-700 — the same repair for the user's own state: role, privileges,
  // anything that bumps the server's tokenVersion and publishes
  // `user.state_changed`. That push is lost exactly like the others when it
  // is published while the socket is being replaced, and before this nothing
  // recovered it: the session snapshot's `user` is read from the token being
  // presented, and a reconnect our own reauthorize() caused skipped the token
  // refresh (the TBP-644 loop guard). On stage a role change landed in that
  // window in 4 of 4 runs once the first connect started swapping its socket
  // (TBP-686), and the user kept the old role until a reload.
  //
  // The server's current tokenVersion and claims are only available by
  // minting: the refresh endpoint reads them from the database, uncached. So
  // every connect and reconnect ends with ONE refresh, and the token that
  // comes back is compared with the one we had:
  //   - same authority (only iat/exp/jti moved): nothing was missed, and the
  //     socket that was just subscribed stays — no swap, so no loop;
  //   - anything else (tv, role, plan…): that IS the missed change. It is
  //     handled like the push would have been — the route guard re-checks and
  //     the socket is re-authorized with the new token — and the reconnect
  //     reconciles again, which then finds nothing new.
  //
  // `fresh: true` (auth-core, TBP-700) keeps this from joining a
  // refresh that started before the channels were live, whose token could
  // predate the very change we are looking for. An older auth-core ignores
  // the option and joins it — best effort, as before.
  const reconcileUserState = async (): Promise<void> => {
    if (_realtime !== rt || !_currentAuthToken) return; // signed out: no user state
    let auth: ReturnType<typeof getBridgeAuth>;
    try {
      auth = getBridgeAuth();
    } catch {
      return; // BridgeAuth not constructed — nothing to refresh with.
    }
    _reconciling += 1;
    _reconcileSawChange = false;
    try {
      const refresh = auth.refreshTokens as (options?: { fresh?: boolean }) => Promise<unknown>;
      await refresh.call(auth, { fresh: true });
    } catch {
      // Best-effort: the TOKEN_VERSION_STALE retry in bridgeAuthFetch and the
      // next reconnect are the fallbacks.
    } finally {
      _reconciling -= 1;
      if (!_reconcileSawChange) _reconcileSwapsInARow = 0;
    }
  };

  const requestCatchUp = (): void => {
    if (!_currentAuthToken) return; // signed out: no tenant or user scope to fetch
    if (_catchUpInFlight) {
      _catchUpQueued = true;
      return;
    }
    _catchUpInFlight = true;
    // Every repair rides the one in-flight/queued gate, so an open storm still
    // costs one round of requests, and none can starve the others.
    void Promise.all([catchUpSessionSnapshot(), catchUpQuotaSnapshots(), reconcileUserState()]).catch(() => {
      // Both halves are already best-effort internally; this is the backstop
      // that keeps a repair failure from surfacing as an unhandled rejection
      // in the consuming app. `.finally` below still drains the queue.
    }).finally(() => {
      _catchUpInFlight = false;
      if (_catchUpQueued) {
        _catchUpQueued = false;
        requestCatchUp();
      }
    });
  };

  // TBP-700 — when to catch up. Everything above only works if it reads the
  // server AFTER every channel is live: anything published before that is
  // already in the database and the read sees it, anything after arrives on
  // the socket. `open` fires on the FIRST accepted subscription, with the user
  // channel possibly still pending, so an auth-core that can say "all
  // subscribed" is asked; an older one falls back to `open`.
  //
  // One trigger for the initial connect, a genuine reconnect and the one our
  // own reauthorize() causes alike: losing pushes is a property of the socket
  // swap, whoever caused it (TBP-660), and the first connect is where the
  // snapshot push always loses its race (TBP-686). `requestCatchUp` returns
  // early when signed out and coalesces concurrent calls.
  const realtimeWithSubscribed = _realtime as RealtimeClient & {
    setOnSubscribed?: (hook: () => void) => void;
  };
  const catchUpOnSubscribed = typeof realtimeWithSubscribed.setOnSubscribed === 'function';
  if (catchUpOnSubscribed) realtimeWithSubscribed.setOnSubscribed!(() => requestCatchUp());

  _realtime.setOnOpen(() => {
    _setRealtimeStatus('open');
    // No token refresh here any more (TBP-700): the reconcile in
    // requestCatchUp mints on EVERY open, the self-induced ones included, and
    // cannot loop — see reconcileUserState.
    if (!catchUpOnSubscribed) requestCatchUp();
    for (const fn of _onOpenSubs) {
      try { fn(); } catch { /* subscriber errors swallowed */ }
    }
  });

  _realtime.setOnClose(() => {
    _setRealtimeStatus('closed');
    for (const fn of _onCloseSubs) {
      try { fn(); } catch { /* subscriber errors swallowed */ }
    }
  });

  // TBP-575 — connected, handshaken, and subscribed to nothing. Distinct from
  // 'closed': the socket is alive, so no reconnect is coming, but nothing will
  // ever arrive on it. Surfacing this is the whole point — this state used to
  // report as 'open'.
  // Guarded: bridge-svelte and auth-core version independently, so a consumer
  // can resolve an older auth-core that has no such hook. An unguarded call
  // would crash bootstrap — a worse failure than the missing signal.
  _realtime.setOnDegraded?.(() => {
    _setRealtimeStatus('degraded');
  });

  // TBP-644 — the full status: why the connection is not working, whose side
  // the fault is on, and whether it is still retrying. Guarded for the same
  // reason as setOnDegraded (an older auth-core has no such hook; the
  // open/close/degraded mirrors above keep `realtimeStatus` working there).
  _realtime.setOnStatusChange?.((status) => {
    _setRealtimeStatusDetail(status);
    for (const fn of _onStatusSubs) {
      try { fn(status); } catch { /* subscriber errors swallowed */ }
    }
  });

  // TBP-575 — a flag changed on the wire. Two caches need to hear about it and
  // only one of them was ever told:
  //   - BridgeFlags (FF 2.0)      — driven by realtime already, via attach()
  //   - FeatureFlagService        — what ROUTE GUARDS read, 5-min TTL, deaf
  // Invalidating here is what makes a route flag take effect on the next
  // navigation instead of up to five minutes later.
  _realtime.setOnFlagChange?.((change) => {
    invalidateRouteGuardCache();
    for (const fn of _onFlagChangeSubs) {
      try { fn(change); } catch { /* subscriber errors swallowed */ }
    }
  });

  _realtime.setOnSnapshot((msg) => {
    try { applySessionSnapshot(msg.data); } catch { /* store updates shouldn't throw, defensive */ }
    bridgeEvents._dispatch(msg);
    for (const fn of _onSnapshotSubs) {
      try { fn(msg); } catch { /* subscriber errors swallowed */ }
    }
  });

  // user.state_changed → JWT refresh. The fresh tokens flow back through the
  // tokenStore subscription below and re-bind channel scopes / re-eval flags.
  _realtime.setOnUserState(async (msg: UserStateMessage) => {
    // TBP-654 — role/attribute changes can flip a route verdict. This starts
    // the token refresh (or joins the one a preceding plan_changed started).
    authorizationChanged('user.state_changed');
    for (const fn of _onUserStateSubs) {
      try { fn({ reason: msg.reason }); } catch { /* subscriber errors swallowed */ }
    }
    // Never rejects; a failed refresh is picked up by the next scheduled one.
    await pendingAuthorizationChange();
    // The refresh this joined may have been minted BEFORE the server bumped
    // the token version this message announces: a plan_changed that arrived
    // first started it, and the server bumps after publishing plan_changed.
    // Such a token carries the new plan but is `TOKEN_VERSION_STALE` for every
    // version-checked endpoint. One follow-up refresh, only when the token we
    // ended up with is behind the announced version — so it cannot loop, and
    // an older server that sends no version keeps the single refresh.
    const announced = (msg as { tokenVersion?: unknown }).tokenVersion;
    if (typeof announced === 'number') {
      const tv = decodeJwtPayload(_currentAuthToken ?? '')?.tv;
      if (typeof tv === 'number' && tv < announced) {
        await refreshForAuthorizationChange();
      }
    }
  });

  // Billing 2.0 US-11 — bind the billing stores to this realtime client so
  // subscription / quotas / entitlements react to live pushes.
  useBridge().attachToRealtimeClient(_realtime);

  // Phase 5 (TBP-331) + TBP-360 — billing-family events flow through the
  // unified bridge events surface via `useBridge().handle({...})`.
  //
  // TBP-644 — the two pushes that carry the complete new value also move the
  // `bridge.tenant.*` stores, which were otherwise written only by
  // `session.snapshot`. A plan change never re-sends a snapshot, so without
  // this an upgraded app kept rendering the old plan until a reload. The store
  // is patched BEFORE dispatch so a `bridge.events` handler that reads
  // `bridge.tenant.subscription` already sees the new plan.
  useBridge().handle({
    'subscription.plan_changed': (msg) => {
      try { applySubscriptionPlanChanged(msg); } catch { /* store updates shouldn't throw, defensive */ }
      authorizationChanged('subscription.plan_changed');
      billingChanged(msg.kind);
      bridgeEvents._dispatch(msg);
    },
    'payment.failed': (msg) => { billingChanged(msg.kind); bridgeEvents._dispatch(msg); },
    'payment.succeeded': (msg) => { billingChanged(msg.kind); bridgeEvents._dispatch(msg); },
    'subscription.created': (msg) => { billingChanged(msg.kind); bridgeEvents._dispatch(msg); },
    'subscription.updated': (msg) => { billingChanged(msg.kind); bridgeEvents._dispatch(msg); },
    'subscription.canceled': (msg) => { billingChanged(msg.kind); bridgeEvents._dispatch(msg); },
    'subscription.reactivated': (msg) => { billingChanged(msg.kind); bridgeEvents._dispatch(msg); },
    'subscription.trial_started': (msg) => { billingChanged(msg.kind); bridgeEvents._dispatch(msg); },
    'subscription.trial_ending_soon': (msg) => bridgeEvents._dispatch(msg),
    'subscription.trial_converted': (msg) => { billingChanged(msg.kind); bridgeEvents._dispatch(msg); },
    'subscription.trial_expired': (msg) => { billingChanged(msg.kind); bridgeEvents._dispatch(msg); },
    'dunning.entered': (msg) => bridgeEvents._dispatch(msg),
    'dunning.retry_scheduled': (msg) => bridgeEvents._dispatch(msg),
    'dunning.recovered': (msg) => { billingChanged(msg.kind); bridgeEvents._dispatch(msg); },
    'dunning.exhausted': (msg) => { billingChanged(msg.kind); bridgeEvents._dispatch(msg); },
    'quota.updated': (msg) => bridgeEvents._dispatch(msg),
    'entitlements.changed': (msg) => {
      // Only the payload-carrying variant has a map; the signal-only one is a no-op here.
      try { applyEntitlementsChanged(msg as { entitlements?: unknown }); } catch { /* defensive */ }
      authorizationChanged('entitlements.changed');
      bridgeEvents._dispatch(msg);
    },
  });

  // Token store subscription — owns realtime channel scoping + quotas HTTP
  // options + reauthorize on token-only refresh. Capability-specific subs
  // (e.g. flag eval context) are layered on top by their own bootstrappers.
  const apiBaseUrl = config.apiBaseUrl ?? PRODUCTION_API_BASE_URL;

  // TBP-644 — the realtime connection must be re-authorized whenever the
  // token VALUE changes: rotation (A → B), but also first sign-in
  // (none → A) and sign-out (A → none). Keying this on rotation only meant a
  // session that signed in after page load kept the anonymous connection —
  // or stayed parked after a refusal — until something else reconnected it.
  const reauthorizeForTokenChange = () => {
    void _realtime!.reauthorize();
  };
  // `subscribe` emits the current value synchronously, before `start()` below.
  // That first emission is not a change: start() connects with it anyway.
  let _tokenSubscriptionLive = false;
  _unsubscribeAuth = tokenStore.subscribe((tokens) => {
    const prevAuthToken = _currentAuthToken;
    _currentAuthToken = tokens?.accessToken ?? undefined;
    let tokenChanged = _tokenSubscriptionLive && prevAuthToken !== _currentAuthToken;
    let reauthorize = tokenChanged;

    // TBP-700 — the token minted by the post-(re)connect reconcile.
    if (tokenChanged && _reconciling > 0) {
      if (_realtime!.getState?.() === 'open' && sameAuthorization(prevAuthToken, _currentAuthToken)) {
        // Only its timing moved: nothing was missed, every verdict taken with
        // the old token stands, and the socket that was just subscribed has
        // exactly this authority. Replacing it would open the very window
        // this repair exists for — and loop.
        tokenChanged = false;
        reauthorize = false;
      } else {
        // The server moved on while we were not listening: the lost
        // `user.state_changed`, recovered. Re-authorize like the push would
        // have — bounded, so a claim that differs on every mint cannot turn
        // this into a reconnect loop.
        _reconcileSawChange = true;
        if (_reconcileSwapsInARow >= MAX_RECONCILE_SWAPS) reauthorize = false;
        else _reconcileSwapsInARow += 1;
      }
    }

    // TBP-654 + TBP-653 — a new token (sign-in, refresh after a plan change,
    // sign-out) invalidates every verdict taken with the old one, and the
    // current route is re-evaluated: a signed-out session on a protected page
    // goes to login instead of inheriting the signed-in decision.
    if (tokenChanged) authorizationChanged('token');

    // Quota store hydrate requests carry the current access token; configure
    // here so post-login state is picked up. Best-effort: a missing
    // BridgeAuth means SDK isn't fully initialized yet — skip.
    try {
      const auth = getBridgeAuth();
      useBridge().quotas.configure({
        apiBaseUrl,
        appId: auth.getApiContext().appId,
        accessToken: tokens?.accessToken ?? null,
        // TBP-762 — a quota read right after a checkout renews the sign-in and retries.
        onTokenStale: tokenStaleHandlerOf(auth),
      });
    } catch {
      // No BridgeAuth yet — quota hydration falls back to live pushes only.
    }

    if (!tokens?.accessToken) {
      // Logout — drop user + workspace channel scopes. The app channel keeps
      // its anonymous app-id auth.
      _realtime!.setUserId(undefined);
      _realtime!.setWorkspaceId(undefined);
      // Reconnect as the signed-out session now, rather than riding the old
      // user's socket until something else drops it.
      if (tokenChanged) reauthorizeForTokenChange();
      return;
    }

    const claims = decodeJwtPayload(tokens.accessToken);
    if (claims) {
      // Wire all three SDK channel scopes from the JWT. `aid` → app, `tid` →
      // workspace, `sub` → user. Each setter is idempotent; only changes
      // trigger a reconnect.
      _realtime!.setAppId(typeof claims.aid === 'string' ? claims.aid : undefined);
      _realtime!.setWorkspaceId(typeof claims.tid === 'string' ? claims.tid : undefined);
      _realtime!.setUserId(typeof claims.sub === 'string' ? claims.sub : undefined);
    }

    // setUserId is a no-op when the user is unchanged (token-only refresh),
    // and a setter-driven reconnect waits out a backoff and cannot lift a
    // parked refusal — so reauthorize explicitly on every value change.
    if (reauthorize) reauthorizeForTokenChange();
  });
  _tokenSubscriptionLive = true;

  // Best-effort start. RealtimeClient gracefully no-ops if the workspace's
  // `/realtime/config` returns `kind: 'noop'`.
  void _realtime.start();
}

/**
 * Stop the runtime. Idempotent — safe to call without a prior start. Flushes
 * the realtime client and unsubscribes from the token store. Subscriber sets
 * are NOT cleared so re-start picks up existing capability extensions.
 */
export async function stopBridgeRuntime(): Promise<void> {
  if (_unsubscribeAuth) {
    _unsubscribeAuth();
    _unsubscribeAuth = undefined;
  }
  if (_realtime) {
    try { await _realtime.stop(); } catch { /* already stopped, ignore */ }
    _realtime = undefined;
  }
  _currentAuthToken = undefined;
  if (_originalFetch) {
    globalThis.fetch = _originalFetch;
    _originalFetch = undefined;
  }
}

/**
 * Get the shared RealtimeClient. Returns `undefined` if `startBridgeRuntime()`
 * hasn't run yet. Used by capability bootstrappers (e.g. flag attach) to
 * register their own bridge/cache against the same channel.
 */
export function getBridgeRealtime(): RealtimeClient | undefined {
  return _realtime;
}

/**
 * Get the current access token cached for the realtime client's
 * `getAuthToken` closure. Capability bootstrappers may need it for their own
 * auth-sensitive operations (e.g. flag hydrate). Returns `undefined` when
 * the user is logged out.
 */
export function getCurrentAuthToken(): string | undefined {
  return _currentAuthToken;
}

/** Subscribe to realtime `open` events. Returns an unsubscribe fn. */
export function onBridgeRealtimeOpen(handler: () => void): () => void {
  _onOpenSubs.add(handler);
  return () => _onOpenSubs.delete(handler);
}

/** Subscribe to realtime `close` events. Returns an unsubscribe fn. */
export function onBridgeRealtimeClose(handler: () => void): () => void {
  _onCloseSubs.add(handler);
  return () => _onCloseSubs.delete(handler);
}

/**
 * Subscribe to realtime flag mutations (TBP-575). Returns an unsubscribe fn.
 *
 * The route-guard cache is already invalidated before subscribers run, so a
 * handler that re-evaluates a route will read fresh values.
 */
export function onBridgeFlagChange(handler: (change: FlagChange) => void): () => void {
  _onFlagChangeSubs.add(handler);
  return () => _onFlagChangeSubs.delete(handler);
}

/** Subscribe to `session.snapshot` messages. Returns an unsubscribe fn. */
export function onBridgeRealtimeSnapshot(
  handler: (msg: SessionSnapshotMessage) => void,
): () => void {
  _onSnapshotSubs.add(handler);
  return () => _onSnapshotSubs.delete(handler);
}

/**
 * Subscribe to realtime status changes (TBP-644): state, the machine-readable
 * reason, whose side a fault is on (`app` / `config` / `bridge` / `network`),
 * whether the client is still retrying, a docs link and a support ref.
 * Fires on every change, not with the current value — read
 * `realtimeStatusDetail` for that. Returns an unsubscribe fn.
 */
export function onBridgeRealtimeStatus(handler: (status: RealtimeStatus) => void): () => void {
  _onStatusSubs.add(handler);
  return () => _onStatusSubs.delete(handler);
}

/**
 * Subscribe to changes that can alter a route guard's verdict without a flag
 * changing (TBP-654): plan change, entitlements change, user state change, new
 * access token. The route-guard cache is already invalidated when subscribers
 * run. Returns an unsubscribe fn.
 */
export function onBridgeAuthorizationChange(
  handler: (reason: BridgeAuthorizationChangeReason) => void,
): () => void {
  _onAuthorizationChangeSubs.add(handler);
  return () => _onAuthorizationChangeSubs.delete(handler);
}

/**
 * Subscribe to server-side `user.state_changed` signals (fired before the
 * runtime triggers a token refresh). Useful for debug overlays + tests.
 */
export function onBridgeRealtimeUserState(
  handler: (event: { reason: string }) => void,
): () => void {
  _onUserStateSubs.add(handler);
  return () => _onUserStateSubs.delete(handler);
}

/**
 * Test-only — reset module-level state. Use between unit tests to avoid
 * cross-test bleed in the realtime client + subscriber sets.
 */
export function __resetBridgeRuntime(): void {
  _onOpenSubs.clear();
  _onCloseSubs.clear();
  _onSnapshotSubs.clear();
  _onFlagChangeSubs.clear();
  _onUserStateSubs.clear();
  _onStatusSubs.clear();
  _onAuthorizationChangeSubs.clear();
  clearPendingAuthorizationChange();
  _currentAuthToken = undefined;
  if (_unsubscribeAuth) {
    _unsubscribeAuth();
    _unsubscribeAuth = undefined;
  }
  _realtime = undefined;
}

// ── helpers ─────────────────────────────────────────────────────────────────

/**
 * TBP-762 — a live billing event re-reads the plan list, the current plan and
 * the billing state (core/billing-store.ts owns the rule). Never throws.
 */
function billingChanged(kind: string): void {
  try {
    billingEventReceived(kind);
  } catch {
    /* billing store unavailable (tests, SSR) — the live patch still applied */
  }
}

/**
 * TBP-700 — how many reconcile-driven socket replacements may follow one
 * another before the reconcile stops replacing the socket (it still adopts the
 * token). A genuine missed change costs one; a second is a change published
 * during that swap. More than a few in a row means a claim differs on every
 * mint, and replacing the socket forever would be the TBP-644 loop again.
 */
const MAX_RECONCILE_SWAPS = 3;

/** Claims that differ on every mint without meaning anything changed. */
const PER_MINT_CLAIMS = new Set(['iat', 'exp', 'nbf', 'jti', 'auth_time']);

/** Same user, workspace and app — the scope a catch-up read belongs to. */
function sameSession(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  const ca = decodeJwtPayload(a);
  const cb = decodeJwtPayload(b);
  if (!ca || !cb) return false;
  return ca.sub === cb.sub && ca.tid === cb.tid && ca.aid === cb.aid;
}

/**
 * TBP-700 — two tokens carry the same authority: every claim is equal except
 * the per-mint ones. Unreadable tokens are never the same.
 */
function sameAuthorization(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) return false;
  const ca = decodeJwtPayload(a);
  const cb = decodeJwtPayload(b);
  if (!ca || !cb) return false;
  const keys = new Set([...Object.keys(ca), ...Object.keys(cb)]);
  for (const k of keys) {
    if (PER_MINT_CLAIMS.has(k)) continue;
    if (JSON.stringify(ca[k]) !== JSON.stringify(cb[k])) return false;
  }
  return true;
}

/** Decode a JWT payload without signature verification (client context only). */
function decodeJwtPayload(token: string): Record<string, unknown> | null {
  try {
    const part = token.split('.')[1];
    if (!part) return null;
    const json = atob(part.replace(/-/g, '+').replace(/_/g, '/'));
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
}
