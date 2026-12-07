# wheelchair-secret — Administrator Guide

`secret-helper/` provides the Linux/systemd private credential broker (`wheelchair-secret.service`) for Wheelchair. The ordinary `./install.sh` never installs, updates, or touches this service.

## Requirements

- Linux with systemd and unified cgroup v2 `memory` controller (`/sys/fs/cgroup/cgroup.controllers` must include `memory`).
- Tailscale running with a kernel network interface (userspace-only networking is unsupported) and HTTPS certificates enabled for your tailnet.
- The ordinary machine user must **not** be configured as Tailscale `OperatorUser` or in `tailscaled`'s `TS_PERMIT_CERT_UID`.
- `python3` and `openssl`.
- Synchronized UTC host clocks (hub and broker clocks must agree within ±60 seconds for request registration). If the broker is offline when a 1-hour request code expires, the hub keeps the thread blocked for archive/handoff until the broker confirms closure or restarts; expired codes are refused.

## Staging a Verified Checkout

Never run `secret-helper/install.sh` from an agent-writable worktree or checkout. Stage and verify the repository in an administrator-owned directory that the ordinary machine account cannot alter:

```bash
# As root in an admin session:
sudo install -d -m 0755 -o root -g root /usr/local/src/wheelchair-secret
sudo git clone https://github.com/brilliantshine/wheelchair.git /usr/local/src/wheelchair-secret
cd /usr/local/src/wheelchair-secret

# Verify the expected release tag or commit SHA independently of the agent account:
sudo git fetch --tags origin
sudo git checkout <verified-tag-or-commit>
sudo git rev-parse HEAD   # confirm against expected commit

# Verify parent directory ownership and permissions before running with privileges:
namei -l /usr/local/src/wheelchair-secret/secret-helper/install.sh
```

Every parent directory up to `/` and every file/directory in the installation manifest (`install/guard.sh`, `secret-helper/install.sh`, `service.py`, `enroll.py`, `broker_{schema,security,state,http}.py`, `web/{index.html,entry.js,entry.css}`, `renew-cert.sh`, `sleep-hook.sh`, `README.md`, and `systemd/*`) must be owned by `root`, not symlinks, and not group- or world-writable. `install.sh` pins `TRUSTED_UID=0`, cgroup paths, and `PATH=/usr/sbin:/usr/bin:/sbin:/bin` in production and enforces source trust before sourcing or copying any files.

## Install, Upgrade, and Uninstall

```bash
# Install (or upgrade) specifying the ordinary machine user (or run via sudo from that user):
sudo /usr/local/src/wheelchair-secret/secret-helper/install.sh --machine-user <machine-user> [--port 8446]
```

On first install, `enroll.py` generates a high-entropy owner sign-in credential and prints it once to your admin terminal. Store it in your password manager and record the exact enrolled HTTPS origin (keep a bookmark as a fallback, and save the same origin in each browser via **Set up private entry** on a private request card):

```text
https://<tailscale-dns-name>:8446/
```

When `--port` is set to a custom port, use `https://<hostname>:<port>/` (or `https://<hostname>/` for port `443`). Existing installs need no broker or installer change to use **Open private entry** on the card. Store no credentials in browser enrollment; the owner still signs in on the private page with the enrolled owner credential.

To recover the exact `hostname` and `port` later on the host, read the root-managed `/etc/wheelchair-secret/config.json` as root:

```bash
sudo /usr/bin/python3 -c 'import json; c = json.load(open("/etc/wheelchair-secret/config.json")); print(c["hostname"], c["port"])'
```

To regenerate the owner credential (invalidating all existing browser sessions):

```bash
sudo /usr/bin/python3 /usr/lib/wheelchair-secret/enroll.py --config /etc/wheelchair-secret/config.json
```

To uninstall (leaves Tailscale Serve/Funnel routes untouched):

```bash
sudo /usr/local/src/wheelchair-secret/secret-helper/install.sh --uninstall
```

## Hibernation and Socket Lifecycle

- `wheelchair-secret-sleep.service` is required by and ordered before `systemd-hibernate.service`, `systemd-hybrid-sleep.service` and `systemd-suspend-then-hibernate.service`.
- Before hibernation begins, `sleep-hook.sh pre` stops `wheelchair-secret-tls.socket`, `wheelchair-secret-machine.socket`, and `wheelchair-secret.service` together (preventing socket activation from reopening the service during stop) and fails non-zero if any unit remains active, aborting hibernation. On resume (`StopWhenUnneeded=yes`), `sleep-hook.sh post` restarts the sockets and service with fresh instance state.
- `wheelchair-secret.service` does not set `RuntimeDirectory=wheelchair-secret`, so restarting the service preserves `/run/wheelchair-secret/machine.sock` owned by `wheelchair-secret-machine.socket`.

## Certificate Renewal

- `wheelchair-secret-cert-renew.timer` runs `renew-cert.sh` daily.
- `renew-cert.sh` fetches the new cert/key to temporary files, verifies expiry, system trust (`openssl verify`), exact DNS SAN, and key match before touching the deployed pair, then replaces one root-owned PEM bundle by atomic rename. After the replacement it sends `SIGHUP` through `systemctl reload wheelchair-secret.service`. The broker loads a single bundle revision and keeps active grants across reload.

## Post-Build Verification Checks

Run these checks on the live machine after installation:

### 1. Trusted-device owner check

From a trusted tailnet device outside the ordinary machine account:

1. Open `https://<tailscale-dns-name>:<port>/` in a browser.
2. Confirm the TLS certificate is trusted by the browser and issued for `<tailscale-dns-name>`.
3. Sign in with the enrolled owner credential and verify `/api/overview` loads.

### 2. Unprivileged local probe (machine account)

Run from the ordinary machine account (`<machine-user>`):

```bash
# Key, config, and owner verifier must be unreadable by the machine account:
test ! -r /etc/wheelchair-secret/tls/active.pem && echo "PASS: TLS bundle unreadable"
test ! -r /etc/wheelchair-secret/config.json && echo "PASS: config.json unreadable"
test ! -r /var/lib/wheelchair-secret/owner.json && echo "PASS: owner.json unreadable"

# Unauthenticated API call to the protected HTTPS listener must be refused:
private_origin="https://<tailscale-dns-name>:8446"
curl --silent --show-error --output /dev/null --write-out '%{http_code}\n' \
  -H "Origin: $private_origin" -H 'Content-Type: application/json' -d '{}' \
  "$private_origin/api/overview"
# Expect 401. A TLS or connection failure requires separate investigation.
```

### 3. Verify Tailscale operator and cert-UID isolation (admin check)

Run as root on the host:

```bash
# OperatorUser must be empty or not the machine user:
tailscale debug prefs | python3 -c 'import json,sys; print("OperatorUser=", json.load(sys.stdin).get("OperatorUser"))'

# TS_PERMIT_CERT_UID must not be set to the machine user or UID:
tr '\0' '\n' < "/proc/$(pgrep -xo tailscaled)/environ" | grep '^TS_PERMIT_CERT_UID=' || echo "TS_PERMIT_CERT_UID unset"
```

### 4. Inspect actual no-swap and core-dump limits

```bash
systemctl show -p MemorySwapMax,LimitCORE wheelchair-secret.service
broker_cgroup=$(systemctl show -p ControlGroup --value wheelchair-secret.service)
test -n "$broker_cgroup" && cat "/sys/fs/cgroup${broker_cgroup}/memory.swap.max"
```

Both `MemorySwapMax` and `memory.swap.max` must report `0`, and `LimitCORE` must report `0`.

## Fixture vs Live-Only Coverage

- `bash secret-helper/test/install-test.sh` exercises installation, manifest source-trust (symlinks, group/world write, untrusted UID, missing files), config/unit rendering, file permissions, `enroll_owner` temp-root enrollment without writing to `/var/lib`, cert renewal and coherent-pair preservation, `OperatorUser` / `TS_PERMIT_CERT_UID` / port-reuse vs foreign-listener checks, hibernation unit ordering and stop-failure abort, idempotence, uninstall, and refusal assertions in a temporary root with shims.
- Live-only checks (cannot run in the unprivileged temp-root fixture): real `useradd` / `chown`, kernel cgroup `memory.swap.max=0` enforcement, real `tailscale cert` issuance and `openssl verify` system trust check, real `/proc/<tailscaled-pid>/environ` inspection, systemd socket activation (`LISTEN_FDNAMES=tls:machine`) and hibernate service start blocked on a failed stop, and the trusted-device browser check.
