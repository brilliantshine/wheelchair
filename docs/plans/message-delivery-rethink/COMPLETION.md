---
slug: message-delivery-rethink
date: 2026-12-11
implemented-by: GPT-6.1 Terra drafts, Claude Sonnet 5.5 machine and hub, Claude Haiku 5.5 guide and picker
verified-by:
  - round: 1
    lane: Claude Opus 5.5
    checks: machine, hub, guide and picker at 405c1db09
  - round: 1
    lane: GPT-6.2 Sol
    checks: machine, hub, guide and picker at 405c1db09
  - round: 2
    lane: Claude Opus 5.5
    checks: whole build and both repairs at 9abaf6903
  - round: 2
    lane: GPT-6.2 Sol
    checks: whole build and both repairs at 9abaf6903
  - round: 3
    lane: Claude Opus 5.5
    checks: whole build and the Kimi fixture at f4cb54613
  - round: 3
    lane: GPT-6.2 Sol
    checks: whole build and the Kimi fixture at f4cb54613
  - round: 4
    lane: Claude Opus 5.5
    checks: whole build and runtime compaction at 7f4d98f55
  - round: 4
    lane: GPT-6.2 Sol
    checks: whole build and runtime compaction at 7f4d98f55
---

# Completion Report — Idle backstop for agent messages

## Spec coverage

| Spec item | Origin | Implemented at | Validated by |
|-----------|--------|----------------|--------------|
| S0 — Machine verdict and hub event | this run | `machine/lib/activity.js:7`, `machine/service.js:2903`, `viewer/app/sessions.js:2304`, `test-support/test-map.json:22` | Both focused suites and picker selection |
| S1.1 — Sampling | this run | `machine/service.js:2900`, `machine/lib/activity.js:17` | `machine/test/idle-backstop.test.js:461` |
| S1.2 — Activity | this run | `machine/lib/activity.js:21`, `machine/service.js:1242` | Working, clock, log growth, actual key and raced observation cases at `machine/test/idle-backstop.test.js:50`, `:127`, `:142`, `:178`, `:209` |
| S1.3 — Periodic verdict | this run | `machine/lib/activity.js:47`, `machine/service.js:2939` | Timing, duplicate prevention, blocked reasons and short-path coexistence at `machine/test/idle-backstop.test.js:101`, `:156`, `:417`, `:471` |
| S1.4 — Hub idle end | this run | `viewer/app/delivery-checks.js:7`, `viewer/app/sessions.js:2304` | Normal end, held and stale verdicts, quiet and follow-through at `viewer/test/app-idle-backstop.test.js:16`, `:104`, `:113`, `:128`, `:171`, `:181`, `:240` |
| S1.5 — Accepted lead completion | this run | `machine/service.js:2915`, `connectors/agy/machine.js:858`, `connectors/codex/machine.js:836`, `connectors/kimi/machine.js:805`. Claude reuses `connectors/claude/machine.js:907`. | Four adapter dispositions and machine routing at `machine/test/idle-backstop.test.js:231`, `:272`, `:299`, plus unresolved hub receipt at `viewer/test/app-idle-backstop.test.js:240` |
| S1.6 — Late real end | this run | `machine/service.js:4450`, `connectors/claude/machine.js:431`, `viewer/app/sessions.js:2336` | `machine/test/idle-backstop.test.js:357`, `:371`, `:401`, `viewer/test/app-idle-backstop.test.js:141`, `:157`, `:259`, and live Claude Stop captures |
| S1.7 — Stuck-on-screen card | this run | `viewer/app/delivery-checks.js:14` | Queue eligibility, card deduplication, dismissal and release at `viewer/test/app-idle-backstop.test.js:24`, `:113`, `:181`, `:194`, `:240` |
| S1.8 — Ordinary hold and override | this run | `viewer/app/sessions.js:1335` | `viewer/test/app-idle-backstop.test.js:216`, `:250` and Send now browser cases |
| S3 — Queue identity and once-per-message delivery | this run | `viewer/app/sessions.js:2287`, `:2304`. The ordinary sent append still runs at `:2096`. | `viewer/test/app-idle-backstop.test.js:128` verifies one submit and no duplicate after replay |
| S4 — Existing input and report paths | this run | `viewer/app/sessions.js:1084`, `:2159`, `:2304`, `:2659` | Viewer regressions, browser Send now cases and the report, quiet and follow-through cases |
| S5 — Incident and designer | this run | `viewer/app/delivery-checks.js:14`, `viewer/app/sessions.js:2008`, `:2304` | Incident-sized queue and finished designer feedback at `viewer/test/app-idle-backstop.test.js:128`, `:227` |
| S6 — Scope limits | this run | `machine/service.js:2903`, `viewer/app/delivery-checks.js:7` | Machine fake tmux observes no backstop key emission. Pending lead receipts remain pending, and Send now is still an explicit override. |
| S7 — Guide | this run | `docs/guide/threads.md:72`, `docs/guide/README.md:14` | Guide index anchor and citation review |

## Deviations from plan

Decision 17 was added during the build. Two real Claude Stops fired with the working indicator still visible. Claude now drops a Stop only when the bound transcript positively places its prompt identity before a newer human turn. Inconclusive Stops are forwarded. The plan records this change and the test evidence below.

The guide names other holds as examples and describes Send now as a bypass of the stuck-screen hold. The build preserves the base designer fallback for older queue entries without an explicit reopen marker. Existing routing tests cover that compatibility behavior.

## Routers

- `machine/AGENTS.md` routes the activity tracker and its focused tests.
- `viewer/AGENTS.md` routes the hub verdict module.
- `connectors/README.md` documents the optional Stop attribution member.

## Validation evidence

The task reports retain the relevant command output and case maps. I reran the task gates against each accepted revision and reran both focused suites after merging.

| Revision | Check | Result |
|----------|-------|--------|
| `e3f255110` | Machine backstop suite and existing machine regressions | 18 passed and 322 passed |
| `e3f255110` | Name guard, connector contract and Codex Stop evidence | 19 passed |
| `16a89d41d` | Hub backstop suite and seven existing viewer Node files | 13 passed and 334 passed |
| `16a89d41d` | Chromium Send now spec | 12 passed |
| `c065c228e` | Focused machine and hub suites with both implementations merged | 18 passed and 13 passed |
| `77bda4126` | Picker, test-support and whitespace | Picker and whitespace passed. The independent test-support run passed all 115 at the code-identical 9092b0319. |

```text
e3f255110
idle exit 0
machine-regression exit 0
connector-contract exit 0

16a89d41d
idle exit 0
viewer-regression exit 0
send-now exit 0

9092b0319
picker exit 0
map-tests exit 0
whitespace exit 0
```

### Check Once Built

| Row | Evidence |
|-----|----------|
| 1 | Seven samples at 10-second intervals with the integrated connectors and the machine's digit-masked capture rules. Each settled pane retained one hash for at least 60 seconds. CLI versions were Claude Code 2.1.345, Codex 0.172.0, Antigravity 1.5.29, Kimi 2.10.0 and Pi 1.5.2. |
| 2 | Genuine Claude Stops still showed working. Two successive real Stop payloads matched their distinct human turns in the same transcript. On integrated code, the earlier Stop was classified late, the latest Stop went through, and removing the prompt ID made attribution inconclusive. The service tests verify actual forwarding or suppression and sequence behavior on the same working pane. |
| 3 | The four enrolled adapter fixtures and service routing test passed on the integrated machine tree. Codex, Claude, Antigravity and Kimi accept a matching stable-idle completion without a terminal record. The service skips unstarted and completed receipts. |
| 5 | Replayed both new verdict types against an archive of the pre-feature hub (`4dbc9f485`). Neither changed an open turn, queued entry, card or hold. The ended turn sent exactly one message through existing delivery, and a permission hold prevented another submit. Archive startup emitted a Git metadata warning; fixture assertions passed with exit 0. |
| 6 | Claude, Codex, Antigravity and Kimi each reported an empty composer and no active run for all seven integrated samples. Pi took its no-observer path. The first standalone probe omitted the managed launch setting and displayed ghost suggestions after a reply. A second launch used `promptSuggestionEnabled: false` from `connectors/claude/machine.js:320` and remained empty throughout the post-turn sample window after two live replies. |

```text
earlierIsLate: true
currentIsLate: false
unknownIsLate: false
workingAtBothStops: true
```

```text
claude 7 samples 60.450 seconds, one digit-masked hash, empty composer throughout
codex 7 samples 60.450 seconds, one digit-masked hash, empty composer throughout
agy 7 samples 60.451 seconds, one digit-masked hash, empty composer throughout
kimi 7 samples 60.451 seconds, one digit-masked hash, empty composer throughout
pi 7 samples 60.451 seconds, one digit-masked hash, legacy no observer
```

Rows 4 and 7–10 belong to the separate follow-up plans.

### Full run and later checks

Both final verifiers passed the same revision as the full run. Each selected viewer batch passed 1,257 tests. Each selected machine batch passed 1,011 tests with one host-conditional skip.

Full-run summary for the passing run:

```text
commit 7f4d98f55b30c3fff3a455cfbf46ccbaa13b2de7
suite viewer-browser exit 0 seconds 1227
suite viewer-node exit 0 seconds 410
suite machine exit 0 seconds 712
suite test-support exit 0 seconds 78
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 18
suite install exit 0 seconds 84
suite sudo-helper exit 0 seconds 10
suite secret-helper exit 0 seconds 34
```

The initial run on the same revision passed the other eight suites. Chromium's existing private-secret owner layout and screenshot test hit the 30-second Playwright timeout. That test passed all 19 targeted runs at comparison commit `7875a831` and all 18 targeted runs on the verified revision. The passing full rerun supplies coverage. The initial timeout was not counted as a comparison-commit failure.

Focused checks on later commits: none. The full run tested the exact revision verified in round 4.

## Known gaps and residual risks

The two active Accepted Risks in PLAN.md cover a very late hook around a fast later turn and Pi commands that produce neither pane activity nor transcript growth. The isolated hub suite observes machine submissions. It does not type into a provider's real pane.

## Remediation rounds

### Remediation 1

The first independent round found that the Antigravity implicit Stop never reached receipt handling. It also surfaced the stale freshness comparison. Reproduction showed that both the empty-screen and blocked-screen verdicts remained stale indefinitely after input reached the machine before the hub recorded its turn start.

- New verdicts carry `sampled_at` from the pane sample. The hub uses it for freshness and falls back to `idle_since` for older queued events. Tests at `viewer/test/app-idle-backstop.test.js:104` and `:113` failed before the fix with an absent idle end and an absent stuck card. Both passed afterward. The earlier sampled event could not clear the pending hold.
- The implicit completion copies the bound conversation ID from its source evidence into the top-level event consumed by Antigravity's real hook. The regression at `machine/test/idle-backstop.test.js:299` failed before the fix with the receipt still active and passed afterward. The independent probe now reports `turn-ended` then `idle`, with the receipt ended, for all four enrolled adapters.
- Post-fix focused suites passed, with 19 machine tests and 15 viewer tests. The sub-lead applied the two repairs directly under the lead's approval because the comparison worker dispatch requires a pinned build task and the app has already switched to verify progress.


### Remediation 2

Both verifiers confirmed the delivery and Antigravity fixes at `9abaf6903`. The selected machine tests reproduced a crash in the existing Kimi permission-hold fixture, which constructed its service without running the constructor. The sub-lead changed the fixture at `machine/test/kimi.test.js:487` to use the real constructor and its temporary state directory, preserving the prompt assertions. The isolated Kimi file went from 39 passing and one failing test to 40 passing. See REMEDIATION-2.md.


### Remediation 3

The GPT verifier's Antigravity probe requested compaction once after a real Stop, and zero times after an idle verdict followed by that Stop. It reproduced locally. The idle verdict now carries the available context count from the runtime-compaction adapter. The hub carries that count into the synthetic end and preserves a known count when the verdict carries none. A late Stop can add a count and run the existing threshold and same-turn guard without repeating end-of-turn effects.

The repaired probe requested compaction once for each path. The machine backstop suite passed 20 tests, and a combined hub run passed all 27 idle-backstop and runtime-compaction tests. The three new hub cases cover a fresh count, a cached count, and a late count. The first two also check that a late Stop cannot request compaction again after the first compaction ends.
