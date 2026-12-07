#!/usr/bin/env bash
set -euo pipefail

repo=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d "${TMPDIR:-/tmp}/wheelchair-secret-test.XXXXXX")
trap 'rm -rf "$tmp"' EXIT

expect_fail() {
  local expected_rc=$1
  local desc=$2
  local log_file=$3
  shift 3
  local rc=0
  "$@" >"$log_file" 2>&1 || rc=$?
  if (( rc == 0 )); then
    echo "FAIL ($desc): expected exit $expected_rc, got 0" >&2
    cat "$log_file" >&2
    exit 1
  fi
  if [[ "$expected_rc" != "nonzero" ]] && (( rc != expected_rc )); then
    echo "FAIL ($desc): expected exit $expected_rc, got $rc" >&2
    cat "$log_file" >&2
    exit 1
  fi
}

mkdir -p \
  "$tmp/tree/secret-helper/systemd" \
  "$tmp/tree/secret-helper/web" \
  "$tmp/tree/install" \
  "$tmp/bin" \
  "$tmp/root"

cp "$repo/install/guard.sh" "$tmp/tree/install/guard.sh"
cp "$repo/secret-helper/install.sh" "$tmp/tree/secret-helper/install.sh"
cp "$repo/secret-helper/renew-cert.sh" "$tmp/tree/secret-helper/renew-cert.sh"
cp "$repo/secret-helper/sleep-hook.sh" "$tmp/tree/secret-helper/sleep-hook.sh"
cp "$repo/secret-helper/README.md" "$tmp/tree/secret-helper/README.md"
cp "$repo/secret-helper/systemd/"* "$tmp/tree/secret-helper/systemd/"

for pyfile in service.py enroll.py broker_schema.py broker_security.py broker_state.py broker_http.py; do
  cp "$repo/secret-helper/$pyfile" "$tmp/tree/secret-helper/$pyfile"
done
for asset in index.html entry.js entry.css; do
  cp "$repo/secret-helper/web/$asset" "$tmp/tree/secret-helper/web/$asset"
done

chmod -R u=rwX,go=rX "$tmp/tree"
chmod 0755 "$tmp/tree/secret-helper/install.sh" "$tmp/tree/secret-helper/renew-cert.sh" "$tmp/tree/secret-helper/sleep-hook.sh"

# Shims
cat > "$tmp/bin/systemctl" <<'SHIM'
#!/usr/bin/env bash
printf 'systemctl %s\n' "$*" >> "$SHIM_LOG"
case "${1:-}" in
  is-active)
    if [[ ${SHIM_STILL_ACTIVE:-0} == 1 ]]; then
      exit 0
    fi
    if [[ ${SHIM_TLS_SOCKET_ACTIVE:-0} == 1 && ${*} == *"wheelchair-secret-tls.socket"* ]]; then
      exit 0
    fi
    exit 3
    ;;
  show)
    if [[ ${SHIM_SVC_MAINPID:-} != "" ]]; then
      echo "$SHIM_SVC_MAINPID"
    else
      echo 0
    fi
    exit 0
    ;;
  stop)
    if [[ ${SHIM_STOP_FAIL:-0} == 1 ]]; then
      exit 1
    fi
    ;;
esac
SHIM

cat > "$tmp/bin/tailscale" <<'SHIM'
#!/usr/bin/env bash
printf 'tailscale %s\n' "$*" >> "$SHIM_LOG"
case "${1:-}" in
  status)
    printf '%s\n' '{"Self":{"DNSName":"fixture.tailnet.ts.net.","HostName":"fixture","TailscaleIPs":["100.64.0.10"]}}'
    ;;
  debug)
    if [[ ${2:-} == "prefs" ]]; then
      if [[ ${SHIM_PREFS_FAIL:-0} == 1 ]]; then
        exit 1
      fi
      printf '{"OperatorUser":"%s"}\n' "${SHIM_OPERATOR_USER:-}"
      exit 0
    fi
    exit 1
    ;;
  cert)
    cert_file="" key_file="" host=""
    shift
    while (( $# > 0 )); do
      case "$1" in
        --cert-file) cert_file=$2; shift 2 ;;
        --key-file) key_file=$2; shift 2 ;;
        *) host=$1; shift ;;
      esac
    done
    san_host=$host
    if [[ ${SHIM_BAD_CERT:-0} == 1 ]]; then
      san_host="wrong.tailnet.ts.net"
    elif [[ ${SHIM_SUBSTRING_CERT:-0} == 1 ]]; then
      san_host="${host}.evil.com"
    fi
    /usr/bin/openssl req -x509 -newkey rsa:2048 -nodes -days 30 \
      -keyout "$key_file" -out "$cert_file" \
      -subj "/CN=$san_host" \
      -addext "subjectAltName=DNS:$san_host" >/dev/null 2>&1
    ;;
  *)
    exit 1
    ;;
esac
SHIM

cat > "$tmp/bin/ip" <<'SHIM'
#!/usr/bin/env bash
printf 'ip %s\n' "$*" >> "$SHIM_LOG"
if [[ ${SHIM_USERSPACE_NET:-0} == 1 ]]; then
  printf '1: lo    inet 127.0.0.1/8 scope host lo\n'
  exit 0
fi
printf '1: lo    inet 127.0.0.1/8 scope host lo\n'
printf '4: tailscale0    inet 100.64.0.10/32 scope global tailscale0\n'
SHIM

cat > "$tmp/bin/ss" <<'SHIM'
#!/usr/bin/env bash
printf 'ss %s\n' "$*" >> "$SHIM_LOG"
if [[ ${SHIM_PORT_OCCUPIED:-0} == 1 ]]; then
  printf 'LISTEN 0      128    100.64.0.10:8446      0.0.0.0:*    users:(("nginx",pid=4242,fd=6))\n'
elif [[ ${SHIM_PORT_FOREIGN_ACTIVE:-0} == 1 ]]; then
  printf 'LISTEN 0      128    100.64.0.10:8446      0.0.0.0:*    users:(("python3",pid=9876,fd=3))\n'
elif [[ ${SHIM_PORT_WILDCARD:-0} == 1 ]]; then
  printf 'LISTEN 0      128        0.0.0.0:8446      0.0.0.0:*    users:(("systemd",pid=1,fd=3))\n'
elif [[ ${SHIM_PORT_REUSE:-0} == 1 ]]; then
  printf 'LISTEN 0      128    100.64.0.10:8446      0.0.0.0:*    users:(("systemd",pid=1,fd=3))\n'
fi
SHIM

cat > "$tmp/bin/id" <<'SHIM'
#!/usr/bin/env bash
if [[ ${1:-} == -u && ${2:-} == fixture-machine ]]; then
  echo 1001
  exit 0
fi
if [[ ${1:-} == -gn && ${2:-} == fixture-machine ]]; then
  echo fixture-machine
  exit 0
fi
exec /usr/bin/id "$@"
SHIM

chmod +x "$tmp/bin/"*

printf 'memory pids\n' > "$tmp/cgroup.controllers"
printf '' > "$tmp/cgroup.empty"
printf 'PATH=/usr/sbin:/usr/bin:/sbin:/bin\0' > "$tmp/tailscaled.env.clean"
printf 'TS_PERMIT_CERT_UID=1001\0' > "$tmp/tailscaled.env.uid"
printf 'TS_PERMIT_CERT_UID=fixture-machine\0' > "$tmp/tailscaled.env.user"

export PATH="$tmp/bin:$PATH"
export SHIM_LOG="$tmp/calls"
export WHEELCHAIR_SECRET_TEST_ROOT="$tmp/root"
export WHEELCHAIR_ALLOW_WORKTREE=1
export WHEELCHAIR_SECRET_TRUSTED_UID
WHEELCHAIR_SECRET_TRUSTED_UID=$(/usr/bin/id -u)
export WHEELCHAIR_SECRET_TEST_ALLOW_STICKY_TMP=1
export WHEELCHAIR_SECRET_CGROUP_CONTROLLERS="$tmp/cgroup.controllers"
export WHEELCHAIR_SECRET_TEST_TAILSCALED_ENV_FILE="$tmp/tailscaled.env.clean"

installer="$tmp/tree/secret-helper/install.sh"

# 1. Happy path install
(umask 0002; "$installer" --machine-user fixture-machine --port 8446)

lib="$tmp/root/usr/lib/wheelchair-secret"
etc="$tmp/root/etc/wheelchair-secret"
state="$tmp/root/var/lib/wheelchair-secret"
unit_dir="$tmp/root/etc/systemd/system"

[[ $(stat -c %a "$lib") == 755 ]]
[[ $(stat -c %a "$lib/web") == 755 ]]
for pyf in service.py enroll.py broker_schema.py broker_security.py broker_state.py broker_http.py; do
  [[ -f "$lib/$pyf" ]]
  [[ $(stat -c %a "$lib/$pyf") == 644 ]]
done
for webf in index.html entry.js entry.css; do
  [[ -f "$lib/web/$webf" ]]
  [[ $(stat -c %a "$lib/web/$webf") == 644 ]]
done
[[ $(stat -c %a "$lib/renew-cert.sh") == 755 ]]
[[ $(stat -c %a "$lib/sleep-hook.sh") == 755 ]]
[[ $(stat -c %a "$etc") == 750 ]]
[[ $(stat -c %a "$etc/config.json") == 640 ]]
[[ $(stat -c %a "$etc/tls") == 750 ]]
[[ $(stat -c %a "$etc/tls/active.pem") == 640 ]]
[[ $(stat -c %a "$state") == 700 ]]
[[ $(stat -c %a "$state/owner.json") == 600 ]]

/usr/bin/python3 - "$lib" "$etc/config.json" "$state/owner.json" <<'PY'
import json, sys
sys.path.insert(0, sys.argv[1])
from service import load_config
cfg = load_config(sys.argv[2])
expected = {
    "hostname": "fixture.tailnet.ts.net",
    "port": 8446,
    "tailnet_address": "100.64.0.10",
    "tailnet_interface": "tailscale0",
    "machine_uid": 1001,
    "machine_name": "fixture",
    "state_dir": "/var/lib/wheelchair-secret",
    "cert_file": "/etc/wheelchair-secret/tls/active.pem",
    "key_file": "/etc/wheelchair-secret/tls/active.pem",
    "web_dir": "/usr/lib/wheelchair-secret/web",
}
assert cfg == expected, f"Unexpected config: {cfg}"
with open(sys.argv[3], "r", encoding="utf-8") as fh:
    owner = json.load(fh)
assert owner.get("version") == 1 and owner.get("algorithm") == "scrypt", f"Unexpected owner.json: {owner}"
PY

grep -q '^MemorySwapMax=0$' "$unit_dir/wheelchair-secret.service"
grep -q '^LimitCORE=0$' "$unit_dir/wheelchair-secret.service"
grep -q '^User=wheelchair-secret$' "$unit_dir/wheelchair-secret.service"
grep -q '^Sockets=wheelchair-secret-tls.socket wheelchair-secret-machine.socket$' "$unit_dir/wheelchair-secret.service"
grep -q '^Requires=wheelchair-secret-tls.socket wheelchair-secret-machine.socket$' "$unit_dir/wheelchair-secret.service"
if grep -q '^RuntimeDirectory=' "$unit_dir/wheelchair-secret.service"; then
  echo "FAIL: wheelchair-secret.service must not own RuntimeDirectory (would remove machine.sock on restart)" >&2
  exit 1
fi

grep -q '^ListenStream=100.64.0.10:8446$' "$unit_dir/wheelchair-secret-tls.socket"
grep -q '^BindToDevice=tailscale0$' "$unit_dir/wheelchair-secret-tls.socket"
grep -q '^FileDescriptorName=tls$' "$unit_dir/wheelchair-secret-tls.socket"

grep -q '^ListenStream=/run/wheelchair-secret/machine.sock$' "$unit_dir/wheelchair-secret-machine.socket"
grep -q '^FileDescriptorName=machine$' "$unit_dir/wheelchair-secret-machine.socket"
grep -q '^SocketGroup=fixture-machine$' "$unit_dir/wheelchair-secret-machine.socket"
grep -q '^SocketMode=0660$' "$unit_dir/wheelchair-secret-machine.socket"
grep -q '^DirectoryMode=0755$' "$unit_dir/wheelchair-secret-machine.socket"

grep -q '^Before=systemd-hibernate.service systemd-hybrid-sleep.service systemd-suspend-then-hibernate.service$' "$unit_dir/wheelchair-secret-sleep.service"
grep -q '^RequiredBy=systemd-hibernate.service systemd-hybrid-sleep.service systemd-suspend-then-hibernate.service$' "$unit_dir/wheelchair-secret-sleep.service"
grep -q '^ExecStart=/usr/lib/wheelchair-secret/sleep-hook.sh pre$' "$unit_dir/wheelchair-secret-sleep.service"
grep -q '^ExecStop=/usr/lib/wheelchair-secret/sleep-hook.sh post$' "$unit_dir/wheelchair-secret-sleep.service"

if grep -q 'tailscale serve\|tailscale funnel' "$SHIM_LOG"; then
  echo "FAIL: installer must not modify Tailscale Serve/Funnel routes" >&2
  exit 1
fi

# 2. Idempotence + existing service-port reuse
owner_hash_before=$(sha256sum "$state/owner.json" | awk '{print $1}')
SHIM_PORT_REUSE=1 SHIM_TLS_SOCKET_ACTIVE=1 "$installer" --machine-user fixture-machine --port 8446
owner_hash_after=$(sha256sum "$state/owner.json" | awk '{print $1}')
[[ "$owner_hash_before" == "$owner_hash_after" ]]

# 3. Certificate renewal & coherent preservation on bad-cert / substring-SAN failure
bundle_hash_before=$(sha256sum "$etc/tls/active.pem" | awk '{print $1}')
: > "$SHIM_LOG"
"$lib/renew-cert.sh" --config "$etc/config.json"
grep -q '^systemctl reload wheelchair-secret.service$' "$SHIM_LOG"
[[ $(stat -c %a "$etc/tls/active.pem") == 640 ]]
bundle_hash_after=$(sha256sum "$etc/tls/active.pem" | awk '{print $1}')
[[ "$bundle_hash_before" != "$bundle_hash_after" ]]
/usr/bin/openssl x509 -in "$etc/tls/active.pem" -noout -checkhost fixture.tailnet.ts.net >/dev/null
/usr/bin/openssl pkey -in "$etc/tls/active.pem" -noout -check >/dev/null

expect_fail 1 "renew rejects wrong SAN" "$tmp/bad-renew" \
  env SHIM_BAD_CERT=1 "$lib/renew-cert.sh" --config "$etc/config.json"
[[ "$(sha256sum "$etc/tls/active.pem" | awk '{print $1}')" == "$bundle_hash_after" ]]

expect_fail 1 "renew rejects substring SAN" "$tmp/sub-renew" \
  env SHIM_SUBSTRING_CERT=1 "$lib/renew-cert.sh" --config "$etc/config.json"
[[ "$(sha256sum "$etc/tls/active.pem" | awk '{print $1}')" == "$bundle_hash_after" ]]

# 4. Hibernation sleep-hook lifecycle & failure aborts hibernation
: > "$SHIM_LOG"
"$lib/sleep-hook.sh" pre
[[ -f "$tmp/root/run/wheelchair-secret-sleep.state" ]]
grep -q '^systemctl stop wheelchair-secret-tls.socket wheelchair-secret-machine.socket wheelchair-secret.service$' "$SHIM_LOG"
"$lib/sleep-hook.sh" post
[[ ! -e "$tmp/root/run/wheelchair-secret-sleep.state" ]]
grep -q '^systemctl start wheelchair-secret-tls.socket wheelchair-secret-machine.socket wheelchair-secret.service$' "$SHIM_LOG"

expect_fail 1 "sleep pre aborts hibernation on stop failure" "$tmp/sleep-fail" \
  env SHIM_STOP_FAIL=1 "$lib/sleep-hook.sh" pre
[[ ! -e "$tmp/root/run/wheelchair-secret-sleep.state" ]]

expect_fail 1 "sleep pre aborts hibernation if service remains active" "$tmp/sleep-active" \
  env SHIM_STILL_ACTIVE=1 "$lib/sleep-hook.sh" pre
[[ ! -e "$tmp/root/run/wheelchair-secret-sleep.state" ]]

# 5. Refusal cases (every failure must actually fail the suite if not refused)
expect_fail 2 "non-root without test root" "$tmp/refuse-root" \
  env -u WHEELCHAIR_SECRET_TEST_ROOT "$installer" --machine-user fixture-machine

expect_fail 2 "empty test root rejected" "$tmp/refuse-empty-root" \
  env WHEELCHAIR_SECRET_TEST_ROOT="" "$installer" --machine-user fixture-machine

expect_fail 2 "root path as test root rejected" "$tmp/refuse-slash-root" \
  env WHEELCHAIR_SECRET_TEST_ROOT="/" "$installer" --machine-user fixture-machine

(umask 022 && mkdir -p "$tmp/home/.local/state/wheelchair/worktrees" && cp -R "$tmp/tree" "$tmp/home/.local/state/wheelchair/worktrees/fixture")
expect_fail 3 "canonical worktree guard" "$tmp/refuse-wt" \
  env -u WHEELCHAIR_ALLOW_WORKTREE HOME="$tmp/home" "$tmp/home/.local/state/wheelchair/worktrees/fixture/secret-helper/install.sh" --machine-user fixture-machine

expect_fail 1 "untrusted source owner" "$tmp/refuse-owner" \
  env WHEELCHAIR_SECRET_TRUSTED_UID=99999 "$installer" --machine-user fixture-machine

# Group-write refusals on runtime, web asset, and script
chmod 0664 "$tmp/tree/secret-helper/service.py"
expect_fail 1 "group-writable service.py" "$tmp/refuse-perm-py" \
  "$installer" --machine-user fixture-machine
chmod 0644 "$tmp/tree/secret-helper/service.py"

chmod 0664 "$tmp/tree/secret-helper/web/entry.js"
expect_fail 1 "group-writable web/entry.js" "$tmp/refuse-perm-web" \
  "$installer" --machine-user fixture-machine
chmod 0644 "$tmp/tree/secret-helper/web/entry.js"

chmod 0775 "$tmp/tree/secret-helper/renew-cert.sh"
expect_fail 1 "group-writable renew-cert.sh" "$tmp/refuse-perm-sh" \
  "$installer" --machine-user fixture-machine
chmod 0755 "$tmp/tree/secret-helper/renew-cert.sh"

# Symlink refusal on manifest file
mv "$tmp/tree/secret-helper/web/entry.css" "$tmp/entry.css.orig"
ln -s "$tmp/entry.css.orig" "$tmp/tree/secret-helper/web/entry.css"
expect_fail 1 "symlink in web/entry.css" "$tmp/refuse-symlink" \
  "$installer" --machine-user fixture-machine
rm -f "$tmp/tree/secret-helper/web/entry.css"
mv "$tmp/entry.css.orig" "$tmp/tree/secret-helper/web/entry.css"

# Missing manifest file refusal
mv "$tmp/tree/secret-helper/broker_http.py" "$tmp/broker_http.py.orig"
expect_fail 1 "missing broker_http.py" "$tmp/refuse-missing" \
  "$installer" --machine-user fixture-machine
mv "$tmp/broker_http.py.orig" "$tmp/tree/secret-helper/broker_http.py"

expect_fail 1 "missing cgroup v2 memory controller" "$tmp/refuse-cgroup" \
  env WHEELCHAIR_SECRET_CGROUP_CONTROLLERS="$tmp/cgroup.empty" "$installer" --machine-user fixture-machine

expect_fail 1 "userspace-only networking" "$tmp/refuse-userspace" \
  env SHIM_USERSPACE_NET=1 "$installer" --machine-user fixture-machine

expect_fail 1 "tailscale OperatorUser equals machine user" "$tmp/refuse-op" \
  env SHIM_OPERATOR_USER=fixture-machine "$installer" --machine-user fixture-machine

expect_fail 1 "tailscale debug prefs failure fails closed" "$tmp/refuse-prefs-fail" \
  env SHIM_PREFS_FAIL=1 "$installer" --machine-user fixture-machine

expect_fail 1 "TS_PERMIT_CERT_UID equals machine UID" "$tmp/refuse-cert-uid" \
  env WHEELCHAIR_SECRET_TEST_TAILSCALED_ENV_FILE="$tmp/tailscaled.env.uid" "$installer" --machine-user fixture-machine

expect_fail 1 "TS_PERMIT_CERT_UID equals machine user" "$tmp/refuse-cert-user" \
  env WHEELCHAIR_SECRET_TEST_TAILSCALED_ENV_FILE="$tmp/tailscaled.env.user" "$installer" --machine-user fixture-machine

expect_fail 1 "missing tailscaled env file fails closed" "$tmp/refuse-cert-missing" \
  env WHEELCHAIR_SECRET_TEST_TAILSCALED_ENV_FILE="$tmp/nonexistent.env" "$installer" --machine-user fixture-machine

expect_fail 1 "occupied port (foreign listener, socket inactive)" "$tmp/refuse-port" \
  env SHIM_PORT_OCCUPIED=1 "$installer" --machine-user fixture-machine

expect_fail 1 "occupied port (foreign listener, socket active)" "$tmp/refuse-port-foreign-active" \
  env SHIM_PORT_FOREIGN_ACTIVE=1 SHIM_TLS_SOCKET_ACTIVE=1 "$installer" --machine-user fixture-machine

expect_fail 1 "occupied port (wildcard bind)" "$tmp/refuse-port-wildcard" \
  env SHIM_PORT_WILDCARD=1 SHIM_TLS_SOCKET_ACTIVE=1 "$installer" --machine-user fixture-machine

expect_fail 1 "bad certificate on install" "$tmp/refuse-cert" \
  env SHIM_BAD_CERT=1 "$installer" --machine-user fixture-machine

expect_fail 1 "substring SAN certificate on install" "$tmp/refuse-sub-cert" \
  env SHIM_SUBSTRING_CERT=1 "$installer" --machine-user fixture-machine

expect_fail 2 "invalid machine user root" "$tmp/refuse-mu-root" \
  "$installer" --machine-user root

expect_fail 2 "invalid machine user wheelchair-secret" "$tmp/refuse-mu-svc" \
  "$installer" --machine-user wheelchair-secret

# 6. Uninstall
: > "$SHIM_LOG"
"$installer" --uninstall
[[ ! -e "$lib" && ! -e "$etc" && ! -e "$state" ]]
[[ -z $(find "$tmp/root" -type f -print) ]]
grep -q '^systemctl daemon-reload$' "$SHIM_LOG"
if grep -q 'tailscale serve\|tailscale funnel' "$SHIM_LOG"; then
  echo "FAIL: uninstall must not modify Tailscale Serve/Funnel routes" >&2
  exit 1
fi

printf 'PASS secret-helper installer, renewal, sleep lifecycle, uninstall, and refusals\n'
