#!/bin/bash
# Runs one shell suite and fails unless its last line is its RESULT line.
# bash 3.2 exits 0 when a script with an EXIT trap dies on an expansion error, so an exit
# status alone cannot show that every check ran.
set -euo pipefail

suite_log=$(mktemp)
trap 'rm -f "$suite_log"' EXIT

bash "$1" | tee "$suite_log"
if ! tail -n 1 "$suite_log" | grep -q '^RESULT '; then
  printf 'FAIL %s stopped before its RESULT line\n' "$1" >&2
  exit 1
fi
