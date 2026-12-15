---
slug: manual-enter-delivery
date: 2026-12-14
implemented-by: "standard (gemini / gemini-4-hydrogen: T1–T6), sub-lead (claude / claude-opus-5-5, gemini / gemini-4-neon: integration, Decision 15, T7)"
verified-by:
  - round: 1
    commit: 48f36c75cfa6be888a6480ab0eb4ee57be6ac0ed
    lane: "gemini / gemini-4-neon (claude fallback)"
    checks: "claude / gemini"
    verdict: FAIL
  - round: 2
    commit: f1f4f34eab2611f34304a36400633c0ade2e7014
    lane: "gemini / gemini-4-neon (claude fallback)"
    checks: "claude / gemini"
    verdict: FAIL
  - round: 3
    commit: fc547220395c434d4f0b5e6ac45d108a4c567568
    lane: "claude / claude-opus-5-5, gemini / gemini-4-neon"
    checks: "claude / gemini"
    verdict: PASS
---

# Completion Report — Stop agents waiting on manual Enter

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|---|---|---|---|
| **S1 — Own-paste rule (`machine/lib/own-paste.js`)** (`settled` with Send now exemption, `pasteLanded`, `pasteRecord`, `continuity` with tmux `#{session_activity}` check, whitespace-stripped `contradicts` ignoring `…` and paste chips, `mayEnter`, `normalize`) | this run | `machine/lib/own-paste.js:3-155` (`CLIENT_ACTIVITY_FORMAT:3`, `normalize:7`, `settled:29`, `pasteLanded:50`, `pasteRecord:76`, `continuity:91`, `parseClientActivity:115`, `contradicts:123`, `mayEnter:137`) | `bash machine/test/run.sh machine/test/own-paste.test.js` (15/15 pass) |
| **S2 — Non-lead path (`machine/lib/message-start.js`, `machine/service.js`)** (`settled` pre-paste returning `not_ready` with `no_keys: true`, `pasteLanded` + S1 continuity/contradiction before Enter, `allow` contract, `held_takeover` / `takeover_ended`, machine restart `recover()` re-proving continuity -> `paste_pending` or `interrupted_before_enter`) | this run | `machine/lib/message-start.js:86-94,157-217,219-396,524-548`; `machine/service.js:21,3693-3795` | `bash machine/test/run.sh machine/test/message-start-core.test.js machine/test/message-start.test.js machine/test/message-start-evidence.test.js machine/test/message-start-own-paste.test.js` (pass) |
| **S3 — Lead path (`machine/lib/lead-input.js`, `machine/lib/lead-terminal.js`, `viewer/app/lead-input.js`, `viewer/app/sessions.js`)** (`settled` pre-paste with `send_now` exemption, `pasteLanded` for fresh pastes and `submitConsultation`, S1 continuity+contradiction for buffered receipts across restart, takeover hold `held_takeover`/`takeover_ended` with card, browser Enter on unedited owned draft with write-ahead; editing owned draft keeps `owned_draft_protected` per Decision 14) | this run | `machine/lib/lead-input.js:208-338,949,1087,1245,1277,1387,1729,1813`; `machine/lib/lead-terminal.js:135-162,953,1165-1244,1406-1431`; `viewer/app/lead-input.js:1617-1646`; `viewer/app/sessions.js:1928` | `bash machine/test/run.sh machine/test/lead-input.test.js machine/test/lead-terminal.test.js machine/test/lead-input-s3.test.js` and `npm --prefix viewer test -- test/app-durable-lead-delivery.test.js` (pass) |
| **S4 — Connectors & Decision 15** (`messageStartRecoverDraftMismatch: true` on all 4 non-Pi connectors, `observeTerminalState` fields, Codex/Kimi `…`-truncated and Codex scrolled-composer `↑`/`↓` preservation, Antigravity `leadInputCompletion` idle-footer deferral `pane_not_idle`, Decision 15 `dismissOverlayKeys` auto-skipping *only* the exact Antigravity feedback survey with `0`) | this run | `connectors/agy/machine.js:41-75,276,506-560,900-935`; `connectors/kimi/machine.js:173-205,478,577-680`; `connectors/codex/managed-turn.js:104-160,571-600`; `connectors/contract.js`; `connectors/README.md:88`; `machine/service.js` (`dismissSafeOverlay`) | `bash machine/test/run.sh machine/test/agy-submit-recovery.test.js machine/test/idle-backstop.test.js machine/test/connectors-contract.test.js machine/test/connector-s4-observe.test.js machine/test/service-own-paste.test.js` (pass) |
| **S5 — Hub recovery, alerts, takeover & queue watchdog (`viewer/app/message-start.js`, `viewer/app/delivery-checks.js`, `viewer/app/sessions.js`)** (Steps 1–4 with <=2 Enter-only >=5 s apart, single empty-box re-paste, `not_ready` no-card/no-budget, `held_takeover`/`takeover_ended`, 10 min `provider_queued` bound, case-specific `message_start_failed` wording, `queue_stalled` watchdog for idle 3 min / ended non-lead 3 min / busy 30 min no transcript activity with all exclusions and no `needs_open`) | this run | `viewer/app/message-start.js:7-10,27-40,88,102-180,213-245`; `viewer/app/delivery-checks.js:7-143`; `viewer/app/sessions.js:1506-1555,2265-2306,4417-4425,5073-5105` | `npm --prefix viewer test -- test/app-message-start-core.test.js test/app-message-start.test.js test/app-message-start-recovery.test.js test/app-queue-watchdog.test.js test/app-durable-delivery-admission.test.js test/app-idle-backstop.test.js test/app-quiet.test.js` (pass) |
| **S6 — Receipts in the app** (Existing settlement-gated Take back and Retry delivery unchanged; receipts settle from transcript evidence; later identical send stays separate) | pre-existing (settlement integration this run) | `viewer/app/sessions.js` (`takeBack`), `viewer/app/delivery-status.js`, `viewer/app/lead-input.js` | `npm --prefix viewer test -- test/app-terminal-typing-integration.test.js test/app-restart-queue.test.js` and `npm --prefix viewer run test:browser -- test/app-message-start.spec.js test/app-terminal-controls.spec.js` (51/51 pass) |
| **S7 — Legacy submit (`machine/service.js` `runSubmit`, `checkReady`)** (`settled` with `sendNow: midTurn` and `pasteLanded` for connectors with `observeTerminalState`; Pi unchanged; startup `paste_unconfirmed` retains pending paste for `checkReady` with bounded stuck grace and single dropped-paste re-paste) | this run | `machine/service.js:582,3013-3120,4303-4510` | `bash machine/test/run.sh machine/test/service.test.js machine/test/service-own-paste.test.js` (251/251 + 6/6 pass) |
| **S8 — Docs & routers** (Guide pages and `Source:` line remap from merge-base; `machine/AGENTS.md` updated with `own-paste.js`) | this run | `docs/guide/README.md`, `docs/guide/threads.md`, `docs/guide/agents-and-models.md`, `docs/guide/assistant-and-project-lead.md`, `docs/guide/handoffs.md`, `docs/guide/machines.md`, `docs/guide/projects-and-tools.md`, `docs/guide/recipes.md`, `machine/AGENTS.md:80`, `connectors/README.md:88` | 1306/1306 `Source:` `file:line` references verified in-bounds |
| **S9 — Live delivery check (`test-support/smoke/live.sh`, `live.js`, `delivery-live.js`)** (`--only delivery`, conditional tool checks, provider × role × case matrix, report table and unexercised list) | this run | `test-support/smoke/live.sh:1-47`, `test-support/smoke/live.js`, `test-support/smoke/delivery-live.js:1-741`, `test-support/smoke/harness.js` | `bash test-support/smoke/live.sh --only delivery` (see S9 live results below) |

## Deviations from plan

- **Decision 15 (approved mid-build by Collin, card `db35d49f`)**: Added `dismissOverlayKeys` connector hook so Antigravity's exact post-turn feedback survey (`How's the CLI experience so far?` with `[1] Good [2] Fine [3] Bad [0] Skip` and nothing else) is auto-skipped with `0` before `settled` and delivery proceed. Anything non-exact remains an overlay (`not_ready`).
- **Codex narrow scrolled composer arrows**: During the live S9 run on hearth, Codex at `30x20` drew a right-margin `↑` scroll indicator on the top composer line (`› C0253BF5                   ↑`), which initially triggered `foreign_text` in `contradicts()`. Updated `inspectCodexComposer` (`connectors/codex/managed-turn.js:121-139`) to strip trailing `[ \t]+[↑↓]$` on scrolled multi-line composers and mark `truncated: true`, with a unit test in `machine/test/connector-s4-observe.test.js:127-147`.
- **Antigravity narrow scrolled composer indicator**: During the live S9 run on hearth, Antigravity at `30x20` drew `> ↑ 3 more lines` inside the top of its scrolled box, which initially triggered `foreign_text`. Updated `extractInputBox` (`connectors/agy/machine.js:22-26`) to strip leading/trailing `[↑↓] N more line(s)` lines, with a unit test in `machine/test/connector-s4-observe.test.js:149-170`.
- **Kimi `[paste #N ...]` chip**: During the live S9 run on hearth, Kimi rendered `[paste #1 +18 lines]` (without `d`). Updated `connectors/kimi/machine.js:192` and `machine/lib/own-paste.js:126,129` to accept `pasted?`, with a unit test in `machine/test/connector-s4-observe.test.js:172-187`.
- **Browser typing takeover during in-flight `pasteLanded`**: During the live S9 run on hearth, `typing.acquire` queued behind `withSessionLock` held across `pasteLanded` (150 ms), so Enter could fire before `acquire` marked `r.owner`. Updated `machine/lib/terminal-typing.js` to track valid pending `acquire` requests in `pendingAcquires` and expose `hasPendingAcquire(s)`, checked alongside `isActive(s)` in `messageStartController` (`machine/service.js`) and post-paste takeover checks (`machine/lib/lead-input.js`) so in-flight pastes withhold Enter as `held_takeover` while `isActive(s)` stays `false` until `acquire` holds `r.owner`.

## Routers

- `machine/AGENTS.md:80`: added `lib/own-paste.js`, `test/own-paste.test.js` documenting the shared own-paste Enter authority rule used by `message-start.js`, `lead-input.js`, and legacy `runSubmit`.
- `connectors/README.md:88`: added `dismissOverlayKeys` to the optional connector machine hooks table.

## Check Once Built

| # | Check | Owner | Result |
|---|---|---|---|
| 1 | After a server-side paste into the pane, tmux client/session activity does not change, but a key typed in an attached client does; if not separable, Decision 7's fallback applies | sub-lead (`wc-5efe65d64dfe-sub-lead-2`) | **Passed (separable)**: scripted tmux probe on hearth confirmed `#{session_activity}` and `#{client_activity}` stay unchanged after server-side `paste-buffer`/`send-keys`, and rise when a key is typed in an attached client (`script` + `tmux attach`, 1 s resolution). Decision 7's tmux detection is active (`CLIENT_ACTIVITY_FORMAT = '#{session_activity}'`, `continuity` reason `client_keys`). |
| 2 | Antigravity: an early Stop while the pane is still busy, a normal Stop, and a missing Stop each deliver the next queued message once, with nothing entering Antigravity's own queue; record the fallback time | sub-lead (`wc-5efe65d64dfe-sub-lead-4`) | **Passed (normal Stop live; early Stop & missing Stop unit-tested)**: Live S9 run (`wheelchair-delivery-1797294797291.md`) exercised Antigravity `lead` and `worker` across cases (a)–(f): normal Stop and 3-queued-busy (d) delivered every message once with 0 alerts and nothing entering Antigravity's own queue. In live case (e), Antigravity's Stop arrived after idle (`not exercised: Stop arrived after idle`), and missing Stop is listed under Not exercised (idle backstop grace remains 20 s at `machine/service.js:3110`); both early-Stop working deferral (`pane_not_idle`) and missing-Stop idle backstop are verified by `machine/test/agy-submit-recovery.test.js` and `machine/test/idle-backstop.test.js`. |
| 3 | Codex: Enter sent after the landed-and-stable poll submits the message instead of being taken as a newline from the paste burst | sub-lead (`wc-5efe65d64dfe-sub-lead-4`) | **Passed (live)**: Live S9 run (`wheelchair-delivery-1797294797291.md`) confirmed across Codex `lead`, `sub-lead`, and `worker`: `landed=true, boxBecameEmpty=true, turnStarted=true, stayedInBoxWithNewline=false`. |

## Validation evidence

### Targeted suites (S1–S7)

- `bash machine/test/run.sh machine/test/own-paste.test.js machine/test/message-start-core.test.js machine/test/message-start.test.js machine/test/message-start-evidence.test.js machine/test/connectors-contract.test.js machine/test/connector-s4-observe.test.js machine/test/lead-input.test.js machine/test/lead-terminal.test.js machine/test/agy-submit-recovery.test.js machine/test/idle-backstop.test.js machine/test/service-own-paste.test.js`: 205/205 pass after `6a2a7d710` (and 40/40 pass on `connector-s4-observe`, `own-paste`, `message-start` after `51d07bb08`).
- `bash machine/test/run.sh machine/test/lead-input-s3.test.js machine/test/message-start-own-paste.test.js`: pass (exit 0).
- `bash machine/test/run.sh machine/test/service.test.js`: 251/251 pass (exit 0).
- `npm --prefix viewer test -- test/app-message-start-core.test.js test/app-message-start.test.js test/app-message-start-recovery.test.js test/app-queue-watchdog.test.js test/app-durable-delivery-admission.test.js test/app-idle-backstop.test.js test/app-quiet.test.js test/app-terminal-typing-integration.test.js test/app-restart-queue.test.js test/app-durable-lead-delivery.test.js`: pass (exit 0; `app-quiet` 29/29 and `app-queue-watchdog` 10/10 after `f1384f31a`/`8a53d75b2`).
- `npm --prefix viewer run test:browser -- test/app-message-start.spec.js test/app-terminal-controls.spec.js`: 51/51 pass across Chromium and Firefox (exit 0).
- `bash sensitivity/test/run.sh` (67/67), `bash codex/test/run.sh` (pass), `bash install/test/run.sh` (219/219 + 49/49 bootstrap), `python3 -m unittest discover -s sudo-helper/test` (9/9), `bash sudo-helper/test/install-test.sh` (pass), `python3 -m unittest discover -s secret-helper/test` (36/36), `bash secret-helper/test/install-test.sh` (pass), `node test-support/supervised-run.js --timeout-ms 600000 --label test-support -- node --test test-support/test/*.test.js` (115/115).

### S9 Live delivery check (`bash test-support/smoke/live.sh --only delivery`)

Full live run on hearth (`wheelchair-delivery-1797294797291.md`, commit `edf44b928`):
- **32/32 exercised cases PASSED** with zero `draft_mismatch`, zero `prompt_stuck`/`message_start_failed` alerts, and zero manual keys (except the 1 scripted takeover Enter in case `(f)`):
  - `gpt (codex)` `lead`: (a) PASS, (b) PASS, (c) PASS, (d) PASS (4 turns), (f) PASS (1 key)
  - `gpt (codex)` `sub-lead`: (a) PASS, (b) PASS, (c) PASS, (d) PASS (4 turns), (f) PASS (1 key)
  - `gpt (codex)` `worker`: (a) PASS, (b) PASS, (c) PASS, (d) PASS (4 turns), (f) PASS (1 key)
  - `agy` `lead`: (a) PASS, (b) PASS, (c) PASS, (d) PASS (4 turns), (e) PASS (Stop arrived after idle), (f) PASS (1 key)
  - `agy` `worker`: (a) PASS, (b) PASS, (c) PASS, (d) PASS (4 turns), (e) PASS (Stop arrived after idle), (f) PASS (1 key)
  - `kimi` `lead`: (a) PASS, (b) PASS, (c) PASS, (d) PASS (4 turns), (f) PASS (1 key)
- `kimi` `worker` session setup in that run failed because the earlier Codex `sharedSublead` had been stopped by `quiet.js` (`403 launch caller changed or ended`); fixed in `02482f2d8` (`delivery-live.js` refreshes `sharedSublead` if stopped). Earlier live run `wheelchair-delivery-1797292962352.md` already passed `kimi` `worker` cases (a), (b), (c), (d) with 0 alerts and 0 manual keys.
- **Not exercised** (reported explicitly by harness): `claude` (CLI not signed in on hearth), machine crash between paste and Enter, raw `tmux attach` typing, missing Antigravity Stop, provider-queued timeout, hub restart mid-chain, and Antigravity early-Stop race (live Stop arrived after idle).

### Full run and later checks

Full run on `b6423acf31d6e873c7ba999f5fa792093c66aa4d` (after fixing the last stale fake-tmux shim in `machine/test/project-tools-service.test.js` found by the initial full run at `fc5472203`, verified `8/8 pass`):

```text
commit b6423acf31d6e873c7ba999f5fa792093c66aa4d
suite viewer-browser exit 0 seconds 1457
suite viewer-node exit 1 seconds 500
suite machine exit 1 seconds 821
suite test-support exit 0 seconds 79
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 19
suite install exit 0 seconds 88
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 34
```

- **Baseline failure confirmed on comparison commit `2265e1195339e4e425c2e4cf3ce7f60cf8015b8a`**: `machine/test/name-guard.test.js:143` (`viewer/pages/settings.js:2801` — untouched on this branch; fails identically `1/2` at `machine/test/name-guard.test.js:147` on `2265e1195`).
- **Transient parallel-load flakes confirmed passing on `b6423acf3`** (and all passed in the earlier `fc5472203` full run where `viewer-node` exited 0):
  - `node --test --test-name-pattern="an event timeout holds its own thread while another lead becomes ready|succession fence and terminal abort survive repeated requests" machine/test/service.test.js`: `2/2 pass` (exit 0).
  - `npm --prefix viewer test -- test/app-lead-succession-init.test.js`: `26/26 pass` (exit 0).
  - `node --test --test-name-pattern="case 6: delayed first guarded" viewer/test/app-codex-missed-turn-end.test.js`: `1/1 pass` (exit 0).
- All 3,435+ Playwright tests in `viewer-browser` (Chromium + Firefox), `test-support`, `sensitivity`, `codex`, `install`, `sudo-helper`, and `secret-helper` exited 0 in the full run on `b6423acf3`.

## Known gaps / residual risks

- A 30-minute busy turn with no steps, context, or transcript timestamp updates will wait until 30 minutes after the last recorded activity before raising the `queue_stalled` notice card; when no transcript timestamps exist at all, the watchdog persists a baseline on the first busy tick and fires after 30 minutes (`viewer/app/delivery-checks.js:104-125`).
- Raw `tmux attach` client typing is detected at tmux's 1-second `#{session_activity}` resolution (`machine/lib/own-paste.js:3,105-111`); a key typed within the exact same second as the paste is an accepted rare two-actor race (Decision 7).
- Paths not exercised in the live S9 run (machine crash between paste and Enter, raw `tmux attach` typing, missing Antigravity Stop, provider-queued 10-min timeout, hub restart mid-chain, and any unsigned-in CLI) are covered by unit/integration tests and listed explicitly in the S9 report.

## Remediation rounds

### Remediation 1 (after verification attempt 1 at `48f36c75c`)

Attempt 1 failed on two gaps (`docs/plans/manual-enter-delivery/REMEDIATION-1.md`):

1. **GAP 1 (S7 `service.test.js:324`)**: `pendingAcquires` had made `typing.isActive(session)` return `true` while `acquire` was queued behind `withSessionLock`, breaking `manual Typing transfers the exact managed-turn write while verification waits`.
   - **Fix (`R1-1`, worker commit `4ca1947b7`)**: Reverted `isActive(s)` in `machine/lib/terminal-typing.js` to `Boolean(r.owner)`, added `hasPendingAcquire(s)`, and checked `isActive(s) || hasPendingAcquire?.(s)` in `machine/service.js` (`messageStartController` `isTakeoverLive`) and `machine/lib/lead-input.js` post-paste takeover checks.
   - **Validation on merged HEAD**: `bash machine/test/run.sh machine/test/service.test.js machine/test/service-own-paste.test.js` (`257/257 pass`, exit 0); `bash machine/test/run.sh machine/test/lead-terminal.test.js machine/test/lead-input-s3.test.js` (`48/48 pass`, exit 0).
2. **GAP 2 (S5/S2 idle user draft before paste)**: `machine/lib/message-start.js` dropped `settled.detail === 'not_empty'` to `reason: 'not_ready'`, causing `viewer/app/sessions.js` `blockedInitial` to skip `prompt_hold` (`draft`) and never post the `prompt_stuck` card.
   - **Fix (`R1-2`, worker commit `3fa919091`)**: In `machine/lib/message-start.js` `guard`, return `reason: 'draft_not_empty'` when `!res.ok && res.detail === 'not_empty' && !res.observation?.working`, keeping `not_ready` for busy panes. Updated existing machine assertions and added focused tests in `machine/test/message-start-own-paste.test.js` (test 17) and `viewer/test/app-message-start-recovery.test.js` (test L).
   - **Validation on merged HEAD**: `bash machine/test/run.sh machine/test/message-start-core.test.js machine/test/message-start.test.js machine/test/message-start-evidence.test.js machine/test/message-start-own-paste.test.js` (`65/65 pass`, exit 0); `npm --prefix viewer test -- test/app-message-start-core.test.js test/app-message-start.test.js test/app-message-start-recovery.test.js` (`35/35 pass`, exit 0).

### Remediation 2 (after verification attempt 2 at `f1f4f34ea`)

Attempt 2 confirmed both Remediation 1 fixes pass (S7 `service.test.js` 257/257, lead-input 80/80, message-start 149/149, browser 51/51) and flagged `viewer/test/app-codex-missed-turn-end.test.js` (0/16 on HEAD, 16/16 on merge-base) because its fake tmux shim did not reflect `load-buffer`/`paste-buffer` into `$FAKE_PANE` for S7's `pasteLanded` check (`docs/plans/manual-enter-delivery/REMEDIATION-2.md`). A full sweep of remaining machine and viewer suites identified all remaining stale fake tmux shims and T3 clipped-draft assertions:

1. **R2-1 (`viewer/test/app-codex-missed-turn-end.test.js`, `viewer/test/helpers/real-machine.js`)**:
   - Updated `installProcessShims()` and `attachMachineStubs()` in `app-codex-missed-turn-end.test.js` and the fake `tmux` script in `real-machine.js` to render valid empty prompts (`❯ ` instead of `❯ Try anything`) and reflect `load-buffer`/`paste-buffer`/`Enter` into `capture-pane`; added fast fake-tmux timing defaults (`handoffSettleMs: 0, pasteLandTimeoutMs: 500, pasteStableMs: 0, pastePollMs: 10`) to `setupRealMachine()`.
   - **Validation on merged HEAD**: `npm --prefix viewer test -- test/app-codex-missed-turn-end.test.js test/app-comparison-publication-integration.test.js test/app-planning-approval.test.js test/app-planning-experience.test.js test/app-planning-remote-single.test.js` (`28/28 pass`, exit 0).
2. **R2-2 (`machine/test/codex-missed-turn-end.test.js`, `machine/test/switch-http.test.js`, `machine/test/folder-tools-launch.test.js`, `machine/test/codex-lead-recovery.test.js`, `machine/test/kimi-turns.test.js`)**:
   - Updated fake `tmux` shims in `codex-missed-turn-end.test.js`, `switch-http.test.js`, and `folder-tools-launch.test.js` (plus fast fake-tmux timing defaults in `folder-tools-launch.test.js`) for `settled`/`pasteLanded`, and updated T3 clipped-draft assertions in `codex-lead-recovery.test.js:353` and `kimi-turns.test.js:358` to expect `draft` and `truncated: true`.
   - **Validation on merged HEAD**: `bash machine/test/run.sh machine/test/codex-missed-turn-end.test.js machine/test/switch-http.test.js machine/test/folder-tools-launch.test.js machine/test/codex-lead-recovery.test.js machine/test/kimi-turns.test.js` (`149/149 pass`, exit 0).
