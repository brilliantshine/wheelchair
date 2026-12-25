# Remediation 1

Attempt 1 checked `66f9347427693d87c62b963a8c44ea10e34cbcb7`. Two verifiers reported 13 gaps. No duplicates, no rare paths.

## Gaps, as reported

1. `staged` — GAP: S3 — Round start can discard a staged version of a file when the working copy differs. In a temporary repository, a successful start saved the unstaged version on the old branch and removed the staged version from the index. A second case returned `refused` after clearing the staged edit. Both paths run `git add -A` over the existing index before attempting the safety commit. — `machine/lib/thread-round.js:140–149`
2. `done-preflight` — GAP: owner — The Done preflight reads post-verification state from the entire card history. With a round 1 post-verification card marked running, the round 2 status reader correctly returned `false`, but Done admission returned `422 post-verification is still running`. — `viewer/app/hub.js:521`, `viewer/app/status.js:42–45`
3. `merge-commit` — GAP: S3 / S5c — A saved list cannot start after the PR merges at a different commit from the Done card. In the same fixture, the live merge gate accepted the PR, the page gate reported it as unmerged, and `start-saved` returned 422. — `viewer/app/round-start.js:19–35,79–88,312–314`
4. `next-starting` — GAP: S5b — A queued next-round decision is displayed as starting before delivery, and the pin hides **Remove** before a start is pending. A queue entry with a reserved token and no delivered record reproduced the starting state. The removal endpoint still accepts removal at that point. — `viewer/app/round-start.js:377–385,413–431`, `viewer/pages/thread.js:5423–5426`
5. `viewport-tests` — GAP: repo law CONTRIBUTING.md:114 — The new browser suite runs the same saved-list state transition assertions at phone and desktop widths without checking layout in those cases. — `viewer/test/app-merged.spec.js:151–153,218–234`
6. `merged-actions` — GAP: [merged-actions] The phone merged card places **Keep going here** beside **Review pull request**, wrapping **Keep it** and **Archive** below. The approved closed and open states put the PR link on its own row and group all three choices below it. — `viewer/pages/thread.js:5742–5786`
7. `saved-list-buttons` — GAP: [saved-list-buttons] The phone saved-list card fits all three actions on one row using smaller buttons. The approved mockup wraps **Leave it** onto a second row. — `viewer/pages/thread.js:6328–6342`
8. `building-pin` — GAP: [building-pin] The phone and desktop build pins omit the work label **Search filters** and render the status as **Building** followed by the meter and **3 of 4 tasks done**. The approved pins group **Building 3 of 4** with the work label. — captured phone and desktop build states
9. `files-order` — GAP: [files-order] The current-round Files list puts **MAP.md** before **IDEA.md** on phone and desktop. Both approved screens put **IDEA.md** first. — `viewer/app/documents.js:11`
10. `offer-gate` — GAP: S3 Allowed (with S9 Package member) — A choice question can offer a round when none is allowed. S3 says this is checked "when a start is offered and again at the start". `prepareConsentCard` only checks the named saved list, and `saveNext` never checks for a package member. — `viewer/app/follow-through-consent.js:520`; `viewer/app/round-start.js:12-17`. With the pull request OPEN, a `when: now` question was accepted and its press queued. With `package_of` set, a `when: after-merge` question and its press were accepted and saved `thread.next_round`, which can never start.
11. `two-decisions` — GAP: S5c Start this next / S5 Keep going here — Two round decisions can be queued at once, which leaves a saved list stuck. After one press, `publicState` still says `allowed: true` until the lead runs the start, so the page keeps the other button and the hub accepts it. — `viewer/app/round-start.js:79-91,312-314,329`; `viewer/pages/thread.js` (`savedListActions`, `case 'merged'`). **Start this next**, then **Keep going here**, gave 2 queued decisions; the list then read `starting` for good. Two saved lists can also both be started.
12. `auto-merge-doc` — GAP: repo law CONTRIBUTING.md:18 — Auto-merge now looks only at the current round's Done cards, but the canonical card rule still says "The app auto-merges only when every done card in the thread has it". — `protocol/app/cards-lead.md:239` against `viewer/app/auto-merge.js:41`
13. `gap-label-guide` — GAP: repo law CONTRIBUTING.md:43 — Outside packages, the gap label users see is now "Saved for later", but the guide still says "saved for the follow-up". — `docs/guide/cards.md:61` against `viewer/pages/thread.js:5664,6315`

## Judged, no change

- `merged-actions`: disproved. The built card and `mockup-merged-v5.html` have the same elements, order and classes in one wrapping row. The row breaks at another place only because the fonts give the buttons other widths; `mockup-saved-for-later-v2.html` itself shows Keep going here beside the link.
- `building-pin`: kept on purpose. `protocol/app/cards.md` sets the build line's words ("Building", segments, "D of T tasks done"), the Spec changes only the bar above it, and that bar already says "Round 2: Search filters". Logged as a choice.
- `saved-list-buttons`: the wrapping claim is disproved by the verifier's own capture (Leave it is on the second row). The size difference is real and is fixed.

## Task R1 (T28): the eleven fixes

Owner: the sub-lead, who wrote round-start.js, the saved lists and the pages (T8, T9, T10, T23, T26).

| Gap | Cause | Fix |
|---|---|---|
| `staged` | `add -A` replaces the index before anything is saved, so a staged version that differs from the file on disk exists nowhere else | thread-round.js commits the staged version on its own first, when a file has both, then the rest; a stop between the two commits resumes |
| `done-preflight` | hub.js scans every round's cards | read `rounds.currentCards` |
| `merge-commit` | the page gate uses `isMerged`, which needs the Done's commit; S3 does not | one `landed` test in completion-merges.js, used by the page gate and the saved round |
| `next-starting` | `nextState` treats a queued decision as delivered, and the page infers Remove from that word | "starting" needs the delivered record; the hub says whether Remove works |
| `viewport-tests` | the whole describe block is in the size loop | behavior once; layout checks at phone width |
| `saved-list-buttons` | the buttons carry `small` | full-size buttons |
| `files-order` | `FILES` starts with MAP.md | IDEA.md first, in the owner list |
| `offer-gate` | the offer is never checked against Allowed | prepareConsentCard asks round-start.js |
| `two-decisions` | nothing says a round decision is already on its way | round-start.js finds open round decisions; the page gate and every press read it |
| `auto-merge-doc`, `gap-label-guide` | text not updated with the behavior | update both |

Also added: tests worker reports named as missing (a waiting helper during a pending start; the same actions once it is gone).

Validation: every Spec command, `app-merged.spec.js app-threads.spec.js app-doc.spec.js`, `machine/test/thread-round.test.js`.
