# T3b report — incomplete

`viewer/app/project-lead.js`: use literal `<root>` in the prompt, treat a missing stub snapshot as ineligible, and save `stop_pending` only when it was set.

`viewer/test/project-lead.test.js`: add immediate delivery, stopped and busy question guards, feedback-loop, missing stub and synchronous restart failure tests; extend silent wake tests through delivery and chat rendering.

`viewer/test/app-new-stub.test.js`: add explicit named-group and verified attachment-only upload tests. `viewer/test/app-chat.test.js`: add a transcript/queue visibility test.

## Numbered mapping

1. Covered by `idle auto-group submits the hidden prompt immediately without saved content`.
2. **Not covered**: both HTTP endpoints still need held-startup tests with the actual hub's `whenIdle`.
3. Covered by `a stopped project lead with an unanswered question is not restarted`.
4. Covered by `busy lead drops auto-group work when a question opens before turn end`.
5. Covered by extended `silent restart transfers user messages once and preserves non-system questions`.
6. Covered by extended `silent restart defers the divider until the next user message`.
7. Covered by `attachment-only saved idea exposes verified upload to the project lead and groups once`.
8. Covered by `explicit named group does not start auto-grouping` and `save-idea does not feed auto-group back to the live project lead`.
9. **Partial**: synchronous restart cleanup covered; stub creation/finalization failure behavior and waiting-then-failed start followed by restart remain untested.
10. **Partial**: the new transcript test checks three labels with the same constructed state; it does not exercise actual live, first-start, and silent-restart lifecycles.

The first combined validation was run before all requested cases were written, contrary to the brief. It failed because the new immediate-delivery test expected the `auto_group` flag in the sent history, where it is not retained; the assertion now checks the enqueue arguments. The second run passed, but the missing coverage above means the task is not complete.

## Choices

- `viewer/test/project-lead.test.js`: intercepted `hub.enqueue` to check the auto-group tag before immediate delivery.
- `viewer/test/project-lead.test.js`: added a deleted-stub regression test for the 404 fix.
- `viewer/test/app-chat.test.js`: used constructed transcript and queue fixtures for an initial visibility check; actual lifecycle coverage remains outstanding.
- `viewer/test/app-new-stub.test.js`: used the existing fake machine and its verified upload endpoint for attachment coverage.

## Validation

Command: `node --test viewer/test/project-lead.test.js viewer/test/app-new-stub.test.js viewer/test/app-chat.test.js`

First run: exit 1.

```text
TAP version 13
# Subtest: renders Antigravity fixture turns, tools, timestamps and report
ok 1 - renders Antigravity fixture turns, tools, timestamps and report
  ---
  duration_ms: 4.24867
  type: 'test'
  ...
# Subtest: renders the single-turn Antigravity fixture
ok 2 - renders the single-turn Antigravity fixture
  ---
  duration_ms: 0.57385
  type: 'test'
  ...
# Subtest: skips unknown Antigravity rows and folds queued tool results in order
ok 3 - skips unknown Antigravity rows and folds queued tool results in order
  ---
  duration_ms: 0.63648
  type: 'test'
  ...
# Subtest: reports unreadable nonempty Antigravity transcripts
ok 4 - reports unreadable nonempty Antigravity transcripts
  ---
  duration_ms: 0.493796
  type: 'test'
  ...
# Subtest: renders a Claude human turn after unwrapping pasted content
ok 5 - renders a Claude human turn after unwrapping pasted content
  ---
  duration_ms: 1.149632
  type: 'test'
  ...
# Subtest: renders a Claude message sent mid-turn as a the user bubble, and skips task notices
ok 6 - renders a Claude message sent mid-turn as a the user bubble, and skips task notices
  ---
  duration_ms: 0.442378
  type: 'test'
  ...
# Subtest: hides a Claude role turn and its reply
ok 7 - hides a Claude role turn and its reply
  ---
  duration_ms: 0.199682
  type: 'test'
  ...
# Subtest: replaces a stub context marker and keeps its lead reply
ok 8 - replaces a stub context marker and keeps its lead reply
  ---
  duration_ms: 0.263104
  type: 'test'
  ...
# Subtest: hides a switch marker with no line of its own and keeps the reply
ok 9 - hides a switch marker with no line of its own and keeps the reply
  ---
  duration_ms: 0.375419
  type: 'test'
  ...
# Subtest: replaces a restart context marker and keeps its lead reply
ok 10 - replaces a restart context marker and keeps its lead reply
  ---
  duration_ms: 0.752221
  type: 'test'
  ...
# Subtest: renders a card press as a short the user bubble
ok 11 - renders a card press as a short the user bubble
  ---
  duration_ms: 0.522831
  type: 'test'
  ...
# Subtest: collapses a Claude tool call to one chat item
ok 12 - collapses a Claude tool call to one chat item
  ---
  duration_ms: 0.284435
  type: 'test'
  ...
# Subtest: ignores Codex injected entries before turn_context
ok 13 - ignores Codex injected entries before turn_context
  ---
  duration_ms: 0.953988
  type: 'test'
  ...
# Subtest: does not let Codex task_started open a human turn before turn_context
ok 14 - does not let Codex task_started open a human turn before turn_context
  ---
  duration_ms: 0.19839
  type: 'test'
  ...
# Subtest: requires a fresh Codex turn_context for each turn
ok 15 - requires a fresh Codex turn_context for each turn
  ---
  duration_ms: 0.259998
  type: 'test'
  ...
# Subtest: collapses a Codex function call to one chat item
ok 16 - collapses a Codex function call to one chat item
  ---
  duration_ms: 0.190656
  type: 'test'
  ...
# Subtest: uses each transcript line timestamp for chat items
ok 17 - uses each transcript line timestamp for chat items
  ---
  duration_ms: 0.203871
  type: 'test'
  ...
# Subtest: a line without a timestamp takes the previous one, and Claude echoes are not repeated
ok 18 - a line without a timestamp takes the previous one, and Claude echoes are not repeated
  ---
  duration_ms: 0.185325
  type: 'test'
  ...
# Subtest: folds a Claude tool result into its call, cut at 2000 characters
ok 19 - folds a Claude tool result into its call, cut at 2000 characters
  ---
  duration_ms: 0.498265
  type: 'test'
  ...
# Subtest: folds a Codex function_call_output into its call
ok 20 - folds a Codex function_call_output into its call
  ---
  duration_ms: 0.209001
  type: 'test'
  ...
# Subtest: GET /threads/:id/graph reads an archived thread graph from its branch, and nothing else
ok 21 - GET /threads/:id/graph reads an archived thread graph from its branch, and nothing else
  ---
  duration_ms: 650.419939
  type: 'test'
  ...
# Subtest: a failed transcript read keeps the last copy for the chat, not for a report
ok 22 - a failed transcript read keeps the last copy for the chat, not for a report
  ---
  duration_ms: 1.584226
  type: 'test'
  ...
# Subtest: stamped chat polls share parsed items and invalidate them when parser context changes
ok 23 - stamped chat polls share parsed items and invalidate them when parser context changes
  ---
  duration_ms: 6.019503
  type: 'test'
  ...
# Subtest: old machines, missing entries, empty replies and failures follow transcript fallback rules
ok 24 - old machines, missing entries, empty replies and failures follow transcript fallback rules
  ---
  duration_ms: 1.393851
  type: 'test'
  ...
# Subtest: idle transcript pruning protects queued and active chat operations
ok 25 - idle transcript pruning protects queued and active chat operations
  ---
  duration_ms: 1.199779
  type: 'test'
  ...
# Subtest: peer_log becomes folded peer items interleaved by time, without message text
ok 26 - peer_log becomes folded peer items interleaved by time, without message text
  ---
  duration_ms: 5.845019
  type: 'test'
  ...
# Subtest: queued leaves out held peer messages for a stopped lead
ok 27 - queued leaves out held peer messages for a stopped lead
  ---
  duration_ms: 5.734648
  type: 'test'
  ...
# Subtest: queued leaves out messages waiting for other agents in the thread
ok 28 - queued leaves out messages waiting for other agents in the thread
  ---
  duration_ms: 3.222725
  type: 'test'
  ...
# Subtest: stub markers distinguish a parent from a saved idea
ok 29 - stub markers distinguish a parent from a saved idea
  ---
  duration_ms: 0.460593
  type: 'test'
  ...
# Subtest: omits silent Antigravity compaction turns
ok 30 - omits silent Antigravity compaction turns
  ---
  duration_ms: 0.391911
  type: 'test'
  ...
# Subtest: chat exposes board placement and tolerates a deleted project
ok 31 - chat exposes board placement and tolerates a deleted project
  ---
  duration_ms: 610.381655
  type: 'test'
  ...
# Subtest: saved idea creation validates message and file count
ok 32 - saved idea creation validates message and file count
  ---
  duration_ms: 230.31916
  type: 'test'
  ...
# Subtest: saving an idea persists its fields without starting a machine session
ok 33 - saving an idea persists its fields without starting a machine session
  ---
  duration_ms: 247.89264
  type: 'test'
  ...
# Subtest: files-only saved idea uses its file name as title
ok 34 - files-only saved idea uses its file name as title
  ---
  duration_ms: 176.171964
  type: 'test'
  ...
# Subtest: unopened saved ideas accept uploads; archived ones refuse them
ok 35 - unopened saved ideas accept uploads; archived ones refuse them
  ---
  duration_ms: 237.473708
  type: 'test'
  ...
# Subtest: an opened saved idea with a dead lead refuses uploads
ok 36 - an opened saved idea with a dead lead refuses uploads
  ---
  duration_ms: 547.780302
  type: 'test'
  ...
# Subtest: stub attachments append to text and only done clears saving_files
ok 37 - stub attachments append to text and only done clears saving_files
  ---
  duration_ms: 129.505811
  type: 'test'
  ...
# Subtest: stub attachments append to empty context and after an addition
ok 38 - stub attachments append to empty context and after an addition
  ---
  duration_ms: 283.068557
  type: 'test'
  ...
# Subtest: stub attachments reject invalid bodies and threads that are not unopened stubs
ok 39 - stub attachments reject invalid bodies and threads that are not unopened stubs
  ---
  duration_ms: 553.663213
  type: 'test'
  ...
# Subtest: opening a saved idea sends its exact context and clears saving_files
ok 40 - opening a saved idea sends its exact context and clears saving_files
  ---
  duration_ms: 430.213935
  type: 'test'
  ...
# Subtest: restart context preserves a saved idea summary
ok 41 - restart context preserves a saved idea summary
  ---
  duration_ms: 422.496309
  type: 'test'
  ...
# Subtest: session leads offers a saved idea for additions
ok 42 - session leads offers a saved idea for additions
  ---
  duration_ms: 264.858335
  type: 'test'
  ...
# Subtest: saved idea placement survives opening and auto ideas stay eligible
ok 43 - saved idea placement survives opening and auto ideas stay eligible
  ---
  duration_ms: 386.852064
  type: 'test'
  ...
# Subtest: agent stub groups are validated and suggested without pinning
ok 44 - agent stub groups are validated and suggested without pinning
  ---
  duration_ms: 400.39371
  type: 'test'
  ...
# Subtest: file finalization schedules grouping once, while no-file saves schedule immediately
ok 45 - file finalization schedules grouping once, while no-file saves schedule immediately
  ---
  duration_ms: 635.784926
  type: 'test'
  ...
# Subtest: concurrent opens share a record across the hub alias and hostname, with separate projects on a second machine
ok 46 - concurrent opens share a record across the hub alias and hostname, with separate projects on a second machine
  ---
  duration_ms: 379.479489
  type: 'test'
  ...
# Subtest: project status is read-only and requires a non-archived ordinary thread in the project
ok 47 - project status is read-only and requires a non-archived ordinary thread in the project
  ---
  duration_ms: 479.070163
  type: 'test'
  ...
# Subtest: project lead start forces the sandbox and includes only the project role layers
ok 48 - project lead start forces the sandbox and includes only the project role layers
  ---
  duration_ms: 594.019376
  type: 'test'
  ...
# Subtest: off stops sessions, hides records, and guards direct thread routes
ok 49 - off stops sessions, hides records, and guards direct thread routes
  ---
  duration_ms: 725.946907
  type: 'test'
  ...
# Subtest: project lead sessions cannot use the machine session relay or receive cross-thread cards
ok 50 - project lead sessions cannot use the machine session relay or receive cross-thread cards
  ---
  duration_ms: 339.863165
  type: 'test'
  ...
# Subtest: features and peer discovery exclude project leads but Needs you keeps their open questions
ok 51 - features and peer discovery exclude project leads but Needs you keeps their open questions
  ---
  duration_ms: 353.301733
  type: 'test'
  ...
# Subtest: restart drops old card messages and renders the project lead fresh-context line
ok 52 - restart drops old card messages and renders the project lead fresh-context line
  ---
  duration_ms: 406.305948
  type: 'test'
  ...
# Subtest: auto-merge ignores an otherwise eligible project lead record
ok 53 - auto-merge ignores an otherwise eligible project lead record
  ---
  duration_ms: 9.506314
  type: 'test'
  ...
# Subtest: the merged-PR poller calls GitHub only for ordinary threads
ok 54 - the merged-PR poller calls GitHub only for ordinary threads
  ---
  duration_ms: 19.214604
  type: 'test'
  ...
# Subtest: account switching keeps the project lead identity
ok 55 - account switching keeps the project lead identity
  ---
  duration_ms: 34.664267
  type: 'test'
  ...
# Subtest: opening a project lead starts it only on the first message
ok 56 - opening a project lead starts it only on the first message
  ---
  duration_ms: 371.250301
  type: 'test'
  ...
# Subtest: failed starts retain queued messages in order and a later start carries them
ok 57 - failed starts retain queued messages in order and a later start carries them
  ---
  duration_ms: 1059.364671
  type: 'test'
  ...
# Subtest: concurrent first sends start only one lead and preserve order
ok 58 - concurrent first sends start only one lead and preserve order
  ---
  duration_ms: 453.46801
  type: 'test'
  ...
# Subtest: a dead lead restarts on a message and turn ends deliver queued messages
ok 59 - a dead lead restarts on a message and turn ends deliver queued messages
  ---
  duration_ms: 443.873336
  type: 'test'
  ...
# Subtest: off refuses messages and failed stops retry on machine contact only while off
ok 60 - off refuses messages and failed stops retry on machine contact only while off
  ---
  duration_ms: 1171.644006
  type: 'test'
  ...
# Subtest: ordinary threads still reject messages without a live lead
ok 61 - ordinary threads still reject messages without a live lead
  ---
  duration_ms: 147.760527
  type: 'test'
  ...
# Subtest: project lead actions enforce project scope and redact cross-project content
ok 62 - project lead actions enforce project scope and redact cross-project content
  ---
  duration_ms: 88.618953
  type: 'test'
  ...
# Subtest: project lead CLI sends files and retries reads only
ok 63 - project lead CLI sends files and retries reads only
  ---
  duration_ms: 1224.160745
  type: 'test'
  ...
# Subtest: refresh waits for a slow machine
ok 64 - refresh waits for a slow machine
  ---
  duration_ms: 6118.921196
  type: 'test'
  ...
# Subtest: outside titles do not erase local question text
ok 65 - outside titles do not erase local question text
  ---
  duration_ms: 25.074282
  type: 'test'
  ...
# Subtest: outside pull request URLs are removed from recent chat
ok 66 - outside pull request URLs are removed from recent chat
  ---
  duration_ms: 17.153335
  type: 'test'
  ...
# Subtest: outside PR URLs match whole URLs without hiding local PR prefixes
ok 67 - outside PR URLs match whole URLs without hiding local PR prefixes
  ---
  duration_ms: 15.751479
  type: 'test'
  ...
# Subtest: outside object target PR URLs are removed from thread details
ok 68 - outside object target PR URLs are removed from thread details
  ---
  duration_ms: 10.925173
  type: 'test'
  ...
# Subtest: the same path on another registered machine is outside the project
ok 69 - the same path on another registered machine is outside the project
  ---
  duration_ms: 16.425642
  type: 'test'
  ...
# Subtest: another project lead is refused as a target of every targeted action
ok 70 - another project lead is refused as a target of every targeted action
  ---
  duration_ms: 11.81662
  type: 'test'
  ...
# Subtest: closed reach and permit cards are absent from waiting and cards
ok 71 - closed reach and permit cards are absent from waiting and cards
  ---
  duration_ms: 13.655133
  type: 'test'
  ...
# Subtest: cross-thread messages and recent chat omit other project identifiers but keep titles
ok 72 - cross-thread messages and recent chat omit other project identifiers but keep titles
  ---
  duration_ms: 13.594246
  type: 'test'
  ...
# Subtest: short other-project titles do not redact same-project text
ok 73 - short other-project titles do not redact same-project text
  ---
  duration_ms: 14.560818
  type: 'test'
  ...
# Subtest: same-project text mentioning its project path remains in recent chat
ok 74 - same-project text mentioning its project path remains in recent chat
  ---
  duration_ms: 10.550565
  type: 'test'
  ...
# Subtest: every project lead action is refused when the setting is off
ok 75 - every project lead action is refused when the setting is off
  ---
  duration_ms: 17.873125
  type: 'test'
  ...
# Subtest: project lead CLI retries thread reads and does not retry writes
ok 76 - project lead CLI retries thread reads and does not retry writes
  ---
  duration_ms: 2226.034601
  type: 'test'
  ...
# Subtest: board actions isolate names, items, groups and moves
ok 77 - board actions isolate names, items, groups and moves
  ---
  duration_ms: 26.101991
  type: 'test'
  ...
# Subtest: save-idea validates before saving and reports placement failures
ok 78 - save-idea validates before saving and reports placement failures
  ---
  duration_ms: 32.876961
  type: 'test'
  ...
# Subtest: new board actions require an enabled live project lead
ok 79 - new board actions require an enabled live project lead
  ---
  duration_ms: 34.319766
  type: 'test'
  ...
# Subtest: project lead start places its new thread in up_next
ok 80 - project lead start places its new thread in up_next
  ---
  duration_ms: 203.924515
  type: 'test'
  ...
# Subtest: project status accepts machine and project query params
ok 81 - project status accepts machine and project query params
  ---
  duration_ms: 228.688914
  type: 'test'
  ...
# Subtest: auto-group guards decisions and sends only the stub identifier to a live lead
ok 82 - auto-group guards decisions and sends only the stub identifier to a live lead
  ---
  duration_ms: 25.844237
  type: 'test'
  ...
# Subtest: delivery drops blocked auto-group work and keeps the following user message
ok 83 - delivery drops blocked auto-group work and keeps the following user message
  ---
  duration_ms: 8.618663
  type: 'test'
  ...
# Subtest: send now submits a queued restart divider before the resumed user message
ok 84 - send now submits a queued restart divider before the resumed user message
  ---
  duration_ms: 7.05675
  type: 'test'
  ...
# Subtest: auto-group eligibility and pending decision cover stopped and live leads
ok 85 - auto-group eligibility and pending decision cover stopped and live leads
  ---
  duration_ms: 41.031034
  type: 'test'
  ...
# Subtest: background auto-group tracking waits for the request to finish
ok 86 - background auto-group tracking waits for the request to finish
  ---
  duration_ms: 9.244042
  type: 'test'
  ...
# Subtest: silent restart transfers user messages once and preserves non-system questions
ok 87 - silent restart transfers user messages once and preserves non-system questions
  ---
  duration_ms: 453.293643
  type: 'test'
  ...
# Subtest: silent restart defers the divider until the next user message
ok 88 - silent restart defers the divider until the next user message
  ---
  duration_ms: 516.641413
  type: 'test'
  ...
# Subtest: auto-group starts a new project lead and silently restarts a stopped lead
ok 89 - auto-group starts a new project lead and silently restarts a stopped lead
  ---
  duration_ms: 787.376167
  type: 'test'
  ...
# Subtest: idle auto-group submits the hidden prompt immediately without saved content
not ok 90 - idle auto-group submits the hidden prompt immediately without saved content
  ---
  duration_ms: 18.17887
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-87b18e8ba780-w5/viewer/test/project-lead.test.js:846:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:
    + actual - expected
    
    + undefined
    - true
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: true
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-87b18e8ba780-w5/viewer/test/project-lead.test.js:860:10)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# Subtest: a stopped project lead with an unanswered question is not restarted
ok 91 - a stopped project lead with an unanswered question is not restarted
  ---
  duration_ms: 15.987982
  type: 'test'
  ...
# Subtest: busy lead drops auto-group work when a question opens before turn end
ok 92 - busy lead drops auto-group work when a question opens before turn end
  ---
  duration_ms: 40.390277
  type: 'test'
  ...
# Subtest: save-idea does not feed auto-group back to the live project lead
ok 93 - save-idea does not feed auto-group back to the live project lead
  ---
  duration_ms: 15.902469
  type: 'test'
  ...
# Subtest: auto-group handles a stub deleted after initial eligibility
ok 94 - auto-group handles a stub deleted after initial eligibility
  ---
  duration_ms: 15.580642
  type: 'test'
  ...
1..94
# tests 94
# suites 0
# pass 93
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 19577.002512
```

Second run: exit 0.

```text
TAP version 13
# Subtest: renders Antigravity fixture turns, tools, timestamps and report
ok 1 - renders Antigravity fixture turns, tools, timestamps and report
  ---
  duration_ms: 5.184212
  type: 'test'
  ...
# Subtest: renders the single-turn Antigravity fixture
ok 2 - renders the single-turn Antigravity fixture
  ---
  duration_ms: 0.65247
  type: 'test'
  ...
# Subtest: skips unknown Antigravity rows and folds queued tool results in order
ok 3 - skips unknown Antigravity rows and folds queued tool results in order
  ---
  duration_ms: 0.993012
  type: 'test'
  ...
# Subtest: reports unreadable nonempty Antigravity transcripts
ok 4 - reports unreadable nonempty Antigravity transcripts
  ---
  duration_ms: 0.643453
  type: 'test'
  ...
# Subtest: renders a Claude human turn after unwrapping pasted content
ok 5 - renders a Claude human turn after unwrapping pasted content
  ---
  duration_ms: 1.615475
  type: 'test'
  ...
# Subtest: renders a Claude message sent mid-turn as a the user bubble, and skips task notices
ok 6 - renders a Claude message sent mid-turn as a the user bubble, and skips task notices
  ---
  duration_ms: 0.465692
  type: 'test'
  ...
# Subtest: hides a Claude role turn and its reply
ok 7 - hides a Claude role turn and its reply
  ---
  duration_ms: 0.215623
  type: 'test'
  ...
# Subtest: replaces a stub context marker and keeps its lead reply
ok 8 - replaces a stub context marker and keeps its lead reply
  ---
  duration_ms: 0.374107
  type: 'test'
  ...
# Subtest: hides a switch marker with no line of its own and keeps the reply
ok 9 - hides a switch marker with no line of its own and keeps the reply
  ---
  duration_ms: 0.515607
  type: 'test'
  ...
# Subtest: replaces a restart context marker and keeps its lead reply
ok 10 - replaces a restart context marker and keeps its lead reply
  ---
  duration_ms: 0.790985
  type: 'test'
  ...
# Subtest: renders a card press as a short the user bubble
ok 11 - renders a card press as a short the user bubble
  ---
  duration_ms: 0.534374
  type: 'test'
  ...
# Subtest: collapses a Claude tool call to one chat item
ok 12 - collapses a Claude tool call to one chat item
  ---
  duration_ms: 0.338368
  type: 'test'
  ...
# Subtest: ignores Codex injected entries before turn_context
ok 13 - ignores Codex injected entries before turn_context
  ---
  duration_ms: 1.045714
  type: 'test'
  ...
# Subtest: does not let Codex task_started open a human turn before turn_context
ok 14 - does not let Codex task_started open a human turn before turn_context
  ---
  duration_ms: 0.275327
  type: 'test'
  ...
# Subtest: requires a fresh Codex turn_context for each turn
ok 15 - requires a fresh Codex turn_context for each turn
  ---
  duration_ms: 0.329101
  type: 'test'
  ...
# Subtest: collapses a Codex function call to one chat item
ok 16 - collapses a Codex function call to one chat item
  ---
  duration_ms: 0.217246
  type: 'test'
  ...
# Subtest: uses each transcript line timestamp for chat items
ok 17 - uses each transcript line timestamp for chat items
  ---
  duration_ms: 0.231864
  type: 'test'
  ...
# Subtest: a line without a timestamp takes the previous one, and Claude echoes are not repeated
ok 18 - a line without a timestamp takes the previous one, and Claude echoes are not repeated
  ---
  duration_ms: 0.26113
  type: 'test'
  ...
# Subtest: folds a Claude tool result into its call, cut at 2000 characters
ok 19 - folds a Claude tool result into its call, cut at 2000 characters
  ---
  duration_ms: 0.586543
  type: 'test'
  ...
# Subtest: folds a Codex function_call_output into its call
ok 20 - folds a Codex function_call_output into its call
  ---
  duration_ms: 0.267432
  type: 'test'
  ...
# Subtest: GET /threads/:id/graph reads an archived thread graph from its branch, and nothing else
ok 21 - GET /threads/:id/graph reads an archived thread graph from its branch, and nothing else
  ---
  duration_ms: 646.625294
  type: 'test'
  ...
# Subtest: a failed transcript read keeps the last copy for the chat, not for a report
ok 22 - a failed transcript read keeps the last copy for the chat, not for a report
  ---
  duration_ms: 3.755234
  type: 'test'
  ...
# Subtest: stamped chat polls share parsed items and invalidate them when parser context changes
ok 23 - stamped chat polls share parsed items and invalidate them when parser context changes
  ---
  duration_ms: 8.425823
  type: 'test'
  ...
# Subtest: old machines, missing entries, empty replies and failures follow transcript fallback rules
ok 24 - old machines, missing entries, empty replies and failures follow transcript fallback rules
  ---
  duration_ms: 1.650743
  type: 'test'
  ...
# Subtest: idle transcript pruning protects queued and active chat operations
ok 25 - idle transcript pruning protects queued and active chat operations
  ---
  duration_ms: 3.097555
  type: 'test'
  ...
# Subtest: peer_log becomes folded peer items interleaved by time, without message text
ok 26 - peer_log becomes folded peer items interleaved by time, without message text
  ---
  duration_ms: 2.574763
  type: 'test'
  ...
# Subtest: queued leaves out held peer messages for a stopped lead
ok 27 - queued leaves out held peer messages for a stopped lead
  ---
  duration_ms: 1.710156
  type: 'test'
  ...
# Subtest: queued leaves out messages waiting for other agents in the thread
ok 28 - queued leaves out messages waiting for other agents in the thread
  ---
  duration_ms: 1.046946
  type: 'test'
  ...
# Subtest: stub markers distinguish a parent from a saved idea
ok 29 - stub markers distinguish a parent from a saved idea
  ---
  duration_ms: 0.304724
  type: 'test'
  ...
# Subtest: omits silent Antigravity compaction turns
ok 30 - omits silent Antigravity compaction turns
  ---
  duration_ms: 0.374748
  type: 'test'
  ...
# Subtest: chat exposes board placement and tolerates a deleted project
ok 31 - chat exposes board placement and tolerates a deleted project
  ---
  duration_ms: 809.433115
  type: 'test'
  ...
# Subtest: project lead auto-group turns and queued app requests stay hidden in all wake modes
ok 32 - project lead auto-group turns and queued app requests stay hidden in all wake modes
  ---
  duration_ms: 2.109943
  type: 'test'
  ...
# Subtest: saved idea creation validates message and file count
ok 33 - saved idea creation validates message and file count
  ---
  duration_ms: 214.358628
  type: 'test'
  ...
# Subtest: saving an idea persists its fields without starting a machine session
ok 34 - saving an idea persists its fields without starting a machine session
  ---
  duration_ms: 216.352518
  type: 'test'
  ...
# Subtest: files-only saved idea uses its file name as title
ok 35 - files-only saved idea uses its file name as title
  ---
  duration_ms: 193.567083
  type: 'test'
  ...
# Subtest: unopened saved ideas accept uploads; archived ones refuse them
ok 36 - unopened saved ideas accept uploads; archived ones refuse them
  ---
  duration_ms: 263.290388
  type: 'test'
  ...
# Subtest: an opened saved idea with a dead lead refuses uploads
ok 37 - an opened saved idea with a dead lead refuses uploads
  ---
  duration_ms: 750.526653
  type: 'test'
  ...
# Subtest: stub attachments append to text and only done clears saving_files
ok 38 - stub attachments append to text and only done clears saving_files
  ---
  duration_ms: 215.552595
  type: 'test'
  ...
# Subtest: stub attachments append to empty context and after an addition
ok 39 - stub attachments append to empty context and after an addition
  ---
  duration_ms: 492.161832
  type: 'test'
  ...
# Subtest: stub attachments reject invalid bodies and threads that are not unopened stubs
ok 40 - stub attachments reject invalid bodies and threads that are not unopened stubs
  ---
  duration_ms: 607.015183
  type: 'test'
  ...
# Subtest: opening a saved idea sends its exact context and clears saving_files
ok 41 - opening a saved idea sends its exact context and clears saving_files
  ---
  duration_ms: 566.677279
  type: 'test'
  ...
# Subtest: restart context preserves a saved idea summary
ok 42 - restart context preserves a saved idea summary
  ---
  duration_ms: 582.736105
  type: 'test'
  ...
# Subtest: session leads offers a saved idea for additions
ok 43 - session leads offers a saved idea for additions
  ---
  duration_ms: 423.306348
  type: 'test'
  ...
# Subtest: saved idea placement survives opening and auto ideas stay eligible
ok 44 - saved idea placement survives opening and auto ideas stay eligible
  ---
  duration_ms: 530.210831
  type: 'test'
  ...
# Subtest: agent stub groups are validated and suggested without pinning
ok 45 - agent stub groups are validated and suggested without pinning
  ---
  duration_ms: 365.201373
  type: 'test'
  ...
# Subtest: file finalization schedules grouping once, while no-file saves schedule immediately
ok 46 - file finalization schedules grouping once, while no-file saves schedule immediately
  ---
  duration_ms: 659.754878
  type: 'test'
  ...
# Subtest: explicit named group does not start auto-grouping
ok 47 - explicit named group does not start auto-grouping
  ---
  duration_ms: 554.151559
  type: 'test'
  ...
# Subtest: attachment-only saved idea exposes verified upload to the project lead and groups once
ok 48 - attachment-only saved idea exposes verified upload to the project lead and groups once
  ---
  duration_ms: 926.003222
  type: 'test'
  ...
# Subtest: concurrent opens share a record across the hub alias and hostname, with separate projects on a second machine
ok 49 - concurrent opens share a record across the hub alias and hostname, with separate projects on a second machine
  ---
  duration_ms: 321.560921
  type: 'test'
  ...
# Subtest: project status is read-only and requires a non-archived ordinary thread in the project
ok 50 - project status is read-only and requires a non-archived ordinary thread in the project
  ---
  duration_ms: 533.166514
  type: 'test'
  ...
# Subtest: project lead start forces the sandbox and includes only the project role layers
ok 51 - project lead start forces the sandbox and includes only the project role layers
  ---
  duration_ms: 878.503389
  type: 'test'
  ...
# Subtest: off stops sessions, hides records, and guards direct thread routes
ok 52 - off stops sessions, hides records, and guards direct thread routes
  ---
  duration_ms: 978.597091
  type: 'test'
  ...
# Subtest: project lead sessions cannot use the machine session relay or receive cross-thread cards
ok 53 - project lead sessions cannot use the machine session relay or receive cross-thread cards
  ---
  duration_ms: 428.901027
  type: 'test'
  ...
# Subtest: features and peer discovery exclude project leads but Needs you keeps their open questions
ok 54 - features and peer discovery exclude project leads but Needs you keeps their open questions
  ---
  duration_ms: 454.668246
  type: 'test'
  ...
# Subtest: restart drops old card messages and renders the project lead fresh-context line
ok 55 - restart drops old card messages and renders the project lead fresh-context line
  ---
  duration_ms: 609.718312
  type: 'test'
  ...
# Subtest: auto-merge ignores an otherwise eligible project lead record
ok 56 - auto-merge ignores an otherwise eligible project lead record
  ---
  duration_ms: 16.814385
  type: 'test'
  ...
# Subtest: the merged-PR poller calls GitHub only for ordinary threads
ok 57 - the merged-PR poller calls GitHub only for ordinary threads
  ---
  duration_ms: 24.539776
  type: 'test'
  ...
# Subtest: account switching keeps the project lead identity
ok 58 - account switching keeps the project lead identity
  ---
  duration_ms: 39.499328
  type: 'test'
  ...
# Subtest: opening a project lead starts it only on the first message
ok 59 - opening a project lead starts it only on the first message
  ---
  duration_ms: 543.387736
  type: 'test'
  ...
# Subtest: failed starts retain queued messages in order and a later start carries them
ok 60 - failed starts retain queued messages in order and a later start carries them
  ---
  duration_ms: 1088.184532
  type: 'test'
  ...
# Subtest: concurrent first sends start only one lead and preserve order
ok 61 - concurrent first sends start only one lead and preserve order
  ---
  duration_ms: 500.229718
  type: 'test'
  ...
# Subtest: a dead lead restarts on a message and turn ends deliver queued messages
ok 62 - a dead lead restarts on a message and turn ends deliver queued messages
  ---
  duration_ms: 561.426597
  type: 'test'
  ...
# Subtest: off refuses messages and failed stops retry on machine contact only while off
ok 63 - off refuses messages and failed stops retry on machine contact only while off
  ---
  duration_ms: 1246.02866
  type: 'test'
  ...
# Subtest: ordinary threads still reject messages without a live lead
ok 64 - ordinary threads still reject messages without a live lead
  ---
  duration_ms: 181.876243
  type: 'test'
  ...
# Subtest: project lead actions enforce project scope and redact cross-project content
ok 65 - project lead actions enforce project scope and redact cross-project content
  ---
  duration_ms: 94.934178
  type: 'test'
  ...
# Subtest: project lead CLI sends files and retries reads only
ok 66 - project lead CLI sends files and retries reads only
  ---
  duration_ms: 1279.106033
  type: 'test'
  ...
# Subtest: refresh waits for a slow machine
ok 67 - refresh waits for a slow machine
  ---
  duration_ms: 6203.92005
  type: 'test'
  ...
# Subtest: outside titles do not erase local question text
ok 68 - outside titles do not erase local question text
  ---
  duration_ms: 30.873933
  type: 'test'
  ...
# Subtest: outside pull request URLs are removed from recent chat
ok 69 - outside pull request URLs are removed from recent chat
  ---
  duration_ms: 20.039404
  type: 'test'
  ...
# Subtest: outside PR URLs match whole URLs without hiding local PR prefixes
ok 70 - outside PR URLs match whole URLs without hiding local PR prefixes
  ---
  duration_ms: 29.832276
  type: 'test'
  ...
# Subtest: outside object target PR URLs are removed from thread details
ok 71 - outside object target PR URLs are removed from thread details
  ---
  duration_ms: 39.801848
  type: 'test'
  ...
# Subtest: the same path on another registered machine is outside the project
ok 72 - the same path on another registered machine is outside the project
  ---
  duration_ms: 24.219443
  type: 'test'
  ...
# Subtest: another project lead is refused as a target of every targeted action
ok 73 - another project lead is refused as a target of every targeted action
  ---
  duration_ms: 25.247623
  type: 'test'
  ...
# Subtest: closed reach and permit cards are absent from waiting and cards
ok 74 - closed reach and permit cards are absent from waiting and cards
  ---
  duration_ms: 17.701905
  type: 'test'
  ...
# Subtest: cross-thread messages and recent chat omit other project identifiers but keep titles
ok 75 - cross-thread messages and recent chat omit other project identifiers but keep titles
  ---
  duration_ms: 12.111424
  type: 'test'
  ...
# Subtest: short other-project titles do not redact same-project text
ok 76 - short other-project titles do not redact same-project text
  ---
  duration_ms: 14.605243
  type: 'test'
  ...
# Subtest: same-project text mentioning its project path remains in recent chat
ok 77 - same-project text mentioning its project path remains in recent chat
  ---
  duration_ms: 15.048282
  type: 'test'
  ...
# Subtest: every project lead action is refused when the setting is off
ok 78 - every project lead action is refused when the setting is off
  ---
  duration_ms: 18.672636
  type: 'test'
  ...
# Subtest: project lead CLI retries thread reads and does not retry writes
ok 79 - project lead CLI retries thread reads and does not retry writes
  ---
  duration_ms: 2326.887263
  type: 'test'
  ...
# Subtest: board actions isolate names, items, groups and moves
ok 80 - board actions isolate names, items, groups and moves
  ---
  duration_ms: 41.487878
  type: 'test'
  ...
# Subtest: save-idea validates before saving and reports placement failures
ok 81 - save-idea validates before saving and reports placement failures
  ---
  duration_ms: 43.488531
  type: 'test'
  ...
# Subtest: new board actions require an enabled live project lead
ok 82 - new board actions require an enabled live project lead
  ---
  duration_ms: 31.848098
  type: 'test'
  ...
# Subtest: project lead start places its new thread in up_next
ok 83 - project lead start places its new thread in up_next
  ---
  duration_ms: 236.44938
  type: 'test'
  ...
# Subtest: project status accepts machine and project query params
ok 84 - project status accepts machine and project query params
  ---
  duration_ms: 206.208932
  type: 'test'
  ...
# Subtest: auto-group guards decisions and sends only the stub identifier to a live lead
ok 85 - auto-group guards decisions and sends only the stub identifier to a live lead
  ---
  duration_ms: 37.233808
  type: 'test'
  ...
# Subtest: delivery drops blocked auto-group work and keeps the following user message
ok 86 - delivery drops blocked auto-group work and keeps the following user message
  ---
  duration_ms: 9.494039
  type: 'test'
  ...
# Subtest: send now submits a queued restart divider before the resumed user message
ok 87 - send now submits a queued restart divider before the resumed user message
  ---
  duration_ms: 10.510498
  type: 'test'
  ...
# Subtest: auto-group eligibility and pending decision cover stopped and live leads
ok 88 - auto-group eligibility and pending decision cover stopped and live leads
  ---
  duration_ms: 44.383205
  type: 'test'
  ...
# Subtest: background auto-group tracking waits for the request to finish
ok 89 - background auto-group tracking waits for the request to finish
  ---
  duration_ms: 15.600881
  type: 'test'
  ...
# Subtest: silent restart transfers user messages once and preserves non-system questions
ok 90 - silent restart transfers user messages once and preserves non-system questions
  ---
  duration_ms: 647.686591
  type: 'test'
  ...
# Subtest: silent restart defers the divider until the next user message
ok 91 - silent restart defers the divider until the next user message
  ---
  duration_ms: 602.375579
  type: 'test'
  ...
# Subtest: auto-group starts a new project lead and silently restarts a stopped lead
ok 92 - auto-group starts a new project lead and silently restarts a stopped lead
  ---
  duration_ms: 1077.168046
  type: 'test'
  ...
# Subtest: idle auto-group submits the hidden prompt immediately without saved content
ok 93 - idle auto-group submits the hidden prompt immediately without saved content
  ---
  duration_ms: 16.272257
  type: 'test'
  ...
# Subtest: a stopped project lead with an unanswered question is not restarted
ok 94 - a stopped project lead with an unanswered question is not restarted
  ---
  duration_ms: 16.63423
  type: 'test'
  ...
# Subtest: busy lead drops auto-group work when a question opens before turn end
ok 95 - busy lead drops auto-group work when a question opens before turn end
  ---
  duration_ms: 25.296677
  type: 'test'
  ...
# Subtest: save-idea does not feed auto-group back to the live project lead
ok 96 - save-idea does not feed auto-group back to the live project lead
  ---
  duration_ms: 14.849731
  type: 'test'
  ...
# Subtest: auto-group handles a stub deleted after initial eligibility
ok 97 - auto-group handles a stub deleted after initial eligibility
  ---
  duration_ms: 17.758934
  type: 'test'
  ...
# Subtest: failed restart removes auto-group entries and preserves other queued messages
ok 98 - failed restart removes auto-group entries and preserves other queued messages
  ---
  duration_ms: 27.241763
  type: 'test'
  ...
1..98
# tests 98
# suites 0
# pass 98
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 21864.164603
```
