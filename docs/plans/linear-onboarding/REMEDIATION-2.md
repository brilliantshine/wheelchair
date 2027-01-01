# Remediation 2

Verification attempt 2 on commit 1342f7f0f103a3f8d1a6dc207b8154e28b464484: GPT verifier FAIL with five gaps, Gemini verifier PASS. None was judged a rare path. `finished-count` is what was left of attempt 1's `drop-summary`; this is its second fix attempt. The sub-lead compared every screen with its mockup and added the smaller differences in T23, item 5.

## Gaps

- **finished-count** (T23): S3/S7 — The finished summary double-counts a Leave row that gained an issue. Three rows finished and the summary reported one created, one left as it was, and two that already had an issue. The Leave counter bypasses the shared result check. viewer/pages/linear-setup-progress.js:124–140.
- **lookup-owner** (T22): S1/S9 assigns resource lookup by ID to the shared Linear service. Setup labels page through all labels to recover a reserved ID, and creation cards implement another paged lookup. The durable write queue already uses the shared resource lookup. viewer/app/linear-setup/runner-labels.js:25–29, viewer/app/linear-setup/creations-run.js:77–80, viewer/app/linear/writes.js:270.
- **proposal-link-order** (T23): [proposal-link-order] Both proposal screens put Change issue beside the issue link and above the proposal reason. Both approved mockups put the control after the reason. viewer/pages/linear-setup-proposal.js:59–64.
- **desktop-button-size** (T23): [desktop-button-size] The desktop Approve and start and Resume setup buttons are 30 px high against approximately 42 px in the approved captures. viewer/pages/linear-setup.css:53–59, viewer/pages/views.css:12.
- **stopped-attention-grouping** (T23): [stopped-attention-grouping] Both stopped screens omit the divider between Needs attention and its first item. Decision 16 changes the refused resource shown and retains the panel layout. viewer/pages/linear-setup-progress.js:108–113.

## Tasks

### T22 — Second round of verification fixes, hub side: one lookup by id

Plan slug `linear-onboarding`, task `T22`. An independent checker examined the finished build; fix the gap below. Write the cause note first (what went wrong, where, why the fix belongs there), change what the note blames, put the note in the commit after a line `Cause:` and in a **Cause** section of your report.

#### Your files

`viewer/app/linear/resources.js`, `viewer/app/linear/index.js`, `viewer/app/linear-setup/runner-labels.js`, `viewer/app/linear-setup/creations-run.js`, `viewer/test/linear-resource-writes.test.js`, `viewer/test/linear-setup-runner.test.js`, `viewer/test/linear-create-card.test.js`. Another worker owns the pages and browser tests.

#### Gap (verbatim)

"S1/S9 assigns resource lookup by ID to the shared Linear service. Setup labels page through all labels to recover a reserved ID, and creation cards implement another paged lookup. The durable write queue already uses the shared resource lookup — `viewer/app/linear-setup/runner-labels.js:25–29`, `viewer/app/linear-setup/creations-run.js:77–80`, `viewer/app/linear/writes.js:270`."

The query itself already exists once: `resource(op, id)` in `viewer/app/linear/reads.js:161`, which asks Linear for that one id and throws `not-found` when there is none. What is missing is a way for callers outside the write queue to reach it. Build exactly this:

1. In `linear/resources.js`, next to `findExisting`, add `findById(handle, resource, id)`: it calls `handle.resource(table[resource].op, id)`, returns the record, returns `null` only when the error's `kind` is `not-found`, and rethrows every other error. An unknown resource throws `LinearError('invalid')`, as `findExisting` does.
2. In `linear/index.js` `forProject`, add `'resource'` to the list of checked reads, and `handle.findById = (resource, id) => findById(handle, resource, id)` beside `handle.findExisting`.
3. `runner-labels.js` and `creations-run.js` (both call sites) use `handle.findById` / `context.linear.findById`. Delete the local `findById` and the imports left unused.

`writes.js` and `reads.js` stay as they are. An unfinished attempt whose id is not found keeps today's path; a network error must still leave the row or card item unsettled for the next tick, never count as "not there".

#### Numbered tests (extend the existing files; each must fail without its fix)

1. `findById` on a real project handle with the fake Linear: returns the record for label, team, state and project; returns null for an id that does not exist; a failing request rejects instead of returning null.
2. Setup: a label whose create reached Linear but whose receipt is gone is recovered by its reserved id with one lookup filtered by that id (assert the recorded request's filter), no page-through of all labels, and no second create.
3. Creation card: the same for an item that was being sent when the hub stopped.
4. For both, a lookup that fails with a network error creates nothing and settles nothing; the next tick finishes it once.

Existing tests may already set up the state for 2 and 3: extend them rather than duplicating.

#### Validation (paste the summary lines)

- `node test-support/code-checks.js`
- `npm --prefix viewer test -- test/linear-resource-writes.test.js test/linear-setup-runner.test.js test/linear-create-card.test.js test/linear-setup.test.js test/linear-fake.test.js test/project-lead-linear.test.js test/linear-privacy.test.js`

(`linear-privacy.test.js:166` fails now and then on main too, with "Cannot read properties of undefined (reading 'startsWith')": if you see exactly that, rerun the file alone and paste both.)


### T23 — Second round of verification fixes, pages

Plan slug `linear-onboarding`, task `T23`. An independent checker examined the finished build, and the sub-lead compared every screen with its mockup; fix everything below. For each numbered gap write the cause note first (what went wrong, where, why the fix belongs there), change what the note blames, put the note in the commit after a line `Cause:` and in a **Cause** section of your report. One commit per gap.

#### Your files

`viewer/pages/linear-setup.js`, `linear-setup.css`, `linear-setup-progress.js`, `linear-setup-proposal.js`, `linear-setup-editor.js`, `viewer/test/linear-setup.spec.js`. Another worker owns the hub side. Do not touch `views.css`, which styles every page, or `docs/guide/`.

The mockups are the agreed layout, in `docs/plans/linear-onboarding/artifacts/`: `mockup-proposal-desktop-v4.html` (1280×2200), `mockup-proposal-phone-v4.html` (390×2560), `mockup-comparing-desktop.html` (1280×800), `mockup-progress-desktop-v2.html` (1280×800), `mockup-progress-phone-v2.html` (390×900), `mockup-stopped-desktop.html` (1280×900), `mockup-stopped-phone.html` (390×1200), `mockup-finished-phone.html` (390×1000). Read each one's CSS first. The top bar, tabs, font family and colour tokens come from the app and stay. Use the app's colour variables, never the mockup's hex values.

#### Gaps

1. **The finished page counts one item twice.** Verbatim: "The finished summary double-counts a Leave row that gained an issue. … three rows finished and the summary reported one created, one left as it was, and two that already had an issue. The Leave counter bypasses the shared result check — `viewer/pages/linear-setup-progress.js:124–140`." This is the second round on these counts, so fix the shape, not only the one line: each row must fall into exactly one outcome. Replace `alreadyHadIssue` / `completedAction` / `isCreatedIssue` with one function at the top of the file that returns a row's single outcome (`already`, `skipped`, `refused`, `pending`, or its action when that was done), and take every count on the finished, moving and stopped pages from it, including leave. No count may read `row.result` or `row.action` any other way.
2. **Change issue is in the wrong place.** Verbatim: "Both proposal screens put **Change issue** beside the issue link and above the proposal reason. Both approved mockups put the control after the reason — `viewer/pages/linear-setup-proposal.js:59–64`." Link rows: the issue link on its own line, then the reason with **Change issue** following it on the same line. Create rows: the reason with **Edit issue** following it on the same line (today it is on a line of its own). Merge rows: `Into: <title> · Change item`. With no reason the button stands alone on that line. Buttons stay hidden while that row's editor is open, as now.
3. **Buttons are too small on a desktop.** Verbatim: "The desktop **Approve and start** and **Resume setup** buttons are 30 px high against approximately 42 px in the approved captures — `viewer/pages/linear-setup.css:53–59`, `viewer/pages/views.css:12`." The mockups use one size at every width: 42px minimum height, 10px padding, 14px text, for buttons, `.btn` links, selects and inputs on the setup page (12px text for **Show all** and the editor's controls). Make that the page's base rule instead of a phone-only one, still leaving out the group toggle, the inline text buttons and checkboxes. The setup row on the project settings page (`.linear-setup-entry`) keeps its present sizes.
4. **Needs attention has no divider.** Verbatim: "Both stopped screens omit the divider between **Needs attention** and its first item. Decision 16 changes the refused resource shown and retains the panel layout — `viewer/pages/linear-setup-progress.js:108–113`." Build it as the mockup does: the same group panel as the proposal groups (`.linear-setup-group` with a `.linear-setup-group-head` holding the 15px heading and count), then one divided row per item with its title in bold and the refusal below it in 12px warning text.
5. **Smaller differences from the same mockups**, found by the sub-lead:
   - The **← Linear settings** link and issue links are underlined; the mockups have no underline (show it on hover and keyboard focus). Issue links in rows are 12px.
   - Warnings inside rows ("This idea will leave the board permanently." and the others) are 12px, not 14px.
   - **Completed** and **Up next** on the moving page are 15px headings, not 18px.
   - The gap between the workspace line and what follows it is about 16px larger than the mockup: paragraphs directly on the setup page still have the browser's default margin. The mockup's paragraphs are all `8px 0`.
   - Group heads have a slightly lighter background than their rows (`var(--panel-2)` or the nearest existing variable) and 13px 16px padding; rows have 14px 16px.
   - The open editor is a darker inset box (the page background variable), its heading is 12px and muted, and typed text has normal weight (it inherits the label's bold today).
   - **Change labels** follows the label chips on the same line when the list is closed.

After these, the 390×900 moving screen must still show the whole **Up next** card; it does today. Report its bottom edge in px.

#### Numbered tests (existing spec; each must fail without its fix)

1. Finished page with one done row for each action, one "Already has …" row for each of create, link, merge, drop and leave, and one skipped row: every line's number is right, and created + linked + merged + dropped + left + already + skipped equals the number of rows.
2. Link, create and merge rows: the button comes after the reason (or target) in the document and shares its line (compare positions), at 1280 and 390 wide, and still disappears while the editor is open.
3. At 1280 wide, **Approve and start**, **Resume setup**, **Pause setup**, **Go to board**, the search box and a row's select are each at least 42px high; the inline buttons are not.
4. Stopped page: **Needs attention** has a head with a border under it and one row per refused item.

Use real saved state through the existing fixtures. Where a test replaces a page response with `page.route`, the body must have the shape the real server sends.

Take a screenshot of each of the eight screens at its listed size, in the same state as its mockup, put it beside its mockup and look for any further difference in order, size, divider or spacing; fix what you find in your files and list it. Save the screenshots as `proposal-desktop.png`, `proposal-phone.png`, `comparing-desktop.png`, `progress-desktop.png`, `progress-phone.png`, `stopped-desktop.png`, `stopped-phone.png`, `finished-phone.png` in one folder in your own temp folder, leave them there, and give the folder's full path in your report. Send your result without a `comparison` field; the sub-lead attaches them.

#### Validation (paste the summary lines)

- `node test-support/code-checks.js`
- `npm --prefix viewer run test:browser -- test/linear-setup.spec.js test/project-linear.spec.js test/background-settings-surfaces.spec.js`
- `npm --prefix viewer test -- test/app-pages.test.js`
