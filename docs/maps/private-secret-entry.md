# Map: private secret entry and broker discovery

Checked against: `43ff7dd6a0daf6193ac13072a083ce24caee880d` (`origin/main`)
Files covered: `secret-helper/install.sh`, `secret-helper/service.py`, `secret-helper/broker_state.py`, `secret-helper/web/index.html`, `secret-helper/web/entry.js`, `secret-helper/README.md`, `machine/lib/private-secret.js`, `machine/service.js`, `viewer/app/private-secrets.js`, `viewer/app/chat.js`, `viewer/app/threads.js`, `viewer/pages/thread.js`

## Flow

```text
admin: secret-helper/install.sh
  -> /etc/wheelchair-secret/config.json (0640, root:wheelchair-secret)
  -> wheelchair-secret-tls.socket (tailnet_address:port) + wheelchair-secret-machine.socket

lead card JSON -> card.js -> machine /v1/agent/cards (card.js spool) -> hub acceptCard
  -> thread.json (pre_dispatch, machine = thread.machine)
  -> hub reconcileAdmission -> machine POST /v1/private-secret -> broker /run/wheelchair-secret/machine.sock
       | 1. health -> { ok, version, instance, now }
       | 2. register -> { ok, instance, state: "pending", code, tool_label, origin (upstream), ... }
  -> hub sanitizedCardData -> thread.json card.data -> GET /threads/:id/chat
  -> browser thread.js -> "Open your trusted private-entry bookmark..." + Copy / Decline / Talk
```

1. **Admin install & config:** `secret-helper/install.sh` (run as `root`) writes `/etc/wheelchair-secret/config.json` (`0640`, `root:wheelchair-secret`) with `hostname`, `port` (default `8446`), `tailnet_address`, `tailnet_interface`, `machine_uid`, and `machine_name` (`secret-helper/install.sh:517-536,577`; `secret-helper/README.md:38`). The ordinary machine user cannot read `config.json` (`secret-helper/README.md:89`). It also renders `wheelchair-secret-tls.socket` (`0644`, `root:root`) binding `ListenStream=<tailnet_address>:<port>` (`secret-helper/install.sh:541-562`).
2. **Broker runtime & sockets:** `secret-helper/service.py` adopts `tls` (HTTPS browser server) and `machine` (`/run/wheelchair-secret/machine.sock`, `0660`, `SocketGroup=<machine-user>`) listeners (`secret-helper/service.py:154-237,426-443`). `TlsBrowserServer` derives `expected_host` and `expected_origin = https://<host>[:<port>]` from `config.json` and rejects mismatched `Origin` headers on writes (`secret-helper/service.py:250-252,297-299,344`).
3. **Broker discovery & admission API:** `UnixMachineHandler` exposes `/v1/health`, `/v1/propose`, `/v1/list`, `/v1/register`, `/v1/status`, `/v1/cancel`, and `/v1/call` (`secret-helper/service.py:205-227`).
   - `health()` returns only `{ ok, version: 1, instance, now }` (`secret-helper/broker_state.py:275-280`) — no `hostname`, `port`, or broker origin.
   - `register()` and `status()` return `origin` from `tool["origin"]`, which is the **upstream API origin** (e.g. `https://api.example.com`), not the broker's private-entry URL (`secret-helper/broker_state.py:417-476`).
4. **Machine relay:** `machine/service.js:4059-4061` validates `private_secret` card submission (`kind`, `tool_id`, `revision`, `why`, optional `operation_id`, `replaces_exposed_key`) via `validateCardPayload` (`machine/lib/private-secret.js:63-84`) and forwards to the hub without calling the broker first. Later, hub calls to `POST /v1/private-secret` (`machine/service.js:4004-4006`) go through `handleHubAction` and `validateBrokerOutcome` (`machine/lib/private-secret.js:289-363`), which strictly allowlists returned fields (`health`: `ok`, `version`, `instance`, `now`; `register`/`status`/`cancel`: `ok`, `instance`, `state`, `code`, `tool_label`, `deadline`, `grant_expires_at`, `reason_code`, `origin`, `operation_label`, `reason`).
5. **Hub & card UI:** `acceptCard` records `machine: thread.machine` in `thread.private_secret_admissions` (`viewer/app/private-secrets.js:486-504`), runs `reconcileAdmission` (`health` then `register`, `viewer/app/private-secrets.js:324-413`), and writes `sanitizedCardData` to `card.data` (`viewer/app/private-secrets.js:61-111`). `viewer/pages/thread.js:2723-2765` renders the `waiting` card with bookmark directions and `Copy request code`, `Decline`, and `Talk about it`.
6. **Private entry page:** `secret-helper/web/index.html:48-92` and `secret-helper/web/entry.js:612-663` require manual sign-in (`POST /api/login`) with the owner credential (session token held in JS memory only; reload signs out) and manual entry of the request code into `#code-input`; URL query/hash parameters are not read.

## What I did not look at

- `secret-helper/broker_http.py`, `secret-helper/enroll.py`, `secret-helper/renew-cert.sh`, `secret-helper/sleep-hook.sh`, and `secret-helper/test/*`.
- `machine/lib/private-tool-bridge.js` and `viewer/app/handoff*.js`.
- Live `/etc/wheelchair-secret/*` or `/var/lib/wheelchair-secret/*` files on any host.
