# Remediation 7

Verification attempt 7 on commit 18656c65a91455458fb979d0317b8c4cd8a75129: GPT verifier FAIL with four gaps, Gemini verifier PASS. None was judged a rare path. **test-map** is attempt 4's gap surviving its first fix (T25), so this is its second and last fix attempt.

## Gaps

- **project-label-scope** (T29): S3 — Following a Linear project with one associated team creates a team-scoped label. S3 calls for a workspace label when the board follows a project. The real setup runner sent `team-a` and fake Linear stored Shipping under that team. viewer/app/linear-setup/labels.js:16.
- **phone-approval-spacing** (T29): [phone-approval-spacing] S7 — On the 390×2560 proposal screen, the gap between the approval note and Approve and start is visibly larger: 28 px in the build, 18 px in the mockup. The phone layout stacks the controls and keeps the desktop flex gap. viewer/pages/linear-setup.css:37.
- **settings-entry-divider** (T29): [settings-entry-divider] S7 — The divider directly above Move board to Linear is fainter on the 390×1100 settings screen: #2a2f38 built, #3a3f48 mockup. viewer/pages/linear-setup.css:13.
- **test-map** (T29): repo law CONTRIBUTING.md:126 — The `viewer/app/linear/**` map entry still explicitly selects `linear-resource-writes.test.js` for `resources.js` and `writes.js`, which the picker already infers from direct imports. test-support/test-map.json:9, viewer/test/linear-resource-writes.test.js:11.

## Found by the sub-lead

Measuring every built screen against its mockup (text, colours, borders, sizes and distances) showed the small differences in parts 5 to 7 of the task.

## Tasks

### T29 — Seventh check's fixes: label scope, small layout differences, one test map entry

Plan slug `linear-onboarding`, task `T29`. An independent checker found four gaps. The sub-lead then measured every screen against its mockup and found three more small differences (parts 5 to 7). Make these changes and nothing else.

#### Your files

`viewer/app/linear-setup/labels.js`, `viewer/pages/linear-setup.css`, `viewer/pages/linear-setup-proposal.js`, `viewer/pages/linear-create-card.css`, `test-support/test-map.json`, and the tests `viewer/test/linear-setup-runner.test.js`, `viewer/test/linear-setup.test.js`, `viewer/test/linear-setup.spec.js`, `viewer/test/linear-create-card.spec.js`, `viewer/test/project-linear.spec.js`.

#### The gaps, verbatim

- **project-label-scope**: S3 — Following a Linear project with one associated team creates a team-scoped label. S3 calls for a workspace label when the board follows a project. The real setup runner sent `team-a` and fake Linear stored Shipping under that team. viewer/app/linear-setup/labels.js:16.
- **phone-approval-spacing**: [phone-approval-spacing] S7 — On the 390×2560 proposal screen, the gap between the approval note and Approve and start is visibly larger: 28 px in the build, 18 px in the mockup. The phone layout stacks the controls and keeps the desktop flex gap. viewer/pages/linear-setup.css:37.
- **settings-entry-divider**: [settings-entry-divider] S7 — The divider directly above Move board to Linear is fainter on the 390×1100 settings screen: #2a2f38 built, #3a3f48 mockup. viewer/pages/linear-setup.css:13.
- **test-map**: repo law CONTRIBUTING.md:126 — The `viewer/app/linear/**` map entry still explicitly selects `linear-resource-writes.test.js` for `resources.js` and `writes.js`, which the picker already infers from direct imports. test-support/test-map.json:9, viewer/test/linear-resource-writes.test.js:11.

#### The changes

1. **Label scope.** The Spec says: "a team label when one team is followed, otherwise a workspace label". `labels.js:16` decides by how many teams the board has, so a followed project with one team counts as a followed team. Decide by what is followed: `entry.follow?.kind === 'team' ? entry.follow.id : null`.
2. **Approval gap on the phone.** In the 600px block of `linear-setup.css`, give `.linear-setup-approve` `gap: 10px` (the note's own 8px margin makes it 18). Only that element: the controls keep 8px and rows keep 10px.
3. **Settings divider.** `.linear-setup-entry` `border-top` uses `var(--line-2)`.
4. **Test map.** Take `viewer/test/linear-resource-writes.test.js` out of the `viewer/app/linear/**` entry, so that entry is the same as on main. That test reaches `client.js`, `index.js` and `reads.js` only through the hub, which the picker cannot see, so add one line after that entry: `{"glob":"viewer/app/linear/{client,index,reads}.js","additive":true,"tests":["viewer/test/linear-resource-writes.test.js"]},`. Before and after, run the picker's selection for a change to each of `resources.js`, `writes.js`, `refusals.js`, `routes.js`, `client.js`, `index.js` and `reads.js` and paste, per file, the reason it gives for that test. The first four must say `import`, and only that; the last three must say `map`. `test-support/test/` shows how to call the selection with a made-up list of changed files, without committing.
5. **Settings entry text.** The entry takes the settings box's dimmer text. Mockup text there is the main ink colour: add `color: var(--ink)` to `.linear-setup-entry`. Its **Open setup** button has 6px corners and weight 600; the mockup has 7px and 650. Set both for `.linear-setup-entry button.primary`.
6. **Lines inside a row.** In the mockup the reason follows straight under the issue link, and the lines after "Into: …" follow straight under it, with no gap. Ours have 4px. In `linear-setup-proposal.js`, where the row copy is built (around lines 60–77), add the class `linear-setup-joined` to the reason line when the row has an issue link line above it, and, for a merge, to its reason line and its "This idea will leave the board permanently." line. In the CSS, after the two `.linear-setup-row-copy >` rules: `.linear-setup-row-copy > .linear-setup-joined { margin-top: 0; }`. Drop, create and leave rows do not change.
7. **Chat card buttons.** The card's Create and Don't create buttons are 13px; the mockup's are 14px. Set `font-size: 14px` on them in `linear-create-card.css`, scoped to this card only.

#### Tests

Put them in existing tests where one already covers the screen. See each fail with its change undone.

1. `linear-setup-runner.test.js`, a new test named for the behaviour: the board follows a project whose only team is `team-a` (add it to `ctx.fake.data.projects` with `teamIds: ['team-a']`, then save settings with `follow: { kind: 'project', id }` as `linear-setup.test.js:138-139` does). One create row in a category with no label, run with the real runner to `finished`. The saved label has `team_id` null, the label in the fake has no team, the `CreateLabel` request carries no team, and the created issue has that label's id and the project's id.
2. In the same file or `linear-setup.test.js`, following the team still gives a team label: if an existing test already asserts that (`linear-setup.test.js:130`), say so and add nothing.
3. `linear-setup.spec.js`, "phone approval padding and editor to select spacing": the button's top minus the note's bottom is 18px, within 1.
4. `linear-setup.spec.js`, in the phone proposal test: in a link row, the reason's top equals the link line's bottom, within 1px; in the merge row, the warning's top equals the bottom of the line above, within 1px; in a drop row the warning is still 4px below the line above.
5. `project-linear.spec.js`, in the test that shows the setup entry: entry divider `rgb(58, 63, 72)`, the entry's heading has the page's main ink colour, and the button has 7px corners and weight 650.
6. `linear-create-card.spec.js`, in the phone card test: both buttons are 14px.

#### Screenshots

With the spec's own capture run (`docs/plans/linear-onboarding/reports/T24.md` explains it), save the proposal at 390×2560 and 1280×2200 and the settings screen at 390×1100. Also save the waiting and partly done chat card at 390×1150. Put them in a folder in your own temp folder and give full paths in the report. Send your result without a `comparison` field; the sub-lead attaches them.

#### Cause notes

Each of parts 1 to 4 gets its own cause in the commit after a line `Cause:` and in a **Cause** section of the report; 5 to 7 share one (the styles were taken from the page around them, not from the mockup). Check each against the code before you write it.

#### Validation (paste the summary lines)

- `node test-support/code-checks.js`
- `npm --prefix viewer test -- test/linear-setup.test.js test/linear-setup-edits.test.js test/linear-setup-runner.test.js test/linear-setup-wake.test.js test/linear-create-card.test.js test/project-lead-linear.test.js`
- `node --test test-support/test/*.test.js` for the picker's own test file(s) only; name them
- `npm --prefix viewer run test:browser -- test/linear-setup.spec.js test/linear-create-card.spec.js test/project-linear.spec.js`

Run the browser tests once more without any capture variable set: a test that passes only while capturing is not accepted.
