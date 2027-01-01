# Remediation 4

Verification attempt 4 on commit e8bc3cd01f6841fef2a83f9e0c7dbd64a4eee245: GPT verifier FAIL with three gaps, Gemini verifier PASS. None was judged a rare path, and none was reported before. The sub-lead added the fourth, a test that fails under load. In `test-map`, the sub-lead keeps `linear-resource-writes.test.js` on the `linear/**` glob, because the glob also covers files the picker cannot connect to that test.

## Gaps

- **off-pause-unlock** (T25): S2 — Turning the Linear board back on settles and unlocks an in-flight create before the user presses Resume. The create was held in the fake Linear service, the board switched off, the reply released, and the board switched back on. The job was still paused when the row became done. One create was sent and the second row stayed pending. viewer/app/linear-setup/runner.js:9–24, viewer/app/linear-setup/upkeep.js:49–51.
- **settings-entry-type** (T25): [settings-entry-type] The setup entry's heading, description and Open setup text measure 13, 12, and 12 px versus the approved 15, 14, and 14 px. The gap above the button is 12 px versus 8 px. viewer/pages/linear-setup.js:123–128, viewer/pages/linear-setup.css:2–4,73.
- **test-map** (T25): repo law CONTRIBUTING.md:126 — The test map explicitly adds dependencies the picker already infers: project-lead-linear.test.js by filename, and linear-resource-writes.test.js for resources.js and writes.js by direct imports. test-support/test-map.json:9,492–495.
- **recovery-test-flake** (T25): Seen once by the Gemini verifier and reproduced by the sub-lead (16 of 20 runs with all CPUs busy). viewer/test/linear-create-card.test.js:706: the board's background label read can take the failure the test meant for the lookup.

## Tasks

### T25 — Fourth round of verification fixes

Plan slug `linear-onboarding`, task `T25`. An independent checker found three gaps in the finished build, and another saw one of our new tests fail under load. Fix all four. Write each cause note first (what went wrong, where, why the fix belongs there), put it in the commit after a line `Cause:` and in a **Cause** section of your report. One commit per gap.

#### Your files

`viewer/app/linear-setup/runner.js`, `viewer/app/linear-setup/upkeep.js`, `viewer/pages/linear-setup.js`, `viewer/pages/linear-setup.css`, `test-support/test-map.json`, `viewer/test/helpers/linear.js`, `viewer/test/linear-setup-runner.test.js`, `viewer/test/linear-create-card.test.js`, `viewer/test/linear-setup.test.js`, `viewer/test/linear-fake.test.js`, `viewer/test/project-linear.spec.js`.

#### Gaps

1. **A row unlocks before Resume after the board was switched off.** Verbatim: "S2 — Turning the Linear board back on settles and unlocks an in-flight create before the user presses Resume. I held the first create in the fake Linear service, switched the board off, released the reply, and switched the board back on. The job was still `paused` when the row became `done`. One create was sent and the second row stayed pending. The runner treats this pause like a manual pause once the board is back on. `viewer/app/linear-setup/runner.js:9–24`, `viewer/app/linear-setup/upkeep.js:49–51`."
   The Spec (S2, Pause): "The runner keeps reading that row's outcome (S4) and saves it, which unlocks or finishes it. **If Linear is off, the row stays locked until Resume.**" So there are two kinds of pause. A pause by the user keeps settling started rows and labels while Linear is on. A pause that Linear being off or signed out has touched settles nothing until Resume.
   The job already records the second kind: `refreshOnce` in `upkeep.js` saves `reason` from `HOLD` when a running job is put on hold. Two changes: save that reason as well when the job is already `paused` by the user and a hold begins; and in `runner.js` `step`, a `paused` job with a saved `reason` does nothing. Check that Resume clears `reason` and that Pause by the user leaves it null, so the rule reads one saved fact. An unreachable Linear or machine is not a hold and keeps today's behaviour. After Resume the row is settled from its receipt or its reserved id, as S4 says, with no second create.
2. **Setup entry text on the settings page.** Verbatim: "[settings-entry-type] The 390×1100 settings capture places the setup entry before the lane choices as agreed, but its heading, description, and **Open setup** text measure 13, 12, and 12 px versus the approved 15, 14, and 14 px. The gap above the button is 12 px versus 8 px. These differences come from the entry's styles and its use of the settings hint class. `viewer/pages/linear-setup.js:123–128`, `viewer/pages/linear-setup.css:2–4,73`."
   Mockup: `docs/plans/linear-onboarding/artifacts/mockup-settings-phone.html`. Heading 15px bold, description 14px in the normal text colour (not the dimmed `hint` class) with 8px above it, button 14px text, 10px padding and 42px high, 8px below the description on a phone. Use the same sizes on a desktop, where the button stays at the right. The rest of the settings page keeps its sizes.
3. **Redundant test map entries.** Verbatim: "repo law CONTRIBUTING.md:126 — The test map explicitly adds dependencies the picker already infers. It matches `project-lead-linear.test.js` to `project-lead-linear.js` by filename and `linear-resource-writes.test.js` to `resources.js` and `writes.js` by direct imports. `test-support/test-map.json:9,492–495`, `test-support/pick-tests.js:146–157`."
   Remove the `viewer/app/project-lead-linear.js` entry, the `viewer/pages/linear-create-card.{js,css}` entry (the picker finds that spec by name) and the `viewer/app/linear-setup/creations*.js` entry (`linear-setup/**` already lists that test). **Keep** `linear-resource-writes.test.js` in the `viewer/app/linear/**` entry: that glob also covers `reads.js`, `index.js`, `client.js` and `refusals.js`, which the picker cannot connect to it. Show with `pick-tests.js` that a change to each affected source file still selects its tests (paste before and after for `viewer/app/project-lead-linear.js`, `viewer/pages/linear-create-card.js`, `viewer/pages/linear-create-card.css`, `viewer/app/linear-setup/creations.js`, `viewer/app/linear/reads.js`); if removing one loses a test, keep that one and say so.
4. **Two recovery tests fail under load.** `linear-create-card.test.js:706` "expired sending receipt uses one id lookup and retries a failed lookup" failed 16 of 20 runs with every CPU busy: `assert.equal(pending.results.length, 0)` at line 729 got 1. `ctx.fake.fail('Labels', { status: 503 })` fails the next `Labels` request of any kind, and the board's background sync also reads labels (`viewer/app/linear-board/sync.js:178`), so the sync can take the failure and the lookup then succeeds. `linear-setup-runner.test.js:664` "an expired label receipt is recovered by id without a second create" is built the same way.
   Give the fake's `fail` an optional `match(variables)`: the failure applies to, and is used up by, only requests it returns true for. In both tests match requests filtered by the reserved id, keep the failure on until the test has checked that nothing settled, then clear it and run the next tick. Count only the requests filtered by that id, not every `Labels` request. No sleeps and no retries of an assertion that must hold at once.

#### Numbered tests (existing files; each must fail without its fix)

1. Create held in the fake; board switched off; reply released; ticks: still locked. Board switched on; ticks: the job is still paused, the row is still locked with no result, and nothing is sent. Resume: the row is done, one create in total, and the second row goes on.
2. The same when the user had already paused before the board was switched off.
3. A user pause with Linear on all the time still settles the started row (an existing test may cover this; name it).
4. Settings entry at 390 and 1280 wide: heading 15px, description and button 14px, button at least 42px high; at 390 the button is 8px below the description.
5. `fail` with `match` leaves other requests alone and is not used up by them.

For gap 4 run this with all CPUs busy, in your worktree, and paste its last line; it must say `failed 0`:
`bash /tmp/wc-1000/548bcc5e8ee2/loop.sh 20` (copy it into your own temp folder first and change `$TMPDIR/loop-$i.log` if that folder is not writable for you).

Take the settings screenshot at 390×1100, compare it with its mockup, save it as `settings-phone.png` in a folder in your own temp folder and give the full path. Send your result without a `comparison` field; the sub-lead attaches it.

#### Validation (paste the summary lines)

- `node test-support/code-checks.js`
- `npm --prefix viewer test -- test/linear-setup-runner.test.js test/linear-create-card.test.js test/linear-setup.test.js test/linear-setup-edits.test.js test/linear-setup-wake.test.js test/linear-board-on.test.js test/linear-fake.test.js test/linear-resource-writes.test.js test/project-lead-linear.test.js`
- `node --test test-support/test/pick-tests.test.js`
- `npm --prefix viewer run test:browser -- test/project-linear.spec.js test/linear-setup.spec.js test/background-settings-surfaces.spec.js`
