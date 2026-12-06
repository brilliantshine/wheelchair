# Map: private-secret-entry

Checked against: `12aa1f274923d48f056c0355d2d228b7b1456302` (`origin/main`).

## 1. Card request -> browser -> machine -> status receipt

```text
lead card JSON -> card.js -> machine /v1/agent/cards (spool) -> hub /api/machine/cards -> thread.json
browser /chat poll -> card UI -> POST /threads/:id/cards/:cardId/press -> hub press()
  -> MachineClient (http://<host>:<port>, x-wheelchair-machine-secret) -> machine
  -> outcome / status receipt -> hub enqueue() -> [card <id>] <status> -> lead
```

- **Agent card emission:** `card.js` validates role and fields (`question`, `sudo`, `file` are `lead`-only; `image` is `lead` or `sub-lead`) and posts to the machine (`viewer/app/card.js:17,29-32,43,55-58`). The machine spools and forwards to the hub (`machine/service.js:3150-3164`), which persists the card in `thread.json` (`viewer/app/cards.js:380`).
- **Ordinary card presses echo values:** `press()` stores `card.answered_value` on the card in `thread.json` and enqueues `[card <id>] answered: <text>` (or `picked: ...`) to the live lead (`viewer/app/threads.js:713,734,759,824`; `viewer/app/routes.js:1188-1190`). `GET /threads/:id/chat` returns `cards`, `publicThread.queues`, and `publicThread.sent` to the browser (`viewer/app/chat.js:186-187,199`).
- **Status-only receipt pattern (`sudo` / `command`):**
  - `sudo` registers `{ command, does, why }` with the root helper over `/run/wheelchair-sudo/intake.sock` and adds `{ request_id, url, editable }` to the card (`machine/service.js:3126-3131`; `machine/lib/sudo.js:16,50-56`).
  - `MachineClient` resolves `thread.machine` from `machines.json` and sends `http://<host>:<port><suffix>` with `x-wheelchair-machine-secret` (`viewer/app/machine-client.js:62-78`).
  - `SudoRequests.tick()` polls the helper and posts `POST /api/machine/sudo-outcome` to the hub with `delivery_id = sha256(id:state)` (`machine/lib/sudo.js:86-112`; `viewer/app/routes.js:888-889`).
  - `applySudoState` updates `card.state` and enqueues only a status line (`[card <id>] sudo ran: exit <n>`, `declined`, `sudo expired`, `sudo failed: <reason>`) to the lead (`viewer/app/cards.js:448-476`).
- **Access control & restrictions:** `press()` refuses frozen handoffs, archived threads, and `by === 'assistant'` for `command` and `sudo` (`viewer/app/threads.js:665,687-694`). `ASSISTANT_REFUSED_CARDS` blocks assistant emission of `sudo`, `command`, `reach`, etc. (`viewer/app/cards.js:14`).

## 2. Tool key entry, storage, delivery, discovery, output, and trust boundary

```text
browser UI (project-tools.js / settings.js)
  -> hub POST /project-tools/* or /shared-keys/* -> MachineClient.passThrough -> machine
  -> machine stores mode-0600 JSON (project-keys/<sha256>.json or shared-keys/keys.json)
  -> delivery:
       .mcp.json keys -> session-env/<name>.json -> env-launch.js -> agent process env
       folder tools   -> tool-bridge.js / /v1/agent/tools/run -> child env + redactCapture
```

- **Entry & hub routing:**
  - Project keys: `viewer/pages/project-tools.js:1058-1068` posts `POST /project-tools/save` (`{ machine, path, token, keys }`); `viewer/app/routes.js:105-122` forwards via `hub.client.passThrough(name, '/v1/project-tools/...', 'POST', input, 120_000)`.
  - Shared keys: `viewer/pages/settings.js:3420,3455` posts `POST /shared-keys/{read,save,remove}`; `viewer/app/routes.js:123-137` forwards to `/v1/shared-keys/...`.
- **Storage & constraints:**
  - Project store: `<stateDir>/project-keys/<sha256(git-common-dir)>.json` (`mode 0600`, dir `0700`); shared store: `<stateDir>/shared-keys/keys.json` (`mode 0600`) (`machine/lib/project-keys.js:49-76`; `machine/lib/shared-keys.js:6-27`).
  - `usableReason` restricts folder-tool key values to **8–4096 chars** matching `^[A-Za-z0-9._~+/=-]+$` (`machine/lib/project-keys.js:10-15`); `KEY_NAME` and `isReserved` restrict names (`machine/lib/project-keys.js:16-20`). Note: `project-tools.js` save path allows non-folder-tool `.mcp.json` keys without `usableReason`, while `shared-keys-page.js:43` enforces `usableReason` on all saves.
- **Delivery:**
  - `.mcp.json` tools: `machine/service.js:1305-1319` writes `<stateDir>/session-env/<name>.json` (`0600`) and wraps launch with `machine/lib/env-launch.js:6-17,29`, which reads/unlinks the file and `execve`s the CLI—putting keys in the **agent's own process env**.
  - Folder script tools (MCP): `machine/lib/tool-bridge.js:18-23` reads the key store **per call** (no restart needed for newly saved values, unless `tool.json` changed) and passes keys only to the child process.
  - Folder script tools (Kimi/Pi shell): `viewer/app/tool-cli.js:170-175` -> `POST /v1/agent/tools/run` (`machine/service.js:3179-3215`), which reads the key store per call on the machine.
- **Missing key discovery & refresh:**
  - Agent side: `wc.js tool keys` -> `POST /v1/agent/tool-keys` returns `[{ name, source, store, keys: [{ name, set, reason }] }]` without values (`viewer/app/tool-cli.js:96`; `machine/service.js:3217`).
  - UI side: `POST /project-tools/key-status` refreshes `key_revision`, `keys`, `key_info`, and `folder_tools.rows` (`key_missing`, `key_lines`) (`viewer/pages/project-tools.js:1039-1056`; `machine/lib/project-tools.js:169-178`).
- **Tool output handling:**
  - Script tools: `runKeyedScript` refuses if Node child-process debug logging is enabled, captures bounded stdout/stderr, and calls `redactCapture` + `key-spell.js` (up to 3 escape layers within `DEFAULT_WORK_BUDGET`, replacing unchecked escape-like runs) (`machine/lib/tool-run.js:14-42`; `machine/lib/key-redact.js:53-90`).
  - Server tools: `machine/lib/server-relay.js:6-79` and `machine/lib/server-lines.js` filter stdout lines and stderr chunks.
- **Same-OS-user trust boundary:** `install.sh:38-39,214-216` runs `wheelchair-viewer` and `wheelchair-machine` as systemd user units under the invoking user. Files are `0600`/`0700`, protecting against other OS users, **not** against unsandboxed same-UID agent processes (which can read `~/.local/state/wheelchair/` or `machine.secret`).
- **Already-isolated input surface (`sudo-helper/`):** Runs as a separate **root-owned** systemd service (`wheelchair-sudo.service`), serves its own Tailscale HTTPS page on port 8445 (`/r/<rid>`) with `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, strict CSP, and `X-Frame-Options: DENY`, keeps requests in memory only, and talks to `machine/service.js` only over `/run/wheelchair-sudo/intake.sock` (`sudo-helper/helper.py:21,242-310`). Passwords never pass through the hub, `thread.json`, or `machine/service.js`.

## 3. Normal chat ingress and delivery (detecting an already-pasted secret)

```text
browser paste/input -> localStorage wc-draft:thread:<id> -> submit -> pending[] (DOM)
  -> hub POST /threads/:id/messages -> enqueue() -> thread.queues + thread.json (0600)
  -> deliver() -> machine POST /v1/sessions/:name/submit -> thread.sent + sent history
  -> tmux load-buffer / paste-buffer -> agent CLI pane + transcript JSONL
```

- **Retention/observation before detection:**
  1. **Browser `localStorage`:** Typing/pasting into `msgEl` saves to `wc-draft:thread:<id>` before submission (`viewer/pages/thread.js:27-35`). `paste` only intercepts `clipboardData.files`, not pasted text (`viewer/pages/thread.js:2750`).
  2. **Hub `thread.json` & `/chat`:** `POST /threads/:id/messages` calls `hub.enqueue(..., 'user')`, which persists `text` in `thread.queues` in `thread.json` (`viewer/app/routes.js:1164-1180`; `viewer/app/sessions.js:639-654`; `viewer/app/state.js:178`). `GET /threads/:id/chat` exposes `queues` and `sent` (`viewer/app/chat.js:186-187`).
  3. **Hub `sent` & machine `tmux`/transcripts:** `deliver()` sends `POST /v1/sessions/:name/submit`, then records `submitted` in `thread.sent` (and `appendSent` overflow) (`viewer/app/sessions.js:698-735`). `runSubmit()` loads `text` into a tmux paste buffer, pastes into the pane, and holds `pendingPastes` in memory if `Enter` fails (`machine/service.js:1726-1737`). Once pasted, the CLI records it in its transcript JSONL.
- **Detection points without echoing:**
  - **Client-side (`thread.js`):** Checking `paste` / `input` / `submit` before `saveDraft` and `sendAsUser` prevents the secret from ever entering `localStorage`, `pending[]`, hub HTTP bodies, `thread.json`, `tmux`, or transcripts.
  - **Hub ingress (`routes.js:1164`):** Checking `body.text` inside `POST /threads/:id/messages` **before** `hub.enqueue` prevents persistence in `thread.json`, `queues`, `sent`, and machine delivery, provided the rejection/diversion response never echoes the matched text.

## 4. Existing attachment handling vs. private upload

- **Existing upload flow:** Browser POSTs raw bytes (<= 25 MB) to `POST /threads/:id/uploads?name=...` -> hub streams to machine `POST /v1/uploads?thread_id=...&name=...&vouched=1` -> machine writes `<stateDir>/uploads/<thread_id>/<n>-<uploadName(name)>` (`0600`) and returns `{ path }` (`viewer/pages/thread.js:2767`; `viewer/app/routes.js:249-289`; `machine/service.js:412-465`). Browser saves `{ uploaded: true, path, file, name }` in `localStorage` (`wc-draft-files:thread:<id>`) (`viewer/pages/thread.js:2689-2700`), and on submit sends `[attached: <path>]` in the chat message (`viewer/pages/thread.js:2764`). Any browser can re-download via `GET /threads/:id/uploads/:file` (`viewer/app/routes.js:1096`; `machine/service.js:3019-3032`). On archive, `machine/service.js:1941-1961` deletes `uploads/<thread_id>` unless listed in `keep`.
- **Differences from a private upload:**
  1. `[attached: <path>]` exposes the file path and contents directly to the agent in chat/transcripts.
  2. `GET /threads/:id/uploads/:file` allows reading the upload back over HTTP.
  3. `localStorage` (`wc-draft-files:thread:<id>`) retains uploaded metadata in browser storage.
  4. Same-UID agents without sandboxing can read `<stateDir>/uploads/` (`0600`).
  5. `archive()` wipes `uploads/<thread_id>`, whereas project/shared key stores persist across threads.

## 5. Concrete design constraints

1. **Hub-mediated vs. isolated transport:** Normal browser->machine calls (`project-tools`, `shared-keys`, `uploads`, `press`) transit the hub (`viewer/app/routes.js`, `viewer/app/machine-client.js` over plain `http://` + `x-wheelchair-machine-secret`). Only `sudo-helper/` bypasses the hub via a separate Tailscale HTTPS listener (`sudo-helper/helper.py`).
2. **Persisted card/thread state:** `press()` writes `card.answered_value`, `enqueue()` writes `thread.queues`, and `deliver()` writes `thread.sent` (`thread.json`, `0600`), all returned by `GET /threads/:id/chat`. A private secret card must omit the secret from `card`, `queues`, `sent`, and `apply*State` messages—delivering only a status receipt like `sudo`.
3. **Key-store format constraint:** Folder-tool key stores require `^[A-Za-z0-9._~+/=-]+$` and length `8..4096` (`machine/lib/project-keys.js:10-15`); arbitrary passwords/multiline secrets (e.g. PEM keys) fail `usableReason` for folder tools.
4. **Session-env vs. per-call delivery:** `.mcp.json` keys (`env-launch.js`) are baked into the agent's own process env at start (readable by the agent and not refreshable mid-session); folder-tool keys (`tool-bridge.js`, `/v1/agent/tools/run`) are read per call and stay out of the agent env.
5. **Logs & retries:** `machine/service.js` logs errors to stderr and retains rejected card spools; `SudoRequests.tick()` retries outcome delivery using deterministic `delivery_id` (`sha256(id:state)`); `deliver()` uses `submit_id` for idempotent tmux submission (`viewer/app/sessions.js:697`). Any secret-entry retry must similarly be idempotent without logging the secret body.

## What I did not look at

- External reverse-proxy, Tailscale daemon, or browser-extension logging/storage.
- OS-level `ptrace`, `/proc`, swap, or crash-dump policies, and Codex/Claude sandbox internals beyond `machine/adapters/codex.js` references in prior maps.
- `machine/lib/http-tool-proxy.js`, `machine/lib/tool-launch.js`, and `machine/lib/win-*.js` details.
- `viewer/app/handoff.js` export/import serialization beyond `answered_value` usage.
