---
slug: verification-gap-details
date: 2026-12-23
implemented-by: "standard xhigh (gpt-6.1-terra) for T1 and T2; standard (gpt-6.1-terra) for T3; sub-lead claude-opus-5-5 for small follow-ups"
verified-by:
  - round: 1
    lane: gemini-4-neon (gemini), blocked by sandbox; replaced
    checks: gpt-6.1-terra
  - round: 1
    lane: claude-opus-5-5 (claude)
    checks: gpt-6.1-terra
---

# Completion Report — See the gaps each verification pass found

Written for a hostile reviewer: every claim checkable, no claim without evidence.

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| S1 `gaps` shape and limits (1–50, id ≤40 unique, summary one line ≤200, detail ≤1200, six outcomes, exact keys) | this run | `viewer/app/card.js:209-216` | `viewer/test/app-hub.test.js:88` (Validation 2, 5) |
| S1 allowed only on verify `fixing`/`clean` | this run | `viewer/app/card.js:414` | `viewer/test/app-hub.test.js:88` (Validation 2) |
| S1 fixing counts (`found` = items, `fixed` = fixed items) → `progress counts are invalid` | this run | `viewer/app/card.js:432` | `viewer/test/app-hub.test.js:88` (Validation 3, 6a) |
| S1 clean only `rare`/`deferred`; verify clean count-free | this run | `viewer/app/card.js:431`, existing forbidden list `:415-416` | `viewer/test/app-hub.test.js:88` (Validation 4) |
| S1 stored and returned unchanged | this run | `viewer/app/cards.js` record spread; `viewer/app/chat.js:643` | `viewer/test/app-hub.test.js:103` (Validation 1) |
| S2 lead re-post carry-over | this run | `viewer/app/cards.js:82-83` (shared lead + live non-planning sub-lead condition), `:92-97` | `viewer/test/app-hub.test.js:206` (Validation 7) |
| S3 outcomes over a pass (who posts which outcome) | this run | `protocol/app/sub-lead.md:398`, `:418`, `:422`, `:437`, `:441`, `:450`, `:457`, `:474`; `protocol/app/lead.md:302` | protocol-rules test (no regressions); read |
| S4 cards.md `gaps` row and replaced dropdown sentence | this run | `protocol/app/cards.md:105-106`, `:115` | read; `grep` below shows old sentences gone |
| S4 sub-lead steps 3, 4, 4a, 5, 6 (replace in place) | this run | `protocol/app/sub-lead.md:398`, `:418`, `:422`, `:437`, `:441`, `:450`, `:457`, `:474` | read |
| S4 lead §1 small fix, after-done, PR repairs, someone else's PR, Final-tip gate (own sequence, multi-repo) | this run | `protocol/app/lead.md:302`, `:989`, `:1058`, `:1281`; someone else's PR already points at step 1 (`:1464`) | read |
| S5 chat history helper used by both lists (and so compact) | this run | `viewer/app/chat.js:386-396`, `:642-643`, `:713` | `viewer/test/app-hub.test.js:115` (Validation 6, incl. two sequences, replaced build/review cards hidden, compact rows) |
| S5 fold control, own open state pin/chat, aria ids `progress-gaps-pin` / `progress-gaps-chat-<id>` | this run | `viewer/pages/thread.js:5444-5475` | `viewer/test/app-threads.spec.js:1288`, `:1309` (Validation 8, 9) |
| S5 rows: outcome words, summary, per-row "Show/Hide checker’s wording" chevron disclosure, plain text detail | this run | `viewer/pages/thread.js:5479-5505`; `viewer/pages/thread.css:1449-1469` | `viewer/test/app-threads.spec.js:1288` (Validation 8, `<b>` as text) |
| S5 every arrow is the SVG chevron, rotated when open | this run | `viewer/pages/thread.js:5473` (fold), `:5497` (row); `viewer/pages/thread.css:1466` | `viewer/test/app-threads.spec.js:1288` (svg present, no arrow text) |
| S5 cards without gaps, checking and review unchanged | this run | `viewer/pages/thread.js:5444` (`hasGaps` guard) | `viewer/test/app-threads.spec.js:1320` (Validation 10); existing progress tests pass |
| S5 phone, no horizontal overflow | this run | `viewer/pages/thread.css:1457-1461`, `:1468` | `viewer/test/app-threads.spec.js:1328` Chromium and Firefox (Validation 11) |
| S5 follows the v2 mockups | this run | as above | screenshots published with the T2 comparison checkpoint |
| S6 guide entry and index | this run | `docs/guide/cards.md:53-57`, `docs/guide/README.md:64` | read |

## Deviations from plan

- The folded pinned strip keeps its existing unboxed "Show" control. The folded mockup draws it with a border and a chevron. That control belongs to every pinned card, not to the progress card this Spec owns, and it has no text arrow.
- T3 remapped `Source:` reference lines in eleven other `docs/guide/*.md` files that its protocol edits shifted. The lead authorized this.

## Routers

None. This change moved no ownership, and no router names a file role that changed.

## Validation evidence

Integrated build at `aab171a54b9dcaeefd12bf7dd0d9d79f77fa14cf`:

```text
$ npm --prefix viewer test -- test/app-hub.test.js
# tests 78
# pass 78
# fail 0
$ npm --prefix viewer test -- test/protocol-rules.test.js
# tests 86
# pass 86
# fail 0
$ npm --prefix viewer run test:browser -- app-threads.spec.js
  157 passed (2.5m)
$ npm --prefix viewer run test:browser -- app-threads.spec.js --project firefox-tagged -g "phone verification gap"
  ✓  1 [firefox-tagged] › test/app-threads.spec.js:1328:3 › verification gap dropdown › phone verification gap detail fits without horizontal overflow @firefox (1.4s)
  1 passed (2.7s)
```

Old sentences are gone: `grep -n "count and list only those gaps\|render without a dropdown\|distinct gaps that go to" protocol/app/*.md` prints nothing (exit 1), per the T3 report.

Workers' picker-selected runs: T1 ran the picker's viewer Node set (1707 pass) and machine set (167 pass). T2 reports its picker-selected machine and viewer suites passed. T3's picker-selected whole suites failed under concurrent load, in tests a docs-only diff cannot reach: `machine/test/folder-tools-launch.test.js:503` (ENOENT `git-pid`, twice) and three viewer Node tests. Not confirmed; the full run will settle them.

Check Once Built: the plan has no rows.

### Verification attempt 1

Both verifiers ran in an isolated check sandbox. It had no `viewer/node_modules`, no Playwright, no network, and a one-commit copy with no git history. The first verifier was Gemini (gemini-4-neon), replaced in the same slot by Claude (claude-opus-5-5). Each ran `npm --prefix viewer test -- test/app-hub.test.js` (78 pass) and `npm --prefix viewer test -- test/protocol-rules.test.js` (86 pass); the Gemini verifier also ran app-chat, app-status and app-thread-helpers (128 pass). Each read the code and protocol against S1–S6 and found no gaps. **No verifier ran the browser suite, the test picker, the merge-base repo-law diff or the mockup screenshots.** Both reported `VERDICT: BLOCKED` for that reason. At the lead's direction this attempt counts as a pass with no gaps. The browser, picker and mockup evidence comes from my own runs on the real worktree, listed below with their commits:

- Browser: `npm --prefix viewer run test:browser -- app-threads.spec.js` 157 passed, plus the Firefox-tagged phone test, at `aab171a54`. Commits after it touch only `docs/plans/`, so the code is the same as `c63ed1c73`. The whole browser suite passed in the full run below at `c63ed1c73`.
- Picker: `node test-support/pick-tests.js --base 81a833a132d2c35536c8706d3dbfa91048f5f7ef` at `c63ed1c73` selects every suite: viewer Node, viewer browser, machine, test-support, sensitivity, codex, install, sudo-helper (both commands) and secret-helper (both commands). These are the same commands the full run executes, so the full run below is their result on `c63ed1c73`.
- Mockups: T2's captures at `3ce448b57`. `git diff 3ce448b57 c63ed1c73 -- viewer/pages viewer/app` is empty, so they show what `c63ed1c73` renders. They were compared with the four v2 mockups and published with the T2 checkpoint and the attempt-1 comparison checkpoint. The only difference is the existing pinned-strip Show control (see Deviations).

### Full run and later checks

Full run (`bash test-support/full-run.sh`, content-addressed cache on), `summary.txt` unedited:

```text
commit c63ed1c735070a29f5ff905b95d9737aef741618
suite viewer-browser exit 0 seconds 0
suite viewer-node exit 0 seconds 12
suite machine exit 0 seconds 29
suite test-support exit 0 seconds 45
suite sensitivity exit 0 seconds 0
suite codex exit 0 seconds 0
suite install exit 0 seconds 0
suite sudo-helper exit 0 seconds 0
suite secret-helper exit 0 seconds 0
```

An earlier full run on the same commit had `suite machine exit 1`. The failing test was in `machine/test/folder-tools-launch.test.js`, which also failed under load during T3's picker run (ENOENT reading `git-pid`). Run alone on `c63ed1c73` it passed (`# pass 51 / # fail 0`), and the rerun above passed every suite. It is a load-sensitive test this change does not touch; no machine file changed.

Focused checks on later commits: none. The full run tested the verified commit `c63ed1c73`.

## Known gaps / residual risks

- Deferred D1 (sub-lead restart recovery of an interrupted pass list) is out of scope.
- Accepted risk: a pass with more than 50 gaps cannot list them all.

## Remediation rounds
