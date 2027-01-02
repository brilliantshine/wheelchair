---
slug: linear-comment-routing
date: 2027-01-01
implemented-by: Gemini Helium workers and GPT sub-lead integration
verified-by: [GPT, Gemini]
---

# Completion Report — Answer Linear comments through the right lead

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|---|---|---|---|
| Shared resumable workspace issue and comment feed | pre-existing | `viewer/app/linear/changes.js:167`, `viewer/app/linear/changes.js:215` | Linear changes and hub suites |
| Current board links and agent attribution | pre-existing | `viewer/app/linear-board/actions.js:15`, `viewer/app/linear/writes.js:7` | Real hub status producer and guarded write suites |
| Read individual mentions for the selected workspace viewer | this run | `viewer/app/linear/reads.js:8`, `viewer/app/linear/reads.js:127`, `viewer/app/linear/notifications.js:26` | Saved probe, schema, changes, fake and real hub fixtures |
| One read-only feed per active workspace with its own cursor and activation boundary | this run | `viewer/app/linear/index.js:155`, `viewer/app/linear/workspace.js:22`, `viewer/app/linear/notifications.js:271` | Linear changes restart, archived, multi-project, account and connection cases |
| Complete successful page set, overlap, backoff and no stale callbacks | this run | `viewer/app/linear/notifications.js:187`, `viewer/app/linear/notifications.js:237`, `viewer/app/linear/notifications.js:256`, `viewer/app/linear/notifications.js:285` | Linear changes partial, failed and duplicate cursor cases |
| Both feed orders, two successful checks before ordinary offers and late-tag takeover | this run | `viewer/app/linear-comments/index.js:153`, `viewer/app/linear-comments/index.js:273`, `viewer/app/linear-comments/index.js:327`, `viewer/app/linear-comments/index.js:589` | Real hub both orders, late tag, failed cycle and plain text cases |
| Edits supersede old drafts, retained mention ownership, and source deletion | this run | `viewer/app/linear-comments/index.js:338`, `viewer/app/linear-comments/index.js:359`, `viewer/app/linear-comments/guard.js:147` | Real hub edits, deletion, and guarded writes |
| Current link, tracked issue, narrower project scope, then team scope | this run | `viewer/app/linear-comments/scope.js:68` | Real hub scope tests |
| Ties leave the comment in Linear and expose limited Settings notices | this run | `viewer/app/linear-comments/index.js:644`, `viewer/app/linear-comments/notices.js:56`, `viewer/app/linear/index.js:100`, `viewer/pages/project-linear.js:54` | Real hub tie tests and Project Linear browser test |
| Rotating exact-ID checks for notice deletion and Settings revision updates | this run | `viewer/app/linear/reads.js:132`, `viewer/app/linear-comments/notices.js:80`, `viewer/app/linear-comments/notices.js:163` | Real hub body-free reads, multi-source and browser removal cases |
| Ordinary and disabled-project-lead routes require a current link and a live task lead | this run | `viewer/app/linear-comments/index.js:742`, `viewer/app/linear-comments/lifecycle.js:35` | Real hub linked/unlinked cases and actual imported lead |
| Enabled project-lead first start, quiet wake, explicit stop, restart and recovery | this run | `viewer/app/linear-comments/lifecycle.js:69`, `viewer/app/linear-comments/lifecycle.js:87`, `viewer/app/linear-comments/index.js:718` | Real hub lifecycle coverage |
| Workspace-wide source record, opaque revision-specific offers, and durable reply claim | this run | `viewer/app/linear-comments/store.js:81`, `viewer/app/linear-comments/delivery.js:237`, `viewer/app/linear-comments/actions.js:414` | Real hub store failure, claim and restart tests |
| Scoped handoff moves ownership and prevents the former recipient from replying | this run | `viewer/app/linear-comments/actions.js:252`, `viewer/app/linear-comments/delivery.js:37` | Real hub ownership transfer and stale routing tests |
| Exact reserved UUID, same-payload guarded queue admission and settlement | this run | `viewer/app/linear/writes.js:193`, `viewer/app/linear/writes.js:202`, `viewer/app/linear-comments/index.js:471` | Guarded writes and real hub claim recovery |
| Shared guard registered before startup dispatch; exact source, root, owner and workspace | this run | `viewer/app/hub.js:136`, `viewer/app/linear-comments/guard.js:65`, `viewer/app/linear-comments/guard.js:147` | Real hub and guarded write suites |
| Retry reconciliation, token renewal and client-slot fence | this run | `viewer/app/linear/writes.js:342`, `viewer/app/linear/writes.js:397`, `viewer/app/linear/writes.js:419`, `viewer/app/linear-comments/guard.js:177` | Guarded writes lost success, renewal, outage and held-slot cases |
| Handed-off threads lose wake and send authority; imported current links follow normal eligibility | this run | `viewer/app/linear-comments/delivery.js:37`, `viewer/app/linear-comments/scope.js:141`, `viewer/app/linear-comments/guard.js:65` | Real hub handoff fence and app handoff import through machine events |
| Internal private delivery and receipt for both lead roles and connector paths | this run | `viewer/app/linear-comment-delivery.js:179`, `viewer/app/linear-comment-delivery.js:203`, `viewer/app/sessions/deliver.js:324`, `viewer/app/sessions/deliver-enrolled.js:264` | Session history, hub delivery and native relay tests |
| No user consent, public history or handoff export from private comments | this run | `viewer/app/sessions/queue.js:105`, `viewer/app/follow-through-publication.js:108`, `viewer/app/handoff.js:118` | Scoped forged approval, public history and handoff export tests |
| Authenticated read, decline, transfer and reply; role guidance for handling external text | this run | `viewer/app/linear-comment-delivery.js:110`, `viewer/app/linear-comments/actions.js:38`, `protocol/app/lead.md:228`, `protocol/app/project-lead.md:217` | Project lead Linear and native machine relay tests |
| Registered project watcher commits metadata before acknowledging the event | this run | `viewer/app/linear-comments/index.js:107`, `viewer/app/linear-comments/index.js:153`, `viewer/app/linear-comments/store.js:81` | Real watcher replay, failed save and workspace change cases |
| Decline applies to a revision and sent replies stay terminal after an edit | this run | `viewer/app/linear-comments/actions.js:231`, `viewer/app/linear-comments/index.js:153`, `viewer/app/linear-comments/index.js:374` | Real hub revision and single claimant cases |
| Durable outgoing IDs for ordinary and routed comments even after attribution is edited | this run | `viewer/app/linear/writes.js:130`, `viewer/app/linear/writes.js:131`, `viewer/app/linear/writes.js:234`, `viewer/app/linear-comments/index.js:123` | Automatic status producer, actual guarded reply, restart and pruning checks |
| Revalidate offers and claims when a link, lead, project or workspace changes | this run | `viewer/app/linear-comments/index.js:408`, `viewer/app/linear-comments/index.js:471`, `viewer/app/linear-comments/index.js:764` | Real hub replacement, disabled board, account switch and stale-call tests |
| Guide coverage and source reference upkeep | this run | [Linear guide](../../guide/linear.md#who-receives-linear-comments), [project lead guide](../../guide/assistant-and-project-lead.md#how-does-a-project-lead-receive-linear-mentions), [guide index](../../guide/README.md) | Source reference remap and source checks |

## Deviations from plan

None in integrated behavior. The saved read-only workspace probe supplies live mention evidence. This build used that evidence, the published GraphQL schema, and isolated fake Linear fixtures.

## Routers

`viewer/AGENTS.md` identifies workspace notifications, routing, guarded replies and private delivery. `machine/AGENTS.md` identifies the Linear comment relay and scoped native request mapping.

## Validation evidence

### Check Once Built

| Row | Evidence |
|---|---|
| 1 | The saved probe's UI-authored tag yielded an individual `IssueNotification` with type `issueCommentMention`, category `mentions`, and the matching source comment, issue, and alternate workspace viewer. The built real hub test at `viewer/test/linear-hub.test.js:472` exercises both feed orders using that scrubbed signal. The test at line 565 checks the wrong recipient and wrong issue, and line 472 checks plain @ text follows the ordinary route. `viewer/test/linear-comment-authority.test.js:204` checks two simultaneously selected workspaces with distinct viewers and the same source ID, both event orders, and typed and wrong-viewer tags. The [published Linear SDK schema](https://github.com/linear/linear/blob/master/packages/sdk/src/schema.graphql) confirms the query fragment and filter fields. |
| 2 | `viewer/test/linear-hub.test.js:565` checks comment-first, read and archived mentions, incomplete polling, a late verified tag, an edited draft and deletion. `viewer/test/linear-hub.test.js:840` checks a held client-slot fence. The shared guarded-write suite verifies reconciliation and refusal with no second outgoing ID. `viewer/test/linear-comment-authority.test.js:34` checks a handoff during the final source read, line 69 checks cursor recovery after a failed save, line 167 checks atomic late-mention takeover before dispatch, and line 260 verifies a lost successful write settles once after restart. |

### Focused checks

```text
npm --prefix viewer test -- test/linear-changes.test.js test/linear-hub.test.js test/linear-client.test.js test/linear-fake.test.js test/linear-writes.test.js test/linear-guarded-writes.test.js test/project-lead-linear.test.js test/app-hub-delivery.test.js test/app-session-history.test.js test/app-handoff.test.js test/app-handoff-import.test.js
# tests 490
# pass 490
# fail 0

npm --prefix viewer run test:browser -- test/project-linear.spec.js
52 passed (1.7m)

node --test machine/test/native-project-lead-linear.test.js
# tests 5
# pass 5
# fail 0

node test-support/code-checks.js
code checks: passed
warning: skipped pyflakes: pyflakes is not installed
```

### Full run and later checks

Both independent verifiers passed `287392f6b525c6bb57452804e9292f366512ac0c` in round 7. Both Check Once Built rows passed against the saved probe and isolated fixtures. The final focused results include 52 Project Linear browser tests, 13 comment authority tests, and 32 picker tests. The verifiers also checked both private delivery roles and connector paths, public history and export, the scoped native relay, and guarded write reconciliation.

The complete retry passed using two Node workers and two browser workers. The original run's Firefox scroll assertion matched the comparison commit's exact failure and also passed in the final full run. Code checks passed with the existing optional `pyflakes` skip. No live Linear requests, postings, sign-ins or credential-store reads were used.

```text
commit 287392f6b525c6bb57452804e9292f366512ac0c
suite viewer-browser exit 0 seconds 274
suite viewer-node exit 0 seconds 20
suite machine exit 0 seconds 49
suite test-support exit 0 seconds 88
suite sensitivity exit 0 seconds 1
suite codex exit 0 seconds 0
suite install exit 0 seconds 0
suite sudo-helper exit 0 seconds 1
suite secret-helper exit 0 seconds 0
suite code-checks exit 0 seconds 38
```

## Known gaps / residual risks

The approved Linear timing risk remains. Linear can omit a notification or publish it after a reply posts. The posted reply retains the only reply slot.

## Remediation rounds

### Remediation 1

The first integrated revision, `d553ba24bfbc1c0035feff6034d616f8e73d15e3`, passed one independent verification and failed the other. [Remediation 1](REMEDIATION-1.md) preserves the findings. The repairs save mention receipt and ownership together, capture authority before source and parent reads, protect a live claim through queue admission, and recheck unique board ownership before delivery, action, or send. They also apply project-lead restart holds before offers, generate references accepted by both entry points, and hide scoped tool inputs and outputs from public tool history. The focused rerun included 500 viewer tests, 52 browser tests, and 10 machine tests. Code checks passed with the existing optional `pyflakes` skip.

### Remediation 2

The second candidate `03434d6a013bd1b09aa32323036f6e82f54b2651` still offered an old comment replayed from the initial cursor overlap. [Remediation 2](REMEDIATION-2.md) preserves the reproduction. The routing watcher opts into a persisted activation boundary at `viewer/app/linear/changes.js:108`; other watchers keep the shared overlap behavior. The verifier's original reproduction passed with the repair. `viewer/test/linear-comment-authority.test.js:301` restarts the hub between activation and collection, verifies the historical comment stays in Linear, and checks that the fresh comment still routes. The shared changes, hub, authority and project-lead suite run passed 137 tests.

### Remediation 3

Verification of `23f3ff6d740d076e3d64c6b7cb902ae5f0de4a65` confirmed the initial history filter. It found that a restart before the first cursor position could miss a post-activation comment outside the regular overlap. [Remediation 3](REMEDIATION-3.md) preserves the reproduction. The first complete collection now reads back to the persisted activation boundary and commits completion with the queued changes. Existing shared watchers receive their usual overlap. The original historical and delayed-first-position reproductions passed. The regression at `viewer/test/linear-comment-authority.test.js:342` exercises failed collection, retry, early and late comments, and the unchanged generic watcher window. The changes, authority, hub and project-lead focused run passed 138 tests.

### Remediation 4

On `b6338e52c8626338e40bec7d61a4519c9a3cfa48`, the prior regressions passed. The picker found two fixtures that predated the notification reader and comment watcher. Another isolated reproduction showed that failure of the wider startup query stalled an ordinary watcher. [Remediation 4](REMEDIATION-4.md) preserves the findings. The standard overlap now runs if the wider request fails, catch-up remains pending, and its watcher receives its outstanding rows after recovery. The workflow fixtures now verify notification cleanup at sign-out and separate unregister calls for both watcher names when turning the board off. The delayed-start and overlap-outage reproductions passed. The board sync, workspace, authority and shared changes focused run passed 122 tests.

### Remediation 5

Verification of `c6e89938f15bdaa8d79619719c67a67f71fa4069` confirmed the earlier repairs and all picker commands. It found that a stale link could authorize a later round while the board still showed the old issue. [Remediation 5](REMEDIATION-5.md) preserves the isolated reproduction. Current-link selection and the delivery, action, handoff, and dispatch checks now compare the link's round with the thread's current round using the board's round-one default. The original reproduction passed. `viewer/test/linear-comment-authority.test.js:403` also verifies that advancing a round invalidates a scoped read and a queued reply, and confirms that a current new-round link still routes. The authority, hub, project lead, and handoff-import suites passed 130 tests.

### Remediation 6

Both verifiers passed `0e4eff7a1427355b5e14d1488468a29e00de8cae`. The first full run caught stale expected tool inventory and picker mappings. [Remediation 6](REMEDIATION-6.md) records the exact run and additional diagnostics. Commit `558fc68a5` adds the scoped Linear comment tool to the existing lead inventory fixture, flattens the test picker alternatives, and maps the real hub direct reader at both sessions entries. The native inventory test, all 32 picker tests, and code checks passed with the fixes. The application implementation is unchanged from the two-verifier revision.

## Verification after merging main

Merged main at `9428c4c478b01fabdf8a5b03bd2c69e16782001b` after the navigation and Linear reassignment handoff changes landed. Both workspace feeds and both shared write paths are preserved. A queued private comment notice does not prevent an authorized handoff. Existing blockers for user input still apply.

The independent verifier passed the merged commit, including 618 focused viewer tests, 52 Project Settings browser tests, 32 test-picker tests, the focused native tests and code checks. The first full attempt hit the viewer Node suite watchdog. The isolated Node retry passed the remaining files on the same commit. A complete cached full-run retry then exited successfully for all ten suites.

```text
commit 3216c9b43ab781ab5b40727fae4073ed65b5a4a5
suite viewer-browser exit 0 seconds 1
suite viewer-node exit 0 seconds 20
suite machine exit 0 seconds 0
suite test-support exit 0 seconds 81
suite sensitivity exit 0 seconds 0
suite codex exit 0 seconds 1
suite install exit 0 seconds 0
suite sudo-helper exit 0 seconds 0
suite secret-helper exit 0 seconds 0
suite code-checks exit 0 seconds 35
```
