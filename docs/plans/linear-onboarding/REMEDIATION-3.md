# Remediation 3

Verification attempt 3 on commit be52dd97490d268ce19dd6ef5c8bfb41eeb683d5: GPT verifier FAIL with two gaps, Gemini verifier PASS. Neither was judged a rare path. `moving-phone-fit` overlaps attempt 1's `progress-spacing`, which had one fix attempt (T21) and was not reported in attempt 2; this is its second. The sub-lead measured the remaining differences from the mockups and added them as item 3.

## Gaps

- **moving-phone-fit** (T24): [moving-phone-fit] S7 and Remediation 2 require the whole Up next card to fit at 390×900. With the approved 60-item example, the card ends at 902.125 px and its bottom edge is clipped. The approved card ends at 762.77 px. The eight-item fixture fits because its Completed summary takes one line.
- **desktop-proposal-toolbar** (T24): [desktop-proposal-toolbar] At 1280×2200, the All actions filter is 242 px wide versus 115 px in the approved proposal, taking another 127 px from the search field. The search field also lacks the approved search symbol. viewer/pages/linear-setup-proposal.js:235.

## Tasks

### T24 — Third round of verification fixes, setup page layout

Plan slug `linear-onboarding`, task `T24`. An independent checker found two layout gaps in the finished build, and the sub-lead measured every other value that still differs from the mockups. Fix all of it. Write each cause note first (what went wrong, where, why the fix belongs there), put it in the commit after a line `Cause:` and in a **Cause** section of your report. One commit per gap.

#### Your files

`viewer/pages/linear-setup.js`, `linear-setup.css`, `linear-setup-progress.js`, `linear-setup-proposal.js`, `viewer/test/linear-setup.spec.js`. Do not touch `views.css`, `app.css` or `docs/guide/`.

The mockups are in `docs/plans/linear-onboarding/artifacts/`. Their CSS, including the `@media(max-width:600px)` block at the end, is where the numbers below come from. The app's top bar, project picker, tabs, font family and colour variables stay.

#### Gaps

1. **The moving card does not fit on a phone.** Verbatim: "[moving-phone-fit] S7 and Remediation 2 require the whole **Up next** card to fit at 390×900. With the approved 60-item example, the card ends at **902.125 px** and its bottom edge is clipped. The approved card ends at **762.77 px**. The eight-item fixture fits because its **Completed** summary takes one line." The app's own top bar and picker explain most of that difference; the rest is ours:
   - `#linear-setup` has the class `proj-verify`, a flex column with `gap: 5px` (`views.css:119`). In a flex column margins do not collapse, so the workspace line's bottom margin, the gap and the card's top margin add up: 23px where the mockup has 14px. Set the gap to 0 on `#linear-setup` and the workspace line's bottom margin to 0. The introduction on the proposal page then follows at the mockup's 8px.
   - The page title is 26px with a 14px top margin; the mockup has 24px and 12px.
   - On a phone, cards have 14px padding, not 16px. Group heads and rows keep 16px at the sides.
   With the mockup's counts the card's bottom edge must be at 890px or less at 390×900.
2. **The proposal toolbar.** Verbatim: "[desktop-proposal-toolbar] At 1280×2200, the **All actions** filter is **242 px** wide versus **115 px** in the approved proposal, taking another 127 px from the search field. The search field also lacks the approved search symbol — `viewer/pages/linear-setup-proposal.js:235`."
   - A select is as wide as its longest option. Use `field-sizing: content` with `flex: none` on the filter, so it is as wide as the choice shown and grows when a longer one is picked; nothing gets cut off. Browsers without it keep today's width. On a phone it stays full width.
   - The placeholder becomes `⌕ Search board items`. The field's `aria-label` stays `Search board items`.
3. **Remaining measured differences** (mockup value):
   - Count chips: padding 9px 12px on a desktop; on a phone padding 7px 9px with 12px text (the number stays 17px and 15px).
   - The toolbar's margin is 18px 0; the button row in a card has a 14px top margin.
   - On a phone **Approve and start** has the card's 14px below it. Today it has 22px, because the empty error holder under it still takes the column's gap. Let an empty holder take no space.
   - On a phone a row's select sits 10px below the text, and 10px below an open editor. Today it is 14px, and 26px under an editor, whose bottom margin adds to the gap.

#### Numbered tests (existing spec; each must fail without its fix)

1. Moving page at 390×900 with 60 rows whose saved results give the mockup's counts (23 created, 14 linked, 2 labels created; 8 to create, 4 to link, 4 to merge, 2 to drop, 5 to leave): the text of both lines is as in the mockup and the card's bottom edge is at most 890px. Give each row its own item id.
2. At 1280 wide the filter is at most 125px wide with **All actions** and wider after choosing **Merge into another board item**, and the search field fills the rest of the row. Run this in Chromium. At 390 wide the filter is as wide as the search field.
3. At 390 wide: the space under **Approve and start** inside its card is 14px (plus the border), and the space between an open editor and its select is 10px.

Then take the eight screenshots (`proposal-desktop` 1280×2200, `proposal-phone` 390×2560, `comparing-desktop` 1280×800, `progress-desktop` 1280×800, `progress-phone` 390×900, `stopped-desktop` 1280×900, `stopped-phone` 390×1200, `finished-phone` 390×1000), with two created labels on the moving and finished screens and one label to create on the proposal screens. Render each mockup at the same size and **measure**, for the setup part of each page, the gaps between neighbouring blocks, paddings, control heights and widths, and font sizes in both. Put the table in your report and fix anything still more than 2px off in your files, unless the app's font or its real data causes it; say which. Leave the eight `.png` files in one folder in your own temp folder and give its full path. Send your result without a `comparison` field; the sub-lead attaches them.

#### Validation (paste the summary lines)

- `node test-support/code-checks.js`
- `npm --prefix viewer run test:browser -- test/linear-setup.spec.js test/project-linear.spec.js test/background-settings-surfaces.spec.js`
- `npm --prefix viewer test -- test/app-pages.test.js`
