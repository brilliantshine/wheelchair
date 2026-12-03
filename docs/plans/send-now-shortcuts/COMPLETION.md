---
slug: send-now-shortcuts
date: 2026-12-02
implemented-by: "standard / gpt-6.1-terra (T1, T2, T3)"
verified-by:
  - round: 1
    lane: claude / claude-opus-5-5
    checks: standard / gpt-6.1-terra (T1, T2, T3)
---

# Completion Report — Make "Send now" send immediately in Claude, Codex, and Antigravity

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| §1 Hub `deliver` sends `mid_turn: true` only when `midTurn` is truthy and records `target.min_turn_end_seq` from `result.turn_end_seq` | this run | `viewer/app/sessions.js:632-633` | `node --test viewer/test/app-hub.test.js` (`mid-turn submit carries its flag and normal delivery omits it`, `duplicate mid-turn acknowledgement after lost response retains sequence guard`) |
| §1 Hub `event` computes `staleTurnEnd` for `turn-ended`/`turn_ended`/`turn ended`/`turn-failed`/`limit-hit` and gates only idle transitions, `quiet.arm`, compaction, and `deliveryTargets.add` on `!staleTurnEnd` | this run | `viewer/app/sessions.js:744-745`, `viewer/app/sessions.js:758-791`, `viewer/app/sessions.js:817-828`, `viewer/app/sessions.js:862`, `viewer/app/sessions.js:878` | `node --test viewer/test/app-hub.test.js` (`stale turn end preserves updates and holds queued work until a newer end`, `stale turn failure reports the error without ending the active turn`, `stale limit events retain readings without ending or continuing the active turn`) |
| §2 Machine service persists monotonic `session.turn_end_seq`, reserves synchronously in `hook()` before async I/O, persists on turn completion, and forwards `turn_end_seq` | this run | `machine/service.js:2065`, `machine/service.js:2085`, `machine/service.js:2098` | `node --test machine/test/service.test.js` (`turn hooks reserve sequences before asynchronous preparation and persist them`) |
| §2 Machine service `/v1/sessions/:name/submit` accepts `mid_turn`, tracks `acceptedSubmits` `{ turnEndSeq }`, replays `turn_end_seq` on `midTurn` duplicates, refreshes `attemptEndSeq` before every `enter()`, preserves `pendingPastes` on every `enter()` throw, skips `turn_end_seq` short-circuit during `midTurn`, and returns `turn_end_seq` only when `midTurn` is true | this run | `machine/service.js:1609-1695`, `machine/service.js:2905` | `node --test machine/test/service.test.js`, `node --test machine/test/agy-submit-recovery.test.js`, `node --test machine/test/name-guard.test.js` |
| §2 `machine/API.md` documents `submit_id`, `mid_turn`, response `turn_end_seq`, and Antigravity `queuedMessages: "send-immediately"` restart note | this run | `machine/API.md:20`, `machine/API.md:107` | Code inspection & scout review |
| §3 Antigravity `command()` sets `settings: { trustedWorkspaces: [worktree], queuedMessages: 'send-immediately' }` | this run | `connectors/agy/machine.js:169` | `node --test machine/test/accounts.test.js`, `node --test machine/test/service.test.js` |
| §3 Antigravity `submitBaseline` and `submitCheck` handle `{ midTurn }` on busy panes (`pending-enter` / `dropped` / unbound guard) without affecting normal submits or `raw()` | this run | `connectors/agy/machine.js:182-222` | `node --test machine/test/agy-submit-recovery.test.js` |
| §3 Antigravity `onTurnEnded` falls back to checking first `USER_INPUT` row in `event.agy_transcript` for `[wc:role]` / `<USER_REQUEST>\n[wc:role]` | this run | `connectors/agy/machine.js:295-305` | `node --test machine/test/accounts.test.js`, `node --test machine/test/agy-submit-recovery.test.js` |
| §3 `connectors/README.md` documents optional `options` (`{ midTurn }`) on `submitBaseline` and `submitCheck` | this run | `connectors/README.md:76-77` | `node --test machine/test/connectors-contract.test.js` |
| §4 User guide Send now Q&A added to `docs/guide/threads.md`, linked in `docs/guide/README.md`, and all shifted `Source:` lines remapped via difflib from merge-base `36d36010fa707ba6c8a6d412af6474cf1663c595` | this run | `docs/guide/threads.md:11-17`, `docs/guide/README.md:8`, `docs/guide/agents-and-models.md:21`, `docs/guide/handoffs.md:45`, `docs/guide/projects-and-tools.md:9,39`, `docs/guide/threads.md:87` | Script-driven `Source:` line verification (0 stale/OOB references) |
| §5 Automated tests in `viewer/test/app-hub.test.js`, `machine/test/service.test.js`, `machine/test/accounts.test.js`, `machine/test/agy-submit-recovery.test.js` (using `test-support/run-dir.js`, checked-in fixtures, no host-path dependence) | this run | `viewer/test/app-hub.test.js:2613-2710`, `machine/test/service.test.js:1418`, `machine/test/service.test.js:1945-1975`, `machine/test/accounts.test.js:122-135`, `machine/test/agy-submit-recovery.test.js:205-240` | All 6 validation suites pass |

## Deviations from plan

None.

## Routers

- `connectors/README.md`: updated `submitBaseline` and `submitCheck` rows in the optional-members table (`connectors/README.md:76-77`) to document the optional `options` (`{ midTurn }`) parameter.
- No ownership moved between directories; `AGENTS.md`, `viewer/AGENTS.md`, and `machine/AGENTS.md` required no changes.

## Validation evidence

All task validation commands were independently re-run by the sub-lead:

### `node --test viewer/test/app-hub.test.js`
```text
ℹ tests 137
ℹ suites 0
ℹ pass 137
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 66858.025845
```

### `node --test machine/test/agy-submit-recovery.test.js`
```text
ℹ tests 18
ℹ suites 0
ℹ pass 18
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 295.209387
```

### `node --test machine/test/accounts.test.js`
```text
ℹ tests 13
ℹ suites 0
ℹ pass 13
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 345.345148
```

### `node --test machine/test/service.test.js`
```text
ℹ tests 139
ℹ suites 0
ℹ pass 139
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 42187.460304
```

### `node --test machine/test/connectors-contract.test.js`
```text
ℹ tests 7
ℹ suites 0
ℹ pass 7
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 99.211763
```

### `node --test machine/test/name-guard.test.js`
```text
ℹ tests 2
ℹ suites 0
ℹ pass 2
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 282.493045
```

### `docs/guide/` `Source:` line verification
Script-driven `difflib.SequenceMatcher` check against merge-base `36d36010fa707ba6c8a6d412af6474cf1663c595`: 0 out-of-bounds or stale references; every added/updated `Source:` `file:line` confirmed against exact target lines in the worktree.

### Pre-push full run (`bash test-support/full-run.sh`, with `TMPDIR` on `/home` because `/tmp` tmpfs was 99% full)
```text
commit f0126465770790f9ed715acb41dda54b073b3ed6
suite viewer-browser exit 1 seconds 749
suite viewer-node exit 0 seconds 148
suite machine exit 0 seconds 186
suite test-support exit 0 seconds 39
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 17
suite install exit 0 seconds 48
suite sudo-helper exit 0 seconds 9
```

All 7 non-browser suites exited 0. In `viewer-browser` (2428 passed, 47 skipped, 15 failed), all 15 failures were confirmed pre-existing on `origin/main` at comparison commit `36d36010fa707ba6c8a6d412af6474cf1663c595` (exact same 15 tests and exact same errors):
- `[chromium]` & `[firefox]` `test/app-accounts.spec.js:617,625,632,640` (`lead waiting line`, 8 failures): clock crosses midnight (`Received string: "Waiting for ... about Thu 02:47 AM"`, expected `/^Waiting for ..., about \d/`).
- `[chromium]` & `[firefox]` `test/background-rendering.spec.js:285` (`Features groups Needs you and the stages into two panels at 1280px` / `390px`, 4 failures): `locator('.v-group')` expected 8, received 9.
- `[chromium]` `test/app-asides.spec.js:51` (`archiving makes all aside controls read-only and hides creation controls`): `Test timeout of 30000ms exceeded` (`page.unrouteAll: Target page, context or browser has been closed`).
- `[chromium]` `test/app-hidden-tabs.spec.js:79` (`an aside poll pauses while hidden, and a closed aside is not polled on show`): `locator.click: Test timeout of 30000ms exceeded` waiting for `getByRole('button', { name: /Aside 1 ·/ })`.
- `[chromium]` `test/app-threads.spec.js:959` (`phone › S4: a double tap sends one press, and a card answered elsewhere shows answered with no error`): `locator('.answered-tag')` expected `/You picked Not quite/`, received `" Answered"`.

### Check Once Built #1 (verifier live-CLI check on Linux)
The verifier (`wc-29ee2a993e74-verifier`, `claude / claude-opus-5-5`) ran real `agy 1.5.22` (with `--settings` `queuedMessages: "send-immediately"`), `claude 2.1.335`, and `codex 0.172.0` in a private tmux socket on Linux (`hearth`), sending mid-turn text via bracketed paste + Enter during a multi-step turn:
- **Antigravity (`agy` 1.5.22)**: mid-turn Enter showed `Sending to agent…`, did not interrupt the running step, took the message at the next step, and included the steered word in its reply. Holding Enter until the turn finished submitted it cleanly as a normal new turn. Captured real panes fed into `submitBaseline`/`submitCheck` with `{ midTurn: true }` returned `pending-enter` while text remained (busy or post-turn) and `accepted` once cleared.
- **Claude 2.1.335**: mid-turn Enter took the steering message at the next step in the same turn without interrupting the running step.
- **Codex 0.172.0**: mid-turn Enter took the steering message in the same turn without interrupting the running step.
- **Not checked**: macOS (this host is Linux) and the full live hub → machine → CLI path with real logged-in leads.

## Known gaps / residual risks

- See Accepted Risks in `docs/plans/send-now-shortcuts/PLAN.md` (Rounds 1–4).
- See Check Once Built #1 in `docs/plans/send-now-shortcuts/PLAN.md`: live mid-turn delivery verification for Claude, Codex, and Antigravity (`agy` with `--settings` `queuedMessages: 'send-immediately'`), including an `agy` turn finishing during delivery (macOS cannot be checked on this Linux host `hearth`).

## Remediation rounds

*None yet.*
