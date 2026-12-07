#!/usr/bin/env bash
set -euo pipefail
hooks_file="$HOME/.gemini/config/hooks.json"
state_file="${WHEELCHAIR_TEST_RUN_DIR:?WHEELCHAIR_TEST_RUN_DIR is required}/gemini-hooks.before"
if [[ ! -f "$state_file" ]]; then
  printf 'machine hooks setup snapshot missing: %s\n' "$state_file" >&2
  exit 1
fi
before=$(cat "$state_file")
if [[ -e "$hooks_file" || -L "$hooks_file" ]]; then
  hash=$(node -e 'const fs = require("node:fs"), crypto = require("node:crypto"); process.stdout.write(crypto.createHash("sha256").update(fs.readFileSync(process.argv[1])).digest("hex"));' "$hooks_file")
  after="present:$hash"
else
  after="absent"
fi
if [[ "$before" != "$after" ]]; then
  printf 'machine test suite modified %s (%s -> %s)\n' "$hooks_file" "$before" "$after" >&2
  exit 1
fi
