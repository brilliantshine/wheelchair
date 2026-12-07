#!/usr/bin/env bash
set -euo pipefail
script_dir=$(cd -- "$(dirname -- "$0")" && pwd)
repo_root=$(cd -- "$script_dir/../.." && pwd)
node_concurrency=$(node "$repo_root/test-support/node-concurrency.js")
if [[ -n ${WHEELCHAIR_SUPERVISED_REGISTRY:-} && ${WHEELCHAIR_SUPERVISED_LABEL:-} == machine ]]; then
  if [[ $# -eq 0 ]]; then
    exec node --test --test-concurrency="$node_concurrency" "$script_dir"/*.test.js
  else
    exec node --test --test-concurrency="$node_concurrency" "$@"
  fi
fi
if [[ $# -eq 0 ]]; then
  exec node "$repo_root/test-support/supervised-run.js" \
    --timeout-ms 1200000 \
    --label machine \
    --setup "$repo_root/test-support/machine-hooks-setup.sh" \
    --finalize "$repo_root/test-support/machine-hooks-finalize.sh" \
    -- node --test --test-concurrency="$node_concurrency" "$script_dir"/*.test.js
else
  exec node "$repo_root/test-support/supervised-run.js" \
    --timeout-ms 1200000 \
    --label machine \
    --setup "$repo_root/test-support/machine-hooks-setup.sh" \
    --finalize "$repo_root/test-support/machine-hooks-finalize.sh" \
    -- node --test --test-concurrency="$node_concurrency" "$@"
fi
