# R3a report

Implemented outcome recipient selection in `viewer/app/cards.js:480` and `:564`; side reply and chat lead selection in `viewer/app/asides.js:80` and `viewer/app/chat-cache.js:46`; remote completion context in `viewer/app/succession.js:315`; and the machine read allowlist in `machine/service.js:94`. Discovery and list remain unchanged.

| Brief test | Test and location |
| --- | --- |
| 1. Outcome ordering | `command and sudo outcomes retain queue order through promotion`, `viewer/test/app-lead-succession-routing.test.js:103`; actual promotion and delivery also exercised by `remote handoff context includes readable completion`, `viewer/test/app-lead-succession.test.js:1099`. |
| 2. Side reply | `side conversation reply goes to predecessor during preparation`, `viewer/test/app-lead-succession-routing.test.js:118`. |
| 3. Machine read and list | `plan files use committed refs and enforce input and size limits`, `machine/test/plan-files.test.js:21`. |
| 4. Remote handoff context | `remote handoff context includes readable completion`, `viewer/test/app-lead-succession.test.js:1099`. |

The routing test simulates the queue transfer; the remote handoff test separately drives the real promotion and completes the successor turns, checking delivery order. Mutation checks restored each implementation after running: individually reverting the sudo and command recipient lines, the aside recipient, remote completion read, and machine allowlist each caused the relevant test to fail (exit 1). The first two routing mutations were also checked together.

## Validation

`node --test viewer/test/app-lead-succession-routing.test.js viewer/test/app-lead-succession.test.js viewer/test/app-lead-succession-init.test.js viewer/test/app-chat.test.js viewer/test/app-lead-messages.test.js`

```
exit 0
ok 133 - initialization gate blocks keys and Send now and handles none
  ---
  duration_ms: 119.795296
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles failed
ok 134 - initialization gate blocks keys and Send now and handles failed
  ---
  duration_ms: 118.481284
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles interrupted
ok 135 - initialization gate blocks keys and Send now and handles interrupted
  ---
  duration_ms: 126.809858
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles limited
ok 136 - initialization gate blocks keys and Send now and handles limited
  ---
  duration_ms: 115.068027
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles reset limit
ok 137 - initialization gate blocks keys and Send now and handles reset limit
  ---
  duration_ms: 108.100385
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles permission
ok 138 - initialization gate blocks keys and Send now and handles permission
  ---
  duration_ms: 122.418382
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles deadline
ok 139 - initialization gate blocks keys and Send now and handles deadline
  ---
  duration_ms: 122.74213
  type: 'test'
  ...
# Subtest: a second handoff appends a second edge and Agents shows three lead positions
ok 140 - a second handoff appends a second edge and Agents shows three lead positions
  ---
  duration_ms: 820.662465
  type: 'test'
  ...
# Subtest: confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
ok 141 - confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
  ---
  duration_ms: 324.488276
  type: 'test'
  ...
# Subtest: a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
ok 142 - a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
  ---
  duration_ms: 296.882683
  type: 'test'
  ...
# Subtest: handoff prompt carries current plan files, answers, children, recent exchange and history cursor
ok 143 - handoff prompt carries current plan files, answers, children, recent exchange and history cursor
  ---
  duration_ms: 199.992009
  type: 'test'
  ...
# Subtest: remote handoff context includes readable completion
ok 144 - remote handoff context includes readable completion
  ---
  duration_ms: 384.689457
  type: 'test'
  ...
1..144
# tests 144
# suites 0
# pass 144
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 11753.065643
```

`node --test viewer/test/*aside*.test.js viewer/test/*sudo*.test.js viewer/test/*command*.test.js`

```
exit 0
ok 79 - sudo-outcome: each terminal state reaches the lead with its exact text
  ---
  duration_ms: 922.105303
  type: 'test'
  ...
# Subtest: sudo-outcome waiting is ignored and a card never moves back
ok 80 - sudo-outcome waiting is ignored and a card never moves back
  ---
  duration_ms: 285.472667
  type: 'test'
  ...
# Subtest: Talk about it tells the lead and leaves the card waiting and unanswered
ok 81 - Talk about it tells the lead and leaves the card waiting and unanswered
  ---
  duration_ms: 302.391121
  type: 'test'
  ...
# Subtest: Decline: the machine answers declined, the card closes and the lead hears it once
ok 82 - Decline: the machine answers declined, the card closes and the lead hears it once
  ---
  duration_ms: 312.157285
  type: 'test'
  ...
# Subtest: Decline that lost the race shows the run result, not declined
ok 83 - Decline that lost the race shows the run result, not declined
  ---
  duration_ms: 316.839617
  type: 'test'
  ...
# Subtest: Decline answered with running keeps the card running and tells nobody yet
ok 84 - Decline answered with running keeps the card running and tells nobody yet
  ---
  duration_ms: 330.07387
  type: 'test'
  ...
# Subtest: Decline with an unreachable or refusing machine saves nothing and says so
ok 85 - Decline with an unreachable or refusing machine saves nothing and says so
  ---
  duration_ms: 955.886375
  type: 'test'
  ...
# Subtest: Decline with a machine that never answers gives up after the limit and saves nothing
ok 86 - Decline with a machine that never answers gives up after the limit and saves nothing
  ---
  duration_ms: 443.141939
  type: 'test'
  ...
# Subtest: a press on a sudo card other than talk or decline is refused
ok 87 - a press on a sudo card other than talk or decline is refused
  ---
  duration_ms: 284.139658
  type: 'test'
  ...
# Subtest: the chat bubble for a sudo result keeps only its first line
ok 88 - the chat bubble for a sudo result keeps only its first line
  ---
  duration_ms: 0.782675
  type: 'test'
  ...
# Subtest: retracting a waiting sudo cancels without deadlock or a lead message
ok 89 - retracting a waiting sudo cancels without deadlock or a lead message
  ---
  duration_ms: 307.180041
  type: 'test'
  ...
# Subtest: sudo retraction refusal preserves the card and later outcomes are delivered
ok 90 - sudo retraction refusal preserves the card and later outcomes are delivered
  ---
  duration_ms: 1216.626521
  type: 'test'
  ...
1..90
# tests 93
# suites 0
# pass 93
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 16805.854021
```

`node --test machine/test/plan-files.test.js`

```
exit 0
TAP version 13
# machine: screen startup cleanup failed: wcscreen-9ac201339048.slice
# machine service listening on 127.0.0.1:35927
# Subtest: plan files use committed refs and enforce input and size limits
ok 1 - plan files use committed refs and enforce input and size limits
  ---
  duration_ms: 473.906434
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-142512f20cd5.slice
# machine service listening on 127.0.0.1:37083
# machine: screen teardown failed: wcscreen-142512f20cd5-thread.slice
# machine: screen teardown failed: wcscreen-142512f20cd5-thread.slice
# machine: screen teardown failed: wcscreen-142512f20cd5-failure.slice
# Subtest: archive keeps selected regular uploads, retries and reserves numbers
ok 2 - archive keeps selected regular uploads, retries and reserves numbers
  ---
  duration_ms: 280.385049
  type: 'test'
  ...
1..2
# tests 2
# suites 0
# pass 2
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 1239.062696
```

## Choices

none
