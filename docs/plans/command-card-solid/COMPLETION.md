---
slug: command-card-solid
date: 2026-12-01
implemented-by: standard / gpt-6.1-terra (T1–T5)
verified-by:
  - round: 1
    lane: claude / claude-opus-5-5
    checks: standard / gpt-6.1-terra
---

# Completion Report — Make the Run a command card solid

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| S1.1 In-memory active command output snapshots | this run | `machine/lib/commands.js:28,65,90` | `node --test machine/test/commands.test.js machine/test/name-guard.test.js` (27/27 pass) |
| S1.2 Live output delivery in `tick()` | this run | `machine/lib/commands.js:115-126` | `node --test machine/test/commands.test.js machine/test/name-guard.test.js` (27/27 pass) |
| S2.1 Command states, `applyCommandState`, and `cardBubble` | this run | `viewer/app/cards.js:439-486`, `connectors/hub-common.js:23-27` | `node --test viewer/test/app-command-card.test.js` (25/25 pass) |
| S2.2 Withdrawn press ordering & press-time expiry | this run | `viewer/app/threads.js:419-461` | `node --test viewer/test/app-command-card.test.js` (25/25 pass) |
| S3.1 Setting `command_expiry_minutes` (schema, `describe`, `PUT /settings/preferences`, Settings UI & `blockSlice`) | this run | `viewer/app/settings.js:83,86,634-661`, `viewer/app/routes.js:612-614,727`, `viewer/pages/settings.js:254,1369-1395` | `node --test viewer/test/app-settings.test.js` (37/37 pass); `npm --prefix viewer run test:browser -- app-settings.spec.js` (240 passed, 2 skipped in Chromium + Firefox) |
| S3.2 Hub-side expiry enforcement (`isCommandExpired`, `Hub.expireCommands`, `Hub.init()`, `waitTimer`, press-time check) | this run | `viewer/app/cards.js:442-454`, `viewer/app/hub.js:118,128,319-336`, `viewer/app/threads.js:421-428` | `node --test viewer/test/app-command-card.test.js` (25/25 pass) |
| S4 Thread UI live output, `.sudo-output` scroll preservation, and `Expired` state | this run | `viewer/pages/thread.js:1022-1038,1951-1966` | `npm --prefix viewer run test:browser -- app-command-card.spec.js` (28/28 pass in Chromium + Firefox) |
| S5 Protocol, API docs, User Guide updates, and shifted `Source:` citation remap | this run | `protocol/app/cards-lead.md:332-343,430-436`, `protocol/app/lead.md:1012`, `protocol/app/cards.md:240`, `viewer/app/API.md:23,50,56`, `docs/guide/sudo.md:9-17`, `docs/guide/settings.md:5-10`, `docs/guide/README.md:130`, plus shifted `Source:` lines across `docs/guide/*.md` | `node --test viewer/test/protocol-rules.test.js` (56/56 pass); Python `difflib` verification across all `docs/guide/*.md` (307 citations checked, 0 bad/stale); `[card <id>] expired` cross-check |

## Deviations from plan

None.

## Routers

None — this change moved no ownership and no router (`AGENTS.md`, `machine/AGENTS.md`, `viewer/AGENTS.md`, `connectors/README.md`, `protocol/AGENTS.md`, `protocol/app/AGENTS.md`) named a file or contract that became false.

## Validation evidence

### 1. Machine runner & name-guard tests (S1)
```text
$ node --test machine/test/commands.test.js machine/test/name-guard.test.js
ℹ tests 27
ℹ suites 0
ℹ pass 27
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 3841.687749
```

### 2. Hub command card & settings unit tests (S2, S3)
```text
$ node --test viewer/test/app-command-card.test.js viewer/test/app-settings.test.js
ℹ tests 62
ℹ suites 0
ℹ pass 62
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 19322.099001
```

### 3. Browser tests — Chromium + Firefox (S3.1 UI, S4)
```text
$ npm --prefix viewer run test:browser -- app-command-card.spec.js
  28 passed (23.3s)

$ npm --prefix viewer run test:browser -- app-settings.spec.js
  2 skipped
  240 passed (4.1m)
```

### 4. Protocol rules & guide `Source:` citation check (S5)
```text
$ node --test viewer/test/protocol-rules.test.js
ℹ tests 56
ℹ suites 0
ℹ pass 56
ℹ fail 0

$ python3 <difflib source-citation check against merge-base b021cdadb7587913c86f2ce205912b65e6835949>
Checked 307 citations across docs/guide/*.md into the 12 modified files; bad=0
```
Confirmed `[card <id>] expired` matches verbatim between `viewer/app/cards.js:483-484` and `protocol/app/{cards-lead,lead,cards}.md`.

### 5. Pre-push full test run (`test-support/full-run.sh` on `7a5c24c17ebcb7154203430989ba906c6367d998`)
```text
commit 7a5c24c17ebcb7154203430989ba906c6367d998
suite viewer-browser exit 1 seconds 709
suite viewer-node exit 0 seconds 181
suite machine exit 0 seconds 192
suite test-support exit 0 seconds 39
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 18
suite install exit 0 seconds 50
suite sudo-helper exit 0 seconds 9
```

#### Failures confirmed already on `main` (`b021cdadb7587913c86f2ce205912b65e6835949`)
Re-ran the failing browser spec files against an isolated checkout of comparison commit `b021cdadb7587913c86f2ce205912b65e6835949`; all three deterministic failures reproduced with the exact same test name and error:
1. `[chromium] › test/app-asides.spec.js:51:1 › archiving makes all aside controls read-only and hides creation controls` — `Test timeout of 30000ms exceeded.` / `Error: page.unrouteAll: Target page, context or browser has been closed` at `app-asides.spec.js:87`.
2. `[chromium] › test/app-hidden-tabs.spec.js:79:1 › an aside poll pauses while hidden, and a closed aside is not polled on show` — `Test timeout of 30000ms exceeded.` (`<nav class="col-list" aria-label="Threads">…</nav> intercepts pointer events`) at `app-hidden-tabs.spec.js:94`.
3. `[chromium] › test/app-threads.spec.js:840:5 › phone › S4: a double tap sends one press, and a card answered elsewhere shows answered with no error` — `Expected pattern: /You picked Not quite/`, `Received string: " Answered"` at `app-threads.spec.js:849`.

One transient poll-timing flake (`[chromium] › test/app-packages.spec.js:49:1 › ordinary thread polling does not fetch package summaries`, `Expected: 1, Received: 2`) passed in the earlier full run on `7a5c24c17ebcb7154203430989ba906c6367d998` and passed standalone (`10 passed (22.0s)`).

## Known gaps / residual risks

- None. Independent cross-family verification (`claude / claude-opus-5-5`) passed with 0 gaps and 0 rare paths accepted.

## Remediation rounds

None.
