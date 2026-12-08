# Remediation 2 — verification attempt 2

Verifier: wc-790005cdb228-verifier-2 (claude-opus-5-5), commit 8f06a92005a4e9199362acb9fcbc13b22e3f8961, VERDICT: FAIL. Both attempt-1 gaps are confirmed fixed.

## Gap (verbatim)

GAP: Mockup `artifacts/mockup-phone.html` (390 × 844): the closed Version history control looks wrong. The mockup draws it as a bordered button reading "Version history (2) ▾", and the caret shows it opens. The build draws plain text, "Version history (2)", with no border and no caret. `.gallery-history summary { display: flex }` removes the native disclosure marker, and nothing replaces it. Evidence: `viewer/pages/thread.css:904`; the mockup source is `<button …>Version history (2) ▾</button>` in `mockup-phone.html`. Compare built `/tmp/wc-1000/fe3d3d57b0dc/wc-scratch-miivcU/shots/built-phone.png` with mockup `/tmp/wc-1000/fe3d3d57b0dc/wc-scratch-miivcU/shots/mockup-phone.png`. This element was not changed in R1-1 and attempt 1 did not report it. It is small but it is a missing element.

Normal use (a difference from the agreed mockup); not a rare path. This is a new gap, not one surviving from attempt 1.

## Tasks

### Task R2-1 — closed Version history looks like a button with a caret

Plan `mockup-gallery`, remediation task `R2-1` (see `docs/plans/mockup-gallery/REMEDIATION-2.md`). The thread lead is `wc-790005cdb228-lead`; send questions this brief does not settle to it with a `message` card (`asks: true`).

The agreed phone mockup `docs/plans/mockup-gallery/artifacts/mockup-phone.html` (390 × 844) draws the closed history control as a bordered button reading `Version history (2) ▾`. The build draws plain text without a border or caret, because `.gallery-history summary { display: flex }` in `viewer/pages/thread.css` (around line 904) hides the native marker and nothing replaces it.

## Exact change

1. In `viewer/pages/thread.css`, change the `.gallery-history summary` rule so the summary looks like the app's buttons. Copy the look of the `button, .btn` rule in `viewer/pages/app.css:68`: the same border, background, border-radius, padding, font-size and colour, using that rule's variables. Use `display: inline-flex` with `align-items: center`, `gap: 6px`, and `margin: 10px 0`. Keep `cursor: pointer`, and keep the 44 px minimum from the existing `.gallery summary` rule. Add `.gallery-history summary::-webkit-details-marker { display: none; }` and `.gallery-history summary { list-style: none; }` so no native marker shows in any browser.
2. Add the caret in CSS: `.gallery-history summary::after { content: '▾'; }` and `.gallery-history[open] summary::after { content: '▴'; }`. A CSS caret leaves the summary's text, and therefore its accessible name and every existing locator, unchanged.
3. Change nothing in `viewer/pages/thread.js`.

## Test

In `viewer/test/app-mockups.spec.js`, add a test named `closed version history looks like a button with a caret`. Use two versions at 390 × 844 with the history closed. Check that:
- the summary's computed `border-top-width` is greater than 0;
- `getComputedStyle(summary, '::after').content` contains `▾`;
- it contains `▴` after the history is opened;
- the summary box is at least 44 × 44.

Break check: remove the `::after` rule, watch the test fail, then restore it. Paste both results.

Save a screenshot at 390 × 844 with the history closed, outside the repo, and give its absolute path in the report.

## Ownership boundary

`viewer/pages/thread.css` (the `.gallery-history` rules only) and `viewer/test/app-mockups.spec.js`.

## Validation

```
npm --prefix viewer run test:browser -- app-mockups.spec.js
```

If the same gate fails twice, stop and report rather than iterating.
