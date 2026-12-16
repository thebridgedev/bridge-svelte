# The app from the packed package (TBP-741, TBP-1341)

The files copied into a fresh SvelteKit app made by Svelte's own starter (`sv create --template minimal --types ts
--no-add-ons --install npm`: sv 0.17 for SvelteKit 2, sv 1 for SvelteKit 3), after `@nebulr-group/bridge-svelte` is
installed from the packed tarball, exactly as a developer's app does. The app is type-checked (`npm run check`), built,
started and smoke-tested on SvelteKit 2 and 3 before every publish, on every pull request and nightly
(`scripts/consumer-app.sh`, `.github/workflows/consumer-app.yml`, `starter-nightly.yml`). Everything else (package.json,
vite.config.ts, tsconfig.json, app.html, adapter-auto) is the starter's own. It talks to a fake Bridge
(`fake-bridge.mjs`, auth-core's own test issuer served over HTTP), so it needs no stage app and no secret.

The files the README tells a developer to add:

- `.env` (written by the script): `PUBLIC_BRIDGE_ISSUER`, the fake Bridge's issuer.
- `+layout.ts`: `bridgeBootstrap` with the rules in `lib/rules.ts` (two public pages; everything else needs a sign-in).
  Pages render on the server (the starter's default), so the app runs the server sign-in session (TBP-1318):
  `+layout.server.ts` passes the session state, and `app.d.ts` types `locals.bridge`.
- `+layout.svelte`: the styles and `BridgeBootstrap`.
- `auth/[...bridge]`: `BridgeAuthRoutes`.
- `hooks.server.ts`: `bridgeHandle` with the issuer, the app key, the session secret and the rules. On SvelteKit 3 they
  are declared in `src/env.ts` (`env.kit3.ts`) and read from `$app/env` (`hooks.server.kit3.ts`); the script swaps both in.

The smoke test's own pages: `account` (a protected page with `ProfileName`, `SignOutButton` and `FeatureFlag`),
`server-page` (rendered on the server with the session state), `api/caller` (an endpoint that `require`s a caller) and
`lib/ReadyMark.svelte` (the page says when it is ready).

- `smoke/smoke.spec.ts`: the sign-in page renders its form; the protected page sends a signed-out visitor to sign-in;
  the API answers a call with no token 401, so the server started with its key; a protected page is refused before any
  HTML, `server-page` renders with JavaScript off, and sign-in starts on the server.
- The script also starts the app once without `BRIDGE_APP_KEY` and once without `BRIDGE_SESSION_SECRET`, and checks
  that `bridgeHandle` refuses to start with its own error each time (TBP-1288, TBP-1318).
