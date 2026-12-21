#!/usr/bin/env bash
# The app from the packed package (TBP-741, TBP-1341): makes a fresh SvelteKit app with Svelte's own starter (`sv create`,
# minimal template, TypeScript, no add-ons) on SvelteKit 2 or 3, installs the packed bridge-svelte into it, adds only the
# files the package's README tells a developer to add (plus the smoke test's own pages), builds it, starts it next to a
# fake Bridge and runs a short browser smoke test against it. Whatever the starter turns on stays on.
#
#   scripts/consumer-app.sh 2                      SvelteKit 2 (the oldest supported major): sv 0.17, the last to make Kit 2
#   scripts/consumer-app.sh 3                      SvelteKit 3 (the newest): sv 1
#
# FIXTURE=<dir>          the files copied over the starter's app (default .github/fixtures/kit-app; a port passes its own)
# SMOKE_CONFIG=<file>    the Playwright config of its smoke test (default <fixture>/smoke/playwright.config.ts)
# PACKED=<tgz>           use this tarball instead of packing (CI packs once and passes it)
# BRIDGE_AUTH_CORE=<spec> install this auth-core (an npm spec or file:/path.tgz), for an auth-core not published yet
# KIT_APP_WORKDIR=<dir>  keep the app there (to look at it after a failure)
# SV_VERSION=<spec>      run this sv instead of the pinned one (to try a new starter)
# APP_PORT, FAKE_BRIDGE_PORT  the ports (default 4173, 4799)
set -euo pipefail

KIT="${1:?usage: scripts/consumer-app.sh <2|3>}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
FIXTURE="$(cd "${FIXTURE:-$ROOT/.github/fixtures/kit-app}" && pwd)"
SMOKE_CONFIG="${SMOKE_CONFIG:-$FIXTURE/smoke/playwright.config.ts}"
APP_PORT="${APP_PORT:-4173}"
FAKE_BRIDGE_PORT="${FAKE_BRIDGE_PORT:-4799}"
export APP_PORT FAKE_BRIDGE_PORT

# The starter, pinned to the version that makes each SvelteKit major (sv 1 makes SvelteKit 3; 0.17 was the last on 2).
case "$KIT" in
  2) SV="${SV_VERSION:-0.17}" ;;
  3) SV="${SV_VERSION:-1}" ;;
  *) echo "SvelteKit $KIT is not a supported major (2 or 3)" >&2; exit 2 ;;
esac

# The guard first: a file with merge-conflict markers fails here, before anything is built (TBP-703's release).
bash "$ROOT/scripts/check-conflict-markers.sh"

if [ -z "${PACKED:-}" ]; then
  echo "==> pack bridge-svelte"
  (cd "$ROOT" && bun install && bun run build:bridge && bun run package)
  PACKED="$(ls -t "$ROOT"/nebulr-group-bridge-svelte-*.tgz | head -1)"
fi
PACKED="$(cd "$(dirname "$PACKED")" && pwd)/$(basename "$PACKED")"

WORK="${KIT_APP_WORKDIR:-$(mktemp -d)}"
pids=()
cleanup() { for p in ${pids[@]+"${pids[@]}"}; do kill "$p" 2>/dev/null || true; done; [ -n "${KIT_APP_WORKDIR:-}" ] || rm -rf "$WORK"; }
trap cleanup EXIT
mkdir -p "$WORK"
APP="$WORK/app"

# The starter, as a developer runs it (no prompts). It fetches from npm, so a failure is tried once more: a network
# hiccup does not block a release, a starter that is really broken still fails.
create_app() {
  rm -rf "$APP"
  (cd "$WORK" && npx -y "sv@$SV" create app --template minimal --types ts --no-add-ons --install npm < /dev/null)
}
echo "==> SvelteKit $KIT: create the app with sv@$SV"
if ! create_app; then
  echo "==> sv create failed; trying once more in 15 s" >&2
  sleep 15
  create_app
fi
cd "$APP"
node -e 'const k=require("@sveltejs/kit/package.json").version; if (!k.startsWith(process.argv[1] + ".")) { console.error(`sv made SvelteKit ${k}, expected ${process.argv[1]}`); process.exit(1); } console.log(`the starter made SvelteKit ${k}`)' "$KIT"

# The files the README tells a developer to add, and the smoke test's own pages, over the starter's app. Nothing of the
# starter's own setup (package.json, vite.config.ts, tsconfig.json, app.html) is replaced.
tar --exclude=node_modules --exclude=smoke --exclude=README.md -cf - -C "$FIXTURE" . | tar -xf - -C "$APP"
if [ "$KIT" = "3" ]; then
  # SvelteKit 3 reads an environment variable only once src/env.ts declares it, and the hook reads them from $app/env.
  mv src/env.kit3.ts src/env.ts
  mv src/hooks.server.kit3.ts src/hooks.server.ts
else
  rm -f src/env.kit3.ts src/hooks.server.kit3.ts
fi
# The README's one .env line: the issuer, here the fake Bridge's.
echo "PUBLIC_BRIDGE_ISSUER=http://localhost:$FAKE_BRIDGE_PORT/identity-access/apps/app-test" >> .env

echo "==> SvelteKit $KIT: install the packed package"
npm install --no-audit --no-fund "$PACKED" ${BRIDGE_AUTH_CORE:+"@nebulr-group/bridge-auth-core@$BRIDGE_AUTH_CORE"}
node -e 'const k=require("@sveltejs/kit/package.json").version; if (!k.startsWith(process.argv[1] + ".")) { console.error(`expected SvelteKit ${process.argv[1]}, got ${k}`); process.exit(1); } console.log(`SvelteKit ${k}`)' "$KIT"
PREVIEW=(./node_modules/.bin/vite preview --host 127.0.0.1 --port "$APP_PORT" --strictPort)

# The starter's own type check, as a developer runs it on the fresh app: the README's files must pass it.
echo "==> SvelteKit $KIT: the starter's type check (npm run check)"
npm run check

echo "==> SvelteKit $KIT: build (without the app key or the session secret: a build needs no secret)"
env -u BRIDGE_APP_KEY -u BRIDGE_SESSION_SECRET npm run build

# TBP-1288: without the app key, bridgeHandle refuses to start with its own error instead of refusing every token.
echo "==> SvelteKit $KIT: without BRIDGE_APP_KEY the server refuses to start"
env -u BRIDGE_APP_KEY "${PREVIEW[@]}" > no-key.log 2>&1 & nokey=$!; pids+=($nokey)
for _ in $(seq 1 120); do kill -0 "$nokey" 2>/dev/null || break; sleep 0.5; done
if kill -0 "$nokey" 2>/dev/null; then
  kill "$nokey" 2>/dev/null || true
  echo "the app started without BRIDGE_APP_KEY; bridgeHandle should refuse to" >&2; tail -20 no-key.log >&2; exit 1
fi
if ! grep -q 'bridgeHandle has no app key' no-key.log; then
  echo "the app stopped without BRIDGE_APP_KEY, but not with bridgeHandle's no-app-key error" >&2; tail -20 no-key.log >&2; exit 1
fi

# TBP-1318: the app renders pages on the server, so it runs the server sign-in session; without its session secret the
# server refuses to start, with auth-core's own message.
echo "==> SvelteKit $KIT: without BRIDGE_SESSION_SECRET the server refuses to start"
env -u BRIDGE_SESSION_SECRET BRIDGE_APP_KEY=consumer-app-test-key "${PREVIEW[@]}" > no-secret.log 2>&1 & nosecret=$!; pids+=($nosecret)
for _ in $(seq 1 120); do kill -0 "$nosecret" 2>/dev/null || break; sleep 0.5; done
if kill -0 "$nosecret" 2>/dev/null; then
  kill "$nosecret" 2>/dev/null || true
  echo "the app started without BRIDGE_SESSION_SECRET; bridgeHandle should refuse to" >&2; tail -20 no-secret.log >&2; exit 1
fi
if ! grep -qE 'session mode needs a secret|BRIDGE_SESSION_SECRET, which is empty' no-secret.log; then
  echo "the app stopped without BRIDGE_SESSION_SECRET, but not with the no-secret error" >&2; tail -20 no-secret.log >&2; exit 1
fi

# A test key and a test session secret, not secrets: the fake Bridge serves no revocation list, and the smoke test
# signs nobody in.
export BRIDGE_APP_KEY=consumer-app-test-key
export BRIDGE_SESSION_SECRET=consumer-app-test-session-secret-0123456789

echo "==> SvelteKit $KIT: start the app and the fake Bridge"
node fake-bridge.mjs & pids+=($!)
"${PREVIEW[@]}" & pids+=($!)
for url in "http://127.0.0.1:$FAKE_BRIDGE_PORT/identity-access/apps/app-test/.well-known/openid-configuration" "http://127.0.0.1:$APP_PORT/"; do
  for _ in $(seq 1 60); do curl -fs -o /dev/null "$url" && break; sleep 0.5; done
  curl -fsS -o /dev/null "$url" || { echo "did not start: $url" >&2; exit 1; }
done

echo "==> SvelteKit $KIT: smoke test"
cd "$ROOT"
APP_URL="http://127.0.0.1:$APP_PORT" bunx playwright test --config "$SMOKE_CONFIG"
echo "==> SvelteKit $KIT: the app from the packed package OK"
