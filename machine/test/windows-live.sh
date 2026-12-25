#!/usr/bin/env bash
# Real WSL bridge check; this is deliberately not part of the isolated suite.
set -u
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [ -z "${WHEELCHAIR_UNITY:-}" ]; then
  exec node "$here/windows-live.js"
fi
WHEELCHAIR_LIVE_PREFLIGHT=1 node "$here/windows-live.js" || exit $?
if ! grep -qi microsoft /proc/sys/kernel/osrelease 2>/dev/null || { [ ! -e /proc/sys/fs/binfmt_misc/WSLInterop ] && [ ! -e /proc/sys/fs/binfmt_misc/WSLInterop-late ]; }; then
  echo 'SKIP: Windows bridge live check requires WSL with interop enabled'
  echo 'remaining Unity processes for this run: none (no copy created)'
  exit 77
fi
exec node "$here/windows-live.js"
