# T4b · Restart lead card

## Cause

- `threads.js:1467` initially owned the ended-stall dismissal check inline. The card's owner, `quiet.js`, now supplies the rule to both dismissal and chat.
- `chat.js:650` only marked system cards whose sessions held the generic needs gate. A Restart lead card tracks a stall, so its projection needs the stall's dismissal rule and the sampled restart state.
- `chat-cache.js:287` sampled other in-memory state but omitted active restart calls. The thread snapshot can stay identical across call admission and completion. The body and the cache proof now use the same restart sample.
- `app-machine.js` omitted the live-restart capability and endpoint. Its opt-in fixture now answers the endpoint using the machine's session identity and placement shape.
- `quiet.js:248` compared an absent lead name with an absent card session, then dereferenced the missing lead. Chat also reads old cards with incomplete associations, so the matching helper now requires a lead.

## Changes

- `viewer/app/quiet.js` and `viewer/app/threads.js` share the same ended-stall dismissal check. The dismissal route keeps its 422 status and existing error text for live stalls.
- `viewer/app/chat.js` projects the boolean `restarting` and sets `blocking: true` for open Restart lead cards that cannot be dismissed. Public card copies keep saved attempts private.
- `viewer/app/chat-cache.js` includes restart activity in the sample and the checks before reusing or storing a chat response.
- `viewer/test/helpers/app-machine.js` adds opt-in stop, inspect and retire replies through the existing HTTP machine double.
- `viewer/test/app-chat.test.js`, `viewer/test/app-quiet.test.js` and `viewer/test/app-needs.spec.js` cover the handler, dismissal, cache, hub reopen and both page surfaces.

## Coverage against the brief

| Test | File | Test |
|---|---|---|
| 1 | `viewer/test/app-chat.test.js` | `chat publishes a live Restart lead card before, during and after a real press` |
| 2 | `viewer/test/app-chat.test.js`, `viewer/test/app-quiet.test.js` | `chat publishes an ended Restart lead card that can be dismissed` and `Restart lead can only be dismissed when the lead ended` |
| 3 | `viewer/test/app-chat.test.js` | `chat ETags track lead restart calls without a thread save` |
| 4 | `viewer/test/app-chat.test.js` | `conditional chat rejects a stale 304 when restart calls change after sampling or on a cache hit` |
| 5 | `viewer/test/app-chat.test.js` | `chat enables a Restart lead card after reopening the hub before dispatch` |
| 6 | `viewer/test/app-needs.spec.js` | `a real lead stall shows a refused restart and a healthy retry replaces the lead` |
| 7 | `viewer/test/app-needs.spec.js` | `a real lead stall shows a refused restart and a healthy retry replaces the lead` checks the same live card in the project lead popup and thread page. |

The browser restart test retains its open-card, progress and failure checks and adds the healthy retry. It now uses a project lead so both surfaces can display the same card. Spec 3.4 governs dismissal, progress, failure and closure.

The four built screenshots show the open card at 1280 and 390 px, the restart in progress at 1280 px, and the failure at 1280 px, in that order. Each capture was cropped around the card and opened for inspection. The task has no mockup.

## Screenshots

- `/tmp/wc-1000/645649462bb5/wc-scratch-HMiIJx/restart-open-1280.png`
- `/tmp/wc-1000/645649462bb5/wc-scratch-HMiIJx/restart-open-390.png`
- `/tmp/wc-1000/645649462bb5/wc-scratch-HMiIJx/restart-running-1280.png`
- `/tmp/wc-1000/645649462bb5/wc-scratch-HMiIJx/restart-failed-1280.png`

## Documentation for T5

- `protocol/app/cards-lead.md:151` lists only a live permission hold as an exception to system-card dismissal. The existing ended-lead-only rule now controls the page action too.
- `viewer/app/API.md:43` describes the projection under the press route. The card fields come from `GET /threads/:id/chat`, whose row at line 22 can state that `restarting` is a boolean on open cards and that memory-only changes invalidate its ETag.
- Remap the shifted `viewer/app/quiet.js` references in `docs/guide/{threads,cards,assistant-and-project-lead}.md` and the shifted `viewer/app/chat.js` reference in `docs/guide/handoffs.md`. The existing guide prose on dismissal, progress and failure matches the implemented behavior.

## Choices

- `viewer/app/quiet.js` returns the dismissible lead so dismissal can clear the same stall without looking it up again.
- `viewer/app/chat.js` uses a single restart read for callers that assemble chat without a cache sample, and uses the supplied value for conditional responses and pinned copies.
- `viewer/app/chat-cache.js` rechecks after the final await before serving a hit or publishing a newly assembled response. A raced assembly can return its sampled body as 200 without storing it.
- `viewer/test/helpers/app-machine.js` uses the status capability as the route switch, the existing stop control, and in-memory retirement receipts for inspect.
- `viewer/test/app-chat.test.js` uses the HTTP machine double and the in-process route handler, injects the store race through due work, and closes the first hub before the detached press callback can dispatch for the reopen test.
- `viewer/test/app-needs.spec.js` opens the project lead's card from both surfaces, holds machine status for the refused press, and turns on the restart capability for the healthy retry. Captures add 24 px of surrounding context where the viewport allows.

## Validation

Personal home paths in command output are redacted.

The focused commands passed with 400 Node tests and 246 browser tests. The picker selected viewer Node, viewer browser and two machine files. The machine files passed. The picker runs recorded eight failing Node files and two failing browser specs outside T4b. All ten passed individually, as shown below. The picker returned the same commands after the test-only portability change.

The first focused Node run exposed a missing-lead dereference in the old card matcher and a launch-descriptor account in the fixture inspect reply. Both were fixed at their sources.

`cd viewer && node --test test/app-chat.test.js test/app-quiet.test.js test/app-live-restart.test.js`

```text
exit 1
      duration_ms: 11.299655
      type: 'test'
      ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"startup","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"startup","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:25:00.000Z","session":"wc-stall-worker","reason":"startup","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"stall","at":"1970-01-01T00:25:00.000Z","session":"wc-stall-worker","reason":"startup","step":2,"outcome":"stopped"}
    # Subtest: startup
    ok 4 - startup
      ---
      duration_ms: 16.763324
      type: 'test'
      ...
    1..4
ok 320 - old held helpers start a fresh stall and get the full five minutes
  ---
  duration_ms: 56.088345
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-lead","reason":"ended","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-lead","reason":"ended","step":2,"outcome":"card"}
# Subtest: old ended lead card reports only a queued lead outside restart hold
    # Subtest: waiting
    ok 1 - waiting
      ---
      duration_ms: 9.724696
      type: 'test'
      ...
    # Subtest: restart hold
    ok 2 - restart hold
      ---
      duration_ms: 7.816069
      type: 'test'
      ...
    # Subtest: no message
    ok 3 - no message
      ---
      duration_ms: 10.576368
      type: 'test'
      ...
    1..3
ok 321 - old ended lead card reports only a queued lead outside restart hold
  ---
  duration_ms: 28.524232
  type: 'test'
  ...
# Subtest: old recovered and limited agents and current cards keep their state
ok 322 - old recovered and limited agents and current cards keep their state
  ---
  duration_ms: 9.686833
  type: 'test'
  ...
# Subtest: old cards in archived or handed-off threads wait until reopened
    # Subtest: archived
    ok 1 - archived
      ---
      duration_ms: 9.611529
      type: 'test'
      ...
    # Subtest: handed_off
    ok 2 - handed_off
      ---
      duration_ms: 9.394643
      type: 'test'
      ...
    1..2
ok 323 - old cards in archived or handed-off threads wait until reopened
  ---
  duration_ms: 19.288404
  type: 'test'
  ...
1..323
# tests 400
# suites 0
# pass 398
# fail 2
# cancelled 0
# skipped 0
# todo 0
# duration_ms 15372.837054
```

Focused failure excerpts

```text
not ok 102 - Restart lead card keeps its saved attempt out of public chat copies
  ---
  duration_ms: 0.394506
  type: 'test'
  location: '<worktree>/viewer/test/app-chat.test.js:3088:1'
  failureType: 'testCodeFailure'
  error: "Cannot read properties of null (reading '_stall')"
  code: 'ERR_TEST_FAILURE'
  name: 'TypeError'
  stack: |-
    restartCardLead (<worktree>/viewer/app/quiet.js:248:44)
    Object.dismissibleRestartCardLead (<worktree>/viewer/app/quiet.js:252:16)
    publicRestartCard (<worktree>/viewer/app/chat.js:641:18)
    <worktree>/viewer/app/chat.js:646:48
    Array.map (<anonymous>)
    Object.assembleChatFromDeps (<worktree>/viewer/app/chat.js:645:30)
    TestContext.<anonymous> (<worktree>/viewer/test/app-chat.test.js:3093:48)
    Test.runInAsyncScope (node:async_hooks:214:14)
    Test.run (node:internal/test_runner/test:1047:25)
    Test.processPendingSubtests (node:internal/test_runner/test:744:18)
  ...
not ok 103 - chat publishes a live Restart lead card before, during and after a real press
  ---
  duration_ms: 5128.138381
  type: 'test'
  location: '<worktree>/viewer/test/app-chat.test.js:3156:1'
  failureType: 'testCodeFailure'
  error: 'Timed out waiting for closed Restart lead card'
  code: 'ERR_TEST_FAILURE'
  stack: |-
    waitForHubEffect (<worktree>/viewer/test/helpers/app.js:158:9)
    async TestContext.<anonymous> (<worktree>/viewer/test/app-chat.test.js:3189:21)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
```

`cd viewer && node --test test/app-chat.test.js test/app-quiet.test.js test/app-live-restart.test.js`

```text
exit 0
      duration_ms: 23.959501
      type: 'test'
      ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"startup","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"startup","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:25:00.000Z","session":"wc-stall-worker","reason":"startup","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"stall","at":"1970-01-01T00:25:00.000Z","session":"wc-stall-worker","reason":"startup","step":2,"outcome":"stopped"}
    # Subtest: startup
    ok 4 - startup
      ---
      duration_ms: 30.900321
      type: 'test'
      ...
    1..4
ok 320 - old held helpers start a fresh stall and get the full five minutes
  ---
  duration_ms: 96.98349
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-lead","reason":"ended","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-lead","reason":"ended","step":2,"outcome":"card"}
# Subtest: old ended lead card reports only a queued lead outside restart hold
    # Subtest: waiting
    ok 1 - waiting
      ---
      duration_ms: 18.689332
      type: 'test'
      ...
    # Subtest: restart hold
    ok 2 - restart hold
      ---
      duration_ms: 17.555791
      type: 'test'
      ...
    # Subtest: no message
    ok 3 - no message
      ---
      duration_ms: 18.51092
      type: 'test'
      ...
    1..3
ok 321 - old ended lead card reports only a queued lead outside restart hold
  ---
  duration_ms: 55.471986
  type: 'test'
  ...
# Subtest: old recovered and limited agents and current cards keep their state
ok 322 - old recovered and limited agents and current cards keep their state
  ---
  duration_ms: 20.297314
  type: 'test'
  ...
# Subtest: old cards in archived or handed-off threads wait until reopened
    # Subtest: archived
    ok 1 - archived
      ---
      duration_ms: 17.487991
      type: 'test'
      ...
    # Subtest: handed_off
    ok 2 - handed_off
      ---
      duration_ms: 14.582463
      type: 'test'
      ...
    1..2
ok 323 - old cards in archived or handed-off threads wait until reopened
  ---
  duration_ms: 32.726952
  type: 'test'
  ...
1..323
# tests 400
# suites 0
# pass 400
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 19240.053202
```

After the picker Node run, the status hold in the new chat test was changed to use the Node 20-compatible Promise constructor. The production code and browser tests were already at their final revisions. The focused Node command was rerun.

`cd viewer && node --test test/app-chat.test.js test/app-quiet.test.js test/app-live-restart.test.js`

```text
exit 0
      duration_ms: 13.332493
      type: 'test'
      ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"startup","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"startup","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:25:00.000Z","session":"wc-stall-worker","reason":"startup","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"stall","at":"1970-01-01T00:25:00.000Z","session":"wc-stall-worker","reason":"startup","step":2,"outcome":"stopped"}
    # Subtest: startup
    ok 4 - startup
      ---
      duration_ms: 13.853491
      type: 'test'
      ...
    1..4
ok 320 - old held helpers start a fresh stall and get the full five minutes
  ---
  duration_ms: 56.699284
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-lead","reason":"ended","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-lead","reason":"ended","step":2,"outcome":"card"}
# Subtest: old ended lead card reports only a queued lead outside restart hold
    # Subtest: waiting
    ok 1 - waiting
      ---
      duration_ms: 10.42235
      type: 'test'
      ...
    # Subtest: restart hold
    ok 2 - restart hold
      ---
      duration_ms: 11.886834
      type: 'test'
      ...
    # Subtest: no message
    ok 3 - no message
      ---
      duration_ms: 10.029718
      type: 'test'
      ...
    1..3
ok 321 - old ended lead card reports only a queued lead outside restart hold
  ---
  duration_ms: 32.977946
  type: 'test'
  ...
# Subtest: old recovered and limited agents and current cards keep their state
ok 322 - old recovered and limited agents and current cards keep their state
  ---
  duration_ms: 12.047192
  type: 'test'
  ...
# Subtest: old cards in archived or handed-off threads wait until reopened
    # Subtest: archived
    ok 1 - archived
      ---
      duration_ms: 20.300357
      type: 'test'
      ...
    # Subtest: handed_off
    ok 2 - handed_off
      ---
      duration_ms: 12.868674
      type: 'test'
      ...
    1..2
ok 323 - old cards in archived or handed-off threads wait until reopened
  ---
  duration_ms: 33.611649
  type: 'test'
  ...
1..323
# tests 400
# suites 0
# pass 400
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 15844.291306
```

`WHEELCHAIR_T4_SCREENSHOTS=/tmp/wc-1000/645649462bb5/wc-scratch-HMiIJx npm --prefix viewer run test:browser -- app-needs.spec.js app-threads.spec.js app-assistant-popup.spec.js`

```text
exit 0
  ✓  175 [chromium] › test/app-assistant-popup.spec.js:1698:1 › project lead popup Following list keeps focus inside overlay across open, async load, and refresh on mobile (522ms)
  ✓  176 [chromium] › test/app-assistant-popup.spec.js:1762:1 › project lead popup resets Following list when switching to Assistant and ignores Escape while shut (506ms)
  ✓  177 [chromium] › test/app-assistant-popup.spec.js:1814:1 › project lead popup Resume chat targets current conversation when switching projects with identical follow_update status (385ms)
  ✓  172 [chromium] › test/app-threads.spec.js:1472:3 › sign-in waiting line › Antigravity displays real quota resets separately from background retries (4.4s)
  ✓  178 [chromium] › test/app-assistant-popup.spec.js:1863:1 › popup Followed threads dropdown shows active delegation badge, finish label, and Stop button removes it (438ms)
  ✓  180 [chromium] › test/app-assistant-popup.spec.js:1929:1 › popup project-lead chat renders delegation_finished notice with summary (433ms)
  ✓  179 [chromium] › test/app-threads.spec.js:1508:3 › threads sidebar controls › 1: project collapse preserves focus, attention and state (470ms)
  ✓  182 [chromium] › test/app-threads.spec.js:1534:3 › threads sidebar controls › 2: project collapse and sort synchronize across tabs (360ms)
  ✓  181 [chromium] › test/app-assistant-popup.spec.js:1980:1 › popup project-lead chat shows Kimi transcript warning text and never Finished (533ms)
  ✓  183 [chromium] › test/app-threads.spec.js:1548:3 › threads sidebar controls › 3: search filters visible text and temporarily expands projects (484ms)
  ✓  184 [chromium] › test/app-assistant-popup.spec.js:2020:3 › popup Followed threads Stop race › popup Followed threads Stop discards stale in-flight GET and sends a fresh GET (774ms)
  ✓  185 [chromium] › test/app-threads.spec.js:1581:3 › threads sidebar controls › 4: package searches use displayed member status and archived coordinator state (484ms)
  ✓  186 [chromium] › test/app-assistant-popup.spec.js:2097:3 › popup Followed threads Stop race › popup Followed threads dropdown wraps 120-char finish with 60-char word and 100-char boundary note at 390x844 @firefox (393ms)
  ✓  188 [chromium] › test/app-assistant-popup.spec.js:2179:3 › popup Followed threads Stop race › popup Followed threads header is 39-41px tall on phone (390x844) with 36px+ refresh and close buttons @firefox (415ms)
  ✓  189 [chromium] › test/app-assistant-popup.spec.js:2238:1 › 7. scheduled alerts and replies alone light the project lead unread dot (1.9s)
(node:2253070) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
  ✓  187 [chromium] › test/app-threads.spec.js:1633:3 › threads sidebar controls › 5: polling preserves search value and focus (5.5s)
  ✓  191 [chromium] › test/app-threads.spec.js:1642:3 › threads sidebar controls › 6: sort orders groups and members and persists (287ms)
  ✓  192 [chromium] › test/app-threads.spec.js:1664:3 › threads sidebar controls › working threads and their projects rise while agents are mid-turn (5.5s)
  ✓  190 [firefox-tagged] › test/app-assistant-popup.spec.js:559:7 › assistant pop-up › configuration wait on desktop › shows why the assistant cannot start above the composer, only while it waits on Settings → Models @firefox (8.1s)
  ✓  193 [chromium] › test/app-threads.spec.js:1686:3 › threads sidebar controls › 7: controls follow desktop sidebar collapse and fit mobile (476ms)
  ✓  195 [chromium] › test/app-threads.spec.js:1708:3 › board lane visibility in threads › default hidden lanes omit threads, stubs, and empty project leads (248ms)
  ✓  196 [chromium] › test/app-threads.spec.js:1719:3 › board lane visibility in threads › started threads and packages sort above newer unopened Up next stubs (333ms)
  ✓  197 [chromium] › test/app-threads.spec.js:1749:3 › board lane visibility in threads › lane toggles show backlog and someday and hide active (208ms)
  ✓  198 [chromium] › test/app-threads.spec.js:1758:3 › board lane visibility in threads › needs you keeps hidden threads and their package visible (226ms)
  ✓  199 [chromium] › test/app-threads.spec.js:1771:3 › board lane visibility in threads › needs you project lead retains collapsed section and suppresses empty state (295ms)
  ✓  200 [chromium] › test/app-threads.spec.js:1786:3 › board lane visibility in threads › search and archived view ignore lane visibility (224ms)
  ✓  201 [chromium] › test/app-threads.spec.js:1796:3 › board lane visibility in threads › sidebar retains currently open thread in unchecked lane (182ms)
  ✓  202 [chromium] › test/app-threads.spec.js:1802:3 › board lane visibility in threads › empty message distinguishes filtered threads from no open threads (266ms)
  ✓  203 [chromium] › test/app-threads.spec.js:1810:3 › board lane visibility in threads › pinned assistant row keeps a blue dot beside its amber needs you badge while lead and thread rows stay amber (214ms)
  ✓  204 [chromium] › test/app-threads.spec.js:1851:3 › board lane visibility in threads › thread queue hold suppresses stopped control, holds composer/Send now, and restores stopped control when settled (782ms)
  ✓  205 [chromium] › test/app-threads.spec.js:1915:3 › follow-up scope disclosure › 1, 3, 4: phone keyboard disclosure, exact accessible text and redraw (2.8s)
  ✓  194 [firefox-tagged] › test/app-assistant-popup.spec.js:559:7 › assistant pop-up › configuration wait on phone › shows why the assistant cannot start above the composer, only while it waits on Settings → Models @firefox (6.6s)
  ✓  207 [firefox-tagged] › test/app-assistant-popup.spec.js:769:7 › assistant pop-up › launcher placement › fits navigation at 320px @firefox (821ms)
  ✓  208 [firefox-tagged] › test/app-assistant-popup.spec.js:769:7 › assistant pop-up › launcher placement › fits navigation at 390px @firefox (797ms)
  ✓  206 [chromium] › test/app-threads.spec.js:1939:3 › follow-up scope disclosure › 2: desktop active choices and separately answered confirmation keep the scope (2.6s)
  ✓  209 [firefox-tagged] › test/app-assistant-popup.spec.js:769:7 › assistant pop-up › launcher placement › fits navigation at 1280px @firefox (646ms)
  ✓  210 [chromium] › test/app-threads.spec.js:1955:3 › follow-up scope disclosure › 5 and 6: scoped and plain choices and own words submit separately (724ms)
  ✓  212 [chromium] › test/app-threads.spec.js:1970:3 › follow-up scope disclosure › 7: add, prose and repeat reuse text, plus long unbroken text wraps (548ms)
  ✓  213 [chromium] › test/app-threads.spec.js:1992:3 › follow-up scope disclosure › 10: short copy and legacy scopes set the up-front consequence (359ms)
  ✓  211 [firefox-tagged] › test/app-assistant-popup.spec.js:806:5 › assistant pop-up › launcher placement › late availability and changing counts update the sticky offset @firefox (1.4s)
  ✓  214 [chromium] › test/app-threads.spec.js:2004:3 › follow-up scope disclosure › 9: an invalid or unusable scope shows no disclosure and leaves the choices alone (429ms)

  ✓  215 [firefox-tagged] › test/app-assistant-popup.spec.js:852:5 › assistant pop-up › launcher placement › conversation links and latest jump remain reachable above the composer @firefox (1.8s)
  ✓  216 [chromium] › test/app-threads.spec.js:2016:1 › chat opens the reported draft, relative, canonical, and Codex links (1.7s)
(node:2269041) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
  ✓  217 [firefox-tagged] › test/app-assistant-popup.spec.js:920:5 › assistant pop-up › launcher placement › keeps an open conversation across the breakpoint and returns focus @firefox (1.1s)
  ✓  219 [firefox-tagged] › test/app-assistant-popup.spec.js:982:5 › assistant pop-up › phone › opens as a sheet covering nearly the screen, with a close control @firefox (639ms)
  ✓  220 [firefox-tagged] › test/app-assistant-popup.spec.js:1004:5 › assistant pop-up › desktop › opens as a side panel and sends text to the assistant thread @firefox (2.0s)
  ✓  218 [firefox-tagged] › test/app-threads.spec.js:80:5 › phone › a jump-to-bottom button shows only when scrolled well up @firefox (2.8s)
  ✓  221 [firefox-tagged] › test/app-assistant-popup.spec.js:1116:1 › switching to the assistant reveals only the first unread notice @firefox (998ms)
  ✓  222 [firefox-tagged] › test/app-threads.spec.js:95:5 › phone › jumps back to an unanswered decision buried by later messages @firefox (2.5s)
  ✓  224 [firefox-tagged] › test/app-threads.spec.js:118:5 › phone › a visible pinned offer needs no jump until the pins are folded @firefox (611ms)
  ✓  225 [firefox-tagged] › test/app-threads.spec.js:185:5 › phone › the nav stays at the top of a long thread @firefox (469ms)
  ✓  223 [firefox-tagged] › test/app-assistant-popup.spec.js:1155:1 › popup keeps a delayed older notice unread until opening reveals it @firefox (3.4s)
  ✓  226 [firefox-tagged] › test/app-threads.spec.js:198:5 › phone › list: last written-in first (agent activity does not reorder), stubs marked, archived behind a filter @firefox (815ms)
  ✓  227 [firefox-tagged] › test/app-assistant-popup.spec.js:2097:3 › popup Followed threads Stop race › popup Followed threads dropdown wraps 120-char finish with 60-char word and 100-char boundary note at 390x844 @firefox (715ms)
  ✓  228 [firefox-tagged] › test/app-threads.spec.js:255:5 › phone › on a phone the way back from Archived stays on screen @firefox (778ms)
  ✓  229 [firefox-tagged] › test/app-assistant-popup.spec.js:2179:3 › popup Followed threads Stop race › popup Followed threads header is 39-41px tall on phone (390x844) with 36px+ refresh and close buttons @firefox (832ms)
  ✓  230 [firefox-tagged] › test/app-threads.spec.js:390:5 › phone › an archived thread draws a diagram read from its branch, read-only @firefox (1.1s)
  ✓  231 [firefox-tagged] › test/app-threads.spec.js:622:5 › phone › pinned build tasks expand, retain focus and survive replacement @firefox (2.9s)
  ✓  232 [firefox-tagged] › test/app-threads.spec.js:981:5 › phone › dead lead offers Restart; archive asks to confirm @firefox (954ms)
  ✓  233 [firefox-tagged] › test/app-threads.spec.js:1261:5 › phone › pinned cards stay under the header in a long thread and fold to one line @firefox (1.4s)
  ✓  234 [firefox-tagged] › test/app-threads.spec.js:80:5 › desktop › a jump-to-bottom button shows only when scrolled well up @firefox (1.6s)
  ✓  235 [firefox-tagged] › test/app-threads.spec.js:95:5 › desktop › jumps back to an unanswered decision buried by later messages @firefox (2.4s)
  ✓  236 [firefox-tagged] › test/app-threads.spec.js:118:5 › desktop › a visible pinned offer needs no jump until the pins are folded @firefox (521ms)
  ✓  237 [firefox-tagged] › test/app-threads.spec.js:185:5 › desktop › the nav stays at the top of a long thread @firefox (370ms)
  ✓  238 [firefox-tagged] › test/app-threads.spec.js:198:5 › desktop › list: last written-in first (agent activity does not reorder), stubs marked, archived behind a filter @firefox (593ms)
  ✓  239 [firefox-tagged] › test/app-threads.spec.js:255:5 › desktop › on a phone the way back from Archived stays on screen @firefox (615ms)
  ✓  240 [firefox-tagged] › test/app-threads.spec.js:390:5 › desktop › an archived thread draws a diagram read from its branch, read-only @firefox (879ms)
  ✓  241 [firefox-tagged] › test/app-threads.spec.js:622:5 › desktop › pinned build tasks expand, retain focus and survive replacement @firefox (2.6s)
  ✓  242 [firefox-tagged] › test/app-threads.spec.js:981:5 › desktop › dead lead offers Restart; archive asks to confirm @firefox (888ms)
  ✓  243 [firefox-tagged] › test/app-threads.spec.js:1261:5 › desktop › pinned cards stay under the header in a long thread and fold to one line @firefox (1.6s)
  ✓  244 [firefox-tagged] › test/app-threads.spec.js:1319:3 › the round divider and its earlier round span the chat on phone @firefox (1.1s)
  ✓  245 [firefox-tagged] › test/app-threads.spec.js:1319:3 › the round divider and its earlier round span the chat on desktop @firefox (472ms)
  ✓  246 [firefox-tagged] › test/app-threads.spec.js:1384:3 › verification gap dropdown › phone verification gap detail fits without horizontal overflow @firefox (546ms)

  246 passed (3.9m)
```

`node test-support/pick-tests.js --base 7794a9b68007015335d12d2e40895a59f824e03a`

```text
exit 0
node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node
node test-support/supervised-run.js --timeout-ms 3600000 --label viewer-browser -- node test-support/cached-run.js --suite viewer-browser
node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine -- machine/test/lead-input.test.js machine/test/name-guard.test.js
```

`node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node`

```text
exit 1
  PASS viewer/test/app-asides.test.js (2.7s) [93/171]
  PASS viewer/test/app-handoff-restart.test.js (2.9s) [94/171]
  PASS viewer/test/app-edit-stub.test.js (2.7s) [95/171]
  PASS viewer/test/app-remove-project.test.js (2.8s) [96/171]
  PASS viewer/test/app-openrouter-settings.test.js (2.5s) [97/171]
  PASS viewer/test/app-agy-cold-restart.test.js (2.6s) [98/171]
  PASS viewer/test/project-setup.test.js (2.6s) [99/171]
  PASS viewer/test/app-handoff-import.test.js (2.7s) [100/171]
  PASS viewer/test/project-board.test.js (2.6s) [101/171]
  PASS viewer/test/app-verification-options.test.js (2.5s) [102/171]
  PASS viewer/test/app-archive-confirmed-gaps.test.js (2.4s) [103/171]
  PASS viewer/test/app-project-lead-helpers.test.js (2.3s) [104/171]
  PASS viewer/test/app-diagram-sensitivity.test.js (2.2s) [105/171]
  PASS viewer/test/app-project-follow-delivery.test.js (2.5s) [106/171]
  PASS viewer/test/app-thread-list.test.js (2.2s) [107/171]
  PASS viewer/test/app-follow-through.test.js (2.4s) [108/171]
  PASS viewer/test/app-post-verify.test.js (2.3s) [109/171]
  PASS viewer/test/app-lessons.test.js (2.4s) [110/171]
  PASS viewer/test/app-shared-tools-setting.test.js (2.1s) [111/171]
  PASS viewer/test/app-restart-queue.test.js (2.3s) [112/171]
  PASS viewer/test/app-archive-confirmed.test.js (2.6s) [113/171]
  PASS viewer/test/app-lead-messages.test.js (2.5s) [114/171]
  PASS viewer/test/minimal-manifest.test.js (1.0s) [115/171]
  PASS viewer/test/app-comparison-workflow-integration.test.js (1.8s) [116/171]
  PASS viewer/test/app-repo-law.test.js (1.8s) [117/171]
  PASS viewer/test/theme.test.js (2.0s) [118/171]
  PASS viewer/test/app-internal-agents.test.js (1.9s) [119/171]
  PASS viewer/test/app-compaction.test.js (1.8s) [120/171]
  PASS viewer/test/app-machines.test.js (1.8s) [121/171]
  PASS viewer/test/background-completion.test.js (1.7s) [122/171]
  PASS viewer/test/app-terminal-typing-integration.test.js (1.5s) [123/171]
  PASS viewer/test/app-restart-routing.test.js (1.6s) [124/171]
  PASS viewer/test/app-project-tools.test.js (1.6s) [125/171]
  PASS viewer/test/project-lead-memory.test.js (1.6s) [126/171]
  PASS viewer/test/pages-r3.test.js (1.2s) [127/171]
  PASS viewer/test/app-pr-ci-wait.test.js (1.3s) [128/171]
  PASS viewer/test/app-project-delegation-ui.test.js (1.6s) [129/171]
  PASS viewer/test/app-message-start-recovery.test.js (1.6s) [130/171]
  PASS viewer/test/app-kimi-settings.test.js (1.3s) [131/171]
  PASS viewer/test/app-aside-retirement-integration.test.js (1.3s) [132/171]
  PASS viewer/test/app-chat-codex-tail.test.js (1.4s) [133/171]
  PASS viewer/test/app-slug.test.js (1.3s) [134/171]
  PASS viewer/test/app-lead-succession-routing.test.js (1.3s) [135/171]
  PASS viewer/test/app-comparisons.test.js (1.1s) [136/171]
  PASS viewer/test/app-lessons-history.test.js (1.4s) [137/171]
  PASS viewer/test/app-thread-helpers.test.js (1.1s) [138/171]
  PASS viewer/test/graph-auto-layout.test.js (1.2s) [139/171]
  PASS viewer/test/app-kept-files.test.js (0.9s) [140/171]
  PASS viewer/test/app-merged.test.js (1.1s) [141/171]
  PASS viewer/test/app-gallery-recovery.test.js (0.9s) [142/171]
  PASS viewer/test/app-chat-tail.test.js (0.9s) [143/171]
  PASS viewer/test/app-codex-stop.test.js (0.9s) [144/171]
  PASS viewer/test/app-succession-policy.test.js (0.9s) [145/171]
  PASS viewer/test/app-try.test.js (0.9s) [146/171]
  PASS viewer/test/background.test.js (0.9s) [147/171]
  PASS viewer/test/project-lead-handoffs.test.js (0.8s) [148/171]
  PASS viewer/test/app-signin-diagnosis.test.js (1.0s) [149/171]
  PASS viewer/test/app-follow-through-quota.test.js (0.6s) [150/171]
  PASS viewer/test/app-reach.test.js (0.6s) [151/171]
  PASS viewer/test/app-auto-update.test.js (0.6s) [152/171]
  PASS viewer/test/app-queue-watchdog.test.js (0.6s) [153/171]
  PASS viewer/test/app-permit.test.js (0.6s) [154/171]
  PASS viewer/test/app-openrouter-usage.test.js (0.5s) [155/171]
  PASS viewer/test/app-mockup-access.test.js (0.5s) [156/171]
  PASS viewer/test/app-lead-receipt-limits.test.js (0.5s) [157/171]
  PASS viewer/test/app-thread-storage.test.js (0.5s) [158/171]
  PASS viewer/test/app-project-schedule.test.js (0.5s) [159/171]
  PASS viewer/test/app-session-history.test.js (0.4s) [160/171]
  PASS viewer/test/app-lead-list.test.js (0.4s) [161/171]
  PASS viewer/test/project-lead-known-paths.test.js (0.4s) [162/171]
  PASS viewer/test/app-agents.test.js (0.4s) [163/171]
  PASS viewer/test/app-openrouter-hub.test.js (0.4s) [164/171]
  PASS viewer/test/app-comparison-verifier-delivery.test.js (0.3s) [165/171]
  PASS viewer/test/app-kimi-hub.test.js (0.3s) [166/171]
  PASS viewer/test/app-kimi-archive.test.js (0.4s) [167/171]
  PASS viewer/test/app-check-card.test.js (0.3s) [168/171]
  PASS viewer/test/app-activity.test.js (0.3s) [169/171]
  PASS viewer/test/app-rounds.test.js (0.2s) [170/171]
  PASS viewer/test/app-questions.test.js (0.2s) [171/171]
[cache] viewer-node: 163 passed, 8 failed, 42 cached
```

`node test-support/supervised-run.js --timeout-ms 3600000 --label viewer-browser -- node test-support/cached-run.js --suite viewer-browser`

```text
exit 1

  4 failed
    [chromium] › test/app-mockups.spec.js:829:3 › Files links and full-size returns › a reply's Open full size opens the popup on that screen and version and returns to the same reply; the old picture URL still returns there; Files links open the original cards
    [chromium] › test/app-mockups.spec.js:1222:5 › approval group, desktop › an imported approval shows its public state and agreed version, not the synthesized answered flag
    [chromium] › test/app-mockups.spec.js:1278:5 › Check once built on the real chat, phone › the stored reply renders and, from an older row, Mockups, history and new messages keep the row and focus @firefox
    [chromium] › test/app-mockups.spec.js:1278:5 › Check once built on the real chat, desktop › the stored reply renders and, from an older row, Mockups, history and new messages keep the row and focus @firefox
  164 passed (10.1m)
  PASS viewer/test/app-assistant-popup.spec.js (197.4s) [9/80]
  PASS viewer/test/app-thread-header-menu.spec.js (173.2s) [10/80]
  PASS viewer/test/app-views.spec.js (155.2s) [11/80]
  PASS viewer/test/app-thread-helpers.spec.js (157.9s) [12/80]
  PASS viewer/test/app-project-lead.spec.js (96.6s) [13/80]
  PASS viewer/test/app-agents-decks.spec.js (128.8s) [14/80]
  PASS viewer/test/browser.spec.js (92.1s) [15/80]
  PASS viewer/test/app-chat-stability.spec.js (111.5s) [16/80]
  PASS viewer/test/app-picture-zoom.spec.js (101.4s) [17/80]
  PASS viewer/test/app-voice.spec.js (103.8s) [18/80]
  PASS viewer/test/background-rendering.spec.js (73.9s) [19/80]
  PASS viewer/test/app-project-tools.spec.js (95.9s) [20/80]
  PASS viewer/test/app-settings.spec.js (95.6s) [21/80]
  PASS viewer/test/app-ui.spec.js (72.2s) [22/80]
  PASS viewer/test/app-spot-comment.spec.js (63.2s) [23/80]
  PASS viewer/test/app-command-card.spec.js (67.5s) [24/80]
  PASS viewer/test/app-harnesses.spec.js (70.1s) [25/80]
  PASS viewer/test/theme-rendering.spec.js (45.0s) [26/80]
  PASS viewer/test/app-multi-repo.spec.js (45.5s) [27/80]
  PASS viewer/test/app-terminal-controls.spec.js (43.9s) [28/80]
  PASS viewer/test/app-project-board.spec.js (37.4s) [29/80]
  PASS viewer/test/app-send-now.spec.js (42.2s) [30/80]
  PASS viewer/test/app-project-schedule.spec.js (35.2s) [31/80]
  PASS viewer/test/problem-report.spec.js (37.5s) [32/80]
  PASS viewer/test/app-try.spec.js (34.0s) [33/80]
  PASS viewer/test/app-merged.spec.js (33.0s) [34/80]
  PASS viewer/test/app-accounts.spec.js (29.0s) [35/80]
  PASS viewer/test/theme-editor.spec.js (28.7s) [36/80]
  PASS viewer/test/app-assistant.spec.js (29.4s) [37/80]
  PASS viewer/test/app-handoff.spec.js (29.4s) [38/80]
  PASS viewer/test/app-private-secret-card.spec.js (26.6s) [39/80]
  PASS viewer/test/app-thread-search.spec.js (26.9s) [40/80]
  PASS viewer/test/background-editor.spec.js (21.6s) [41/80]
  PASS viewer/test/app-remove-project.spec.js (19.5s) [42/80]
  PASS viewer/test/app-screenshot-view.spec.js (16.1s) [43/80]
  PASS viewer/test/app-verification-options.spec.js (20.1s) [44/80]
  PASS viewer/test/background-settings-surfaces.spec.js (16.8s) [45/80]
  PASS viewer/test/run.spec.js (17.6s) [46/80]
  PASS viewer/test/app-asides.spec.js (16.9s) [47/80]
  PASS viewer/test/app-diagrams-uploads.spec.js (15.0s) [48/80]
  PASS viewer/test/app-settings-hold.spec.js (13.2s) [49/80]
  PASS viewer/test/app-pictures.spec.js (14.4s) [50/80]
  PASS viewer/test/app-packages.spec.js (14.3s) [51/80]
  PASS viewer/test/app-new-thread.spec.js (13.7s) [52/80]
  PASS viewer/test/app-mockup-png.spec.js (11.4s) [53/80]
  PASS viewer/test/app-edit-stub.spec.js (13.9s) [54/80]
  PASS viewer/test/project-setup.spec.js (12.0s) [55/80]
  PASS viewer/test/app-take-back.spec.js (11.5s) [56/80]
  PASS viewer/test/app-check-card.spec.js (11.2s) [57/80]
  PASS viewer/test/app-files-followup.spec.js (11.0s) [58/80]
  PASS viewer/test/touch.spec.js (10.5s) [59/80]
  PASS viewer/test/app-hidden-tabs.spec.js (11.2s) [60/80]
  PASS viewer/test/app-updates.spec.js (11.4s) [61/80]
  PASS viewer/test/app-doc.spec.js (11.0s) [62/80]
  PASS viewer/test/app-assistant-phone.spec.js (10.2s) [63/80]
  PASS viewer/test/app-picture-download.spec.js (9.6s) [64/80]
  PASS viewer/test/app-lessons.spec.js (9.7s) [65/80]
  PASS viewer/test/app-diagram-sensitivity.spec.js (9.9s) [66/80]
  PASS viewer/test/app-files.spec.js (7.7s) [67/80]
  PASS viewer/test/app-sudo.spec.js (9.1s) [68/80]
  PASS viewer/test/app-drafts.spec.js (6.4s) [69/80]
  PASS viewer/test/background-network.spec.js (7.1s) [70/80]
  PASS viewer/test/app-reach.spec.js (3.0s) [71/80]
  PASS viewer/test/app-repo-law.spec.js (3.5s) [72/80]
  PASS viewer/test/app-pr-ci-wait.spec.js (3.4s) [73/80]
  PASS viewer/test/pages.spec.js (4.7s) [74/80]
  PASS viewer/test/app-peer-lines.spec.js (2.5s) [75/80]
  PASS viewer/test/app-permit.spec.js (2.6s) [76/80]
  PASS viewer/test/check-reorder.spec.js (4.1s) [77/80]
  PASS viewer/test/app-archive-handoff.spec.js (3.6s) [78/80]
  PASS viewer/test/app-post-verify.spec.js (3.4s) [79/80]
  PASS viewer/test/background-readiness.spec.js (3.0s) [80/80]
[cache] viewer-browser: 78 passed, 2 failed, 3 cached
```

`node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine -- machine/test/lead-input.test.js machine/test/name-guard.test.js`

```text
exit 0
[cache] machine: 0/2 cached (~0.0s CPU saved), 2 to run
  PASS machine/test/name-guard.test.js (4.2s) [1/2]
  PASS machine/test/lead-input.test.js (17.0s) [2/2]
[cache] machine: 2 passed, 0 failed, 0 cached
```

### Node files rerun individually

`viewer/test/app-hub-planning-typing.test.js` in the picker run

```text
  FAIL viewer/test/app-hub-planning-typing.test.js (exit 1, 172.3s) [10/171]
ok 53 - live hub keeps transferred receipt uncertain while later identical chat is delivered
  ---
  duration_ms: 336.731745
  type: 'test'
  ...
# {"manual_ops":["acquire","batch","release"],"first_submit":"b3a188d0-e478-4632-9bdf-0af1dd6ba223","pause_refused":"30685694-969c-43d6-bf03-af2002075a20","later_settled":"30685694-969c-43d6-bf03-af2002075a20","later_settled_ms":287.9,"old_reply_ms":290.25,"old_held":"b3a188d0-e478-4632-9bdf-0af1dd6ba223"}
# Subtest: legacy worker retries a typing refusal using the same reservation
ok 54 - legacy worker retries a typing refusal using the same reservation
  ---
  duration_ms: 10.228662
  type: 'test'
  ...
# Subtest: manual transfer reconciliation does not reserve a later queue entry
ok 55 - manual transfer reconciliation does not reserve a later queue entry
  ---
  duration_ms: 6.398916
  type: 'test'
  ...
# Subtest: a proven no-effect typing refusal can migrate when its lead ends
ok 56 - a proven no-effect typing refusal can migrate when its lead ends
  ---
  duration_ms: 0.341203
  type: 'test'
  ...
# Subtest: after restart Archive preserves a missing exact receipt and settles later ordinary evidence on the same pane
ok 57 - after restart Archive preserves a missing exact receipt and settles later ordinary evidence on the same pane
  ---
  duration_ms: 68.435273
  type: 'test'
  ...
# restart Archive and callbacks: [["old","uncertain"],["other-pane","uncertain"],["later","delivered"]], receipt lookups=["submit-old"], 25.36 ms
1..57
# tests 57
# suites 0
# pass 55
# fail 2
# cancelled 0
# skipped 0
# todo 0
# duration_ms 172243.088919
```

`node --test viewer/test/app-hub-planning-typing.test.js`

```text
exit 0
# Subtest: exact transferred receipt preserves the original outside dispatch and refuses stale actions
ok 47 - exact transferred receipt preserves the original outside dispatch and refuses stale actions
  ---
  duration_ms: 1.092993
  type: 'test'
  ...
# Subtest: legacy running state cannot settle an exact transferred submission
ok 48 - legacy running state cannot settle an exact transferred submission
  ---
  duration_ms: 0.336424
  type: 'test'
  ...
# Subtest: a stale thread save cannot revive a transferred attempt or expose its receipt
ok 49 - a stale thread save cannot revive a transferred attempt or expose its receipt
  ---
  duration_ms: 0.478727
  type: 'test'
  ...
# Subtest: first typing batch reaches the machine while an unrelated hub thread lock is held
ok 50 - first typing batch reaches the machine while an unrelated hub thread lock is held
  ---
  duration_ms: 10.105523
  type: 'test'
  ...
# first key while thread lock held: risk=false, admission writes=0, machine arrival=0.56 ms
# first key while thread lock held: risk=true, admission writes=1, machine arrival=2.94 ms
# Subtest: archive retains only the admitted exact attempt while a manual reply is held
ok 51 - archive retains only the admitted exact attempt while a manual reply is held
  ---
  duration_ms: 15.047647
  type: 'test'
  ...
# Archive committed in 3.99 ms while manual reply was held; exact submit retained, paused-submit outside fence
# Subtest: a transferred in-flight receipt frees the slot for later identical chat
ok 52 - a transferred in-flight receipt frees the slot for later identical chat
  ---
  duration_ms: 38.700344
  type: 'test'
  ...
# Subtest: live hub keeps transferred receipt uncertain while later identical chat is delivered
ok 53 - live hub keeps transferred receipt uncertain while later identical chat is delivered
  ---
  duration_ms: 235.096656
  type: 'test'
  ...
# {"manual_ops":["acquire","batch","release"],"first_submit":"d108f370-d5cb-4bf6-894e-bac67931cef3","pause_refused":"49aab07d-8403-4591-a1c1-4ca9b9a8ea8c","later_settled":"49aab07d-8403-4591-a1c1-4ca9b9a8ea8c","later_settled_ms":221.93,"old_reply_ms":223.73,"old_held":"d108f370-d5cb-4bf6-894e-bac67931cef3"}
# Subtest: legacy worker retries a typing refusal using the same reservation
ok 54 - legacy worker retries a typing refusal using the same reservation
  ---
  duration_ms: 8.879825
  type: 'test'
  ...
# Subtest: manual transfer reconciliation does not reserve a later queue entry
ok 55 - manual transfer reconciliation does not reserve a later queue entry
  ---
  duration_ms: 3.784778
  type: 'test'
  ...
# Subtest: a proven no-effect typing refusal can migrate when its lead ends
ok 56 - a proven no-effect typing refusal can migrate when its lead ends
  ---
  duration_ms: 0.194212
  type: 'test'
  ...
# Subtest: after restart Archive preserves a missing exact receipt and settles later ordinary evidence on the same pane
ok 57 - after restart Archive preserves a missing exact receipt and settles later ordinary evidence on the same pane
  ---
  duration_ms: 26.447719
  type: 'test'
  ...
# restart Archive and callbacks: [["old","uncertain"],["other-pane","uncertain"],["later","delivered"]], receipt lookups=["submit-old"], 8.25 ms
1..57
# tests 57
# suites 0
# pass 57
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 46050.0568
```

`viewer/test/lifecycle.test.js` in the picker run

```text
  FAIL viewer/test/lifecycle.test.js (exit 1, 87.5s) [11/171]
ok 28 - --rotate-token prints the new prefixed bookmark for a current server
  ---
  duration_ms: 4099.741134
  type: 'test'
  ...
# Subtest: shutdown releases the port before it removes only its own .server record
ok 29 - shutdown releases the port before it removes only its own .server record
  ---
  duration_ms: 2202.898944
  type: 'test'
  ...
# Subtest: --stop leaves .server removal to the exiting server
ok 30 - --stop leaves .server removal to the exiting server
  ---
  duration_ms: 6740.749392
  type: 'test'
  ...
# Subtest: a starter that loses the freed port registers through the new holder
not ok 31 - a starter that loses the freed port registers through the new holder
  ---
  duration_ms: 9085.062362
  type: 'test'
  location: '<worktree>/viewer/test/lifecycle.test.js:452:1'
  failureType: 'unhandledRejection'
  error: 'server was not ready: '
  code: 'ERR_TEST_FAILURE'
  stack: |-
    Timeout._onTimeout (<worktree>/viewer/test/lifecycle.test.js:35:43)
    listOnTimeout (node:internal/timers:585:17)
    process.processTimers (node:internal/timers:521:7)
  ...
1..31
# tests 31
# suites 0
# pass 29
# fail 2
# cancelled 0
# skipped 0
# todo 0
# duration_ms 86606.589861
```

`node --test viewer/test/lifecycle.test.js`

```text
exit 0
ok 20 - --service gives up after three takeovers
  ---
  duration_ms: 477.171781
  type: 'test'
  ...
# Subtest: a post-bind .server rename failure rolls back listener and record
ok 21 - a post-bind .server rename failure rolls back listener and record
  ---
  duration_ms: 52.957295
  type: 'test'
  ...
# Subtest: --open waits a closing server out and succeeds
ok 22 - --open waits a closing server out and succeeds
  ---
  duration_ms: 115.624117
  type: 'test'
  ...
# Subtest: only localhost and served origins write, and serve false prints localhost
ok 23 - only localhost and served origins write, and serve false prints localhost
  ---
  duration_ms: 109.133506
  type: 'test'
  ...
# Subtest: --url never listens and reports the running token after a timed-out rotation
ok 24 - --url never listens and reports the running token after a timed-out rotation
  ---
  duration_ms: 7072.511267
  type: 'test'
  ...
# Subtest: --rotate-token refuses an old-version holder and leaves it running
ok 25 - --rotate-token refuses an old-version holder and leaves it running
  ---
  duration_ms: 44.634017
  type: 'test'
  ...
# Subtest: --register-plan retries a silent holder until it registers through it
ok 26 - --register-plan retries a silent holder until it registers through it
  ---
  duration_ms: 1262.34536
  type: 'test'
  ...
# Subtest: --rotate-token waits for shutdown and leaves .server removal to the server
ok 27 - --rotate-token waits for shutdown and leaves .server removal to the server
  ---
  duration_ms: 150.887688
  type: 'test'
  ...
# Subtest: --rotate-token prints the new prefixed bookmark for a current server
ok 28 - --rotate-token prints the new prefixed bookmark for a current server
  ---
  duration_ms: 152.673678
  type: 'test'
  ...
# Subtest: shutdown releases the port before it removes only its own .server record
ok 29 - shutdown releases the port before it removes only its own .server record
  ---
  duration_ms: 54.893644
  type: 'test'
  ...
# Subtest: --stop leaves .server removal to the exiting server
ok 30 - --stop leaves .server removal to the exiting server
  ---
  duration_ms: 148.586771
  type: 'test'
  ...
# Subtest: a starter that loses the freed port registers through the new holder
ok 31 - a starter that loses the freed port registers through the new holder
  ---
  duration_ms: 549.643858
  type: 'test'
  ...
1..31
# tests 31
# suites 0
# pass 31
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 27368.248018
```

`viewer/test/app-snapshot.test.js` in the picker run

```text
  FAIL viewer/test/app-snapshot.test.js (exit 1, 69.5s) [12/171]
  ...
# Subtest: startup seeding uses one body read and serializes concurrent save and delete
ok 30 - startup seeding uses one body read and serializes concurrent save and delete
  ---
  duration_ms: 394.157493
  type: 'test'
  ...
# Subtest: enumerated disappearance notifies once across scans and failed enumeration preserves entries
ok 31 - enumerated disappearance notifies once across scans and failed enumeration preserves entries
  ---
  duration_ms: 182.186362
  type: 'test'
  ...
# Subtest: batch callers join before checks and share one pending successor
ok 32 - batch callers join before checks and share one pending successor
  ---
  duration_ms: 335.30052
  type: 'test'
  ...
# Subtest: failed reconciliation drains scheduled reads before pending pass begins
ok 33 - failed reconciliation drains scheduled reads before pending pass begins
  ---
  duration_ms: 600.059107
  type: 'test'
  ...
# Subtest: single polling read checks identity without enumerating the directory
ok 34 - single polling read checks identity without enumerating the directory
  ---
  duration_ms: 308.217516
  type: 'test'
  ...
1..34
# tests 34
# suites 0
# pass 33
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 68951.597822
```

`node --test viewer/test/app-snapshot.test.js`

```text
exit 0
ok 23 - in-flight caller mutation before rename completes does not alter committed or cached snapshot
  ---
  duration_ms: 2.937205
  type: 'test'
  ...
# Subtest: post-rename external replacement bypasses fast path and post-rename stat failure keeps write and observers intact
ok 24 - post-rename external replacement bypasses fast path and post-rename stat failure keeps write and observers intact
  ---
  duration_ms: 3.205659
  type: 'test'
  ...
# Subtest: delayed old stat and ENOENT races do not evict newer entries, emit false deletes, or resurrect deleted threads
ok 25 - delayed old stat and ENOENT races do not evict newer entries, emit false deletes, or resurrect deleted threads
  ---
  duration_ms: 4.571895
  type: 'test'
  ...
# Subtest: write and delete of archive larger than cache leaves bounded cache and zero retained read metadata
ok 26 - write and delete of archive larger than cache leaves bounded cache and zero retained read metadata
  ---
  duration_ms: 16.843235
  type: 'test'
  ...
# Subtest: shouldPublish runs after temp handle setup immediately before rename, and deleteThread emits afterThreadDelete if later cleanup fails
ok 27 - shouldPublish runs after temp handle setup immediately before rename, and deleteThread emits afterThreadDelete if later cleanup fails
  ---
  duration_ms: 2.782849
  type: 'test'
  ...
# Subtest: polling index reconciles overlapping external changes and recovers malformed bodies
ok 28 - polling index reconciles overlapping external changes and recovers malformed bodies
  ---
  duration_ms: 4.592485
  type: 'test'
  ...
# Subtest: shared read and list update gates drain on failure and bound admission
ok 29 - shared read and list update gates drain on failure and bound admission
  ---
  duration_ms: 61.266929
  type: 'test'
  ...
# Subtest: startup seeding uses one body read and serializes concurrent save and delete
ok 30 - startup seeding uses one body read and serializes concurrent save and delete
  ---
  duration_ms: 4.937074
  type: 'test'
  ...
# Subtest: enumerated disappearance notifies once across scans and failed enumeration preserves entries
ok 31 - enumerated disappearance notifies once across scans and failed enumeration preserves entries
  ---
  duration_ms: 1.815717
  type: 'test'
  ...
# Subtest: batch callers join before checks and share one pending successor
ok 32 - batch callers join before checks and share one pending successor
  ---
  duration_ms: 1.501265
  type: 'test'
  ...
# Subtest: failed reconciliation drains scheduled reads before pending pass begins
ok 33 - failed reconciliation drains scheduled reads before pending pass begins
  ---
  duration_ms: 4.569982
  type: 'test'
  ...
# Subtest: single polling read checks identity without enumerating the directory
ok 34 - single polling read checks identity without enumerating the directory
  ---
  duration_ms: 1.544628
  type: 'test'
  ...
1..34
# tests 34
# suites 0
# pass 34
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 27310.059683
```

`viewer/test/app-native-pilot.test.js` in the picker run

```text
  FAIL viewer/test/app-native-pilot.test.js (exit 1, 134.6s) [13/171]
    ok 1 - any provider
      ---
      duration_ms: 2610.061522
      type: 'test'
      ...
    # Subtest: explicit provider
    ok 2 - explicit provider
      ---
      duration_ms: 160.869769
      type: 'test'
      ...
    1..2
ok 11 - native helper placement can move an unpinned request to another provider and preserves an explicit pin
  ---
  duration_ms: 2772.004828
  type: 'test'
  ...
# stall {"thread":"t5","at":"2026-12-26T13:09:24.590Z","session":"wc-t5-ver","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"t5","at":"2026-12-26T13:09:24.591Z","session":"wc-t5-ver","reason":"turn_failed","step":1,"outcome":"told"}
# stall {"thread":"t5","at":"2026-12-26T13:09:24.789Z","session":"wc-t5-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"t5","at":"2026-12-26T13:09:24.859Z","session":"wc-t5-lead","reason":"turn_failed","step":2,"outcome":"card"}
# stall {"thread":"t6","at":"2026-12-26T13:09:25.175Z","session":"wc-t6-lead","reason":"startup","step":0,"outcome":"reported"}
# stall {"thread":"t6","at":"2026-12-26T13:09:25.175Z","session":"wc-t6-lead","reason":"startup","step":2,"outcome":"card"}
# stall {"thread":"t7","at":"2026-12-26T13:09:25.323Z","session":"wc-t7-ver","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"t7","at":"2026-12-26T13:09:25.324Z","session":"wc-t7-ver","reason":"turn_failed","step":1,"outcome":"told"}
# Subtest: native Antigravity refusal follow-up, pre-emption, dedupe, fast receipt, exhaustion and exceptions
ok 12 - native Antigravity refusal follow-up, pre-emption, dedupe, fast receipt, exhaustion and exceptions
  ---
  duration_ms: 2968.216671
  type: 'test'
  ...
1..12
# tests 32
# suites 0
# pass 31
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 130934.599092
```

`node --test viewer/test/app-native-pilot.test.js`

```text
exit 0
ok 9 - native helper limit uses the immediate stop ladder and keeps checkout and private messages
  ---
  duration_ms: 67.440661
  type: 'test'
  ...
# stall {"thread":"native-usage","at":"2030-02-01T12:01:00.000Z","session":"wc-native-usage-worker","reason":"limit","step":0,"outcome":"reported"}
# stall {"thread":"native-usage","at":"2030-02-01T12:01:00.000Z","session":"wc-native-usage-worker","reason":"limit","step":1,"outcome":"told"}
# stall {"thread":"native-usage","at":"2030-02-01T12:01:00.000Z","session":"wc-native-usage-worker","reason":"limit","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"native-usage","at":"2030-02-01T12:01:00.000Z","session":"wc-native-usage-worker","reason":"limit","step":2,"outcome":"stopped"}
# Subtest: native limit waits for a verifier avoidance constraint or an unanswerable placement
    # Subtest: unavailable inventory
    ok 1 - unavailable inventory
      ---
      duration_ms: 31.44107
      type: 'test'
      ...
    # Subtest: avoided provider
    ok 2 - avoided provider
      ---
      duration_ms: 15.021637
      type: 'test'
      ...
    # Subtest: unanswerable tier
    ok 3 - unanswerable tier
      ---
      duration_ms: 14.527661
      type: 'test'
      ...
    1..3
ok 10 - native limit waits for a verifier avoidance constraint or an unanswerable placement
  ---
  duration_ms: 61.601448
  type: 'test'
  ...
# stall {"thread":"native-usage","at":"2030-02-01T12:00:00.000Z","session":"wc-native-usage-worker","reason":"limit","step":0,"outcome":"reported"}
# stall {"thread":"native-usage","at":"2030-02-01T12:00:00.000Z","session":"wc-native-usage-worker","reason":"limit","step":1,"outcome":"told"}
# stall {"thread":"native-usage","at":"2030-02-01T12:00:00.000Z","session":"wc-native-usage-worker","reason":"limit","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"native-usage","at":"2030-02-01T12:00:00.000Z","session":"wc-native-usage-worker","reason":"limit","step":2,"outcome":"stopped"}
# Subtest: native helper placement can move an unpinned request to another provider and preserves an explicit pin
    # Subtest: any provider
    ok 1 - any provider
      ---
      duration_ms: 111.49227
      type: 'test'
      ...
    # Subtest: explicit provider
    ok 2 - explicit provider
      ---
      duration_ms: 11.907003
      type: 'test'
      ...
    1..2
ok 11 - native helper placement can move an unpinned request to another provider and preserves an explicit pin
  ---
  duration_ms: 123.822784
  type: 'test'
  ...
# stall {"thread":"t5","at":"2026-12-26T13:17:27.864Z","session":"wc-t5-ver","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"t5","at":"2026-12-26T13:17:27.864Z","session":"wc-t5-ver","reason":"turn_failed","step":1,"outcome":"told"}
# stall {"thread":"t5","at":"2026-12-26T13:17:27.871Z","session":"wc-t5-lead","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"t5","at":"2026-12-26T13:17:27.878Z","session":"wc-t5-lead","reason":"turn_failed","step":2,"outcome":"card"}
# stall {"thread":"t6","at":"2026-12-26T13:17:27.895Z","session":"wc-t6-lead","reason":"startup","step":0,"outcome":"reported"}
# stall {"thread":"t6","at":"2026-12-26T13:17:27.896Z","session":"wc-t6-lead","reason":"startup","step":2,"outcome":"card"}
# stall {"thread":"t7","at":"2026-12-26T13:17:27.904Z","session":"wc-t7-ver","reason":"turn_failed","step":0,"outcome":"reported"}
# stall {"thread":"t7","at":"2026-12-26T13:17:27.904Z","session":"wc-t7-ver","reason":"turn_failed","step":1,"outcome":"told"}
# Subtest: native Antigravity refusal follow-up, pre-emption, dedupe, fast receipt, exhaustion and exceptions
ok 12 - native Antigravity refusal follow-up, pre-emption, dedupe, fast receipt, exhaustion and exceptions
  ---
  duration_ms: 149.160826
  type: 'test'
  ...
1..12
# tests 32
# suites 0
# pass 32
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 36766.396007
```

`viewer/test/project-lead.test.js` in the picker run

```text
  FAIL viewer/test/project-lead.test.js (exit 1, 300.8s) [14/171]
# Subtest: schedule conflict responses include only cleaned schedule and handoff fields
ok 124 - schedule conflict responses include only cleaned schedule and handoff fields
  ---
  duration_ms: 1387.550045
  type: 'test'
  ...
# stall {"thread":"f1df8316a3b9","at":"2026-12-26T13:09:45.822Z","session":"wc-f1df8316a3b9-lead","reason":"ended","step":0,"outcome":"reported"}
# stall {"thread":"f1df8316a3b9","at":"2026-12-26T13:09:49.238Z","session":"wc-f1df8316a3b9-lead","reason":"ended","step":0,"outcome":"cleared","cause":"replaced"}
# Subtest: Restart lead 4: automatic project lead recovery goes first and a failure exposes the card
    # Subtest: successful recovery
    ok 1 - successful recovery
      ---
      duration_ms: 6191.554614
      type: 'test'
      ...
# stall {"thread":"3001372b5f0f","at":"2026-12-26T13:09:52.614Z","session":"wc-3001372b5f0f-lead","reason":"ended","step":0,"outcome":"reported"}
# stall {"thread":"3001372b5f0f","at":"2026-12-26T13:09:54.244Z","session":"wc-3001372b5f0f-lead-2","reason":"startup","step":0,"outcome":"reported"}
# stall {"thread":"3001372b5f0f","at":"2026-12-26T13:09:54.433Z","session":"wc-3001372b5f0f-lead","reason":"ended","step":0,"outcome":"cleared","cause":"replaced"}
# stall {"thread":"3001372b5f0f","at":"2026-12-26T13:09:54.434Z","session":"wc-3001372b5f0f-lead-2","reason":"startup","step":2,"outcome":"card"}
    # Subtest: failed recovery
    ok 2 - failed recovery
      ---
      duration_ms: 5292.384896
      type: 'test'
      ...
    1..2
ok 125 - Restart lead 4: automatic project lead recovery goes first and a failure exposes the card
  ---
  duration_ms: 11505.219908
  type: 'test'
  ...
1..125
# tests 127
# suites 0
# pass 124
# fail 3
# cancelled 0
# skipped 0
# todo 0
# duration_ms 299705.853698
```

`node --test viewer/test/project-lead.test.js`

```text
exit 0
  ---
  duration_ms: 344.652271
  type: 'test'
  ...
# Subtest: Codex receipt publishes wrapper-shaped file turns and excludes adjacent internal wrappers on both routes
ok 118 - Codex receipt publishes wrapper-shaped file turns and excludes adjacent internal wrappers on both routes
  ---
  duration_ms: 90.764815
  type: 'test'
  ...
# Subtest: regression: special restart keeps open cards and silent wake keeps card answers
ok 119 - regression: special restart keeps open cards and silent wake keeps card answers
  ---
  duration_ms: 67.810258
  type: 'test'
  ...
# Subtest: deterministic machine project-lead route rejects a caller without its current copy
ok 120 - deterministic machine project-lead route rejects a caller without its current copy
  ---
  duration_ms: 14.328448
  type: 'test'
  ...
# Subtest: deterministic project-lead dispatcher fences refresh through downstream completion
ok 121 - deterministic project-lead dispatcher fences refresh through downstream completion
  ---
  duration_ms: 16.093499
  type: 'test'
  ...
# Subtest: protocol negotiation: start and pending/waiting start record follow_update_protocol >= 1 and delete absent/invalid
ok 122 - protocol negotiation: start and pending/waiting start record follow_update_protocol >= 1 and delete absent/invalid
  ---
  duration_ms: 206.308993
  type: 'test'
  ...
# Subtest: a project lead saves the first receipt before startup and publishes a later failure once
ok 123 - a project lead saves the first receipt before startup and publishes a later failure once
  ---
  duration_ms: 47.072634
  type: 'test'
  ...
# Subtest: schedule conflict responses include only cleaned schedule and handoff fields
ok 124 - schedule conflict responses include only cleaned schedule and handoff fields
  ---
  duration_ms: 54.467546
  type: 'test'
  ...
# stall {"thread":"d2f31d4e638f","at":"2026-12-26T13:18:26.526Z","session":"wc-d2f31d4e638f-lead","reason":"ended","step":0,"outcome":"reported"}
# stall {"thread":"d2f31d4e638f","at":"2026-12-26T13:18:26.549Z","session":"wc-d2f31d4e638f-lead","reason":"ended","step":0,"outcome":"cleared","cause":"replaced"}
# Subtest: Restart lead 4: automatic project lead recovery goes first and a failure exposes the card
    # Subtest: successful recovery
    ok 1 - successful recovery
      ---
      duration_ms: 69.884058
      type: 'test'
      ...
# stall {"thread":"425c36478dad","at":"2026-12-26T13:18:26.594Z","session":"wc-425c36478dad-lead","reason":"ended","step":0,"outcome":"reported"}
# stall {"thread":"425c36478dad","at":"2026-12-26T13:18:26.605Z","session":"wc-425c36478dad-lead-2","reason":"startup","step":0,"outcome":"reported"}
# stall {"thread":"425c36478dad","at":"2026-12-26T13:18:26.607Z","session":"wc-425c36478dad-lead","reason":"ended","step":0,"outcome":"cleared","cause":"replaced"}
# stall {"thread":"425c36478dad","at":"2026-12-26T13:18:26.607Z","session":"wc-425c36478dad-lead-2","reason":"startup","step":2,"outcome":"card"}
    # Subtest: failed recovery
    ok 2 - failed recovery
      ---
      duration_ms: 65.47245
      type: 'test'
      ...
    1..2
ok 125 - Restart lead 4: automatic project lead recovery goes first and a failure exposes the card
  ---
  duration_ms: 135.911622
  type: 'test'
  ...
1..125
# tests 127
# suites 0
# pass 127
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 58695.740323
```

`viewer/test/app-project-schedule-e2e.test.js` in the picker run

```text
  FAIL viewer/test/app-project-schedule-e2e.test.js (exit 1, 199.5s) [16/171]
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# To /tmp/wc-1000/645649462bb5/wheelchair-test-run-2390605-J8HJJ9/app-codex-missed-turn-end-Ec3MfQ/origin.git
#  * [new branch]      main -> main
# machine service listening on 127.0.0.1:35157
# machine service listening on 127.0.0.1:39449
# Subtest: 6. machine returns after due time and a dropped submit reply settles from its receipt
ok 7 - 6. machine returns after due time and a dropped submit reply settles from its receipt
  ---
  duration_ms: 18855.622395
  type: 'test'
  ...
# To /tmp/wc-1000/645649462bb5/wheelchair-test-run-2390605-J8HJJ9/app-codex-missed-turn-end-L2vjTN/origin.git
#  * [new branch]      main -> main
# machine service listening on 127.0.0.1:41697
# Subtest: 7. a saved idea is placed on the Board after a run ends
ok 8 - 7. a saved idea is placed on the Board after a run ends
  ---
  duration_ms: 3341.452672
  type: 'test'
  ...
# To /tmp/wc-1000/645649462bb5/wheelchair-test-run-2390605-J8HJJ9/app-codex-missed-turn-end-PPx1UO/origin.git
#  * [new branch]      main -> main
# machine service listening on 127.0.0.1:38037
# Subtest: C1 live restart settles a scheduled run once without sending it to the replacement
ok 9 - C1 live restart settles a scheduled run once without sending it to the replacement
  ---
  duration_ms: 4114.160289
  type: 'test'
  ...
1..9
# tests 9
# suites 0
# pass 6
# fail 3
# cancelled 0
# skipped 0
# todo 0
# duration_ms 198171.967072
```

`node --test viewer/test/app-project-schedule-e2e.test.js`

```text
exit 0
# Subtest: 1. CLI schedule runs once, hides its work until the reply, and advances
ok 2 - 1. CLI schedule runs once, hides its work until the reply, and advances
  ---
  duration_ms: 1586.960035
  type: 'test'
  ...
# To /tmp/wc-1000/645649462bb5/wheelchair-test-run-2549244-xqWKKe/app-codex-missed-turn-end-nEhw3k/origin.git
#  * [new branch]      main -> main
# machine service listening on 127.0.0.1:39269
# Subtest: 2. hub restart during a run does not resend and shows one line and reply
ok 3 - 2. hub restart during a run does not resend and shows one line and reply
  ---
  duration_ms: 2136.841328
  type: 'test'
  ...
# To /tmp/wc-1000/645649462bb5/wheelchair-test-run-2549244-xqWKKe/app-codex-missed-turn-end-VcLw3h/origin.git
#  * [new branch]      main -> main
# machine service listening on 127.0.0.1:33961
# Subtest: 3. Stop blocks the next relayed message and leaves the target unchanged
ok 4 - 3. Stop blocks the next relayed message and leaves the target unchanged
  ---
  duration_ms: 1706.588692
  type: 'test'
  ...
# To /tmp/wc-1000/645649462bb5/wheelchair-test-run-2549244-xqWKKe/app-codex-missed-turn-end-5kJZZF/origin.git
#  * [new branch]      main -> main
# machine service listening on 127.0.0.1:38531
# Subtest: 4. schedule-quiet leaves only the nothing-new line
ok 5 - 4. schedule-quiet leaves only the nothing-new line
  ---
  duration_ms: 1775.952162
  type: 'test'
  ...
# To /tmp/wc-1000/645649462bb5/wheelchair-test-run-2549244-xqWKKe/app-codex-missed-turn-end-ghZp17/origin.git
#  * [new branch]      main -> main
# machine service listening on 127.0.0.1:34777
# CONTINUE_REFUSALS [["message",403,"follow update turns are read-only"],["delegate",403,"follow update turns are read-only"],["open-stub",403,"follow update turns are read-only"],["schedule-quiet",403,"follow update turns are read-only"],["schedule-create",403,"follow update turns are read-only"]]
# Subtest: 5. usage limit interrupts the run and Continue has no run authority
ok 6 - 5. usage limit interrupts the run and Continue has no run authority
  ---
  duration_ms: 3981.666947
  type: 'test'
  ...
# To /tmp/wc-1000/645649462bb5/wheelchair-test-run-2549244-xqWKKe/app-codex-missed-turn-end-WAwc3m/origin.git
#  * [new branch]      main -> main
# machine service listening on 127.0.0.1:37695
# machine service listening on 127.0.0.1:32773
# Subtest: 6. machine returns after due time and a dropped submit reply settles from its receipt
ok 7 - 6. machine returns after due time and a dropped submit reply settles from its receipt
  ---
  duration_ms: 2187.297435
  type: 'test'
  ...
# To /tmp/wc-1000/645649462bb5/wheelchair-test-run-2549244-xqWKKe/app-codex-missed-turn-end-EMBTC1/origin.git
#  * [new branch]      main -> main
# machine service listening on 127.0.0.1:46075
# Subtest: 7. a saved idea is placed on the Board after a run ends
ok 8 - 7. a saved idea is placed on the Board after a run ends
  ---
  duration_ms: 2413.361826
  type: 'test'
  ...
# To /tmp/wc-1000/645649462bb5/wheelchair-test-run-2549244-xqWKKe/app-codex-missed-turn-end-DRzII7/origin.git
#  * [new branch]      main -> main
# machine service listening on 127.0.0.1:36127
# Subtest: C1 live restart settles a scheduled run once without sending it to the replacement
ok 9 - C1 live restart settles a scheduled run once without sending it to the replacement
  ---
  duration_ms: 2762.891193
  type: 'test'
  ...
1..9
# tests 9
# suites 0
# pass 9
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 24062.001162
```

`viewer/test/app-planning-remote-single.test.js` in the picker run

```text
  FAIL viewer/test/app-planning-remote-single.test.js (exit 1, 430.1s) [17/171]
  ...
# machine service listening on 127.0.0.1:35791
# machine: launch hop=machine-start action=start attempt=- elapsed_ms=3211 outcome=success
# machine: launch hop=machine-start action=start attempt=read-committed elapsed_ms=1326 outcome=success
# Subtest: a stream mapper reports committed evidence to the lead
ok 20 - a stream mapper reports committed evidence to the lead
  ---
  duration_ms: 34081.695086
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38103
# Subtest: a stream mapper reports committed evidence to the lead across repositories
ok 21 - a stream mapper reports committed evidence to the lead across repositories
  ---
  duration_ms: 3303.066309
  type: 'test'
  ...
# machine service listening on 127.0.0.1:36789
# Subtest: a stream designer reports committed evidence to the lead
ok 22 - a stream designer reports committed evidence to the lead
  ---
  duration_ms: 3012.083141
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38063
# Subtest: a stream designer reports committed evidence to the lead across repositories
ok 23 - a stream designer reports committed evidence to the lead across repositories
  ---
  duration_ms: 2894.822087
  type: 'test'
  ...
1..23
# tests 23
# suites 0
# pass 17
# fail 6
# cancelled 0
# skipped 0
# todo 0
# duration_ms 429980.169594
```

`node --test viewer/test/app-planning-remote-single.test.js`

```text
exit 0
# machine service listening on 127.0.0.1:38301
# Subtest: a native multi-repository lead restarts in both original checkouts and takes a new turn via codex
ok 14 - a native multi-repository lead restarts in both original checkouts and takes a new turn via codex
  ---
  duration_ms: 11352.426018
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35995
# Subtest: a native multi-repository lead restarts in both original checkouts and takes a new turn via claude
ok 15 - a native multi-repository lead restarts in both original checkouts and takes a new turn via claude
  ---
  duration_ms: 11205.989749
  type: 'test'
  ...
# machine service listening on 127.0.0.1:37223
# Subtest: a native lead shares a workspace file and its replacement builder inherits only a registered image
ok 16 - a native lead shares a workspace file and its replacement builder inherits only a registered image
  ---
  duration_ms: 2780.016296
  type: 'test'
  ...
# machine service listening on 127.0.0.1:34433
# machine: launch hop=machine-start action=start attempt=strict elapsed_ms=1 outcome=terminal-refusal
# Subtest: strict native pilot refuses an ineligible drafter without opening a terminal
ok 17 - strict native pilot refuses an ineligible drafter without opening a terminal
  ---
  duration_ms: 1553.952091
  type: 'test'
  ...
# machine service listening on 127.0.0.1:45801
# Subtest: a stream reviewer reports committed evidence to the lead
ok 18 - a stream reviewer reports committed evidence to the lead
  ---
  duration_ms: 1774.058939
  type: 'test'
  ...
# machine service listening on 127.0.0.1:42781
# Subtest: a stream reviewer reports committed evidence to the lead across repositories
ok 19 - a stream reviewer reports committed evidence to the lead across repositories
  ---
  duration_ms: 1756.801501
  type: 'test'
  ...
# machine service listening on 127.0.0.1:45365
# Subtest: a stream mapper reports committed evidence to the lead
ok 20 - a stream mapper reports committed evidence to the lead
  ---
  duration_ms: 1474.467839
  type: 'test'
  ...
# machine service listening on 127.0.0.1:36297
# Subtest: a stream mapper reports committed evidence to the lead across repositories
ok 21 - a stream mapper reports committed evidence to the lead across repositories
  ---
  duration_ms: 1622.499535
  type: 'test'
  ...
# machine service listening on 127.0.0.1:42923
# Subtest: a stream designer reports committed evidence to the lead
ok 22 - a stream designer reports committed evidence to the lead
  ---
  duration_ms: 1437.137571
  type: 'test'
  ...
# machine service listening on 127.0.0.1:39355
# Subtest: a stream designer reports committed evidence to the lead across repositories
ok 23 - a stream designer reports committed evidence to the lead across repositories
  ---
  duration_ms: 1607.796577
  type: 'test'
  ...
1..23
# tests 23
# suites 0
# pass 23
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 84668.246801
```

`viewer/test/app-comparison-launch-integration.test.js` in the picker run

```text
  FAIL viewer/test/app-comparison-launch-integration.test.js (exit 1, 168.0s) [18/171]
  ...
# Subtest: recovery reservation survives serialization and retains both early events on settlement
ok 15 - recovery reservation survives serialization and retains both early events on settlement
  ---
  duration_ms: 5.369163
  type: 'test'
  ...
# Subtest: HTTP recovery settles staged early evidence after the exact receipt, completion first
ok 16 - HTTP recovery settles staged early evidence after the exact receipt, completion first
  ---
  duration_ms: 383.501319
  type: 'test'
  ...
# Subtest: HTTP recovery settles staged early evidence after the exact receipt, observation first
ok 17 - HTTP recovery settles staged early evidence after the exact receipt, observation first
  ---
  duration_ms: 301.155833
  type: 'test'
  ...
# Subtest: HTTP recovery settles staged early evidence after the exact receipt, observation only
ok 18 - HTTP recovery settles staged early evidence after the exact receipt, observation only
  ---
  duration_ms: 271.208828
  type: 'test'
  ...
# Subtest: an overlapping start from another native caller instance cannot share the pending launch
ok 19 - an overlapping start from another native caller instance cannot share the pending launch
  ---
  duration_ms: 1.193245
  type: 'test'
  ...
1..19
# tests 23
# suites 0
# pass 20
# fail 3
# cancelled 0
# skipped 0
# todo 0
# duration_ms 167774.487931
```

`node --test viewer/test/app-comparison-launch-integration.test.js`

```text
exit 0
  ...
# Subtest: an ended legacy attempt cannot admit a new worker
ok 9 - an ended legacy attempt cannot admit a new worker
  ---
  duration_ms: 83.346255
  type: 'test'
  ...
# Subtest: replacement inherits trusted standalone lineage without requester pointers
ok 10 - replacement inherits trusted standalone lineage without requester pointers
  ---
  duration_ms: 106.818865
  type: 'test'
  ...
# machine service listening on 127.0.0.1:46571
# Subtest: real launch admission and downstream start delays have separate diagnostics and exact replay
ok 11 - real launch admission and downstream start delays have separate diagnostics and exact replay
  ---
  duration_ms: 3739.47756
  type: 'test'
  ...
# launch hop=hub-admission action=start attempt=held-admission elapsed_ms=1249 outcome=admitted
# launch hop=hub-machine-start action=start attempt=slow-machine elapsed_ms=1301 outcome=success
# launch hop=machine-start action=start attempt=slow-machine elapsed_ms=1299 outcome=success
# Subtest: a launch whose only caller expires in admission logs that queue outcome without starting
ok 12 - a launch whose only caller expires in admission logs that queue outcome without starting
  ---
  duration_ms: 53.067693
  type: 'test'
  ...
# Subtest: a queued waiter whose absolute deadline passed cannot win when its timer callback runs late
ok 13 - a queued waiter whose absolute deadline passed cannot win when its timer callback runs late
  ---
  duration_ms: 0.606652
  type: 'test'
  ...
# Subtest: recovery dispatch releases the thread lock before waiting for its receipt
ok 14 - recovery dispatch releases the thread lock before waiting for its receipt
  ---
  duration_ms: 0.794632
  type: 'test'
  ...
# Subtest: recovery reservation survives serialization and retains both early events on settlement
ok 15 - recovery reservation survives serialization and retains both early events on settlement
  ---
  duration_ms: 2.253756
  type: 'test'
  ...
# Subtest: HTTP recovery settles staged early evidence after the exact receipt, completion first
ok 16 - HTTP recovery settles staged early evidence after the exact receipt, completion first
  ---
  duration_ms: 145.207779
  type: 'test'
  ...
# Subtest: HTTP recovery settles staged early evidence after the exact receipt, observation first
ok 17 - HTTP recovery settles staged early evidence after the exact receipt, observation first
  ---
  duration_ms: 128.460467
  type: 'test'
  ...
# Subtest: HTTP recovery settles staged early evidence after the exact receipt, observation only
ok 18 - HTTP recovery settles staged early evidence after the exact receipt, observation only
  ---
  duration_ms: 109.339933
  type: 'test'
  ...
# Subtest: an overlapping start from another native caller instance cannot share the pending launch
ok 19 - an overlapping start from another native caller instance cannot share the pending launch
  ---
  duration_ms: 0.48569
  type: 'test'
  ...
1..19
# tests 23
# suites 0
# pass 23
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 16395.755132
```

### Browser files rerun individually

`viewer/test/app-threads.spec.js` in the picker run

```text
  FAIL viewer/test/app-threads.spec.js (exit 1, 561.5s) [7/80]
        at <worktree>/viewer/test/app-threads.spec.js:70:18

    Error Context: test-results/app-threads-desktop-the-he-ab06a-y-once-there-is-one-to-name-chromium/error-context.md

    Error Context: test-results/app-threads-desktop-the-he-ab06a-y-once-there-is-one-to-name-chromium/error-context.md

  3) [chromium] › test/app-threads.spec.js:135:5 › desktop › deferred cards show mode, bullets and locking

    Test timeout of 30000ms exceeded.

    Error: expect(locator).toContainText(expected) failed

    Locator: locator('#pinned .card-deferred')
    Expected substring: "Saved for later · 0 things"
    Received string:    ""

    Call log:
      - Expect "toContainText" with timeout 5000ms
      - waiting for locator('#pinned .card-deferred')
      - Protocol error (Runtime.callFunctionOn): Internal server error, session closed.


      154 |       await ctx.post(made.id, { kind: 'deferred', mode: 'two-part', bullets: [] });
      155 |       await page.reload();
    > 156 |       await expect(pin).toContainText('Saved for later · 0 things');
          |                         ^
      157 |       await expect(pin).toContainText('Nothing deferred yet');
      158 |       const bullets = Array.from({ length: 4 }, (_, i) => ({ id: String(i), text: `Deferred ${i}` }));
      159 |       const ideas = Array.from({ length: 4 }, (_, i) => ({ id: String(i), text: `Idea ${i}` }));
        at <worktree>/viewer/test/app-threads.spec.js:156:25

    Error Context: test-results/app-threads-desktop-deferr-62b7c-ow-mode-bullets-and-locking-chromium/error-context.md

    Error Context: test-results/app-threads-desktop-deferr-62b7c-ow-mode-bullets-and-locking-chromium/error-context.md

  3 failed
    [chromium] › test/app-threads.spec.js:771:5 › phone › cards: every kind renders and presses call the press route
    [chromium] › test/app-threads.spec.js:56:5 › desktop › the header, pins and rows name the round only once there is one to name
    [chromium] › test/app-threads.spec.js:135:5 › desktop › deferred cards show mode, bullets and locking
  161 passed (9.2m)
```

`npm --prefix viewer run test:browser -- app-threads.spec.js`

```text
exit 0
  ✓   88 [chromium] › test/app-threads.spec.js:324:5 › desktop › list: new thread posts and opens the thread (372ms)
  ✓   89 [chromium] › test/app-threads.spec.js:343:5 › desktop › chat: bubbles, tool line, context lines, hidden worker turn (255ms)
  ✓   90 [chromium] › test/app-threads.spec.js:364:5 › desktop › a tool line expands to its input and result, as text (435ms)
  ✓   91 [chromium] › test/app-threads.spec.js:390:5 › desktop › an archived thread draws a diagram read from its branch, read-only @firefox (811ms)
  ✓   92 [chromium] › test/app-threads.spec.js:425:5 › desktop › an archived diagram opens a child graph from the branch, with a way back, read-only (783ms)
  ✓   93 [chromium] › test/app-threads.spec.js:467:5 › desktop › message box posts and shows queued (273ms)
  ✓   94 [chromium] › test/app-threads.spec.js:480:5 › desktop › uploaded attachment reference survives failed message send and reload (516ms)
  ✓   95 [chromium] › test/app-threads.spec.js:509:5 › desktop › queue delivery projection distinguishes activity and retries the current head (990ms)
  ✓   96 [chromium] › test/app-threads.spec.js:554:5 › desktop › send now hands a queued message to a busy lead (294ms)
  ✓   97 [chromium] › test/app-threads.spec.js:576:5 › desktop › send now keeps a repeated message on screen before and after the transcript shows it (349ms)
  ✓   98 [chromium] › test/app-threads.spec.js:606:5 › desktop › queued bubbles keep the queue order across tabs (2.6s)
  ✓   99 [chromium] › test/app-threads.spec.js:622:5 › desktop › pinned build tasks expand, retain focus and survive replacement @firefox (2.2s)
  ✓  100 [chromium] › test/app-threads.spec.js:675:5 › desktop › progress without eligible build tasks has no dropdown (4.3s)
  ✓  101 [chromium] › test/app-threads.spec.js:685:5 › desktop › phone task list fits in dark and saved light themes (580ms)
  ✓  102 [chromium] › test/app-threads.spec.js:706:5 › desktop › progress stages render and remain pinned through remediation (8.5s)
  ✓  103 [chromium] › test/app-threads.spec.js:738:5 › desktop › sidebar uses canonical status without a features poll (174ms)
  ✓  104 [chromium] › test/app-threads.spec.js:760:5 › desktop › done removes pinned progress and updates the header status (2.5s)
  ✓  105 [chromium] › test/app-threads.spec.js:771:5 › desktop › cards: every kind renders and presses call the press route (3.2s)
  ✓  106 [chromium] › test/app-threads.spec.js:873:5 › desktop › approval: Start building enabled when Ready and presses; offer press (384ms)
  ✓  107 [chromium] › test/app-threads.spec.js:892:5 › desktop › approval: machine warnings show as text without disabling Start building (260ms)
  ✓  108 [chromium] › test/app-threads.spec.js:904:5 › desktop › approval: Re-check button shows while not Ready (243ms)
  ✓  109 [chromium] › test/app-threads.spec.js:913:5 › desktop › idea fold: newest two past three, expandable (449ms)
  ✓  110 [chromium] › test/app-threads.spec.js:932:5 › desktop › stub: an addition card names the target thread; the unopened page keeps context line breaks (352ms)
  ✓  111 [chromium] › test/app-threads.spec.js:956:5 › desktop › stub: a dependent stub waits by itself; start now anyway opens the lead (2.9s)
  ✓  112 [chromium] › test/app-threads.spec.js:981:5 › desktop › dead lead offers Restart; archive asks to confirm @firefox (599ms)
  ✓  113 [chromium] › test/app-threads.spec.js:1016:5 › desktop › cards sit between chat items by time and carry a linkable id (328ms)
  ✓  114 [chromium] › test/app-threads.spec.js:1034:5 › desktop › plan links use the slug the API returns, not a diagram card plan (209ms)
  ✓  115 [chromium] › test/app-threads.spec.js:1048:5 › desktop › S1: a thread created with a message is titled from it in the list (140ms)
  ✓  116 [chromium] › test/app-threads.spec.js:1062:5 › desktop › S2: a question with doc links to the in-app page; one without has no link (213ms)
  ✓  117 [chromium] › test/app-threads.spec.js:1074:5 › desktop › S2: the link appears when the slug becomes known, without a reload (2.6s)
  ✓  118 [chromium] › test/app-threads.spec.js:1085:5 › desktop › withdrawn cards leave pins and show disabled controls in the conversation (2.7s)
  ✓  119 [chromium] › test/app-threads.spec.js:1113:5 › desktop › a withdrawn approval that was ready has Start building disabled (267ms)
  ✓  120 [chromium] › test/app-threads.spec.js:1127:5 › desktop › S4: pressing an option says what was picked and marks it (392ms)
  ✓  121 [chromium] › test/app-threads.spec.js:1142:5 › desktop › S4: a double tap sends one press, and a card answered elsewhere shows answered with no error (473ms)
  ✓  122 [chromium] › test/app-threads.spec.js:1168:5 › desktop › S4: an answer in his own words is sent, closes the card and is shown (355ms)
  ✓  123 [chromium] › test/app-threads.spec.js:1185:5 › desktop › S4: a redraw while typing keeps the draft, focus and caret (2.5s)
  ✓  124 [chromium] › test/app-threads.spec.js:1202:5 › desktop › S4: an answered card with no stored value keeps the generic tag; an unmatched value is shown bare (226ms)
  ✓  125 [chromium] › test/app-threads.spec.js:1217:5 › desktop › S4: a question the lead resolved shows Answered in chat and the note, dimmed (232ms)
  ✓  126 [chromium] › test/app-threads.spec.js:1230:5 › desktop › S5: the offer has two buttons; Keep talking first presses its value and says so (357ms)
  ✓  127 [chromium] › test/app-threads.spec.js:1249:5 › desktop › S4: a pressed offer marks Take it into planning (324ms)
  ✓  128 [chromium] › test/app-threads.spec.js:1261:5 › desktop › pinned cards stay under the header in a long thread and fold to one line @firefox (518ms)
  ✓  129 [chromium] › test/app-threads.spec.js:1290:5 › desktop › plan document links open the in-app document page (227ms)
  ✓  130 [chromium] › test/app-threads.spec.js:1306:1 › round divider shows the previous shipment and pull request (279ms)
  ✓  131 [chromium] › test/app-threads.spec.js:1319:3 › the round divider and its earlier round span the chat on phone @firefox (286ms)
  ✓  132 [chromium] › test/app-threads.spec.js:1319:3 › the round divider and its earlier round span the chat on desktop @firefox (269ms)
  ✓  133 [chromium] › test/app-threads.spec.js:1344:3 › verification gap dropdown › pinned verification gaps and checker wording expand independently (441ms)
  ✓  134 [chromium] › test/app-threads.spec.js:1365:3 › verification gap dropdown › earlier verification pass keeps its own expandable chat list (2.5s)
  ✓  135 [chromium] › test/app-threads.spec.js:1376:3 › verification gap dropdown › verification without gaps and review have no gap toggle (2.5s)
  ✓  136 [chromium] › test/app-threads.spec.js:1384:3 › verification gap dropdown › phone verification gap detail fits without horizontal overflow @firefox (332ms)
  ✓  137 [chromium] › test/app-threads.spec.js:1397:3 › working indicator › dots show under the chat and the list dot pulses while the lead is mid-turn (4.3s)
  ✓  138 [chromium] › test/app-threads.spec.js:1418:3 › sign-in waiting line › shows Waiting for sign-in while waiting_for_sign_in is true and restores refill line when cleared (4.5s)
  ✓  139 [chromium] › test/app-threads.spec.js:1472:3 › sign-in waiting line › Antigravity displays real quota resets separately from background retries (4.4s)
  ✓  140 [chromium] › test/app-threads.spec.js:1508:3 › threads sidebar controls › 1: project collapse preserves focus, attention and state (375ms)
  ✓  141 [chromium] › test/app-threads.spec.js:1534:3 › threads sidebar controls › 2: project collapse and sort synchronize across tabs (265ms)
  ✓  142 [chromium] › test/app-threads.spec.js:1548:3 › threads sidebar controls › 3: search filters visible text and temporarily expands projects (317ms)
  ✓  143 [chromium] › test/app-threads.spec.js:1581:3 › threads sidebar controls › 4: package searches use displayed member status and archived coordinator state (449ms)
  ✓  144 [chromium] › test/app-threads.spec.js:1633:3 › threads sidebar controls › 5: polling preserves search value and focus (5.5s)
  ✓  145 [chromium] › test/app-threads.spec.js:1642:3 › threads sidebar controls › 6: sort orders groups and members and persists (307ms)
  ✓  146 [chromium] › test/app-threads.spec.js:1664:3 › threads sidebar controls › working threads and their projects rise while agents are mid-turn (5.5s)
  ✓  147 [chromium] › test/app-threads.spec.js:1686:3 › threads sidebar controls › 7: controls follow desktop sidebar collapse and fit mobile (468ms)
  ✓  148 [chromium] › test/app-threads.spec.js:1708:3 › board lane visibility in threads › default hidden lanes omit threads, stubs, and empty project leads (243ms)
  ✓  149 [chromium] › test/app-threads.spec.js:1719:3 › board lane visibility in threads › started threads and packages sort above newer unopened Up next stubs (335ms)
  ✓  150 [chromium] › test/app-threads.spec.js:1749:3 › board lane visibility in threads › lane toggles show backlog and someday and hide active (220ms)
  ✓  151 [chromium] › test/app-threads.spec.js:1758:3 › board lane visibility in threads › needs you keeps hidden threads and their package visible (258ms)
  ✓  152 [chromium] › test/app-threads.spec.js:1771:3 › board lane visibility in threads › needs you project lead retains collapsed section and suppresses empty state (344ms)
  ✓  153 [chromium] › test/app-threads.spec.js:1786:3 › board lane visibility in threads › search and archived view ignore lane visibility (257ms)
  ✓  154 [chromium] › test/app-threads.spec.js:1796:3 › board lane visibility in threads › sidebar retains currently open thread in unchecked lane (216ms)
  ✓  155 [chromium] › test/app-threads.spec.js:1802:3 › board lane visibility in threads › empty message distinguishes filtered threads from no open threads (289ms)
  ✓  156 [chromium] › test/app-threads.spec.js:1810:3 › board lane visibility in threads › pinned assistant row keeps a blue dot beside its amber needs you badge while lead and thread rows stay amber (249ms)
  ✓  157 [chromium] › test/app-threads.spec.js:1851:3 › board lane visibility in threads › thread queue hold suppresses stopped control, holds composer/Send now, and restores stopped control when settled (707ms)
  ✓  158 [chromium] › test/app-threads.spec.js:1915:3 › follow-up scope disclosure › 1, 3, 4: phone keyboard disclosure, exact accessible text and redraw (2.8s)
  ✓  159 [chromium] › test/app-threads.spec.js:1939:3 › follow-up scope disclosure › 2: desktop active choices and separately answered confirmation keep the scope (2.6s)
  ✓  160 [chromium] › test/app-threads.spec.js:1955:3 › follow-up scope disclosure › 5 and 6: scoped and plain choices and own words submit separately (497ms)
  ✓  161 [chromium] › test/app-threads.spec.js:1970:3 › follow-up scope disclosure › 7: add, prose and repeat reuse text, plus long unbroken text wraps (442ms)
  ✓  162 [chromium] › test/app-threads.spec.js:1992:3 › follow-up scope disclosure › 10: short copy and legacy scopes set the up-front consequence (290ms)
  ✓  163 [chromium] › test/app-threads.spec.js:2004:3 › follow-up scope disclosure › 9: an invalid or unusable scope shows no disclosure and leaves the choices alone (347ms)

  ✓  164 [chromium] › test/app-threads.spec.js:2016:1 › chat opens the reported draft, relative, canonical, and Codex links (1.7s)

  164 passed (2.7m)
```

`viewer/test/app-mockups.spec.js` in the picker run

```text
  FAIL viewer/test/app-mockups.spec.js (exit 1, 613.4s) [8/80]
    > 1299 |       await o.getByRole('button', { name: 'Version history' }).click();
           |                                                                ^
      1300 |       await o.locator('.mo-history-item').filter({ hasText: 'Version 1' }).click();
      1301 |       await ctx.timedTranscript(made.id, [...first, ['assistant', 'Fresh assistant reply while the overlay is open.', new Date(Date.now() + 60_000).toISOString()]]);
      1302 |       await fillerCards(made, 5, 80);
        at <worktree>/viewer/test/app-mockups.spec.js:1299:64

    Error Context: test-results/app-mockups-Check-once-bui-d527b-ages-keep-the-row-and-focus-chromium/error-context.md

    Error Context: test-results/app-mockups-Check-once-bui-d527b-ages-keep-the-row-and-focus-chromium/error-context.md

  4) [chromium] › test/app-mockups.spec.js:1278:5 › Check once built on the real chat, desktop › the stored reply renders and, from an older row, Mockups, history and new messages keep the row and focus @firefox

    Test timeout of 30000ms exceeded.

    Error: locator.boundingBox: Test timeout of 30000ms exceeded.
    Call log:
      - waiting for getByRole('button', { name: '▣ Mockups' })
        - locator resolved to visible <button type="button" data-head-focus="gallery" class="btn small gallery-shortcut">▣ Mockups</button>


      1294 |       const before = await row.evaluate((n) => n.getBoundingClientRect().top);
      1295 |       const opener = page.getByRole('button', { name: '▣ Mockups' });
    > 1296 |       const at = await opener.boundingBox(); await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
           |                               ^
      1297 |       const o = page.locator('.mo-dialog'); await expect(o).toBeVisible();
      1298 |       await expect(o.locator('.mg-item').first()).toHaveText(/V2$/); await expect(o.locator('.mg-item').first()).toHaveAttribute('aria-label', /V2 · changed$/);
      1299 |       await o.getByRole('button', { name: 'Version history' }).click();
        at <worktree>/viewer/test/app-mockups.spec.js:1296:31

    Error Context: test-results/app-mockups-Check-once-bui-adef3-ages-keep-the-row-and-focus-chromium/error-context.md

    Error Context: test-results/app-mockups-Check-once-bui-adef3-ages-keep-the-row-and-focus-chromium/error-context.md

  4 failed
    [chromium] › test/app-mockups.spec.js:829:3 › Files links and full-size returns › a reply's Open full size opens the popup on that screen and version and returns to the same reply; the old picture URL still returns there; Files links open the original cards
    [chromium] › test/app-mockups.spec.js:1222:5 › approval group, desktop › an imported approval shows its public state and agreed version, not the synthesized answered flag
    [chromium] › test/app-mockups.spec.js:1278:5 › Check once built on the real chat, phone › the stored reply renders and, from an older row, Mockups, history and new messages keep the row and focus @firefox
    [chromium] › test/app-mockups.spec.js:1278:5 › Check once built on the real chat, desktop › the stored reply renders and, from an older row, Mockups, history and new messages keep the row and focus @firefox
  164 passed (10.1m)
```

`npm --prefix viewer run test:browser -- app-mockups.spec.js`

```text
exit 0
  ✓   92 [chromium] › test/app-mockups.spec.js:1222:5 › approval group, desktop › an imported approval shows its public state and agreed version, not the synthesized answered flag (494ms)
  ✓   93 [chromium] › test/app-mockups.spec.js:1234:5 › approval group, desktop › an imported former question is read-only (346ms)
  ✓   94 [chromium] › test/app-mockups.spec.js:1245:5 › approval group, desktop › a settled, withdrawn or imported question keeps its set readable and its controls off (2.6s)
  ✓   95 [chromium] › test/app-mockups.spec.js:1278:5 › Check once built on the real chat, phone › the stored reply renders and, from an older row, Mockups, history and new messages keep the row and focus @firefox (2.5s)
  ✓   96 [chromium] › test/app-mockups.spec.js:1278:5 › Check once built on the real chat, desktop › the stored reply renders and, from an older row, Mockups, history and new messages keep the row and focus @firefox (2.5s)
  ✓   97 [chromium] › test/app-mockups.spec.js:1314:3 › overlay provenance and history returns › a reused screen opened from an older version returns to that version, not the current one (469ms)
  ✓   98 [chromium] › test/app-mockups.spec.js:1328:3 › overlay provenance and history returns › a removed and reintroduced screen is labelled with its introducing version and marked changed (284ms)
  ✓   99 [chromium] › test/app-mockups.spec.js:1350:3 › full fallback targets on the real server › a legacy card reused by a later reply keeps its legacy home (311ms)
  ✓  100 [chromium] › test/app-mockups.spec.js:1386:3 › full fallback targets on the real server › a reply to a carried historical message links to its history row @firefox (313ms)
  ✓  101 [chromium] › test/app-mockups.spec.js:1422:5 › whole screen in the stage, phone › reply, overlay and approval stages show the entire screen with its bottom navigation @firefox (499ms)
  ✓  102 [chromium] › test/app-mockups.spec.js:1422:5 › whole screen in the stage, desktop › reply, overlay and approval stages show the entire screen with its bottom navigation @firefox (512ms)
  ✓  103 [chromium] › test/app-mockups.spec.js:1457:5 › full-size link follows the viewed version, phone › two versions sharing their first screen keep the same mounted original while the version changes, and the old return link lands on the viewed version @firefox (787ms)
  ✓  104 [chromium] › test/app-mockups.spec.js:1457:5 › full-size link follows the viewed version, desktop › two versions sharing their first screen keep the same mounted original while the version changes, and the old return link lands on the viewed version @firefox (746ms)
  ✓  105 [chromium] › test/app-mockups.spec.js:1543:3 › comparison row fixture › comparison retries a failed Built image without remounting the Mockup (338ms)
  ✓  106 [chromium] › test/app-mockups.spec.js:1555:3 › comparison row fixture › comparison retries a 503 Mockup without disturbing Built or selection (367ms)
  ✓  107 [chromium] › test/app-mockups.spec.js:1572:3 › comparison row fixture › comparison checks a previously displayed Mockup on reselect and retries in place (545ms)
  ✓  108 [chromium] › test/app-mockups.spec.js:1597:3 › comparison row fixture › comparison treats a missing Mockup as terminal (478ms)
  ✓  109 [chromium] › test/app-mockups.spec.js:1615:3 › comparison row fixture › a late Mockup failure cannot replace the newly selected pane (352ms)
  ✓   91 [firefox-tagged] › test/app-mockups.spec.js:1829:3 › comparison row fixture › the comparison Mockup stays put across polls and paging and becomes unavailable, with its draft, when its exact file or media is gone @firefox (14.9s)
  ✓  110 [chromium] › test/app-mockups.spec.js:1638:5 › comparison row fixture › selected comparison and below-list geometry at 390px @firefox (323ms)
  ✓  112 [chromium] › test/app-mockups.spec.js:1638:5 › comparison row fixture › selected comparison and below-list geometry at 1440px @firefox (375ms)
  ✓  113 [chromium] › test/app-mockups.spec.js:1638:5 › comparison row fixture › selected comparison and below-list geometry at 320px @firefox (377ms)
  ✓  114 [chromium] › test/app-mockups.spec.js:1682:3 › comparison row fixture › full chat renders one Built-only pane and resolves the original image card link (269ms)
  ✓  115 [chromium] › test/app-mockups.spec.js:1694:3 › comparison row fixture › repeated mockup comments keep distinct entry drafts and exact CSS coordinates @firefox (732ms)
  ✓  116 [chromium] › test/app-mockups.spec.js:1740:3 › comparison row fixture › the comparison Mockup half opens that exact file at its declared size through its own routes, with retry and its own draft @firefox (675ms)
  ✓  117 [chromium] › test/app-mockups.spec.js:1771:3 › comparison row fixture › a 404 for the comparison Mockup is terminal in the popup and a 503 offers Retry (525ms)
  ✓  118 [chromium] › test/app-mockups.spec.js:1792:3 › comparison row fixture › a late comparison response after the popup closed and another original opened changes nothing @firefox (731ms)
  ✓  111 [firefox-tagged] › test/app-mockups.spec.js:1874:3 › comparison row fixture › the image pair Mockup goes unavailable, with its draft, when its card is retracted or names another file, and comes back with the same file @firefox (6.7s)
  ✓  120 [firefox-tagged] › test/app-mockups.spec.js:1951:3 › Mockups popup, desktop › desktop dark: centred dialog, themed canvas, 260px rail with a compact list, the second screen at Version 2 opened at fit @firefox (1.1s)
  ✓  121 [firefox-tagged] › test/app-mockups.spec.js:2031:3 › Mockups popup, desktop › light theme: the surface and scrim follow the app, the original keeps its colours @firefox (844ms)
  ✓  122 [firefox-tagged] › test/app-mockups.spec.js:2047:3 › Mockups popup, desktop › the wheel moves the view along its own axes, pinch and ctrl-wheel zoom, and the thread behind stays put @firefox (1.8s)
  ✓  123 [firefox-tagged] › test/app-mockups.spec.js:2087:3 › Mockups popup, desktop › Fit and actual size buttons, drag to pan, and zoom limits @firefox (1.3s)
  ✓  124 [firefox-tagged] › test/app-mockups.spec.js:2103:3 › Mockups popup, desktop › a pin placed after zoom and pan sends the original coordinates; a failed send keeps the draft @firefox (1.3s)
  ✓  125 [firefox-tagged] › test/app-mockups.spec.js:2240:3 › Mockups popup, phone › phone light: compact header, picker and zoom row, canvas, and the composer under it with Move pin, Cancel and Send comment @firefox (1.7s)
  ✓  126 [firefox-tagged] › test/app-mockups.spec.js:2346:3 › Mockups popup, phone › a 320px phone keeps the header, picker, zoom row, composer and its actions reachable @firefox (853ms)
  ✓  127 [firefox-tagged] › test/app-mockups.spec.js:2367:3 › Mockups popup, phone › after a pin one finger pans and keeps the mark; Move pin places again; pinch zooms @firefox (1.4s)
  ✓  128 [firefox-tagged] › test/app-mockups.spec.js:2407:3 › Mockups popup, phone › with the soft keyboard simulated by the visual viewport, the focused composer, Send and Cancel stay reachable @firefox (1.1s)
  ✓  119 [chromium] › test/app-mockups.spec.js:1829:3 › comparison row fixture › the comparison Mockup stays put across polls and paging and becomes unavailable, with its draft, when its exact file or media is gone @firefox (14.7s)
  ✓  129 [firefox-tagged] › test/app-mockups.spec.js:2515:3 › Mockups popup, Files, versions and integrated checks › a selected original retracted by a poll while zoomed with an unsent draft stays identified as unavailable and keeps its draft @firefox (3.2s)
  ✓  131 [firefox-tagged] › test/app-mockups.spec.js:2585:3 › Mockups popup, Files, versions and integrated checks › a reply whose version is unknown, or does not hold its screen, opens that screen alone and never another original @firefox (790ms)
  ✓  132 [firefox-tagged] › test/app-mockups.spec.js:2605:3 › Mockups popup, Files, versions and integrated checks › a sole original retracted in the same poll that removes its gallery stays identified, with its draft read-only and nothing fetched @firefox (2.9s)
  ✓  130 [chromium] › test/app-mockups.spec.js:1874:3 › comparison row fixture › the image pair Mockup goes unavailable, with its draft, when its card is retracted or names another file, and comes back with the same file @firefox (6.4s)
  ✓  134 [chromium] › test/app-mockups.spec.js:1951:3 › Mockups popup, desktop › desktop dark: centred dialog, themed canvas, 260px rail with a compact list, the second screen at Version 2 opened at fit @firefox (653ms)
  ✓  135 [chromium] › test/app-mockups.spec.js:2031:3 › Mockups popup, desktop › light theme: the surface and scrim follow the app, the original keeps its colours @firefox (456ms)
  ✓  136 [chromium] › test/app-mockups.spec.js:2047:3 › Mockups popup, desktop › the wheel moves the view along its own axes, pinch and ctrl-wheel zoom, and the thread behind stays put @firefox (622ms)
  ✓  137 [chromium] › test/app-mockups.spec.js:2066:3 › Mockups popup, desktop › keyboard: plus, minus, zero, one and the arrows act on the focused canvas only (490ms)
  ✓  138 [chromium] › test/app-mockups.spec.js:2087:3 › Mockups popup, desktop › Fit and actual size buttons, drag to pan, and zoom limits @firefox (619ms)
  ✓  139 [chromium] › test/app-mockups.spec.js:2103:3 › Mockups popup, desktop › a pin placed after zoom and pan sends the original coordinates; a failed send keeps the draft @firefox (951ms)
  ✓  133 [firefox-tagged] › test/app-mockups.spec.js:2629:3 › Mockups popup, Files, versions and integrated checks › a retracted original with a draft shows that draft read-only when selected again or when the popup is reopened, and is never fetched @firefox (4.3s)
  ✓  140 [chromium] › test/app-mockups.spec.js:2141:3 › Mockups popup, desktop › keyboard-only placement: pan the centre mark over a spot, place it, type and send; outside the original it is disabled (747ms)
  ✓  142 [chromium] › test/app-mockups.spec.js:2186:3 › Mockups popup, phone › a phone Files entry opens its original in the popup; closing returns to the Files sheet focused on that entry, also after the original was retracted (2.3s)
  ✓  143 [chromium] › test/app-mockups.spec.js:2209:3 › Mockups popup, phone › a phone Files popup whose entry has left the thread closes onto the reopened Files sheet, focused on its Close (2.7s)
  ✓  141 [firefox-tagged] › test/app-mockups.spec.js:2660:3 › Mockups popup, Files, versions and integrated checks › a version that disappears from the thread leaves the open original, its view and its draft where they were @firefox (6.6s)
  ✓  144 [chromium] › test/app-mockups.spec.js:2223:3 › Mockups popup, phone › a phone Files popup whose whole list has left the thread closes onto the thread header, since there is no sheet to reopen (2.6s)
  ✓  146 [chromium] › test/app-mockups.spec.js:2240:3 › Mockups popup, phone › phone light: compact header, picker and zoom row, canvas, and the composer under it with Move pin, Cancel and Send comment @firefox (993ms)
  ✓  147 [chromium] › test/app-mockups.spec.js:2346:3 › Mockups popup, phone › a 320px phone keeps the header, picker, zoom row, composer and its actions reachable @firefox (509ms)
  ✓  145 [firefox-tagged] › test/app-mockups.spec.js:2774:3 › Mockups popup, narrow windows, short visual viewports and Files focus › resizing the open popup to 600px and across the phone boundary keeps Comment on a spot visible and usable @firefox (3.4s)
  ✓  148 [chromium] › test/app-mockups.spec.js:2367:3 › Mockups popup, phone › after a pin one finger pans and keeps the mark; Move pin places again; pinch zooms @firefox (812ms)
  ✓  150 [chromium] › test/app-mockups.spec.js:2407:3 › Mockups popup, phone › with the soft keyboard simulated by the visual viewport, the focused composer, Send and Cancel stay reachable @firefox (702ms)
  ✓  149 [firefox-tagged] › test/app-mockups.spec.js:2796:5 › Mockups popup, narrow windows, short visual viewports and Files focus › landscape › the dialog follows a smaller, offset visual viewport and the focused composer, Send and Cancel can be reached in it @firefox (1.4s)
  ✓  151 [chromium] › test/app-mockups.spec.js:2450:3 › Mockups popup, Files, versions and integrated checks › Files in the popup offers the selected original's HTML and PNG; a failed PNG is reported and HTML stays available (716ms)
  ✓  152 [firefox-tagged] › test/app-mockups.spec.js:2836:3 › Mockups popup, narrow windows, short visual viewports and Files focus › Open thread files shows the collapsed desktop Files column and focuses a Files control that works @firefox (839ms)
  ✓  153 [chromium] › test/app-mockups.spec.js:2480:3 › Mockups popup, Files, versions and integrated checks › an older version opens its own originals with the history intact, and a standalone card opens as a single screen (718ms)
  ✓  154 [firefox-tagged] › test/app-mockups.spec.js:2866:7 › Mockups popup, narrow windows, short visual viewports and Files focus › phone Files, then a desktop › closing after the window grew to a desktop never reopens the hidden sheet and focuses a visible control @firefox (759ms)
  ✓  155 [chromium] › test/app-mockups.spec.js:2515:3 › Mockups popup, Files, versions and integrated checks › a selected original retracted by a poll while zoomed with an unsent draft stays identified as unavailable and keeps its draft @firefox (2.6s)
  ✓  156 [firefox-tagged] › test/app-mockups.spec.js:2866:7 › Mockups popup, narrow windows, short visual viewports and Files focus › phone Files, then a desktop › closing after the window grew to a desktop never reopens the hidden sheet and focuses a visible control (Files column collapsed) @firefox (683ms)
  ✓  157 [chromium] › test/app-mockups.spec.js:2548:3 › Mockups popup, Files, versions and integrated checks › the legacy gallery row opens its viewed version in that version's order on the chosen screen and returns to its own link; the picture URL stays on the link (519ms)
  ✓  158 [chromium] › test/app-mockups.spec.js:2585:3 › Mockups popup, Files, versions and integrated checks › a reply whose version is unknown, or does not hold its screen, opens that screen alone and never another original @firefox (495ms)
  ✓  159 [chromium] › test/app-mockups.spec.js:2605:3 › Mockups popup, Files, versions and integrated checks › a sole original retracted in the same poll that removes its gallery stays identified, with its draft read-only and nothing fetched @firefox (2.5s)
  ✓  160 [chromium] › test/app-mockups.spec.js:2629:3 › Mockups popup, Files, versions and integrated checks › a retracted original with a draft shows that draft read-only when selected again or when the popup is reopened, and is never fetched @firefox (2.5s)
  ✓  161 [chromium] › test/app-mockups.spec.js:2660:3 › Mockups popup, Files, versions and integrated checks › a version that disappears from the thread leaves the open original, its view and its draft where they were @firefox (6.4s)
  ✓  162 [chromium] › test/app-mockups.spec.js:2696:3 › Mockups popup, Files, versions and integrated checks › a PNG that is running or has failed belongs to its own screen: the next screen starts clean and the failure waits on its original (1.3s)
  ✓  163 [chromium] › test/app-mockups.spec.js:2729:3 › Mockups popup, Files, versions and integrated checks › with an open desktop aside and an unsent draft, a mockup opened from chat traps Tab, closes on Escape and returns focus with the aside draft intact (603ms)
  ✓  164 [chromium] › test/app-mockups.spec.js:2774:3 › Mockups popup, narrow windows, short visual viewports and Files focus › resizing the open popup to 600px and across the phone boundary keeps Comment on a spot visible and usable @firefox (2.1s)
  ✓  165 [chromium] › test/app-mockups.spec.js:2796:5 › Mockups popup, narrow windows, short visual viewports and Files focus › landscape › the dialog follows a smaller, offset visual viewport and the focused composer, Send and Cancel can be reached in it @firefox (988ms)
  ✓  166 [chromium] › test/app-mockups.spec.js:2836:3 › Mockups popup, narrow windows, short visual viewports and Files focus › Open thread files shows the collapsed desktop Files column and focuses a Files control that works @firefox (465ms)
  ✓  167 [chromium] › test/app-mockups.spec.js:2866:7 › Mockups popup, narrow windows, short visual viewports and Files focus › phone Files, then a desktop › closing after the window grew to a desktop never reopens the hidden sheet and focuses a visible control @firefox (463ms)
  ✓  168 [chromium] › test/app-mockups.spec.js:2866:7 › Mockups popup, narrow windows, short visual viewports and Files focus › phone Files, then a desktop › closing after the window grew to a desktop never reopens the hidden sheet and focuses a visible control (Files column collapsed) @firefox (505ms)

  168 passed (2.2m)
```
