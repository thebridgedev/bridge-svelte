# Changelog

## [Unreleased]

## [1.0.0-alpha.53] - 2026-12-23

Follows 1.0.0-alpha.52. On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.41. Docs only.

### Changed

- Docs only: signed-out visitors see only flags with no rule; any rule waits for sign-in. "Marked public" flags and `--public` are gone from the docs, and the `hints` argument of `flags.forVisitor` is marked deprecated in its doc comment (Bridge ignores hints for a visitor). No behaviour change.
- Docs only: a flag's rule now reads "can be changed in the dashboard without a code change" everywhere (it said "the owner can change"). No code change.

## [1.0.0-alpha.52] - 2026-12-23

Follows 1.0.0-alpha.51. On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.41. Docs only.

### Changed

- **Docs wording: your own server checks again (TBP-1367).** Where the docs say the signed-in person's role and privileges are never a security check on the page, they used to add "the server always checks again", which read as if Bridge's server did that check for your own endpoints. They now say: your server must check again (with a flag or the server Actor's privileges). Docs and doc comments only; no code change.
- **Docs: choosing the app.** The packaged integration guide says to choose the app after `bridge auth login`: `bridge app list` and `bridge app use <id>`, or `bridge app create --name` for a new one.

## [1.0.0-alpha.51] - 2026-12-23

Follows 1.0.0-alpha.50. On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.41.

### Fixed

- **Security: an open route that a flag gates now gates a visitor too.** Since 1.0.0-alpha.48 (the route rules on every request, TBP-1363), `bridgeHandle` let a visitor (no credential) through an API route, form action or server load whose rule is `{ public: true, featureFlag }`, whatever the flag said, and `require(event, { public: true, featureFlag })` let a visitor through whatever the flag said. The flag now decides, as Bridge shows it to any visitor with the request's hints: off is refused 403 `FEATURE_OFF` (or 402 `FEATURE_NOT_IN_PLAN`), with the same bodies as for a signed-in caller, and never 401 "sign in". auth-core's `server.require` already did this. Check any open route you gate with a flag.
- **A visitor's hints reach the rules.** With no credential the flag reads (the rules, `require`, `flagsFor`, `locals.bridge.flags()`) asked `flags.forRequest`, which gives a visitor nothing: the hints function ran, but its answer was never sent, so a page or route a hint turns on for visitors stayed off. They now read `flags.forVisitor(hints)`: the flags marked public, with the request's hints.

## [1.0.0-alpha.50] - 2026-12-23

Follows 1.0.0-alpha.49. On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.41 (was alpha.40): hints that reach route rules (TBP-1368).

### Added

- **The server's hints: `bridgeHandle({ rules, hints, hintsTimeoutMs })` (TBP-1368).** `hints: (event, actor) => hints | Promise<hints>`, `actor` being the verified caller, or null for a visitor. It runs at most once per request, only when something reads flags, after the credential is checked and before the page and API-route rules are decided. Its answer decides those rules (a redirect before the page, a 403 on an API route), and it is the default hints of `require`, `requireFlag`, `flagsFor` and `locals.bridge.flags()` in the same request. Hints passed to those add to it, and win on the same key. Each set of passed hints is read once per request (before, the first read was reused whatever hints came later). If the function throws or takes longer than `hintsTimeoutMs` (default 2000), the request is decided with no app hints, so a flag that needs one stays off and the route is refused, with a `[bridge]` warning once per process.
- **The browser's hints can be a function: `bridgeBootstrap({ hints, hintsTimeoutMs })` (TBP-1368).** `hints: ({ workspace }) => hints | Promise<hints>`, `workspace` being `{ id }`, or null for a visitor. It is called before the first flag load, so the first route decision already has its answer (the guard waits for it), and again at every workspace switch. The old workspace's hints are dropped at once and never used for the new one. Fixed hints keep working. A function that throws or answers late fails closed, with a `[bridge]` warning once per session.

### Changed

- **Fixed `bridgeBootstrap({ hints })` now go with the first flag load.** Before, they were set once the client had started, which meant a second load, so the first route check could see results without them.
- **`flags.setHints` is the page's layer, and never changes a route decision.** It adds the page's own hints over the app's (the page wins on a key, and each call replaces the page's layer only). The route guard and the page helper `requireFlag` read auth-core's `flags.forRoutes()` (the results route rules read: app hints only).
- **Hint keys starting with `bridge:` are left out** of every app hint, in the browser and on the server (auth-core alpha.41), with one `[bridge]` warning. They are The Bridge's own facts, worked out by The Bridge.

## [1.0.0-alpha.49] - 2026-12-23

Follows 1.0.0-alpha.48. On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.40 (was alpha.39): the signed-in person's role and privileges (TBP-1367).

### Added

- **The signed-in person's role and privileges (TBP-1367).** `$session.workspace` is now `{ id, standing, role, privileges }`: `role` (`string | null`) and `privileges` (`readonly string[]`), read from the access token by auth-core, again at every renewal and workspace switch, and kept across a reload. With the server sign-in session, `event.locals.bridge.session` (and the layout's `session`) carries them too, from the verified token. On the server, the `Actor` from `require(event)` carries `role` and `privileges` (a job and a key have no role; optional in the type, like `email`, and always set by auth-core). They are for display and the app's own choices: every gate is best made a feature flag, and on the page they are never a security check, because the server always checks again. They change at the next token renewal (minutes), not at once. The `workspace` store is unchanged (its `role` still comes from the person's list of workspaces). The docs and the package's assistant prompts now use the owner's wording for gates. Additive: nothing existing changes.

## [1.0.0-alpha.48] - 2026-12-21

On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.39 (unchanged). Protecting SvelteKit API routes (TBP-1363), as the guide "Protecting SvelteKit API routes" describes.

### Added: `session: true`

- `bridgeHandle({ rules, session: true })` reads the session secret from `BRIDGE_SESSION_SECRET`, as the issuer and the app key are read from `PUBLIC_BRIDGE_ISSUER` and `BRIDGE_APP_KEY`; it refuses to start, naming the variable, when it is empty (never while SvelteKit builds). `session: { secret, base }` works as before and is the way to rotate secrets.
- The rules file may export `defaultAccess` next to `rules`; pass both to `bridgeBootstrap` and `bridgeHandle`.

### Added

- **API routes, form actions and server loads follow the same rules as your pages (TBP-1363).** `bridgeHandle({ rules, defaultAccess })` applies `bridgeBootstrap`'s rules, keys and first-match order (D1) to every request to your server before your code runs, not only to page loads in session mode. Every API route (`+server.ts`) and form action is protected unless a rule makes it public (`{ match: '/api/webhooks/*', public: true }`); a rule's `featureFlag` must be on for the caller. Share one list: `src/lib/bridge.rules.ts`, given to both. A refused API call or form action gets a problem (`application/problem+json`) with the bodies `require(event)` gives: 401 with no token (`WWW-Authenticate: Bearer`) or an ended session (`code: revoked`), 403 `FEATURE_OFF` when the flag is off, 402 `FEATURE_NOT_IN_PLAN` when the flag needs a plan the workspace isn't on (so `bridgeFetch` offers the upgrade), 503 with `Retry-After: 5` while Bridge cannot check the token (a flag Bridge cannot answer for is off, so its route is refused 403, as `require` answers it). In session mode (ssr on) a page or server load is sent to sign-in (307; the page says "Your session ended" when it did), to the rule's `redirectTo` when its flag is off, else 403, and gets 503 while Bridge cannot be reached. A Bridge key on a route whose rule names no flag goes on to the route, where `require(event, { featureFlag })` decides it, as before; a rule's `featureFlag` that is on for the key lets it in. Never refused by the rules: `skip` routes, CORS preflights (`OPTIONS`), the passkey files, and anything while SvelteKit builds.
- **`bridgeHandle({ rules })` is the whole setup.** The issuer comes from `PUBLIC_BRIDGE_ISSUER` and the app key from `BRIDGE_APP_KEY` through SvelteKit's environment (`$env/dynamic/public` and `$env/dynamic/private`; on SvelteKit 3 declare both in `src/env.ts`). An `issuer` or `appKey` you pass still wins. Without an issuer it refuses to start and says how to set one (never while SvelteKit builds).
- **No `app.d.ts` step.** The server entry types `event.locals.bridge` itself (`App.Locals { bridge: BridgeLocals }`), for every app that imports it. An `app.d.ts` that already declares `bridge: BridgeLocals` keeps working.

### Changed

- **Protected by default on the server.** An app whose `bridgeHandle` had no `rules` let every request without a credential reach its routes, which then decided with `require(event)`. Now such a request is refused 401 unless a rule makes the route public (or `defaultAccess: 'public'`): add your public API routes (health checks, webhooks with their own secret) to the rules, or leave them out with `skip`. `require(event)`, `requireFlag`, `flagsFor` and `meter` are unchanged, and so are the refusals `require` gives. While the package is alpha this ships without a deprecation step, as the guide the owner approved describes.
- **A page in session mode whose flag is off and whose rule names no `redirectTo` is refused 403** on the server, as the guide's table says (it was sent to the app's home after sign-in). The browser's guard is unchanged.

### SSR on or off

- **SSR off** (`ssr = false` or adapter-static): `bridgeBootstrap({ rules })` guards the pages in the browser. An app with `+server.ts` routes of its own adds `bridgeHandle({ rules })` without a session (and the app key): the pages call them with `bridgeFetch`, which sends the token, and the rules protect them. SvelteKit as an API only (no pages) is the same.
- **SSR on**: the server session, `bridgeHandle({ rules, session: true })`, and the rules decide pages, server loads, form actions and API routes on the server, while the browser's guard still runs.
- Without the session SvelteKit sends no token with a server load's data request or a form post, so a protected one is refused 401 with a message that says it needs the server session, never sent to sign-in (the browser's guard would send a signed-in person straight back), and a warning says so once per route in development. The page itself stays with `bridgeBootstrap`'s guard.

## [1.0.0-alpha.47] - 2026-12-21

On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.39 (was alpha.38): the server sign-in session's clear answer when Bridge refuses a sign-in (TBP-1355, TBP-1360).

### Fixed

- **A sign-in that Bridge refuses says why (TBP-1355).** With the server sign-in session (`bridgeHandle({ session })`), when Bridge refuses the sign-in request, for example because `https://<your app>/auth/session/callback` is not registered as a sign-in return, `/auth/session/start` now answers 500 `misconfigured` with Bridge's reason and what to fix ("Bridge refused… register <callback>"), and says so in the server log, instead of 503 "Bridge cannot be reached". From auth-core 1.0.0-alpha.39; no change in this package's code.
- **The README's server sign-in session passes a fresh app's type check (TBP-1341).** In an app made by `sv create`, `npm run check` failed on the README's `+layout.server.ts` with `Property 'bridge' does not exist on type 'Locals'`: the README never said to type `locals.bridge`. It now shows the `src/app.d.ts` lines (`interface Locals { bridge: BridgeLocals }`), as the server guide already did. No change in the package's code. The packed-package test now makes its app with Svelte's own starter (sv 0.17 for SvelteKit 2, sv 1 for SvelteKit 3) and runs the starter's `npm run check` on it, on every pull request, before every publish and nightly.

## [1.0.0-alpha.46] - 2026-12-18

On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.38 (was 1.0.0-alpha.37): `signInMismatch` (TBP-1354).

### Added

- **A clear message when the app's sign-in setting and the code disagree (TBP-1354).** Every mode logs one console warning per page load when the app's "Users sign in" setting and the code disagree. **The hosted page is off** while the app is set to sign people in there (whatever the code says): the sign-in pages that would hand over to it show, in development, "This app is set to sign people in on Bridge's hosted page, but that page is off for it. Change Your app → Users sign in → In your app." In production they show only "Sign-in isn't set up yet.", since that hand-over cannot work. **The code passes `hosted`** while the app is set to sign people in on its own pages: in development the sign-in page shows "This app is set to sign people in on your own pages, but this project sends them to Bridge's hosted page. Change Your app → Users sign in → On Bridge's pages, or remove `hosted` from the code." In production nothing changes: the page hands over to Bridge's hosted page exactly as before, and only the console warning says so. Development is Vite's `import.meta.env.DEV`; Bridge's options carry no app mode. Nobody is sent to another page than before; unknown (an older Bridge, an app from before the setting) stays as before. With `hosted` in the code, the sign-in page reads the options before it hands over, in every mode, because a hosted page that is off can only be known from them (in server session mode it used to hand over at once; the first render, on the server too, is the waiting spinner). New message keys `login.notSetUp`, `login.mismatch.hostedPageOff` and `login.mismatch.codeUsesHosted`, in all twelve languages (naming table, "To add").

## [1.0.0-alpha.45] - 2026-12-11

On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.37 (was 1.0.0-alpha.36): the server sign-in session (TBP-1320).

### Added

- **Pages rendered on the server know who is signed in: the server sign-in session (TBP-1318).** `bridgeHandle({ issuer, appKey, session: { secret }, rules, defaultAccess })` answers the session routes under `/auth/session` (`start`, `callback`, `token`, `workspace`, `sign-out`), opens the session on every request (renewing the access token, checking it against the revocation list, writing the two HttpOnly cookies through `event.cookies`), puts the access token on the request as an ordinary bearer, and decides each page load by the same route rules as `bridgeBootstrap` before it loads: a signed-out visitor never gets a protected page's HTML or data. A client-side navigation is decided by the server only for pages with a server load (their data request); a navigation to a page without one is left to the page's own guard. `event.locals.bridge.session` is who is signed in, read from the verified token, never a token; pass it from the root `+layout.server.ts` (`({ locals }) => ({ session: locals.bridge.session })`). `require(event)`, `flagsFor(event)` and `meter` are unchanged, and a request's own bearer or key still wins over the cookies. A write known only by the cookies from another origin is refused `403 cross-site`.
- `bridgeBootstrap({ serverSession })`: the page takes 5-minute access tokens from the app's server (`true`, or the server's `session.base`). On by default once the root `+layout.server.ts` passes the session state. In session mode the sign-in and sign-up pages start each sign-in on the server and sign in on its request (the app's own forms, or Bridge's hosted page); "Sign in with your phone" is not offered there.
- **Sign-in in session mode stays on the app's own forms by default**, as without the session; `hosted` sends it to Bridge's hosted page. Signing in with the app's own forms on the server's request needs Bridge's support for it (TBP-1315): an app that turned Bridge's hosted page off needs TBP-1315 for that, and until then sets the `hosted` option.
- Refusals from `bridgeHandle` carry `code` and `message` (`revoked`, `expired`, …), as auth-core's and bridge-nestjs's do.

### Changed

- **An app with `ssr` on now needs a session secret (Q5).** Session mode is the default for an app that renders pages on the server: `bridgeBootstrap` no longer asks for `export const ssr = false`; a page rendered on the server needs `session: { secret }` in `bridgeHandle` and the session state from `+layout.server.ts`, and says so when they are missing. Without the secret, `bridgeHandle` refuses to start (never while SvelteKit builds). An app with `ssr = false` is unchanged. The secret is the app's own (at least 32 characters, separate from the app key, a list to rotate it). Register `https://<your app>/auth/session/callback` as a sign-in return.
- `BridgeBootstrap` loads the server's data again after a sign-out or a workspace switch in session mode, so the server decides the page again.

### Fixed

- **The revocation timings in the docs match the code.** `strictWrites` and the server guide said writes were checked against a list at most 30 seconds old. The list is polled every 5 seconds and refreshed when more than 10 seconds old, so a refusal comes within about 10 seconds; while Bridge cannot be reached, writes are refused once the list is more than 90 seconds behind and other calls after 5 minutes.

## [1.0.0-alpha.44] - 2026-12-11

On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.36 (was 1.0.0-alpha.34).

### Fixed

- **A workspace key keeps working on the server after its workspace or the app changes plan (TBP-1321, from auth-core).** After a plan change, `require(event)` and the key check in `bridgeHandle` refused that workspace's keys for good with `401 revoked` ("Access to the workspace changed; a new credential is needed."), while Bridge accepted the same key. auth-core 1.0.0-alpha.36 no longer applies billing cutoffs to a key Bridge checks live. A revoked key, a personal key whose maker lost access, and every key of a suspended or deleted workspace are still refused; a person's token is still refused after a plan change until it is renewed. No change in this package's code. auth-core 1.0.0-alpha.35 (management client `packages`, `bridgeClientFetch`) comes along; this package does not use either.

## [1.0.0-alpha.43] - 2026-12-10

On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.34 (unchanged).

### Changed

- **`bridgeHandle` refuses to start without the app key (TBP-1288).** Since auth-core 1.0.0-alpha.34 the revocation list is read with the app key only, so a server without one refused every token, quietly. `bridgeHandle` now throws as the server starts when `appKey` is missing or empty, with `[bridge] bridgeHandle has no app key` and the fix for SvelteKit 3 and 2. It does not throw while SvelteKit builds (prerendering loads the hooks without the server's secrets). Token checks themselves are unchanged. No public name changed.

### Fixed

- **The server docs read the app key the SvelteKit 3 way too (TBP-1288).** On SvelteKit 3, `$env/dynamic/private` and `$app/env/private` hold only the variables `src/env.ts` declares, so `env.BRIDGE_APP_KEY` was empty there even when set. The server guide, the READMEs, the quickstart, the server entry's doc comment and the MCP prompts now show both: on SvelteKit 3, `BRIDGE_APP_KEY: { schema: (value) => value }` in `src/env.ts` (not `{}`, which makes SvelteKit check it during the build, so a build without the secret fails) and `import { BRIDGE_APP_KEY } from '$app/env/private'`; on SvelteKit 2, `$env/dynamic/private` as before.
- The app built from the packed package (TBP-741) now runs `bridgeHandle` with the app key on SvelteKit 2 and 3 and calls an endpoint, and checks that it refuses to start without the key.

## [1.0.0-alpha.42] - 2026-12-10

On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.34 (the revocation list read with the app key, and the `Bridge-Client` header, TBP-1257).

### Changed

- **Package versions come with each request (TBP-1257).** The page's client and `bridgeHandle`'s server name `bridge-svelte` (then auth-core) in the `Bridge-Client` header that auth-core sends with every request carrying a credential; Bridge removed the separate packages report. Takes effect with auth-core 1.0.0-alpha.34, which this release depends on.
- **`bridgeHandle` needs `appKey` to check tokens** once on that auth-core: Bridge serves an app's revocation list to its own key only. The server guide says so.

### Fixed

- **"Email me a code" (or "Email me a sign-in link") under the password form is no longer greyed out (TBP-1284).** It waited greyed for an email address, so it looked switched off on an empty page and stayed so when the browser filled the address in by itself. It is always pressable now; with no address, or one that is not an email, it says so under the email field and puts the cursor there, as the "Sign in" button does (TBP-1103). No public name changed.

## [1.0.0-alpha.41] - 2026-12-10

On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.33 (unchanged).

### Fixed

- **The passkey icon is the size of the other icons (TBP-1284).** 1.0.0-alpha.40 sized FIDO's mark from its SVG's clear space, not the PNG's, so the mark drew about 20% larger than the envelope and building icons. Now 1.12em tall, lined up with them.

## [1.0.0-alpha.40] - 2026-12-10

On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.33 (unchanged).

### Changed

- **"Sign in with a passkey" shows FIDO's passkey icon (TBP-1284).** FIDO Alliance's passkey mark, unchanged: the colour mark where the button's text is dark, FIDO's reverse mark where it is light (a dark scheme, or the primary button with light text). It replaces the drawn key. The passkey icon is a trademark of FIDO Alliance, Inc.
- **A NOTICE file ships with the package,** naming each logo on the sign-in buttons, its owner and its terms (full sources in `provider-logos/SOURCES.md`).

## [1.0.0-alpha.39] - 2026-12-10

On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.33 (unchanged).

### Changed

- **Every provider's button has its logo and follows its brand rules (TBP-1284).** Google, Apple, Microsoft, GitHub, LinkedIn and Facebook each show the provider's own logo file (sources and terms in `provider-logos/SOURCES.md`). Apple is black on a light surface and white on a dark one; Google and Microsoft use their own light and dark fills, borders, text colours and fonts; GitHub, LinkedIn and Facebook sit on the secondary button, GitHub's mark black or white for it. The buttons read the surface they sit on (the card, else the page's colour scheme), so the hosted page's dark scheme gets the dark versions. A theme's tokens change their corner radius only.
- **The web's order is Google, Apple, Microsoft, GitHub, LinkedIn, Facebook,** whatever order Bridge lists them in; the dashboard's switches still decide which show.
- **Each provider's own words.** Microsoft's button says "Sign in with Microsoft". The one-click button after a sign-in found no account says "Sign up with Google / Apple / GitHub / LinkedIn" (was "Create an account with …", which no provider allows), "Continue with Facebook" and "Sign in with Microsoft". `social.createAccount` now says "Sign up with {provider}" in all 12 languages; new message `social.signInWith`.
- **"Sign in with SSO" has a building icon,** like the passkey and email buttons.

### Deprecated

- **`SocialButtons`' `label` is no longer read (TBP-1284):** a provider's button says only the words its provider allows. It stays accepted, with one console warning, and goes in 2.0. Change the words for another language through `messages`.

## [1.0.0-alpha.38] - 2026-12-09

On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.33 (a refusal's `reason` from problem details, TBP-1274). The screens read the problem's `reason` themselves, so an older auth-core works too.

### Fixed

- **Billing's refusals show the plugin's own sentence again (TBP-1274).** Bridge now says a billing refusal in plain words (`detail`) and names its cause in the problem's `reason` (`no_payment_provider`, `no_provider_subscription`, `trial_used`…), instead of a code in front of the words. The plan and add-on screens pick their friendly, translated sentence from that `reason` first ("This add-on can't be added here. Ask the app's team to add it."), and still from the old "code: " prefix while an older Bridge answers. Billing's own refusals for its dashboard (`plan_in_use`, `provider_refused`, `discount`…) show the screen's fallback, as before. The developer reads Billing's words in the console. No new public name.

## [1.0.0-alpha.37] - 2026-12-09

On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.32 (`team.members.actions`, TBP-1253). With an older one the menu and the dialog show every action, as before.

### Changed

- **A member's actions follow Bridge's answer (TBP-1253).** In the team view, a row's menu asks Bridge what the signed-in person may do to that member when it opens (`team.members.actions`): Edit, Disable or Enable and Remove are greyed with Bridge's reason when it says no ("Only an Owner can change, suspend or remove an Owner", "You can't suspend or resume yourself", or that their role is one the person may not give). The Edit dialog's access switch does the same. A refused action ("You can't change this person") shows as Bridge words it. No new public name.

## [1.0.0-alpha.36] - 2026-12-09

On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.31.

### Changed

- **The server follows the revocation list by Bridge's Live notices (TBP-1255, through auth-core).** The app's SvelteKit server holds one connection to Bridge's Live and fetches the list when it changes (a signed-out session is refused within about a second), with a slow safety fetch, instead of asking every few seconds. It polls as before where it cannot hold a connection (edge and serverless), without an app key, or while Live cannot be reached. No change to the package's own API.

## [1.0.0-alpha.35] - 2026-12-09

Needs `@nebulr-group/bridge-auth-core` 1.0.0-alpha.30 (`server.passkeyFiles()`, TBP-1247). With an older auth-core the two paths are left to the app, as before.

### Added

- **Passkeys in the app's own iPhone and Android apps: `bridgeHandle` serves the association files (TBP-1247).** `GET` and `HEAD` on `/.well-known/apple-app-site-association` and `/.well-known/assetlinks.json` answer with the files Bridge builds from the native apps registered in the dashboard: `200`, `application/json`, no redirect, `Cache-Control: public, max-age=300`, wherever the app itself would answer 404, so a route or static file of the app's own still wins (a warning says once when Bridge has a file the app is not serving, and once when the site is not the passkey domain the phones read). Bridge is asked at most once every five minutes, from its public route, without the app key, and in the background once a copy is held; a copy is served for up to a day while Bridge cannot be reached. With no file, the app's 404 stays. New option `passkeyFiles` (default `true`); `false` leaves both paths to the app. New public name in the naming table's "To add" (TBP-840).

## [1.0.0-alpha.34] - 2026-12-09

Needs `@nebulr-group/bridge-auth-core` 1.0.0-alpha.29 (`Plan.features` typed as Bridge sends it, TBP-1258).

### Fixed

- **The plan cards list each plan's features again (TBP-1258).** Bridge's plans answer gives each feature as `{ key, name }`; `<PlanPicker>` read only plain keys, so every card showed no features, on the hosted page and in apps. A card now lists each feature by its name, or its key when it has no name. Plain keys and a map of key to name still read; a key listed twice shows once. No public name changed.

## [1.0.0-alpha.33] - 2026-12-09

Needs `@nebulr-group/bridge-auth-core` 1.0.0-alpha.28 (`team.roles.forAssigning`, TBP-1252).

### Changed

- **The team dialogs' role picker lists every role (TBP-1252).** Edit Member and Add Team Member show each role of the app; those the signed-in person may not assign stay in the list, greyed, with Bridge's one-line reason under them ("Admins can't grant: Manage billing", "Only an Owner can make someone Owner", "You can't change your own role"). The member's own role stays selectable. A refusal from Bridge reads "Can't assign Billing" with the same reason. The picker is a listbox drawn with the `--bridge-*` tokens (arrow keys, Enter, Escape). No new public name: the dialogs ask `team.roles.forAssigning` and show Bridge's answer as it is. The picker's label and "Default role" come from the catalogue in the app's language; the reason lines and the refusal heading are Bridge's own words, in English for now (the server sends them).

## [1.0.0-alpha.32] - 2026-12-09

Needs `@nebulr-group/bridge-auth-core` 1.0.0-alpha.27, as alpha.31.

### Changed

- **The team and billing screens in 12 languages (TBP-1247).** The team panel (`<TeamPanel>`, `<MemberList>`, `<InviteList>`, `<InviteDialog>`, `<EditMemberDialog>`, `<ConfirmDialog>`, `<WorkspaceForm>`, `<ProfileForm>`, `<ActivityList>` and the activity log's words, `whoOf` / `whatOf` / `personWord` / `roleWord`) and the billing screens (`<BridgeBillingRoutes>`, `<PlanPicker>`, `<CurrentPlan>`, `<SubscriptionStatus>`, `<CurrentUsage>`, `<NextInvoice>`, `<Addons>`, `<BillingDetails>`, `<Invoices>`, `<InvoicePrint>`, `<AddCardButton>`, `<BillingPortalButton>`, `<BillingNotice>`, `<CheckoutNotice>`, `<QuotaBanner>`, `<QuotaGate>`, `<UpgradeDialog>`) took their texts from English written into the code. They now come from the plugin's catalogue (411 new keys, `team.*` and `billing.*`), in the app's language, and an app can reword any of them through `messages` like every other text. The English is word for word what the screens showed before. Nothing public changed: a prop with an English default (`heading`, `label`, `appName`, `title`, `message`, `confirmLabel`) still wins when the app passes it; when it does not, the default is the catalogue's text in the screen's language. **The non-English team and billing texts (sv, da, nb, nl, de, fi, fr, es, it, pt, pl) are machine translations waiting for a native speaker's check.** Left in English on purpose: the activity export's CSV column names (a file format other tools read), the names Bridge sends with a member's status or a deletion preview's counts when this version does not know them, and the `name@example.com` / `https://` placeholders.

## [1.0.0-alpha.31] - 2026-12-09

Needs `@nebulr-group/bridge-auth-core` 1.0.0-alpha.27, as alpha.30.

### Added

- **A ready-made profile menu, `<ProfileMenu>` (TBP-1242).** The top-right corner of an app in one line. Signed out: **Sign in** and **Sign up**. Signed in: the person's initials and name; a click opens their name and email, the workspace switch (only with two or more workspaces; the list opens in the menu), **Profile**, **Security**, **Team** (only on the `bridge-team-manage` flag), **Subscription** (only on `bridge-billing-manage`), your own rows and **Sign out**. On a phone-sized screen the initials only and a sheet from the bottom. A standard menu button for the keyboard and screen readers. Drawn with the `--bridge-*` tokens, so it follows the app's theme, dark ones too. Each row opens the package's own page unless the app gives its address (`profileHref`, `securityHref`, `teamHref`, `subscriptionHref`, `signInHref`, `signUpHref`; `null` or `false` hides the row); `teamFlag`, `subscriptionFlag` name other flags; `workspaces`, `redirectTo`, `silent`, `onSignOut` (passed to `<SignOutButton>`), `sheet`, `bind:open`, snippets `items` and `header`, `messages`. Type `MenuHref`. In 12 languages (`profileMenu.*`). The guide's new section "Customise the profile menu" shows how to hide, reorder, add and rename rows, change the look, or build a menu of your own from the same pieces.
- **`/auth/security` and `/auth/team`** in `<BridgeAuthRoutes>` (`AUTH_PAGES` has `security`, `team`): the person's security settings and the team panel, signed in only, the profile menu's Security and Team rows.
- New public names in the naming table's "To add" (TBP-840): `ProfileMenu` and its props, `MenuHref`, the auth pages `security` and `team`.

### Changed

- **The demo's header is `<ProfileMenu>`** (TBP-1242): its Profile, Security and Subscription links moved into the menu, and the workspace switch with them.

## [1.0.0-alpha.30] - 2026-12-08

1.0.0-alpha.29 was never published: its release build failed the SvelteKit 3 check (`require()`'s refusal and an app's own `App.Error`), fixed here. alpha.30 is what alpha.29 would have been, with that fix.

Needs `@nebulr-group/bridge-auth-core` 1.0.0-alpha.27 (the sign-in options' `phoneSignIn`, TBP-1216; `server.require`, naming table D3; `billing.nextInvoice()`, TBP-1221).

### Added

- **"Sign in with your phone" (TBP-1216).** An app that switches it on in Bridge (Authentication › Login) gets it on the ready-made sign-in page as it chose there (the sign-in options' `phoneSignIn`): **as an option**, a "Sign in with your phone" button under the form (not shown on phone-sized screens, as the phone is what approves), and a TV-like screen (no mouse or touch, large) opens on the code with the form one tap away ("Use email instead"); **as the only way**, the code with no form; **link only**, not shown. The sign-in on the way to the code page (`/auth/device`) always shows the form, so the phone that approves signs in as usual. `<BridgeAuthRoutes>` serves `/auth/phone`, straight on the code while it is on. An app that signs in on Bridge's hosted page signs in with the phone in the app itself (TV-like or only way, and `/auth/phone`), approved on Bridge's page. New component **`<DeviceSignIn>`** (exported), the code view: big code, QR code drawn in the page, the address, Copy link, Cancel, waiting, plain errors, and "Signed in as …" (or `onSignedIn`). Props `name` (default: the browser and computer, "Chrome on Mac"; a TV by its kind), `page`, `large`, `heading`, `headingSnippet`, `onUseEmail`, `onSignedIn`, `messages`. In 12 languages. New public names in the naming table (TBP-840, To add): `DeviceSignIn`, the auth page `phone`; auth-core's `SignInOptions.phoneSignIn`.
- **`require(event, { accept, featureFlag, public })` in `@nebulr-group/bridge-svelte/server`, the one server sign-in check (the same name in every Bridge package).** It decides an endpoint as every Bridge backend does: no credential `401` with a message that says which credential the endpoint takes (`accept`: `jwt`, `api_token`, `any`); a key on an endpoint with no `featureFlag` that is not `public` `403 KEY_ROUTE_NOT_OPEN`; a flag that is off `403 FEATURE_OFF` with the flag named (or `402 FEATURE_NOT_IN_PLAN` when the plan is why); `public: true` gives null when no credential came. When a person's token and a key both come to an endpoint for keys only, the key is checked on its own. Type `RequireOptions`.
- **Two theme tokens: border thickness and card corners (TBP-831).** `--bridge-border-width` (default `1px`) sets the thickness of the outline of inputs, buttons, alerts, cards and dialogs, for an app with bold outlined controls; table rows and dividers stay 1px, and the current plan card stays one pixel thicker. `--bridge-card-radius` (default 1.5 × `--bridge-border-radius`, as before) sets the corners of the plan cards, the plan summary and the settings cards, for an app whose cards round differently from its buttons. Nothing changes until an app sets them. New public names, added to the naming table (TBP-840).
- **What the next invoice comes to so far (TBP-1221).** Under the **Usage** card a **Next invoice** card says "Next invoice on Jan 8, 2027: about €24.05 so far, excl. tax" and lists the plan, each add-on (with a deal's discount, "50 % off") and each metered extra ("2 extra × €1.00", €2.00) at the prices Billing charges, the deal discount and the total; with the tax when Billing knows it, otherwise "Excl. tax". An extra nothing prices says why: "Not billed" (a hard limit) or "No price set". It reads the estimate again when a metric's count changes and on every billing change, so it moves with the usage rows. Shows nothing when nothing is billed or for a person without `billing:read`. New: `<NextInvoice heading labels>` (exported, also `class`, `style`), `<BridgeBillingRoutes nextInvoice>` (`false` leaves it off; the card takes `usageLabels`). New public names in the naming table's "To add" (TBP-840).

### Changed

- **"Connected tools" is "Connected devices and tools"** (TBP-1216), and Disconnect disconnects at once, with no confirm. The `tools.confirm` and `tools.cancel` messages are kept, unused, for apps that set them.

### Deprecated

- **`requireActor(event)`** is the older name of `require(event)`; `requireActor(event, { openToKeys: true })` is `require(event, { public: true })`. It still works the same, says so once in the server log, and goes in the next major version.

### Fixed

- **Every Bridge corner follows `--bridge-border-radius` (TBP-831).** The workspace list, the billing notice, the quota banner's button, the paywall panel, backup codes and the device page's warning had fixed corners (or read a `--bridge-radius` that was never a token), so a square app still got rounded pieces. They now derive from `--bridge-border-radius`, the same size as before at its default.
- **`--bridge-paywall-panel-bg` works (TBP-831).** It was documented, but the paywall's panel never read it; the default is unchanged.
- **The look guide for assistants (`mcp/branding-prompt.md`), tried on two apps (TBP-831).** It says where to put the tokens so the sign-in pages get them (a stylesheet the root layout imports, not one page's `<style>`), what to do for an app with no styling (defaults, and tell the developer) or when the developer wants Bridge's look, uses Tailwind v4's `--spacing` correctly, and names every token. The doc check now counts only tokens `styles.css` really reads or sets and that its token list documents, and fails a guide that leaves one out.

## [1.0.0-alpha.28] - 2026-12-08

Needs `@nebulr-group/bridge-auth-core` 1.0.0-alpha.26 (a metric's name in Bridge, TBP-1208).

### Fixed

- **Billing's refusals read as plain sentences (TBP-1205).** On the subscription page a refusal whose message starts with its code ("no-provider-subscription: ...") shows a plain sentence in the app's language: ask the app's team, trial used, free plans used, card needed, payment not completed, invoice email needed. A code not listed shows the screen's fallback; Bridge's exact words go to the console for the developer.

### Added

- **This period's usage, and its cost, on the subscription page (TBP-1208).** Under the current plan a **Usage** card lists each metric the plan counts: what is used of what is included, a bar, and for a metered metric the extra so far ("4 of 3 included · 1 extra · $1.00 on the next invoice"); a hard limit shows "4 of 5" without a price, and a metric without a limit what is used. The rows move live with the same quota updates as `QuotaBanner`. Nothing shows when the plan counts nothing, or for a person who may not read the workspace's billing. New export `<CurrentUsage heading labels>` (also `class`, `style`); `<BridgeBillingRoutes usage usageLabels>` (`usage={false}` leaves it off). Each metric shows by the name set in Bridge (`bridge metric set <key> --name`, read from the quota read's `label` and this period's usage; needs auth-core and Billing that send it), `usageLabels` / `labels` name it in the app's own words instead (`{ qr_codes: 'QR codes' }`), and a metric without a name shows its key as words. New public names, to add to the naming table (TBP-840).

## [1.0.0-alpha.27] - 2026-12-07

Needs `@nebulr-group/bridge-auth-core` 1.0.0-alpha.25 (`deviceSignIn`, TBP-875; the workspace's invoices, billing details and card page, TBP-1015, TBP-1016, TBP-838; add-ons, TBP-819).

### Added

- **Sign-in on a TV, a kiosk or a console: the device page (TBP-875).** `<BridgeAuthRoutes>` serves `/auth/device` (`<DeviceApproval>`, also exported): the signed-in person types the code a device shows, or finds it filled in from the device's QR code (`?code=`), sees "“Living room TV” wants to sign in as you" with the code and the warning to approve only a code they started, and allows or denies it in their own session. Signed out, they sign in first and come back. The device uses auth-core's `deviceSignIn.start({ name, page: 'https://your.app/auth/device' })`. In 12 languages. New public names: to add to the naming table (TBP-840): `DeviceApproval`, the auth page `device`.
- **Connected tools list devices.** A device that signed in with a short code and named itself shows by its name, as "Device", and can be disconnected there like a tool.
- **Add-ons on the subscription page (TBP-819).** `<Addons heading>` lists the add-ons the app sells under the current plan, with Add and Remove (a paid one ends at the end of the period, and the row says when); `<BridgeBillingRoutes addons={false}>` leaves it off. New exports `Addons`, the `addons` store, and the types `Addon` and `WorkspaceAddon` (auth-core's). Needs auth-core with `billing.addons`, `addAddon` and `removeAddon`.
- **Invoices, billing details and "Add a card" on the subscription page (TBP-1016).** `<BridgeBillingRoutes>` now shows, under the plans: **Billing details** (company name, address, VAT number, invoice email; a form with Save for people with the `billingManage` flag, read-only for others; "Changes apply from the next invoice", and whether the payment provider or the app emails the invoices) and **Invoices** (number, period, amount, status: Open, Issued, Paid, Overdue, Given up, Void). A row opens the invoice the issuing system made, in a new tab, or else a printable page of that period's billing details at `<billing base>/invoices/<id>` (lines, discounts, tax, totals and the buyer, marked "Not an invoice: billing details for your records", with Print; printing hides everything else). While a workspace waits for a card, "Add a card" (looks like "Manage billing") opens the payment provider's card page and confirms the card on return (`stripe_card_saved=1`); `<CheckoutNotice>` leaves that return to it. Each section has a `data-bridge-*` hook for tests. They read and write through auth-core's billing client (`billing.invoices`, `invoice`, `details`, `updateDetails`, `cardSetup`), so they need an auth-core with those calls. English only, as the other billing components. New public names, to add to the naming table (TBP-840): components `Invoices`, `BillingDetails`, `InvoicePrint`, `AddCardButton`; Types `Invoice`, `InvoiceLine`, `InvoiceStatus` and `PaysBy` are auth-core's, re-exported.

## [1.0.0-alpha.26] - 2026-12-07

Needs `@nebulr-group/bridge-auth-core` 1.0.0-alpha.24 (`team.workspace.restore` and `Workspace.deleteAt`, TBP-1165; `flags.forWorkspace`, TBP-339; the 10-second call limit, TBP-1041; the payment lock read once, TBP-1040).

### Added

- **An Owner is told their workspace is scheduled for deletion, with the date and Restore (TBP-1165, owner 7 Dec 2026).** `<BridgeBootstrap>` shows, above every page, "This workspace is scheduled for deletion on <date>. Restore it to keep it." with a Restore button, while the session's workspace waits to be deleted (only its Owners can be in it then). Restore brings it back at once: the session is renewed, writes work again and the notice goes, with a short "The workspace was restored." A write refused while it waits says "Restore it to make changes" instead of a generic error. In all 12 languages. New prop `deletionNotice` (default true) on `<BridgeBootstrap>`: to add to the naming table (TBP-840).

### Changed

- **Supported versions, stated and proven (TBP-825, TBP-823).** The READMEs say "SvelteKit 2 and 3, with Svelte 5" with the peer ranges, and a test keeps them equal. The quickstart shows what differs in your app on SvelteKit 3 (settings in the `sveltekit()` Vite plugin, `$app/tsconfig`, `#lib`, `src/env.ts`). Every pull request and every publish runs the type check, the unit tests and the demo build on SvelteKit 2 and 3.
- **A release is built into a real app before it is published (TBP-741).** CI packs the package, installs it into a small SvelteKit 2 and SvelteKit 3 app, builds and starts each, and runs a short browser smoke test; a tag publishes only when both pass. A file with merge-conflict markers fails the build first.

### Fixed

- **The Activity tab names the person Bridge or a key acted for (TBP-1184).** When Bridge itself or an API key did something on someone's behalf, What now says for whom.
- **A person's write behind `requireFlag` asks Bridge for flags once (TBP-1040).** `bridgeHandle` kept only the caller from the workspace check and threw away the flag results it had read, so `locals.flags()` asked Bridge again. A read with no hints now uses those results, as bridge-nestjs does; a read with hints still asks Bridge with them.
- **The new-password hint says the app's real minimum (TBP-1042).** The hint in the new-password fields (sign-up, set password, the email link's password step) always said "At least 8 characters", while the recommended and compliance presets ask for 12 and strict for 15. It now shows the app's minimum in the checklist's own words (`rules.minLength`), in all 12 languages. auth-core's `placeholder.newPassword` is no longer read by these screens.
- **The cursor goes to the code field, and stays there after a wrong code (TBP-1043).** On the email code screen (sign-in, sign-up and forgot password by code) nothing put the cursor in the code field, and a wrong code took it away (the field is disabled while the code is checked). `EmailCodeScreen` now focuses the code field when it opens, after a refused code once the field takes input again, and after a new code is sent. The error was already an alert the field points to.
- **The emailed code is a fallback, not a way of your own (TBP-1164).** In the security settings, beside an authenticator app or a phone the emailed code is a line ("We can also email you a code"), no longer a listed way with "Used first". Works with Bridge as it is; no auth-core change, no new public names. A new message, `security.emailFallback`, in all 12 languages.

## [1.0.0-alpha.25] - 2026-12-03

Needs `@nebulr-group/bridge-auth-core` 1.0.0-alpha.22 (`workspaces.leave`, TBP-1148).

### Added

- **My profile shows Connected tools and "Remove my user" (TBP-1148).** `<MyProfile>` (also the dashboard's "Your account") shows the person's connected tools (the ready-made `<ConnectedTools>`, unchanged) and, last, "Remove my user from <workspace>": it removes their user from the workspace they are signed in to only, says so, asks again and for a recent sign-in, refuses the only Owner naming the workspace, then signs them out with a short notice. In all 12 languages. Needs the auth-core alpha with `workspaces.leave`. No new public names.

## [1.0.0-alpha.24] - 2026-12-03

Needs `@nebulr-group/bridge-auth-core` 1.0.0-alpha.21 (a remembered device at passkey, social and company sign-ins, TBP-1144).

### Fixed

- **Two-step follows its ways.** In the security settings, adding the first second-step way turns two-step on, and with none set up the section says to add one (TBP-1143).
- **One Password section.** Set a password when there is none; Change, the emailed link and Remove when there is one (TBP-1141).
- **Code boxes.** The first box has the cursor, a refused code is said under the boxes, and the next code can be typed at once, in every code entry (TBP-1142).
- **The passkey offer's links.** "Not now" and "Don't ask again" stand apart, a dot between them, each a 44 px tap target (TBP-1129).

## [1.0.0-alpha.23] - 2026-12-03

Needs `@nebulr-group/bridge-auth-core` 1.0.0-alpha.20 (fixes round 1: the activity flag and filters, TBP-1098; a server says its packages, TBP-1048; the password strength meter switch, TBP-1086; leaked passwords, TBP-1046).

### Added

- **The team panel's Activity tab, for those who may read it.** `<TeamPanel showActivityTab />` now shows the tab only to those the `auditRead` flag lets read the workspace's activity (standard flag `bridge-audit-read`: by default Owner and Admin; name your own in `flags.auditRead`); other members never see it. In the tab: a person filter (a click on a name keeps only that person), a From and To date, and Export CSV of everything the filters keep. Needs the auth-core alpha that follows 1.0.0-alpha.19 (TBP-1098).
- **The password strength meter can be left out (TBP-1086).** `SignUpForm`, `SetPassword` and `VerifyEmail` take `passwordStrength` (default `true`); the meter is also left out when the app hides it in its settings (sign-in options' `password.strengthMeter: false`, needs `@nebulr-group/bridge-auth-core` with `PasswordRules.strengthMeter`; an older Bridge shows it as before). `PasswordStrength` is exported as a component of its own, its `t` now optional. Nothing removed or renamed.
- **Forms drawn as a preview (TBP-1083).** `SignInForm`, `SignUpForm` and `ForgotPassword` take `preview` (the app's sign-in options, as `signIn.options()` answers them; `SignUpForm` also `previewFields`): the form is drawn for those options and asks Bridge for nothing, starts no passkey wait and loads no bot check. The dashboard's sign-in page preview draws the real forms this way. `CheckYourEmail` (the "Check your email" step `SignUpForm` shows once its link is sent) is exported. Nothing changes without these props.
- **Leaked passwords said as they are typed.** Where a new password is chosen, on an app set to Warn (the default) or Block, a password that meets the rules is checked against public leaks a moment after the last key: on Warn one line says "This password has appeared in a data leak." and the person goes on; on Block it says to choose another, and Bridge refuses it under the field. Off checks nothing. Existing apps on Refuse are on Block; all others on Warn. Needs `@nebulr-group/bridge-auth-core` with `password.leaked`; an older one checks nothing here.
- **A ready-made profile page.** `<BridgeAuthRoutes>` serves `/auth/profile`: `<MyProfile>` with its Security settings (two-step verification, passkeys, change or set the password). Signed out, the person signs in first and comes back to it. An app with its own profile page is not changed (TBP-1074).

### Fixed

- **No guessed form while the app's options load (TBP-1083).** `SignInForm`, `SignUpForm` and `ForgotPassword` show their heading and a spinner until the app's sign-in options are read (or could not be), instead of a form with guessed ways in: a code app no longer shows a password field or "Send reset link" for a moment, and the providers no longer appear late. An invite and a `preview` are drawn at once. No new names.
- **Passkeys and password explain themselves.** The passkey name field is labelled ("Name this passkey (e.g. Work laptop)"); when this device already has a passkey, the button reads "Add a passkey on another device or security key" and says what to do, under the button. Someone with no password sees "Set a password" by an emailed link instead of "Change password" with a current-password field (TBP-1075).
- **Enter always signs in (TBP-1103).** The sign-in, sign-up, forgot-password, code, set-password, change-password and hand-off forms never grey out their submit button while a field looks empty: a browser that fills saved details in by itself (Chrome, as the page loads) does not tell the page until a key is pressed, so Enter did nothing. Each form now reads its fields when it is sent. A passkey autofill wait starts once per page, and a sign-in form that goes away no longer ends the wait of the one that replaced it.
- **The terms line where a provider makes the account (TBP-1081).** When a sign-in with Google (or another provider) finds no account, `SignInForm` offers "Create an account with Google"; that button makes an account, so it now shows the app's terms line under it, as `SignUpForm` does, and Bridge records the acceptance as for any sign-up. No new names.

### Changed

- **The ready-made sign-in forms have a sensible look of their own (TBP-1053).** With the stylesheet imported, every sign-in page (the app's own and the hosted page alike) draws one heading size, labels and links a step heavier than the text (`--bridge-font-weight-label`), fields at the body's text size (a phone no longer zooms into them), and every way to sign in as a real button of one height (44 px) with a border that reads as a button; "Sign in with a passkey" and the email sign-in carry an icon. The "or" line takes the border colour. The tokens and the app's own CSS still win; leaving out the import keeps the components unstyled. Nothing removed or renamed.
- **Our own messages under each field, not the browser's bubble (TBP-1085).** Every form above sets `novalidate`; pressed (a click or Enter), it says under each field what blocks it ("Enter your password.", "Company size must be a whole number."), moves the cursor there, and sends nothing until it is right. Bridge's answers about a field (a wrong current password, a password used recently, a leaked password, the app's password rules) show under that field too. Optional fields say "(optional)" after the label; required fields carry no mark. The app's own fields show their label with a capital; number fields take only numbers as you type (`inputmode`, no spinner). `data-bridge-password-change-error` stays on the change-password messages.
- **The same on the second step, "confirm it is you", security settings and the profile (TBP-1085).** `SecondStepForm` (the code, a recovery code, a backup code, the phone to set up), `RecheckDialog`'s password, `SecuritySettings`' authenticator and phone codes and its phone number, `MyProfile` (its own fields and phone, and a new email in `EmailSettings`), `PasskeyManager`'s rename, and the team forms (`ProfileForm`, `WorkspaceForm`, `InviteDialog`) never grey out their button waiting for a field, say under the field what blocks it, and show the busy state on Enter as on a click. `MyProfile`'s number fields take only numbers (no spinner). `PhoneInput` takes two optional props: `name` (so a form can move the cursor to it) and `problem` (the form's own message, said under the field in place of its own). Nothing removed or renamed.
- **No "Email me a link to set up a passkey" on the sign-in form (TBP-1054).** `SignInForm` keeps one order: the email form, "or", "Sign in with a passkey", the email sign-in, providers, then sign-up; the loose setup link under the passkey button is gone (owner, 2 Dec 2026). A person without a passkey signs in another way and is then offered one. `passkeys.setupLink` in the client, the `/auth/passkey-setup` page and the `passkey.setupLinkSend` / `passkey.setupLinkSent` message keys stay, so an app that asks for the link itself, and links already sent, keep working.
- **One short password hint, not a list of rules (TBP-1045).** Where a new password is chosen, one grey line gives the main rule ("At least 12 characters") before anything is typed, and then only the first rule the password still breaks ("Add a number."). The strength meter stays.

## [1.0.0-alpha.22] - 2026-11-30

Needs `@nebulr-group/bridge-auth-core` 1.0.0-alpha.19 (the revocation list every 5 s while checked, TBP-1025; flags read once on a signed-in page load, TBP-1027).

### Fixed

- **The plan box waits quietly in a hidden tab.** While an upgrade waits for its payment, `CurrentPlan` asks Bridge nothing while its tab is hidden, and once as soon as it is shown again (it asked every 30 seconds for as long as the tab stayed open).

## [1.0.0-alpha.21] - 2026-11-30

Needs `@nebulr-group/bridge-auth-core` 1.0.0-alpha.18 (`activity.list`, `signUp.fields`, sign-in by username).

### Added

- **The app's user fields on the sign-up form.** `SignUpForm` asks the built-in fields the app turns on (names, username, phone number; optional or required) and the app's own fields; on an app whose people sign in with a username, the sign-in and forgot-password forms ask for it.
- **The person's own settings as cards.** `SecuritySettings`, `ChangePassword`, `PasskeyManager`, `ConnectedTools` and `DeleteAccount` are card sections, as the dashboard draws its settings; `data-bridge-plain` switches the look off. Inside `<MyProfile>` they draw no second card.
- **The workspace's sign-in code.** The code screen shows a workspace's own sign-in code requirement, and the team panel has the Owner's "Require sign-in by code" switch.
- The plugin tells Bridge its version with auth-core's, once per start, for the app's command center.
- **The team panel's Activity tab.** `<TeamPanel showActivityTab />` adds Activity after Invites (off by default, so an app that changes nothing looks the same): the workspace's audit log, newest first, When / Who / What in plain words for Bridge's event types (an app's own `app.*` events by their name), a search by name, email or event, and Show more. It says "Workspace Activity" or "Your Activity" by the scope Bridge answered. Also `<ActivityList>` alone, and `whatOf` / `whoOf` for your own view. Needs the auth-core that carries `activity.list`.

### Fixed

- One "or" between the email form and the sign-in buttons. Every message box and field error keeps the same space around it. My profile's selects look like its fields.
- The hosted page's hand-off to the app asks again while the page is still there.

## [1.0.0-alpha.20] - 2026-11-30

Needs `@nebulr-group/bridge-auth-core` 1.0.0-alpha.17, which carries `passkeyHandOver`, `usable`, `confirmReturn`, `isPasswordChangeRequired`, `emailCode`, `security`, `codeRefusal` and `isPasswordExpired` (M42), and `language`, `links.preview` and `logout()` (M45).

### Fixed

- **Sign-in problems at startup never break a page.** A page that is public and gated by no flag (a rule with `public: true`, or any page with `defaultAccess: 'public'`) now shows at once and waits for nothing the sign-in startup does: before, every page waited for Bridge to answer, up to 8 seconds when Bridge did not. Any failure the guard does not expect is taken as a signed-out visitor, so a page that needs sign-in sends the visitor to sign in instead of failing. Refused or failed renewals, an unreachable Bridge and failing flags were already handled and are now held by a test.

### Added

- **My profile** (needs `@nebulr-group/bridge-auth-core` with `emailChange`; not yet released). `<MyProfile>` is a ready-made page in two parts and Security settings:
  - Details: the names (`names={false}` for an app that collects none), the app's own fields Bridge sends with the profile (read-only where the app keeps them; a value Bridge refuses shows Bridge's message under its own field; a number field's value is sent as text), and the person's own language, one of the 12 screen languages, saved with `me.update({ language })`. A saved change shows at once: the page switches language, and `<ProfileName>` and every `me` reader see the new values. `onLanguageChange` lets the app switch its own language too; `setUserLocale` makes the person's language apply where the app set none.
  - Email (`<EmailSettings>`): "Change email" asks for a recent sign-in when Bridge wants one (the "confirm it is you" dialog), then shows the change waiting for the current inbox, then the new one, with "Cancel the change". An address that Google or a company's sign-in manages shows "Managed by Google", read-only.
  - Security settings (`<ProfileSecuritySettings>`; `<SecuritySettings>` is the two-step settings component below): a link to set a new password, and `<PasskeyManager>` when the app offers passkeys; `securityExtra` adds more below them.
  - The email change's links land on two new auth pages, `email-change` and `email-revert` (`<EmailChangeLanding>`), on the app's `[...bridge]` route and Bridge's hosted page: one button confirms, and "This wasn't me" puts the old address back and signs every device out.
  - All new copy in the 12 languages.
- `<PasskeyManager>` asks the person to confirm it is them when Bridge wants a recent sign-in to add or remove a passkey, then goes on; it takes `locale`.
- `<ProfileName>` has render tests: it shows the name, or the address while there is none, never nothing.
- The demo's Playwright suite runs in WebKit and Firefox too.
- **Login security on the sign-in screens** (needs `@nebulr-group/bridge-auth-core` with the login-security kinds; not yet released).
  - A suspended person sees "Your account has been suspended" with the app's own support contact (`supportContact` from the sign-in options: a mailto link for an email address, a link for an https address).
  - A sign-up from a blocked email domain is refused on the first screen ("Sign-ups from this email domain aren't allowed"); a throwaway address on Block gets "Please use a permanent email address".
  - The invisible bot check: when the sign-in options carry `botCheck` (sign-up protection on Block), `SignUpForm` loads Cloudflare Turnstile from challenges.cloudflare.com, only then, and sends its answer with the sign-up. Never on an invite, social or company sign-in. The form also sends how long it took and a hidden field people never see.
  - Leaked passwords: on Warn, sign-up, the sign-up link's password step and the reset page offer "Use it anyway"; after signing in with a leaked password a change step offers the link to set a new one, with "Not now". On Refuse the sign-in form asks for a new password through that link before anyone is signed in.
  - A password strength meter (weak / fair / strong) on every screen that sets a password, never "strong" for a password the app's rules refuse. The estimator (`@zxcvbn-ts`) loads the first time a password is typed.
  - A repeat sign-up at the app's workspace limit: the sign-up link's page says "You already have an account, so we signed you in", then the usual workspace pick.
  - All new copy in the 12 languages.
- **Email codes.** On an app set to codes, the sign-in form offers "Email me a code" instead of the link (link apps are unchanged): a code screen (`<EmailCodeScreen>`) with the address partly hidden, a six-digit field, "Send a new code" after its 60-second countdown, "Wrong email?", and "Wrong code, N tries left" or "This code has expired". Sign-up asks for the address, then the code, then the password against the app's checklist. Forgot password goes code, "Choose a new password" with the checklist, then "Password changed": a code reset never signs in.
- **`<CodeInput>`.** One input drawn as six boxes: `inputmode="numeric"`, `autocomplete="one-time-code"`, a pasted code keeps its digits, one label for screen readers.
- **The second step's ways.** `<SecondStepForm>` asks for the authenticator app's code, an email code or a text, with "Use another way" (the other ways and a recovery code), "Remember this device for N days", and, the first time, setting up an authenticator app (a QR code drawn in the page by a small built-in encoder, `encodeQr`, no new dependency, and the key to type) or a phone. Recovery codes are shown once (`<RecoveryCodes>`: copy, download, print, "I've saved these"). An older Bridge's text message and backup code work as before.
- **`<SecuritySettings>`.** Two-step verification for the signed-in person: whether it is on, the ways set up and which is used first ("Use first"), adding an authenticator app or a phone, removing one, turning it on for themselves, new recovery codes, forgetting remembered devices, and the note that an authenticator app is the strongest choice. Every change goes through the recheck dialog. With it, `<ChangePassword>`: the current password, the new one against the checklist, and "You've used this password recently" from the app's history.
- **Expired passwords.** A sign-in with an expired password says "Your password has expired. We've sent you a link to choose a new one." (12 languages, as all the new copy).
- **The app's own sign-in path, `/auth/login`, is served.** It is the page Bridge's "Your app" settings default to, and the address email links and sign-outs name when users sign in in the app; it serves the sign-in page next to `/auth/sign-in`.
- **Passkeys on the app's own domain.** On Bridge's own pages, "Sign in with a passkey" takes the person to the app's sign-in page, where the browser offers their passkey (Bridge's `passkey_on_app_page`); the wait for the autofill list on Bridge's page never sends the browser away. `<PasskeyManager>` tells the person about passkeys made on the old page (they no longer work, and a new one can be added next to them).
- **A Continue button for returns to localhost.** When Bridge asks for a click before a sign-in goes back to the person's own machine (an app in production), the sign-in form and the sign-in and sign-up link pages show a Continue button instead of going back by themselves.
- **Passwords that must change.** A sign-in with the right password that no longer meets the app's rules (an app that went to production) shows "Choose a new password": the link Bridge emailed opens the set-password page, with a button to send it again.
- **Users sign in where the app says.** With the app's "Users sign in" set to Bridge's pages, `<BridgeAuthRoutes>` hands sign-in and sign-up over to the hosted page (returning to the app's return path, also served at `/auth/oauth-callback`), and `<SignOutButton>` lands on the hosted page; set to the app, Bridge's own page (`handoff.requests`) sends visitors with no sign-in request to the app's sign-in page. No code change either way.
- **A password checklist.** The set-password and sign-up forms show the app's rules before anyone types and tick them as the person types; "not a common password" and "not the app's name" are checked by Bridge on save. A refused password names its rules.
- **Passkeys.** `<PasskeyManager>` shows the provider's name and icon and renames a passkey; a key without a PIN or fingerprint gets a clear message.
- **Allow AI assistants.** `<WorkspaceForm>` shows the workspace's Owner an "Allow AI assistants" switch (Accounts' `assistants`, on by default), saved as soon as it is switched; Bridge refuses anyone else. Not shown by a Bridge whose workspace has no such field.
- **Connected tools.** `<ConnectedTools>`, a ready-made section for the Security settings next to `<PasskeyManager>`: the AI assistants and command-line tools signed in to the person's account (name, kind, workspace, connected, last used), each disconnected after a confirm. A server that does not say which sessions are tools: the section is not shown. The demo app has it under Settings → Security.
- **Social sign-in.** "Create an account with Google" (or the provider used) after a social sign-in with no account, when the app takes sign-ups; named messages for Microsoft's "who can sign in" and its setup errors; "<Provider> is now connected to your account" after linking.

- **Email links open on a page with one button, and nothing is used until it is pressed.** The sign-up and sign-in link pages look at the link with `links.preview` and show one button ("Confirm my email", "Sign in"), so a mail scanner that opens the link first spoils nothing; the password and passkey pages use the link only when their own button is pressed. A used or expired link says so, with a way to get a new one. The link format stays `#bridge=<step>&token=<secret>`, and links sent before keep working. The pages tell the browser not to pass their address on to other sites.
- **The terms line on sign-up.** When the app's sign-in options list `signUpNotice`, `<SignUpForm>` (and an invite's sign-up) shows "By continuing you accept [app]'s Terms of Service and Privacy Policy" under the form, linked to the app's own pages, in the app's language. `<TermsNotice>` is there for forms of your own. Nothing is shown when the app switched the line off or has only placeholder pages.
- **Emails come in the language of the screen.** Sign-up, sign-in link, password recovery and passkey setup requests carry the app's `locale` (English when none is set), so Bridge writes the email in it.
- **Signing out keeps people in the app, or where you choose.** `<SignOutButton>` and `logout()` sign out here, in every tab and at Bridge, then go where the app's settings on Bridge say (its sign-out address, or Bridge's sign-in page when its users sign in there; else the app's own sign-in page, `auth.afterSignOut`), to `redirectTo` (only this page's address or one of the app's browser origins as Bridge lists them, with no list in the app's code: `auth.appOrigins` is deprecated and read for one more release; any other address is refused and the default is used), or stay (`silent`: no page reload, your page shows its own signed-out view). The sign-out event reaches everything that listens in every case. The guides use the new options.
- **Phone number fields have a country picker.** `<PhoneInput>` shows the country's flag (an image, so it shows on Windows too) and calling code next to the number; clicking it opens every country with a search (by name, English name, country code or a calling code such as `+44`). The country to start on comes only from the browser's language and region settings, never from a location. A number is typed with or without the leading 0 and saved as the full international number; a number pasted with `+` switches the flag; a number that cannot exist for the chosen country is caught before it is saved or a code is sent. The profile form and the phone setup of the text-message second step (`<SecondStepForm>`) use it. New dependencies: `libphonenumber-js` and `country-flag-icons` (the flags load only when the picker is used).
- **The email typed on sign-in carries to Forgot password.** It shows in the field there and can be changed; opening Forgot password directly shows an empty field, and the email is never put in the web address (`carryEmail` / `takeCarriedEmail` for sign-in pages of your own).
- **Enter submits every sign-in form, once.** The forms that let a second press through while they were sending (the password step of an email link, the profile form) now stop it, and a test holds every end-user screen, the second step's code, backup-code and phone forms included: each field is in a form with a submit button, and nothing submits by itself.

## [1.0.0-alpha.19] - Unreleased

Needs `@nebulr-group/bridge-auth-core` 1.0.0-alpha.16.

### Added

- **The app's logo shows above the sign-in and sign-up forms.** `SignInForm` and `SignUpForm` draw the logo uploaded in the app's App Properties (the sign-in options carry it as `app.logo`), above the heading. An app with no logo shows none. `showLogo={false}` leaves it out when your page draws the logo itself.

## [1.0.0-alpha.18] - Unreleased

Needs `@nebulr-group/bridge-auth-core` 1.0.0-alpha.16.

### Added

- **SvelteKit 3.** The plugin installs and runs on SvelteKit 2 and 3 (`@sveltejs/kit` `^2.0.0 || ^3.0.0`; SvelteKit 3 brings Vite 8 and `@sveltejs/vite-plugin-svelte` 7). Before, a new SvelteKit app failed the install on the peer range.
- **Checkout comes back to your subscription page.** The plugin sends its own subscription page as the return address; Bridge accepts it on the app's registered browser addresses. The address set in the dashboard stays an optional override, so an app no longer has to set one before its first paid upgrade.
- **A plan change on its way stays on the page.** The current-plan box says "Pro until 24 Dec 2026, then Free" for a downgrade (with a "Keep Pro" button; the Free card says when it starts), and "Upgrading to Mega… confirming your payment" with a spinner for an upgrade until the payment is confirmed, then "You're on Mega now". A bank asking for confirmation or a failed payment says so with one button. `<CurrentPlan>` is the box.
- **A "Back" link on the billing pages**, to `/` by default: `billing: { back: '/dashboard' }`, or `back: false` for none.
- **Social sign-in buttons.** `SignInForm` and `SignUpForm` show "Continue with …" for the providers the app offers, and `SignInForm` finishes the provider's answer when it comes back. `SocialButtons` on its own for a page of your own.
- **The text-message second step.** Every sign-in form asks for the code texted to the person's phone when their workspace requires it, sets up the number the first time and shows the backup code once. `SecondStepForm` on its own.
- **A social sign-up with an address the provider did not confirm (Facebook) shows "check your email"** on `SignInForm`, the step a password sign-up shows, and finishes through the email link as it does (`CheckYourEmail`).

### Changed

- **An app with no font of its own no longer shows Bridge in the browser's serif.** Bridge still inherits your app's font. Only when your page's `<body>` is in the browser's default font (Times) does `bridgeBootstrap` give Bridge a system font stack (`system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`). The new `--bridge-font-family` token sets Bridge's font when it should differ from your app's.
- **No separate success page after checkout.** Stripe returns to the subscription page, which confirms the payment there and shows the same banner as a Free plan pick. `/subscription/success` stays only as a redirect to the subscription page, for old links. The `redirectTo` prop of `<BridgeBillingRoutes>` (the success page's Continue) is gone.
- **A checkout that cannot start because of the app's setup** shows the person a plain message, and the developer the exact words with the fix in the browser console (and in the app's log in the dashboard), not Bridge's developer text on the page.
- Choosing the plan the workspace holds while a downgrade waits (`billing.keepPlan`) drops the downgrade.

## [1.0.0-alpha.17] - Unreleased

Needs `@nebulr-group/bridge-auth-core` 1.0.0-alpha.15.

### Added

- **Plan-specific sign-up links.** `<SignUpForm plan="pro">` signs the person up on that plan; without the prop the form takes `signupPlan` (or `plan`) from the page's address, as today's signup links carry it, and `currency`/`interval` (default: `signupCurrency` and `signupRecurrenceInterval`) pick one of its prices. Bridge applies a plan the app offers and ignores any other.
- **Login and signup links to Bridge's hosted page land in the app.** Opened directly, the hosted page sends the browser to the app's default sign-in return with the app's issuer. In hosted mode the callback page then starts the app's own sign-in (on the sign-up form, with the plan, for a signup link); otherwise it opens the app's own sign-in or sign-up page.

## [1.0.0-alpha.16] - Unreleased

Needs `@nebulr-group/bridge-auth-core` 1.0.0-alpha.14.

### Added

- **A key can name the workspace whose plan its flag results use.** A request with an app key and a `Bridge-Workspace` header (or `x-tenant-id`, as the 0.x versions took it) gets the flag results of that workspace from `requireFlag` and `locals.bridge.flags`. Only a valid workspace id is passed on; a key that names none, or an invalid one, gets its own results as before. A person's request is not affected.
- **The password at the email link.** A sign-up started with no password on an app that takes passwords asks the person for one when they open the email link (`<VerifyEmail>`), under the app's rules, then finishes; the link stays usable until then. Needs the auth-core release with `signUp.finish(token, password)`.
- **`<SignUpForm attribution={…}>`** sends where the visit came from (campaign tags and the visitor's marketing consent) with the sign-up; give a value or a function read when the form is sent. Sent from the auth-core release that takes `signUp.start({ attribution })`; an older one leaves it out.

## [1.0.0-alpha.15] - unreleased

Needs `@nebulr-group/bridge-auth-core` 1.0.0-alpha.13, which evaluates flags for keys (`flags.forRequest` with an `x-api-key`).

### Added

- **A key passes a flag gate when its privileges match the flag's rule.** A request that carries a Bridge key now gets its flag results from Bridge for that key (before, only a person's token did, so every key failed every flag). The new `requireFlag(event, 'reports')` in `+server.ts` gives the caller, a 401 without one, and a 403 when the flag is off for them. For a key that means its privileges do not match the flag's rule.

### Changed

- **Breaking: endpoints are protected against keys by default.** A request that comes with a Bridge key is answered 403 by `requireActor(event)` and `meter(event, ...)`, and `event.locals.bridge.actor` is `null` for it, unless the endpoint lets keys in. Before, any valid key passed any endpoint that only called `requireActor`. Let a key in by gating the endpoint with `requireFlag(event, 'your-flag')`, or mark an endpoint that is meant for every valid key as open: `requireActor(event, { openToKeys: true })`. People's requests behave as before, and a route in `skip` is still left alone.

## [1.0.0-alpha.14] - unreleased

Needs `@nebulr-group/bridge-auth-core` 1.0.0-alpha.12, which reads the lock after a lock even while Bridge still refuses the renewed token.

### Fixed

- **A workspace locked for payment keeps its page.** The route guard no longer sends a locked workspace to the plan page (the paywall); it stays where it is and `<BillingNotice mode="hard" />` shows the lock screen, and recovers by itself once the workspace is unlocked. A workspace with no plan still goes to the plan page.

## [1.0.0-alpha.13] - unreleased

Needs `@nebulr-group/bridge-auth-core` 1.0.0-alpha.11, which has plan limits, entitlements and the billing lock.

### Added

- **`QuotaGate`, `Entitled` and `$entitlements`.** `<QuotaGate metric>` disables the actions inside once a metric is at its hard limit and shows an upgrade line; `<Entitled to>` shows its content when the plan has a feature; `$entitlements.can(key)` reads the same, from the flag `bridge:billing.entitlement.<key>`, fail-closed until Bridge has answered (`$entitlements.ready`).
- **`useQuota(metric)` has the numbers as properties:** `loading`, `unlimited`, `used`, `limit`, `remaining`, `warningLevel`, `kind` and `snapshot` (with `policy`). It is still a store, `$useQuota`, with `{ used, limit, ratio, state }`.
- **The billing lock.** `<BillingNotice mode="hard" />` blocks the page while the workspace is locked for payment; the lock shows to every person and at once when your API answers a change with its 402 through `bridgeFetch`. `$billingGate` and `$billingLocked` give it as stores.
- **`onBridgeQuotaExceeded(handler)`** runs for each limit your API refuses through `bridgeFetch`, for an app with its own dialog.
- `BridgeBillingNotice`, `BridgeQuotaBanner` and `BridgeUpgradeDialog` are other names for `BillingNotice`, `QuotaBanner` and `UpgradeDialog`.

### Changed

- **`QuotaBanner` and `useQuota` read Bridge's quota numbers** and follow quota and plan changes live, instead of the period's usage read once. The banner shows from 80%, says "limit reached" at the limit, and shows a metered limit's overage. `onActionClick` receives the quota snapshot.
- The type `QuotaState` is now what `useQuota` returns; the former `'ok' | 'near' | 'over'` is `QuotaLevel`.

## [1.0.0-alpha.12] - unreleased

Needs `@nebulr-group/bridge-auth-core` 1.0.0-alpha.10.

### Fixed

- **The upgrade dialog opens when your server refuses a plan-gated feature.** A request that `bridge-nestjs` refuses with `402` and `{ code: 'FEATURE_NOT_IN_PLAN', flag, feature, fix }` now opens the dialog in its feature variant, naming the feature (`data-feature`) and following `fix` when it is a path on your site. Before, only a limit (`QUOTA_EXCEEDED`) and problem details opened it, so a feature the plan lacks was refused with nothing on screen. A `403 FEATURE_OFF` still opens nothing.

## [1.0.0-alpha.11] - unreleased

Needs `@nebulr-group/bridge-auth-core` 1.0.0-alpha.10.

### Fixed

- **A plan change reaches an open page.** When the workspace's plan changes, the page's flags follow within a few seconds, with no reload: a page behind a plan feature opens, and a `<FeatureFlag>` shows. Before, the page kept its old flags until it was reloaded, since the token Bridge refuses after the change was not renewed and the first answer after the change could still be the old one (both fixed in auth-core 1.0.0-alpha.10).

## [1.0.0-alpha.10] - unreleased

Needs `@nebulr-group/bridge-auth-core` 1.0.0-alpha.9.

### Fixed

- **A sign-in's own redirect is no longer lost.** The route guard runs again after a sign-in, a sign-out, a workspace switch or a flag change; it now waits for a navigation under way to end instead of replacing it, so the page a sign-in sends the person to is the page they land on.
- **Hosted sign-in says the service is unavailable when it cannot start**, instead of showing a wrong-password message.

## [1.0.0-alpha.9] - unreleased

Needs `@nebulr-group/bridge-auth-core` 1.0.0-alpha.9.

### Added

- **Confirm it is you, instead of signing out.** Some actions want a recent sign-in. Called later, Bridge refuses them with `reauthenticate`; the page no longer sends the person to sign in again. `withRecheck(action)` runs the action and, when Bridge says so, opens the `RecheckDialog` over the page, then runs the action once more. `confirmItIsYou()` opens the dialog yourself: it resolves once the person confirmed and rejects with `BridgeError` kind `cancelled` when they cancel. `<BridgeBootstrap>` renders the dialog, so apps get it with the bootstrap they already have; `RecheckDialog` is exported to place it yourself.
- **The dialog offers the ways the app offers.** The person's password, one of their own passkeys, or a link sent to their address, which the dialog waits for in the page. A wrong password, a paused sign-in (with the minutes to wait), a locked account and a person without a passkey each show plainly, and the other ways stay on offer. It is an overlay, never a navigation: a form the person was filling is untouched, and nothing is retried when they cancel.
- **A confirmation link says to go back.** `MagicLinkLanding` opened from a link sent to confirm it is you shows "Confirmed. You can close this tab and go back." and signs nobody in. New copy keys `recheck.*` in all 12 languages.
- `needsRecheck` and the `RecheckMethod` type are re-exported from auth-core.

## [1.0.0-alpha.8] - unreleased

Needs `@nebulr-group/bridge-auth-core` 1.0.0-alpha.8.

### Changed

- **A paused sign-in says how long to wait.** When Bridge refuses a try because of too many wrong passwords, every screen that shows a failure (sign-in, sign-up, sign-in link, passkey, set password and the rest) shows "Too many attempts. Try again in N minutes." ("1 minute" when it is one), in the app's language. A locked account shows that it is locked and that the password must be reset, with no wait time. Any other rate limit keeps the general message.

## [1.0.0-alpha.7] - unreleased

Needs `@nebulr-group/bridge-auth-core` 1.0.0-alpha.7.

### Changed

- **A sign-in request leaves the address once read.** With `handoff.requests`, the bootstrap takes `?request=` and loads the same page without it, and the client removes it from the address bar with `replaceState`: while the request is unspent, anyone who reads it could sign in on it.
- **A sign-in link sent on a sign-in request opens only in the browser that asked for it** (auth-core 1.0.0-alpha.7), in any of its tabs: its verifier waits in localStorage, as a sign-up link's does with `storage: 'memory'`.

## [1.0.0-alpha.6] - unreleased

Needs `@nebulr-group/bridge-auth-core` 1.0.0-alpha.6.

### Added

- **Hosted mode.** `hosted: { redirectUri?, linkAddress? }` in the config: `/auth/sign-in` (`HostedSignIn`) starts a sign-in request and sends the browser to the page Bridge hosts for the app; `/auth/callback` (`HostedCallback`) checks the return and trades the code, then goes on to where the person was going. `redirectUri` defaults to `<origin><auth base>/callback`, which must be one of the app's registered sign-in returns.
- **Signing in for other apps' sign-in requests.** `handoff: { requests: true }`: opened with `?request=<id>`, every form signs in on the request, and a finished sign-in (password, sign-in link, passkey, workspace step, or a sign-up's email link) sends the browser to the app's return with the code, making no session here. For a page that signs people in for other apps.
- **`linkAddress`** in the config: which of the app's registered email-links addresses sign-up, sign-in link and recovery emails link to, for an app with several sign-in pages.

### Changed

- `handoff.loopback` is optional, so a page can take sign-in requests only.

## [1.0.0-alpha.5] - unreleased

Needs `@nebulr-group/bridge-auth-core` 1.0.0-alpha.5.

### Added

- **Passkeys.** When the app offers them and the browser can use them, `SignInForm` shows "Sign in with a passkey", and its email field offers the person's passkeys in the browser's autofill list (`autocomplete="username webauthn"`) where the browser supports it; the button stays for a phone or a security key. A closed dialog leaves the form as it was, with a short note. Under the button, "Email me a link to set up a passkey" sends a link that lands on the new `/auth/passkey-setup` page (`PasskeySetupLanding`): on the device that asked, a click opens the browser's dialog, the passkey is made and the person is signed in. With `storage: 'memory'`, only that link's PKCE verifier waits in `localStorage`, as long as the link works (24 hours).
- **`PasskeyManager`**, for a settings page: the signed-in person's passkeys with their name, when each was added and last used and whether it syncs to their other devices; adding one from this device and removing one. Adding or removing needs a recent sign-in, and the last way to sign in cannot be removed.

## [1.0.0-alpha.4] - unreleased

Needs `@nebulr-group/bridge-auth-core` 1.0.0-alpha.4.

### Added

- **Sign-in links (magic links).** When the app offers them, `SignInForm` shows "Email me a sign-in link" under the password fields, or on its own when the app offers no passwords. The link lands on the new `/auth/magic-link` page (`MagicLinkLanding`), which signs the person in on the device that asked. Each link works once, for 15 minutes; on another device the page says to open it where it was asked for. With `storage: 'memory'`, only the link's PKCE verifier waits in `localStorage`, for the link's 15 minutes at most.  Like the sign-up link page, it never waits without end: finishing fails after 30 seconds, and once signed in it goes on again if a navigation cancels it.

## [1.0.0-alpha.3] - unreleased

Needs `@nebulr-group/bridge-auth-core` 1.0.0-alpha.3.

### Fixed

- **A sign-up's email link no longer stays on "Finishing sign-up…"** after it has signed the person in. Signing in makes the route guard run again as the session and the flags settle, and that navigation could cancel the page's own way on to `auth.afterSignIn`, so the page stayed put with its spinner. The page now goes again when that happens, and after three tries shows a link to go on.
- **The email-link page never waits without end.** Finishing the link fails with an error after 30 seconds, and an error anywhere on the way is shown instead of leaving the spinner.

## [1.0.0-alpha.2] - unreleased

Needs `@nebulr-group/bridge-auth-core` 1.0.0-alpha.3.

### Fixed

- **`storage: 'memory'`: a sign-up's email link works in a new tab of the same browser**, also after the tab that started the sign-up is closed. Memory mode now keeps the sign-up's PKCE verifier, and only that, in `localStorage` while the email link is on the way: for the link's 15 minutes at most, removed once used. The session and the visitor id stay in memory. When the tab that started the sign-up is still open, the link is still handed to it. On another device the link is still refused (`wrong-device`).

## [1.0.0-alpha.1] - unreleased

Needs `@nebulr-group/bridge-auth-core` 1.0.0-alpha.2.

### Added

- **Invites.** `/auth/invite` (`InviteLanding`) shows the workspace an invite is for, then signs a new person up from the invite (no email to verify; they land signed in, in the workspace), signs a person with an account in and accepts on the way, or accepts with one button for someone signed in already. Revoked, used and expired invites, an invite for another address and a member already each say so. The invite's token is cleared from the address bar and the history.
- **`storage: 'memory'`** in `bridgeBootstrap`: nothing of Bridge's is written to `localStorage` or `sessionStorage`. A sign-up's email link, which opens in a new tab, is handed to the tab that started the sign-up and finishes there.
- `SignUpForm` takes `invite` (sign up from an invite: no email field, signed in at once) and `onSignIn`.

### Changed

- `SignInForm` no longer takes `invite`: `InviteLanding` signs in, then accepts.

## [1.0.0-alpha.0] - unreleased

A new major version, built on `@nebulr-group/bridge-auth-core` 1.0 and the new Bridge API. It is an alpha: it runs in the browser (`ssr = false`) and signs people in with email and password.

### Changed

- **One setting.** `PUBLIC_BRIDGE_ISSUER` replaces `VITE_BRIDGE_APP_ID`, `VITE_BRIDGE_API_BASE_URL` and `VITE_BRIDGE_HOSTED_URL`. Every endpoint is read from the issuer. The issuer must be `https`, except `http://localhost` on your own machine.
- **Sign-in pages in your app.** `<BridgeAuthRoutes>` serves `sign-in`, `sign-up`, `verify-email`, `forgot-password`, `set-password`, `invite`, `workspaces` and `handoff`. Email links land on your email-links address with the token in the fragment. `LoginForm` is now `SignInForm`; `SignupForm` is `SignUpForm` plus `VerifyEmail`; `ForgotPassword` and `SetPassword` are two components; `TenantSelector` and `WorkspaceSelector` are one `WorkspaceChooser`.
- **Gates are flags only.** Route rules, `<FeatureFlag>`, the paywall, the plan picker, the billing portal and the team panel read flag results, including the standard flags `bridge-billing-manage`, `bridge-team-manage` and `bridge-app-active`. Nothing reads a role, a privilege or the plan.
- **`bridgeFetch` only.** The global `fetch` patch is gone. `bridgeFetch` sends the person's token only to your page's origin, Bridge and the `tokenOrigins` you list.
- **Stores** are `session`, `user`, `workspace`, `workspaces`, `me`, `flags`, `billing`, `plans`, `usage` and `liveStatus`.

### Added

- **Server helpers** in `@nebulr-group/bridge-svelte/server`: `bridgeHandle` for `hooks.server.ts` checks Bridge tokens and keys against your app's revocation list (other `Authorization` headers are left to your app, and `skip` leaves routes out), `requireActor`, `meter` ("count this") and `flagsFor`. The entry refuses to load in a browser.
- **Hand-off mode** for a sign-in page that signs a person in for a command-line tool and returns the code, `state` and `iss` to its loopback callback (`http://127.0.0.1:<port>/callback`).
- **Live updates** through auth-core's Live client: flags, billing, the team and the session refresh within a second of a change.

### Removed

- Hosted sign-in, MFA, magic links, passkeys and company sign-in, for now. They return as sign-in steps.
- `QuotaGate`, `Entitled`, the entitlements store and every direct plan or role check: gate on a flag whose rule names the plan feature.
- Usage counted from the browser, the tracking helpers, and the re-exports of auth-core.
- API token management, for now.

## [0.9.4] - 2026-11-04

### Fixed

- **Sign-in links match your app.** "Sign up", "Log in" and the other text links on the sign-in pages take the form's text colour and font, instead of the browser's default blue.
- **Sign-in method icons stay visible.** When your app's buttons use larger text, the passkey and magic-link buttons grow to fit their label instead of shrinking the icon out of view.

## [0.9.3] - 2026-10-14

### Changed

- **Bridge pages follow your app's text.** Every text size on the sign-in and subscription pages now scales from your page's body text size, alongside the font family and text colour they already inherited. At the usual 16px nothing changes; set `--bridge-font-size` to size Bridge text differently.
- **Your CSS always wins.** Bridge's styles now live in a CSS cascade layer named `bridge`, so any normal CSS you write against a Bridge class or data attribute overrides it, whatever the load order or specificity, with no `!important`. CSS inside one of your own layers declared before `bridge`, including Tailwind utility classes on Bridge's elements, still ranks below it.

### Added

- **Weight and shadow settings.** `--bridge-font-weight-heading`, `--bridge-font-weight-button`, `--bridge-font-weight-label` and `--bridge-button-shadow` let an app with heavy type or hard drop shadows carry that look onto the Bridge pages. `--bridge-card-shadow` now also styles the plan-change dialog. Every default is the previous look.

## [0.9.2] - 2026-10-14

### Changed

- **After checkout, people land back in the app.** A completed checkout or a Free plan pick now returns to the subscription page with a "You're on Pro now" banner, with no separate confirmation step. Set `billing.successRoute` to land on any page of your app, and put `<BridgeCheckoutNotice />` there for the same banner, or read `checkoutResult` for a message of your own. The old confirmation page at `/subscription/success` still works for apps that point to it.
- **A subscription page that fits your app.** Plan cards and the current-plan panel have their own surface built from your `--bridge-*` tokens, so they look right on any app background. Prices are shown large and formatted for their currency, buttons say "Upgrade to" or "Switch to", the current plan is marked in your primary colour, and its renewal date and card are shown. Two optional tokens, `--bridge-card-bg` and `--bridge-card-shadow`, tune the cards. Plan buttons no longer read "Select free plan" or "29 USD / month", so tests that match that text need updating.

## [0.9.0] - 2026-09-30

### Added

- **One-line start.** Bridge now starts with one line and no arguments: it reads its settings from the environment, settings you pass explicitly win, and the app shell shows nothing until Bridge is ready. Previously every setting had to be copied into the layout by hand, and a forgotten one could quietly point a stage app at the production API.
- **Built-in sign-in pages.** One file now serves every login page, including the one that verification emails link to, so a missing page can no longer break signup. Restyle the frame around the forms, or take over any single page by creating it; the rest keep working. Hosted login uses the same file.
- **Built-in subscription and paywall pages.** One file serves the subscription page, the paywall and the checkout success and error pages, so the manage-billing button always has somewhere to go. A welcome page for onboarding is a one-line opt-in.
- **Upgrade dialog at a plan limit.** When the server refuses an action because a plan limit is reached, the app shows the upgrade dialog itself, with no Bridge code on the page. Two components cover buttons that should react before the click. A limit that has not loaded yet no longer reads as zero and disables the feature.
- **Why a feature is off.** A feature flag now tells the app why it is off: not on the plan opens the upgrade dialog, not allowed for this person tells them to ask an admin, and switched off simply hides it. This works the same in the browser and on the backend.
- **Plan features in the plan picker.** The plan picker lists the features each plan includes, and the upgrade dialog names the plans that include the feature being asked for.
- **Seat limits on the built-in team page.** On a plan with a seat limit, the team page stops invitations at the limit, and the member count stays correct for everyone.
- **More of Bridge is importable.** The team dialogs, the usage reporter, the quota reader and other pieces the guides tell you not to rebuild can now be imported from this package.

### Changed

- **Core package included.** The core Bridge package now installs with the plugin, so there is no second package to add.
- **Theming.** The theme variables are the documented way to restyle Bridge to match your app, and the demo app shows the reference integration you can copy.
- **Guides.** The integration guides are much shorter and describe the decisions you make, with one page explaining how limits, upgrades and customization work. They teach feature flags as the way to gate pages, links and buttons, and a page that checks the plan directly logs a one-time note in development.

### Fixed

- **Role changes reaching open apps.** A role change made by an admin now reaches the person's open app without a reload. Since 0.8.2 it could be lost while the app was reconnecting.
- **Billing screens stay current.** Plans added after a tab was opened now appear without a reload, the success page shows the new plan straight after checkout instead of "Subscription unavailable", and choosing Free takes you into the app instead of leaving you on the plan picker.
