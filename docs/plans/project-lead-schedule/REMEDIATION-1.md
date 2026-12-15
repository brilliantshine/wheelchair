# Remediation 1 — verification attempt 1

Checked commit: 688fda15f18c7c75fb26017657788a51fb8b08a0. Verdict: FAIL, one gap. No rare paths. The full run had not been run.

## Gap, verbatim

> GAP: Check once built #C2 — Saved-idea Board placement (`board-move --if-auto`) is refused with `403 follow update turns are read-only` after a scheduled run has ended and before Collin writes again, instead of working as it does when no run has happened; `requestAutoGroup` queues a `source: 'app'` turn that tells the project lead to call `wc.js project-lead board-move <id> --group <group-id> --if-auto`, but `source: 'app'` never clears `session._follow_update_turn`, so `hasFollowTurnFence` remains true (`state: 'ended'`) and `project-lead-actions.js` rejects `board-move`. The test cited for C2 (`app-project-delegation.test.js` test 16) instead called `/wheelchair/api/machine/board` (`action: 'place'`) using the stub thread's own session, which is the thread-lead endpoint rather than project-lead saved-idea placement. — `viewer/app/project-lead.js:420-435`, `viewer/app/project-follow-delivery.js:291-315`, `viewer/app/project-lead-actions.js:256-273`, `viewer/app/lead-input.js:597-599`, `viewer/app/sessions.js:2968`, `viewer/test/app-project-delegation.test.js:2095-2120`

Judged normal use: an idea saved after a run, before Collin writes again, is an ordinary day. The same refusal exists on main after an ordinary follow update, and the same fix covers it.

## Task

### R1: let the project lead place a saved idea on the Board after a run has ended

Gap found by verification attempt 1 (Check Once Built C2). The expected result is in the plan: a saved idea that needs placing after a run has ended, before Collin writes again, is placed as it is when no run has happened.

What happens today. `requestAutoGroup` (`viewer/app/project-lead.js:409-449`) queues an app message, marked `auto_group: true`, telling the project lead to run `board-move <id> --group <group> --if-auto`. After any follow update or scheduled run ends, `_follow_update_turn` stays `{state: 'ended'}` until Collin writes or presses a card (`clearTurnAuthority`). So `hasFollowTurnFence` is true, `followTurnScope` returns read-only, and `checkScope` (`viewer/app/project-lead-actions.js:295`) refuses the `board-move` with 403. The old C2 test used the thread lead's own `/machine/board` route, so it missed this.

Build this, and only this:

1. Where an accepted entry clears the turn authority for `user` and `card` (`viewer/app/lead-input.js:597-599` and `viewer/app/sessions.js:2968`), an accepted entry of any other source sets or removes a mark on an existing ended `_follow_update_turn`: `placing: true` when that entry has `auto_group === true`, otherwise the mark is deleted. Put it in one small helper beside `clearTurnAuthority` in `project-follow-delivery.js` and call it from both places. It never creates `_follow_update_turn` and never touches an active one. A new follow update or run replaces the object, so the mark goes with it.
2. `followTurnScope` adds `placing: true` to its read-only result only when the mark is set, the turn's state is `ended`, the caller sent no submit id, the session is live, and nothing else causes the fence (no active follow turn, and no reserved, uncertain or detached update). Share the existing conditions of `hasFollowTurnFence`; do not write them twice.
3. `checkScope` then allows exactly one thing for such a scope: `board-move` where `moves` is a non-empty array and every move has `if_auto === true`. `boards.moveItems` already refuses to change an idea that has a group or that Collin placed. Everything else stays refused: a `board-move` without `if_auto`, a mixed list, `board-group`, `save-idea`, `message`, `delegate`, `start`, and schedule create, change and cancel.

Do not change the machine service: it has no fence once the turn has ended. Say in the report how you confirmed that.

Tests, each named as given. (*) means break the code once, watch it fail, restore it, and paste the failure.
1. (*) Replace `16. Board placement after a run matches an ended follow update and no run` in `viewer/test/app-project-delegation.test.js`. Use the project lead's real action through `dispatch` from `project-lead-actions.js`, with `board-move` and `if_auto: true`, in three cases: no run, after an ended follow update, after a settled run. The placing message goes through the real `requestAutoGroup`, queue and acceptance, not a mark set by hand. In each case the idea starts ungrouped and ends in the group, and the action's receipts match.
2. (*) During that placing turn after a settled run, each action in the refused list above gets 403 and changes nothing. A `board-move` with one `if_auto` move and one without is refused whole.
3. The mark ends: after the placing turn, an accepted app message that is not a placing message (for example "Continue." or a helper's report) makes the same `if_auto` move refused again. A new scheduled run or follow update also refuses it.
4. In `viewer/test/app-project-schedule-e2e.test.js`, `7. a saved idea is placed on the Board after a run ends`: on the real hub and machine, a run ends, an idea is saved without a group while a group exists, the machine types the placing message, and the `board-move` sent through the machine's `/v1/agent/project-lead` relay succeeds. Use that file's `typed()` helper, so the transcript is written only after Enter.

Files you own: `viewer/app/project-follow-delivery.js`, `viewer/app/project-lead-actions.js`, `viewer/app/lead-input.js`, `viewer/app/sessions.js` (only the lines named above), `viewer/test/app-project-delegation.test.js`, `viewer/test/app-project-schedule-e2e.test.js`, and `viewer/test/helpers/hub-machine.js`.

Validation:
- `npm --prefix viewer test -- test/app-project-delegation.test.js test/app-project-schedule-delivery.test.js test/app-project-follow-delivery.test.js test/app-project-follow-recovery.test.js test/project-lead.test.js`
- `npm --prefix viewer test -- test/app-project-schedule-e2e.test.js`, three times in a row, all passing

Task id: R1. Put the full 40-character commit id in your result card. No screens change, so no screenshots.
