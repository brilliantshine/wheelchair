# Map: comparison repair worker admission

> Terminal-free launch, tools and access paths were rechecked at worktree `67e9d155ef18c1473734953baa72fa16e867e0b7`; see [terminal-free-gaps MAP](../plans/terminal-free-gaps/MAP.md). This is a focused recheck, not a refresh of the other historical claims below.


Checked against: `817b2a06172ddcd3dc5cc12c97fcacbe142345cd` (origin/main).
Files covered: `protocol/app/sub-lead.md`, `viewer/app/sessions.js`, `viewer/app/comparison-workflow.js`, `viewer/app/comparison-results.js`, `viewer/app/card.js`, `viewer/app/cards.js`, `viewer/test/app-comparison-workflow.test.js`, `viewer/test/app-comparison-launch-integration.test.js`.

## Flow

```text
accepted build -> bound sub-lead -> build task progress -> worker launch and report binding
                                            |
                                  verification progress replaces pin
                                            |
                          remediation worker -> task lookup fails -> 409
```

A comparison build is bound to the current run and approval; a replacement sub-lead inherits the prior build only when a confirmed launch or worktree proves it, and child starts require a live sub-lead with that exact binding (`viewer/app/sessions.js:923`, `:930`, `:430`). The task table is committed and drives build progress; after `verifying`, dispatch and acceptance repost verify progress instead (`protocol/app/sub-lead.md:180`). Verify progress forbids `tasks`, and a later build progress post cannot replace a verify pin (`viewer/app/card.js:402`, `viewer/app/cards.js:321`).

Comparison binding requires the requested ID in the pinned task list with status `pending` or `in_progress`, plus an active task matching ID, starter and run (`viewer/app/comparison-workflow.js:25`). The latter is constructed from the request, caller and current run, with a new acceptance UUID or the existing session's UUID; it is not an independent persisted task-status record (`viewer/app/sessions.js:862`). Consequently normal verification remediation has no task row at that lookup and returns `worker task is not active`, even when PLAN has a pending authorized task. Simply accepting any requested ID would remove the current stale, done, blocked and unrelated-task gate (`viewer/app/comparison-workflow.js:38`).

Launch identity is scoped to starter and attempt. Exact replay retains the reservation; a changed request or comparison plan conflicts, an unanswered start is resumed, and an ambiguous ended legacy attempt is rejected (`viewer/app/sessions.js:3416`). A new replacement worker uses the same task ID, a new attempt and `--replaces` the dead session to retain its checkout; never replace a live worker (`protocol/app/sub-lead.md:180`, `:195`). Binding happens before the reservation is saved and sent to the machine; failure removes a newly inserted session (`viewer/app/sessions.js:1041`, `:1069`). Replacement sub-lead report capture is a separate exact same-run, machine and predecessor proof with retained ended reporter identities (`viewer/app/sessions.js:1044`, `viewer/app/comparison-workflow.js:52`).

A worker's comparison result is bound to run, approval, reporter, attempt, starter, task, acceptance ID and machine-checked revision; reservation requires a done result for that task and exact commit and report path. Sharing resolves the persisted result against its session and accepted result card (`viewer/app/comparison-results.js:15`, `:35`, `:62`). This provenance must survive any change to task admission.

The isolated integration fixture starts from approval, launches the sub-lead, posts actual task progress and exercises HTTP launches, lost-response replay, replacement, and unknown-task rejection (`viewer/test/app-comparison-launch-integration.test.js:27`, `:53`). Run `npm --prefix viewer test -- test/app-comparison-launch-integration.test.js` for the best end-to-end regression entry point; the smaller direct binding and predecessor tests are in `viewer/test/app-comparison-workflow.test.js:67`.

Not checked: other providers' live services, every task persistence source, UI rendering, and verifier report recovery.
