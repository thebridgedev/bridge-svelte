# Your server

`@nebulr-group/bridge-svelte/server` checks the token each call to your API carries, reads flag results for the caller, counts usage, and, for pages rendered on the server, runs the sign-in session. Import it only from `hooks.server.ts`, `+server.ts` and `+page.server.ts`: it refuses to load in a browser, so your app key never reaches a page.

## Protecting every request

`bridgeHandle` applies the same route rules as your pages to every request to your server, before your code runs: every API route (`+server.ts`), form action and server `load` is protected unless a rule makes it public. Keep the rules in one file and give it to both:

```ts
// src/lib/bridge.rules.ts
export const rules = [
  { match: '/pricing', public: true },
  { match: '/api/health', public: true },
  { match: '/api/webhooks/*', public: true }, // anyone may call it, or it checks a secret of its own
  { match: '/api/reports/*', featureFlag: 'reports' },
];
```

```ts
// src/hooks.server.ts
import { bridgeHandle } from '@nebulr-group/bridge-svelte/server';
import { rules } from '$lib/bridge.rules';

export const handle = bridgeHandle({ rules });
```

SvelteKit 3 has no `$lib`: import the rules from `'#lib/bridge.rules.js'` there. The issuer comes from `PUBLIC_BRIDGE_ISSUER` and the app key from `BRIDGE_APP_KEY`, through SvelteKit's environment; an `issuer` or `appKey` you pass wins. `defaultAccess: 'public'` makes a route no rule matches public.

| | API route or form action | Page or server `load` |
|---|---|---|
| No token | `401` | Sent to sign-in |
| Session ended | `401` | Sent to sign-in, with "Your session ended" |
| Flag off | `403` | Sent to `redirectTo`, else `403` |
| Flag needs a plan the workspace isn't on | `402` `FEATURE_NOT_IN_PLAN`, and `bridgeFetch` offers the upgrade | Sent to `redirectTo`, else `403` |
| Bridge can't be reached | `503`, try again in 5 seconds | `503` |

- API routes and form actions get a problem (`application/problem+json`) with the same bodies as `require(event)`: `FEATURE_OFF`, `FEATURE_NOT_IN_PLAN`, `revoked`. A flag Bridge cannot answer for is off, so its route is refused `403`, as `require` answers it.
- Which setup depends on whether SvelteKit builds your pages on the server. With **SSR off** (`ssr = false` or adapter-static) `bridgeBootstrap({ rules })` guards the pages in the browser, and you add `bridgeHandle({ rules })`, without a session, only when the app has `+server.ts` routes of its own: the pages call them with `bridgeFetch`, which sends the token. With **SSR on** run the [server session](#pages-rendered-on-the-server-the-sign-in-session), `bridgeHandle({ rules, session: true })`, which decides pages, server loads, form actions and API routes on the server with the same rules file. SvelteKit as an API only (no pages) uses `bridgeHandle({ rules })` without a session. Without the session SvelteKit sends no token with a server load or a form post, so a protected one is refused `401` saying it needs the server session (never sent to sign-in, which would loop), with a warning in development.
- A Bridge key on a route whose rule names no flag goes on to the route, where `require(event, { featureFlag })` decides it, as before. A rule's `featureFlag` that is on for the key lets it in.
- Never refused by the rules: `skip` routes, CORS preflights (`OPTIONS`), the passkey files, and anything while SvelteKit builds.
- `event.locals.bridge` is typed by the package (`App.Locals { bridge: BridgeLocals }`): no `app.d.ts` step.

## Checking tokens

`bridgeHandle` needs your app's key: token checks read your app's revocation list with it, and Bridge gives that list to your app's own key only. `bridge key create --name "API server"` makes one (its secret is shown once) and writes it to `.env` as `BRIDGE_APP_KEY`. Keep it on the server, never in a `PUBLIC_` variable or your front end.

**SvelteKit 3** reads an environment variable only once the app declares it in `src/env.ts`. Without the declaration the key reads as empty, even when it is set. `bridge app setup` writes this file for you:

```ts
// src/env.ts (SvelteKit 3)
import { defineEnvVars } from '@sveltejs/kit/env';

export const variables = defineEnvVars({
  PUBLIC_BRIDGE_ISSUER: { public: true },
  BRIDGE_APP_KEY: { schema: (value) => value }, // no public: true, so the key stays on the server
});
```

Declare the key with a `schema` as above, not as `BRIDGE_APP_KEY: {}`: SvelteKit 3 checks a variable declared without one while it builds, so a build without the secret (in CI, say) would fail. **SvelteKit 2** reads `.env` and the environment as they are, with no declaration.

When the key is missing or empty, `bridgeHandle` throws as the server starts, with `[bridge] bridgeHandle has no app key` and the fix for each version, rather than starting and refusing every token. While SvelteKit builds (prerendering loads the hooks without the server's secrets) it does not throw.

- A request carrying a Bridge credential (a bearer token your issuer issued, or a Bridge key in `x-api-key`) is checked before any route runs. A bad or ended one is answered 401. While Bridge cannot be checked, the answer is 503, never yes.
- Any other `Authorization` header is yours: basic auth in front of a staging site, or a webhook's own bearer secret, goes on unchecked with `actor: null`.
- Routes with credentials of their own can be left out entirely: `bridgeHandle({ issuer, skip: (event) => event.url.pathname.startsWith('/api/cron') })`.
- Checks follow your app's revocation list, so a session that ended or a member who was removed is refused within seconds, not when the token expires. The server polls the list every 5 seconds (every 60 seconds after a minute with no requests) and refreshes a list more than 10 seconds old before it checks, so the refusal comes within about 10 seconds. While Bridge cannot be reached, writes (`POST`, `PUT`, `PATCH`, `DELETE`) are refused once the list is more than 90 seconds behind, and other calls once it is more than 5 minutes behind (503, never yes).
- A request with no credential goes on with `actor: null` only to a route a rule makes public.

Call your API from the browser with `bridgeFetch`, which adds the person's token. See [Billing](../billing/billing.md) for what it does with a plan-limit refusal.

## Pages rendered on the server: the sign-in session

SvelteKit renders pages on the server unless the root `+layout.ts` says `export const ssr = false`. An app that keeps `ssr` on runs the **server sign-in session** (TBP-1318): the server signs the person in itself and keeps the session in two cookies the page cannot read, so load functions, `+page.server.ts` and the very first page after sign-in know who is signed in. **An app with `ssr` on needs a session secret**: without one, `bridgeHandle` refuses to start, and a page rendered on the server says how to fix it.

The session secret is your app's own, separate from the app key: at least 32 characters (32 random bytes, base64, is a good one), kept in the server's secrets. It seals the cookies; changing the app key signs nobody out. Pass a list to rotate it: the first seals, every one opens, so put a new one first and drop the old one after 30 days.

```ts
// src/hooks.server.ts: the issuer, BRIDGE_APP_KEY and BRIDGE_SESSION_SECRET are read from the environment
import { bridgeHandle } from '@nebulr-group/bridge-svelte/server';
import { rules } from '$lib/bridge.rules'; // SvelteKit 3: '#lib/bridge.rules.js'

export const handle = bridgeHandle({ rules, session: true }); // the same rules as bridgeBootstrap's
```

`session: true` reads the secret from `BRIDGE_SESSION_SECRET` (on SvelteKit 3 declare it in `src/env.ts` as `BRIDGE_APP_KEY` is). To rotate, pass the list yourself: `session: { secret: [newSecret, oldSecret] }`; explicit options always win.

```ts
// src/lib/bridge.rules.ts: one list for the server and the page
import type { RouteRule } from '@nebulr-group/bridge-svelte';
export const rules: RouteRule[] = [{ match: '/', public: true }];

// src/routes/+layout.server.ts: who is signed in, never a token
export const load = ({ locals }) => ({ session: locals.bridge.session });

// src/routes/+layout.ts: no `ssr = false`
import { bridgeBootstrap } from '@nebulr-group/bridge-svelte';
import { rules } from '$lib/bridge.rules';
export const load = bridgeBootstrap({ rules });
```

Register `https://<your app>/auth/session/callback` as a sign-in return of your app (on `http://localhost` any port works for an app in Development mode).

What `bridgeHandle` does then, on every request:

- It answers the session routes under `/auth/session` (`start`, `callback`, `token`, `workspace`, `sign-out`). Your sign-in pages (`BridgeAuthRoutes`) start each sign-in there, and your forms or Bridge's hosted page sign in on the server's request. The page never holds a refresh token and never trades a code.
- It opens the session: renews the access token when it has less than a minute left (the refresh token is replaced each time), checks it like any bearer (signature, expiry, your revocation list) and writes the cookies on the response. A session ended anywhere, or a member removed, is refused within seconds and its cookies are cleared.
- It puts the access token on the request as an ordinary bearer, so `require(event)`, `flagsFor(event)` and `meter` work exactly as for a bearer. A request that brings its own `Authorization` or `x-api-key` is checked as before: its credential wins over the cookies.
- It decides each page before it loads, by `rules` and `defaultAccess` (the same keys and first-match order as `bridgeBootstrap`): a signed-out visitor to a protected page is sent to `/auth/sign-in` with the page to come back to, and never gets its HTML or data. A client-side navigation asks the server only for pages with a server load (`+page.server.ts`, `+layout.server.ts`), so the server decides those the same way; a navigation to a page without one is left to the page's own guard (`bridgeBootstrap`'s rules), as without the session. A page whose flag is off goes to its rule's `redirectTo`. The paywall stays with the page, which reads the workspace's billing facts first. A page whose flag is off and whose rule names no `redirectTo` is refused `403`. API routes and form actions are never redirected: they get the problem in the table above.
- It refuses a write that is known only by the cookies (`POST`, `PUT`, `PATCH`, `DELETE` without `Authorization` or `x-api-key`) unless it comes from your own origin: `403 cross-site`.

`event.locals.bridge.session` is who is signed in, read from the verified token: `{ status: 'signed-in', user: { id, email, emailVerified }, workspace: { id, standing, role, privileges } }`, or `{ status: 'signed-out', reason }` (`never-signed-in`, or `session-ended` when the cookies were refused). It is `null` without `session`. Pass it to the page, never a token: a token is never part of rendered output. `role` and `privileges` are the person's, from the verified token: for display and your own choices (feature flags stay the recommended gate), never a security check on the page, since your server must check again (with a flag or the server Actor's privileges), and they change at the next token renewal (minutes), not at once.

```ts
// src/routes/account/+page.server.ts
import { require } from '@nebulr-group/bridge-svelte/server';
export const load = async (event) => {
  const caller = await require(event); // the hook already sent a signed-out visitor to sign in
  const session = event.locals.bridge.session;
  return { email: session?.status === 'signed-in' ? session.user.email : null, workspace: caller.workspaceId };
};
```

In the browser, `bridgeBootstrap` sees the session state and switches the page's client to server session mode on its own (`serverSession`, which you can also set: `true`, or the path of your server's `session.base`). The page takes 5-minute access tokens from `/auth/session/token` for Bridge's components and Live, keeps nothing in `localStorage`, and signs out through the server. While a page renders on the server, `data.session` says who is signed in; the page's client (`data.bridge`, `getBridge()`) starts in the browser, so Bridge's components fill in once the page has started there. "Sign in with your phone" is not offered in session mode.

On `http://localhost` the cookies are `bridge-rt-<h>` and `bridge-at-<h>` without `Secure`; anywhere else they are `__Host-bridge-rt-<h>` and `__Host-bridge-at-<h>`, and plain `http` refuses to start a session. Behind a proxy that hides your public address, pass `session: { secret, origin: 'https://app.example.com' }`.

## Protecting a route and counting usage

```ts
// src/routes/api/reports/+server.ts
import { json } from '@sveltejs/kit';
import { require, meter } from '@nebulr-group/bridge-svelte/server';

export const POST = async (event) => {
  const actor = await require(event, { featureFlag: 'reports' }); // 401 without a caller, 403 when the flag is off for them
  meter(event, 'reports');                           // "count this" for the caller's workspace
  return json({ workspace: actor.workspaceId });
};
```

- `actor` is `{ kind, id, personId, workspaceId, sessionId, appId, standing, email, role, privileges }`. A workspace whose `standing` is not `active` should only read. `role` and `privileges` come from the verified credential (a job and a key have no role); they are for display and your own choices, feature flags stay the recommended gate, and they change at the next token renewal, not at once.
- `require(event, { accept?, featureFlag?, public? })` is the one sign-in check, the same in every Bridge package: the caller, or the refusal. `require(event)` alone is for an endpoint a signed-in person may use without a flag. `accept` is `jwt` (a person's token), `api_token` (a key) or `any` (the default). A flag that is off answers `403` with `code: 'FEATURE_OFF'` (or `402 FEATURE_NOT_IN_PLAN` when the plan is why). `requireFlag(event, key)` still works as before.
- `requireActor(event)` is the older name of `require(event)`: it still works the same, says once that it is deprecated, and goes in the next major version.
- `meter(event, metric, quantity?)` counts usage. Reports are sent in batches every few seconds and sent again on failure without counting twice. It needs `appKey`.
- `flagsFor(event)` gives the caller's flag results, worked out by Bridge for the credential that came with the request: a person's token, or a Bridge key (rules on the key's privileges apply; rules on a role, user or email never match a key). A request with neither gets every flag's fallback.

## Keys on your endpoints

A request that comes with a Bridge key (`x-api-key`) is protected by default. It reaches an endpoint in only two ways:

- **A flag lets it in.** `require(event, { featureFlag: 'reports' })` lets a key through only when the key's privileges match the flag's rule. A key without the privilege gets a 403.
- **You mark the endpoint open.** `require(event, { public: true })` lets every valid key through, whatever the flags say, and gives null when the request carried no credential. Use it for an endpoint that checks the key's rights some other way. (`requireActor(event, { openToKeys: true })` did this before and still works.)

Any other endpoint that asks for the caller (`require(event)`, `meter(event, ...)`) answers a key 403 (`code: 'KEY_ROUTE_NOT_OPEN'` from `require`), and `event.locals.bridge.actor` is `null` for it. People are checked exactly as before. A route in `skip` is not checked at all, so a key there is yours to handle.

`event.locals.bridge.server` is the server client, for anything else.

## Passkeys in your own iPhone and Android apps

Passkeys belong to your app's main domain, in your own iPhone and Android apps as on the web. The phones let an app use them only when that domain serves two files that name the app: Apple's `/.well-known/apple-app-site-association` and Android's `/.well-known/assetlinks.json`. Register the apps in Bridge's dashboard (Authentication › Your app › Native apps); `bridgeHandle` then serves both files with the contents Bridge builds, so you host nothing:

- `GET` and `HEAD` on exactly those two paths, `200` with `application/json`, never a redirect, as Apple and Google ask.
- Your app comes first: a route or a file in `static/` of your own answers, and Bridge's file is served only where your app would answer 404.
- Bridge is asked at most once every five minutes, in the background once a copy is held; a copy is served for up to a day while Bridge cannot be reached. With no file (no app of that platform yet, or Bridge unreachable and nothing read before), your app's 404 stays.
- It helps only on the site at your passkey domain (the main address's domain, `acme.io` for `https://acme.io` and for `https://www.acme.io`): that is where the phones look. A warning says so once when the plugin serves the files on another host.

Already serve your own `apple-app-site-association` (for universal links, say)? It keeps answering: add Bridge's `webcredentials` entry to it (the dashboard's Native apps section shows it; a warning says so once while Bridge has a file you are not serving). To leave both paths to your app entirely:

```ts
export const handle = bridgeHandle({ issuer: PUBLIC_BRIDGE_ISSUER, appKey: BRIDGE_APP_KEY, passkeyFiles: false });
```
