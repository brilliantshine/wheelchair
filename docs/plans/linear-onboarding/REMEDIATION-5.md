# Remediation 5

Verification attempt 5 on commit a926781bb4c7b14547021510d836eb3105b4d91d: GPT verifier FAIL with two gaps, Gemini verifier PASS. Neither was judged a rare path. `quick-off-on` is the second attempt at the pause gap first seen in attempt 4 (`off-pause-unlock`): that fix made a noticed hold last until Resume, but an off and on inside ten seconds was never noticed.

## Gaps

- **quick-off-on** (T26): S2 — Switching the board off and back on between setup refreshes can settle a held create before Resume. In the fake-Linear reproduction, a running setup finished both rows without Resume. A manually paused setup stayed paused but unlocked and settled the first row. The settings save records the board change without recording the setup hold, so the runner only sees a hold if upkeep observes the board while it is off. viewer/app/linear-board/index.js:288, viewer/app/linear-setup/upkeep.js:49.
- **proposal-control-fill** (T27): [proposal-control-fill] The desktop and phone proposal mockups use a lighter fill for the search box, action menus, and issue editor fields. The build renders them in #14161a, which is also the editor background. The approved controls use #1c1f25, so the fields visibly stand apart from the editor. This is a control-surface difference in both captures. viewer/pages/app.css:94.

## Tasks

### T26 — Switching Linear off pauses the setup at once

Plan slug `linear-onboarding`, task `T26`. An independent checker found that a quick off and on escapes the pause. Write the cause note first (what went wrong, where, why the fix belongs there), put it in the commit after a line `Cause:` and in a **Cause** section of your report.

#### Your files

`viewer/app/linear-board/index.js`, `viewer/app/linear/index.js`, `viewer/app/linear/projects.js`, `viewer/app/linear/signin.js`, `viewer/app/hub.js` (the line beside `onTurnedOn`, and one more if needed), `viewer/app/linear-setup/index.js`, `viewer/app/linear-setup/upkeep.js`, `viewer/test/linear-setup-runner.test.js`, `viewer/test/linear-board-on.test.js`, and the line for these modules in `viewer/AGENTS.md` if its text becomes untrue.

#### The gap, verbatim

"S2 — Switching the board off and back on between setup refreshes can settle a held create before Resume. In the fake-Linear reproduction, a running setup finished both rows without Resume. A manually paused setup stayed paused but unlocked and settled the first row. The settings save records the board change without recording the setup hold, so the runner only sees a hold if upkeep observes the board while it is off. viewer/app/linear-board/index.js:288, viewer/app/linear-setup/upkeep.js:49."

The Spec says a running setup pauses when Linear is turned off and that the pause takes effect at once, and that a started row stays locked until Resume if Linear is off (PLAN.md S2, Pause and Linear off). Today only `refreshOnce` in `upkeep.js` records that hold, and it runs on the ten-second tick, on page reads and before each runner step. Off and on again between two of those leaves no trace.

#### What to build

`refreshOnce` stays the only code that decides and saves the hold. What is missing is the call at the moment Linear goes off. Two events need it:

1. **The board setting is switched off.** `saveSettings` already tells the setup when the board turns on (`onTurnedOn`, `turnedOnHandlers`, `hub.js:84`), using the effective `this.on(...)` before and after the save. Add the matching `onTurnedOff` for the other direction, called after the save and awaited before `saveSettings` returns, and before `sync.tick()`. In `hub.js` connect it to the setup's `refresh` for that project's key.
2. **The project stops using its workspace**: "Stop using Linear here", changing to another workspace, or signing out of the workspace (`projects.move`, `signin.signout` through `clearWorkspace`). Stopping here keeps the sign-in, so the same workspace can be chosen again within seconds. Add one hook on the Linear service, in the style of `onSettled`, that tells the setup which project keys lost their workspace. Connect it in the setup or the hub to the same `refresh`.
   **Do not await a refresh while a lock is held.** `move` runs inside `projects.exclusive` and `writes.exclusive`, and sign-out also inside the sign-in's own lock; a setup refresh can wait behind a runner step that waits for those locks. Notify after the locks are released and before the request is answered. For sign-out, notify before the long wait in `finishSignout` if that is possible without holding a lock; otherwise after it. Read the order of the locks and write in the report why no deadlock is possible.

A failing handler never fails the user's save: log one plain internal line, as `turnedOnHandlers` does. If one helper can run both handler lists, use one. Add no second copy of the hold rule, no timestamp or revision comparison in the runner, no sleep and no polling.

A project removed and added again, or a sign-in that Linear itself ends and the user renews, within one ten-second tick is accepted as is. Do not build for those.

#### Numbered tests (existing files; each must fail without the fix)

Never call `linearSetup.refresh` or `tick` yourself between off and on; use the real routes. For each, check after the on step and a few ticks, then Resume: the rows finish, and each has exactly one `CreateIssue`.

1. Running setup, first create held in the fake, board switched off and straight on through the settings route, reply released, ticks: the job is paused with a reason, the first row is locked with no result, and nothing more is sent.
2. The same when the user had already paused.
3. Running setup with the create held: the project stops using the workspace through its real route and chooses the same one again at once: paused with a reason until Resume. The old workspace's queued write may be dropped on leaving; the saved issue id must still give exactly one issue after Resume.
4. A setup runner step is in progress (create held in the fake) while the board is switched off, and while the project leaves the workspace: both requests answer within a deadline of a few seconds (no deadlock).
5. A settings save that leaves the board on (a lane change) does not pause a running setup.
6. A `comparing` setup keeps its state across off and on, as today (name the test if one exists).

#### Validation (paste the summary lines)

- `node test-support/code-checks.js`
- `npm --prefix viewer test -- test/linear-setup-runner.test.js test/linear-setup.test.js test/linear-setup-edits.test.js test/linear-setup-wake.test.js test/linear-create-card.test.js test/linear-board-on.test.js test/linear-board-create.test.js test/linear-resource-writes.test.js test/project-lead-linear.test.js`
- every other `viewer/test/linear*.test.js` file, in a second run
- run tests 1 to 4 twenty times with all CPUs busy and paste the count of failures (must be 0)

### T27 — Setup and card colours match the mockups

Plan slug `linear-onboarding`, task `T27`. An independent checker found field backgrounds that differ from the approved mockups. Earlier rounds each found one more visual difference, so this task also measures everything that is left. Write the cause note first, put it in the commit after a line `Cause:` and in a **Cause** section of your report.

#### Your files

`viewer/pages/linear-setup.css`, `viewer/pages/linear-create-card.css`, `viewer/test/linear-setup.spec.js`, `viewer/test/linear-create-card.spec.js`. Another worker is changing server files at the same time; do not touch them. `viewer/pages/app.css` stays as it is: its control styles serve every other page.

#### The gap, verbatim

"[proposal-control-fill] The desktop and phone proposal mockups use a lighter fill for the search box, action menus, and issue editor fields. The build renders them in #14161a, which is also the editor background. The approved controls use #1c1f25, so the fields visibly stand apart from the editor. This is a control-surface difference in both captures. viewer/pages/app.css:94."

#### What to do

1. In the setup page (`#linear-setup`), the search box, every menu and every editor field (input, menu, text area) get the mockup's fill `#1c1f25`, and the mockup's border `#3a3f48`. Use the app's colour tokens that have those values in the dark theme (`--panel`; look up which token is `#3a3f48`), never raw colours, so the light theme keeps working. Set them once for all these controls, not per place.
2. Then measure. For each of the ten mockup files in the Spec's Mockups list, at its listed size, open the mockup and the built screen in the same state in Chromium and list, for every kind of element (page, card, group head, row, editor, field, button, secondary button, link, chip, count, badge, progress bar, warning, attention box, hint text, heading), the computed background, border colour, border width, corner radius, text colour and font weight. Put the table in the report: element, mockup, built, and "same", "fixed" or "kept: why".
   Fix every difference on these screens that a token or a small rule can fix. Keep: the app's own top bar, project picker, tabs and font; Decision 16's stopped content; the lane choices in settings; focus outlines; a colour where the app's token is the accepted equivalent and within a few steps of the mockup's (say so). Do not change sizes or spacing that the existing tests fix. The settings screen and the plain app cards are measured only; report differences there instead of fixing them.
3. If the app has a light theme, look at the proposal page with an open editor in it at 1280 wide: fields still stand apart from the editor and text is readable. If it has none, say so in the report.

The states and sizes are already produced by the screenshot runs in `linear-setup.spec.js` and `linear-create-card.spec.js`; `reports/T24.md` explains how to run them.

#### Numbered tests (existing files; each must fail without its fix)

1. On the proposal page with an editor open, at 1280 and 390 wide: the search box, the action filter, a row's menu and each editor field have the same background as the card, and not the editor's background; the border is the stronger line colour. Extend an existing proposal test.
2. One assertion for each further difference you fix, added to the existing test for that screen.

#### Screenshots

Save all ten screens at their listed sizes in a folder in your own temp folder, named as in `reports/T24.md`, and give the full paths. Send your result without a `comparison` field; the sub-lead attaches them.

#### Validation (paste the summary lines)

- `node test-support/code-checks.js`
- `npm --prefix viewer run test:browser -- test/linear-setup.spec.js test/linear-create-card.spec.js test/project-linear.spec.js test/background-settings-surfaces.spec.js`
