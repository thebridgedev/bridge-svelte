// src/lib/bridge/bootstrap.ts

import { PRODUCTION_API_BASE_URL } from '../shared/api-address.js';
import { error, redirect, isRedirect } from '@sveltejs/kit';
import { openFeatureUpgrade } from '../core/feature-upgrade.js';
import { get } from 'svelte/store';
import type { RouteGuardConfig } from '../auth/route-guard.js';
import { createRouteGuard } from '../auth/route-guard.js';
import { dropFlagCache, guardCacheGeneration } from '../auth/guard-cache.js';
import {
  getBridgeAuth,
  bridgeReadyStore,
  markReady,
  waitForBridge as _waitForBridge,
} from '../core/bridge-instance.js';
import { installBridgeAuthFetch } from '../core/bridge-runtime.js';
import { refreshBilling, tokenStaleHandlerOf } from '../core/billing-store.js';
import { markCheckoutComplete } from './checkout-result.js';
import { prefetchFlagDefinitions } from '../core/flag-definitions.js';
import {
  useBridge,
  sanitizeReturnTo,
  stashReturnTo,
  takeReturnTo,
  withReturnTo,
} from '@nebulr-group/bridge-auth-core';
import { logger } from '../shared/logger.js';
import type { BridgeConfig } from '../shared/types/config.js';
import { bridgeConfig, getConfig, getRouteGuardConfig } from './stores/config.store.js';
import { resolveBridgeConfig } from './resolve-config.js';
import { BRIDGE_AUTH_ROUTE_PARAM, isBridgeAuthRouteId, parseBridgeAuthRoute } from './auth-routes.js';
import {
  appUsesBilling,
  billingRoutes,
  isPaywallExempt,
  parseBridgeBillingRoute,
  resolveBillingRoutes,
} from './billing-routes.js';

// TBP-653 — `bridgeBootstrap` used to short-circuit on every call after the
// first completed one, and the route guard lived below that return. SvelteKit
// re-runs the root layout load for every navigation (it reads `url`), so the
// load-level guard was evaluated exactly once per page load: a `load` that
// redirected from a public entry URL into a protected one during the first
// navigation — before <BridgeBootstrap>'s beforeNavigate guard has mounted —
// was checked by nobody.
//
// The expensive work (config, fetch patch, token refresh, billing mount, flag
// warm-up) is still once per page load, memoised below. The route guard runs
// on EVERY call; there is no state in which skipping it is correct.
let _configured = false;
let _initialisation: Promise<{ flagsReady: Promise<void> }> | null = null;
let _resolveConfigured: (() => void) | null = null;
const _configuredPromise = new Promise<void>((resolve) => {
  _resolveConfigured = resolve;
});

// How long `assertAuthorized` waits for `bridgeBootstrap` to configure the SDK.
// Child loads can start before the root layout load has run; this only has to
// cover that ordering, not a missing bootstrap.
const CONFIGURE_TIMEOUT_MS = 10_000;

/**
 * Options for `bridgeBootstrap()`: any `BridgeConfig` field plus the route
 * rules. Every field is optional.
 *
 * Precedence: an option you pass explicitly wins over the environment
 * (`VITE_BRIDGE_APP_ID`, `VITE_BRIDGE_API_BASE_URL`, `VITE_BRIDGE_HOSTED_URL`,
 * `VITE_BRIDGE_DEBUG`), and the environment wins over the built-in default.
 */
export type BridgeBootstrapOptions = Partial<BridgeConfig> & Partial<RouteGuardConfig>;

/** What the `load` returned by `bridgeBootstrap()` hands to your layout. */
export interface BridgeBootstrapData {
  /** The effective config, after options, environment and defaults. */
  config: BridgeConfig;
  /** The route rules Bridge is enforcing. */
  routeConfig: RouteGuardConfig;
}

/** The SvelteKit `load` function `bridgeBootstrap()` returns. */
export type BridgeBootstrapLoad = (event: {
  url: URL;
  fetch: typeof globalThis.fetch;
  /** Route params — read to 404 an unknown `[...bridge]` page (TBP-696, TBP-702). */
  params?: Record<string, string>;
  /** The matched route — only its id is read. */
  route?: { id: string | null };
}) => Promise<BridgeBootstrapData>;

/**
 * Start Bridge from your root layout. Returns the layout's `load` function.
 *
 * The app id and addresses come from `VITE_BRIDGE_APP_ID` (and
 * `VITE_BRIDGE_API_BASE_URL` for a stage or local app); anything passed here
 * wins over the environment. With no app id anywhere it throws rather than
 * guessing.
 *
 * @example
 * // src/routes/+layout.ts
 * import { bridgeBootstrap } from '@nebulr-group/bridge-svelte';
 * export const ssr = false;
 * export const load = bridgeBootstrap({ rules: [{ match: '/', public: true }] });
 */
export function bridgeBootstrap(options?: BridgeBootstrapOptions): BridgeBootstrapLoad;
/**
 * @deprecated Use `export const load = bridgeBootstrap({ rules })` — it reads
 * the app id and addresses from the `VITE_BRIDGE_*` variables. This positional
 * form keeps working unchanged and reads no environment.
 */
export function bridgeBootstrap(
  url: URL,
  config: BridgeConfig | string,
  routeConfig?: RouteGuardConfig,
  kitFetch?: typeof globalThis.fetch
): Promise<{ flagsReady: Promise<void> }>;
export function bridgeBootstrap(
  urlOrOptions?: URL | BridgeBootstrapOptions,
  config?: BridgeConfig | string,
  routeConfig?: RouteGuardConfig,
  kitFetch?: typeof globalThis.fetch
): BridgeBootstrapLoad | Promise<{ flagsReady: Promise<void> }> {
  if (urlOrOptions instanceof URL) {
    if (config === undefined) {
      throw new Error('[bridge] bridgeBootstrap(url, config) was called without a config.');
    }
    return runBootstrap(urlOrOptions, config, routeConfig, kitFetch);
  }
  return createBootstrapLoad(urlOrOptions ?? {});
}

function createBootstrapLoad(options: BridgeBootstrapOptions): BridgeBootstrapLoad {
  const { rules, defaultAccess, returnTo, ...configOptions } = options;
  const routeConfig: RouteGuardConfig = {
    rules: rules ?? [],
    defaultAccess: defaultAccess ?? 'protected',
    ...(returnTo ? { returnTo } : {}),
  };
  // Resolved on the first call, not at import: a missing app id must surface
  // as a load error the developer sees, and the environment is only final then.
  let resolved: BridgeConfig | null = null;
  return async ({ url, fetch, params, route }) => {
    resolved ??= resolveBridgeConfig(configOptions);
    rejectUnknownBridgePage(route?.id, params, resolved);
    await runBootstrap(url, resolved, routeConfig, fetch);
    return { config: getConfig(), routeConfig };
  };
}

/**
 * TBP-696 — `src/routes/auth/[...bridge]/+page.svelte` matches every address
 * under `/auth`, including ones Bridge serves no page for. Those must get the
 * app's own 404, and only a `load` can produce it: a component that throws
 * while rendering never reaches the app's error page. The root layout load is
 * the one `load` every Bridge app already has, so the check lives here and the
 * app writes no `+page.ts` of its own.
 *
 * Only a route whose rest param is literally `[...bridge]` is checked, so an
 * app's own catch-all is never touched. SvelteKit re-runs this load with empty
 * params to render its error page; `params.bridge` is then absent and the
 * check stands aside.
 *
 * TBP-702 — the billing catch-all (`src/routes/subscription/[...bridge]`) uses
 * the same param, and the load cannot see which component a page renders. It
 * tells them apart by where the catch-all lives: under `manageRoute`
 * (`/subscription` by default) it is the billing one; under the directory of
 * `loginRoute` (`/auth` for `/auth/login`) it is the auth one. A catch-all
 * anywhere else accepts a page of either kind.
 */
function rejectUnknownBridgePage(
  routeId: string | null | undefined,
  params: Record<string, string> | undefined,
  config: BridgeConfig,
): void {
  if (!isBridgeAuthRouteId(routeId)) return;
  const rest = params?.[BRIDGE_AUTH_ROUTE_PARAM];
  if (rest === undefined) return;

  const kind = catchAllKind(routeId as string, config);
  const known =
    kind === 'billing'
      ? parseBridgeBillingRoute(rest)
      : kind === 'auth'
        ? parseBridgeAuthRoute(rest)
        : parseBridgeAuthRoute(rest) ?? parseBridgeBillingRoute(rest);
  if (!known) error(404, 'Not Found');
}

/** Which Bridge catch-all a `…/[...bridge]` route id is, from where it lives. */
function catchAllKind(routeId: string, config: BridgeConfig): 'auth' | 'billing' | 'either' {
  // The address the catch-all serves: drop the rest param and any `(group)`
  // segments, which never appear in a URL.
  const base = routeId
    .split('/')
    .filter((s) => s !== '' && !/^\(.*\)$/.test(s))
    .slice(0, -1)
    .join('/');
  const at = `/${base}`;
  const trim = (p: string) => (p.length > 1 ? p.replace(/\/+$/, '') : p);

  if (at === trim(resolveBillingRoutes(config.billing).manageRoute)) return 'billing';
  if (config.loginRoute) {
    const loginDir = trim(config.loginRoute).replace(/\/[^/]*$/, '') || '/';
    if (at === loginDir) return 'auth';
  }
  return 'either';
}

async function runBootstrap(
  url: URL,
  config: BridgeConfig | string,
  routeConfig: RouteGuardConfig = { rules: [], defaultAccess: 'protected' },
  kitFetch?: typeof globalThis.fetch
): Promise<{ flagsReady: Promise<void> }> {
  // Until one call has completed, a call may be the one that lands on a
  // callback URL or needs the no-flash paywall redirect. Afterwards those are
  // owned by <BridgeBootstrap> (reactive paywall) — same split as before.
  const booting = !get(bridgeReadyStore);

  if (!_configured) {
    configureOnce(url, config, routeConfig);
  }

  if (booting) {
    await handleCallbackRoute(url, kitFetch);
  }

  const { flagsReady } = await ensureInitialised();

  if (booting) {
    await enforcePaywall(url);
  }

  await enforceRouteGuard(url, flagsReady);

  logger.debug('[bridgeBootstrap] in bridge end');
  markReady();
  return { flagsReady };
}

/**
 * Re-check Bridge's route rules for `url` from any `load` function, and throw
 * the same redirect `bridgeBootstrap` would: to your `loginRoute` (or the hosted
 * login page) for a signed-out visitor on a protected route, or to the rule's
 * `redirectTo` when a feature-flag or billing requirement is not met.
 *
 * `bridgeBootstrap` in your root `+layout.ts` already guards every navigation.
 * Use this as a second line of defence on pages that must never render for the
 * wrong visitor. It fails closed: if the decision cannot be made, a protected
 * route is denied.
 *
 * Route guards control what the browser renders. They are not authorization —
 * your API must still verify the user's token on every request.
 *
 * @example
 * // src/routes/admin/+page.ts
 * import { assertAuthorized } from '@nebulr-group/bridge-svelte';
 * export const load = async ({ url }) => {
 *   await assertAuthorized(url);
 *   // ...
 * };
 */
export async function assertAuthorized(url: URL): Promise<void> {
  await waitForConfigured();
  const { flagsReady } = await ensureInitialised();
  await enforceRouteGuard(url, flagsReady);
}

export const bridgeReady = bridgeReadyStore;
export { _waitForBridge as waitForBridge };

// ── internals ────────────────────────────────────────────────────────────────

function configureOnce(url: URL, config: BridgeConfig | string, routeConfig: RouteGuardConfig): void {
  const finalConfig = typeof config === 'string' ? { appId: config } : config;

  // Persist Stripe Checkout session_id to sessionStorage before any framework
  // redirects (e.g. SvelteKit goto) can strip it from the URL. auth-core's
  // getSubscriptionStatus() will pick it up and trigger a server-side sync.
  if (typeof sessionStorage !== 'undefined' && url.searchParams.has('session_id')) {
    sessionStorage.setItem('bridge_checkout_session_id', url.searchParams.get('session_id')!);
  }

  // Initialize configuration (synchronously) — this also calls initBridge()
  bridgeConfig.initConfig(finalConfig, routeConfig);

  // Patch globalThis.fetch early so GraphQL/HTTP calls made in this load()
  // function (before any component mounts) already carry the Bearer token.
  // installBridgeAuthFetch() is idempotent — startBridgeRuntime() (onMount)
  // is a no-op when it finds the patch already in place.
  installBridgeAuthFetch();

  _configured = true;
  _resolveConfigured?.();
}

async function waitForConfigured(): Promise<void> {
  if (_configured) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () =>
        reject(
          new Error(
            '[bridge] assertAuthorized() ran but bridgeBootstrap() never configured the SDK. ' +
              'Add `export const load = bridgeBootstrap({ rules })` to your root +layout.ts.'
          )
        ),
      CONFIGURE_TIMEOUT_MS
    );
  });
  try {
    await Promise.race([_configuredPromise, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Longest the first render waits for a startup read before showing anyway. */
const FIRST_RENDER_WAIT_MS = 1500;

/** Wait for `work`, but never longer than the first-render cap. Never rejects. */
async function withinFirstRenderWait(work: Promise<unknown>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, FIRST_RENDER_WAIT_MS);
  });
  try {
    await Promise.race([work.catch(() => undefined), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

// TBP-810 — flag rules on `bridge:billing.entitlement.*` read auth-core's
// entitlements store. Nothing ever configured it, so it could not load itself
// and only filled from `/session/init` on the first realtime connect, about a
// second after the page rendered. Until then an entitled user saw every
// plan-gated feature locked (and a click offered an upgrade). Configure it,
// then load it before the first render — bounded, so a slow or failing read
// shows the page anyway and the store fills in when it can, as before.
async function loadEntitlementsBeforeFirstRender(bridge: ReturnType<typeof getBridgeAuth>): Promise<void> {
  try {
    const store = useBridge().entitlementsStore;
    store.configure(
      {
        apiBaseUrl: bridge.getApiContext().apiBaseUrl,
        getAccessToken: () => bridge.getApiContext().accessToken ?? null,
      },
      logger,
    );
    if (store.isHydrated()) return;
    await withinFirstRenderWait(store.hydrate());
  } catch (err) {
    logger.debug('[bridgeBootstrap] entitlements not loaded before first render:', err);
  }
}

// TBP-810 — `<FeatureFlag>` / `useFlag()` evaluate the flag definitions, which
// the flags bundle used to fetch only once the page was showing: every gated
// tile rendered its fallback first. Start the read now (it needs no sign-in);
// `createBridgeFlags()` takes the result instead of fetching again.
function startFlagDefinitions(): Promise<unknown> {
  try {
    const cfg = getConfig();
    if (!cfg.appId) return Promise.resolve();
    return prefetchFlagDefinitions(cfg.apiBaseUrl ?? PRODUCTION_API_BASE_URL, cfg.appId);
  } catch {
    return Promise.resolve();
  }
}

// Once per page load. Concurrent callers share the same promise, so a first
// navigation that redirects mid-bootstrap does not start a second refresh or
// flag load. Never rejects: every step is best-effort by design — none of them
// decides authorization, which is enforceRouteGuard's job alone.
//
// TBP-810 — every startup read runs at the same time, and the first render
// waits for the ones the page's gates read (billing state, the plan's
// features, the flag definitions), each capped. One slow read no longer holds
// up the others.
function ensureInitialised(): Promise<{ flagsReady: Promise<void> }> {
  if (_initialisation) return _initialisation;
  _initialisation = (async () => {
    const definitions = startFlagDefinitions();

    // Ensure tokens are fresh if needed
    try {
      const bridge = getBridgeAuth();
      if (bridge.isAuthenticated()) {
        await bridge.refreshTokens();
      }
    } catch {
      // Non-fatal — stale tokens will be caught by route guard
    }

    // Warm the route-guard's flag cache without awaiting so GQL queries can
    // start in parallel. `loadFeatureFlags()` populates the same auth-core
    // FeatureFlagService the route guard evaluates `featureFlag` rules
    // against. Errors are logged, never thrown here — a flag the guard needs
    // and cannot load is handled (fail closed) at evaluation time.
    //
    // TBP-654: if the cache was invalidated while this load was in flight
    // (sign-in, plan change), what it writes back predates the change — drop it.
    const generation = guardCacheGeneration();
    const flagsReady = getBridgeAuth()
      .loadFeatureFlags()
      .then(() => {
        if (generation !== guardCacheGeneration()) dropFlagCache();
      })
      .catch((err) => {
        logger.warn('[bridgeBootstrap] Feature flags failed to load:', err);
      });

    // Auto-manage billing state so the notice/gate render without the
    // integrator wiring a mount, and `hard` billing route rules can decide.
    // The plan's features and the flag definitions load alongside it.
    const reads: Promise<unknown>[] = [withinFirstRenderWait(definitions)];
    try {
      const bridge = getBridgeAuth();
      const ctx = bridge.getApiContext();
      if (ctx.accessToken) {
        reads.push(
          useBridge()
            .subscription.mount({
              apiBaseUrl: ctx.apiBaseUrl,
              accessToken: ctx.accessToken,
              appId: ctx.appId,
              // TBP-762 — renew an out-of-date sign-in and retry instead of failing.
              onTokenStale: tokenStaleHandlerOf(bridge),
            })
            .catch(() => {
              // Non-fatal — the notice hydrates lazily on first render.
            }),
          loadEntitlementsBeforeFirstRender(bridge),
        );
      }
    } catch {
      // Non-fatal — the notice hydrates lazily on first render.
    }
    await Promise.all(reads);

    return { flagsReady };
  })();
  return _initialisation;
}


// Where a Stripe success/cancel return lands (TBP-659).
//
// The `redirect` parameter arrives on the app's own callback URL, so anyone can
// craft a link carrying it — no sign-in or Stripe session is needed to reach the
// cancel branch. It is untrusted input: only a same-origin path is followed, and
// anything auth-core's sanitizeReturnTo rejects (absolute URLs, `//` and `/\`
// protocol-relative forms, schemes such as `javascript:`, control characters)
// falls back to the default rather than being repaired.
//
// The query strip is kept on purpose. It arrived in 57dc474 together with the
// {CHECKOUT_SESSION_ID} placeholder in PlanSelector: before the placeholder the
// session id was appended as `?session_id=…` after `redirect=/path`, so it landed
// inside this value. A checkout started by an older build, or a success URL a
// consumer built for startCheckout themselves, can still come back in that shape,
// and the session id must not leak into the consumer's route. The cost — a query
// the consumer deliberately put on the target is dropped too — is unchanged
// behaviour, not new.
//
// Validation runs on the stripped string because that is the one we navigate to.
function stripeReturnTarget(url: URL): string {
  const raw = url.searchParams.get('redirect');
  // The subscription page (TBP-702: `billing.manageRoute`, `/subscription` by default).
  const fallback = billingRoutes().manageRoute;
  if (raw === null) return fallback;
  return sanitizeReturnTo(raw.split('?')[0]) ?? fallback;
}

// Unified callback handler — detects what is calling back and routes accordingly
async function handleCallbackRoute(url: URL, kitFetch?: typeof globalThis.fetch): Promise<void> {
  try {
    const resolvedCallbackUrl = getConfig().callbackUrl;
    const callbackPath = resolvedCallbackUrl ? new URL(resolvedCallbackUrl).pathname : null;
    if (callbackPath && url.pathname === callbackPath) {
      logger.debug('[bridgeBootstrap] callback route detected');

      const code          = url.searchParams.get('code');
      const sessionId     = url.searchParams.get('session_id');
      const stripeSuccess = url.searchParams.has('stripe_success');
      const stripeCancel  = url.searchParams.has('stripe_cancel');
      const redirectTo    = stripeReturnTarget(url);

      if (code) {
        // OAuth callback
        const bridge = getBridgeAuth();
        try {
          logger.debug('[bridgeBootstrap] OAuth callback — calling handleCallback');
          // bridge-auth-core calls history.replaceState to strip ?code= from the URL.
          // SvelteKit intercepts replaceState as a navigation event, cancelling the
          // current load before our redirect can propagate. Use the native prototype
          // method directly so the URL is cleaned up without triggering SvelteKit's
          // navigation interceptor.
          const svelteReplaceState = history.replaceState;
          history.replaceState = History.prototype.replaceState.bind(history);
          try {
            await bridge.handleCallback(code);
          } finally {
            history.replaceState = svelteReplaceState;
          }
          const payment = url.searchParams.get('payment');
          // TBP-629 — this line used to hard-code '/', which is where hosted
          // mode lost the deep link even though the OAuth round-trip itself
          // worked fine. `takeReturnTo()` is one-shot and re-sanitizes, and
          // returns null when nothing was stashed, so the old behaviour is
          // exactly what happens when there is no deep link to restore.
          //
          // `payment` wins: it signals a just-completed checkout whose landing
          // page the billing flow owns, and that is a deliberate destination
          // rather than a remembered one.
          const stashedReturnTo = takeReturnTo();
          redirect(
            303,
            payment ? `/?payment=${payment}` : (stashedReturnTo ?? '/'),
          );
        } catch (err) {
          if (isRedirect(err)) throw err;
          logger.error('[bridgeBootstrap] OAuth callback error:', err);
        }
      } else if (stripeSuccess && sessionId) {
        // Stripe payment success — auth-core's confirmStripeCheckout() verifies the session
        // with bridge-api (server calls Stripe directly) and refreshes tokens so the new JWT
        // has shouldSelectPlan: false before we redirect. It throws on a non-OK response or
        // network error → we fall through to the payment-error redirect. (TBP-369: the HTTP +
        // token-refresh logic now lives in auth-core so every plugin port can reuse it.)
        logger.debug('[bridgeBootstrap] Stripe success callback — confirming with bridge-api');
        const bridge = getBridgeAuth();
        try {
          await bridge.confirmStripeCheckout(sessionId, kitFetch);
          // TBP-762 — the checkout changed the plan: re-read the billing stores
          // before the landing page renders, so its "Current plan" is the new
          // one on first render. In the browser only — a server-side read
          // would fill a store no page sees. Never throws.
          if (typeof window !== 'undefined') {
            try { await refreshBilling(); } catch { /* the landing page re-reads */ }
            // TBP-813 — the landing page (the subscription page by default)
            // says the checkout went through; no separate confirmation page.
            markCheckoutComplete({ kind: 'checkout' });
          }
          redirect(303, redirectTo);
        } catch (err) {
          if (isRedirect(err)) throw err;
          logger.warn('[bridgeBootstrap] confirm-checkout error', err);
          // TBP-702 — `/subscription/error` by default, served by <BridgeBillingRoutes>.
          redirect(303, billingRoutes().paymentErrorRoute);
        }
      } else if (stripeCancel) {
        // Stripe payment cancelled
        logger.debug('[bridgeBootstrap] Stripe cancel callback — redirecting to', redirectTo);
        redirect(303, redirectTo);
      } else {
        logger.warn('[bridgeBootstrap] callback route reached with no recognised signal');
      }
    }
  } catch (e) {
    if (isRedirect(e)) throw e;
    logger.warn('[bridgeBootstrap] failed parsing callbackUrl', e);
  }
}

// Paywall redirect — fires before any page renders. The framework-agnostic
// decision (authenticated + shouldSelectPlan + not opted out via
// paymentsAutoRedirect) lives in auth-core's shouldRedirectToPaywall()
// (TBP-369). We only own the route/config guards here:
//   - billing.paywallRoute is not turned off (TBP-702: it defaults to
//     `/subscription/plan`, served by <BridgeBillingRoutes>)
//   - an explicit paywallRoute always applies; the default only when the app
//     uses billing (it has plans) — an app without billing has only plan-less
//     workspaces and no paywall page. The plan list is fetched only here, for a
//     workspace that would otherwise be redirected.
//   - the current path is not the paywall (no redirect loop) or the
//     payment-error page (a failed checkout must be readable)
async function enforcePaywall(url: URL): Promise<void> {
  try {
    const routes = billingRoutes();
    const paywallRoute = routes.paywallRoute;
    if (paywallRoute && !isPaywallExempt(url.pathname, routes)) {
      const bridge = getBridgeAuth();
      if (await bridge.shouldRedirectToPaywall()) {
        if (routes.paywallIsDefault && !appUsesBilling(await bridge.getPlans())) return;
        logger.debug('[bridgeBootstrap] paywall redirect', paywallRoute);
        redirect(303, paywallRoute);
      }
    }
  } catch (e) {
    if (isRedirect(e)) throw e;
    // Non-fatal — billing fails open if the subscription fetch errors. This is
    // a plan-selection nudge, not an authorization decision.
  }
}

// The authorization decision. Runs on every bridgeBootstrap/assertAuthorized
// call. `getNavigationDecision` fails closed internally (route-guard.ts), so an
// error while deciding denies a protected route instead of skipping the check.
async function enforceRouteGuard(url: URL, flagsReady: Promise<void>): Promise<void> {
  const guard = createRouteGuard(flagsReady);
  const bridge = getBridgeAuth();
  logger.debug('[bridgeBootstrap] before route guard check', {
    pathname: url.pathname,
    isAuthenticated: !!bridge.getTokens()?.accessToken,
  });
  // TBP-629 — hand the guard the FULL attempted target, not just the pathname.
  // `?key=…` style query is part of the deep link for plenty of routes, and an
  // exported-file link that loses its query is as broken as one that loses its
  // path.
  const attempted = `${url.pathname}${url.search}`;
  const decision = await guard.getNavigationDecision(url.pathname, attempted);
  logger.debug('[bridgeBootstrap] navigation decision', decision);
  if (decision.type === 'login') {
    const { loginRoute } = getConfig();
    const returnToParam = getRouteGuardConfig()?.returnTo?.param;
    // SDK mode: consumer explicitly set loginRoute → redirect to in-app login view
    // Hosted mode (default): no loginRoute → redirect to hosted auth portal
    if (loginRoute) {
      redirect(303, withReturnTo(loginRoute, decision.returnTo, returnToParam));
    }
    // Hosted mode (TBP-629): the target CANNOT ride on the URL. `createLoginUrl()`
    // feeds `redirectUri` to the OAuth authorize call and bridge-api validates it
    // with an exact `allowedRedirectUris.includes()` match, so adding a query to
    // it would break login rather than improve it. Stash it instead and pick it
    // up at the callback — the OAuth request itself stays untouched.
    stashReturnTo(decision.returnTo);
    redirect(303, bridge.createLoginUrl());
  }
  if (decision.type === 'redirect') {
    upgradeForPlanDecision(url, decision as { reason?: string; flag?: string; feature?: string });
    if (url.pathname !== decision.to) redirect(303, decision.to);
  }
}

/**
 * TBP-756 — a route whose feature flag is off because of the plan opens the
 * upgrade dialog (the owner case "reaching a gated page"). On a client-side
 * navigation the visitor stays on the page they came from (the browser still
 * shows it while the target loads); on a first load there is no such page, so
 * they go to the rule's `redirectTo` first and the dialog opens there.
 * Server-side there is no dialog to open: the plain redirect stands.
 */
function upgradeForPlanDecision(url: URL, decision: { reason?: string; flag?: string; feature?: string }): void {
  if (decision.reason !== 'plan' || typeof window === 'undefined') return;
  openFeatureUpgrade({ flag: decision.flag, feature: decision.feature });
  const here = window.location;
  if (here.pathname !== url.pathname) redirect(303, `${here.pathname}${here.search}`);
}
