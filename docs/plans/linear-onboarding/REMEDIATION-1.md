# Remediation 1

Verification attempt 1 on commit b6ade96e7a253208670800e9e750c8a775cfdf2c: GPT verifier FAIL with eight gaps, Gemini verifier PASS. None was judged a rare path; each happens in ordinary use or differs from an agreed mockup.

## Gaps

- **label-resume** (T20): S1/S4 — Resuming after a label refusal can create a duplicate. I let the first create fail, added the requested label as an admin would, then resumed. The fake recorded a second create and held two matching labels. The resume path checks only the reserved ID before sending again. viewer/app/linear-setup/runner-labels.js:7, :31.
- **drop-summary** (T21): S3/S7 — The finished page can report that it permanently removed an idea it kept. I linked an idea while its approved drop was waiting. The runner correctly saved “Already has ABC-first.” and left the idea on the board. The finished page still said “1 redundant idea permanently removed from the board.” viewer/app/linear-setup/items.js:79, viewer/pages/linear-setup-progress.js:120.
- **decline-no-lead** (T20): S6 — Don’t create fails after the project lead ends. The press returned 409 no live lead and left the card unanswered because the handler requires a live recipient before recording the decline. viewer/app/linear-setup/creations.js:184, viewer/app/threads.js:1281.
- **guide-access** (T21): repo law CONTRIBUTING.md:43 — The guide’s answer about what the project lead can see omits direct access to issue descriptions through linear-issues. It describes descriptions reaching agents through user messages or saved ideas, while the new action returns up to 1,000 characters from each matching issue. docs/guide/linear.md:105, viewer/app/project-lead-linear.js:248.
- **proposal-editor** (T21): [proposal-editor] Both proposal captures show Edit issue above an editor that is already open. The approved open state goes directly into Issue details. viewer/pages/linear-setup-proposal.js:73.
- **progress-spacing** (T21): [progress-spacing] The comparing and moving panels have more vertical space between the heading, description, bar, and count than the approved captures. On the moving phone screen, the Up next card extends beyond the 900-pixel viewport while the approved card fits. viewer/pages/linear-setup.css:9, :45.
- **stopped-order** (T21): [stopped-order] Both stopped screens place the resume explanation above the progress bar. The approved layout places it below the bar. The refused issue in place of a team matches Decision 16. viewer/pages/linear-setup-progress.js:75.
- **settings-placement** (T21): [settings-placement] The phone settings page places the setup entry after four lane-mapping controls. The approved screen places it directly after the follow selector and its explanatory text. viewer/pages/project-linear-board.js:161.
- **settings-test** (T21): found by the sub-lead's wide browser run, not a verifier: `background-settings-surfaces.spec.js:197` fails in both browsers because the hidden setup section is the first settings section. Main passes.

The one-off `linear-privacy.test.js:166` failure both verifiers saw is also on main: 3 of 12 runs at a88a57a5b with the same test and error.

## Tasks

### T20 — Verification fixes, hub side

Plan slug `linear-onboarding`, task `T20`. Two independent checkers examined the finished build; fix the gaps below. For each one write the cause note first (what went wrong, where, why the fix belongs there), change what the note blames, put the note in the commit after a line `Cause:` and in a **Cause** section of your report. One commit per gap.

### Your files

`viewer/app/linear-setup/runner-labels.js`, `viewer/app/linear-setup/runner-state.js`, `viewer/app/linear-setup/creations.js`, `viewer/app/linear-setup/creations-run.js`, `viewer/test/linear-setup-runner.test.js`, `viewer/test/linear-create-card.test.js`. Another worker owns the pages, the guide and the browser tests.

### Gaps

1. **Resuming after a label refusal can create a duplicate label.** Verbatim: "S1/S4 — Resuming after a label refusal can create a duplicate. I let the first create fail, added the requested label as an admin would, then resumed. The fake recorded a second create and held two matching labels. The resume path checks only the reserved ID before sending again. `runner-labels.js:7`, `runner-labels.js:31`."
   The refusal sentence itself tells the user to ask an admin to add the label and then resume, so this is ordinary use. S1: "Callers run `findExisting` before queuing; a match is \"Already there\" and nothing is sent." In `label()`, a refused row goes straight to `state.reserve`, skipping the `findExisting` step that a fresh row takes. Make the refused row and the fresh row share one path: look for an existing label, record it as "Already there." (and add it to the board's labels) when found, and only otherwise reserve the next attempt. An attempt that is uncertain (no settled receipt) keeps today's path: it looks its own id up and must never be treated as refused. `state.result` ignores rows whose result is already `done` or `skipped`, and compares the attempt; check a refused row can become `done` through it.

2. **Don't create fails when the project lead has ended.** Verbatim: "S6 — **Don't create** fails after the project lead ends. The press returned `409 no live lead` and left the card unanswered because the handler requires a live recipient before recording the decline. `creations.js:184`, `threads.js:1281`."
   S6: one save marks the card answered, `finished_at` is set, and the lead gets `[card <id>] picked: don't create`. The create path already works without a live lead: `finishLocked` in `creations-run.js` queues its summary to `heldQueueTarget(thread)`, live or not, so the next lead receives it. Use that same way of telling the lead for a decline: move it into one function that both use, rather than writing it twice. With no lead session at all, the decline is still saved. `recoveryHoldTarget` is then unused here; drop it from this file's parameters if nothing else in the file needs it (do not edit `threads.js`).

### Numbered tests (existing files; each must fail without its fix)

1. A label create is refused; the same-named label then appears in the fake (as an admin would add it); Resume: no second `createLabel` request, one matching label in the fake, the row reads "Already there.", and an issue created afterwards carries that label.
2. A label create is refused and nothing was added; Resume sends one new attempt with the same id and a new key, and finishes.
3. Don't create with the lead ended: 200, the card is answered with `finished_at` and no `approved`, ticks send nothing to Linear, and the next lead (started through the app, as the existing card-summary test does) receives `picked: don't create` once.
4. Don't create with a live lead still delivers once, and a second press changes nothing.

### Validation (paste the summary lines)

- `node test-support/code-checks.js`
- `npm --prefix viewer test -- test/linear-setup-runner.test.js test/linear-create-card.test.js test/linear-setup.test.js test/linear-setup-edits.test.js test/linear-setup-wake.test.js test/project-lead-linear.test.js`


### T21 — Verification fixes, pages and guide

Plan slug `linear-onboarding`, task `T21`. Two independent checkers examined the finished build; fix the gaps below. For each one write the cause note first (what went wrong, where, why the fix belongs there), change what the note blames, put the note in the commit after a line `Cause:` and in a **Cause** section of your report. One commit per gap.

### Your files

`viewer/pages/linear-setup.js`, `linear-setup.css`, `linear-setup-progress.js`, `linear-setup-proposal.js`, `linear-setup-editor.js`, `viewer/pages/project-linear-board.js`, `viewer/pages/projects.html`, `docs/guide/linear.md` (and other `docs/guide/` files only for moved `Source:` lines), `viewer/test/linear-setup.spec.js`, `viewer/test/project-linear.spec.js`. Another worker owns the hub side.

The mockups are the agreed layout: `docs/plans/linear-onboarding/artifacts/mockup-proposal-desktop-v4.html` (1280×2200), `mockup-proposal-phone-v4.html` (390×2560), `mockup-comparing-desktop.html` (1280×800), `mockup-progress-desktop-v2.html` (1280×800), `mockup-progress-phone-v2.html` (390×900), `mockup-stopped-desktop.html` (1280×900), `mockup-stopped-phone.html` (390×1200), `mockup-settings-phone.html` (390×1100). Open each one and read its CSS before changing anything. The top bar, tabs and fonts come from the app and stay as they are.

### Gaps

1. **The finished page says it removed an idea it kept.** Verbatim: "S3/S7 — I linked an idea while its approved drop was waiting. The runner correctly saved \"Already has ABC-first.\" and left the idea on the board. The finished page still said \"1 redundant idea permanently removed from the board.\" `linear-setup-progress.js:120`." `isCreatedIssue` already leaves out rows whose result says "Already has …"; the merge, drop and link counts do not. Give that check one owner at the top of the file and use it for create, link, merge and drop, both here and in the moving page's counts. Add one line, only when there are any: "1 item already had an issue" / "N items already had an issue".
2. **Edit issue shows above an open editor.** Both proposal mockups go straight from the row's reason to **Issue details** while the editor is open. Hide the button (and **Change issue** / **Change item**) for the row whose editor is open, and show it again when the editor closes, without redrawing the editor or losing focus.
3. **Progress spacing.** "The comparing and moving panels have more vertical space between the heading, description, bar, and count than the approved captures." Paragraphs inside the setup cards use the browser's default margins; match the mockup's spacing. On the 390×900 moving screen the **Up next** card's text must be fully visible with the app's own top bar and project picker above it, or as close as matching the mockup's spacing gets; report what you measured.
4. **Stopped page order.** "Both stopped screens place the resume explanation above the progress bar. The approved layout places it below the bar." Move "Completed work is saved. Resume will continue with the remaining items." below the bar, above the buttons, for stopped and paused.
5. **Settings row place.** "The phone settings page places the setup entry after four lane-mapping controls. The approved screen places it directly after the follow selector and its explanatory text." `project-linear-board.js`: put the setup row directly after the Follow selector and its hint, before the lane mappings. With several teams the hint ends "Choose states for each team."; that sentence belongs just above the mappings then, so move it there. Keep a dividing line before the mappings so they do not read as part of the setup row. When the board is on but nothing is followed yet the row keeps its present place.
6. **Guide.** Repo law (`CONTRIBUTING.md:43`): "The guide's answer about what the project lead can see omits direct access to issue descriptions through `linear-issues`." In `docs/guide/linear.md`, "What can the project lead see and do with Linear?", say that it can search the issues of the followed team or project and read the start of their descriptions (up to 1,000 characters; check `viewer/app/project-lead-linear.js`), look up teams, projects, labels and states, save setup suggestions, and ask you to create labels, teams, states or projects. Correct the sentence on how descriptions reach an agent, and the claim that it cannot create or link, so the answer agrees with the setup and the card. Add the `Source:` lines. Then run the remap script and the `Source:` check pasted in `docs/plans/linear-onboarding/reports/T19.md` for the lines your changes moved, and paste the count.

7. **A settings test fails because of the setup section.** Found by the sub-lead's wide browser run, in Chromium and Firefox, every time; main passes. `viewer/test/background-settings-surfaces.spec.js:197` takes the first `.proj-verify` section of the Settings tab and expects it visible. `viewer/pages/projects.html:118` puts the hidden `<section id="linear-setup" class="proj-verify">` before the real settings sections, so the hidden one is first. Do not edit that test. The class is useful: with a background image on, it gives the page a solid panel to sit on. So keep it and place the section after the settings sections, which are all hidden while the setup is open, so the order is never seen. Check the page still opens, returns and looks the same, and add to an existing spec a check that, with a background image on, the open setup page sits on a solid panel.

### Numbered tests (existing files; each must fail without its fix)

1. Finished page: a drop, a merge and a link row with "Already has …" are not counted as removed, merged or linked; the "already had an issue" line shows the count; absent when there are none.
2. The row's **Edit issue** is gone while its editor is open and back after Cancel; the typed text and caret survive a poll.
3. Stopped and paused: the explanation is below the bar and above Resume (compare positions).
4. Settings: the setup row sits between the Follow hint and the first lane select, at 390 and 1280 wide; with two teams "Choose states for each team." is below the setup row.

Take a screenshot of each of the eight screens above at its listed size, in the same state as its mockup, and put them in your result's `comparison` with the mockup named (`{artifact, width, height}`). Use the existing spec's fixtures; save them in your own temp folder.

### Validation (paste the summary lines)

- `node test-support/code-checks.js`
- `npm --prefix viewer run test:browser -- test/linear-setup.spec.js test/project-linear.spec.js test/background-settings-surfaces.spec.js`
- `npm --prefix viewer test -- test/protocol-rules.test.js test/app-pages.test.js`
- the `Source:` check


