# Map: mockup replies

Checked against `4e7226ebdd2578e1fb5812706a81974d953319db` (origin/main). Full detail: [design review map](../../maps/mockup-design-review.md). The [mockup-gallery MAP](../mockup-gallery/MAP.md) and PLAN are `done` and mostly describe what is now built; where they say grouping "would" be needed, `viewer/app/gallery.js` and `viewer/app/compact.js` now do it.

```text
user comment -> lead (verbatim) -> designer -> result(manifest) -> lead publish-mockups -> gallery version
build screenshot -> image card (+ optional mockup file) -> "Built | Mockup" card, one per screenshot
```

## Live behavior that matters

1. **Replies are not a thing the app groups.** The designer reply is a hidden `result` card; the lead publishes it as one gallery *version* (`viewer/app/gallery.js:83-121,27-41`). No record links a user comment to a version or reply; spot comments carry only title/path/size/point text (`viewer/pages/diagram.js:102`).
2. **Gallery membership is mockup `artifact`/`diagram` cards only** (`gallery.js:5`). Manifest `{card}` reuse accepts only those (`gallery.js:95`); `image` cards are never members and the `image.mockup` field names a file, not a card (`viewer/app/card.js:225`).
3. **One gallery row, anchored at the first mockup card, with all members/versions on every page** (`viewer/app/compact.js:101-105,156`); image card bodies also ride on every page (`compact.js:134-139`). Image cards (built comparisons) stay separate timeline rows ordered by creation time (`compact.js:106,113`).
4. **Latest design** = `gallery.current`, set by publication; header button and default view use it (`gallery.js:36`, `viewer/pages/thread.js:2937-2956`).
5. **Approval has no mockup reference**; agreement lives in the plan (Open Question, Decision, Spec "Mockups") (`protocol/app/cards-lead.md:111-120`, `protocol/app/lead.md:1512-1520`).

## Edges for a grouped reply/comparison

- Pagination: the gallery row is one key; a new grouped row would need server projection before slicing, or it can split across pages (`compact.js:123-132`); revision only tolerates appends (`compact.js:69-74`).
- Legacy: threads with unversioned mockups show "Earlier mockups" and aliases (`gallery.js:12-18`); handoff exports carry mockup members only, so image cards and any new group would not carry (`viewer/app/handoff.js:118-125`) unless extended. Old exports without gallery data take the recovery path (`handoff-ops.js:78-94`).
- Navigation: `mode=card` maps only gallery members to the gallery row; other ids need their own row or 404 (`compact.js:100,126-127`). Picture links use thread+card and `/chat` cards (`picture.js:118-130`); the mockup file route serves only mockup cards (`viewer/app/mockup-files.js:13`).
- Comment anchors are keyed by card id + file (`thread.js:677-679`); selecting a reused image in another group needs care not to share a key.
- Retraction: a retracted card leaves the gallery view while versions still name it (`gallery.js:5,10-13`); reading only.

## Wrong or stale

- Gallery MAP/PLAN text speaking of unbuilt grouping, and `mockup-viewer-flow.md`'s whole-chat-rebuild diagnosis, are historical; the thread now reconciles keyed nodes and the gallery keeps one iframe.

## Tests and fixtures

`viewer/test/app-chat.test.js:2218` (projection fixture), `app-gallery.test.js`, `app-gallery-recovery.test.js`, `app-mockup-access.test.js`, `app-mockup-cards.test.js`, `app-designer-revision.test.js`; browser `app-mockups.spec.js` (seed `:15-26`, image pair `:112`), `app-chat-stability.spec.js`, `app-spot-comment.spec.js`, `app-files.spec.js`; Firefox list `viewer/test/firefox-specs.js`.

## Did not look at

Anything not in the design review map's "did not look at"; no tests run; no design or implementation proposed.
