<p align="center">
  <a href="https://thebridge.dev/?utm_source=npm&utm_medium=readme&utm_campaign=bridge-svelte"><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/thebridgedev/bridge-svelte/main/.github/assets/banner.png"><img src="https://raw.githubusercontent.com/thebridgedev/bridge-svelte/main/.github/assets/banner-light.png" alt="The Bridge for SvelteKit" width="100%"></picture></a>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@nebulr-group/bridge-svelte"><img src="https://img.shields.io/npm/v/@nebulr-group/bridge-svelte?color=20006b&label=npm" alt="npm version"></a>
  <a href="https://github.com/thebridgedev/bridge-svelte/blob/main/LICENSE"><img src="https://img.shields.io/npm/l/@nebulr-group/bridge-svelte?color=20006b" alt="MIT license"></a>
  <a href="https://madewithsvelte.com/p/the-bridge/shield-link"><img src="https://madewithsvelte.com/storage/repo-shields/5996-shield.svg" alt="Made with Svelte"></a>
</p>

<p align="center">
  <a href="https://thebridge.dev/?utm_source=npm&utm_medium=readme&utm_campaign=bridge-svelte"><b>Website</b></a> ·
  <a href="https://thebridge.dev/docs/quickstart/svelte/?utm_source=npm&utm_medium=readme&utm_campaign=bridge-svelte"><b>Quickstart</b></a> ·
  <a href="https://thebridge.dev/docs/?utm_source=npm&utm_medium=readme&utm_campaign=bridge-svelte"><b>Docs</b></a> ·
  <a href="https://thebridge.dev/docs/ai-assistants/mcp/?utm_source=npm&utm_medium=readme&utm_campaign=bridge-svelte"><b>Set up with your AI assistant</b></a>
</p>

# The Bridge for SvelteKit

`@nebulr-group/bridge-svelte` adds sign-in in your own pages, workspaces, flag-based route guards, plans and checkout, the team panel and live updates to a SvelteKit 2 or 3 app, with Svelte 5, with one `.env` line and three files.

**Supported versions:** SvelteKit 2 and 3, with Svelte 5 (peer ranges `@sveltejs/kit ^2.0.0 || ^3.0.0`, `svelte ^5.0.0`). Both are built and tested from the packed package before every publish.

> **This is the 1.0 alpha**, built on `@nebulr-group/bridge-auth-core` 1.0 and the new Bridge API. It installs from the `alpha` tag; `latest` stays on 0.x until 1.0.0. It runs in the browser (`ssr = false`), or renders pages on the server with the server sign-in session (SvelteKit's default `ssr`: **an app with `ssr` on now needs a session secret**, see below).

**[The Bridge](https://thebridge.dev/?utm_source=npm&utm_medium=readme&utm_campaign=bridge-svelte)** is a hosted backend for SaaS apps: sign-in, multi-tenant workspaces, Stripe subscriptions with plan limits, and feature flags, managed from one dashboard.

## Install

```sh
bun add @nebulr-group/bridge-svelte@alpha
```

## The whole integration

```sh
# .env: the issuer from your app's settings in Bridge
PUBLIC_BRIDGE_ISSUER=https://…/identity-access/apps/<your app id>
```

```ts
// src/routes/+layout.ts
import { bridgeBootstrap } from '@nebulr-group/bridge-svelte';
export const ssr = false;
export const load = bridgeBootstrap({ rules: [{ match: '/', public: true }] });
```

This app renders in the browser (`ssr = false`). To render pages on the server, drop that line and run the [server sign-in session](#pages-rendered-on-the-server).

```svelte
<!-- src/routes/+layout.svelte -->
<script lang="ts">
  import '@nebulr-group/bridge-svelte/styles';
  import { BridgeBootstrap } from '@nebulr-group/bridge-svelte';
  let { children } = $props();
</script>

<BridgeBootstrap>{@render children()}</BridgeBootstrap>
```

```svelte
<!-- src/routes/auth/[...bridge]/+page.svelte -->
<script lang="ts">
  import { BridgeAuthRoutes } from '@nebulr-group/bridge-svelte';
</script>

<BridgeAuthRoutes />
```

In your app's settings in Bridge, add your app's address as a browser address and `https://<your app>/auth` as its email-links address. See the [Quickstart](https://github.com/thebridgedev/bridge-svelte/blob/v1/learning/quickstart/quickstart.md).

### On your server

`bridgeHandle` in `src/hooks.server.ts` protects every request to your server with the same rules as your pages: every API route (`+server.ts`), form action and server `load` is protected unless a rule makes it public, and the token is checked before your code runs. Keep the rules in one file and give it to both:

```ts
// src/lib/bridge.rules.ts
export const rules = [
  { match: '/pricing', public: true },
  { match: '/api/health', public: true },
  { match: '/api/webhooks/*', public: true }, // a route that checks a secret of its own
  { match: '/api/reports/*', featureFlag: 'reports' },
];

// src/routes/+layout.ts
import { bridgeBootstrap } from '@nebulr-group/bridge-svelte';
import { rules } from '$lib/bridge.rules';
export const ssr = false;
export const load = bridgeBootstrap({ rules });

// src/hooks.server.ts
import { bridgeHandle } from '@nebulr-group/bridge-svelte/server';
import { rules } from '$lib/bridge.rules';
export const handle = bridgeHandle({ rules });
```

SvelteKit 3 has no `$lib`: import the rules from `'#lib/bridge.rules.js'` there. The issuer comes from `PUBLIC_BRIDGE_ISSUER` and the app key from `BRIDGE_APP_KEY`; an `issuer` or `appKey` you pass wins. `bridge key create --name "API server"` writes the key to `.env` as `BRIDGE_APP_KEY`. The key lets your server hear about ended sessions within seconds; keep it on the server, never in your front end. `bridgeHandle` throws as the server starts when the key is missing or empty. On SvelteKit 3, also declare both in `src/env.ts`:

```ts
// src/env.ts, SvelteKit 3: a variable is read only once it is declared (`bridge app setup` writes this)
import { defineEnvVars } from '@sveltejs/kit/env';
export const variables = defineEnvVars({
  PUBLIC_BRIDGE_ISSUER: { public: true },
  BRIDGE_APP_KEY: { schema: (value) => value }, // no public: true, so the key stays on the server
});
```

What a refused request gets:

| | API route or form action | Page or server `load` |
|---|---|---|
| No token | `401` | Sent to sign-in |
| Session ended | `401` | Sent to sign-in, with "Your session ended" |
| Flag off | `403` (`402` when the flag needs a plan the workspace isn't on) | Sent to `redirectTo`, else `403` |
| Bridge can't be reached | `503`, try again in 5 seconds | `503` |

API routes and form actions get a problem (`application/problem+json`) with the same bodies as `require(event)`. Which setup depends on whether SvelteKit builds your pages on the server. With **SSR off** (`ssr = false` or adapter-static) `bridgeBootstrap({ rules })` guards the pages in the browser, and you add `bridgeHandle({ rules })`, without a session, only when the app has `+server.ts` routes of its own: the pages call them with `bridgeFetch`, which sends the token. With **SSR on** run the [server session](#pages-rendered-on-the-server), `bridgeHandle({ rules, session: true })`, which decides pages, server loads, form actions and API routes on the server with the same rules file. SvelteKit as an API only (no pages) uses `bridgeHandle({ rules })` without a session. Without the session SvelteKit sends no token with a server load or a form post, so a protected one is refused `401` saying it needs the server session (never sent to sign-in, which would loop), with a warning in development. Call your API routes from your pages with `bridgeFetch`, which adds the person's token (your app's own address needs no `tokenOrigins`). A Bridge key on a route whose rule names no flag goes on to the route, where `require(event, { featureFlag })` decides it. Leave a route out of every check with `skip`. `event.locals.bridge` is typed by the package: no `app.d.ts` step.

See [Your server](https://github.com/thebridgedev/bridge-svelte/blob/v1/learning/server/server.md).

### Pages rendered on the server

With `ssr` on (SvelteKit's default), the server signs people in itself (TBP-1318): the session lives in two cookies the page cannot read, so load functions and the first page after sign-in know who is signed in, and a signed-out visitor never gets a protected page's HTML. **An app with `ssr` on now needs a session secret**: your app's own, at least 32 characters, separate from the app key (`BRIDGE_SESSION_SECRET` below). Without it `bridgeHandle` refuses to start (never while SvelteKit builds).

```ts
// src/hooks.server.ts: session: true reads the secret from BRIDGE_SESSION_SECRET, as the issuer and the key are read
// (SvelteKit 3: declare it in src/env.ts as BRIDGE_APP_KEY is). `session: { secret: [...] }` passes it yourself.
export const handle = bridgeHandle({ rules, session: true });

// src/routes/+layout.server.ts: who is signed in (never a token), for bridgeBootstrap
export const load = ({ locals }) => ({ session: locals.bridge.session });
```

**Hints that reach route rules.** A flag whose rule reads a hint (`betaEnrolled eq true`) can protect a route. Give the server's hints in `bridgeHandle({ rules, hints: async (event, actor) => ({ betaEnrolled: actor?.workspaceId ? await isBetaEnrolled(actor.workspaceId) : false }) })` (`actor` null for a visitor), and the browser's in `bridgeBootstrap({ rules, hints: async ({ workspace }) => ({ ... }) })` (`workspace` `{ id }` or null). The server function runs once per request that reads flags, before the rules decide, and is the default hints of `require`, `requireFlag` and `flagsFor` (hints passed there win on a key): keep it a quick lookup, cached per workspace. The browser function runs before the first flag load and at every workspace switch. `flags.setHints` is for things that change on a page and never affects a route rule. Browser hints can be changed by the visitor, so a route that protects data is decided on the server. If a function throws or takes longer than `hintsTimeoutMs` (2000), the decision is made without your hints (fail closed), with one `[bridge]` warning. Who the person is always comes from the token; keys starting with `bridge:` are left out. See [Hints](https://github.com/thebridgedev/bridge-svelte/blob/v1/learning/flags/flags.md#hints).

`rules` are the same as `bridgeBootstrap`'s (share one list, `src/lib/bridge.rules.ts`; it may also export `defaultAccess`, passed to both); in session mode they decide pages and server loads on the server too. Register `https://<your app>/auth/session/callback` as a sign-in return. Load functions read `event.locals.bridge.session`; `require(event)` and `flagsFor(event)` work as before. See [Your server](https://github.com/thebridgedev/bridge-svelte/blob/v1/learning/server/server.md#pages-rendered-on-the-server-the-sign-in-session).

## What it gives you

| Area | Pieces |
|---|---|
| Sign-in | `BridgeAuthRoutes` (sign-in, sign-up, verify-email, forgot-password, set-password, invite, workspaces, handoff, profile, security, team), `ProfileMenu` (the top-right menu: Sign in and Sign up, or the person's menu with Profile, Security, Team, Subscription and Sign out), `SignInForm`, `SignUpForm`, `VerifyEmail`, `ForgotPassword`, `SetPassword`, `InviteLanding`, `WorkspaceChooser`, `SignOutButton`, `ProfileName`, `RecheckDialog` with `withRecheck` and `confirmItIsYou` ("confirm it is you" instead of a sign-out) |
| Security settings | `PasskeyManager` (the person's passkeys), `ConnectedTools` (the AI assistants and command-line tools signed in to their account, each disconnected after a confirm; not shown by a server that does not list them) |
| Gates | route `rules`, `FeatureFlag`, `useFlag`, `flag`, `requireFlag`, the paywall: all on flag results, never a role or the plan |
| Billing | `BridgeBillingRoutes`, `PlanPicker`, `BillingPortalButton`, `SubscriptionStatus`, `BillingNotice`, `QuotaBanner`, `QuotaGate`, `Entitled`, `CheckoutNotice`, `UpgradeDialog`, `bridgeFetch` |
| Team | `TeamPanel`, `MemberList`, `InviteDialog`, `InviteList`, `EditMemberDialog`, `WorkspaceForm`, `ProfileForm` |
| State | `session`, `user`, `workspace`, `workspaces`, `me`, `flags`, `billing`, `plans`, `usage`, `liveStatus`, `getBridge()` |
| Server | `@nebulr-group/bridge-svelte/server`: `bridgeHandle`, `require`, `requireFlag`, `meter`, `flagsFor` (`requireActor` is the deprecated older name of `require`) |
| Passkeys in your own apps | `bridgeHandle` serves `/.well-known/apple-app-site-association` and `/.well-known/assetlinks.json` for the iPhone and Android apps registered in Bridge's dashboard, so their passkeys work on your domain with nothing to host, wherever your app has no file of its own there. Run it on the site at your passkey domain; `passkeyFiles: false` leaves both paths to you |
| Hand-off | `HandoffSignIn`, `readHandoff`, `handoffSignIn`: a sign-in page for a command-line tool |
| Hosted mode | `hosted: {}` in the config: `/auth/sign-in` sends people to the page Bridge hosts for the app, and `/auth/callback` (`HostedCallback`) finishes the sign-in when they come back. Register the page's origin as a browser address and `https://<your app>/auth/callback` as a sign-in return |
| Several sign-in pages | `linkAddress` in the config: which of the app's registered email-links addresses its emails link to |

All the guides: [the learning docs](https://github.com/thebridgedev/bridge-svelte/tree/v1/learning).

## License

[MIT](https://github.com/thebridgedev/bridge-svelte/blob/main/LICENSE) © Nebulr.

The providers' logos on the sign-in buttons are their owners' artwork, used unchanged under each owner's brand rules; see [NOTICE](NOTICE). The passkey icon is a trademark of FIDO Alliance, Inc. Built by [The Bridge](https://thebridge.dev/?utm_source=npm&utm_medium=readme&utm_campaign=bridge-svelte).
