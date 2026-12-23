---
slug: verification-gap-details
date: 2026-12-23
implemented-by: "standard xhigh (gpt-6.1-terra) for T1 and T2; standard (gpt-6.1-terra) for T3; sub-lead claude-opus-5-5 for small follow-ups"
verified-by: []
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

### Full run and later checks

Not run yet: the full run starts after the verifiers pass.

## Known gaps / residual risks

- Deferred D1 (sub-lead restart recovery of an interrupted pass list) is out of scope.
- Accepted risk: a pass with more than 50 gaps cannot list them all.

## Remediation rounds
