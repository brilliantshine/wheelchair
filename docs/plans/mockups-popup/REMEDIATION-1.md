# Mockups popup remediation 1

Checked commit 51a5465c1363c5bd5b75611bcc59e405848e1d81. All three Check Once Built rows passed in Chromium and Firefox. The focused Chromium jump-to-latest failure and the picked Gemini tool-name guard failure reproduced on the comparison commit.

GAP: [desktop-layout] Approved desktop dark at 1440 × 900 — The rail adds “changed” and “unchanged” to the version badges, puts the selected row number on its own line, and adds “1 is actual size” to the keyboard hint — desktop capture pair, `viewer/pages/thread.js:4341` and `viewer/pages/thread.js:4368`.
GAP: [phone-layout] Approved phone light at 390 × 844 — The header reads “Home, tonight · Version 2” across two lines instead of the approved single-line “Home · Version 2”. The header is 69 px tall versus 61 px. Close and Send use light blue with dark text instead of deep blue with white text, and both the canvas hint and pin status add copy — phone capture pair, `viewer/pages/thread.js:4301`, `viewer/pages/thread.css:1155` and `viewer/pages/diagram.js:166`.
GAP: Unavailable original — When the exact HTML file disappears while its card remains listed, reopening preserves the draft but leaves Send, HTML and PNG enabled after the original route returns HTTP 404 — reproduced in Chromium and Firefox, `viewer/pages/mockup-popup.js:52` and `viewer/pages/mockup-popup.js:166`.
GAP: Narrow viewport controls — Resizing an open popup to 600 px clips the entire Comment on a spot control. In both browsers the button starts beyond the dialog’s right edge — `viewer/pages/thread.css:1061` and `viewer/pages/thread.css:1145`.
GAP: Keyboard viewport — At 844 × 390 with a simulated visual viewport spanning y=85–290, the dialog stays at y=24 and Send and Cancel sit at y=315–359 below the visible area — Chromium landscape probe, `viewer/pages/thread.js:4189` and `viewer/pages/thread.css:1145`.
GAP: Open thread files — With the desktop Files sidebar collapsed, the action closes the popup, leaves Files hidden and drops focus to the document body — Chromium probe, `viewer/pages/thread.js:4158` and `viewer/pages/thread.css:576`.
GAP: Files focus after resize — Opening from the phone Files sheet, resizing to desktop and closing leaves the thread inert behind a Files sheet with `display: none`. Focus lands on the document body — reproduced in Chromium and Firefox, `viewer/pages/thread.js:4258` and `viewer/pages/thread.css:302`.

## Tasks

- T2 owns exact original URL availability and the placed phone canvas hint.
- T3 owns approved layout geometry and copy, narrow/short viewport reachability, and desktop/phone Files focus.

## Dispatch blocked

The independent verdict is FAIL on 51a5465c1363c5bd5b75611bcc59e405848e1d81. The live build setting was Full at acceptance. Remediation tasks T2 and T3 are pending. Both authorized worker launches returned `wc: hub unavailable` twice, with stage-required delays between attempts. A serialized third T2 launch returned the same error. `wc.js session list` also returned it. The local viewer and machine services reported active, and the configured hub's session route answered an unauthenticated reachability probe with HTTP 401. The authorized session call remains blocked. The verifier report was mirrored to scratch before its final relay, and its comparison roster had not yet received the report at the last comparison-status query.

Resume with the saved scratch briefs at `/tmp/mockups-popup-verification.o01WEi/T2-brief.md` and `T3-brief.md`. Use the already issued attempt IDs `mockups-popup-remediation1-T2` and `mockups-popup-remediation1-T3` after authorized session calls recover. No remediation branch was created by the failed dispatches. Hold the plan at verifying until the gaps are corrected, independently verified and covered by the full run. The full runner has not started.

The roster responded at the next resume and confirmed Full mode, the original verifier still live, and no remediation worker created. Reissuing the saved launches again stalled. T2 returned `wc: hub unavailable`, T3 ended without a launch receipt, and listing returned `wc: hub unavailable`. After the required delay, a serialized retry of the same T2 attempt also returned `wc: hub unavailable`. A request to re-emit the original verifier report was queued, but comparison status still shows no report for that roster. T2 and T3 remain pending and no remediation attempt has been charged. A recovered roster read alone did not establish that worker starts or verifier intake had recovered.

### Timed serialized retry

On 2026-12-12 UTC, after the retry delay, one authorized `wc.js session start --role worker --tier standard --provider claude` call for task `T2`, attempt `mockups-popup-remediation1-T2`, ran from 07:12:55 to 07:14:28. It used the saved brief and title and had no other worker launch outstanding. After 93 seconds it exited 1 with exactly `wc: hub unavailable`. Both local user services were active during the call. Their filtered journals had no matching session or timeout error in that interval.

The authorized `wc.js session list` immediately afterward succeeded in 2 seconds, ending at 07:14:42 UTC. It reported Full verification and no remediation worker. No new worktree appeared. This isolates the observed failure to the launch operation while the roster route answers; the timing and CLI error do not identify the failing downstream service. T2 and T3 remain pending, T3 was not dispatched in this retry, and no remediation attempt was charged. The original verifier and its comparison roster were left in place.

### Verifier report delivery

The original verifier, `wc-4d7c0ee02ff3-verifier`, completed its FAIL report for `51a5465c1363c5bd5b75611bcc59e405848e1d81`. The Codex transcript for its checkout records both resend requests and both full FAIL responses on 2026-12-12 UTC.

| Request reached verifier | Verifier re-emitted report |
|---|---|
| 07:09:16.748 | 07:10:06.157 |
| 07:16:02.249 | 07:16:47.791 |

The live verifier entry in the machine registry has both `codex_thread_id` and `source_transcript` unset. The Codex transcript exists for this verifier checkout, but the normal transcript lookup requires the thread ID. The hub still has no verifier result or comparison registration, so round 1 cannot seal its comparison roster.

The saved report is at `/tmp/mockups-popup-verification.o01WEi/verifier-1-report.md`. The latest response recovered from the transcript is at `/tmp/mockups-popup-verification.o01WEi/verifier-1-reemitted-report.md`. The original captures remain in `/tmp/mockups-popup-verification.o01WEi/verifier-1-captures/`.

Wait for the transcript association to recover before requesting another resend. Leave the registry, original verifier and comparison roster in place. T2 and T3 remain pending.

### Later single launch retry

On 2026-12-12 UTC, the single authorized T2 launch ran from 11:02:23 to 11:03:55. It used `mockups-popup-remediation1-T2`, the original `T2-brief.md`, title “Keep unavailable originals and drafts safe”, Claude provider and Standard tier. After 92 seconds it exited 1 with exactly `wc: hub unavailable` and returned no launch receipt. The launch remains unresolved. No T3 launch or verifier resend was requested. The original capture and roster are retained, and the transcript-association recovery is tracked in `bec032e67c26`.

The command and outcome are saved at `/tmp/mockups-popup-verification.o01WEi/T2-serialized-launch-latest.log`.

### Replacement sub-lead launch

The authorized Full roster showed the former sub-lead stopped and no T2 or T3 worker. The hub takes the same thread lock for the roster and worker starts, and saves the worker reservation before contacting the machine. Git showed only the two original worker branches and checkouts. With no predecessor reservation to resume, the replacement sub-lead issued one T2 start under its own starter identity with the saved attempt string, Claude Standard lane and task scope. The scratch brief updates only the sub-lead address.

On 2026-12-12 UTC, that call ran from 11:07:08 to 11:08:43 and exited 1 with `wc: hub unavailable` and no receipt. A subsequent authorized roster read succeeded and again showed no T2 or T3 worker. No new worker branch or worktree appeared. The launch path is still blocked. The CLI error does not identify which hop failed. T2 and T3 remain pending under Full verification. The original verifier is still live, and its round and captures were preserved. The stopped worker's uncommitted test diff remains in its checkout.

The launch and roster are saved in `/tmp/mockups-popup-verification.o01WEi/T2-restart-launch.log` and `T2-restart-roster.json`.

### Retry after launch investigation

The lead relayed that the hub thread and machine registry had no record of the former starter's 11:02:23–11:03:55 UTC T2 call on 2026-12-12. Neither service journal showed a launch for that call, and both services handled a different thread's verifier during the same window. A fresh authorized roster also showed no pending replacement-owned T2 start.

One authorized retry used the same T2 attempt string and replacement-owned brief from 11:10:52 to 11:12:29 UTC. It exited 1 after 97 seconds with `wc: hub unavailable` and no receipt. The subsequent authorized roster answered and showed no T2 or T3 entry, and Git showed no new worker branch or worktree. Both services were active, and their journals had no matching launch error in the retry window. T2 and T3 remain pending under Full verification. The roster still shows the original verifier live.

The retry log and roster snapshots are saved in `/tmp/mockups-popup-verification.o01WEi/T2-lead-retry-launch.log`, `T2-lead-retry-before-roster.json` and `T2-lead-retry-after-roster.json`. Earlier launch logs remain in the same directory.

### Retry after delivery resilience PR #373

With the canonical checkout and both services on `3d1468b56`, the preflight Full roster showed the original verifier live and no remediation worker. The exact replacement-owned T2 request for `mockups-popup-remediation1-T2` ran from 21:17:11 to 21:17:23 UTC on 2026-12-12. It exited 1 with `wc: {"refused":true,"error":"worker task is not active"}` and no receipt.

For that attempt, the machine relay logged a timeout at 21:17:18.354438 UTC, then the hub logged `hub-admission outcome=terminal-refusal` at 21:17:22.962439 UTC and the relay logged the same outcome at 21:17:22.993091 UTC. Neither journal had a `hub-machine-start` or `machine-start` line for T2 in the retry window. The authorized roster at 21:17:34 UTC showed no T2 or T3 entry, and Git showed no new worker worktree.

The running hub checks comparison worker eligibility against `thread.pinned.progress.tasks` in `viewer/app/comparison-workflow.js:39`. Verify progress excludes that field under `viewer/app/card.js:403`, and `viewer/app/cards.js:323` preserves Verify progress when build progress is posted. The committed task table shows T2 and T3 pending, but the supported Verify workflow supplies no task row to this admission check. T3 remains pending. Full verification, the original live verifier, the comparison round and the captures were preserved.

The evidence is in `/tmp/mockups-popup-verification.o01WEi/T2-pr373-launch.log`, `T2-pr373-launch-diagnostics.log`, `T2-pr373-before-roster.log` and `T2-pr373-after-roster.log`.

### Resumed after PRs #374 and #375

On canonical deployment `0c4649ab1`, the exact replacement-owned T2 request returned an accepted receipt for `wc-4d7c0ee02ff3-worker-3` at 01:02:55 UTC on December 13. The Full roster and Git checkout both matched its attempt and branch. The subsequent T3 request returned an accepted receipt for `wc-4d7c0ee02ff3-worker-4` at 01:03:47 UTC, also matching the roster and its own checkout. The workers use their saved scopes, existing task IDs and Claude Standard lanes. The launch and roster logs are in `/tmp/mockups-popup-verification.o01WEi` with the prefix `resume-375-`.

Verification 1 remains in history. The current owner's exact reconciliation found no original completion record. It confirmed preserved custody, zero missing sources and a required stop. After stopping the original verifier, the same round, slot and attempt reconciliation confirmed the exact stop. The original FAIL report and captures remain in scratch. The supported recovery responses are stored there with the prefix `resume-374-`. The fresh cohort will check the repaired commit.
