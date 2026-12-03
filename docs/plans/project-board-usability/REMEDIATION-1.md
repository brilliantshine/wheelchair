# Remediation 1 — `project-board-usability`

Verified commit: `28b5a43631a94d1bd00a9ed8ec2c69cca8d4bd7d`
Verifier: `wc-fd891ce1f25f-verifier` (`claude / claude-opus-5-5`)

## Gaps (verbatim)

- GAP: Validation command `npm --prefix viewer run test:browser -- app-project-board.spec.js` — the new test `quick manage gestures › pending move locks normal controls and failed move rolls back` fails some of the time, so this Spec validation command does not reliably pass. — First full run: `exit 1`, `1 failed [chromium] … app-project-board.spec.js:255:3 … 31 passed (1.0m)`. Running only that test with `--repeat-each=10`: `exit 1`, `4 failed` (3 Chromium, 1 Firefox) `16 passed`. Every failure has the same error: `locator.scrollIntoViewIfNeeded: Element is not attached to the DOM` at `viewer/test/app-project-board.spec.js:163`, reached from `:269`. Line 269 starts the second drag as soon as the error banner shows. The `refresh()` that follows a failed move (`viewer/pages/project-board.js:43`) then redraws the board, which replaces the card element that `dragStart` is about to scroll to. The problem is in the test, not the product: the rollback itself works. Because this test file is new on the branch, the failure is the branch's, not something already on main.

## Tasks

### R1 — Eliminate post-failure refresh race in `app-project-board.spec.js`

- **Plan slug:** `project-board-usability`
- **Task ID:** `R1`
- **Lead session:** `wc-fd891ce1f25f-lead`
- **Ownership boundary:** `viewer/test/app-project-board.spec.js` (and your report `docs/plans/project-board-usability/reports/R1.md`). Do not modify `viewer/pages/project-board.js`, `viewer/pages/views.css`, or any other file.
- **Objective:** Fix the race in `quick manage gestures › pending move locks normal controls and failed move rolls back` (`viewer/test/app-project-board.spec.js:255-270`) where line 269 starts the recovery drag while the best-effort `GET /api/boards` refresh triggered by the failed `PUT` (`viewer/pages/project-board.js:43`) is still in flight and detaches the card DOM node mid-`scrollIntoViewIfNeeded`.
- **Implementation guidance:**
  - Before releasing the failed drag on line 267 (`await page.mouse.up()`), register a `page.waitForResponse` for the follow-up `GET` to `/api/boards` (or wait for the post-failure refresh response to complete and the subsequent render to settle) before invoking `dragStart` on line 269.
  - Keep all existing assertions: immediate local rollback (`data-col-id="backlog"`), visible `.board-error`, and the follow-up drag moving the card to `active` and clearing `.board-error`.
  - Check whether any other test in `viewer/test/app-project-board.spec.js` has a similar immediate drag/hold after a `PUT` response and protect it if needed.
- **Deliverable:** Updated `viewer/test/app-project-board.spec.js` and worker report `docs/plans/project-board-usability/reports/R1.md` with pasted validation command output.
- **Validation commands:**
  - `npm --prefix viewer run test:browser -- app-project-board.spec.js -g "pending move locks normal controls and failed move rolls back" --repeat-each=10`
  - `npm --prefix viewer run test:browser -- app-project-board.spec.js`
- **Guardrail:** If the same gate fails twice, stop and report rather than iterating.
- **Closing request:** List each decision you made that this brief did not settle, one line each, naming the file or piece of the design it affected. Write 'none' if there were none.
