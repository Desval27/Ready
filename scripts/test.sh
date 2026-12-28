#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if command -v node >/dev/null 2>&1; then
  exec node --test test/*.test.js
fi
# VS Code ships Node inside Electron. Useful on machines without a separate Node install.
ready_electron=/snap/code/current/usr/share/code/code
if [[ -x "$ready_electron" ]]; then
  ELECTRON_RUN_AS_NODE=1 exec "$ready_electron" --test --test-isolation=none test/*.test.js
fi
echo 'Install Node.js 20 or newer to run the tests.' >&2
exit 1
