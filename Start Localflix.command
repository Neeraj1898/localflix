#!/bin/bash
cd "$(dirname "$0")" || exit 1
NODE_BIN="$(command -v node)"
if [ -z "$NODE_BIN" ] || ! "$NODE_BIN" -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22||(a===22&&b>=13)?0:1)' 2>/dev/null; then
  LOCALFLIX_BUNDLED_NODE="$HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node"
  if [ -x "$LOCALFLIX_BUNDLED_NODE" ]; then
    NODE_BIN="$LOCALFLIX_BUNDLED_NODE"
  else
    echo 'Install Node.js 24 LTS from https://nodejs.org and try again.'
    read -r -p 'Press Return to close.'
    exit 1
  fi
fi
if [ ! -f client/dist/index.html ] || [ ! -d node_modules ]; then
  echo 'First run: install dependencies and build using the README instructions.'
  read -r -p 'Press Return to close.'
  exit 1
fi
"$NODE_BIN" scripts/start.js
read -r -p 'Press Return to close this window.'
