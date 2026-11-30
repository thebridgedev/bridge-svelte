# The app from the packed package (TBP-741)

A small SvelteKit app that installs `@nebulr-group/bridge-svelte` from the packed tarball, exactly as a developer's app
does, and is built, started and smoke-tested on SvelteKit 2 and 3 before every publish (`scripts/consumer-app.sh`,
`.github/workflows/consumer-app.yml`). It talks to a fake Bridge (`fake-bridge.mjs`, auth-core's own test issuer served
over HTTP), so it needs no stage app and no secret.

- `+layout.ts`: `bridgeBootstrap` with one public page; everything else needs a sign-in.
- `auth/[...bridge]`: `BridgeAuthRoutes`.
- `account`: a protected page with `ProfileName`, `SignOutButton` and `FeatureFlag`.
- `smoke/smoke.spec.ts`: the sign-in page renders its form; the protected page sends a signed-out visitor to sign-in.

SvelteKit 3 reads its settings from the `sveltekit()` plugin: `vite.config.kit3.ts` replaces `vite.config.ts` and
`svelte.config.js` is removed (the script does it).
