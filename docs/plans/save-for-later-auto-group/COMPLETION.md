---
slug: save-for-later-auto-group
date: 2026-12-03
implemented-by: standard / gpt-6.1-terra (T1, T2, T3, T4), standard (effort: high) / gpt-6.1-terra (T3b, T3c)
verified-by:
  - round: 1
    lane: claude / claude-opus-5-5
    checks: standard / gpt-6.1-terra, standard (effort: high) / gpt-6.1-terra
---

# Completion Report — Save for later background auto-grouping

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|---|---|---|---|
| §1 Atomic auto-only board placement (`boards.moveItems` `if_auto: true` validation, preserve lane, set `group_explicit: false`, skip when grouped/explicit/opened/no-groups) | this run | `viewer/app/boards.js:127-160` | `viewer/test/project-board.test.js` (`moveItems if_auto places ungrouped stubs and skips protected states`, `moveItems rejects invalid if_auto combinations`) |
| §1 CLI flag `project-lead board-move <thread> --group <g> --if-auto` (positional parsing preserving literal `--if-auto` group value, rejecting `--file`/`--lane`/`--group none`/`--group ungrouped`) | this run | `viewer/app/wc.js:126`, `viewer/app/wc.js:153-162` | `viewer/test/wc-cli.test.js` (`project lead board CLI parses requests and retries only reads`) |
| §2 Hub-verified stub upload tracking (`routes.js:upload()` buffers `/v1/uploads` response, persists deduplicated `thread.uploaded_files` under thread lock before replying; `listThreads` excludes `uploaded_files`) | this run | `viewer/app/routes.js:251-273`, `viewer/app/routes.js:945` | `viewer/test/assistant.test.js`, `viewer/test/app-new-stub.test.js` (`attachment-only saved idea exposes verified upload to the project lead and groups once`) |
| §2 Gated, redacted unopened-stub `context` and `attachments` in `assistant-actions.js` `thread <id>` (`isUnopenedStub` before redaction, `await policy.clean`, strips `uploaded_files`, omits redacted/unverified/opened-stub values) | this run | `viewer/app/assistant-actions.js:61-74` | `viewer/test/assistant.test.js` (unopened stub verified uploads vs spoofed/unverified/redacted/opened-former-stub tests) |
| §3 Forward `options` in `Hub.enqueue` and tag `auto_group: true` in `sessions.enqueue` | this run | `viewer/app/hub.js:220-221`, `viewer/app/sessions.js:592-597` | `viewer/test/project-lead.test.js` (`idle auto-group submits the hidden prompt immediately without saved content`) |
| §3 Delivery-time pending-user-decision guard in `sessions.deliver` (drops leading `auto_group` entries when `hasPendingUserDecision(thread)` is true) | this run | `viewer/app/sessions.js:627-633` | `viewer/test/project-lead.test.js` (`delivery drops blocked auto-group work and keeps the following user message`, `busy lead drops auto-group work when a question opens before turn end`) |
| §3 `sessions.sendNow` submits preceding queued `[wc:context restart]` divider ahead of resumed user message on Project leads | this run | `viewer/app/sessions.js:698-715` | `viewer/test/project-lead.test.js` (`send now submits a queued restart divider before the resumed user message`) |
| §3 `threads.restartLead(..., { silent: true })` (Project lead only: drops `auto_group === true` from ended leads, transfers non-auto-group queue, sets `silent_wake = true` or enqueues `[wc:context restart]` when carried-over `user` messages exist, persists via `hub.save`) | this run | `viewer/app/threads.js:342-360` | `viewer/test/project-lead.test.js` (`silent restart transfers user messages once and preserves non-system questions`, `silent restart defers the divider until the next user message`, `ordinary restart drops a failed waiting auto-group entry and carries other messages`) |
| §3 User-resume restart divider on `POST /messages` when `thread.project_lead && lead.silent_wake` | this run | `viewer/app/routes.js:1140-1145` | `viewer/test/project-lead.test.js` (`silent restart defers the divider until the next user message`) |
| §3 `project-lead.js` (`hasPendingUserDecision`, `scheduleAutoGroup`, `whenIdle`, `requestAutoGroup` with literal `node <root>/viewer/app/wc.js`, 404-safe `threadSnapshot`, guarded `stop_pending` save, live/first-start/silent-restart paths, `catch` cleanup) | this run | `viewer/app/project-lead.js:152-222`, `viewer/app/project-lead.js:289` | `viewer/test/project-lead.test.js` (eligibility, pending decision, idle/busy/first-start/silent-restart, deleted stub, failed restart, real lifecycle `/chat` visibility) |
| §3 Non-blocking triggers on no-file `createThread` and attachment `POST /stub-attachments` (`done: true` while `saving_files === true`), plus feedback-loop prevention (`_skip_auto_group` in `save-idea` and stripped in browser `POST /threads`) | this run | `viewer/app/threads.js:114`, `viewer/app/routes.js:960`, `viewer/app/routes.js:1164-1176`, `viewer/app/project-lead-actions.js:102` | `viewer/test/app-new-stub.test.js` (`file finalization schedules grouping once, while no-file saves schedule immediately`, `explicit named group does not start auto-grouping`, `saving and finalizing respond while project lead HTTP startup is held`, `failed background HTTP startup does not fail saving or finalizing a stub`), `viewer/test/project-lead.test.js` (`save-idea does not feed auto-group back to the live project lead`) |
| §3 Hidden `/chat` visibility (`chat.items` and `queued` count across live, first-start, and silent-restart lifecycles) | this run | `viewer/app/project-lead.js:176`, `viewer/app/threads.js:353-360` | `viewer/test/app-chat.test.js` (`project lead auto-group turns and queued app requests stay hidden in all wake modes`), `viewer/test/project-lead.test.js` (`real auto-group lifecycle hides queued and transcript turns in all wake modes`) |
| §4 New thread Save for later hint wording (`viewer/pages/new.html:50`) | this run | `viewer/pages/new.html:50` | Diff inspection & `docs/plans/save-for-later-auto-group/reports/T4.md` |
| §4 Protocol updates (`protocol/app/project-lead.md` hidden auto-group exception, verified `attachments`, `thread <id>` and `board-move --if-auto` rows; `protocol/app/assistant.md` `thread <id>` row) | this run | `protocol/app/project-lead.md:5-10`, `protocol/app/project-lead.md:44-47`, `protocol/app/project-lead.md:75-83`, `protocol/app/assistant.md:90` | `viewer/test/protocol-rules.test.js` (56/56) + Chromium `window.renderMarkdown` table/link check |
| §4 API contract update (`viewer/app/API.md` `if_auto` on `board-move` and `context`/`attachments` on unopened stub `thread` responses) | this run | `viewer/app/API.md:248`, `viewer/app/API.md:250` (and project-lead actions section) | Diff inspection & `docs/plans/save-for-later-auto-group/reports/T4.md` |
| §4 User guide updates (`docs/guide/assistant-and-project-lead.md`, `projects-and-tools.md`, `stubs.md`, `README.md`) + script-remapped `Source:` line references across `docs/guide/` | this run | `docs/guide/assistant-and-project-lead.md`, `docs/guide/projects-and-tools.md`, `docs/guide/stubs.md`, `docs/guide/README.md`, `docs/guide/agents-and-models.md`, `docs/guide/handoffs.md`, `docs/guide/sudo.md`, `docs/guide/threads.md` | Python `difflib.SequenceMatcher` remap from merge-base `46cf752a2251cb7f2ec26aaaaaaf643ad07c2ea1` + heading link verification (`reports/T4.md`) |

## Deviations from plan

None.

## Routers

None — this change moved no ownership between directories, and every file touched in `viewer/` and `protocol/` was already accurately described in `viewer/AGENTS.md` and `protocol/AGENTS.md`.

## Validation evidence

### Combined Spec validation command (run on merged feature branch HEAD)

Command:
```bash
node --test viewer/test/project-board.test.js viewer/test/project-lead.test.js viewer/test/assistant.test.js viewer/test/app-new-stub.test.js viewer/test/app-chat.test.js viewer/test/wc-cli.test.js viewer/test/protocol-rules.test.js
```

Result: exit `0` — `208` tests, `208` pass, `0` fail, `0` skipped (`duration_ms 17768.729265`).

Key test excerpts:
```text
✔ project lead auto-group turns and queued app requests stay hidden in all wake modes (1.287055ms)
✔ file finalization schedules grouping once, while no-file saves schedule immediately (536.403406ms)
✔ explicit named group does not start auto-grouping (462.223507ms)
✔ attachment-only saved idea exposes verified upload to the project lead and groups once (533.944255ms)
✔ saving and finalizing respond while project lead HTTP startup is held (805.184208ms)
✔ failed background HTTP startup does not fail saving or finalizing a stub (8801.430225ms)
✔ auto-group guards decisions and sends only the stub identifier to a live lead (17.515645ms)
✔ delivery drops blocked auto-group work and keeps the following user message (6.714152ms)
✔ send now submits a queued restart divider before the resumed user message (5.876127ms)
✔ auto-group eligibility and pending decision cover stopped and live leads (22.766976ms)
✔ background auto-group tracking waits for the request to finish (8.401123ms)
✔ silent restart transfers user messages once and preserves non-system questions (354.955533ms)
✔ silent restart defers the divider until the next user message (363.424297ms)
✔ auto-group starts a new project lead and silently restarts a stopped lead (571.654993ms)
✔ idle auto-group submits the hidden prompt immediately without saved content (12.332054ms)
✔ a stopped project lead with an unanswered question is not restarted (11.686417ms)
✔ busy lead drops auto-group work when a question opens before turn end (11.524308ms)
✔ save-idea does not feed auto-group back to the live project lead (9.621702ms)
✔ auto-group handles a stub deleted after initial eligibility (13.909487ms)
✔ failed restart removes auto-group entries and preserves other queued messages (11.945875ms)
✔ ordinary restart drops a failed waiting auto-group entry and carries other messages (327.871955ms)
✔ real auto-group lifecycle hides queued and transcript turns in all wake modes (604.395829ms)
ℹ tests 208
ℹ suites 0
ℹ pass 208
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 17768.729265
```

### Protocol markdown render check (`reports/T4.md`)

Rendered `protocol/app/project-lead.md` and `protocol/app/assistant.md` using `window.renderMarkdown` in Chromium:
```text
exit 0
protocol/app/project-lead.md {"tables":1,"rows":[2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2],"hasThread":true}
protocol/app/assistant.md {"tables":1,"rows":[2,2,2,2,2,2,2,2,2,2,2],"hasThread":true}
```

### Pre-push full run (`bash test-support/full-run.sh`)

Run on verified commit `5e2a2ab9f68db8dadcce2c03c26f540697beaad6` (comparison commit / `origin/main` merge-base: `46cf752a2251cb7f2ec26aaaaaaf643ad07c2ea1`).

`summary.txt`:
```text
commit 5e2a2ab9f68db8dadcce2c03c26f540697beaad6
suite viewer-browser exit 1 seconds 789
suite viewer-node exit 1 seconds 180
suite machine exit 1 seconds 209
suite test-support exit 0 seconds 40
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 23
suite install exit 0 seconds 48
suite sudo-helper exit 1 seconds 1
```

#### Environment reruns (host `/tmp` 100% full & long `TMPDIR` `AF_UNIX` limit)
Because `/tmp` on `hearth` was 100% full (`14G / 14G`), `full-run.sh` was run with an alternate `TMPDIR`. Every environment-induced failure was re-run cleanly on `5e2a2ab9f68db8dadcce2c03c26f540697beaad6` and passed:
- `sudo-helper` (`AF_UNIX path too long` under 93-char `TMPDIR`): re-run with short `TMPDIR=/home/collin/.wc-tmp` -> `Ran 9 tests in 8.917s — OK` + `PASS helper installer, idempotence, uninstall and refusals` (exit `0`).
- `machine` (`code-submit.test.js`, `pane-target.test.js`, `pi-login.test.js` — same `AF_UNIX` tmux socket limit): re-run with short `TMPDIR=/home/collin/.wc-tmp` -> `9/9 pass, 0 fail` (exit `0`).
- `viewer-node` (`viewer/test/app-hub.test.js` lines 931, 946, 1634 — `ENOSPC` writing to hardcoded `/tmp`): re-run -> `137/137 pass, 0 fail` (exit `0`).
- `viewer-browser` (`test/app-edit-stub.spec.js:19` — `ENOSPC` writing screenshot to hardcoded `/tmp/wc-87566a859b83-t2-shots/desktop-edit.png`): re-run -> `1 passed (1.3s)` (exit `0`).

#### Baseline failures confirmed already on `origin/main` (`46cf752a2251cb7f2ec26aaaaaaf643ad07c2ea1`)
Every remaining failure in `viewer-node` and `viewer-browser` was reproduced in a detached worktree at `46cf752a2251cb7f2ec26aaaaaaf643ad07c2ea1` with the exact same test and exact same error:
- `viewer/test/app-snapshot.test.js:76` (`list matches the captured response without rereading unchanged files`): fails on `46cf752a2` with identical diff (`+ board_lane: 'active'`, `+ show_in_threads: true`).
- `viewer/test/background-rendering.spec.js:285` (`Features groups Needs you and the stages into two panels at 1280px` and `390px`, chromium & firefox): fails on `46cf752a2` with identical error (`Expected: 8, Received: 9` for `locator('.v-group')`).
- `viewer/test/app-asides.spec.js:51` (`archiving makes all aside controls read-only and hides creation controls`, chromium): fails on `46cf752a2` with identical 30000ms timeout at `page.unrouteAll`.
- `viewer/test/app-hidden-tabs.spec.js:79` (`an aside poll pauses while hidden, and a closed aside is not polled on show`, chromium): fails on `46cf752a2` with identical 30000ms timeout clicking `Aside 1 ·` (intercepted by `<nav class="col-list">`).
- `viewer/test/app-threads.spec.js:969` (`phone › S4: a double tap sends one press, and a card answered elsewhere shows answered with no error`, chromium): fails on `46cf752a2` with identical error (`Expected pattern: /You picked Not quite/, Received string: " Answered"`).

## Known gaps / residual risks

- Accepted risk (from `PLAN.md`): Already-running pre-upgrade Project lead sessions keep their older user-only instructions until restarted; ungrouped stubs remain eligible for placement by their own lead when opened.

## Remediation rounds

(None yet.)
