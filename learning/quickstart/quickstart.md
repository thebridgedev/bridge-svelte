# Quickstart

`@nebulr-group/bridge-svelte` puts The Bridge into a SvelteKit app: sign-in, sign-up and password pages in your own app, workspaces, flags and route guards, plans and checkout, the team panel, and live updates. It needs one setting, the issuer.

This is the 1.0 alpha. It runs in the browser (`ssr = false`) and signs people in with email and password. Other sign-in methods join later without changes to your code.

## SvelteKit 2 or 3

bridge-svelte works on SvelteKit 2 and SvelteKit 3, with Svelte 5. The three files below are the same on both. What differs is your app's own setup:

| | SvelteKit 2 | SvelteKit 3 |
|---|---|---|
| Settings (adapter, preprocess) | `svelte.config.js` | the `sveltekit()` plugin in `vite.config.ts` |
| TypeScript | `"extends": "./.svelte-kit/tsconfig.json"` | `"extends": "$app/tsconfig"` |
| Your `src/lib` folder | `$lib/…` | `#lib/…` (or keep `$lib` with `alias: { $lib: 'src/lib' }`) |
| Environment variables | read from `.env` as they are | declared in `src/env.ts` (step 2) |

```js
// svelte.config.js (SvelteKit 2; SvelteKit 3 has none, see below)
import adapter from '@sveltejs/adapter-auto';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

export default { preprocess: vitePreprocess(), kit: { adapter: adapter() } };
```

```ts
// vite.config.ts (SvelteKit 3: no svelte.config.js)
import adapter from '@sveltejs/adapter-auto';
import { sveltekit } from '@sveltejs/kit/vite';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [sveltekit({ preprocess: vitePreprocess(), adapter: adapter() })],
});
```

## 1. Install

```sh
bun add @nebulr-group/bridge-svelte@alpha
```

## 2. Set the issuer

Copy the issuer from your app's settings in Bridge into `.env`:

```sh
PUBLIC_BRIDGE_ISSUER=https://…/identity-access/apps/<your app id>
```

The issuer must be an `https` address. Only on your own machine may it be `http://localhost`.

On SvelteKit 3, an environment variable is read only when the app declares it. Add the issuer to `src/env.ts`:

```ts
// src/env.ts (SvelteKit 3)
import { defineEnvVars } from '@sveltejs/kit/env';

export const variables = defineEnvVars({
  PUBLIC_BRIDGE_ISSUER: { public: true },
});
```

(or pass `issuer` to `bridgeBootstrap()` yourself). SvelteKit 2 reads `.env` as it is; only SvelteKit 3 needs the declaration. Your server's key, `BRIDGE_APP_KEY`, is declared there too once you check tokens on your server: see [Your server](../server/server.md#checking-tokens). `bridge app setup` writes `src/env.ts` with both on SvelteKit 3.

In your app's settings in Bridge, also add:

- your app's address (`https://app.example.com`, and `http://localhost:5173` while developing) as a **browser address**, so your pages may call Bridge;
- `https://app.example.com/auth` as the **email-links address**, so links in Bridge's emails (finishing sign-up, resetting a password, invites, passkey setup) land on your sign-in pages. [Sign-in pages](../sign-in/sign-in.md#email-links) says which page each link opens and how your settings decide where it opens.
- optionally, an address with the **sign-out** use (`https://app.example.com/goodbye`): where people land after signing out. Without one they land on your sign-in page.

## 3. Write three files

```ts
// src/routes/+layout.ts
import { bridgeBootstrap } from '@nebulr-group/bridge-svelte';

export const ssr = false;
export const load = bridgeBootstrap({
  rules: [{ match: '/', public: true }],
});
```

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

Every page is now protected except `/`, and `/auth/sign-in`, `/auth/sign-up` and the other sign-in pages work. A visitor who opens a protected page is sent to sign-in and comes back to it afterwards.

## What to read next

- [Sign-in pages](../sign-in/sign-in.md): each page, the workspace choice, email links, sign-out, and the language.
- [Flags and route guards](../flags/flags.md): gating pages, links and buttons.
- [Billing](../billing/billing.md): plans, checkout, the portal, and plan limits.
- [The team panel](../team/team.md).
- [Your server](../server/server.md): checking tokens, flags and counting usage in `hooks.server.ts` and `+server.ts`.
- [Live updates](../live-updates/live-updates.md).
- [Theming](../theming/theming.md): making Bridge's pages look like your app.
- [Hand-off mode](../handoff/handoff.md): a sign-in page for a command-line tool.

## All settings

```ts
bridgeBootstrap({
  issuer,                 // default: PUBLIC_BRIDGE_ISSUER
  rules,                  // route rules, first match wins
  defaultAccess,          // 'protected' (default) or 'public' for routes no rule matches
  auth: { base, afterSignIn, afterSignOut }, // '/auth', '/', the sign-in page (when Bridge names no sign-out page)
  returnToParam,          // 'redirectUri'
  locale, messages,       // the language, and your own wording
  tokenOrigins,           // other origins your API runs on, for bridgeFetch
  live,                   // true
  storage,                // 'local' (default) or 'memory': see below
  hints,                  // values flag rules may read: fixed, or ({ workspace }) => ({ ... }); see Flags, Hints
  flags: { billingManage, teamManage, appActive }, // the flags Bridge's own screens gate on
  billing: { base, paywall, upgradeDialog },       // '/subscription', its plan page, true
  handoff,                // off; see Hand-off mode
});
```

## Keeping the session out of the browser's storage

By default the session is kept in `localStorage`, so a reload and a new tab stay signed in. With `storage: 'memory'`, the session and the visitor id stay in the page's memory and are never written to `localStorage` or `sessionStorage`. A reload signs in again. A new tab is signed in by another open tab of the app, passed in memory only; with no other tab open, it signs in again.

```ts
export const load = bridgeBootstrap({ storage: 'memory' });
```

A sign-up's email link opens in a new tab, which finishes the sign-up and signs in right there, in either storage mode: the sign-up's PKCE verifier is the one thing memory mode keeps in `localStorage`, for the link's 15 minutes at most, and it is removed once used. The tab that started the sign-up is told: with `localStorage` it goes on signed in too; in memory mode it says the person is signed in in the other tab. Opened in another browser or on another device, the link says it works only in the browser where the sign-up started, offers to sign up again there, and stays usable in the right browser.

SvelteKit itself keeps scroll positions in `sessionStorage` (`sveltekit:*`). Those hold nothing of Bridge's.

