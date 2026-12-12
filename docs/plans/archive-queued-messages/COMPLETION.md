---
slug: archive-queued-messages
date: 2026-12-11
implemented-by: Claude Standard workers and Codex sub-lead integration and approved direct remediation
verified-by:
  - round: 1
    lane: GPT gpt-6.2-sol
    checks: Claude claude-sonnet-5-5 workers and Codex sub-lead integration
  - round: 2
    lane: GPT gpt-6.2-sol
    checks: Claude workers and Codex direct remediation
  - round: 3
    lane: GPT gpt-6.2-sol
    checks: Claude workers and Codex direct remediation
  - round: 4
    lane: GPT gpt-6.2-sol
    checks: Claude workers and Codex direct remediation
  - round: 5
    lane: GPT gpt-6.2-sol
    checks: Codex direct remediation of the revised invariant
  - round: 14
    lane: GPT gpt-6.2-sol
    checks: Independent PASS before the full-run viewer fixes
  - round: 15
    lane: GPT gpt-6.2-sol
    checks: Independent PASS on 8524349df745a8a9688a0151d694bb25d125fb7d
---

# Completion Report — Let Archive finish after confirmation

## Spec coverage

| Spec item | Origin | Implemented at | Validated by |
|-----------|--------|----------------|--------------|
| Browser confirmation and stable admission | this run | `viewer/app/routes.js:1455` | Hub Spec suite |
| Protected records and durable receipt | this run | `viewer/app/archive-confirmed.js:298` | Hub Spec suite |
| First-tap warnings for both entry points | this run | `viewer/pages/thread.js:1655` | Browser Spec suite |
| Archived status, preserved files, queued user input and fenced UI | this run | `viewer/pages/thread.js:1028` | Browser Spec suite |
| Receipt floor, reload and poll reconciliation | this run | `viewer/pages/thread.js:1708` | Browser Spec suite |
| Atomic queue custody and prepared legacy Archive dispatch | this run | `viewer/app/archive-confirmed.js:298`, `viewer/app/archive-confirmed.js:517`, `viewer/app/planning.js:392`, `viewer/app/threads.js:823` | Hub Spec suite and held transport regressions |
| One owner for export cleanup and admitted stop evidence | this run | `viewer/app/archive-confirmed.js:533`, `viewer/app/asides.js:525`, `viewer/app/sessions.js:3153`, `viewer/app/succession.js:1165`, `machine/service.js:3690` | Held aside, session and gated restart transport, lost reply, ordinary export and machine drain regressions |
| Prepared restart cleanup and durable first stop | this run | `viewer/app/archive-confirmed.js:604`, `viewer/app/live-restart.js:1160`, `viewer/app/succession.js:1168`, `machine/service.js:3810` | Held preparation and reply for each restart path, machine unscoped fence and drain, and ordinary overlap and disconnect regressions |
| Indexed startup and tick recovery | this run | `viewer/app/hub.js:171` | Hub Spec suite |
| Late evidence and stale writer protection | this run | `viewer/app/archive-confirmed.js:418` | Hub Spec suite |
| Exact restart attempt retirement | this run | `viewer/app/live-restart.js:213` | Hub Spec suite |
| Private secret and retained helper obligations | this run | `viewer/app/archive-confirmed.js:735` | Hub Spec suite |
| Machine admission, exact release and replay | this run | `machine/lib/archive-confirmed.js:132` | Machine Spec suite |
| Legacy cleanup and push child custody across restart | this run | `machine/lib/writer-ledger.js:87` | Machine Spec suite |
| Start and archived session fence | this run | `machine/service.js:539` | Machine Spec suite |
| Exact stop and final transcript evidence | this run | `machine/lib/archive-confirmed.js:599`, `connectors/codex/machine.js:597` | Machine Spec suite and Kimi, Claude and Codex read failure cases |
| Owned command and sudo closure | this run | `machine/lib/archive-confirmed.js:367` | Machine Spec suite |
| Worktree, Windows and upload custody | this run | `machine/lib/archive-confirmed.js:441` | Machine Spec suite |
| Read-only retained artifact and plan file placement | this run | `viewer/app/documents.js:32` | Hub Spec suite |
| Unsupported and disconnected machines | this run | `viewer/app/archive-confirmed.js:879` | Hub Spec suite |
| Exact staged exports and download | this run | `viewer/app/handoff.js:373`, `viewer/app/handoff.js:421`, `viewer/app/hub.js:603` | Hub Spec suite and integrated handoff scenarios |
| Handoff ownership and settled-only package effects | this run | `viewer/app/handoff-ops.js:349` | Hub Spec suite and integrated handoff scenarios |
| Explicit scoped reopen and claim settlement | this run | `viewer/app/handoff-ops.js:382` | Hub Spec suite and integrated handoff scenarios |
| Coordinator status, stop warnings and finish reconciliation | this run | `viewer/app/packages.js:46`, `viewer/app/packages.js:68` | Hub Spec suite, exact stop and locally observed or carried merge cases |
| Hub warning reasons and public status | this run | `viewer/app/archive-confirmed.js:97` | Hub Spec suite |
| Archived input history and exact late receipt evidence | this run | `viewer/app/archive-confirmed.js:591` | Hub Spec suite |
| Archived input hold supersession | this run | `viewer/app/archive-confirmed.js:208` | Hub Spec suite |
| Disconnect before stranding existing Archive teardown | this run | `viewer/app/routes.js:322` | Hub Spec suite |
| Machine command and aside closure | this run | `machine/lib/archive-confirmed.js:323` | Machine Spec suite |
| Machine replay, cumulative results and late release | this run | `machine/lib/archive-confirmed.js:205` | Machine Spec suite |
| Machine legacy drain after restart | this run | `machine/lib/archive-confirmed.js:242` | Machine Spec suite |
| Preserve verified upload copies before pruning | this run | `machine/lib/archive-confirmed.js:551` | Machine Spec suite |
| Durable scoped machine reopen after retirement | this run | `machine/lib/archive-confirmed.js:667` | Machine Spec suite |
| No extra package outcome on restart | this run | `viewer/app/packages.js:289` | Hub Spec suite |
| API documentation, agent rules and guide | this run | `machine/API.md`, `viewer/app/API.md`, `protocol/app/coordinator.md`, `docs/guide/threads.md` | Protocol tests and source review |
| Sticky offsets applied with the header render | this run | `viewer/pages/thread.js:5178` | Browser Spec and focused delayed observer test in Firefox |

## Deviations from plan

The approval on card `c74a271d-6553-41fa-80a8-8ccc6d2e5c7c` revised the implementation invariants after verification attempt 4. REMEDIATION-4.md records the approved direct fixes. The approved handoff split is preserved.

## Routers

The viewer router names the browser receipt floor, the hub Archive operation, and the handoff and package ownership checks. The machine router names the confirmation and writer evidence stores. The test picker covers the new source files.

## Validation evidence

### Check Once Built

| Row | Integrated evidence |
|-----|---------------------|
| #1 | `machine/test/service.test.js:4783` passed in the exact Machine Spec suite and in a focused rerun. The test requires the final Kimi record in the kept copy or the exact source, copy metadata and retry state while preservation is pending. |
| #2 | `viewer/test/app-packages.test.js:1732` passed. A last member archived during an export settled locally, the hub restarted before package reconciliation, and one Archive outcome made closing eligible. |
| #3 | `viewer/test/app-handoff.test.js:1091` passed. Earlier staged bytes survived a failed same-head publication with changed bytes. A later drained success made its exact bytes downloadable before the earlier custody retired. |
| Direct Spec case | `viewer/test/app-handoff.test.js:1227` passed. A rejected retry left the earlier exact bytes, checkout custody and package outcome pending across restart. |

```text
npm --prefix viewer test -- test/app-durable-lead-delivery.test.js test/app-uploads-archive.test.js test/app-live-restart.test.js test/app-lead-succession.test.js test/app-planning-split.test.js test/app-asides.test.js test/app-sudo.test.js test/app-private-secret-integration.test.js test/app-handoff.test.js test/app-handoff-import.test.js test/app-handoff-ops.test.js test/app-packages.test.js test/app-chat-wire.test.js
# tests 488
# pass 488
# fail 0
# skipped 0
```

```text
bash machine/test/run.sh machine/test/service.test.js machine/test/lead-input.test.js machine/test/commands.test.js machine/test/sudo.test.js machine/test/planning-sub-lead.test.js machine/test/multi-repo-workspace.test.js
# tests 298
# pass 298
# fail 0
# skipped 0
```

```text
npm --prefix viewer run test:browser -- app-thread-header-menu.spec.js app-merged.spec.js app-ui.spec.js
271 passed (4.3m)
```

Additional integrated evidence: 145 targeted hub and protocol tests passed, the real thread page confirmation passed four phone and desktop Chromium and Firefox cases, 115 test-support tests passed after the source and test picker mapping landed, and the existing sudo helper suite passed nine tests.

During integration, the mocked browser chat incarnation initially differed from the real list fixture. The browser and hub fixtures now use the same incarnation. Cached list reads cannot retire the receipt for a newer incarnation.

### Full run and later checks

The full run is pending a clean independent verification attempt.

## Known gaps / residual risks

The two Accepted Risks in PLAN.md remain the approved boundaries for missing helper ownership evidence and late old provider events. Empty nonvisual worker results could not be checkpointed by the comparison service. Their worktree cleanup safeguard was preserved. The browser comparison checkpoint enrolled three captures.

## Remediation rounds

### Remediation 1

The independent verifier checked `7567ac1e97ee1537991cad10871ac7fd6638a41c`. The exact Hub, Machine, and Browser Spec commands passed with 488, 298, and 271 tests. Mandatory rows #2 and #3 and the direct rejected-retry case passed. The verifier reproduced six gaps, including a discovery-failure variant of row #1. See REMEDIATION-1.md for the findings and task boundaries. The comparison checkpoint enrolled three browser captures.

Worker launches timed out. The user authorized direct remediation on card `ef4a21dc-76e7-4fac-b094-deccaa14dfdb`. The six fixes landed in `2f0ce8e8b`. The focused test fixture follow-up in `cb7af63b2` distinguishes requested keeps from exact kept-file evidence. The focused hub rerun passed all 125 tests.

| Task | Applied at | Regression | Observed result |
|------|------------|------------|-----------------|
| T5 | `viewer/app/archive-confirmed.js:234` | `viewer/test/app-archive-confirmed.test.js:524` | Sent, queued and spilled uploads remain readable by their owning thread. |
| T6 | `machine/lib/archive-confirmed.js:605` | `machine/test/service.test.js:5269` | Unreadable Kimi discovery retains the session and manifest. A retry copies the exact final transcript. |
| T7 | `viewer/app/archive-confirmed.js:722` | `viewer/test/app-archive-confirmed.test.js:543` | Only accepted receipt revisions drive pending status or completion. |
| T8 | `viewer/app/archive-confirmed.js:564` | `viewer/test/app-archive-confirmed.test.js:585` | The exact positively removed checkout has no retained-worktree label. |
| T9 | `viewer/app/archive-confirmed.js:774` | `viewer/test/app-archive-confirmed.test.js:566` | The latest readable plan status is on disk before the machine can remove the checkout. |
| T10 | `viewer/app/archive-confirmed.js:97` | `viewer/test/app-archive-confirmed.test.js:594` | Warnings distinguish settled local handoff, unsettled ownership, open package parts, and a missing closing summary. |

### Integrated rerun after remediation

```text
npm --prefix viewer test -- test/app-durable-lead-delivery.test.js test/app-uploads-archive.test.js test/app-live-restart.test.js test/app-lead-succession.test.js test/app-planning-split.test.js test/app-asides.test.js test/app-sudo.test.js test/app-private-secret-integration.test.js test/app-handoff.test.js test/app-handoff-import.test.js test/app-handoff-ops.test.js test/app-packages.test.js test/app-chat-wire.test.js
# tests 488
# pass 488
# fail 0
# skipped 0
```

```text
bash machine/test/run.sh machine/test/service.test.js machine/test/lead-input.test.js machine/test/commands.test.js machine/test/sudo.test.js machine/test/planning-sub-lead.test.js machine/test/multi-repo-workspace.test.js
# tests 299
# pass 299
# fail 0
# skipped 0
```

```text
npm --prefix viewer run test:browser -- app-thread-header-menu.spec.js app-merged.spec.js app-ui.spec.js
271 passed (4.5m)
```

```text
npm --prefix viewer test -- test/app-archive-confirmed.test.js test/app-archive-confirmed-corrections.test.js test/app-private-secret-card.test.js test/protocol-rules.test.js
# tests 125
# pass 125
# fail 0
# skipped 0
```

```text
bash machine/test/run.sh machine/test/kimi.test.js machine/test/kimi-turns.test.js machine/test/connectors-contract.test.js
# tests 79
# pass 79
# fail 0
# skipped 0
```

```text
node --test --test-concurrency=2 --test-name-pattern='Check #3|coordinated:|R21b|with a versioned undrained success' viewer/test/app-handoff.test.js viewer/test/app-packages.test.js
# tests 3
# pass 3
# fail 0
# skipped 0
```

```text
python3 -m unittest discover -s sudo-helper/test
Ran 9 tests in 9.379s
OK
```

### Remediation 2

The fresh independent verifier checked `4670abcbbe163f8fe33daaf4a1afeb6ffa49efcb`. All exact Spec checks (488 hub, 299 machine, 271 browser) and focused regressions passed. The verifier confirmed exact preserved upload bytes, correct stale receipt handling, accurate removed-checkout labels, and Kimi retry custody. It also passed Check Once Built #2 and #3 and the direct rejected-retry case. Four normal-use gaps remain in REMEDIATION-2.md. The full run is pending a clean independent verification attempt.

The comparison launch conflict blocked worker dispatch. The user approved direct integration on card `0a539988-ff2f-4e97-98bc-5d16b55f9a83`. The four fixes landed in `7191fbf3f`. Fixture follow-up `511472e36` updates the lead-input tests to use the prepared Archive transport. The full verification requirement remains in effect.

| Task | Applied at | Regression | Observed result |
|------|------------|------------|-----------------|
| T9 | `viewer/app/archive-confirmed.js:773` | `machine/test/service.test.js:5339` | A real remote checkout supplies its uncommitted status before preservation, and a checkout on another branch is refused. |
| T10 | `viewer/app/packages.js:65` | `viewer/test/app-packages.test.js:746` | The current package ownership drives full and compact warnings, including after an away transition with a previous ETag. |
| T11 | `viewer/app/threads.js:754` | `viewer/test/app-archive-confirmed-gaps.test.js:110` | A confirmation during transport preparation prevents the later legacy send. A send already in flight can drain. |
| T12 | `connectors/claude/machine.js:12` | `machine/test/service.test.js:5304` | A Claude discovery access failure retains the exact session for retry, then the final record is copied. |

All four regressions failed when their fixes were disabled in an isolated checkout. All four passed on the integrated feature branch.

### Integrated rerun for the second remediation

```text
npm --prefix viewer test -- test/app-durable-lead-delivery.test.js test/app-uploads-archive.test.js test/app-live-restart.test.js test/app-lead-succession.test.js test/app-planning-split.test.js test/app-asides.test.js test/app-sudo.test.js test/app-private-secret-integration.test.js test/app-handoff.test.js test/app-handoff-import.test.js test/app-handoff-ops.test.js test/app-packages.test.js test/app-chat-wire.test.js
# tests 489
# pass 489
# fail 0
# skipped 0
```

```text
bash machine/test/run.sh machine/test/service.test.js machine/test/lead-input.test.js machine/test/commands.test.js machine/test/sudo.test.js machine/test/planning-sub-lead.test.js machine/test/multi-repo-workspace.test.js
# tests 301
# pass 301
# fail 0
# skipped 0
```

```text
npm --prefix viewer run test:browser -- app-thread-header-menu.spec.js app-merged.spec.js app-ui.spec.js
271 passed (4.6m)
```

```text
npm --prefix viewer test -- test/app-archive-confirmed.test.js test/app-archive-confirmed-gaps.test.js test/app-asides.test.js test/app-durable-delivery-admission.test.js test/app-kimi-archive.test.js test/app-lead-succession-init.test.js test/app-merged.test.js test/app-packages.test.js test/app-post-verify.test.js test/app-command-card.test.js test/app-project-tools-card.test.js test/app-handoff-restart.test.js
# tests 315
# pass 315
# fail 0
# skipped 0
```

```text
npm --prefix viewer test -- test/app-archive-confirmed-corrections.test.js test/app-private-secret-card.test.js test/protocol-rules.test.js
# tests 95
# pass 95
# fail 0
# skipped 0
```

```text
bash machine/test/run.sh --test-name-pattern='retains Claude transcript|remote checkout plan status|unbound fatal Kimi|fatally ended Kimi' machine/test/service.test.js
# tests 4
# pass 4
# fail 0
# skipped 0
```

```text
bash machine/test/run.sh machine/test/kimi.test.js machine/test/kimi-turns.test.js machine/test/connectors-contract.test.js
# tests 79
# pass 79
# fail 0
# skipped 0
```

```text
node --test --test-concurrency=2 --test-name-pattern='Check #3|coordinated:|R21b|with a versioned undrained success' viewer/test/app-handoff.test.js viewer/test/app-packages.test.js
# tests 3
# pass 3
# fail 0
# skipped 0
```

```text
python3 -m unittest discover -s sudo-helper/test
Ran 9 tests in 8.854s
OK
```

### Remediation 3

The independent verifier checked `4fa4216285673fcdfffc8858ac6c424c40397482`. Its exact Spec results were 489 hub, 301 machine, and 271 browser tests passed. All Check Once Built rows and the rejected-retry custody case passed. The two second-attempt T9 and T10 findings passed. The verifier found one more legacy dispatch path and a canonical card-rule gap. See REMEDIATION-3.md.

The approved direct repairs landed in `05127797c`. Each legacy aside follow-up uses a prepared transport and the same admission gate as the primary request. Confirmed Archive also owns the final result if it commits during the last legacy reply. Both hold-and-confirm regression variants failed against `4fa421628` and passed with the repair. The canonical command-card rules now cover both Archive paths.

### Integrated rerun for the third remediation

```text
npm --prefix viewer test -- test/app-durable-lead-delivery.test.js test/app-uploads-archive.test.js test/app-live-restart.test.js test/app-lead-succession.test.js test/app-planning-split.test.js test/app-asides.test.js test/app-sudo.test.js test/app-private-secret-integration.test.js test/app-handoff.test.js test/app-handoff-import.test.js test/app-handoff-ops.test.js test/app-packages.test.js test/app-chat-wire.test.js
# tests 489
# pass 489
# fail 0
# skipped 0
```

```text
bash machine/test/run.sh machine/test/service.test.js machine/test/lead-input.test.js machine/test/commands.test.js machine/test/sudo.test.js machine/test/planning-sub-lead.test.js machine/test/multi-repo-workspace.test.js
# tests 301
# pass 301
# fail 0
# skipped 0
```

```text
npm --prefix viewer run test:browser -- app-thread-header-menu.spec.js app-merged.spec.js app-ui.spec.js
271 passed (4.5m)
```

```text
npm --prefix viewer test -- test/app-archive-confirmed.test.js test/app-archive-confirmed-gaps.test.js test/app-archive-confirmed-corrections.test.js test/app-durable-delivery-admission.test.js test/app-merged.test.js test/app-command-card.test.js test/protocol-rules.test.js
# tests 219
# pass 219
# fail 0
# skipped 0
```

The first integrated Hub Spec run hit an R21 setup error before its ownership assertions. The exact rerun passed, including R21, R21b and the direct rejected-retry test.

### Remediation 4

The independent verifier checked `afbf1ea867eb3e8938f86e6c823030cdd8049ef7`. Its Hub Spec passed 489, Machine Spec passed 301, and Browser Spec rerun passed 270 with one Firefox offset failure. All mandatory custody scenarios passed. The legacy planning-dispatch and package running-warning findings survived two fix attempts and are with the lead. Four additional findings and their probe evidence are in REMEDIATION-4.md. No full run started.

### Approved invariant revision and integrated rerun

One prepared transport gate orders the first legacy Archive POST, planning retirement, aside cancellation and export push with confirmed Archive. The hub returns the current confirmed outcome after a late reply and retains exact export evidence for Download. A package member with confirmed stop and unresolved ownership has its own warning, and unresolved ownership blocks completion even with merge evidence. Codex keeps the session when transcript discovery is inaccessible and copies the final record after access returns. The thread page sets sticky offsets in the render.

| Validation | Exit | Result |
|------------|------|--------|
| Exact Hub Spec command | 0 | 490 passed, including the rejected-retry custody assertion |
| Exact Machine Spec command | 0 | 302 passed, including fatal Kimi, Claude and Codex transcript custody |
| Exact Browser Spec command | 0 | 271 passed in Chromium and Firefox |
| Focused Archive, admission, merged, command and protocol suites | 0 | 223 passed |
| Focused confirmed Archive, handoff and package suites | 0 | 168 passed |
| Focused machine preservation and connector discovery | 0 | 5 passed |
| Browser handoff file | 0 | 25 passed in Chromium |
| Firefox sticky offsets with observer delivery held, six repetitions | 0 | 6 passed |
| Same Firefox test using the previous production code from `b07e56069` | 1 | Initial rendered header and CSS sticky offset differed before the overlay opened |

Independent round 5 returned FAIL on `ae68bfb5312533a2aa86c809eeccde8ffe426647`. It independently passed the exact commands with 490 hub, 302 machine, and 271 browser tests. All Check Once Built rows, the direct rejected-retry case and each of the four prepared transport entry points passed. The verifier found that an export whose push had already succeeded still sent two follow-up aside DELETEs after confirmed Archive returned `202`. REMEDIATION-4.md records the failing probe and escalation. The full run did not start.

### Unified cleanup ownership

The **Unify cleanup** approval `fa80c758-416e-4d29-a05b-4b4b2efe5f56` covers this direct fix. Export publishes its exact file and records outstanding stops before invoking the shared aside sweep and managed-session stop lifecycle. The same admission lane orders all prepared cleanup sends with confirmation. Confirmed Archive records previously dispatched identities and takes ownership of remaining work. The machine drains scoped requests admitted before its fence and refuses later arrivals. The user gets the canonical Archive result, with exact export bytes still available through Download.

Six focused export cases passed, covering held preparation and replies for aside and session cleanup, a lost aside reply and normal export cleanup. Both gated-retirement cases passed. Mutating the transport gate caused both held-preparation regressions to fail because cleanup reached the machine after confirmation. The machine-side drain test passed against the actual machine route.

| Validation | Exit | Result |
|------------|------|--------|
| Exact Hub Spec command | 0 | 490 passed, including package restart, publication and rejected-retry custody |
| Exact Machine Spec command | 0 | 303 passed, including the new scoped stop drain and fatal Kimi transcript case |
| Exact Browser Spec command | 0 | 271 passed in Chromium and Firefox |
| Focused Archive, asides, gated restart, delivery, private secret and protocol suites | 0 | 227 passed |
| Sudo helper contract | 0 | 9 passed |

The picker also selected aside model admission and retirement integration tests whose fixtures intercepted the old call entry point. Their prepared-transport stubs now drive the same real machine fixtures and keep the prior assertions. All 55 checks in that focused run passed. Independent verification restarts on the exact fixture-inclusive candidate.

The neighboring succession-routing fixtures also now intercept prepared cleanup. The direct routing run passed all 13 tests, and the wider succession, admission, harness and handoff restart run passed all 85. Both fixture commits preserve the production tree at `58b221fe316814397e6cb6240fe198a1b9414c0a`.

Independent round 9 checked `a4ccace4a5869d771e4485bc59d51f99a8a5701f`. The exact suites passed with 490 hub, 303 machine, and 271 browser tests. All four required custody checks passed. The original export follow-up and the scoped cleanup cases passed. The verifier returned FAIL for three unscoped ordinary restart sends after confirmed admission and an initial live-restart transport preparation that stalled confirmation. REMEDIATION-4.md records the four mechanisms and exact probes. The branch is parked under the stop rule. The full run did not start.

### Restart cleanup ownership repair

Approval `b487d525-26da-4c00-b688-47c3abfc851f` authorized one restart cleanup mechanism. Ordinary gated retirement, initial live stop, retry and replacement retirement use prepared and exact dispatch. The first stop still commits intent and rechecks project disconnect before sending. Confirmed Archive commits the restart cancellation along with its own operation. The machine admits restart cleanup by checked identity even with no scoped query, drains admitted requests and rejects late mutating alternatives. Read-only lookup remains available. The handoff split is unchanged.

| Validation | Result |
|---|---|
| Exact Hub Spec command | Exit 0, 496 passed. Includes the three held live-restart preparation cases and three admitted replies. |
| Exact Machine Spec command | Exit 0, 304 passed. Includes the unscoped stop drain, late stop and retirement refusals, and ordinary overlapping retirement. |
| Exact Browser Spec command | Exit 0, 271 passed in Chromium and Firefox. |
| Focused Archive, restart, protocol and lifecycle checks | Exit 0, 375 passed. Includes the two ordinary gated restart races. |
| Adjacent aside, handoff and ended-session checks | Exit 0, 28 passed. |
| Prior production with the new initial-stop regression | Exit 1. Archive did not answer within 2500 ms while initial stop preparation was held. |

Independent round 10 returned FAIL on `b990181fdb76eb9623fdd1f813b493adda35d158`. It passed all four earlier restart cleanup races, all required custody scenarios, and the exact Spec suites with 496 hub, 304 machine, and 271 browser tests. Both authenticated hub and real machine probes found that gated activation could still modify the archived thread after its fence. The exact mechanism and evidence are recorded in REMEDIATION-4.md. The full run did not start.

### Succession activation and initialization

The lead confirmed that approval `b487d525-26da-4c00-b688-47c3abfc851f` covers the first repair of the activation dispatch. Independent round 10 verified the four stop and retirement repairs and reproduced a different send after confirmation. Gated and promoted successors now prepare transport before short Archive admission. Dispatch requires the current attempt, target and pending initialization state. The machine rechecks its fence at succession state mutation. Archive records an already admitted activation reply as evidence for that identity. Readiness, promotion and initialization recheck current ownership before advancing.

The prior hub code sent one activation after confirmation in the held-preparation control. The prior machine returned 200 instead of 409 when an unscoped activation arrived during Archive drain. The new regressions also cover a reply admitted before confirmation, held initialization transport, and ordinary activation and initialization.

| Validation | Result |
|---|---|
| Exact Hub Spec command | Exit 0, 496 passed. |
| Exact Machine Spec command | Exit 0, 306 passed. |
| Exact Browser Spec command | Exit 0, 271 passed in Chromium and Firefox. |
| Sudo helper contract | Exit 0, 9 passed. |
| Focused succession, restart and Archive | Exit 0, 220 passed. |
| Adjacent Archive and work-admission checks | Exit 0, 84 passed. |
| Focused machine succession and Archive fence | Exit 0, 7 passed. |

The prepared succession boundary is in `viewer/app/succession.js:680`. Initialization dispatch is checked in `viewer/app/sessions.js:1442`, with machine admission and mutation checks in `machine/service.js:703`. Automatic recovery of interrupted exports remains in the dependent follow-up.

Check Once Built #1 passed with both final Kimi record copy and retained source on inaccessible discovery. #2 passed in the R21 and R21b cases, including real Archive admission during export and one restart yielding one outcome. #3 passed with earlier bytes retained after a same-head publication failure and exact later Download after drain. The coordinated direct Spec case passed with the earlier checkout and staging held and package still pending after a rejected retry.

Independent round 11 reported FAIL on `0b4e831f37a76e5012fb7ed4834e3960752b7128`. Both prior activation probes and all required custody scenarios passed. A machine probe held an admitted initialization after persisting Enter intent, established the durable Archive fence, then observed tmux send Enter and an accepted turn. REMEDIATION-4.md records the remaining boundary, independent probe, and missing report delivery receipt. The full run did not start.

### Fence at the machine's final Enter

Under restart ownership approval `b487d525-26da-4c00-b688-47c3abfc851f`, the final enrolled Enter now checks the live Archive fence immediately before the synchronous tmux send. The check follows persistence and composer/turn evidence. A blocked submit keeps a pasted draft buffered for confirmed stop. A blocked paste records permanent unsent evidence. An Enter sent before the fence keeps its exact receipt. The legacy restart submit and startup retry also check their final input effect. The enrolled effect is checked in `machine/lib/lead-input.js:926`. The legacy path rechecks in `machine/service.js:3516`. The controlled receipt and terminal cases are in `machine/test/service.test.js:4399`. API and guide references reflect the machine boundary.

The eight focused succession and Archive checks passed. They cover the original held persistence probe, a held paste, an admitted Enter with late receipt, ordinary initialization and replay, legacy restart input, and neighboring activation admission. The held Enter regression failed with one actual Enter when the final fence was removed. The pre-paste and legacy controls failed with their corresponding checks removed. The adjacent lead-terminal, managed-turn and connector command passed all 29 tests.

| Validation | Result |
|---|---|
| Exact Hub Spec command | Exit 0, 496 passed. |
| Exact Machine Spec command | Exit 0, 311 passed. |
| Exact Browser Spec command | Exit 0, 271 passed in Chromium and Firefox. |

Check Once Built #1 passed for the fatal Kimi final file and inaccessible discovery. R21 and R21b passed Check Once Built #2 with one Archive outcome across restart. The same-head failed publication and later exact Download passed Check Once Built #3. The coordinated direct rejected-retry test passed with the earlier staging and checkout held, preservation withheld, and the package pending after restart.

Round 11's author retried the original verdict and captures. No accepted comparison result registered. The idle verifier was retired with its evidence retained. Round 12 starts on the repaired SHA as a new independent comparison cohort.

Independent round 12 returned FAIL on `c0c6b214441336bb51bb8a350a93999649fbc7da`, with result `e3d62154-0fc6-4e32-b64d-10b2fd20f1d0` and three checkpointed comparison captures. The successor initialization and legacy restart effect regressions passed. The independent ordinary legacy Claude and Codex probes each sent one Enter after the durable fence and marked an active accepted turn. REMEDIATION-4.md records the exact mechanism and links to the probes. The full run did not start.

### Ordinary legacy input and shared terminal effect

The ordinary Claude and Codex paths now check Archive at the same terminal effects used by restart input. The Codex pre-Enter receipt remains pending while its boundary is being prepared. Refusal restores prior protected evidence and keeps the pasted draft for stop. Terminal write admission applies by managed thread identity, including after awaited permission and interrupt checks, and detached login falls outside that check. The managed input inventory and exact route dispositions are in REMEDIATION-4.md.

| Validation | Result |
|---|---|
| Exact Hub Spec command | Exit 0, 496 passed. |
| Exact Machine Spec command | Exit 0, 316 passed. |
| Exact Browser Spec command | Exit 0, 271 passed in Chromium and Firefox. |
| Focused machine Archive and terminal effect | 12 service cases and 21 terminal controller tests passed. |
| Adjacent lead-terminal, managed-turn, connector and Pi cases | Exit 0, 44 passed. |
| Negative effect controls | Both ordinary held probes and all three neighboring effects failed when their terminal guards were removed. |

The synchronous terminal write check is in `machine/service.js:1280`. The final legacy submit and protected receipt preparation are in `machine/service.js:3524`. The held and ordinary cases for both providers are in `machine/test/service.test.js:4564`. The included custody checks passed Check Once Built #1 through #3, plus the direct rejected-retry case that kept the earlier checkout and staging in custody with preservation withheld and the package pending.

### Protected Codex receipt ordering

Round 13 returned accepted FAIL on `aa9eb425236ac22a53c45fcd157df104becb9333`. All measured terminal effects and all required custody cases passed. The callback for a prior same-text Codex send could still access the later prepared boundary and falsely report it delivered. Three comparison captures were checkpointed under result `f1aea754-ee04-47c6-93ef-538a0abd37a1`.

The second repair orders the protected boundary and the final Enter or rollback under the existing per-session hook lock in `machine/service.js:3524`. Confirmed Archive takes no hook lock at fence admission. The authenticated regression sends the first message, holds the protected second submit, confirms Archive, and queues the first completion. The second lookup stays pending until refusal and then becomes absent. The callback emits one completion, bound to the first send. The tmux count stays at one. The unchanged regression failed with the second completion ID when the ordering was removed. Adjacent terminal evidence and the handoff scope are recorded in REMEDIATION-4.md.

| Validation | Result |
|---|---|
| Exact Hub Spec command | Exit 0, 496 passed. |
| Exact Machine Spec command | Exit 0, 317 passed. |
| Exact Browser Spec command | Exit 0, 271 passed in Chromium and Firefox. |
| Adjacent terminal, connector and Pi machine cases | Exit 0, 44 passed. |
| Focused Archive, admission and protocol | Exit 0, 158 passed. |
| Focused ordinary and successor input boundary | Exit 0, 13 passed. |

The exact machine and hub runs passed all three Check Once Built cases and the direct same-head rejected-retry case. The controlled callback test covers the machine report consumed by the hub's exact archived-evidence logic without a second Enter, delivery or completion.

### Independent PASS and full-run findings

Round 14 passed independently on `03a4c6a88aa5ba9a05ab87d013f30b3e5c9ffb40` with accepted result `4e258a67-8334-4fee-8264-b62e7d2e8404`. Its four comparison captures were checkpointed. The authenticated Codex and hub test kept the second archived queue row uncertain, attributed delivery only to the first send, and observed one Enter. All exact suites and custody checks passed.

The full run on that head completed all nine suites. REMEDIATION-14.md preserves its summary and the targeted evidence. The Archive timestamp fixture now exercises the prepared machine path. The browser computes sticky offsets after updating chat so Firefox keeps the reader's place when the visible gallery item is replaced. The Chromium graph test exceeded 60 seconds in the full load and passed on each checkout in isolation. The retry brief includes all three named checks.

The repaired commit passed the exact Spec commands with 496 Hub, 317 Machine and 271 Browser tests. All 66 chat-stability tests and all seven session-meta tests passed. The Firefox control kept both the preexisting reader's position and the synchronous overlay offsets in four repetitions per case. The original test timing and assertions remain intact.


### Final accepted verification and full run

Verifier 15 returned PASS on `8524349df745a8a9688a0151d694bb25d125fb7d` in accepted result `5e77f805-4df4-4466-94b6-12ca04174a5f`. The comparison captures were checkpointed. Exact Spec checks passed with 496 Hub, 317 Machine and 271 Browser tests. The timestamp fixture, both repeated Firefox cases and the isolated Chromium graph check passed. The verifier confirmed all three Check Once Built cases and the coordinated direct rejected-retry case. The hub keeps first-tap warnings and the accepted Archive state through a reload while preservation is pending.

The full run used the repository runner with four browser workers. Viewer Node passed 2,911 tests. Browser passed 3,208 tests with 57 configured skips. Machine passed 1,573 with one host-dependent skip and the single baseline failure below. The graph check passed inside the full run in 45.8 seconds. The Firefox scroll regression and the app-session-meta Archive timestamp case passed in their full suites.

The machine test `tool names do not dispatch outside connectors` reported the same two existing `gemini` checks at `viewer/pages/settings.js:2801` and `:2803` on the tested commit and the comparison commit `9b23fcf70bb016b0705cba95164135b37b3fdf99`. The comparison command was `node --test machine/test/name-guard.test.js`. This is the sole nonzero result in the run. [Baseline comparison](/tmp/wc-archive-build.PAHjdtXv/full-pass-15/baseline.txt)

```text
commit 8524349df745a8a9688a0151d694bb25d125fb7d
suite viewer-browser exit 0 seconds 1611
suite viewer-node exit 0 seconds 344
suite machine exit 1 seconds 676
suite test-support exit 0 seconds 83
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 22
suite install exit 0 seconds 97
suite sudo-helper exit 0 seconds 10
suite secret-helper exit 0 seconds 35
```

The accepted Full build retains Checkout and Download custody across unsettled handoff. The dependent follow-up owns automatic recovery of interrupted export results. No new verifier finding was accepted as a rare path.

### Pull request integration verification

The branch merged main at `793ddd58e6f86c090b003d39d04a0f9b6e500610` to resolve PR #369. The merge retained both Archive and the structured follow-up changes. The follow-up recovery fixture now routes prepared machine calls through its existing test double.

Independent verification passed on `26c2a8b9ce933e8ba8d8d79b85ac900323fc2e9f`. The 71 focused follow-up and succession tests passed, as did all 496 Hub, 317 Machine, and 271 Browser tests in the Spec. The preceding merge check also passed the four custody assertions, the Chromium all-graph case, and 60 focused Codex Stop tests. The fixture was the only change after that check.

The repository full run used four browser workers. The only failure was `tool names do not dispatch outside connectors`, with the same two existing settings branches found by `node --test machine/test/name-guard.test.js` on the comparison commit.

```text
commit 26c2a8b9ce933e8ba8d8d79b85ac900323fc2e9f
suite viewer-browser exit 0 seconds 1623
suite viewer-node exit 0 seconds 343
suite machine exit 1 seconds 672
suite test-support exit 0 seconds 82
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 23
suite install exit 0 seconds 97
suite sudo-helper exit 0 seconds 8
suite secret-helper exit 0 seconds 36
```
