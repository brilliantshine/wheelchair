#!/bin/bash
# The portable suite list, shared by the Linux and macOS CI jobs (.github/workflows/ci.yml).
# Runs under macOS bash 3.2 and BSD tools as well as Linux.
set -euo pipefail

cd "$(dirname "$0")/.."

bash test-support/run-suite.sh machine/sensitivity/test/run.sh
bash test-support/run-suite.sh codex/test/run.sh
bash test-support/run-suite.sh install/test/run.sh
node --test machine/test/aside-turns.test.js
node test-support/supervised-run.js --timeout-ms 600000 --label test-support -- node --test test-support/test/supervised-run.test.js test-support/test/run-dir.test.js
