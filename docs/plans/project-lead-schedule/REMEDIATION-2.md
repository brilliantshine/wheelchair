# Remediation 2 — full run after verification attempt 2

Checked commit: aba1b685558b9dcaa8709e557c597c22ab787112. Verification attempt 2 (gemini-4-neon) returned `VERDICT: PASS` with no gaps and no rare paths. The full run on that commit then failed.

Failed commit: aba1b685558b9dcaa8709e557c597c22ab787112
Retry command: `npm --prefix viewer run test:browser -- test/app-thread-header-menu.spec.js`

## Gap

> `viewer/test/app-thread-header-menu.spec.js:272` `project_lead has a direct phone search control` fails: `#head h1` is hidden. It passes on the comparison commit f78ec313b802359f77d90e5558bb699858016c63.

The test found a real fault. Below 900px the thread header is one row that cannot wrap. Adding the Scheduled button beside Followed threads left no room for the rest. Measured on the project lead page with one schedule:

| Screen width | Title | Scheduled button, left to right | Schedule list, left to right |
|---|---|---|---|
| 390 | 0px wide | 357 to 481, mostly off the screen | 130 to 481, cut off on the right |
| 360 | 0px wide | 357 to 481, off the screen | 157 to 481, cut off |
| 320 | 0px wide | 357 to 481, off the screen | 193 to 481, cut off |

The page does not scroll sideways, so the button cannot be reached by hand. The agreed phone mockups show the pop-up and the chat, not this page, so no mockup caught it. Our own phone tests checked only that the page does not scroll sideways.

Judged normal use: opening the project lead page on a phone is an ordinary action.

## Task

### R2: make the project lead header fit a phone

Objective: below 900px, the project lead page shows its title, and Followed threads and Scheduled are both fully on screen and usable, with their lists fully on screen.

Build this, and only this:

1. Below 900px, on the project lead page only, Followed threads and Scheduled sit together on their own second row of the header, under the row holding the back arrow, title, Memory and search. The header may wrap there; every other thread's header stays one row.
2. The title keeps the space left on the first row and is cut short with an ellipsis as it is today. It never shrinks to nothing.
3. Below 900px, the Followed threads list and the Scheduled list open under the header and stay inside the screen on both sides, whichever button opened them. Anchor them to the header, not to their own button.
4. From 900px up nothing changes. The pop-up does not change.

The header's height is measured into `--head-h` (`viewer/pages/thread.js:6116`), so things that stick below it should follow. Check that the pinned block and the "driving" bar still sit directly under the taller header.

Prefer CSS alone, in `viewer/pages/project-schedule.css`. Change `viewer/pages/thread.js` only if CSS cannot do it, and say why in the report.

Tests, in `viewer/test/app-project-schedule.spec.js`, each named as given. (*) means break the code once, watch it fail, restore it, and paste the failure.

1. (*) `R2 1. the project lead header fits a phone`: at 320, 360, 390 and 700 wide, with a long project title, a count on Followed threads and a count on Scheduled, the title is at least 60px wide, and the title, Memory, search, Followed threads and Scheduled are each wholly inside the screen and do not overlap.
2. (*) `R2 2. both lists stay on a phone screen`: at 320, 360 and 390, open each list by a real click, not a scripted one. Its left and right edges are inside the screen. Open Change in the Scheduled list and check the form the same way.
3. `R2 3. the wide header is unchanged`: at 1280, Followed threads, Scheduled and the title share one row.
4. `R2 4. the block under a taller phone header has no gap or overlap`: at 390 with a pinned block, scrolled down, its top meets the header's bottom, as `phone sticky pinned block leaves no seam under the header when scrolled` checks in `app-thread-header-menu.spec.js`.

Do not change `app-thread-header-menu.spec.js`: its existing test must pass as it is.

Files you own: `viewer/pages/project-schedule.css`, `viewer/pages/thread.js` (only if needed), `viewer/test/app-project-schedule.spec.js`.

Validation:
- `npm --prefix viewer run test:browser -- test/app-thread-header-menu.spec.js`
- `npm --prefix viewer run test:browser -- test/app-project-schedule.spec.js test/app-project-lead.spec.js`

Task id: R2.

## Other failures in that full run

These were seen in the same run and are judged in `COMPLETION.md`, where each is checked against the comparison commit.
