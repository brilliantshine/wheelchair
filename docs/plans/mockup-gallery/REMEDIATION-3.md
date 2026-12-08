# Remediation 3 — verification attempt 3

Verifier: wc-790005cdb228-verifier-4 (gpt-6.2-sol; hub fallback from a `--not-provider gpt` request, accepted by the lead), commit 6a723d53b8ec1d1a9636efd868cda5cc4c309962, VERDICT: FAIL. The attempt-2 gap is confirmed fixed.

## Gaps (verbatim)

GAP: Legacy import validates the complete agreed set — An existing card causes recovery to skip checking its file at the claimed commit. The probe recovered a missing file as current, made zero file-check calls, and saved no warning. — [gallery.js:55–68](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-790005cdb228-verifier-4/viewer/app/gallery.js:55), [recovery probe](/tmp/wc-1000/a836241b7922/wc-scratch-2uUKN1/recovery-probe.log)
GAP: Legacy import reuses a matching saved version — Recovery appended a duplicate version when an existing publication already matched the agreement’s ordered paths, titles, and dimensions. It looks up the recovery key only. — [gallery.js:58–66](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-790005cdb228-verifier-4/viewer/app/gallery.js:58), [recovery probe](/tmp/wc-1000/a836241b7922/wc-scratch-2uUKN1/recovery-probe.log)
GAP: Check once built #1 — With **Return to latest** focused, polling a new publication moved focus to the former latest version’s row. The selected screen stayed in place, and the header shortcut correctly opened the new first screen and focused the gallery heading. — [thread.js:2972](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-790005cdb228-verifier-4/viewer/pages/thread.js:2972), [browser probe](/tmp/wc-1000/a836241b7922/wc-scratch-2uUKN1/focus-probe.log)
GAP: Phone mockup at 390 × 844 — The agreed preview has equal side insets. The built preview sits flush against the gallery’s left edge and leaves a visibly larger gap on the right. — [thread.css:894](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-790005cdb228-verifier-4/viewer/pages/thread.css:894), [mockup](/tmp/wc-1000/a836241b7922/wc-scratch-2uUKN1/mockup-phone.png), [built](/tmp/wc-1000/a836241b7922/wc-scratch-2uUKN1/built-phone-history.png)
GAP: Desktop mockup at 1280 × 900 — The expanded history shows a bordered **Version history (2)** toggle where the agreed mockup shows the compact **Version history · Overview** heading. The rows show bare times where the mockup includes **Updated today** and **Today**. — [thread.js:2970](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-790005cdb228-verifier-4/viewer/pages/thread.js:2970), [mockup](/tmp/wc-1000/a836241b7922/wc-scratch-2uUKN1/mockup-desktop.png), [built thread](/tmp/wc-1000/a836241b7922/wc-scratch-2uUKN1/built-desktop.png), [built history](/tmp/wc-1000/a836241b7922/wc-scratch-2uUKN1/built-desktop-history.png)

Judgement: all five are normal use. None is a rare path. None is a gap surviving from an earlier attempt: attempt 2 accepted the bare-time date line, but no remediation has addressed it before.

## Tasks

### Task R3-1 — legacy recovery checks the whole agreed set and reuses a matching version

Plan `mockup-gallery`, remediation task `R3-1` (see `docs/plans/mockup-gallery/REMEDIATION-3.md`). The thread lead is `wc-790005cdb228-lead`; send questions this brief does not settle to it with a `message` card (`asks: true`).

Spec (PLAN.md, "Compatibility and publication"): for an older import, "Reuse a matching saved version or recover the set while preserving all local IDs." Also: "Read the incoming agreement, ordered list and mockup blobs from the same claimed commit. Before writing anything, validate the complete list on the owning machine. If ... a referenced file is missing, outside the allowed scope, not a regular blob, or too large, finish the import with any known gallery. Save a short recovery warning."

Both gaps are in `recoverAt` in `viewer/app/gallery.js` (around lines 55–70).

## Gap 1 — every file is checked at the claimed commit

Today, when a `commit` is given, only entries without an existing card (`e.newCard`) are checked. An entry that reuses an existing card is never checked, so a file missing at the claimed commit is recovered as current with no warning.

Fix: when `commit` is given (the handoff import and advance path), call `check-mockups` for **every** entry's file at that commit before any write, whether or not it reuses a card. Send the whole list in one call (`files: [...]`), the way publication does. A failure must throw before anything changes, exactly as today, so `recoverLegacy` in `viewer/app/handoff-ops.js` saves the warning. Leave the non-commit path (lead-triggered `recover-mockups` in the live worktree) unchanged. Do not edit `handoff-ops.js`.

## Gap 2 — a matching saved version is reused

Today a replay is found only by `set_key` (recovery versions). A published version whose ordered members have exactly the agreed set's file keys, titles, width and height is not matched, so recovery appends a duplicate "Agreed mockups" version.

Fix: before creating a version, look for an existing version of **any** origin whose members, in order, resolve (via `t.cards` by id) to the same ordered list of `[fileKey(card), title, width, height]` as the normalized entries. If one is found:
- return `{version_id, members, replay: true}` for it;
- record `t.gallery.recoveries[key] = that id`, so later replays find it directly;
- apply `makeCurrent` to it the same way as for a recovered version.
Choose the newest such version in stored order. Leave this matching pure, with no file reads. Gap 1 still checks the files at the commit first.

## Tests (`viewer/test/app-gallery-recovery.test.js`)

Add, each its own named test:
1. `existing card does not skip the claimed-commit file check`: an existing card for `graphs/one.html`, and the claimed commit's check fails for that file (use the fixture's `failure` injection or a per-file failure). After advance: no new version, `gallery.current` unchanged, `warning.text` set, and the `check-mockups` call included that file.
2. `matching published version is reused, not duplicated`: the destination has a published version whose cards match the incoming agreement exactly (same order, titles, dimensions). After advance: the version count is unchanged, `recoveries[setKey]` points to the published version, and a second advance (replay) still adds nothing.
3. `published version with a different order is not reused`: same cards in a different order, so recovery creates a new version.

Break each test once (revert that part of the fix), watch it fail, then restore. Paste both results.

## Ownership boundary

`viewer/app/gallery.js` (`recoverAt` and new helpers only) and `viewer/test/app-gallery-recovery.test.js`.

## Validation

```
npm --prefix viewer test -- test/app-gallery.test.js test/app-gallery-recovery.test.js test/app-handoff-ops.test.js test/app-handoff-import.test.js
```

If the same gate fails twice, stop and report rather than iterating.

### Task R3-2 — gallery focus on publication, preview insets, and the open history heading

Plan `mockup-gallery`, remediation task `R3-2` (see `docs/plans/mockup-gallery/REMEDIATION-3.md`). The thread lead is `wc-790005cdb228-lead`; send questions this brief does not settle to it with a `message` card (`asks: true`).

Agreed mockups: `docs/plans/mockup-gallery/artifacts/mockup-phone.html` (390 × 844) and `docs/plans/mockup-gallery/artifacts/mockup-desktop.html` (1280 × 900). Open both before starting.

## Gap 3 — focus stays on Return to latest when a version arrives (Check Once Built row 1)

The gallery code is in `viewer/pages/thread.js` (`populateGallery`, around lines 2966–2995). When the history list rebuilds, focus is restored by `data-version`. The Return to latest button carries the old current version's id. So when a new publication arrives while Return to latest has focus, focus lands on the old latest version's row.

Fix: before rebuilding, record whether the focused element is the `.gallery-return` button. If it was, and a `.gallery-return` exists after the rebuild (now on the new latest row), focus that. Otherwise keep the existing restore by version.

Test in `viewer/test/app-mockups.spec.js`: `Return to latest keeps focus when a new version arrives`. Two versions; view version 1 with history open; focus Return to latest. Publish a third version through `setVersions` while the page polls. Wait for the `Version 3` row, then check that `.gallery-return` is focused, the selected screen is unchanged, and the Mockups header button then selects version 3's first screen with the gallery heading focused.

## Gap 4 — equal side insets around the preview (phone mockup)

On the phone the preview sits flush against the gallery's left edge and leaves a larger gap on the right. Both mockups inset the preview equally on the left and right, matching the 14 px side padding of the gallery's top row.

Fix in `viewer/pages/thread.css`: give `.gallery-preview` `padding: 0 14px` and keep the preview's existing size rule. Test: at 390 × 844, measure the left gap (preview card's left edge minus the gallery's left edge) and the right gap (gallery's right edge minus the card's right edge, or minus the inner preview width when the mockup is narrower and left-aligned). Both must be at least 12 px, and the left gap must be within 2 px of the top row's left padding.

## Gap 5 — open history heading and date wording (desktop mockup)

The desktop mockup shows the open history as a compact bold heading, **Version history · Overview** (Overview being the title of the screen shown), with no button border. The rows' date lines read "Updated today, 10:42 AM" on the Latest row and "Today, 10:10 AM" on the others. The closed state stays as it is now: the bordered `Version history (N) ▾` toggle from the phone mockup.

Fix:
1. In `thread.css`, `.gallery-history[open] summary` drops the border and padding (`border-color: transparent; padding-left: 0`), uses `font-weight: 600` with the page's ink colour, and keeps the 44 px height and the focus-visible outline.
2. In `thread.js`, set the summary text from the open state: closed `Version history (N)`; open `Version history · <title of the screen shown>`. Update it on the `details` element's `toggle` event and on every `populateGallery`.
3. Date lines: add a helper `historyDate(iso, latest)`.
   - Same calendar day as now: `Today, <time>`.
   - The day before: `Yesterday, <time>`.
   - Otherwise: `<short weekday or date>, <time>`, as `clock()` formats older dates.
   - On the Latest row, prefix `Updated ` and lowercase the first word: `Updated today, 10:42 AM`.
   Use it in place of `clock(v.created_at)` for history rows only.
4. Keep the CSS caret (▾ closed, ▴ open). Tests that open history by clicking `summary` must keep working.

Tests in `app-mockups.spec.js`:
- `open history shows a compact heading naming the screen`: open the history and expect the summary text `Version history · Screen 1` with a 0 border width. Close it, and the text returns to `Version history (2)`.
- Extend `history rows show dates, tags and return to latest`: the Latest row's date line matches `/^Updated today, /`, and the other row's matches `/^Today, /`. Seed the versions' `created_at` to now.

## For every new test

Break the behaviour once, watch the test fail, then restore it. Paste both results. Save screenshots at 1280 × 900 (version 1 viewed, history open) and 390 × 844 outside the repo, and give their paths in the report. If your change moves `viewer/pages/thread.js` lines cited in `docs/guide/*.md` `Source:` lines, list them in your report; do not edit `docs/guide/`.

## Ownership boundary

`viewer/pages/thread.js` (the gallery functions and the new `historyDate` helper only), `viewer/pages/thread.css` (`.gallery*` rules only), and `viewer/test/app-mockups.spec.js`.

## Validation

```
npm --prefix viewer run test:browser -- app-mockups.spec.js app-spot-comment.spec.js app-chat-stability.spec.js
```
Also run `app-mockups.spec.js` alone with `--repeat-each=3` and paste the result.

If the same gate fails twice, stop and report rather than iterating.
