---
slug: package-finish-notices
date: 2026-12-05
implemented-by: "Gemini 4 Hydrogen, Claude Sonnet 5.5, and GPT-6.1 Terra, Standard workers, with sub-lead integration"
verified-by:
  - round: 1
    lane: "GPT-6.2 Sol"
    checks: "All implementation lanes at 4bf49cbf6"
  - round: 2
    lane: "GPT-6.2 Sol"
    checks: "Remediation and full Spec at dc9b93675"
  - round: 3
    lane: "GPT-6.2 Sol"
    checks: "Archived-member recovery, Spec tests and picker files at 1e7fad2b1"
  - round: 4
    lane: "GPT-6.2 Sol"
    checks: "All Spec tests, project-lead fixtures and recovery at b4bd7335a"
  - round: 5
    lane: "GPT-6.2 Sol"
    checks: "All Spec tests, Full retry cases, and archive-only finish identity at 603b6ffa"
  - round: 6
    lane: "GPT-6.2 Sol"
    checks: "Archive-only preservation, saved reopen and lost merge controls, all Spec and Full retry cases at 6700e663"
  - round: 7
    lane: "GPT-6.2 Sol"
    checks: "Handoff citation, all four Spec commands, and verified commit b6e2a3610"
---

# Completion Report — Package finish notices

## Spec coverage

| Spec item | Origin | Implemented at | Validated by |
|-----------|--------|----------------|--------------|
| Current Done or import identity, accepted PR heads, legacy attribution, and merge-sweep handling | pre-existing, PR #320 | `viewer/app/completion-merges.js:13`, `:63`, `:73`, `viewer/app/threads.js:941` | `app-merged.test.js`, package regressions R1 and R2 |
| One owned-member decision for status, prerequisites, finish, and archive, with carried away and archived distinctions | this run | `viewer/app/package-completion.js:49`, `viewer/app/packages.js:44`, `viewer/app/threads.js:422` | package regressions R1, R2, and R4, away and archive cases |
| Equal-time card order and open stages through build, verification and settlement | this run | `viewer/app/status.js:27`, `:67`, `viewer/app/package-completion.js:49`, `viewer/app/packages.js:60` | `app-merged.test.js`, package regressions R2 and R3, package browser specs |
| Positive same-head or full-map rerun comparison, including omitted repositories | this run | `viewer/app/package-completion.js:16` | `app-merged.test.js` rerun and omitted-repo cases |
| Settled verification withdrawal and result visibility, accepted Done protection, and replacement Done replay | this run | `viewer/app/card.js:324`, `viewer/app/cards.js:365`, `viewer/pages/thread.js:2099`, `protocol/app/cards-lead.md:445` | `app-merged.test.js`, package regression R3, both post-verification browser layouts |
| First-start admission saves the link after final prerequisite validation and before provider setup | this run | `viewer/app/packages.js:601`, `:609` | package regressions R5 and R6 |
| Admitted retries, local link and stop/archive checks, provisional stub visibility and editability | this run | `viewer/app/packages.js:543`, `:595`, `viewer/app/threads.js:177`, `:185`, `viewer/app/hub.js:363`, `viewer/app/sessions.js:1190`, `viewer/app/boards.js:60` | package regressions R7–R9, handoff restart and Board suites |
| Atomic durable marks on both write paths, immediate work after source unlock, startup and periodic recovery | this run | `viewer/app/packages.js:94`, `:470`, `:490`, `viewer/app/state.js:153`, `:177`, `viewer/app/hub.js:112`, `:130` | package regressions R13–R16 and R18 |
| Serialized finish, consumed invalidation identity and exact source-mark cleanup | this run | `viewer/app/packages.js:253`, `:270`, `:429`, `:446` | package regressions R13, R15, R16, and R20 |
| Material completion change, equivalent repost during refresh, and historical baseline without notices | this run | `viewer/app/package-completion.js:8`, `viewer/app/packages.js:87`, `:207`, `:223`, `:235`, `:301`, `:330` | package regressions R12 and R17, assistant historical fixture |
| Current status and identity-bound closing, legacy closing compatibility and synchronous relay | this run | `viewer/app/packages.js:18`, `:148`, `:173`, `viewer/app/cards.js:283`, `:425`, `machine/service.js:3036`, `protocol/app/cards-lead.md:152` | package closing and replay tests, machine relay outage/refusal/success and protocol tests |
| Archive after slow preparation with final live checks serialized through the dispatch point | this run | `viewer/app/threads.js:400`, `:420`, `:434`, `viewer/app/machine-client.js:73` | package regressions R4, R8–R11 and R20 |
| Existing member events and durable fallback wake when a dependent becomes eligible again | this run | `viewer/app/packages.js:132`, `:378`, `:408`, `:516` | member event deduplication and package regression R19 |
| Assistant notice opt-in, projection, saved history, unread behavior and privacy foundation | pre-existing | `viewer/app/assistant-notices.js:60`, `viewer/app/chat.js:155` | assistant and app-chat suites |
| Coordinator finish/stopped notices admitted in the finish write, no new notice on closing, replay or archive | this run | `viewer/app/assistant-notices.js:50`, `viewer/app/packages.js:330`, `viewer/app/state.js:189` | assistant finish scenarios and package regressions R12, R16 and R20 |
| Private reconciliation fields stay out of public thread payloads and exported package data | this run | `viewer/app/packages.js:9`, `:390`, `viewer/app/routes.js:47`, `viewer/app/chat.js:191` | assistant and app-chat privacy tests |
| Reuse the package and post-verification layouts and update canonical rules and guides | this run | `viewer/app/agents.js:136`, `viewer/pages/threads.js:139`, `viewer/pages/thread.js:2411`, `protocol/app/coordinator.md:25`, `docs/guide/assistant-and-project-lead.md:31`, `docs/guide/threads.md:120`, `docs/guide/review-and-verification.md:33`, `docs/guide/README.md` | package and post-verification browser suites, protocol checks, guide source review |

## Deviations from plan

Provider cooldowns interrupted implementation sessions. The sub-lead recovered their saved drafts, completed the serialized recovery and test fixtures, and ran the integrated checks.

## Routers

`viewer/AGENTS.md` now points to the owned-member completion helper and the durable coordinator reconciliation. The Agents API reference includes the package-only stage.

## Validation evidence

```text
$ node --test viewer/test/app-packages.test.js viewer/test/app-merged.test.js
1..89
# tests 89
# pass 89
# fail 0
```

```text
$ node --test viewer/test/app-merged.test.js viewer/test/assistant.test.js viewer/test/app-chat.test.js viewer/test/app-thread-list.test.js
1..109
# tests 109
# pass 109
# fail 0
```

```text
$ node --test viewer/test/app-handoff-restart.test.js viewer/test/app-boards.test.js viewer/test/app-thread-list.test.js viewer/test/app-project-lead.test.js
1..24
# tests 24
# pass 24
# fail 0
```

```text
$ node --test viewer/test/protocol-rules.test.js machine/test/name-guard.test.js machine/test/service.test.js
1..208
# tests 208
# pass 208
# fail 0
```

```text
$ npm --prefix viewer run test:browser -- app-packages.spec.js app-post-verify.spec.js
  23 passed (25.9s)
```

The first integrated machine run hit a local port collision in the kept-open archive fixture. The repeat command passed, including the closing-card relay cases.

## Known gaps and residual risks

Independent verification and the repository-wide Full run are complete. No package-finish gap remains and no rare paths were accepted. Cross-hub handoff changes are tracked separately.

## Remediation rounds

### Remediation 1

The first verifier confirmed the target commit and passed the package, machine and assistant commands. It reproduced the ordinary-thread package polling assertion (`Expected: 1`, `Received: 2`) at the comparison commit. The remediation addressed four normal-use gaps.

- First admission builds a provisional member from the confirmed roadmap. A saved unlinked stub retains ownership and stays hidden. A deterministic edited-item fixture failed on the checked commit with the old title before passing with the fix.
- The lead and retract rules restrict the settled withdrawal exception to package members and include the Done import boundary.
- Archive resolves the machine and its authentication before the final package check. The request begins inside the serialized check and its response is awaited after release. A regression saves a reopen while credentials are prepared.
- Startup distinguishes an equivalent Done repost from a replacement Done that followed saved reopened progress or a new post-verification check. The upgrade fixture preserves a same-head rerun and invalidates a legacy closing summary for the superseded finish.

The focused remediation run passed five tests.


### Remediation 2

The independent retry passed the four earlier cases and all Spec commands (91 package and merge tests, 224 handoff, protocol and machine tests, 23 browser cases, and 80 assistant, chat and thread-list tests). It found that a later archive could hide pre-upgrade reopened work from historical stamp validation.

Saved reopen history is checked before the archived-member exception. An archived member can satisfy the new finish. The old closing card only survives when the old finish is still valid. The regression failed on the archived case before the fix and now passes alongside the archived-only control. The verifier's independent boundary script also passed its archive-dispatch and crash-replay checks and confirmed old closing cards are refused for both reopened cases.


### Remediation 3

The independent verifier confirmed archived-only recovery and the superseded historical closing behavior. All four Spec commands passed (91 package and merge tests, 224 handoff, protocol and machine tests, 23 browser cases, 80 assistant and thread-view tests). One picker test failed because its nested package fixture declared ownership without a saved roadmap link. Adding the link preserves both the membership guard and the fixture's sibling-state and export assertions.

The post-verification card description and both PR-wait rules now point to the same package-member withdrawal exception. Protocol tests check those references alongside the canonical rule.


### Remediation 4

Independent verification passed at `b4bd7335a`. Its repository-wide run identified a command settlement regression and three fixtures that depended on pre-change package admission. The archive success path now settles starting commands from the reloaded thread. The handoff, Board and search fixtures supply the current Done or roadmap link that the behavior under test requires.

- Affected Node files: 95 passed.
- Chromium and Firefox package search: both passed with current merge evidence.
- The comparison commit reproduced the snapshot failure and seven browser failures listed in REMEDIATION-4.md with the same test names and errors.

### Remediation 5

Independent verification passed the four Spec commands and the Full retry cases. Its separate archive check found that a conflicting PR observation could issue a second finish notice for a member whose archive had already satisfied the package. The new regression reproduces that timestamp change. It now confirms that the original closing card remains valid after the merge sweep records a conflicting head and that the coordinator can archive. The fix keeps invalidation for saved reopened work and for a member losing accepted merge evidence.

### Remediation 6

The next verifier confirmed that the archive-only finish and closing card survive a hub restart. Its three independent checks also confirmed that a saved reopen and withdrawal or the loss of previously accepted merge evidence invalidates the original closing card. All four Spec commands passed, as did the 95 Full retry Node tests and the package-search cases in both browsers. The seven remaining browser failures matched the comparison commit.

The verifier found a shifted source range in the handoff guide. The updated range includes the ownership guard that refuses coordinator actions on away members.

## Full verification

The independent verifier accepted `b6e2a3610ab22a23eccf8cd16c086c866323062a`. It passed 92 package and merge tests, 224 handoff, protocol and machine tests, 23 Chromium and Firefox package and post-verification cases, and 80 assistant, chat and thread-list tests.

```text
commit b6e2a3610ab22a23eccf8cd16c086c866323062a
suite viewer-browser exit 1 seconds 1070
suite viewer-node exit 1 seconds 286
suite machine exit 0 seconds 276
suite test-support exit 0 seconds 42
suite sensitivity exit 0 seconds 9
suite codex exit 0 seconds 32
suite install exit 0 seconds 74
suite sudo-helper exit 0 seconds 10
```

The viewer Node suite passed 1,610 tests. Browser verification passed 2,566 cases with 47 skipped. The two Node and seven browser failures matched failures reproduced on the comparison commit `816d4642a2308738e718f5247bfe1638819355b8`.

- The list snapshot received `board_lane` and `show_in_threads` fields absent from the captured response fixture on both commits.
- The assistant settings CLI fixture threw `SyntaxError: Unexpected end of JSON input` at `viewer/test/wc-cli.test.js:79`. Normal reruns passed on both commits, and sending an empty request to the isolated fixture reproduced the same test and parser error on both. The CLI and fixture files are identical across the comparison.
- Chromium aside archive timed out in 30 seconds with `page.unrouteAll: Target page, context or browser has been closed`.
- Chromium hidden aside poll timed out in 30 seconds while the Threads navigation intercepted the click on the aside.
- Chromium phone double tap expected `You picked Not quite` and received `Answered`.
- Chromium and Firefox Features panels at 1280px and 390px each expected eight groups and received nine.

The final suite logs are in `/tmp/wc-package-finish.jIT31v/full-b6e2a361`. Comparison logs are in `/tmp/wc-package-finish.jIT31v` under `full-baseline-browser.log`, `full-baseline-snapshot-board.log`, and `full-final-baseline-wc-cli-empty-request.log`.
