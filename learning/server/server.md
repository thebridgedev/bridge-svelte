# Your server

`@nebulr-group/bridge-svelte/server` checks the token each call to your API carries, reads flag results for the caller, and counts usage. Import it only from `hooks.server.ts`, `+server.ts` and `+page.server.ts`: it refuses to load in a browser, so your app key never reaches a page.

## Checking tokens

`bridgeHandle` needs your app's key: token checks read your app's revocation list with it, and Bridge gives that list to your app's own key only. Make one with `bridge key create --name <name>` (its secret is shown once) and keep it in the server's secrets as `BRIDGE_APP_KEY`, never in a `PUBLIC_` variable.

**SvelteKit 3** reads an environment variable only once the app declares it in `src/env.ts`. Without the declaration the key reads as empty, even when it is set. `bridge app setup` writes this file for you:

```ts
// src/env.ts (SvelteKit 3)
import { defineEnvVars } from '@sveltejs/kit/env';

export const variables = defineEnvVars({
  PUBLIC_BRIDGE_ISSUER: { public: true },
  BRIDGE_APP_KEY: { schema: (value) => value }, // read when the app starts, so a build needs no secret
});
```

```ts
// src/hooks.server.ts (SvelteKit 3)
import { BRIDGE_APP_KEY } from '$app/env/private';
import { PUBLIC_BRIDGE_ISSUER } from '$app/env/public';
import { bridgeHandle } from '@nebulr-group/bridge-svelte/server';

export const handle = bridgeHandle({ issuer: PUBLIC_BRIDGE_ISSUER, appKey: BRIDGE_APP_KEY });
```

Declare the key with a `schema` as above, not as `BRIDGE_APP_KEY: {}`: SvelteKit 3 checks a variable declared without one while it builds, so a build without the secret (in CI, say) would fail.

**SvelteKit 2** reads `.env` and the environment as they are, with no declaration (that is SvelteKit 3 only):

```ts
// src/hooks.server.ts (SvelteKit 2; the SvelteKit 3 one is above)
import { env } from '$env/dynamic/private';
import { env as publicEnv } from '$env/dynamic/public';
import { bridgeHandle } from '@nebulr-group/bridge-svelte/server';

export const handle = bridgeHandle({
  issuer: publicEnv.PUBLIC_BRIDGE_ISSUER,
  appKey: env.BRIDGE_APP_KEY,
});
```

When the key is missing or empty, `bridgeHandle` throws as the server starts, with `[bridge] bridgeHandle has no app key` and the fix for each version, rather than starting and refusing every token. While SvelteKit builds (prerendering loads the hooks without the server's secrets) it does not throw.

```ts
// src/app.d.ts
import type { BridgeLocals } from '@nebulr-group/bridge-svelte/server';
declare global {
  namespace App {
    interface Locals { bridge: BridgeLocals }
  }
}
export {};
```

- A request carrying a Bridge credential (a bearer token your issuer issued, or a Bridge key in `x-api-key`) is checked before any route runs. A bad or ended one is answered 401. While Bridge cannot be checked, the answer is 503, never yes.
- Any other `Authorization` header is yours: basic auth in front of a staging site, or a webhook's own bearer secret, goes on unchecked with `actor: null`.
- Routes with credentials of their own can be left out entirely: `bridgeHandle({ issuer, skip: (event) => event.url.pathname.startsWith('/api/cron') })`.
- Checks follow your app's revocation list, so a session that ended or a member who was removed is refused within seconds, not when the token expires. Writes (`POST`, `PUT`, `PATCH`, `DELETE`) are checked against a list at most 30 seconds old.
- A request with no credential goes on with `actor: null`.

Call your API from the browser with `bridgeFetch`, which adds the person's token. See [Billing](../billing/billing.md) for what it does with a plan-limit refusal.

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

- `actor` is `{ kind, id, personId, workspaceId, sessionId, appId, standing }`. A workspace whose `standing` is not `active` should only read.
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
