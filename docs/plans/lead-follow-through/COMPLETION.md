---
slug: lead-follow-through
date: 2026-12-07
implemented-by: Claude Sonnet 5.5 and GPT 6.1 Terra workers, with a GPT 6.2 Sol sub-lead
verified-by: [Claude Opus 5.5, GPT 6.2 Sol]
---

# Completion Report — Automatic lead follow-through

## Spec coverage

| Spec item | Origin | Implemented at | Validated by |
|---|---|---|---|
| Accepted ordinary turn end, managed Codex recovery and structured Stop | Pre-existing upstream boundary | `viewer/app/sessions.js:2179`, `viewer/app/lead-input.js:553`, `3723db81a`, `b5a18f17a` and `cee63a8aa` | Existing hub and structured Stop suites |
| Ordinary lead eligibility and existing holds | This run | `viewer/app/follow-through.js:35`, `viewer/app/follow-through.js:467` | Special lead and permission-hold fixtures |
| Direct requests, corrections and investigation-only authority | This run | `protocol/app/lead.md:61`, `viewer/app/follow-through-consent.js:321` | Direct request, correction, consent-card fixtures and machine-composed prompt |
| Exact-card buttons and affirmative box answers | This run | `viewer/app/follow-through-consent.js:46`, `viewer/app/follow-through-consent.js:321` | C1, revised C2, affirmative card input, referential chat and winning Leave it cases |
| Workflow intent, current PR state and later entry evidence | This run | `viewer/app/follow-through-consent.js:225`, `viewer/app/follow-through-consent.js:321` | Changed PR state, pre-existing Done, plan entry and follow-up already created |
| Follow-up after Done and existing workflow-owned stubs | This run | `viewer/app/cards.js:129`, `viewer/app/cards.js:171`, `viewer/app/threads.js:1026`, `viewer/app/follow-through-consent.js:249`, `protocol/app/lead.md:809` | Prior merged-PR HTTP repro, adds-to and completion refusal, exact linked child once, real Deferred evidence, legacy child, package and system fixtures |
| Trusted Check press and missed-merge build handoff | This run | `viewer/app/follow-through-consent.js:95`, `viewer/app/cards.js:188` | Real browser and HTTP Check actions and stale effects; independent build approval with status chat and full Git commit range |
| Exact split, replacement and protocol proposal approvals | This run | `viewer/app/card.js:279`, `viewer/app/cards.js:520` | Real accepted button and typed choice, replacement receipt, exact saved older scope, ambiguous legacy refusal, one child and public scope visibility |
| Stable identity before submit, exact connector evidence and receiving-lead proof | This run | `viewer/app/sessions.js:1016`, `viewer/app/follow-through.js:170`, `connectors/agy/machine.js:355` | Antigravity exact and unmatched transcripts, Codex rollout with and without registered proof, C1 and stale lead |
| Dispositions, attributable public replies, stops and exact waits | This run | `viewer/app/follow-through.js:221`, `viewer/app/follow-through.js:385`, `viewer/app/follow-through.js:239` | Answered, interim, failed, stopped, linked wait and stale receipt fixtures |
| Quiet grace, user-queue priority, one attempt and bounded retry work | This run | `viewer/app/follow-through.js:299`, `viewer/app/follow-through.js:361`, `viewer/app/follow-through.js:467` | Interim, budget, priority, thread-work and quiet tests |
| Send now and shared or ambiguous output | This run | `viewer/app/follow-through.js:121`, `viewer/app/follow-through.js:140`, `connectors/hub-common.js:206` | Public and private overlap, separate attributable recovery, and browser Send now tests |
| Ordinary restart, first-message history and queued corrections | This run | `viewer/app/threads.js:320`, `viewer/app/follow-through.js:435`, `viewer/app/live-restart.js:299` | C3, unsettled first-message history guard, stale lead and handoff restart |
| Existing limit continuations and export busy guard | This run | `viewer/app/follow-through.js:324`, `viewer/app/follow-through.js:502`, `viewer/app/handoff.js:183` | Both continuation visibility paths, interrupted budget and export during grace |
| Private transcript data, tool steps, thread, polling and export | This run | `viewer/app/follow-through-publication.js:122`, `viewer/app/follow-through-publication.js:97`, `viewer/app/chat-cache.js:21`, `viewer/app/polling.js:6` | All connector fixture formats, app restart projections, export and compact list |
| Lead, card and guide contracts | This run | `protocol/app/lead.md:61`, `protocol/app/cards-lead.md:543`, `docs/guide/threads.md:134`, `docs/guide/README.md` | Protocol suite, real machine prompt fixture and 1,107 guide citations checked for bounds |

## Deviations from plan

The first release follows the Two-part Spec. The existing queue delivers the receipt
rules to already-running leads. A disposition requires a synchronous acknowledgement
like a typed consent resolve. The polling check performs evidence reads after the
existing queue and hold checks to avoid recurring State writes while delivery is held.

## Routers

`viewer/AGENTS.md` names the request, consent and publication modules.
`connectors/README.md` and `machine/API.md` describe exact submit evidence and the
machine response contract.

## Validation evidence

### Check Once Built before F45

| Check | Evidence | Result |
|---|---|---|
| C1 | `machine/test/agy-submit-recovery.test.js:208` returns success without exact evidence for unrelated activity. `viewer/test/app-follow-through-consent.test.js:429` shows pending state, refuses missing or wrong proof, and accepts the exact proof with the linked card in the same turn. | Passed |
| C2 | `viewer/test/app-follow-through-consent.test.js:451` saves Leave it first, refuses typed resolve and refuses the action under both the typed reply and the winning press. | Passed |
| C3 | `viewer/test/app-follow-through-consent.test.js:615` shows the settled first message as history and gives a correction sent during startup priority. The stopped prior request does not resume. | Passed |

### Targeted checks

Tested implementation through `716abae26f1f8913c6a97c97c5fcb1705f5c11b7`. The machine relay fixture was corrected at `ff06084d5` and the full targeted machine command was rerun there.

```text
$ node --test viewer/test/app-quiet.test.js viewer/test/app-hub.test.js viewer/test/app-handoff-restart.test.js viewer/test/app-follow-through-consent.test.js viewer/test/app-follow-through-publication.test.js viewer/test/app-follow-through.test.js
# tests 282
# pass 282
# fail 0
# skipped 0
```

```text
$ node --test viewer/test/app-chat.test.js viewer/test/protocol-rules.test.js
# tests 116
# pass 116
# fail 0
# skipped 0
```

```text
$ node --test viewer/test/app-switch.test.js viewer/test/app-handoff.test.js
# tests 67
# pass 67
# fail 0
# skipped 0
```

```text
$ node --test machine/test/service.test.js machine/test/name-guard.test.js machine/test/agy-submit-recovery.test.js machine/test/codex-stop-completion.test.js
# tests 209
# pass 209
# fail 0
# skipped 0
```

```text
$ npm --prefix viewer run test:browser -- app-send-now.spec.js app-take-back.spec.js
  23 passed (39.4s)
```

The retention follow-up passed all 21 core tests in `viewer/test/app-follow-through.test.js`.
The machine fixture originally refused its new lead-only card because the fake hub allowlist lacked `disposition`. The corrected targeted run passed.

```text
1105 guide citations resolve within current source bounds.
Found in composed lead prompt: Following through
Found in composed lead prompt: proof
Found in composed lead prompt: Wait for the app to accept it
Found in composed lead prompt: Leave it
Found in composed lead prompt: stub_history
Found in composed lead prompt: ### `disposition`
Found in composed lead prompt: The machine relays it
```

### Repository checks selected by the picker

Comparison and picker base `fe5973e8ba26e38620f62d05521fd61f471afe31`. The starter runs the required full suite after independent verification.

```text
node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node --test viewer/test/*.test.js
npm --prefix viewer run test:browser
bash machine/test/run.sh
node test-support/supervised-run.js --timeout-ms 600000 --label test-support -- node --test test-support/test/*.test.js
bash sensitivity/test/run.sh
bash codex/test/run.sh
bash install/test/run.sh
python3 -m unittest discover -s sudo-helper/test
bash sudo-helper/test/install-test.sh
python3 -m unittest discover -s secret-helper/test
bash secret-helper/test/install-test.sh
```

## Known gaps and residual risks

The first-release tests use isolated services and recorded or scripted connector
transcripts. The build did not rely on a live Antigravity session or a live GitHub
change. The deferred cases and the separate build, PR and usage-limit follow-ups
remain as listed in PLAN.md.

## Remediation rounds

### Remediation 1

Both independent verifiers found gaps on `78715ff80`. The lead approved the ten
required repairs in REMEDIATION-1.md. R1–R4 and integration now:

- Reconcile any outgoing answer against its original transcript before ordinary restart.
  Keep possible first delivery informational with a decision path. Give a queued
  correction priority over a known unsent first message and require the replacement's
  fresh receipt before recording an effect. `viewer/app/follow-through.js:75`,
  `viewer/app/follow-through.js:166`, `viewer/app/follow-through.js:418`.
- Bind reply-shaped chat at enqueue to the open consent card. Refuse an unrelated
  receipt, an unaccepted resolve and a generic action under a losing reply. Require
  linked card evidence for workflow entry. `viewer/app/follow-through-consent.js:21`,
  `viewer/app/follow-through-consent.js:124`, `viewer/app/follow-through-consent.js:180`.
- Publish only naming facts from restart and import contexts. Remove proof and
  disposition activity before labels truncate, and hide private lead-turn steps in
  public views. `viewer/app/follow-through-publication.js:97`,
  `viewer/app/follow-through-publication.js:106`, `viewer/app/sessions.js:98`.
- Recheck older authorized work when a later turn's ordinary quota hold clears.
  Preserve the structured Stop boundary and the visibility of its existing
  continuation. `viewer/app/sessions.js:785`.

```text
Final targeted chat, consent, restart, queue and dedicated viewer cases:
# tests 307
# pass 307
# fail 0
Other Spec groups: transcript and protocol 116/116, limit and export 67/67,
machine and upstream fixtures 209/209, Send now and Take back 23/23.
Adjacent structured Stop, missed turn end, live restart, project lead, Agents,
polling and classifier checks:
# tests 201
# pass 201
# fail 0
```

C1–C3 passed again in the 307 tests. Added checks also cover a typed reply queued
before Leave it, an attempted effect before the guarded restart continuation,
an already answered outgoing request, and a first message still waiting for its
first submission. The live-restart fixture comparison passed 26/26 on
`fe5973e8b` and found three raw submit assertions that needed to compare original
input separately from the new trailer. Those cases pass on the repaired tree.
The repicked checks use `78715ff80` as their base and `fe5973e8b` remains the
comparison commit. Worker output and choices are in reports/R1.md–R4.md.

### Remediation 2

Collin selected GPT for R5–R7 on card `8aa2dfd5-1fc2-4af9-90c7-f8ff5487600e`. The waiting Claude attempt was stopped first. See [REMEDIATION-2.md](REMEDIATION-2.md) for the four reported gaps and the integration scope.

| Row | Repair | Independent acceptance before the upstream merge |
|---|---|---|
| R5 | Bind replies that affirm the offered action to the original consent card. Require evidence specific to the decision when fixes share a starting PR head. | 253 passed across consent, hub and protocol. Also checked the referential-reply and shared-head cases after refining the distinction between affirmative replies and distinct requests. |
| R6 | Reconcile exact outgoing answers before composing live replacement context. | 53 passed across live restart, handoff restart and follow-through restart. |
| R7 | Carry the pre-dispatch decision into activity visibility when Send now shares an ambiguous turn. | 126 passed across follow-through, Agents, switch and polling. An additional targeted run checked the HTTP privacy case and preserved the original continuations in special threads. |

The lead approved bringing in PR #344 before re-verification. The integration starts from repaired feature tip `181d72778` and upstream base `cee63a8aa`.

### Durable delivery integration

Comparison base `cee63a8aa6dd8a54e6ae0f47c17f3859c10ece22` includes PR #344. The release uses its original-session reservations, acceptance and completion holds. Older machines keep the existing legacy guard, including a queued Send now until the lead is idle and an unresolved first submit held on the original lead. A possibly delivered saved idea stays informational when restart context reaches the replacement.

| Evidence | Result |
|---|---|
| Independent machine and connector acceptance for U1 | 248 passed |
| Independent receipt, restart and follow-through acceptance for U2 and U3 | 265 passed |
| Independent hub, quiet, switch, chat, role, Agents, polling and export acceptance for U2 and U3 | 414 passed |
| Final merged receipt, consent, publication, restart, compaction and structured Stop checks | 236 passed |
| Final affected machine, Antigravity, structured Stop and transport checks | 255 passed |
| Final Send now and Take back browser specs, including raw trailer and exact route assertions | 24 passed |

The pending-receipt HTTP regression exposed private tool activity before acceptance. It passed once activity used the saved pre-dispatch visibility during the hold. The machine-composed lead prompt includes the disposition, receipt, consent and informational restart rules. The picker selected the full repo suite set, including its viewer Node, browser and machine jobs. Full verification is pending.

### Remediation 3

Attempt 3 checked `a4d2bd1f53fb3f238e4534a504ed55d463fd3f30`. Its Spec suites, C1–C3 and the four previous repros passed. The three new first-release gaps and the approved repairs are recorded in [REMEDIATION-3.md](REMEDIATION-3.md).

| Row | Repair | Independent acceptance |
|---|---|---|
| R8 | Separate direct requests from offer replies by reply shape. Require decision-specific evidence for an ambiguous or attributed plan slug. | 258 consent, hub and role tests passed, as did the exact verification probes and the targetless-reply check. |
| R9 | Preserve enrolled private refill activity visibility while its receipt settles. | 143 publication, quota, Agents, polling, structured Stop and durable delivery tests passed. The exact verifier probe confirmed all four public views omit the activity before and after settlement. |

The final candidate retains the same upstream base, `cee63a8aa6dd8a54e6ae0f47c17f3859c10ece22`. Attempt 4 uses `a4d2bd1f53fb3f238e4534a504ed55d463fd3f30` as its picker base.

### Card-only approval

Attempt 4 checked `31349f9ad2728f78c66bd7ad75d103887034f195`. Its Spec suites and prior repros passed. Two regular-chat authorization and attribution failures led to Collin’s **Approve on the card** choice on `c131a234-581a-48bc-9afc-d2ab5ab86730`. [REMEDIATION-4.md](REMEDIATION-4.md) records the findings and approved F45 redesign.

The current build accepts offered changes from the exact card’s affirmative button or clearly affirmative box answer. Regular chat can ask about an offer, direct the user to it or clarify which offer they mean. A chat reply carries no affirmative offer authority, including when Leave it won and across restart. The ordinary resolve path and clear independent requests remain available.

| Check | Result before independent attempt 5 |
|---|---|
| C1 | Exact Antigravity receipt proof and same-turn consent card fixtures passed. |
| C2 | Targetless and referential chat, Leave it, multiple offers and closed offers after replacement, exact positive buttons and box answers, and independent directs passed. The obsolete chat-to-offer resolve is refused. |
| C3 | Settled saved-idea history and queued correction precedence passed. |
| R10 and R11 | Independent gate passed 361 tests. Final consent and protocol smoke passed 95, including a distinct card design request and exact card/notification checks. The machine-composed prompt contains the F45 guidance. |

### Confirm chat changes

Attempt 5 checked `634b07d5ee4a91ec8e8540716058d80da95596db`. C1, C3, exact card outcomes and the earlier named consent probes passed. The regular-chat workflow gate still accepted several polite or referential forms, including after Leave it and replacement. The lead took that surviving gap to Collin, who chose **Confirm chat changes** on `b1626e5b-0d50-4a76-a3cd-96827a1a28aa`. [REMEDIATION-5.md](REMEDIATION-5.md) records the failure and F46.

The ordinary workflow gate now requires the affirmative outcome on the exact card, for the matching action. Regular chat supports replies, read-only investigation, stops and requests for confirmation. That applies to new, queued and older chat regardless of inferred offer association or previous workflow state. Separate direct requests for a change can receive their own card. Existing workflow-specific approvals and special threads retain their existing paths.

| Check | Independent acceptance before attempt 6 |
|---|---|
| C1 | Antigravity exact evidence and trusted same-turn receipt proof fixtures passed. |
| C2 | Both exact independent-verifier probes passed. All four formerly accepted chat inputs were refused, including the post-replacement case with Leave it saved. The 364-test worker gate passed independently and includes separate direct requests, affirmative buttons and box answers, declined cards, old workflow state and ordinary restart. |
| C3 | Saved-idea history and queued-correction precedence passed. |
| F46 role | The machine-composed lead prompt includes exact-card approval before workflow effects, read-only and stop behavior, Leave it, and the existing workflow approvals. |

### Remediation 6

Attempt 6 checked `e8e6972b85dcd7db6118983dcbe83e588b843876`. Claude passed. GPT confirmed F46 for tracked workflow entry and reproduced an ordinary after-Done stub that bypassed it. The lead approved applying the existing F46 rule to that route. [REMEDIATION-6.md](REMEDIATION-6.md) records the repro and scope.

Ordinary after-Done follow-ups require the exact affirmative card decision before creating a child or adding content to a stub. The same approval can create one linked follow-up and show completion through that card. An unlinked workflow effect cannot settle a regular chat request. The two-part workflow keeps its one follow-up from the locked Deferred list for the current completion. Existing canonical Deferred children count toward that limit, including children from older builds. System and package-owned paths retain their original rules.

```text
$ node --test viewer/test/app-follow-through*.test.js viewer/test/app-hub.test.js viewer/test/app-handoff-restart.test.js viewer/test/protocol-rules.test.js viewer/test/app-packages.test.js
# tests 431
# pass 431
# fail 0
$ node --test --test-name-pattern=R14 viewer/test/app-follow-through-consent.test.js
# tests 5
# pass 5
# fail 0
```

The 431-test integrated run included the actual merged-PR HTTP path, refusal before effects, a valid adds-to input, a decision-linked child and read-only completion evidence. The focused integration run also passed the package coordinator fixture. The machine-composed lead role directs the lead to check PR state and wait for the matching accepted action before a fix, follow-up or stub addition. The picker selected the full suites for the starter.

### Remediation 7

Both verifiers confirmed the original ordinary after-Done chat bypass was fixed on `28e55393413961355c6790f7b62d8302c9ea91f1`. They found existing Done-row and cold-slug Deferred handoffs could be blocked, and an unlinked plan approval still settled a chat request. The lead confirmed compatibility and aligned follow-up guidance in [REMEDIATION-7.md](REMEDIATION-7.md).

The exact saved Done-row press now authorizes one child for its item, including when a lead is replaced. An older visible Done card remains usable. The new binding and consumption state stay private. Legacy matching requires a genuine saved choice and an exact unambiguous item; an older matching child counts as already carried out. Cold-slug Deferred still checks the locked list and reads the plan name without mutating the cache. A chat-started design change, late overlap or fix that missed the merge needs a linked follow-up approval. The approved missed-merge follow-up carries the original fix commits.

```text
$ node --test viewer/test/app-follow-through*.test.js viewer/test/app-hub.test.js viewer/test/app-handoff-restart.test.js viewer/test/app-packages.test.js viewer/test/protocol-rules.test.js
# tests 436
# pass 436
# fail 0
$ node --test --test-name-pattern='R16|missed-merge stub' viewer/test/app-follow-through-consent.test.js viewer/test/app-follow-through-r16-missed.test.js
# tests 4
# pass 4
# fail 0
```

R16's focused integration tests exercise the actual HTTP paths and a real replacement lead. Only that replacement can act on the pending exact Done approval. Reviewers have the explicit `done_row: {card, text}` contract in the composed machine role. The role preserves the approvals for package and independently authorized build handoffs.

### Remediation 8

Independent attempt 8 checked `c65d7bb5e`. Its 757 targeted checks passed. The verifiers found the remaining pre-Done stub and adds-to bypass, replay after migrating an old Done-row child, a blocked merged-PR Check action, related role guidance, and a saved-idea test that still expected actionable restart input. The lead confirmed the required routes and compatibility in [REMEDIATION-8.md](REMEDIATION-8.md).

Regular chat now requires the linked affirmative follow-up before any eligible stub or addition, on either side of Done. The same thread can still hand off a verified build under independent saved approval. The app derives every missing non-merge commit from the verified head and exact merged PR in a local checkout and requires the dependency-first sequence per repository. Older Done-row children with the exact item in their summary count toward replay protection even if they have a descriptive title. A current Check notification can authorize the applicable in-place fix and its exact linked Done, or support a distinct consent for a follow-up after merge. The original Check stays bound through the consent path and stale effects are refused.

| Check | Integrated evidence |
|---|---|
| R18 pre-Done, durable build authority and legacy replay | Real HTTP and real Git commit graphs, with unrelated status chat, incomplete/extra/reordered ranges, missing PR evidence and one authorized child. Includes new persisted approval timing and exact retained notifications on older data. |
| R19 current Check | The worker's 516-test gate passed independently. HTTP fixtures cover open and merged PR, linked newer Done, per-repo head checks, newer Done at each stage and Leave it. |
| R20 saved idea and role | The saved-idea and restart group passed 95 tests. The New thread fixture waits for the possibly delivered input, then checks its exact informational payload and no replay. The machine-composed role checks use the actual composer. |

```text
$ node --test viewer/test/app-follow-through*.test.js viewer/test/app-hub.test.js viewer/test/app-handoff-restart.test.js viewer/test/app-chat.test.js viewer/test/app-packages.test.js viewer/test/app-new-stub.test.js viewer/test/protocol-rules.test.js
# tests 527
# pass 527
# fail 0
```

A remote or incomplete checkout can leave the direct build comparison unproved. The role preserves the commits and asks for a linked follow-up where applicable. Antigravity checks use controlled connector and transcript fixtures.

### Remediation 9

Attempt 9 checked `1863b332b00b21e170a0f94621486c6f6410b6a5`. Both verifiers confirmed the repaired C1–C3 paths, the full missed-merge commit range, and the chat-vs-workflow distinction in the tested build handoff. Independent checks flagged the review split and replacement routes, same-head Check freshness, first Done-row approval, and access to the exact saved build-result ID. [REMEDIATION-9.md](REMEDIATION-9.md) records those probes and the lead's approval.

A split or replacement question binds its displayed child scope and accepts one matching child on the original affirmative choice. A standalone protocol proposal uses its own explicit **Open a follow-up** question. A known legacy choice can reuse exact saved visible details. Older choices with incomplete scope stay recorded and surface the missing details, with the pending work preserved. The lead and card rules route ordinary new ideas and unlinked proposals through their required approval. Independent package, Deferred, Check and verified build actions retain their own authority.

A cosmetic Done leaves Check authority current when the full canonical PR/head set matches. A new Done-row press ignores unrelated child prose; legacy replay consults actual older press evidence first. The normal private verified-build notification carries the saved result-card ID and replacement recovers it from trusted context. Public full/compact, Agents, chat, and older activity projections suppress the private marker, and the regular result card and summary retain their normal behavior. A multi-repo missed-merge child carries the ordered missed commits even when a verified sibling PR remains open.

| Check | Evidence |
|---|---|
| Review question and proposal | Exact current and old-schema accepted option, replacement lead, mismatched scope, unapproved proposal and replay through real HTTP. The known older positive is a stored old-schema fixture with a full visible consequence; the historical vague probe has insufficient scope. |
| Check and Done row | Nine focused HTTP tests after integration, including same-PR cosmetic Done, reordered multi-repo snapshots, actual stale changes, first press after unrelated quotes and legacy replay. |
| Private build result | 328 viewer tests and 17 machine activity tests passed. The normal submission and trusted restart carry the same saved ID and the resulting HTTP handoff succeeds. |
| Other stub producers and role | Audited creation sites and machine-composed instructions. The focused build and protocol group passed 76 tests, including a real Git multi-repo handoff with an open sibling. |

```text
$ node --test viewer/test/app-follow-through*.test.js viewer/test/app-hub.test.js viewer/test/app-handoff-restart.test.js viewer/test/app-chat.test.js viewer/test/app-packages.test.js viewer/test/app-new-stub.test.js viewer/test/app-codex-stop.test.js viewer/test/protocol-rules.test.js
# tests 567
# pass 567
# fail 0
```

### Remediation 10

Attempt 10 checked `a0ff591be206e908147341b6d4a6365454de8ac7` and passed all 797 targeted checks. Independent HTTP and browser probes exposed a proposal approval bypass, missing typed approval for a bound review question, and a UI mismatch when equivalent PR evidence was reordered. The lead approved the three repairs recorded in [REMEDIATION-10.md](REMEDIATION-10.md).

| Check | Evidence |
|---|---|
| Unlinked proposal | 25 focused tests passed. HTTP refuses altered title or summary and unlinked additions before a choice and after decline. Exact review approval and independent saved authorities still work. |
| Typed review approval | Six focused HTTP tests and the 420-test integrated gate passed. The fixtures cover the current proof and one exact child, wrong or absent proof, declines and ambiguous or changed scope, saved consent with a new receipt after replacement, replay and linked completion. |
| Current Check | The Chromium fixture and 67 Node checks passed. The same PR and head evidence in a different order preserves both actions. Changed evidence hides the actions and refuses the old press. An older payload uses the existing composite-head display until it supplies the new field. |
| Composed role and guide | The actual machine composer includes all five visible scope fields, the exact card-box proof and disposition, and linked child creation. Source references were remapped and inspected against the changed code. |

### Verification attempt 11

Candidate `b5fbf8f5708dd84ea84a444e51577c1d40f91aba`. The comparison merge base was
`cee63a8aa6dd8a54e6ae0f47c17f3859c10ece22`. The picker used the previous checked
commit `a0ff591be206e908147341b6d4a6365454de8ac7` and selected only whole suites.

| Starter check | Result |
|---|---|
| Chat, queue, restart and dedicated follow-through fixtures | 385 passed |
| Public transcript and protocol | 116 passed |
| Switch, limit continuation and export | 67 passed |
| Machine submit, Antigravity and structured Codex Stop | 212 passed |
| Send now and Take back browser specs | 24 passed |
| C1–C3 and restart evidence probes | 8 passed |
| Reordered PR Check controls in isolated Chromium | 1 passed |
| Adjacent live restart, project lead, structured Stop, durable input, package, new stub and chat | 287 passed |

All commands exited 0. C1 requires the receiving lead's exact proof after an
unmatched Antigravity check and permits the linked consent card in that turn.
C2 refuses every regular-chat route to the effect while honoring the exact card
decision. C3 keeps settled saved input in history, preserves an uncertain first
input for clarification without replay, and delivers queued corrections first.
The Antigravity checks use controlled connector and transcript fixtures.

Claude Opus 5.5 (verifier 18) and GPT 6.2 Sol (verifier 19) both returned
**PASS**, each reporting no surviving gap at the same clean candidate. Both
independently reproduced the three previous failures on the attempt-10 commit
and reran the Spec commands and adjacent checks. Their isolated HTTP probes
covered exact typed authority, wrong-source and wrong-scope refusal, retraction,
decline, restart, one child, replay, and independent saved workflow continuance.
Real Chromium probes covered equivalent reorder and fresh completion changes to
head, URL and PR membership. The actual machine-composed lead instructions and
full and compact publication boundaries matched the implementation.

The full run below covers the same candidate. The independent and full-run logs
remain in the thread's verification artifacts.

```text
commit b5fbf8f5708dd84ea84a444e51577c1d40f91aba
suite viewer-browser exit 1 seconds 1344
suite viewer-node exit 0 seconds 248
suite machine exit 0 seconds 663
suite test-support exit 0 seconds 82
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 20
suite install exit 0 seconds 50
suite sudo-helper exit 0 seconds 10
suite secret-helper exit 0 seconds 36
```

Eight suites passed. Browser verification passed 2,792 tests and reported 47 skipped.
Four variants of the card rendering fixture failed during setup because it posted
an unapproved follow-up after Done. The exact fixture passed on the comparison
commit. R28 seeds the existing planned follow-up before Done. All four original
render and press variants passed with this repair in isolation.

See [REMEDIATION-11.md](REMEDIATION-11.md) for the full-run failure and retry command.

### Verification attempt 12

Claude Opus 5.5 and GPT 6.2 Sol both returned **PASS** on
`6e38887da10e2a0d3d386291ea64ac1369ebd11b`. They confirmed that the fixture retains
every render and press assertion and that the real hub still refuses an unlinked
stub after Done without saving a child. They rechecked C1–C3 on this commit.
The starter also reran the 804 targeted checks, all four focused fixture
variants, and the full 244-test file selected by the picker. All passed.

| Check Once Built | Result |
|---|---|
| C1 | The unmatched Antigravity submit stays unconfirmed until its own exact receipt, then accepts the linked consent card in the same turn. |
| C2 | Leave it wins across dispatch and restart. Ordinary chat can request confirmation, and only the exact affirmative card choice or classified response authorizes the saved change. |
| C3 | Settled saved ideas remain history. A possibly delivered first message remains informational, and queued corrections precede any recovery. |

Antigravity delivery evidence and the linked turn were verified with connector,
hub and transcript fixtures.

### Full repository verification

The full run covered the exact candidate independently checked above.

```text
commit 6e38887da10e2a0d3d386291ea64ac1369ebd11b
suite viewer-browser exit 0 seconds 1109
suite viewer-node exit 0 seconds 337
suite machine exit 0 seconds 710
suite test-support exit 0 seconds 79
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 15
suite install exit 0 seconds 36
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 34
```

All nine suites exited 0. The full run recorded 2,119 viewer Node passes, 2,796 browser passes and 1,401 machine passes. The runner reported 47 browser skips and two machine skips.

### Verification after merging long-thread chat

Independent verification passed on `3844926d37c54308fe63589e959543be2a813101`. A tracked append fetched 227 new bytes, and a delayed full read could not restore an older transcript generation. The verifier also checked private turns and durable history in the combined chat implementation, plus C1–C3.

The full repository run on that commit passed eight suites. Chromium and Firefox each reported the same three existing `app-accounts.spec.js` failures at lines 747, 755, and 762. The fixtures expect a digit after `about`, and a refill past local midnight includes a weekday before the time. All six failures reproduced on the comparison commit `ae70e4aae9abf3e01c05e15f343a8bb08b30635b`. The browser run recorded 2,819 passes and 47 skips. There were no branch-only failures.
