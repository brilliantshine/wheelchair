---
slug: agy-stuck-working
date: 2026-11-28
implemented-by: standard / gpt-6.1-terra (T1, T2, T3), light / gpt-6-luna (T4, R1-1, R2-1)
verified-by:
  - round: 1
    lane: claude / claude-opus-5-5
    checks: standard / gpt-6.1-terra, light / gpt-6-luna
  - round: 2
    lane: claude / claude-opus-5-5
    checks: standard / gpt-6.1-terra, light / gpt-6-luna
  - round: 3
    lane: claude / claude-opus-5-5
    checks: standard / gpt-6.1-terra, light / gpt-6-luna
---

# Completion Report — Stop Antigravity sessions from getting stuck working

Written for a hostile reviewer: every claim checkable, no claim without evidence.

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|---|---|---|---|
| §1 Connector boundary rule (no `'agy'` or `agy_*` checks outside `connectors/`) | this run | `connectors/agy/machine.js:12-238`, `machine/service.js:1308-1455` | `node --test machine/test/name-guard.test.js` (2/2 pass) |
| §2 Connector contract optional members (`submitBaseline`, `submitCheck`, `idleTurnState`), pairing/type validation, and `connectors/README.md` docs | this run | `connectors/contract.js:24-28`, `connectors/README.md:76-78` | `node --test machine/test/connectors-contract.test.js` (6/6 pass, incl. `machine/test/connectors-contract.test.js:90`) |
| §3.1 Input-box & status-footer helpers (`extractInputBox`, `footerText`, `isWorkingPane`, `isIdleFooter`, `isEmptyOrPlaceholder`) | this run | `connectors/agy/machine.js:14-26` | `node --test machine/test/agy-submit-recovery.test.js` (12/12 pass) |
| §3.2 `submitBaseline(session, pane)` (clears `syntheticEndedSize`, captures `bound`, `transcriptSize`, `wasBusy`, `wasIdle`, `inputBox`, `hasPendingText`) | this run | `connectors/agy/machine.js:137-143` | `node --test machine/test/agy-submit-recovery.test.js` (`agy-submit-recovery.test.js:32,64,69,97,104`) |
| §3.3 `submitCheck(session, pane, baseline, text)` (exact 8-step order, `'accepted' \| 'pending-enter' \| 'dropped' \| 'inconclusive'`) | this run | `connectors/agy/machine.js:144-173` | `node --test machine/test/agy-submit-recovery.test.js` (`agy-submit-recovery.test.js:32,42,49,97,104,119`) |
| §3.4 `idleTurnState(session, pane)` (footer/box checks, watermarked 64 KiB streaming read with line buffer, synthetic `turn-ended` event) | this run | `connectors/agy/machine.js:174-213` | `node --test machine/test/agy-submit-recovery.test.js` (`agy-submit-recovery.test.js:73,80`, incl. >64 KiB `PLANNER_RESPONSE`) |
| §3.5 Duplicate `Stop` guard in `onTurnEnded(session, event)` using module-local `syntheticEndedSize` map | this run | `connectors/agy/machine.js:12`, `connectors/agy/machine.js:214-237` | `node --test machine/test/agy-submit-recovery.test.js` (`agy-submit-recovery.test.js:73`) |
| §4.1 Constructor timing options (`pasteSettleMs`, `submitVerifyTimeoutMs`, `submitVerifyPollMs`, `submitMaxRetries`, `idleTurnGraceMs`) & process-local runtime `Map`/`Set`s cleaned up in `stop`/`stopFatal` | this run | `machine/service.js:296-303`, `machine/service.js:1192-1196`, `machine/service.js:1455` | `node --test machine/test/service.test.js` (132/132 pass), `node --test machine/test/agy-submit-recovery.test.js` (12/12 pass) |
| §4.2 Hub `/submit` stable `submit_id` (persisted on failure) and 10 s timeout + machine route passing `submitId` | this run | `viewer/app/sessions.js:582-584`, `machine/service.js:2462` | `node --test viewer/test/app-hub.test.js` (120/120 pass, incl. `viewer/test/app-hub.test.js:1283`), `node --test machine/test/agy-submit-recovery.test.js` (`agy-submit-recovery.test.js:119`) |
| §4.3 Hardened `submit()` / `runSubmit()` (per-session queue, `assertLive`, `acceptedSubmits` idempotency, `paste-buffer -p -d` + `delete-buffer` on failure, `pasteSettleMs`, `pendingPastes` ownership guard, verification poll loop, `'inconclusive'` non-retryable 200, 503 on exhausted `'dropped'`/`'pending-enter'`) | this run | `machine/service.js:1362-1438` | `node --test machine/test/service.test.js` (`service.test.js:231`), `node --test machine/test/agy-submit-recovery.test.js` (`agy-submit-recovery.test.js:23,32,42,49,64,97,104,119`) |
| §4.4 Durable serialized `checkReady(session)` (`readyChecks` lock, `pendingPastes` match, `submit(..., { allowStarting: true })` before `status: 'ready'`, 30 s stuck fallthrough & recovery) | this run | `machine/service.js:1265-1302` | `node --test machine/test/service.test.js` (`service.test.js:1382`), `node --test machine/test/agy-submit-recovery.test.js` (`agy-submit-recovery.test.js:56`) |
| §4.5 Terminal `/keys` `raw(name, keys)` `Enter`/`C-m` `turn_active` tracking gated on `pre?.hasPendingText` | this run | `machine/service.js:1439-1452` | `node --test machine/test/agy-submit-recovery.test.js` (`agy-submit-recovery.test.js:69`) |
| §4.6 `hook(session, event, opts)` `turn_active = false`, `turnEndSeq` increment, `idleSince` clear, and persist on non-ignored `turn-ended`/`turn-failed`/`limit-hit` | this run | `machine/service.js:1781-1784` | `node --test machine/test/agy-submit-recovery.test.js` (`agy-submit-recovery.test.js:32,73`) |
| §4.7 `pollReadiness()` idle turn-end recovery after `idleTurnGraceMs` with synchronous `turn_active = false` claim before `await this.hook(...)` | this run | `machine/service.js:1305-1319` | `node --test machine/test/agy-submit-recovery.test.js` (`agy-submit-recovery.test.js:73,80`) |
| §5 Existing fixture updates (`service.test.js` `-d` assertion and `Antigravity start` pane transition) & live Antigravity pane fixtures | this run | `machine/test/service.test.js:231`, `machine/test/service.test.js:1387-1388`, `machine/test/fixtures/agy/working.txt`, `machine/test/fixtures/agy/pasted-pending.txt` | `node --test machine/test/service.test.js` (132/132 pass), `node --test machine/test/agy-submit-recovery.test.js` (12/12 pass) |

## Deviations from plan

None.

## Routers

None — this change moved no ownership and no router (`AGENTS.md`) named a file it touched. (`connectors/README.md` was updated per Spec §2 to document the three new optional machine-half members.)

## Validation evidence

All targeted validation commands from Spec §6 passed on their respective merged branches:

- `node --test machine/test/connectors-contract.test.js`: 6/6 pass (exit 0)
- `node --test machine/test/name-guard.test.js`: 2/2 pass (exit 0)
- `node --test machine/test/service.test.js`: 132/132 pass (exit 0)
- `node --test machine/test/agy-submit-recovery.test.js`: 12/12 pass (exit 0)
- `node --test viewer/test/app-hub.test.js`: 120/120 pass (exit 0)

### Full run (`bash test-support/full-run.sh`)

```text
commit ae2288f6b3720dabf27d83fe19b868e4e1e036f1
suite viewer-browser exit 0 seconds 513
suite viewer-node exit 0 seconds 123
suite machine exit 0 seconds 145
suite test-support exit 0 seconds 28
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 21
suite install exit 0 seconds 49
suite sudo-helper exit 0 seconds 10
```

## Known gaps / residual risks

All accepted risks from `PLAN.md` Accepted Risks apply as designed:
- First `[wc:role]` turn missed `Stop` hook before `agy_conversation_id` / `source_transcript` binding cannot be auto-recovered by `idleTurnState` (submit itself is verified via pane/scrollback).
- Mid-turn **Send now** submits while Antigravity is actively working (`esc to cancel` in footer) paste once with the 50 ms settle pause and do not retry.
- Pre-upgrade stuck sessions with `turn_active === undefined` require one manual **Send now** or restart to clear; all post-upgrade turns are tracked.
- Rare paths documented in `PLAN.md` Accepted Risks (delayed >20 s `Stop` hook during a subsequent turn, simultaneous dropped paste + unreadable pane/transcript `'inconclusive'`, lost localhost HTTP reply + turn-ended before retry, sub-second mid-request restart, tmux capture-pane/Enter failure immediately after paste).

## Remediation rounds

### Remediation 1

- **Attempt 1 verdict:** `FAIL` on commit `ce487bbc28821993271b9d763ec70bc7fbec1aea` (1 gap: `working.txt` and `pasted-pending.txt` were hand-written rather than captured from a live `agy` 1.5.19 session, and `machine/test/fixtures/agy/README.md` was unchanged).
- **Fix (`R1-1`, `light / gpt-6-luna`, commit `4b9636ad`):** Captured real live `agy` 1.5.19 panes via `tmux capture-pane -p -J` (100×30 pane, email redacted to `user@example.com`, workspace path redacted to `/tmp/agy-fixture`), replaced `machine/test/fixtures/agy/working.txt` and `machine/test/fixtures/agy/pasted-pending.txt` byte-for-byte, and documented both captures in `machine/test/fixtures/agy/README.md`.
- **Re-validation:**
  - `node --test machine/test/connectors-contract.test.js`: 6/6 pass (exit 0)
  - `node --test machine/test/name-guard.test.js`: 2/2 pass (exit 0)
  - `node --test machine/test/agy-submit-recovery.test.js`: 12/12 pass (exit 0)
  - `node --test machine/test/service.test.js`: 132/132 pass (exit 0)

### Remediation 2

- **Attempt 2 verdict:** Verifier returned `VERDICT: PASS` (0 gaps) on commit `6cd9d857f483e325dc4a06ff321262ffefc98239`, but `bash test-support/full-run.sh` failed in the `machine` suite (`exit 1`) on existing unit tests that construct `Object.create(MachineService.prototype)` without running the constructor, plus two `kimi-turns.test.js` assertions expecting `session.end_reason` (`'lost'`) from `submit()`.
- **Fix (`R2-1`, `light / gpt-6-luna`, commit `62711b26`):** Guarded/lazy-initialized runtime submit `Map`/`Set` fields and timing defaults in `machine/service.js` (`clearSubmitState`, `checkReady`, `pollReadiness`, `submit`, `runSubmit`, `raw`, `hook`) and restored throwing `new Error(session.end_reason)` with `{ status: 409 }` in `runSubmit`'s `assertLive()`.
- **Re-validation:**
  - `node --test machine/test/kimi-turns.test.js`: 24/24 pass (exit 0)
  - `node --test machine/test/steps-turn-end.test.js`: 1/1 pass (exit 0)
  - `node --test machine/test/switch.test.js`: 4/4 pass (exit 0)
  - `node --test machine/test/agy-submit-recovery.test.js`: 12/12 pass (exit 0)
  - `node --test machine/test/name-guard.test.js`: 2/2 pass (exit 0)
  - `bash machine/test/run.sh`: exit 0 (1002/1002 passed, 0 failed)
