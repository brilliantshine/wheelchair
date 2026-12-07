#!/bin/bash
set -euo pipefail

# Blocking pre/post hibernation handler invoked by wheelchair-secret-sleep.service.
# Stops sockets before/with the service so socket activation cannot reopen it during stop;
# fails non-zero so the systemd sleep service cannot begin if the stop fails.

R=${WHEELCHAIR_SECRET_TEST_ROOT:-}
if [[ -n "$R" ]]; then
  if (( EUID == 0 )) || [[ "$R" != /* || "$R" == "/" ]]; then
    echo "Invalid WHEELCHAIR_SECRET_TEST_ROOT: $R" >&2
    exit 2
  fi
else
  R=""
  export PATH=/usr/sbin:/usr/bin:/sbin:/bin
  if (( EUID != 0 )); then
    echo 'sleep-hook.sh must run as root.' >&2
    exit 2
  fi
fi

PHASE=${1:-}
MARKER="${R}/run/wheelchair-secret-sleep.state"

case "$PHASE" in
  pre)
    # Stop socket units first so socket activation cannot restart wheelchair-secret.service.
    systemctl stop \
      wheelchair-secret-tls.socket \
      wheelchair-secret-machine.socket \
      wheelchair-secret.service

    for unit in wheelchair-secret-tls.socket wheelchair-secret-machine.socket wheelchair-secret.service; do
      if systemctl is-active --quiet "$unit"; then
        echo "Refusing hibernation: $unit is still active after stop." >&2
        exit 1
      fi
    done

    mkdir -p "$(dirname "$MARKER")"
    printf 'stopped\n' > "$MARKER"
    ;;
  post)
    if [[ -f "$MARKER" ]]; then
      rm -f "$MARKER"
      systemctl start \
        wheelchair-secret-tls.socket \
        wheelchair-secret-machine.socket \
        wheelchair-secret.service
    fi
    ;;
  *)
    echo "Usage: sleep-hook.sh <pre|post>" >&2
    exit 2
    ;;
esac
