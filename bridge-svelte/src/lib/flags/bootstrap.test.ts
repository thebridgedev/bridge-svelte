// bridge-svelte/flags — bootstrap auto-registration tests (TBP-300).
//
// Covers the Phase 1 / US-13 wiring committed in 26858b1:
//   - createBridgeFlags() returns both authAttributeProvider and
//     billingAttributeProvider on the bundle.
//   - The BridgeFlags instance has both providers auto-registered on its
//     AttributeProviderRegistry under the canonical names 'bridge:auth' /
//     'bridge:billing'.
//   - The tokenStore subscription is the only thing that feeds JWT claims
//     into the AuthAttributeProvider; on token emit, the provider returns
//     user.id / user.role / tenant.id; on logout (null token), the provider
//     returns {}.
//   - bridge.flag() doesn't blow up the eval when providers are present and
//     no flag is cached (the hot eval path goes through collectSync()).
//
// The full Bridge auth stack is intentionally NOT brought up — bridge-instance
// is mocked with a controllable writable tokenStore + stub BridgeAuth, and
// `useBridge()` is mocked at the auth-core boundary so the bootstrap can wire
// the BillingAttributeProvider without spinning up real billing stores.

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { writable, type Writable } from 'svelte/store';

// ── Test fixtures: in-memory tokenStore + stub BridgeAuth ───────────────────

type TokenSet = { accessToken: string | null; refreshToken?: string | null } | null;

function makeJwt(claims: Record<string, unknown>): string {
  // Browser-compatible base64url (no padding). atob lives in Node 18+ and in the
  // bootstrap module's decodeJwtPayload path.
  const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
    .replace(/=+$/, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
  const payload = btoa(JSON.stringify(claims))
    .replace(/=+$/, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
  return `${header}.${payload}.sig`;
}

// ── Mocks ───────────────────────────────────────────────────────────────────

// Mock the bridge-instance module so we don't bring up real BridgeAuth.
// `tokenStore` is a real svelte writable so we can push JWT-shaped values
// during the test; the rest is a safe stub. The store must be created INSIDE
// the hoisted factory: bridge.ts derives from `tokenStore` at module-eval
// time (during import), before any test-body binding would initialize.
// `server` stands in for auth-core's server flag verdicts: null as on today's
// bridge-api, a record as on Bridge 2027; `loaded` holds the `flags:loaded` listeners.
const server = vi.hoisted(() => ({
  verdicts: null as Record<string, { enabled: boolean; reason?: 'plan'; feature?: string }> | null,
  loaded: new Set<() => void>(),
}));
vi.mock('../core/bridge-instance.js', async () => {
  const { writable } = await import('svelte/store');
  return {
    tokenStore: writable(null),
    subscriptionStore: writable({ status: null, plans: null, loading: false, error: null }),
    loadSubscription: async () => {},
    getBridgeAuth: () => ({
      getApiContext: () => ({ appId: 'app-1', accessToken: null }),
      refreshTokens: async () => {},
      usage: { report: () => {} },
      getServerFeatureFlags: () => server.verdicts,
      on: (event: string, cb: () => void) => {
        if (event !== 'flags:loaded') return () => {};
        server.loaded.add(cb);
        return () => server.loaded.delete(cb);
      },
    }),
  };
});

// Mock auth-core's useBridge() so BillingAttributeProvider.bindStores() gets
// the three expected store shapes without bringing up the real billing stack.
// We keep all OTHER auth-core exports real (BridgeFlags, the AttributeProvider
// classes, etc.) — only useBridge() is replaced.
// TBP-810 — every store's subscribe() feeds one shared listener set, so a
// test can emit a billing-store change and watch the flags re-evaluate.
const billingListeners = vi.hoisted(() => new Set<() => void>());
const subscribeBilling = (cb: () => void) => {
  billingListeners.add(cb);
  return () => {
    billingListeners.delete(cb);
  };
};

vi.mock('@nebulr-group/bridge-auth-core', async (importOriginal) => {
  const real = await importOriginal<typeof import('@nebulr-group/bridge-auth-core')>();
  return {
    ...real,
    useBridge: () => ({
      subscription: {
        snapshot: () => ({ state: undefined, loading: false, error: null }),
        attach: () => {},
        subscribe: subscribeBilling,
      },
      quotas: {
        getAll: () => new Map(),
        configure: () => {},
        subscribe: subscribeBilling,
      },
      entitlementsStore: {
        all: () => ({}),
        isHydrated: () => false,
        subscribe: subscribeBilling,
      },
      attachToRealtimeClient: () => {},
      // Phase 5 (TBP-331) — bootstrap registers an event-forwarding handler.
      // Mock the handle() multi-subscriber API with a no-op that returns an
      // unsubscribe so the wiring path doesn't throw.
      handle: () => () => {},
    }),
  };
});

// Best-effort: stub global fetch so the optional hydrateFlagsCache() in
// bootstrap (which fires `void fetch(...)`) doesn't write to a real network.
// Bootstrap swallows the resulting non-ok response, so a 500 is fine.
beforeEach(() => {
  _tokenStore.set(null);
  server.verdicts = null;
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ({ ok: false, status: 500, json: async () => [] }) as any,
    ),
  );
});

// ── Imports under test ──────────────────────────────────────────────────────
// Imported AFTER the mocks above so the bootstrap module picks up the stubs.

import { createBridgeFlags } from './bootstrap.js';
import { AuthAttributeProvider, BillingAttributeProvider } from '@nebulr-group/bridge-auth-core';
import { tokenStore as _mockedTokenStore } from '../core/bridge-instance.js';
import { subscribeToFlagChanges, evaluateFlag, setBridgeFlagsInstance } from './registry.js';
import { prefetchFlagDefinitions, __resetFlagDefinitionsForTests } from '../core/flag-definitions.js';

// The mocked writable, typed for test-side .set() pushes.
const _tokenStore = _mockedTokenStore as unknown as Writable<TokenSet>;

// After the TBP-Live-Channel-Unification hoist, the realtime client lives
// in `core/bridge-runtime.ts` and is owned by `<BridgeBootstrap />`. Tests
// don't start the core runtime so `getBridgeRealtime()` returns undefined
// and flag bootstrap skips the realtime.attach step — exactly the behavior
// we want in unit tests. The `realtime: { enabled: false }` config option
// is gone because realtime opts now belong to the runtime layer, not flags.
function bootstrap() {
  return createBridgeFlags({
    apiBaseUrl: 'http://test',
    apiKey: 'k',
    telemetry: { enabled: false },
    registerGlobal: false,
  });
}

describe('createBridgeFlags — Phase 1 / US-13 auto-registration', () => {
  it('returns both auth + billing attribute providers on the bundle', async () => {
    const bundle = bootstrap();
    try {
      expect(bundle.authAttributeProvider).toBeInstanceOf(AuthAttributeProvider);
      expect(bundle.billingAttributeProvider).toBeInstanceOf(BillingAttributeProvider);
    } finally {
      await bundle.stop();
    }
  });

  it('auto-registers both framework providers AND the dev provider on the BridgeFlags registry', async () => {
    const bundle = bootstrap();
    try {
      const names = bundle.bridge.getAttributeProviderRegistry().names();
      expect(names).toContain('bridge:auth');
      expect(names).toContain('bridge:billing');
      // Phase 5 (TBP-328) — DevAttributeProvider auto-registered last so its
      // keys win on collision with framework providers.
      expect(names).toContain('dev');
      expect(bundle.bridge.getAttributeProviderRegistry().size()).toBe(3);
    } finally {
      await bundle.stop();
    }
  });

  it('tokenStore emit propagates JWT claims through AuthAttributeProvider', async () => {
    const bundle = bootstrap();
    try {
      // Push a token with claims into the mocked tokenStore. Bootstrap's
      // subscribe handler decodes the JWT and stores claims in _currentClaims,
      // which AuthAttributeProvider reads via its getClaims() callback.
      _tokenStore.set({
        accessToken: makeJwt({ sub: 'user-42', role: 'OWNER', tid: 'tenant-7' }),
      });

      const attrs = bundle.authAttributeProvider.provide();
      expect(attrs['user.id']).toBe('user-42');
      expect(attrs['user.role']).toBe('OWNER');
      expect(attrs['tenant.id']).toBe('tenant-7');

      // Identity flows onto the BridgeFlags eval context (set by bootstrap's
      // tokenStore subscribe), even though the JWT-derived attributes do NOT
      // (per Phase 1: those flow via the provider, not via setContext).
      expect(bundle.bridge.getContext().identity).toBe('user-42');
    } finally {
      await bundle.stop();
    }
  });

  it('logout (null token) drops every JWT-derived attribute from the provider', async () => {
    const bundle = bootstrap();
    try {
      // Login first to populate claims.
      _tokenStore.set({
        accessToken: makeJwt({ sub: 'user-42', role: 'OWNER', tid: 'tenant-7' }),
      });
      expect(bundle.authAttributeProvider.provide()).toMatchObject({
        'user.id': 'user-42',
      });

      // Then logout — bootstrap's subscribe handler clears _currentClaims, so
      // the provider's getClaims() returns undefined, so provide() returns {}.
      _tokenStore.set(null);
      expect(bundle.authAttributeProvider.provide()).toEqual({});
      // And identity is cleared from the eval context.
      expect(bundle.bridge.getContext().identity).toBeUndefined();
    } finally {
      await bundle.stop();
    }
  });

  it('bridge.flag() does not throw after bootstrap (registry hot path stays safe)', async () => {
    const bundle = bootstrap();
    try {
      // No cached flag, providers registered — exercises collectSync() merge
      // on the eval path. Should return the dev default cleanly.
      expect(() => bundle.bridge.flag('any', 'x')).not.toThrow();
      expect(bundle.bridge.flag('any', 'x')).toEqual({ passed: false, value: 'x' });

      // Same after a token is loaded (claims now flow through the provider).
      _tokenStore.set({
        accessToken: makeJwt({ sub: 'user-99', role: 'ADMIN' }),
      });
      expect(() => bundle.bridge.flag('any', 'x')).not.toThrow();
      expect(bundle.bridge.flag('any', 'x')).toEqual({ passed: false, value: 'x' });
    } finally {
      await bundle.stop();
    }
  });

  // TBP-810 — billing attributes are read at eval time, so a change to the
  // billing stores must re-evaluate mounted flags, once per burst.
  it('a billing-store change re-evaluates all flags once per burst, and stops after stop()', async () => {
    const bundle = bootstrap();
    const seen: string[] = [];
    const off = subscribeToFlagChanges((key) => seen.push(key));
    try {
      for (const emit of Array.from(billingListeners)) emit();
      for (const emit of Array.from(billingListeners)) emit();
      expect(seen).toEqual([]);
      await Promise.resolve();
      expect(seen).toEqual(['*']);

      await bundle.stop();
      expect(billingListeners.size).toBe(0);
    } finally {
      off();
      await bundle.stop();
    }
  });

  // TBP-810 — the root load reads the definitions before the first render; the
  // flags bundle must use them rather than render fallbacks until its own
  // fetch lands.
  it('uses definitions prefetched by the root load, synchronously, without fetching again', async () => {
    __resetFlagDefinitionsForTests();
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => [{ key: 'gated', state: 'on', valueType: 'boolean', offValue: false, onValue: true }],
    }));
    vi.stubGlobal('fetch', fetchMock);
    await prefetchFlagDefinitions('http://test', 'k');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const bundle = bootstrap();
    try {
      expect(bundle.bridge.flag('gated', false).value).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      await bundle.stop();
      __resetFlagDefinitionsForTests();
    }
  });
});

// Bridge 2027's tokens carry no plan: the server resolves it. A plan rule
// evaluated locally against the token's claims says no to a workspace that has
// the plan, so on Bridge 2027 a flag read takes the server's verdict from the
// signed-in bulk read. Against today's bridge-api nothing changes.
describe('createBridgeFlags — the server decides on Bridge 2027', () => {
  const planFlag = {
    key: 'paid-menus',
    state: 'on-with-rule',
    valueType: 'boolean',
    offValue: false,
    onValue: true,
    rule: {
      branches: [{ conditions: [{ attribute: 'tenant.plan', operator: 'in', values: ['ENTERPRISE'] }], returnValue: true }],
      otherwiseValue: false,
      rolloutPct: 100,
    },
  } as Parameters<import('@nebulr-group/bridge-auth-core').BridgeFlags['hydrate']>[0][number];

  const pv = (r: { passed: boolean; value: unknown }) => ({ passed: r.passed, value: r.value });

  function bootstrapGlobal() {
    const bundle = createBridgeFlags({ apiBaseUrl: 'http://test', apiKey: 'k', telemetry: { enabled: false } });
    bundle.bridge.hydrate([planFlag]);
    return bundle;
  }

  // flagStore, useFlag and <FeatureFlag> all read `evaluateFlag` and re-run on
  // the change bus ('*' re-runs every reader). Their runes need Svelte's client
  // runtime, which this node suite does not load (see index.test.ts).
  it('Bridge 2027: flagStore\'s read follows the server verdict while the token has no plan claim', async () => {
    const bundle = bootstrapGlobal();
    const seen: unknown[] = [];
    const off = subscribeToFlagChanges((key) => seen.push(key));
    try {
      _tokenStore.set({ accessToken: makeJwt({ sub: 'm1', mid: 'm1', tid: 'w1' }) });
      // Before the server read lands: the local answer (no plan in the token).
      expect(pv(evaluateFlag('paid-menus', false))).toEqual({ passed: false, value: false });

      server.verdicts = { 'paid-menus': { enabled: true } };
      seen.length = 0;
      for (const cb of Array.from(server.loaded)) cb();
      expect(seen).toContain('*');
      expect(pv(evaluateFlag('paid-menus', false))).toEqual({ passed: true, value: true });

      // The server's "off", with its reason, wins too.
      server.verdicts = { 'paid-menus': { enabled: false, reason: 'plan', feature: 'paid-menus' } };
      expect(evaluateFlag('paid-menus', false)).toEqual({ passed: false, value: false, reason: 'plan', feature: 'paid-menus' });
    } finally {
      off();
      setBridgeFlagsInstance(undefined);
      await bundle.stop();
      expect(server.loaded.size).toBe(0);
    }
  });

  it('per-call attributes, non-boolean reads and flags the server did not answer stay local', async () => {
    const bundle = bootstrapGlobal();
    try {
      _tokenStore.set({ accessToken: makeJwt({ sub: 'm1', tid: 'w1' }) });
      server.verdicts = { 'paid-menus': { enabled: true }, other: { enabled: true } };
      expect(pv(evaluateFlag('paid-menus', false, { attributes: { 'tenant.plan': 'FREE' } }))).toEqual({ passed: false, value: false });
      expect(pv(evaluateFlag('unknown', false))).toEqual({ passed: false, value: false });
      expect(evaluateFlag('paid-menus', 'x').passed).toBe(false);
    } finally {
      setBridgeFlagsInstance(undefined);
      await bundle.stop();
    }
  });

  it("today's bridge-api (no server verdicts): the local evaluation against the token's claims, unchanged", async () => {
    const bundle = bootstrapGlobal();
    try {
      _tokenStore.set({ accessToken: makeJwt({ sub: 'm1', tid: 'w1' }) });
      expect(pv(evaluateFlag('paid-menus', false))).toEqual({ passed: false, value: false });
      _tokenStore.set({ accessToken: makeJwt({ sub: 'm1', tid: 'w1', plan: 'ENTERPRISE' }) });
      expect(pv(evaluateFlag('paid-menus', false))).toEqual({ passed: true, value: true });
    } finally {
      setBridgeFlagsInstance(undefined);
      await bundle.stop();
    }
  });
});
