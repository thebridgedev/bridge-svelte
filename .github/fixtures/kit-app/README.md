# The app from the packed package (TBP-741)

A small SvelteKit app that installs `@nebulr-group/bridge-svelte` from the packed tarball, exactly as a developer's app
does, and is built, started and smoke-tested on SvelteKit 2 and 3 before every publish (`scripts/consumer-app.sh`,
`.github/workflows/consumer-app.yml`). It talks to a fake Bridge (`fake-bridge.mjs`, auth-core's own test issuer served
over HTTP), so it needs no stage app and no secret.

- `+layout.ts`: `bridgeBootstrap` with the rules in `lib/rules.ts` (two public pages; everything else needs a sign-in).
  Pages render on the server, so the app runs the server sign-in session (TBP-1318): `+layout.server.ts` passes the
  session state, and `server-page` is rendered on the server with it.
- `auth/[...bridge]`: `BridgeAuthRoutes`.
- `account`: a protected page with `ProfileName`, `SignOutButton` and `FeatureFlag`.
- `hooks.server.ts` and `api/caller`: `bridgeHandle` with the app key, and an endpoint that `require`s a caller. On
  SvelteKit 3 the key is declared in `src/env.ts` (`env.kit3.ts`) and read from `$app/env/private`
  (`hooks.server.kit3.ts`); the script swaps both in.
- `smoke/smoke.spec.ts`: the sign-in page renders its form; the protected page sends a signed-out visitor to sign-in;
  the API answers a call with no token 401, so the server started with its key.
- `hooks.server.ts` also passes `session: { secret: BRIDGE_SESSION_SECRET }` and the rules; the smoke test checks that a
  protected page is refused before any HTML, that `server-page` renders with JavaScript off, and that sign-in starts on
  the server. The script also checks that the app refuses to start without `BRIDGE_SESSION_SECRET`.
- The script also starts the app once without `BRIDGE_APP_KEY` and checks that `bridgeHandle` refuses to start with its
  `[bridge] bridgeHandle has no app key` error (TBP-1288).

SvelteKit 3 reads its settings from the `sveltekit()` plugin: `vite.config.kit3.ts` replaces `vite.config.ts` and
`svelte.config.js` is removed (the script does it).
