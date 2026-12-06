#!/bin/bash
set -euo pipefail
umask 027

R=${WHEELCHAIR_SECRET_TEST_ROOT:-}
FIXTURE_MODE=0
if [[ -n "$R" ]]; then
  if (( EUID == 0 )) || [[ "$R" != /* || "$R" == "/" ]]; then
    echo "Invalid WHEELCHAIR_SECRET_TEST_ROOT: $R" >&2
    exit 2
  fi
  FIXTURE_MODE=1
else
  R=""
  export PATH=/usr/sbin:/usr/bin:/sbin:/bin
  if (( EUID != 0 )); then
    echo 'renew-cert.sh must run as root.' >&2
    exit 2
  fi
fi

CONFIG="${R}/etc/wheelchair-secret/config.json"

while (( $# > 0 )); do
  case "$1" in
    --config)
      [[ $# -ge 2 ]] || { echo "Usage: renew-cert.sh [--config <path>]" >&2; exit 2; }
      CONFIG=$2
      shift 2
      ;;
    *)
      echo "Usage: renew-cert.sh [--config <path>]" >&2
      exit 2
      ;;
  esac
done

if [[ ! -f "$CONFIG" ]]; then
  echo "Config not found: $CONFIG" >&2
  exit 1
fi

readarray -t cfg < <(/usr/bin/python3 -c '
import json, sys
with open(sys.argv[1], "r", encoding="utf-8") as fh:
    data = json.load(fh)
for key in ("hostname", "cert_file", "key_file"):
    val = data.get(key)
    if not isinstance(val, str) or not val:
        sys.exit(1)
    print(val)
' "$CONFIG")

hostname=${cfg[0]}
cert_file=${R}${cfg[1]}
key_file=${R}${cfg[2]}
if (( FIXTURE_MODE == 1 )) && [[ ${cfg[1]} == "$R"* ]]; then
  cert_file=${cfg[1]}
  key_file=${cfg[2]}
fi
if [[ "$cert_file" != "$R/etc/wheelchair-secret/tls/active.pem" || "$key_file" != "$cert_file" ]]; then
  echo 'The private credential service must use its installed TLS bundle. Upgrade from the protected checkout.' >&2
  exit 1
fi

tls_dir=$(dirname "$cert_file")
install -d -m 0750 "$tls_dir"

tmp_cert=$(mktemp "$tls_dir/.cert.pem.XXXXXX")
tmp_key=$(mktemp "$tls_dir/.key.pem.XXXXXX")
tmp_bundle=$(mktemp "$tls_dir/.active.pem.XXXXXX")
cleanup() {
  rm -f "$tmp_cert" "$tmp_key" "$tmp_bundle"
}
trap cleanup EXIT

tailscale cert --cert-file "$tmp_cert" --key-file "$tmp_key" "$hostname"

# Verify certificate validity, system trust (in production), exact DNS SAN, and key match before swapping.
if ! /usr/bin/openssl x509 -in "$tmp_cert" -noout -checkend 0 >/dev/null 2>&1; then
  echo "Refusing invalid or expired certificate for $hostname." >&2
  exit 1
fi

if (( FIXTURE_MODE == 0 )); then
  if ! /usr/bin/openssl verify -untrusted "$tmp_cert" "$tmp_cert" >/dev/null 2>&1; then
    echo "Refusing certificate for $hostname: failed system trust verification." >&2
    exit 1
  fi
fi

if ! /usr/bin/python3 - "$tmp_cert" "$tmp_key" "$hostname" <<'PY'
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
mv -fT "$tmp_bundle" "$cert_file"

systemctl reload wheelchair-secret.service
