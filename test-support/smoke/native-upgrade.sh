#!/usr/bin/env bash
# Linux fixture. Use the historical registry and spool writers from both releases.
set -euo pipefail
cd "$(dirname "$0")/../.."
root=$(mktemp -d /tmp/wc-upgrade.XXXXXXXX)
tmux_path=$(command -v tmux)
trap 'rm -rf "$root"' EXIT
for version in v0.4.0 v0.5.0; do
  case "$version" in
    v0.4.0) commit=dfe58d6e24d4f31d145b0ee109cfe22b7337ffa1 ;;
    v0.5.0) commit=816d4642a2308738e718f5247bfe1638819355b8 ;;
  esac
  folder="$root/$version"
  mkdir -p "$folder"/{bin,home,old,state}
  git archive "$commit" machine connectors protocol | tar -x -C "$folder/old"
  printf '#!/bin/sh\nexec "%s" -f /dev/null -S "%s" "$@"\n' "$tmux_path" "$folder/tmux.sock" >"$folder/bin/tmux"
  printf '#!/bin/sh\nexit 0\n' >"$folder/bin/systemctl"
  for name in systemd-run codex claude agy kimi pi; do
    printf '#!/bin/sh\nexit 1\n' >"$folder/bin/$name"
  done
  chmod +x "$folder"/bin/*
  (
    export PATH="$folder/bin:$PATH" HOME="$folder/home"
    unset TMUX CODEX_HOME XDG_CONFIG_HOME XDG_STATE_HOME
    trap 'tmux kill-server 2>/dev/null || true' EXIT
    tmux new-session -d -s wc-upgrade-worker-1 -c "$folder" 'exec cat'
    tmux new-session -d -s wc-login-synthetic -c "$folder" 'exec cat'
    git -C "$folder" init -q -b main
    git -C "$folder" -c user.name=fixture -c user.email=fixture@example.invalid commit -q --allow-empty -m fixture
    git -C "$folder" remote add origin "$folder"
    git -C "$folder" fetch -q origin
    git -C "$folder" remote set-head origin main
    node test-support/smoke/native-upgrade.js "$folder"
  )
done
