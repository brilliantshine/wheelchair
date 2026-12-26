# T3a · Restart lead

- `viewer/app/quiet.js` computes when a lead's stall needs a card. It keeps one open card, respects existing recovery, and uses the same roster evidence and open-step check as the helper ladder. Clear resolves the card in the transaction that clears the stall.
- `viewer/app/threads.js` validates the press under lock, saves an attempt, and restricts dismissal to the ended stall. `viewer/app/hub.js` schedules the existing restart entry points after that lock releases. The quiet pass uses current launch state to render waiting and running text and uses restart outcomes to carry failure text forward.
- The first-start rule is reused from `assistant-notices.js`. The UI can call `quiet.restartInProgress(hub, thread)` with the authoritative thread.

## Coverage

| Check | Test | File |
|---|---|---|
| 1 | Restart lead 1: each stall reaches its card at the specified time | `viewer/test/app-quiet.test.js` |
| 2 | Restart lead 2: idle waits five minutes from activity, and needs no roster evidence | `viewer/test/app-quiet.test.js` |
| 3 | Restart lead 3: each active hold defers the card until it ends | `viewer/test/app-quiet.test.js` |
| 4 | Restart lead 4: promoted lead recovery goes first and failure exposes the card | `viewer/test/app-lead-succession.test.js` |
| 4 | Restart lead 4: automatic project lead recovery goes first and a failure exposes the card | `viewer/test/project-lead.test.js` |
| 5 | Restart lead 5: first start keeps the failure notice and later starts get the card | `viewer/test/app-quiet.test.js` |
| 6 | Restart lead 6: an answered Sessions ended card suppresses only the same exit | `viewer/test/app-quiet.test.js` |
| 7 | Restart lead 7: progress, a moved queue and turn completion close their cards | `viewer/test/app-quiet.test.js` |
| 8 | Restart lead 8: live terminal, live native and ended leads keep the queued message once | `viewer/test/app-live-restart.test.js` |
| 8, 10 | Restart lead 8 and 10: a gated lead retries failed initialization and sends the queued work once | `viewer/test/app-lead-succession-init.test.js` |
| 9 | Restart lead 9: simultaneous presses start one lead for ordinary and package member threads | `viewer/test/app-live-restart.test.js` |
| 10 | Restart lead 10: a refusal and an asynchronously failed launch retain the reason and allow retry | `viewer/test/app-live-restart.test.js` |
| 11 | Restart lead 11: a saved press alone does not disable the card after a hub restart | `viewer/test/app-live-restart.test.js` |
| 12 | Restart lead 12: a cleared card starts nothing and an assistant press gets 403 | `viewer/test/app-live-restart.test.js` |
| 13 | Restart lead 13: the project follow journal can report the card | `viewer/test/app-quiet.test.js` |
| C5 | Restart lead C5: Pi ignores Enter and its real failed submit leaves the message queued for the card | `viewer/test/app-quiet.test.js` |
| C8 | Restart lead C8: a waiting message starts after the press and before restart admission | `viewer/test/app-live-restart.test.js` |
| C9 | Restart lead C9: an ended lead waits for a slot, closes on success and can retry failure | `viewer/test/app-live-restart.test.js` |
| Dismiss | Restart lead can only be dismissed when the lead ended | `viewer/test/app-quiet.test.js` |

The promoted recovery failure test reports the failed initialization where T3c will report it. The existing Antigravity pool-override test retains its assertions, with each placement override scoped to a subtest. It previously left a fake placement function installed for C9. No existing behavioral assertion was removed or weakened.

## Outstanding

- `viewer/app/quiet.js:302` uses `activeLead`. Its existing fallback in `viewer/app/lead-recipient.js:5` only selects a live session, so legacy ended leads with no recorded `active_lead` can lose their stall without getting a card. The existing latest-root selector at `viewer/app/live-restart.js:333` is private. Exporting that selector needs clearance to touch the route module.
- `viewer/app/hub.js:684` rereads under the thread lock and dispatches afterward. C8 tests delivery before that reread. Delivery between the reread and live or ended restart admission can still clear the stall. Those routes need a guarded admission check inside the lock they acquire. The gated route checks again inside its admission callback.
- Archive commits directly in `viewer/app/archive-confirmed.js:362`. T3a handles card closure on quiet-state writes and press reconciliation. The Archive path needs an explicit integration call so the saved card is answered at Archive commit.

## Choices

- `quiet.js` associates legacy thread-level **Sessions ended** cards with a lead's exit by checking their lead-specific title and creation time against that lead's end.
- `quiet.js` keeps a pressed card associated with the original stall until the replacement settles. A failed replacement that becomes current takes ownership of the same card so the next press can target it.
- `threads.js` returns `open`, `running`, or `closed` from the card press. The detached marker carries the card attempt id and the stall id so a later stall cannot inherit an earlier click.
- The C5 fixture drives `MachineService.submit` with a tmux pane that keeps the draft after Enter. The fixture clocks the hub watchdog and card pass directly.

## Documentation follow-through

The current guide's stopped-lead section describes the thread restart only for a lead that already ended. The Agents guide describes its separate live restart action. The assistant and project lead guide describes the previous ended, startup and turn alerts and the **Could not start the lead** surface. The Threads guide still names **The new lead could not finish starting** and **Stop and restart**. T4 and T5 own the UI and guide revisions. The viewer router's row for `quiet.js` and the card-press API should explain the timing owner, the new system needs reason and the detached result.

## Validation

```text
cd viewer && node --test test/app-quiet.test.js test/app-live-restart.test.js test/app-ended.test.js test/app-lead-succession-init.test.js test/app-lead-succession.test.js test/project-lead.test.js test/assistant.test.js test/app-project-follow.test.js
exit 0
1..494
# tests 543
# suites 0
# pass 543
# fail 0
# cancelled 0
# skipped 0
# todo 0
```

```text
node test-support/pick-tests.js --base 07de17a4e20604186c300c26e5c0b5c9e8a535d9
exit 0
```

The picker selected 129 viewer files and four machine files. Both generated supervised commands were run. The first complete pass and isolated reruns produced these results.

```text
  FAIL viewer/test/app-planning-remote-single.test.js (exit 1, 151.4s) [20/129]
[cache] viewer-node: 128 passed, 1 failed, 0 cached
  FAIL machine/test/switch-http.test.js (exit 1, 44.7s) [4/4]
[cache] machine: 3 passed, 1 failed, 0 cached

node --test viewer/test/app-planning-remote-single.test.js
exit 0
# tests 23
# pass 23
# fail 0

node --test machine/test/switch-http.test.js
exit 0
# tests 15
# pass 15
# fail 0
```

The isolated runs used the same supervisor and the machine run used the picker's hook setup and finalization.

Both generated commands then passed in a second picker run.

```text
viewer-node exit 0
[cache] viewer-node: 127/129 cached (~1314.1s CPU saved), 2 to run
  PASS viewer/test/app-hub-delivery.test.js (24.7s) [1/2]
  PASS viewer/test/app-planning-remote-single.test.js (125.4s) [2/2]
[cache] viewer-node: 2 passed, 0 failed, 127 cached

machine exit 0
[cache] machine: 3/4 cached (~62.9s CPU saved), 1 to run
  PASS machine/test/switch-http.test.js (11.2s) [1/1]
[cache] machine: 1 passed, 0 failed, 3 cached
```
