#!/bin/bash
set -euo pipefail
umask 027

source_path=${BASH_SOURCE[0]}
source_dir=${source_path%/*}
[[ "$source_dir" != "$source_path" ]] || source_dir=.
ROOT="$(cd "$source_dir/.." && pwd -P)"
R=${WHEELCHAIR_SECRET_TEST_ROOT:-}
FIXTURE_MODE=0

usage() {
  echo 'Usage: secret-helper/install.sh [--machine-user <user>] [--port <port>] [--uninstall]' >&2
  exit 2
}

UNINSTALL=0
MACHINE_USER=${SUDO_USER:-}
PORT=8446

while (( $# > 0 )); do
  case "$1" in
    --uninstall)
      UNINSTALL=1
      shift
      ;;
    --machine-user)
      [[ $# -ge 2 ]] || usage
      MACHINE_USER=$2
      shift 2
      ;;
    --port)
      [[ $# -ge 2 ]] || usage
      PORT=$2
      shift 2
      ;;
    -h|--help)
      usage
      ;;
    *)
      usage
      ;;
  esac
done

if [[ -n "$R" ]]; then
  if (( EUID == 0 )); then
    echo 'Run the installer fixture as an unprivileged user.' >&2
    exit 2
  fi
  case "$R" in
    /|/etc|/etc/*|/usr|/usr/*|/var|/var/*|/run|/run/*|/bin|/sbin|/lib|/lib64)
      echo "Refusing unsafe WHEELCHAIR_SECRET_TEST_ROOT: $R" >&2
      exit 2
      ;;
  esac
  if [[ "$R" != /* ]]; then
    echo "WHEELCHAIR_SECRET_TEST_ROOT must be an absolute path: $R" >&2
    exit 2
  fi
  FIXTURE_MODE=1
  TRUSTED_UID=${WHEELCHAIR_SECRET_TRUSTED_UID:-0}
  ALLOW_STICKY_TMP=${WHEELCHAIR_SECRET_TEST_ALLOW_STICKY_TMP:-0}
  CGROUP_CONTROLLERS=${WHEELCHAIR_SECRET_CGROUP_CONTROLLERS:-/sys/fs/cgroup/cgroup.controllers}
  TAILSCALED_ENV_FILE=${WHEELCHAIR_SECRET_TEST_TAILSCALED_ENV_FILE:-}
else
  R=""
  export PATH=/usr/sbin:/usr/bin:/sbin:/bin
  if (( EUID != 0 )); then
    echo 'secret-helper/install.sh must run as root (for example via sudo from an admin session).' >&2
    exit 2
  fi
  TRUSTED_UID=0
  ALLOW_STICKY_TMP=0
  CGROUP_CONTROLLERS=/sys/fs/cgroup/cgroup.controllers
  TAILSCALED_ENV_FILE=""
fi

# Single explicit installation manifest used for both source-trust verification and installation.
MANIFEST_DIRS=(
  "install"
  "secret-helper"
  "secret-helper/web"
  "secret-helper/systemd"
)

MANIFEST_SUPPORT_FILES=(
  "install/guard.sh"
  "secret-helper/install.sh"
)

MANIFEST_RUNTIME_FILES=(
  "service.py"
  "enroll.py"
  "broker_schema.py"
  "broker_security.py"
  "broker_state.py"
  "broker_http.py"
)

MANIFEST_WEB_FILES=(
  "web/index.html"
  "web/entry.js"
  "web/entry.css"
)

MANIFEST_SCRIPT_FILES=(
  "renew-cert.sh"
  "sleep-hook.sh"
)

MANIFEST_DOC_FILES=(
  "README.md"
)

MANIFEST_UNIT_FILES=(
  "systemd/wheelchair-secret.service"
  "systemd/wheelchair-secret-tls.socket"
  "systemd/wheelchair-secret-machine.socket"
  "systemd/wheelchair-secret-cert-renew.service"
  "systemd/wheelchair-secret-cert-renew.timer"
  "systemd/wheelchair-secret-sleep.service"
)

# Verify effective ownership, types, no symlinks, and write permissions of all parent dirs
# and every manifest path before sourcing or copying any project files.
verify_source_trust() {
  local all_dirs=("${MANIFEST_DIRS[@]}")
  local all_files=("${MANIFEST_SUPPORT_FILES[@]}")
  local f
  for f in "${MANIFEST_RUNTIME_FILES[@]}" "${MANIFEST_WEB_FILES[@]}" "${MANIFEST_SCRIPT_FILES[@]}" "${MANIFEST_DOC_FILES[@]}" "${MANIFEST_UNIT_FILES[@]}"; do
    all_files+=("secret-helper/$f")
  done

  /usr/bin/python3 - "$ROOT" "$TRUSTED_UID" "$ALLOW_STICKY_TMP" \
    --dirs "${all_dirs[@]}" --files "${all_files[@]}" <<'PY'
import os, stat, sys

root_raw = sys.argv[1]
trusted_uid = int(sys.argv[2])
allow_sticky_tmp = sys.argv[3] == "1"

args = sys.argv[4:]
dirs_idx = args.index("--dirs")
files_idx = args.index("--files")
manifest_dirs = args[dirs_idx + 1:files_idx]
manifest_files = args[files_idx + 1:]

def check_path(p, expected_kind, is_ancestor=False):
    try:
        st = os.lstat(p)
    except FileNotFoundError:
        sys.stderr.write(f"Missing required source path: {p}\n")
        sys.exit(1)
    if stat.S_ISLNK(st.st_mode):
        sys.stderr.write(f"Refusing symlink in source path: {p}\n")
        sys.exit(1)
    if expected_kind == "dir" and not stat.S_ISDIR(st.st_mode):
        sys.stderr.write(f"Expected directory, got non-directory: {p}\n")
        sys.exit(1)
    if expected_kind == "file" and not stat.S_ISREG(st.st_mode):
        sys.stderr.write(f"Expected regular file, got non-regular file: {p}\n")
        sys.exit(1)
    if st.st_mode & (stat.S_ISUID | stat.S_ISGID):
        sys.stderr.write(f"Refusing SUID/SGID mode ({oct(st.st_mode & 0o7777)}) on {p}\n")
        sys.exit(1)
    if allow_sticky_tmp and is_ancestor and stat.S_ISDIR(st.st_mode) and st.st_uid == 0:
        if (st.st_mode & stat.S_ISVTX) or not (st.st_mode & 0o022):
            return
    if st.st_uid != trusted_uid:
        sys.stderr.write(f"Untrusted owner (uid {st.st_uid}, expected {trusted_uid}) on {p}\n")
        sys.exit(1)
    if st.st_mode & 0o022:
        sys.stderr.write(f"Unsafe group/world write permission ({oct(st.st_mode & 0o777)}) on {p}\n")
        sys.exit(1)

# Verify raw root and every ancestor up to /
root_real = os.path.realpath(root_raw)
if root_real != os.path.abspath(root_raw):
    sys.stderr.write(f"Refusing symlinked root path: {root_raw}\n")
    sys.exit(1)

cur = root_real
while True:
    check_path(cur, "dir", is_ancestor=True)
    parent = os.path.dirname(cur)
    if parent == cur:
        break
    cur = parent

for rel in manifest_dirs:
    check_path(os.path.join(root_real, rel), "dir")

for rel in manifest_files:
    check_path(os.path.join(root_real, rel), "file")
PY
}

verify_source_trust

# shellcheck source=../install/guard.sh
. "$ROOT/install/guard.sh"
guard_canonical_clone "$ROOT" secret-helper/install.sh

lib_dir="$R/usr/lib/wheelchair-secret"
state_dir="$R/var/lib/wheelchair-secret"
etc_dir="$R/etc/wheelchair-secret"
tls_dir="$etc_dir/tls"
config="$etc_dir/config.json"
unit_dir="$R/etc/systemd/system"
legacy_sleep_hook="$R/usr/lib/systemd/system-sleep/wheelchair-secret"

if (( UNINSTALL == 1 )); then
  systemctl disable --now \
    wheelchair-secret-cert-renew.timer \
    wheelchair-secret-cert-renew.service \
    wheelchair-secret-sleep.service \
    wheelchair-secret.service \
    wheelchair-secret-tls.socket \
    wheelchair-secret-machine.socket 2>/dev/null || true
  rm -f \
    "$unit_dir/wheelchair-secret.service" \
    "$unit_dir/wheelchair-secret-tls.socket" \
    "$unit_dir/wheelchair-secret-machine.socket" \
    "$unit_dir/wheelchair-secret-cert-renew.service" \
    "$unit_dir/wheelchair-secret-cert-renew.timer" \
    "$unit_dir/wheelchair-secret-sleep.service" \
    "$legacy_sleep_hook" \
    "$R/run/wheelchair-secret-sleep.state"
  rm -rf "$etc_dir" "$lib_dir" "$state_dir"
  systemctl daemon-reload
  exit 0
fi

# Validate port
if ! [[ "$PORT" =~ ^[0-9]+$ ]] || (( PORT < 1 || PORT > 65535 )); then
  echo "Invalid port: $PORT" >&2
  exit 2
fi

# Validate machine user
if [[ -z "$MACHINE_USER" ]]; then
  echo 'Specify --machine-user <user> or run with sudo from the ordinary machine user.' >&2
  exit 2
fi
if [[ "$MACHINE_USER" == "root" || "$MACHINE_USER" == "wheelchair-secret" ]]; then
  echo "Refusing invalid machine user: $MACHINE_USER" >&2
  exit 2
fi
if ! machine_uid=$(id -u "$MACHINE_USER" 2>/dev/null) || ! machine_group=$(id -gn "$MACHINE_USER" 2>/dev/null); then
  echo "Machine user does not exist: $MACHINE_USER" >&2
  exit 2
fi
if (( machine_uid == 0 )); then
  echo "Refusing machine user with UID 0: $MACHINE_USER" >&2
  exit 2
fi

# Check that machine_uid / group / world cannot write to any path under secret-helper/
if ! /usr/bin/python3 - "$ROOT/secret-helper" "$machine_uid" <<'PY'
import os, stat, sys
path = os.path.realpath(sys.argv[1])
uid = int(sys.argv[2])
for dirpath, dirnames, filenames in os.walk(path, followlinks=False):
    for p in [dirpath] + [os.path.join(dirpath, d) for d in dirnames] + [os.path.join(dirpath, f) for f in filenames]:
        st = os.lstat(p)
        if stat.S_ISLNK(st.st_mode):
            sys.stderr.write(f"Refusing symlink under secret-helper: {p}\n")
            sys.exit(1)
        if st.st_uid == uid or (st.st_mode & 0o022):
            sys.stderr.write(f"Machine UID {uid} or group/world can alter source path {p}\n")
            sys.exit(1)
PY
then
  exit 1
fi

# Require unified cgroup v2 memory controller for MemorySwapMax=0
if [[ ! -r "$CGROUP_CONTROLLERS" ]] || ! grep -qw 'memory' "$CGROUP_CONTROLLERS"; then
  echo "Unified cgroup v2 memory controller is required (missing 'memory' in $CGROUP_CONTROLLERS)." >&2
  exit 1
fi

# Verify Tailscale status, DNSName, IPv4, and real network interface (not userspace-only)
if ! ts_status=$(tailscale status --json 2>/dev/null); then
  echo 'Tailscale is not running or status failed.' >&2
  exit 1
fi

readarray -t ts_info < <(/usr/bin/python3 -c '
import ipaddress, json, sys
try:
    data = json.load(sys.stdin)
    self_node = data["Self"]
    dns = self_node["DNSName"].rstrip(".")
    assert dns
    host = self_node.get("HostName") or dns.split(".")[0]
    ips = self_node.get("TailscaleIPs") or []
    ipv4 = ""
    for ip in ips:
        addr = ipaddress.ip_address(ip)
        if addr.version == 4:
            ipv4 = str(addr)
            break
    assert ipv4
    print(dns)
    print(host)
    print(ipv4)
except Exception as exc:
    sys.stderr.write(f"Invalid Tailscale status: {exc}\n")
    sys.exit(1)
' <<<"$ts_status")

HOSTNAME_FQDN=${ts_info[0]}
MACHINE_NAME=${ts_info[1]}
TAILNET_ADDRESS=${ts_info[2]}

# Verify tailnet_address is bound to a kernel network interface (refuse userspace-only networking)
if ! tailnet_iface=$(ip -o addr show 2>/dev/null | /usr/bin/python3 -c '
import sys
target = sys.argv[1]
for line in sys.stdin:
    parts = line.split()
    if len(parts) >= 4 and parts[2] == "inet":
        addr = parts[3].split("/", 1)[0]
        if addr == target:
            print(parts[1])
            sys.exit(0)
sys.exit(1)
' "$TAILNET_ADDRESS"); then
  echo "Tailnet address $TAILNET_ADDRESS has no kernel network interface (userspace-only networking is unsupported)." >&2
  exit 1
fi

# Fail closed if machine account is Tailscale OperatorUser
if ! ts_prefs=$(tailscale debug prefs 2>/dev/null); then
  echo 'Unable to inspect Tailscale prefs (tailscale debug prefs failed); refusing installation.' >&2
  exit 1
fi

if ! /usr/bin/python3 -c '
import json, sys
machine_user, machine_uid = sys.argv[1], sys.argv[2]
try:
    prefs = json.load(sys.stdin)
except Exception as exc:
    sys.stderr.write(f"Invalid tailscale debug prefs JSON: {exc}\n")
    sys.exit(1)
op_user = str(prefs.get("OperatorUser") or "").strip()
if op_user and op_user in (machine_user, machine_uid):
    sys.stderr.write(f"Refusing installation: machine user {machine_user} is configured as Tailscale OperatorUser.\n")
    sys.exit(1)
' "$MACHINE_USER" "$machine_uid" <<<"$ts_prefs"; then
  exit 1
fi

# Fail closed if machine account is TS_PERMIT_CERT_UID on running tailscaled
if (( FIXTURE_MODE == 1 )); then
  if [[ -z "$TAILSCALED_ENV_FILE" || ! -r "$TAILSCALED_ENV_FILE" ]]; then
    echo 'Fixture mode requires readable WHEELCHAIR_SECRET_TEST_TAILSCALED_ENV_FILE for TS_PERMIT_CERT_UID check.' >&2
    exit 1
  fi
  tailscaled_env_src="$TAILSCALED_ENV_FILE"
else
  ts_pid=$(systemctl show -p MainPID --value tailscaled.service 2>/dev/null || true)
  if [[ -z "$ts_pid" || "$ts_pid" == "0" ]]; then
    ts_pid=$(pgrep -x tailscaled 2>/dev/null | head -n 1 || true)
  fi
  if [[ -z "$ts_pid" || ! -r "/proc/$ts_pid/environ" ]]; then
    echo 'Unable to inspect running tailscaled process environment for TS_PERMIT_CERT_UID; refusing installation.' >&2
    exit 1
  fi
  tailscaled_env_src="/proc/$ts_pid/environ"
fi

if ! /usr/bin/python3 - "$tailscaled_env_src" "$MACHINE_USER" "$machine_uid" <<'PY'
import sys
env_path, machine_user, machine_uid = sys.argv[1:4]
try:
    with open(env_path, "rb") as fh:
        raw = fh.read()
except OSError as exc:
    sys.stderr.write(f"Cannot read tailscaled environment {env_path}: {exc}\n")
    sys.exit(1)
sep = b"\x00" if b"\x00" in raw else b"\n"
for entry in raw.split(sep):
    if not entry or b"=" not in entry:
        continue
    k, v = entry.split(b"=", 1)
    if k.decode("utf-8", errors="replace").strip() == "TS_PERMIT_CERT_UID":
        val = v.decode("utf-8", errors="replace").strip()
        if val and val in (machine_user, machine_uid):
            sys.stderr.write(f"Refusing installation: TS_PERMIT_CERT_UID={val} permits machine user {machine_user} to fetch TLS keys.\n")
            sys.exit(1)
PY
then
  exit 1
fi

# Refuse occupied port; distinguish existing wheelchair-secret-tls.socket reuse from foreign listeners
if ss_out=$(ss -Htanp "sport = :$PORT" 2>/dev/null) && [[ -n "$ss_out" ]]; then
  tls_socket_active=0
  svc_main_pid=""
  if systemctl is-active --quiet wheelchair-secret-tls.socket 2>/dev/null; then
    tls_socket_active=1
    svc_main_pid=$(systemctl show -p MainPID --value wheelchair-secret.service 2>/dev/null || true)
  fi
  if ! /usr/bin/python3 -c '
import re, sys
target_ip, port, tls_active_str, svc_pid = sys.argv[1:5]
tls_active = tls_active_str == "1"
exact_locals = {f"{target_ip}:{port}", f"[{target_ip}]:{port}"}
any_locals = exact_locals | {f"0.0.0.0:{port}", f"*:{port}", f"[::]:{port}"}

for line in sys.stdin:
    parts = line.split()
    if len(parts) < 4 or parts[0] != "LISTEN":
        continue
    local = parts[3]
    if local not in any_locals:
        continue
    # Wildcard binds or inactive socket are always foreign conflicts.
    if not tls_active or local not in exact_locals:
        sys.stderr.write(f"Port {port} is occupied by a foreign or wildcard listener ({local}).\n")
        sys.exit(1)
    rest = " ".join(parts[5:]) if len(parts) > 5 else ""
    pids = set(re.findall(r"pid=(\d+)", rest))
    procs = set(re.findall(r"\(\"([^\"]+)\"", rest))
    allowed_pids = {"1"}
    if svc_pid and svc_pid != "0":
        allowed_pids.add(svc_pid)
    if not (pids & allowed_pids) and "systemd" not in procs:
        sys.stderr.write(f"Port {port} on {local} is occupied by a foreign process: {rest or '\''unknown'\''}.\n")
        sys.exit(1)
sys.exit(0)
' "$TAILNET_ADDRESS" "$PORT" "$tls_socket_active" "$svc_main_pid" <<<"$ss_out"; then
    exit 1
  fi
fi

# Create dedicated non-root OS account (production only)
if (( FIXTURE_MODE == 0 )); then
  if ! id -u wheelchair-secret >/dev/null 2>&1; then
    useradd --system --no-create-home --home-dir /var/lib/wheelchair-secret --shell /usr/sbin/nologin --user-group wheelchair-secret
  fi
fi

# Prepare directories
install -d -m 0755 "$lib_dir" "$lib_dir/web" "$unit_dir"
install -d -m 0750 "$etc_dir" "$tls_dir"
install -d -m 0700 "$state_dir"

# Obtain and validate Tailscale TLS certificate before committing config/units
tmp_cert=$(mktemp "$tls_dir/.cert.pem.XXXXXX")
tmp_key=$(mktemp "$tls_dir/.key.pem.XXXXXX")
tmp_bundle=$(mktemp "$tls_dir/.active.pem.XXXXXX")
cleanup_tmp() {
  rm -f "$tmp_cert" "$tmp_key" "$tmp_bundle"
}
trap cleanup_tmp EXIT

tailscale cert --cert-file "$tmp_cert" --key-file "$tmp_key" "$HOSTNAME_FQDN"

if ! /usr/bin/openssl x509 -in "$tmp_cert" -noout -checkend 0 >/dev/null 2>&1; then
  echo "Invalid or expired certificate for $HOSTNAME_FQDN." >&2
  exit 1
fi

if (( FIXTURE_MODE == 0 )); then
  if ! /usr/bin/openssl verify -untrusted "$tmp_cert" "$tmp_cert" >/dev/null 2>&1; then
    echo "Certificate for $HOSTNAME_FQDN failed system trust verification." >&2
    exit 1
  fi
fi

if ! /usr/bin/python3 - "$tmp_cert" "$tmp_key" "$HOSTNAME_FQDN" <<'PY'
import ssl, subprocess, sys
cert_path, key_path, expected_host = sys.argv[1:4]
expected = expected_host.strip().lower().rstrip(".")
cert_info = ssl._ssl._test_decode_cert(cert_path)
san = cert_info.get("subjectAltName") or ()
dns_names = [val.strip().lower().rstrip(".") for kind, val in san if kind == "DNS"]
if expected not in dns_names:
    sys.stderr.write(f"Certificate DNS SANs {dns_names!r} do not match exact hostname {expected}\n")
    sys.exit(1)
cert_pub = subprocess.check_output(["/usr/bin/openssl", "x509", "-in", cert_path, "-noout", "-pubkey"])
key_pub = subprocess.check_output(["/usr/bin/openssl", "pkey", "-in", key_path, "-pubout"])
if cert_pub != key_pub:
    sys.stderr.write("Certificate public key does not match private key\n")
    sys.exit(1)
ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
ctx.load_cert_chain(certfile=cert_path, keyfile=key_path)
PY
then
  exit 1
fi

cat "$tmp_cert" "$tmp_key" > "$tmp_bundle"
chmod 0640 "$tmp_bundle"
if (( FIXTURE_MODE == 0 )); then
  chown root:wheelchair-secret "$tmp_bundle"
fi
mv -fT "$tmp_bundle" "$tls_dir/active.pem"

# Install runtime, web assets, scripts, and docs from the manifest
for f in "${MANIFEST_RUNTIME_FILES[@]}" "${MANIFEST_WEB_FILES[@]}" "${MANIFEST_DOC_FILES[@]}"; do
  install -m 0644 "$ROOT/secret-helper/$f" "$lib_dir/$f"
done
for f in "${MANIFEST_SCRIPT_FILES[@]}"; do
  install -m 0755 "$ROOT/secret-helper/$f" "$lib_dir/$f"
done

# Remove legacy system-sleep hook if upgrading from an earlier layout
rm -f "$legacy_sleep_hook"

# Write /etc/wheelchair-secret/config.json
/usr/bin/python3 - "$config" "$HOSTNAME_FQDN" "$PORT" "$TAILNET_ADDRESS" "$tailnet_iface" "$machine_uid" "$MACHINE_NAME" <<'PY'
import json, sys
cfg_path, hostname, port, tailnet_address, tailnet_interface, machine_uid, machine_name = sys.argv[1:8]
data = {
    "hostname": hostname,
    "port": int(port),
    "tailnet_address": tailnet_address,
    "tailnet_interface": tailnet_interface,
    "machine_uid": int(machine_uid),
    "machine_name": machine_name,
    "state_dir": "/var/lib/wheelchair-secret",
    "cert_file": "/etc/wheelchair-secret/tls/active.pem",
    "key_file": "/etc/wheelchair-secret/tls/active.pem",
    "web_dir": "/usr/lib/wheelchair-secret/web",
}
with open(cfg_path, "w", encoding="utf-8") as fh:
    json.dump(data, fh, indent=2)
    fh.write("\n")
PY
chmod 0640 "$config"

# Render and install systemd units from manifest
for unit_rel in "${MANIFEST_UNIT_FILES[@]}"; do
  unit_name=$(basename "$unit_rel")
  if [[ "$unit_name" == "wheelchair-secret-tls.socket" ]]; then
    /usr/bin/python3 - "$ROOT/secret-helper/$unit_rel" "$unit_dir/$unit_name" "$TAILNET_ADDRESS" "$PORT" "$tailnet_iface" <<'PY'
import sys
src, dst, addr, port, iface = sys.argv[1:6]
with open(src, "r", encoding="utf-8") as fh:
    text = fh.read()
text = text.replace("@TAILNET_ADDRESS@", addr).replace("@PORT@", port).replace("@TAILNET_IFACE@", iface)
with open(dst, "w", encoding="utf-8") as fh:
    fh.write(text)
PY
    chmod 0644 "$unit_dir/$unit_name"
  elif [[ "$unit_name" == "wheelchair-secret-machine.socket" ]]; then
    /usr/bin/python3 - "$ROOT/secret-helper/$unit_rel" "$unit_dir/$unit_name" "$machine_group" <<'PY'
import sys
src, dst, grp = sys.argv[1:4]
with open(src, "r", encoding="utf-8") as fh:
    text = fh.read()
text = text.replace("@MACHINE_GROUP@", grp)
with open(dst, "w", encoding="utf-8") as fh:
    fh.write(text)
PY
    chmod 0644 "$unit_dir/$unit_name"
  else
    install -m 0644 "$ROOT/secret-helper/$unit_rel" "$unit_dir/$unit_name"
  fi
done

# Set ownership on installed files (production only)
if (( FIXTURE_MODE == 0 )); then
  chown -R root:root "$lib_dir" \
    "$unit_dir/wheelchair-secret.service" \
    "$unit_dir/wheelchair-secret-tls.socket" \
    "$unit_dir/wheelchair-secret-machine.socket" \
    "$unit_dir/wheelchair-secret-cert-renew.service" \
    "$unit_dir/wheelchair-secret-cert-renew.timer" \
    "$unit_dir/wheelchair-secret-sleep.service"
  chown root:wheelchair-secret "$etc_dir" "$tls_dir" "$config" "$tls_dir/active.pem"
  chown -R wheelchair-secret:wheelchair-secret "$state_dir"
fi

# Enroll owner credential if not already enrolled
if [[ ! -f "$state_dir/owner.json" ]]; then
  if (( FIXTURE_MODE == 0 )); then
    /usr/bin/python3 "$lib_dir/enroll.py" --config "$config"
    chown wheelchair-secret:wheelchair-secret "$state_dir/owner.json"
  else
    # In fixture mode, call enroll_owner directly into temp state_dir without touching /var/lib
    # and without printing the generated credential to test logs.
    /usr/bin/python3 - "$lib_dir" "$state_dir" <<'PY'
import sys
sys.path.insert(0, sys.argv[1])
from enroll import enroll_owner
_cred, _owner_path = enroll_owner(sys.argv[2])
PY
  fi
  chmod 0600 "$state_dir/owner.json"
fi

systemctl daemon-reload
systemctl enable \
  wheelchair-secret-tls.socket \
  wheelchair-secret-machine.socket \
  wheelchair-secret.service \
  wheelchair-secret-cert-renew.timer \
  wheelchair-secret-sleep.service
systemctl restart \
  wheelchair-secret-tls.socket \
  wheelchair-secret-machine.socket \
  wheelchair-secret.service \
  wheelchair-secret-cert-renew.timer
