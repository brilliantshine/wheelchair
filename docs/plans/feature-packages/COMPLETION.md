---
slug: feature-packages
date: 2026-11-30
implemented-by: "standard gpt-6.1-terra (T1 at effort xhigh on attempt 3, T2, T4 at effort xhigh on attempt 3); light gpt-6-luna (T3, T5); sub-lead claude-opus-5-5"
verified-by:
  - round: 1
    lane: gemini / gemini-4-neon
    checks: gpt / gpt-6.1-terra, gpt-6-luna
  - round: 2
    lane: gemini / gemini-4-neon
    checks: gpt / gpt-6.1-terra, gpt-6-luna
  - round: 3
    lane: gemini / gemini-4-neon
    checks: gpt / gpt-6.1-terra, gpt-6-luna
---

# Completion Report — Feature packages

Written for a hostile reviewer: every claim checkable, no claim without evidence. Line numbers are at commit `2135a51e`.

## Spec coverage

All rows are origin **this run** (the plan has no Prior Work).

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| S1 coordinator `package` record | this run | `viewer/app/threads.js:534` | `viewer/test/app-packages.test.js:140` (test 1) |
| S1 member `package_of` / `package_item` | this run | `viewer/app/threads.js:133` | `viewer/test/app-packages.test.js:140` |
| S1 fields survive load | this run | `viewer/app/state.js:53` (`normalizeThread` keeps unknown fields) | `viewer/test/app-packages.test.js:140` |
| S2 `offer.package` schema | this run | `viewer/app/card.js:104` | `viewer/test/app-packages.test.js:166` (test 3) |
| S2 refusal "this thread cannot become a package" | this run | `viewer/app/cards.js:228` | `viewer/test/app-packages.test.js:154` (test 2) |
| S2 separate package-offer count | this run | `viewer/app/cards.js:229` | `viewer/test/app-packages.test.js:166` (test 3) |
| S2 press converts the thread | this run | `viewer/app/threads.js:534` | `viewer/test/app-packages.test.js:16` |
| S2 eligibility re-checked at press | this run | `viewer/app/threads.js:533` | `viewer/test/app-packages.test.js:184` (test 4) |
| S2 unpin deferred/progress, keep idea | this run | `viewer/app/threads.js:535` | `viewer/test/app-packages.test.js:196` (test 5) |
| S2 withdraw question/approval/deferred ("Became a package") | this run | `viewer/app/threads.js:536` | `viewer/test/app-packages.test.js:196` (test 5) |
| S2 Start building refused after conversion | this run | `viewer/app/threads.js:505` | `viewer/test/app-packages.test.js:209` (test 6) |
| S2 lead.md package offer rule and small-fix rule | this run | `protocol/app/lead.md:228` | read only (protocol prose has no suite) |
| S2 cards-lead.md `offer.package` and press text | this run | `protocol/app/cards-lead.md:14`, `:22` | read only |
| S2 package button labels | this run | `viewer/pages/thread.js:18` | `viewer/test/app-packages.spec.js:71` |
| S3 coordinator rules 1–9 (6a, 6b, 6c) | this run | `protocol/app/coordinator.md:7`, `:10`, `:20`, `:30`, `:34`, `:38`, `:45`, `:49`, `:52`, `:55`, `:59`, `:70` | read only; `viewer/test/protocol-rules.test.js` checks that it permits its own commands |
| S3 machine adds coordinator.md after lead.md | this run | `machine/service.js:227` | `machine/test/package.test.js:124` |
| S3 hub sends `package_coordinator` for a coordinator's lead | this run | `viewer/app/sessions.js:444` | none (the machine test sets the flag itself) |
| S4 `wc.js package` CLI | this run | `viewer/app/wc.js:144` | none |
| S4 machine relay `/v1/agent/package` | this run | `machine/service.js:3013`, `:3018` | `machine/test/package.test.js:111` |
| S4 hub route `/api/machine/package` | this run | `viewer/app/routes.js:818` | dispatch via `viewer/test/app-packages.test.js:219` |
| S4 caller must be the live coordinator lead (403) | this run | `viewer/app/packages.js:59` | `viewer/test/app-packages.test.js:219` (test 7) |
| S4 `roadmap` and its refusals; link kept, `rev` + 1 | this run | `viewer/app/packages.js:81`, `:83`, `:85`–`:91` | `viewer/test/app-packages.test.js:228` (test 8), `:239` (test 9) |
| S4 confirmation by the `confirm` button for the current `rev` | this run | `viewer/app/threads.js:538` | `viewer/test/app-packages.test.js:246` (test 10), `:31` |
| S4 `open` gates (confirmed, prerequisites merged incl. archived-but-merged) | this run | `viewer/app/packages.js` (`open` branch after `:92`) | `viewer/test/app-packages.test.js:260` (test 11) |
| S4 `open` creates, links and starts the member with its summary | this run | `viewer/app/packages.js:109`, `:110` | `viewer/test/app-packages.test.js:274` (test 12) |
| S4 `open` restarts a zero-session member, refuses "already open" and archived | this run | `viewer/app/packages.js:116` | `viewer/test/app-packages.test.js:290` (test 13), `:96` |
| S4 failed start recovered by restart with `stub_summary` | this run (uses the existing restart) | `viewer/app/threads.js` restart context | `viewer/test/app-packages.test.js:306` (test 14) |
| S4 open route refuses members (409) | this run | `viewer/app/routes.js:1076` | `viewer/test/app-packages.test.js:322` (test 15) |
| S4 `stop` | this run | `viewer/app/packages.js:80` | `viewer/test/app-packages.test.js:332` (test 16) |
| S4 `status` | this run | `viewer/app/packages.js:64` | `viewer/test/app-packages.test.js:66` |
| S4 members excluded from stub additions | this run | `viewer/app/peers.js:66`, `viewer/app/cards.js:302` | `viewer/test/app-packages.test.js:359` (test 18) |
| S4 `thread`/`press`/`restart`/`archive` through one shared policy | this run | `viewer/app/packages.js:61`–`:62`, `viewer/app/project-lead-actions.js:87` | `viewer/test/app-packages.test.js:341` (test 17); project-lead suite unchanged and passing |
| S4 `pollMerged` watches archived members | this run | `viewer/app/threads.js:599` | `viewer/test/app-packages.test.js:386` (test 20) |
| S5 notices once per member per event, held for the next lead | this run | `viewer/app/packages.js:44` | `viewer/test/app-packages.test.js:106` |
| S5 `finished_at` set and cleared | this run | `viewer/app/packages.js:36`, `:38` | `viewer/test/app-packages.test.js:76`, `:373` (test 19) |
| S6 lead.md "In a package" | this run | `protocol/app/lead.md:997` | read only |
| S7 cards-lead.md `question.roadmap_rev` and `package_done` | this run | `protocol/app/cards-lead.md:68`, `:134` | `viewer/test/protocol-rules.test.js` (one section per kind) |
| S7 `package_done` schema | this run | `viewer/app/card.js:159` | `viewer/test/app-packages.test.js:401` (test 21) |
| S7 `package_done` refusals | this run | `viewer/app/cards.js:236`, `:237` | `viewer/test/app-packages.test.js:401` (test 21) |
| S7 coordinator archive refusals and `stopped_at` | this run | `viewer/app/threads.js:270`, `:271`, `:272` | `viewer/test/app-packages.test.js:414` (test 22) |
| S7 `package_done` card rendering | this run | `viewer/pages/thread.js:1507` | `viewer/test/app-packages.spec.js:71` |
| S8 summaries carry `package` and `package_of` | this run | `viewer/app/routes.js:852` | through the sidebar spec `viewer/test/app-packages.spec.js:12` |
| S8 package row, nested members, archived group | this run | `viewer/pages/threads.js:100`, `:111`–`:115` | `viewer/test/app-packages.spec.js:12`, `:84` |
| S8 members never top-level | this run | `viewer/pages/threads.js:160` | indirectly by `viewer/test/app-packages.spec.js:12` |
| S8 item state labels | this run | `viewer/pages/threads.js:115`–`:116`, `viewer/pages/agents.js:52` | `viewer/test/app-packages.spec.js:12` |
| S9 coordinator header mark and roadmap block | this run | `viewer/pages/thread.js:325`, `:1779`, `:1785` | `viewer/test/app-packages.spec.js:12` |
| S9 member "Part of" chip | this run | `viewer/pages/thread.js:326` | `viewer/test/app-packages.spec.js:12` |
| S9 "Opened by the coordinator" | this run | `viewer/pages/thread.js:754` | `viewer/test/app-packages.spec.js:62` |
| S10 `package_items` in `GET /agents` | this run | `viewer/app/agents.js:135` | `viewer/test/app-packages.test.js:430` |
| S10 tree nodes, delegated double-click, in-place single click | this run | `viewer/pages/agents.js:208`–`:214`, `:220` | `viewer/test/app-packages.spec.js:12`, `:84`; single click: none |
| S10 `?lead=` resolves against every returned lead | this run | `viewer/pages/agents.js:152` | `viewer/test/app-packages.spec.js:12` (member whose lead ended in 2020) |
| Mockups (eight screens) | this run | screens above | screenshots posted as image cards beside each mockup |

## Deviations from plan

- Conversion also removes the pinned `approval` (`viewer/app/threads.js:535`). The Spec names only deferred and progress for unpinning, but it also withdraws the approval card, so leaving its pin would show a withdrawn card.
- The S9 exceptions are as the Spec says: no links on not-started rows; the Files panel shows the thread's real files.
- Screens use the app's existing header, controls and colour variables rather than the mockups' CSS. Fixture content differs (four items, not six). On desktop the Agents package tree has no connector lines.

## Routers

- `viewer/AGENTS.md`: new row for `app/packages.js` (package roadmap, member actions, notices and finishing).
- `machine/AGENTS.md`: the `service.js` row now names the three agent relays and the package coordinator layer.
- `protocol/app/AGENTS.md`: new row for `coordinator.md`.
- `test-support/test-map.json`: `viewer/app/packages.js` and the new test map to `viewer/test/app-packages.test.js`.

## Validation evidence

Run by the sub-lead at `2135a51e`.

`node --test viewer/test/app-packages.test.js`
```
# tests 30
# pass 30
# fail 0
exit 0
```

`node --test viewer/test/project-lead.test.js viewer/test/app-agents.test.js viewer/test/app-thread-list.test.js viewer/test/app-new-stub.test.js`
```
# tests 59
# pass 59
# fail 0
exit 0
```

`npm --prefix viewer run test:browser -- app-packages.spec.js`
```
6 passed (10.1s)
exit 0
```

`npm --prefix viewer run test:browser -- app-threads.spec.js app-project-lead.spec.js`
```
186 passed (2.4m)
exit 0
```

`bash machine/test/run.sh` (2 skipped)
```
# tests 1057
# pass 1055
# fail 0
exit 0
```

`node --test viewer/test/protocol-rules.test.js`
```
# tests 52
# pass 52
# fail 0
exit 0
```

Per-task reports with mutation checks: `docs/plans/feature-packages/reports/T1.md` to `T5.md`.

## Known gaps / residual risks

- No test drives the `wc.js package` CLI end to end, the hub-side `package_coordinator` flag, single-click in-place selection on the Agents tree, or the coordinator header badge alone.
- Protocol prose (coordinator.md, lead.md, cards-lead.md) is checked by reading only; the repo has no suite for it.
- On a coordinator or member page, a failed package fetch keeps the last data silently; a failure part-way can update stages without summaries until the next poll.
- Seen during the build, outside this change: `app-asides.spec.js` "archiving makes all aside controls read-only" timed out at the merge-base with main (`6388cdf1`); `app-handoff.spec.js` "export reason, confirmation and filename" failed 2 of 3 runs on the feature branch without the pages work. Not yet confirmed by a verifier.

## Remediation rounds

### Remediation 1

Verification attempt 1 checked `5501a6dd` and found one gap: the Agents tab's left list showed a coordinator as an ordinary lead. See `REMEDIATION-1.md`.

| Gap | Fixed at (file:line) | Validated by |
|-----|----------------------|--------------|
| Coordinator entry shows "Coordinator", "Package" and "Package · N members" whatever its PLAN.md status | `viewer/pages/agents.js:159` | `viewer/test/app-packages.spec.js:71` (fails with the package case switched off) |

`npm --prefix viewer run test:browser -- app-packages.spec.js` at the merge:
```
  7 passed (10.6s)
```

Lane: light gpt-6-luna (second attempt; the first attempt's test expected the fixture's lead name to be "Lead").

The verifier confirmed both earlier browser failures on main at `6388cdf1` (same test, same error): `app-asides.spec.js:51` times out; `app-handoff.spec.js:21` fails intermittently on the pinned-strip gap.

### Remediation 2

Verification attempt 2 passed on `67ba7e7e`; the full run on that commit failed. See `REMEDIATION-2.md` for the summary. `app-asides.spec.js:51` and `app-hidden-tabs.spec.js:79` fail on main at `6388cdf1` with the same error. `machine/test/service.test.js:433` failed once and was not reproduced on main, so it was fixed here.

| Failure | Fixed at (file:line) | Validated by |
|---------|----------------------|--------------|
| Overlapping worker-start test assumed which start reaches branch allocation first | `machine/test/service.test.js:438`–`:466` (allocation gates with 10 s deadlines); no service change | 30 of 30 loaded runs after, 28 of 30 before (worker's count); fails in about 10 s when its signal is removed |

`node --test machine/test/service.test.js` at the merge:
```
# tests 135
# pass 135
# fail 0
exit 0
```

Lanes: standard gpt-6.1-terra (cause and fix), light gpt-6-luna (deadlines).

### Verification attempt 3 and full run

Verification attempt 3 (gemini-4-neon) passed on `49315c1d6eb4004f1810dfe36a5f853a0ccaf18b`. Pre-push full run on that commit (`bash test-support/full-run.sh`), `summary.txt`:

```
commit 49315c1d6eb4004f1810dfe36a5f853a0ccaf18b
suite viewer-browser exit 1 seconds 590
suite viewer-node exit 0 seconds 132
suite machine exit 0 seconds 177
suite test-support exit 0 seconds 39
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 21
suite install exit 0 seconds 44
suite sudo-helper exit 0 seconds 9
```

`viewer-browser` exit 1 comes from two tests only (2098 passed, 43 skipped). Both fail on main at `6388cdf1` with the same error, so they are baseline:
- `viewer/test/app-asides.spec.js:51` "archiving makes all aside controls read-only and hides creation controls": 30 s timeout, then `page.unrouteAll: Target page, context or browser has been closed` at line 87. Confirmed on main by verification attempt 1.
- `viewer/test/app-hidden-tabs.spec.js:79` "an aside poll pauses while hidden, and a closed aside is not polled on show": 30 s timeout; the Threads nav intercepts the click on "Aside 1". Confirmed on main by the sub-lead in a clone at `6388cdf1`.

