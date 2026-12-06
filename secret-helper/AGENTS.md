# `secret-helper/` — private credential service and admin installer

The private credential service (`wheelchair-secret.service`) keeps API keys in no-swap memory on a Linux tool machine and serves the owner-only private entry page over direct TLS on the tailnet interface. It runs from `/usr/lib/wheelchair-secret/` as the dedicated `wheelchair-secret` system user, never from a clone or worktree, and is never touched by the ordinary `./install.sh`.

| File / Directory | Role |
|---|---|
| `service.py` | Private TLS + machine UID Unix socket broker (`LISTEN_FDNAMES=tls:machine`), SIGHUP cert reload, SIGTERM shutdown |
| `enroll.py` | Root-only owner credential generator/rotator writing salted memory-hard verifier to `state_dir/owner.json` |
| `broker_schema.py` | Bounded proposal v1 schema validation and argument/response-path checks |
| `broker_security.py` | Core-dump disable, cgroup no-swap gate, systemd socket adoption, peer UID, TLS cert validation, echo detection |
| `broker_state.py` | In-memory broker state, owner auth sessions, approvals, requests, grants, receipts, and tool-lock transitions |
| `broker_http.py` | Bounded upstream HTTPS operation executor with credential injection and scalar response projection |
| `web/` | Static private origin assets (`index.html`, `entry.js`, `entry.css`) |
| `install.sh` | Administrator installer, upgrade, and `--uninstall` with manifest source-trust, cgroup no-swap, Tailscale operator/`TS_PERMIT_CERT_UID`, port reuse, and cert checks |
| `renew-cert.sh` | Root-only Tailscale cert renewal script (`wheelchair-secret-cert-renew.service`) that validates, preserves on failure, swaps coherently, and reloads `service.py` |
| `sleep-hook.sh` | Blocking pre/post hibernation handler invoked by `wheelchair-secret-sleep.service` |
| `systemd/` | Unit templates for `wheelchair-secret.service`, `tls`/`machine` sockets, `cert-renew` service/timer, and `sleep` service |
| `README.md` | Administrator setup, upstream verification, upgrade, clock requirement, hibernation ordering, and post-build checks |
| `test/` | Broker Python unit tests (`test_*.py`) and temp-root installer fixture (`install-test.sh`) |

Tests:
- `python3 -m unittest discover -s secret-helper/test`
- `bash secret-helper/test/install-test.sh`

The contract is in `docs/plans/private-secret-entry/PLAN.md`.
