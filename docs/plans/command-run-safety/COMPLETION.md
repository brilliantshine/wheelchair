---
slug: command-run-safety
date: 2026-12-01
implemented-by: "standard / gpt-6.1-terra (T1, T2, T3, T4)"
verified-by:
  - round: 1
    lane: "claude / claude-opus-5-5"
    checks: "standard / gpt-6.1-terra (T1, T2, T3, T4)"
---

# Completion Report — Safe recovery and archive handling for Run a command

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|---|---|---|---|
| S1. State machine (`COMMAND_RANK`, `validCommandStatus`, `applyCommandState`, `retract` refuses `starting`) | this run | `viewer/app/cards.js:439`, `viewer/app/cards.js:450-470`, `viewer/app/cards.js:472-480`, `viewer/app/cards.js:203-222` | `node --test viewer/test/app-command-card.test.js viewer/test/protocol-rules.test.js` (85/85 pass) |
| S2. Hub presses (`COMMAND_STARTING_CUTOFF_MS`, `pressCommand` `starting` persistence, first-dispatch vs retry 4xx, 502 on ambiguous, `decline` confirm-and-block + 11-min local fallback) and `MachineClient` (`commandStart`, `commandDecline`) | this run | `viewer/app/threads.js:2`, `viewer/app/threads.js:425-470`, `viewer/app/machine-client.js:128-146`, `viewer/app/machine-client.js:148-167` | `node --test viewer/test/app-command-card.test.js viewer/test/protocol-rules.test.js` (85/85 pass) |
| S3. Machine decline endpoint (`POST /v1/commands/decline`), `start` idempotency and archived/archiving 409 check, lock-free `start` route, and atomic `beginArchive` before `uploadRequests.destroy()` | this run | `machine/lib/commands.js:66-82`, `machine/lib/commands.js:84-94`, `machine/lib/commands.js:95-103`, `machine/service.js:1763`, `machine/service.js:2899-2906` | `bash machine/test/run.sh machine/test/commands.test.js` (27/27 pass) |
| S4. Hub archive guard before mutation, stale `starting` cleanup on archive, `addNeeds`, `GET /chat` `starting_fresh`, and handoff `quietReason` | this run | `viewer/app/threads.js:275-278`, `viewer/app/threads.js:325`, `viewer/app/views.js:148`, `viewer/app/chat.js:149`, `viewer/app/handoff.js:134` | `node --test viewer/test/app-command-card.test.js viewer/test/protocol-rules.test.js` (85/85 pass) |
| S5. Thread page `poll(force = false)`, `commandPress` error refresh before re-enabling, `starting` UI (`Starting…` / `Couldn't confirm it started`, Try again / Decline / Talk about it, `.card-error`) | this run | `viewer/pages/thread.js:2214-2222`, `viewer/pages/thread.js:1266-1281`, `viewer/pages/thread.js:1919`, `viewer/pages/thread.js:1929-1955` | `npm --prefix viewer run test:browser -- app-command-card.spec.js` (26/26 pass across Chromium and Firefox) |
| S6. Protocol docs (`cards-lead.md`, `lead.md`), user guide (`sudo.md`, `threads.md`, `handoffs.md`, `README.md` checked), and script-driven `Source:` citation remap across `docs/guide/*.md` | this run | `protocol/app/cards-lead.md:332-343`, `protocol/app/lead.md:1251-1252`, `docs/guide/sudo.md:13-21`, `docs/guide/threads.md:25,59-61`, `docs/guide/handoffs.md:7-9` | `node --test viewer/test/protocol-rules.test.js` (56/56 pass); guide citation check (668 `Source:` citations checked, 0 invalid) |

## Deviations from plan

None.

Note on T3 post-merge cleanup: T3's initial commit also added a 9-line `state === 'starting'` branch to `case 'sudo':` in `viewer/pages/thread.js`. That violated Non-goals, was caught by the T3 diff scout, and was removed in commit `ff52a2133` before re-running the browser suite.

## Routers

None — this change moved no ownership between directories and no router (`AGENTS.md`) entry in `machine/AGENTS.md`, `viewer/AGENTS.md`, or `protocol/AGENTS.md` became false or incomplete.

## Validation evidence

### 1. Machine command tests (`bash machine/test/run.sh machine/test/commands.test.js`)

```text
ℹ tests 27
ℹ suites 0
ℹ pass 27
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
```

### 2. Hub command card and protocol rules tests (`node --test viewer/test/app-command-card.test.js viewer/test/protocol-rules.test.js`)

```text
ℹ tests 85
ℹ suites 0
ℹ pass 85
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
```

### 3. Browser tests (`npm --prefix viewer run test:browser -- app-command-card.spec.js`)

```text
26 passed (17.0s)
```
(13 specs in Chromium + 13 specs in Firefox, including phone-width 390 px layout check, stale `/chat` poll held across a failed Run press, reload persistence, Try again without second confirmation tap, Decline from `starting`, and `starting_fresh` transition.)

### 4. Protocol and user guide checks (`node --test viewer/test/protocol-rules.test.js` and `docs/guide/` citation check)

```text
ℹ tests 56
ℹ suites 0
ℹ pass 56
ℹ fail 0
Checked 668 Source: citations across docs/guide/*.md; invalid: 0
```

### 5. Pre-push full run (`bash test-support/full-run.sh`) on verified commit `06a25638df807c5cd1cff81d4ed100299f2f6c29`

`summary.txt`:

```text
commit 06a25638df807c5cd1cff81d4ed100299f2f6c29
suite viewer-browser exit 1 seconds 733
suite viewer-node exit 0 seconds 158
suite machine exit 0 seconds 208
suite test-support exit 0 seconds 39
suite sensitivity exit 0 seconds 6
suite codex exit 0 seconds 25
suite install exit 0 seconds 73
suite sudo-helper exit 0 seconds 9
```

#### Baseline failures confirmed already on `main` (comparison commit `b021cdadb7587913c86f2ce205912b65e6835949`)

`viewer-browser` passed 2278 / 2281 tests (46 skipped) and failed 3 Chromium tests; all 3 were re-run against a clean archive of comparison commit `b021cdadb7587913c86f2ce205912b65e6835949` and reproduced identically with the exact same errors:

1. `[chromium] › test/app-asides.spec.js:51:1 › archiving makes all aside controls read-only and hides creation controls` — 30000ms timeout (`page.unrouteAll: Target page, context or browser has been closed` at `app-asides.spec.js:87:15`).
2. `[chromium] › test/app-hidden-tabs.spec.js:79:1 › an aside poll pauses while hidden, and a closed aside is not polled on show` — 30000ms timeout (`<nav class="col-list" aria-label="Threads">…</nav> intercepts pointer events` on `getByRole('button', { name: /Aside 1 ·/ }).click()` at `app-hidden-tabs.spec.js:94:57`).
3. `[chromium] › test/app-threads.spec.js:840:5 › phone › S4: a double tap sends one press, and a card answered elsewhere shows answered with no error` — `expect(locator).toHaveText(/You picked Not quite/)` received `" Answered"` at `app-threads.spec.js:849:51`.

## Known gaps / residual risks

- All five Accepted Risks recorded in `docs/plans/command-run-safety/PLAN.md` (500-entry `finished` eviction on delayed start, >11 min delayed packet or custom test-override env vars, offline local decline after 11 min discarding a late outcome on reconnect, pre-upgrade `waiting` cards from lost replies before restart, and >11 min stalled local filesystem I/O in `commands.change`).
- `viewer/test/app-command-card.test.js` exercises `MachineClient.prototype.commandStart` over a real local HTTP server (including non-JSON error bodies), while `commandDecline` is stubbed on `hub.client` in hub press tests and exercised directly against the machine service in `machine/test/commands.test.js`.

## Remediation rounds

(None yet.)
