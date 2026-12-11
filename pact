#!/bin/sh
# Use project-local tools when installed, otherwise use the host PATH.
set -eu
cd "$(dirname "$0")"
if [ -d .tools ]; then
  tools="$(cd .tools && pwd -P)"
  export PATH="$tools:$tools/node_modules/.bin:$PATH"
  export HOME="$tools/home" XDG_CACHE_HOME="$tools/xdg" npm_config_cache="$tools/cache"
  if [ -f "$tools/yaci-path" ]; then
    export YACI_CLI_HOME="$(cat "$tools/yaci-path")"
    test -d "$YACI_CLI_HOME" || { echo "Local Yaci home missing" >&2; exit 1; }
  fi
fi
case "${1:-}" in
  doctor) exec cardano-init doctor ;;
  connect)
    cd off-chain
    if [ ! -d node_modules ] || [ package-lock.json -nt node_modules ]; then npm ci --no-audit --no-fund; fi
    npm run --silent build
    shift
    exec node scripts/connect.mjs "$@" ;;
  web)
    if command -v aiken >/dev/null && command -v just >/dev/null; then just build-on-chain; fi
    cd off-chain
    if [ ! -d node_modules ] || [ package-lock.json -nt node_modules ]; then npm ci --no-audit --no-fund; fi
    exec npm run web ;;
  devnet) exec just -f devnet/Justfile dev ;;
  test) export CARDANO_INIT_REQUIRE_DEVNET=1; exec just test ;;
  build) exec just build ;;
  *) echo "Usage: ./pact {doctor|build|test|connect|web|devnet}" >&2; exit 2 ;;
esac
