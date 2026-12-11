#!/usr/bin/env bash
# The app from the packed package (TBP-741): packs bridge-svelte, installs the tarball into a small SvelteKit app on
# SvelteKit 2 or 3, builds it, starts it next to a fake Bridge and runs a short browser smoke test against it.
#
#   scripts/consumer-app.sh 2                      SvelteKit 2 (the oldest supported major)
#   scripts/consumer-app.sh 3                      SvelteKit 3 (the newest)
#
# FIXTURE=<dir>          the app to install into (default .github/fixtures/kit-app; a later 1.0 port passes its own)
# SMOKE_CONFIG=<file>    the Playwright config of its smoke test (default <fixture>/smoke/playwright.config.ts)
# PACKED=<tgz>           use this tarball instead of packing (CI packs once and passes it)
# BRIDGE_AUTH_CORE=<spec> install this auth-core (an npm spec or file:/path.tgz), for an auth-core not published yet
# KIT_APP_WORKDIR=<dir>  keep the app there (to look at it after a failure)
# APP_PORT, FAKE_BRIDGE_PORT  the ports (default 4173, 4799)
set -euo pipefail

KIT="${1:?usage: scripts/consumer-app.sh <2|3>}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
FIXTURE="$(cd "${FIXTURE:-$ROOT/.github/fixtures/kit-app}" && pwd)"
SMOKE_CONFIG="${SMOKE_CONFIG:-$FIXTURE/smoke/playwright.config.ts}"
APP_PORT="${APP_PORT:-4173}"
FAKE_BRIDGE_PORT="${FAKE_BRIDGE_PORT:-4799}"
export APP_PORT FAKE_BRIDGE_PORT VITE_FAKE_BRIDGE_PORT="$FAKE_BRIDGE_PORT"

case "$KIT" in
  2) DEPS=(svelte@^5 @sveltejs/kit@^2 @sveltejs/vite-plugin-svelte@^5 vite@^6 @sveltejs/adapter-static@^3 typescript@^5) ;;
  3) DEPS=(svelte@^5.57.1 @sveltejs/kit@^3 @sveltejs/vite-plugin-svelte@^7 vite@^8 @sveltejs/adapter-static@^4 typescript@^6) ;;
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
tar --exclude=node_modules --exclude=.svelte-kit --exclude=build -cf - -C "$FIXTURE" . | tar -xf - -C "$WORK"
cd "$WORK"
if [ "$KIT" = "3" ]; then
  # SvelteKit 3 reads its settings from the sveltekit() plugin, and its TypeScript settings from $app/tsconfig.
  mv vite.config.kit3.ts vite.config.ts
  rm -f svelte.config.js
  # ...and reads an environment variable only once src/env.ts declares it; the app key comes from $app/env/private.
  mv src/env.kit3.ts src/env.ts
  mv src/hooks.server.kit3.ts src/hooks.server.ts
  sed -i.bak 's|"extends": "./.svelte-kit/tsconfig.json"|"extends": "$app/tsconfig"|' tsconfig.json && rm -f tsconfig.json.bak
else
  rm -f vite.config.kit3.ts src/env.kit3.ts src/hooks.server.kit3.ts
fi

echo "==> SvelteKit $KIT: install the packed package (${DEPS[*]})"
npm install --no-audit --no-fund --save-dev "${DEPS[@]}"
npm install --no-audit --no-fund "$PACKED" ${BRIDGE_AUTH_CORE:+"@nebulr-group/bridge-auth-core@$BRIDGE_AUTH_CORE"}
node -e 'const k=require("@sveltejs/kit/package.json").version; if (!k.startsWith(process.argv[1] + ".")) { console.error(`expected SvelteKit ${process.argv[1]}, got ${k}`); process.exit(1); } console.log(`SvelteKit ${k}`)' "$KIT"

echo "==> SvelteKit $KIT: build (without the app key or the session secret: a build needs no secret)"
env -u BRIDGE_APP_KEY -u BRIDGE_SESSION_SECRET npm run build

# TBP-1288: without the app key, bridgeHandle refuses to start with its own error instead of refusing every token.
echo "==> SvelteKit $KIT: without BRIDGE_APP_KEY the server refuses to start"
env -u BRIDGE_APP_KEY ./node_modules/.bin/vite preview > no-key.log 2>&1 & nokey=$!; pids+=($nokey)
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
env -u BRIDGE_SESSION_SECRET BRIDGE_APP_KEY=consumer-app-test-key ./node_modules/.bin/vite preview > no-secret.log 2>&1 & nosecret=$!; pids+=($nosecret)
for _ in $(seq 1 120); do kill -0 "$nosecret" 2>/dev/null || break; sleep 0.5; done
if kill -0 "$nosecret" 2>/dev/null; then
  kill "$nosecret" 2>/dev/null || true
  echo "the app started without BRIDGE_SESSION_SECRET; bridgeHandle should refuse to" >&2; tail -20 no-secret.log >&2; exit 1
fi
if ! grep -q 'session mode needs a secret' no-secret.log; then
  echo "the app stopped without BRIDGE_SESSION_SECRET, but not with the no-secret error" >&2; tail -20 no-secret.log >&2; exit 1
fi

# A test key and a test session secret, not secrets: the fake Bridge serves no revocation list, and the smoke test
# signs nobody in.
export BRIDGE_APP_KEY=consumer-app-test-key
export BRIDGE_SESSION_SECRET=consumer-app-test-session-secret-0123456789

echo "==> SvelteKit $KIT: start the app and the fake Bridge"
node fake-bridge.mjs & pids+=($!)
npx vite preview & pids+=($!)
for url in "http://127.0.0.1:$FAKE_BRIDGE_PORT/identity-access/apps/app-test/.well-known/openid-configuration" "http://127.0.0.1:$APP_PORT/"; do
  for _ in $(seq 1 60); do curl -fs -o /dev/null "$url" && break; sleep 0.5; done
  curl -fsS -o /dev/null "$url" || { echo "did not start: $url" >&2; exit 1; }
done

echo "==> SvelteKit $KIT: smoke test"
cd "$ROOT"
APP_URL="http://127.0.0.1:$APP_PORT" bunx playwright test --config "$SMOKE_CONFIG"
echo "==> SvelteKit $KIT: the app from the packed package OK"
