# Remediation 8

Verification attempt 8 on commit aaeb6412278edbf385f413cf2d8c23e05622be04: GPT verifier FAIL with three gaps, Gemini verifier PASS. Both confirmed the fixes from round seven, and neither found a visual gap. None was judged a rare path.

## Gaps

- **setup-lookup-refusal** (T30): S4 — A permission refusal during the pre-create label lookup leaves setup running indefinitely. Fake Linear returned `FORBIDDEN` on `Labels`. After repeated ticks, the job was still `running`, with no row result, waiting message, or explanation. The runner handles settled write refusals but lets the same refusal from the lookup escape. viewer/app/linear-setup/runner-labels.js:9, viewer/app/linear-setup/runner.js:39.
- **card-lookup-refusal** (T30): S6 — The same lookup refusal leaves an approved Create in Linear? card unfinished and blocks unrelated items on that card. With a label followed by an independent team, the card saved no results and sent no `CreateTeam` request after five ticks. viewer/app/linear-setup/creations-run.js:222, viewer/app/linear-setup/creations-run.js:261.
- **setup-test-map** (not a gap, lead ruling): repo law CONTRIBUTING.md:126 — The new `viewer/app/linear-setup/**` mapping duplicates imports the picker already detects. Per-test tracing showed both `import` and the explicit map reason for `items.js` with the setup and runner tests, `wake.js` with the wake test, and `runner.js`, `notice.js`, and `store.js` with their direct test readers. test-support/test-map.json:474.
  Attempts 4 and 7 reported other entries of the test map under the same rule, and each was fixed. Because this is the third finding on that rule, the sub-lead asked the lead instead of starting another fix. The lead ruled that the entry stays: three of its tests never name a file of that folder, so the picker needs it, and overlap with imports on some files does not make it unnecessary. The ruling is in PLAN.md's Log.

## Tasks

### T30 — When Linear refuses a lookup, say so and stop or move on

Plan slug `linear-onboarding`, task `T30`. An independent checker found two gaps with one cause. Fix the cause for every lookup on these two paths, not only for the label one it reproduced.

#### Your files

`viewer/app/linear/refusals.js`, `viewer/app/linear/writes.js`, `viewer/app/linear-setup/runner.js`, `viewer/app/linear-setup/runner-state.js`, `viewer/app/linear-setup/creations-run.js`, and the tests `viewer/test/linear-setup-runner.test.js`, `viewer/test/linear-create-card.test.js`, `viewer/test/linear-resource-writes.test.js`. Another person may be editing `test-support/test-map.json`; leave it alone.

#### The gaps, verbatim

- **setup-lookup-refusal**: S4 — A permission refusal during the pre-create label lookup leaves setup running indefinitely. Fake Linear returned `FORBIDDEN` on `Labels`. After repeated ticks, the job was still `running`, with no row result, waiting message, or explanation. The runner handles settled write refusals but lets the same refusal from the lookup escape. viewer/app/linear-setup/runner-labels.js:9, viewer/app/linear-setup/runner.js:39.
- **card-lookup-refusal**: S6 — The same lookup refusal leaves an approved Create in Linear? card unfinished and blocks unrelated items on that card. With a label followed by an independent team, the card saved no results and sent no `CreateTeam` request after five ticks. viewer/app/linear-setup/creations-run.js:222, viewer/app/linear-setup/creations-run.js:261.

#### The changes

Before the cause note, confirm this reading: both runners know what to do with a refusal that comes back from a write, but a lookup that Linear refuses throws instead, and neither runner's `catch` treats that as an answer. The setup step rethrows it and the next tick tries again for ever. The card's `catch` is around the whole card, so its other items never run.

1. **One list of final refusals.** `writes.js:12` has `permanent = ['invalid', 'not-allowed', 'not-found']`. Move it to `refusals.js` (the Spec's owner of refusals) as an exported `isRefusal(kind)`, and use that in `writes.js`. Do not write the list a second time.
2. **Setup.** In `runner.js`'s `catch` in `step`, when `isRefusal(error.kind)`, save it with `state.refusal(...)` for the selected label or row and return true. That stops the setup with the sentence and "Then resume.", as a refused write does. Keep the existing branches first (waiting for the machine, waiting for Linear, signed out). Lookups that already treat `not-found` as "no such thing" keep doing so.
3. **A link row's sentence.** `state.refusal` assumes a row is a create. For a link row, `row.title_new` is empty and "permission to create issues" would be wrong. Add to `refusals.js`'s `sentence` the resource `link`: for every kind except `parent-failed` and `workspace-changed`, "Linear would not open {name}. Ask a workspace admin to give you access to it." with the guest ending as for the others and no free-plan ending. Pass the issue's identifier as the name. Other rows that are not creates and can reach this catch with a Linear refusal: check whether any exist, and list them in the report.
4. **Card.** In `creations-run.js`'s `stepCard`, a refused lookup before the send (`findById` while `sending` is this item, and `findExisting`) saves that item as `refused` with its kind and the shared sentence, as a refused write does, and returns true so the next items run. Items that depend on it then get `parent-failed` through the code that exists. The refused-result code is now written twice in that function (the settled receipt and the `invalid` from `writes.add`); put it in one helper and use it in all places.
   Do not mark an item refused when its receipt says it was created.
5. Nothing may be created twice. On Resume after a refused lookup, a create row keeps its `issue_id` and gets a new attempt, as today.

#### Tests

Real hub, real routes or actions, and the fake's `fail(name, { code: 'FORBIDDEN', times })`. Each seen to fail with its change undone. Every wait has a deadline.

1. `linear-setup-runner.test.js`: a label lookup Linear refuses. The job is `stopped`, the label is `refused` with kind `not-allowed`, the reason is the shared label sentence plus " Then resume.", no `CreateLabel` and no `CreateIssue` was sent. Then clear the failure and Resume: finished, one label, one issue with that label.
2. `linear-setup-runner.test.js`: a create row whose reserved-id lookup Linear refuses. Stopped with the issue sentence and no `CreateIssue`. After Resume, exactly one issue, with the id saved before the refusal.
3. `linear-setup-runner.test.js`: a link row whose issue Linear refuses to open. Stopped with the new link sentence, naming the identifier. After Resume it is linked.
4. `linear-create-card.test.js`: a card with a label and an unrelated team, where the label lookup is refused. The label is `refused` with the shared sentence, the team is created, the card finishes. This must go through the real ask action and the real press route, as the tests around it do.
5. `linear-create-card.test.js`: a card with a team and a state that depends on it, where the team lookup is refused. The state is `parent-failed`, nothing was sent, the card finishes. If the picker for teams runs at ask time too, set the failure after the ask.
6. `linear-resource-writes.test.js`: the link sentence, with and without guest, in the existing sentence test.

Also run the checker's own probe from your worktree root: copy `/tmp/wc-1000/681e84f87b1c/wc-scratch-IqKH7B/verify-edge.cjs` to your temp folder and run `node --test <copy>`. All three of its tests should pass. Paste the summary. If its copy is gone, say so and go on.

#### Validation (paste the summary lines)

- `node test-support/code-checks.js`
- `npm --prefix viewer test -- test/linear-resource-writes.test.js test/linear-writes.test.js test/linear-guarded-writes.test.js test/linear-setup.test.js test/linear-setup-edits.test.js test/linear-setup-runner.test.js test/linear-setup-wake.test.js test/linear-create-card.test.js test/linear-board-create.test.js test/project-lead-linear.test.js test/linear-fake.test.js`
