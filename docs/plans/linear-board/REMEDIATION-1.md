# Remediation 1

Verification attempt 1, on `87b09c11d3e76afe40c464bd907b5df6d74da57a`. Every command passed. Three gaps, none a rare path.

## Gaps, as reported

- Spec §11 (Unreachable — Create's team list) — Opening Create issue while Linear is unreachable reads saved teams from `GET /linear-board/settings` and allows submitting instead of requiring Linear for the team list and saying Linear is unavailable, as Spec §11 specifies ("Link search and Create's team list need Linear and say so") — `viewer/pages/board-linear.js:299-309` (also recorded in `docs/plans/linear-board/COMPLETION.md` Deviation 1 as not implemented)
- [refused-banner] Spec §19 (`mockup-refused-v3.html`) — The built board omits the top `.board-linear-banner` shown in the agreed mockup when a change is refused, showing only the card-level note — `viewer/pages/board-linear.js:121-136`
- [change-not-sent-banner] Spec §19 (`mockup-change-not-sent.html`) — The built board omits the top `.board-linear-banner` shown in the agreed mockup when a change is not sent after Linear changed, showing only the card-level note — `viewer/pages/board-linear.js:121-136`

## Task

One task, R1, covers all three: they are in the same page file and the two messages share one cause.

### R1: three gaps found in the finished Linear board

You fix three gaps in a finished build. All are in one page file. This is a fix: write the cause note before each edit, put it in the commit body after `Cause:` and in a **Cause** section of your report.

#### Ownership
`viewer/pages/board-linear.js`, `viewer/pages/board-linear.css`, `viewer/test/app-board-linear.spec.js`, `docs/guide/linear.md` (one sentence), and your report `docs/plans/linear-board/reports/R1.md`. Nothing else. `docs/guide/` cites line numbers in `board-linear.js`: list in your report every guide citation of that file whose lines moved, with old and new lines; the sub-lead updates them.

#### What to change
1. **Create's team list needs Linear** (Spec section 11, "Unreachable"). `create()` reads `context.settings()`, whose `state` is `ok`, `offline` or `ended`. When the board follows more than one team (`settings.teams.length > 1`) and `state` is not `ok`, do not offer the saved teams: show the reason in the dialog's message with the existing `words()` (it already has the sentences for `linear-offline` and `linear-ended`), and leave **Create issue** disabled. Title and description stay editable. With one team there is no list, so nothing changes there: the issue is still saved and waits. Reuse `words()`; do not write the sentences twice.
2. **Message above the lanes for a refused change** (`artifacts/mockup-refused-v3.html`): `banner()` shows only connection trouble and deleted issues. When `linear.state` is `ok` and an item or issue card has `issue.problem` with `kind` `refused`, show "Linear refused this change for LNT-41. It still belongs to Maya Chen." The second sentence only when the change was about the owner (`problem.about || problem.field` is `owner` or the problem is a take-on; check the real field names in `viewer/app/linear-board/changes.js`), with "It still belongs to you." when it is mine and "Nobody has it." when nobody does. Then a **Try again** button that does exactly what the card's Try again does.
3. **Message above the lanes for a change that wasn't sent** (`artifacts/mockup-change-not-sent.html`): the same place, for the conflict problems, with the issue number in place of "this": "Maya Chen has ENG-142 now. Your change wasn't sent.", "Nobody has ENG-142 now. ...", "ENG-142 moved in Linear. ...", "ENG-142's labels changed in Linear. ...". No button, as in the mockup.

Rules for the message:
- The wording has one owner: extend `problemText` so the card and the message share it (for example an optional name for the issue). Card wording must not change.
- `kind` `taken` gets no message: its mockup has none.
- A problem comes before a deleted issue. With several problems, show the first in board order and add " N more changes need a look." ("1 more change needs a look.").
- When Linear is unreachable or the sign-in ended, only that banner shows, as now.
- It goes away when the problem is dismissed, retried or settled, because it is drawn from the same data.
- The board redraws often: the button must keep keyboard focus over a refresh the way the card's buttons do (`dataset.itemId` and `dataset.focusSelector`; read how `project-board.js` restores them and make sure it works for a button outside a card, or say in the report that it cannot without changing that file).
- Match the mockup's amber box; it must not widen a 390px phone page.

In `docs/guide/linear.md`, the sentence "If Linear is unreachable, ... issue search and some settings need a connection" should also name choosing a team for a new issue.

#### Numbered tests, all in `viewer/test/app-board-linear.spec.js`, with the existing fake and helpers
1. A followed project with two teams, Linear unreachable: Create shows the offline sentence, no Team choice, and Create issue stays disabled.
2. The same after the sign-in ended: the signed-out sentence.
3. One team, Linear unreachable: Create issue is enabled and pressing it saves the issue as waiting.
4. A refused reassignment shows the message with the issue number and the owner it still has; Try again in the message sends the change again; the message goes once it settles.
5. A refused lane move shows the message without an owner sentence.
6. An owner conflict shows "<name> has <number> now. Your change wasn't sent." above the lanes; Dismiss on the card removes both.
7. A lane conflict and a label conflict show their own sentences.
8. Two problems: the first is named and the count is added.
9. On a 390px phone the message fits and the page does not scroll sideways.
Extend an existing test where it already sets up the state instead of repeating it. Problems must come from the real server through the fake, never from an edited response. Break each behaviour once, see the test fail, restore it.

Capture the two screens at 390x844 (states "Change refused" and "Change not sent after Linear changed") and list them in your result with their mockups `mockup-refused-v3.html` and `mockup-change-not-sent.html`. Look at them beside the mockups first.

#### Validation
- `npm --prefix viewer run test:browser -- test/app-board-linear.spec.js test/app-project-board.spec.js`
- `npm --prefix viewer test -- test/linear-board.test.js test/linear-board-changes.test.js test/linear-board-create.test.js`
- `node test-support/code-checks.js`

If the same gate fails twice on finished work for a reason you cannot find, stop and report.
