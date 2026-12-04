# T3c report

- Item 1: `viewer/test/app-new-stub.test.js` — `saving and finalizing respond while project lead HTTP startup is held` covers both HTTP endpoints and subsequent prompt delivery.
- Item 2: `viewer/test/project-lead.test.js` — `ordinary restart drops a failed waiting auto-group entry and carries other messages`; `viewer/test/app-new-stub.test.js` — `failed background HTTP startup does not fail saving or finalizing a stub`.
- Item 3: `viewer/test/project-lead.test.js` — `real auto-group lifecycle hides queued and transcript turns in all wake modes`.
- `viewer/test/app-chat.test.js` required no changes; the lifecycle test exercises its real HTTP chat route.

Validation: `node --test viewer/test/project-lead.test.js viewer/test/app-new-stub.test.js viewer/test/app-chat.test.js`

First run failed because the held-start test waited for prompt delivery before ending the GPT lead's initial role turn. The fixture now sends the turn-ended event after startup.

```text
exit 1
ok 91 - background auto-group tracking waits for the request to finish
  ---
  duration_ms: 8.328195
  type: 'test'
  ...
# Subtest: silent restart transfers user messages once and preserves non-system questions
ok 92 - silent restart transfers user messages once and preserves non-system questions
  ---
  duration_ms: 348.206799
  type: 'test'
  ...
# Subtest: silent restart defers the divider until the next user message
ok 93 - silent restart defers the divider until the next user message
  ---
  duration_ms: 346.971142
  type: 'test'
  ...
# Subtest: auto-group starts a new project lead and silently restarts a stopped lead
ok 94 - auto-group starts a new project lead and silently restarts a stopped lead
  ---
  duration_ms: 564.713393
  type: 'test'
  ...
# Subtest: idle auto-group submits the hidden prompt immediately without saved content
ok 95 - idle auto-group submits the hidden prompt immediately without saved content
  ---
  duration_ms: 11.521682
  type: 'test'
  ...
# Subtest: a stopped project lead with an unanswered question is not restarted
ok 96 - a stopped project lead with an unanswered question is not restarted
  ---
  duration_ms: 12.795404
  type: 'test'
  ...
# Subtest: busy lead drops auto-group work when a question opens before turn end
ok 97 - busy lead drops auto-group work when a question opens before turn end
  ---
  duration_ms: 12.457915
  type: 'test'
  ...
# Subtest: save-idea does not feed auto-group back to the live project lead
ok 98 - save-idea does not feed auto-group back to the live project lead
  ---
  duration_ms: 11.326208
  type: 'test'
  ...
# Subtest: auto-group handles a stub deleted after initial eligibility
ok 99 - auto-group handles a stub deleted after initial eligibility
  ---
  duration_ms: 9.0776
  type: 'test'
  ...
# Subtest: failed restart removes auto-group entries and preserves other queued messages
ok 100 - failed restart removes auto-group entries and preserves other queued messages
  ---
  duration_ms: 9.64068
  type: 'test'
  ...
# Subtest: ordinary restart drops a failed waiting auto-group entry and carries other messages
ok 101 - ordinary restart drops a failed waiting auto-group entry and carries other messages
  ---
  duration_ms: 327.452017
  type: 'test'
  ...
# Subtest: real auto-group lifecycle hides queued and transcript turns in all wake modes
ok 102 - real auto-group lifecycle hides queued and transcript turns in all wake modes
  ---
  duration_ms: 600.001105
  type: 'test'
  ...
1..102
# tests 102
# suites 0
# pass 101
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 19780.617322
```

Failure detail:

```text
not ok 49 - saving and finalizing respond while project lead HTTP startup is held
  ---
  duration_ms: 5396.802528
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-87b18e8ba780-w8/viewer/test/app-new-stub.test.js:308:1'
  failureType: 'testCodeFailure'
  error: 'timed out waiting for background start'
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  operator: 'fail'
  stack: |-
    waitUntil (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-87b18e8ba780-w8/viewer/test/app-new-stub.test.js:297:10)
    async /home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-87b18e8ba780-w8/viewer/test/app-new-stub.test.js:322:7
    async withContext (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-87b18e8ba780-w8/viewer/test/app-new-stub.test.js:10:9)
    async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-87b18e8ba780-w8/viewer/test/app-new-stub.test.js:309:31)
```

Retry:

```text
exit 0
ok 91 - background auto-group tracking waits for the request to finish
  ---
  duration_ms: 7.398935
  type: 'test'
  ...
# Subtest: silent restart transfers user messages once and preserves non-system questions
ok 92 - silent restart transfers user messages once and preserves non-system questions
  ---
  duration_ms: 341.27149
  type: 'test'
  ...
# Subtest: silent restart defers the divider until the next user message
ok 93 - silent restart defers the divider until the next user message
  ---
  duration_ms: 350.785257
  type: 'test'
  ...
# Subtest: auto-group starts a new project lead and silently restarts a stopped lead
ok 94 - auto-group starts a new project lead and silently restarts a stopped lead
  ---
  duration_ms: 560.771156
  type: 'test'
  ...
# Subtest: idle auto-group submits the hidden prompt immediately without saved content
ok 95 - idle auto-group submits the hidden prompt immediately without saved content
  ---
  duration_ms: 13.830597
  type: 'test'
  ...
# Subtest: a stopped project lead with an unanswered question is not restarted
ok 96 - a stopped project lead with an unanswered question is not restarted
  ---
  duration_ms: 9.993966
  type: 'test'
  ...
# Subtest: busy lead drops auto-group work when a question opens before turn end
ok 97 - busy lead drops auto-group work when a question opens before turn end
  ---
  duration_ms: 13.340436
  type: 'test'
  ...
# Subtest: save-idea does not feed auto-group back to the live project lead
ok 98 - save-idea does not feed auto-group back to the live project lead
  ---
  duration_ms: 11.367818
  type: 'test'
  ...
# Subtest: auto-group handles a stub deleted after initial eligibility
ok 99 - auto-group handles a stub deleted after initial eligibility
  ---
  duration_ms: 10.277619
  type: 'test'
  ...
# Subtest: failed restart removes auto-group entries and preserves other queued messages
ok 100 - failed restart removes auto-group entries and preserves other queued messages
  ---
  duration_ms: 10.670512
  type: 'test'
  ...
# Subtest: ordinary restart drops a failed waiting auto-group entry and carries other messages
ok 101 - ordinary restart drops a failed waiting auto-group entry and carries other messages
  ---
  duration_ms: 322.329753
  type: 'test'
  ...
# Subtest: real auto-group lifecycle hides queued and transcript turns in all wake modes
ok 102 - real auto-group lifecycle hides queued and transcript turns in all wake modes
  ---
  duration_ms: 604.971142
  type: 'test'
  ...
1..102
# tests 102
# suites 0
# pass 102
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 17310.450642
```

Nothing remains unvalidated.

## Choices

- `app-new-stub.test.js`: Used a test-local HTTP proxy, separate fixtures per endpoint, a five-second deadline, and an initial turn-ended event for GPT prompt delivery.
- `project-lead.test.js`: Used one lifecycle fixture in first-start, live, then silent-restart order; chat's `queued` field is a numeric count, so asserted zero.
- `project-lead.test.js`: Seeded the ended waiting-then-failed session directly, with distinct message text, to exercise ordinary restart transfer.
- `app-chat.test.js`: Kept the existing unit test unchanged and placed the real lifecycle test in the requested project-lead file.
