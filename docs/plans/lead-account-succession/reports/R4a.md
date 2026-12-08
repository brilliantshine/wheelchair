# R4a report

Implemented card and session-action initialization gates (`viewer/app/cards.js:152`, `viewer/app/sessions.js:2290`); credential notices prefer an eligible active lead (`viewer/app/private-secrets.js:132`), aside context and upload admission use the active live lead (`viewer/app/asides.js:56`, `viewer/app/routes.js:271`), and session-list metadata avoids candidates (`viewer/app/sessions.js:2301`). Take-back at `viewer/app/sessions.js:1623` searches existing queues, not a recipient pick.

Credential decline records its decision time (`viewer/app/private-secrets.js:552`); retract uses `retractCard`, which sets `retracted_at` (`viewer/app/cards.js:118`). Promoted and gated recovery leads retain their initialization context as readable briefs (`viewer/app/succession.js:430`, `:979`).

The sub-lead decided to drop the git-write gate from R4a and record ungated git writes during initialization as a residual risk. `wc.js git` sends directly to machine `/v1/agent/git`, handled in `machine/service.js:4936`. Existing `cards.js:481` and `:565` outcome fallbacks omit the failed-candidate exclusion; these are also outside the owned acceptCard gate, and the sub-lead was notified.

| Brief test | Test and location |
| --- | --- |
| 1. Gated message and start, then open | `gated lead cannot post messages or start helpers until initialization opens`, `viewer/test/app-lead-succession-init.test.js:420` |
| 2. Credential outcome during preparation, promotion and abort | `credential outcomes stay with predecessor through promotion or abort`, `viewer/test/app-lead-succession-routing.test.js:126` |
| 3. Decline ordering | `credential decline sorts after an earlier message`, `viewer/test/app-session-history.test.js:125` |
| 7. Promoted lead brief | `promoted lead exposes its initialization context as a brief`, `viewer/test/app-lead-succession.test.js:1124` |

Mutation checks individually removed the card gate, session gate, candidate filter/current selection, decline timestamp and promotion brief assignment; each corresponding new test failed (exit 1), then the implementation was restored. The routing test simulates queue transfer and abort.

## Recipient sweep

Ran `grep -n "role === 'lead'" viewer/app/*.js`. Package, assistant, project-lead and consultation (assistant/project-lead only) modules are excluded. Each remaining matching site follows.

- `viewer/app/handoff.js:138` — role, existence, lifecycle or history check, left.
- `viewer/app/handoff.js:139` — role, existence, lifecycle or history check, left.
- `viewer/app/lead-recovery.js:24` — role, existence, lifecycle or history check, left.
- `viewer/app/lead-input.js:173` — role, existence, lifecycle or history check, left.
- `viewer/app/routes.js:941` — role, existence, lifecycle or history check, left.
- `viewer/app/routes.js:1376` — role, existence, lifecycle or history check, left.
- `viewer/app/succession.js:1018` — role, existence, lifecycle or history check, left.
- `viewer/app/hub.js:131` — role, existence, lifecycle or history check, left.
- `viewer/app/hub.js:153` — role, existence, lifecycle or history check, left.
- `viewer/app/hub.js:430` — recipient pick, already excludes candidates and failures.
- `viewer/app/hub.js:487` — role, existence, lifecycle or history check, left.
- `viewer/app/harnesses.js:26` — role, existence, lifecycle or history check, left.
- `viewer/app/harnesses.js:29` — role, existence, lifecycle or history check, left.
- `viewer/app/harnesses.js:33` — role, existence, lifecycle or history check, left.
- `viewer/app/threads.js:316` — role, existence, lifecycle or history check, left.
- `viewer/app/threads.js:414` — role, existence, lifecycle or history check, left.
- `viewer/app/threads.js:448` — role, existence, lifecycle or history check, left.
- `viewer/app/threads.js:458` — role, existence, lifecycle or history check, left.
- `viewer/app/threads.js:490` — role, existence, lifecycle or history check, left.
- `viewer/app/threads.js:523` — role, existence, lifecycle or history check, left.
- `viewer/app/threads.js:534` — role, existence, lifecycle or history check, left.
- `viewer/app/history.js:31` — role, existence, lifecycle or history check, left.
- `viewer/app/chat.js:333` — role, existence, lifecycle or history check, left.
- `viewer/app/chat.js:473` — role, existence, lifecycle or history check, left.
- `viewer/app/private-secrets.js:132` — recipient pick, fixed.
- `viewer/app/cards.js:84` — role, existence, lifecycle or history check, left.
- `viewer/app/cards.js:327` — role, existence, lifecycle or history check, left.
- `viewer/app/cards.js:330` — role, existence, lifecycle or history check, left.
- `viewer/app/cards.js:417` — role, existence, lifecycle or history check, left.
- `viewer/app/cards.js:480` — recipient pick, existing active-lead routing; failed fallback reported.
- `viewer/app/cards.js:564` — recipient pick, existing active-lead routing; failed fallback reported.
- `viewer/app/balancer.js:12` — role, existence, lifecycle or history check, left.
- `viewer/app/balancer.js:13` — role, existence, lifecycle or history check, left.
- `viewer/app/balancer.js:224` — role, existence, lifecycle or history check, left.
- `viewer/app/balancer.js:246` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:291` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:396` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:414` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:420` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:437` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:442` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:458` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:464` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:483` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:551` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:552` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:561` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:582` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:591` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:594` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:637` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:732` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:1022` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:1334` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:1380` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:1623` — existing queue search, left.
- `viewer/app/sessions.js:2060` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:2128` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:2301` — display lead lookup, fixed.
- `viewer/app/sessions.js:2391` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:2441` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:2472` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:2506` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:2624` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:2656` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:2664` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:2672` — role, existence, lifecycle or history check, left.
- `viewer/app/sessions.js:2675` — role, existence, lifecycle or history check, left.
- `viewer/app/agents.js:14` — role, existence, lifecycle or history check, left.
- `viewer/app/agents.js:98` — role, existence, lifecycle or history check, left.
- `viewer/app/agents.js:165` — role, existence, lifecycle or history check, left.
- `viewer/app/agents.js:210` — role, existence, lifecycle or history check, left.
- `viewer/app/lead-recipient.js:7` — recipient helper or eligibility check, left.
- `viewer/app/lead-recipient.js:8` — recipient helper or eligibility check, left.
- `viewer/app/lead-recipient.js:21` — recipient helper or eligibility check, left.
- `viewer/app/polling.js:24` — role, existence, lifecycle or history check, left.
- `viewer/app/polling.js:27` — role, existence, lifecycle or history check, left.
- `viewer/app/peers.js:51` — role, existence, lifecycle or history check, left.
- `viewer/app/chat-cache.js:265` — role, existence, lifecycle or history check, left.
- `viewer/app/chat-cache.js:333` — role, existence, lifecycle or history check, left.
- `viewer/app/quiet.js:69` — role, existence, lifecycle or history check, left.
- `viewer/app/live-restart.js:195` — role, existence, lifecycle or history check, left.
- `viewer/app/live-restart.js:228` — role, existence, lifecycle or history check, left.
- `viewer/app/live-restart.js:238` — restart lead lookup, already excludes candidates and failures.
- `viewer/app/live-restart.js:253` — role, existence, lifecycle or history check, left.
- `viewer/app/live-restart.js:297` — role, existence, lifecycle or history check, left.
- `viewer/app/live-restart.js:527` — role, existence, lifecycle or history check, left.
- `viewer/app/live-restart.js:921` — role, existence, lifecycle or history check, left.
- `viewer/app/live-restart.js:1007` — role, existence, lifecycle or history check, left.
- `viewer/app/live-restart.js:1052` — role, existence, lifecycle or history check, left.
- `viewer/app/settings.js:238` — role, existence, lifecycle or history check, left.
- `viewer/app/settings.js:287` — role, existence, lifecycle or history check, left.

## Choices

- Git gate: the sub-lead directed this task to gate card posts and session start/stop only, and to record ungated git writes during initialization as a residual risk.

## Validation

`node --test viewer/test/app-lead-succession*.test.js viewer/test/app-session-history.test.js viewer/test/app-chat.test.js viewer/test/app-lead-messages.test.js viewer/test/*private*.test.js viewer/test/*aside*.test.js viewer/test/app-agents.test.js`

```
exit 0
  ---
  duration_ms: 315.64856
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33683
# Subtest: lead CLI, hub, real machine and isolated broker complete private entry without storing the value in app state
ok 205 - lead CLI, hub, real machine and isolated broker complete private entry without storing the value in app state
  ---
  duration_ms: 9630.964492
  type: 'test'
  ...
# Subtest: predecessor and successor history pages include card decisions without gaps
ok 206 - predecessor and successor history pages include card decisions without gaps
  ---
  duration_ms: 5.407927
  type: 'test'
  ...
# Subtest: durable history includes rows addressed to a lead without a session
ok 207 - durable history includes rows addressed to a lead without a session
  ---
  duration_ms: 0.446987
  type: 'test'
  ...
# Subtest: id-less human history rows have a stable content-derived identity
ok 208 - id-less human history rows have a stable content-derived identity
  ---
  duration_ms: 0.665766
  type: 'test'
  ...
# Subtest: queued and nonqueued presses record decision time
ok 209 - queued and nonqueued presses record decision time
  ---
  duration_ms: 49.401515
  type: 'test'
  ...
# Subtest: legacy decisions use matching queue then sent then creation ordering
ok 210 - legacy decisions use matching queue then sent then creation ordering
  ---
  duration_ms: 0.774745
  type: 'test'
  ...
# Subtest: recheck and talk actions are excluded from history
ok 211 - recheck and talk actions are excluded from history
  ---
  duration_ms: 0.411479
  type: 'test'
  ...
# Subtest: worker and another thread lead cannot read history
ok 212 - worker and another thread lead cannot read history
  ---
  duration_ms: 0.917959
  type: 'test'
  ...
# Subtest: malformed history cursor is rejected
ok 213 - malformed history cursor is rejected
  ---
  duration_ms: 0.364258
  type: 'test'
  ...
# Subtest: handoff history cursor points before the oldest recent message
ok 214 - handoff history cursor points before the oldest recent message
  ---
  duration_ms: 3.441337
  type: 'test'
  ...
# Subtest: credential decline sorts after an earlier message
ok 215 - credential decline sorts after an earlier message
  ---
  duration_ms: 1.191835
  type: 'test'
  ...
1..215
# tests 218
# suites 0
# pass 218
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 9804.932645
```

`node --test --test-concurrency=4 viewer/test/*.test.js`

```
exit 0
ok 2008 - win windows passes the operation and unchanged arguments
  ---
  duration_ms: 37.295731
  type: 'test'
  ...
# Subtest: win shot passes the operation and unchanged arguments
ok 2009 - win shot passes the operation and unchanged arguments
  ---
  duration_ms: 38.331656
  type: 'test'
  ...
# Subtest: win stop passes the operation and unchanged arguments
ok 2010 - win stop passes the operation and unchanged arguments
  ---
  duration_ms: 36.642779
  type: 'test'
  ...
# Subtest: win path passes the operation and unchanged arguments
ok 2011 - win path passes the operation and unchanged arguments
  ---
  duration_ms: 38.897421
  type: 'test'
  ...
# Subtest: win non-2xx response is reported with the wc prefix
ok 2012 - win non-2xx response is reported with the wc prefix
  ---
  duration_ms: 36.448738
  type: 'test'
  ...
# Subtest: unknown win op fails without sending a request
ok 2013 - unknown win op fails without sending a request
  ---
  duration_ms: 32.865719
  type: 'test'
  ...
# Subtest: winRequest rejects unknown and missing operations
ok 2014 - winRequest rejects unknown and missing operations
  ---
  duration_ms: 0.695163
  type: 'test'
  ...
# Subtest: win info writes disk warnings to stderr and preserves JSON stdout
ok 2015 - win info writes disk warnings to stderr and preserves JSON stdout
  ---
  duration_ms: 39.727031
  type: 'test'
  ...
# Subtest: the page eligibility regex equals the machine one
ok 2016 - the page eligibility regex equals the machine one
  ---
  duration_ms: 1.0953
  type: 'test'
  ...
# Subtest: the page eligibility function
ok 2017 - the page eligibility function
  ---
  duration_ms: 0.298493
  type: 'test'
  ...
# Subtest: worker effort must be a supported level and cannot exceed the manifest ceiling
ok 2018 - worker effort must be a supported level and cannot exceed the manifest ceiling
  ---
  duration_ms: 3128.418306
  type: 'test'
  ...
# Subtest: stored ZIP has names and bytes readable by Python
ok 2019 - stored ZIP has names and bytes readable by Python
  ---
  duration_ms: 32.195494
  type: 'test'
  ...
1..2019
# tests 2040
# suites 0
# pass 2040
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 216875.142678
```

The first development-only targeted run failed because the new routing test expected the wrong notice text (`[card credential] declined`). Corrected the assertion; the next targeted run passed 91/91.
