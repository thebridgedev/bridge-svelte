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
  sed -i.bak 's|"extends": "./.svelte-kit/tsconfig.json"|"extends": "$app/tsconfig"|' tsconfig.json && rm -f tsconfig.json.bak
else
  rm -f vite.config.kit3.ts
fi

echo "==> SvelteKit $KIT: install the packed package (${DEPS[*]})"
npm install --no-audit --no-fund --save-dev "${DEPS[@]}"
npm install --no-audit --no-fund "$PACKED" ${BRIDGE_AUTH_CORE:+"@nebulr-group/bridge-auth-core@$BRIDGE_AUTH_CORE"}
node -e 'const k=require("@sveltejs/kit/package.json").version; if (!k.startsWith(process.argv[1] + ".")) { console.error(`expected SvelteKit ${process.argv[1]}, got ${k}`); process.exit(1); } console.log(`SvelteKit ${k}`)' "$KIT"

echo "==> SvelteKit $KIT: build"
npm run build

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
