# Remediation 1 — verification attempt 1

Verifier: wc-790005cdb228-verifier (claude-opus-5-5), commit 6754f85f736197428971d8675c7699bfb0183515, VERDICT: FAIL.

## Gaps (verbatim)

GAP: Mockup `artifacts/mockup-phone.html` and `artifacts/mockup-desktop.html` — the order and grouping are wrong. In both mockups, **Open full size** and **Comment on a spot** sit on the same row as Previous/Next, below the preview and the version line. The build draws the selected mockup's whole standalone card inside the gallery instead. That card has its own title bar, which repeats the screen title (“Overview” shows twice), and it puts Open full size and Comment on a spot *above* the preview. The control row below the preview then holds only Previous/Next. — `viewer/pages/thread.js:2985-2989` (`preview.replaceChildren(renderCard(card))`) and `:2945-2947` (controls hold only prev/next). Screenshots: built `/tmp/wc-1000/4b5a0a1eb045/wc-scratch-EIpERq/shots/built-phone-full.png` against mockup `/tmp/wc-1000/4b5a0a1eb045/wc-scratch-EIpERq/shots/mock-phone.png`, and built `/tmp/wc-1000/4b5a0a1eb045/wc-scratch-EIpERq/shots/built-desktop.png` against `/tmp/wc-1000/4b5a0a1eb045/wc-scratch-EIpERq/shots/mock-desktop.png`. The built gallery's text reads “Mockups / Overview / 1 of 3 / Overview / Open full size / Comment on a spot / Version 2 · Latest / ‹ Previous / Next ›”. This was the sub-lead's own logged choice for T6 (PLAN.md Log), but it departs from the agreed mockups.
GAP: Mockup `artifacts/mockup-desktop.html` — version history rows are missing elements. Each row in the mockup has a date line (“Updated today, 10:42 AM”, “Today, 10:10 AM”), with “Return to latest” on the Latest row and “Viewing” on the right. The build shows bare buttons (“Version 2 · Latest”, “Version 1 · Viewing”) with no dates, and “Return to latest” is a separate last item in the list. — `viewer/pages/thread.js:2967-2980` never uses `created_at`. Screenshots as above.

Both gaps are normal use (they differ from the agreed mockups); no rare paths. Both go to one task, since they share files.

## Tasks

### Task R1-1 — make the gallery match the agreed mockups (verification attempt 1)

Plan `mockup-gallery`, remediation task `R1-1` (see `docs/plans/mockup-gallery/REMEDIATION-1.md`). The thread lead is `wc-790005cdb228-lead`; send questions this brief does not settle to it with a `message` card (`asks: true`).

The agreed mockups are `docs/plans/mockup-gallery/artifacts/mockup-phone.html` (390 × 844) and `docs/plans/mockup-gallery/artifacts/mockup-desktop.html` (1280 × 900). Open both in a browser before you start. You own the gallery's inner layout. The verifier compares the whole thread screen against both mockups.

## Gap 1 — order and grouping inside the gallery

Today `populateGallery` in `viewer/pages/thread.js` (around lines 2950–2995) calls `preview.replaceChildren(renderCard(card))`. That draws the selected screen's whole standalone card, including its `.diagram-bar`: an `<h3>` with the title (a second "Overview"), **Open full size**, and **Comment on a spot**. All of that sits above the preview. The controls row under the preview holds only Previous/Next.

The mockups specify this order: top row (`Mockups` heading, title, `N of M` on the right), then the preview, then the version line, then **one** controls row: `‹ Previous`, `Next ›`, a flexible spacer, `Open full size`, `Comment on a spot`. The version history comes last.

Do this:
1. In `renderGallery`, give the controls row a spacer (`el('span', 'gallery-spacer')`) and an actions slot (`el('span', 'gallery-actions')`) after Previous/Next. In CSS, `.gallery-spacer { flex: 1; }`, and let `.gallery-controls` wrap (`flex-wrap: wrap`) so it still fits at 320 px.
2. In `populateGallery`, keep rendering the member through `renderCard(card)` when the preview is replaced. That keeps the preview, sizing, sandbox, the spot layer and the per-file drafts exactly as they are. Then take the card's `.diagram-bar` apart:
   - Move its `Open full size` link (`a.btn`) and its spot button (`.spot-btn`, if present) into `.gallery-actions`, replacing whatever was there.
   - Remove the bar, which also removes the duplicate `<h3>` title.
   - Keep the archived-note paragraph if `renderCard` added one.
   Do not change `renderCard` for ordinary chat cards. Standalone mockup cards outside a gallery are unchanged.
3. Keyboard focus: if focus was on the old Open full size or Comment on a spot control when the preview was replaced, put it on the new control of the same kind. Do the same as the existing focus handling does for history items.
4. The spot composer (the `.spot-box` text area with Send and Cancel) must still appear and work when Comment on a spot is pressed from the controls row. Check where `WCDiagram.spot` puts it in `viewer/pages/diagram.js`. If it is placed relative to the button's old parent, make sure it still shows next to the preview. Do not change behaviour for standalone cards.

## Gap 2 — version history rows (desktop mockup)

Each row in the mockup shows:
- the name in bold (`Version 2`, or the label such as `Agreed mockups` / `Earlier mockups`);
- a `Latest` tag on the current version;
- a date line under it from the version's `created_at`, formatted with the page's existing `clock(iso)` helper (around line 3854). The earlier-mockups entry has no `created_at`, so it gets no date line;
- on the right: a `Viewing` tag on the row being viewed, or on the Latest row a **Return to latest** button when another version is being viewed.

Implementation:
- Each row is a `div.gallery-history-row`. Its left part is a native `button.gallery-history-item` that selects that version (keep `data-version`). The button contains the bold name, the `Latest` tag and the date line as `<small>`. Its accessible name must start with the version name, e.g. "Version 2 Latest Updated …".
- The right part holds the `Viewing` tag, or a `Return to latest` button (`button.btn.small.gallery-return`). Remove the separate trailing "Return to latest" item that exists today.
- Keep the `<details>` with the summary `Version history (N)`, the reverse stored order, and the note "Spot comments are attached to the version shown." Keep every control at least 44 × 44 CSS px and keep the existing focus-visible outline.
- Style the rows in `viewer/pages/thread.css` to match the mockup: a top border per row, name and tag on one line, the small dim date under them, and the right part aligned right. Copy the tag look from the mockup's `.tag`, using the page's existing colour variables.

## Tests

Update `viewer/test/app-mockups.spec.js`. Keep every existing assertion's intent; adjust only locators the new structure changes. For example, version buttons are found by `.gallery-history-item` with `hasText`, or by role with a name regex starting `^Version 2`. Add these, each its own named test:
1. `gallery controls row holds navigation then the screen's actions`: in DOM order inside `.gallery-controls`, the buttons and links are Previous, Next, Open full size, Comment on a spot. `.gallery .diagram-bar` has count 0. The title text appears once in the gallery outside the iframe. Open full size's href names the selected card and changes after Next.
2. `history rows show dates, tags and return to latest`: two versions. Viewing the older one: its row shows `Viewing`, and the Latest row shows `Latest`, a date line and a `Return to latest` button that selects the current version and screen 1. Viewing the latest: no `Return to latest`.
3. The existing spot-draft, keyboard and phone-size tests still pass with the new layout. Add Open full size and Comment on a spot to the phone 44 px check if they are not already in it.

For each new test, break the behaviour once and watch it fail, then restore. For example, put the `.diagram-bar` back, or drop the date line. Paste both results.

If the guide's `docs/guide/asides-diagrams-mockups.md` `Source:` lines cite `viewer/pages/thread.js` lines your change moves, list them in your report. The sub-lead will remap them. Do not edit `docs/guide/`.

Post a screenshot of the gallery at 1280 × 900 with the older version viewed and history open, and one at 390 × 844. Save them outside the repo and give their absolute paths in the report, naming the mockup each one matches.

## Ownership boundary

`viewer/pages/thread.js` (the gallery functions `renderGallery`, `populateGallery`, `updateGallery` and their helpers only), `viewer/pages/thread.css` (the `.gallery*` rules only), `viewer/pages/diagram.js` (only if step 4 needs it), and `viewer/test/app-mockups.spec.js`.

## Validation

```
npm --prefix viewer run test:browser -- app-mockups.spec.js app-chat-stability.spec.js app-files.spec.js app-pictures.spec.js app-spot-comment.spec.js app-picture-zoom.spec.js app-handoff.spec.js
npm --prefix viewer test -- test/protocol-rules.test.js
```
Run `app-mockups.spec.js` alone with `--repeat-each=3` as well and paste the result.

If the same gate fails twice, stop and report rather than iterating.
