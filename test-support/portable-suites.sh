#!/bin/bash
# The portable suite list, shared by the Linux and macOS CI jobs (.github/workflows/ci.yml).
# Runs under macOS bash 3.2 and BSD tools as well as Linux.
set -euo pipefail

cd "$(dirname "$0")/.."

suite_log=$(mktemp)
trap 'rm -f "$suite_log"' EXIT

# bash 3.2 exits 0 when a suite with an EXIT trap dies on an expansion error, so an exit
# status alone cannot show that every check ran. Each suite prints its RESULT line last.
run_suite() {
  bash "$1" | tee "$suite_log"
  if ! tail -n 1 "$suite_log" | grep -q '^RESULT '; then
    printf 'FAIL %s stopped before its RESULT line\n' "$1" >&2
    exit 1
  fi
}

run_suite machine/sensitivity/test/run.sh
run_suite codex/test/run.sh
run_suite install/test/run.sh
node --test machine/test/aside-turns.test.js
node test-support/supervised-run.js --timeout-ms 600000 --label test-support -- node --test test-support/test/supervised-run.test.js test-support/test/run-dir.test.js
