# Remediation 1 — Choose the branch threads start from

Attempt 1 checked `f6291e74e` with two verifiers (Claude and GPT). Both said FAIL.

## Gaps to fix

1. **pr-base-early** (both verifiers) — S7 phase 2: `--finish` changes the live pull request's base before the
   commit is known to be the branch's tip and the checkout clean, then changes it back. Knock-on: the refused
   finish leaves `commit` saved, so Archive treats finishing as begun and refuses with GitHub unreachable.
   `viewer/app/base-switch.js` `finish()`; the checks sit in `push()` of `machine/lib/base-switch.js`.
   GPT: a retried `--finish` retargets the pull request before checking whether someone else moved the remote
   branch: after a rejected push and another contributor's push, the retry kept their commit but moved the pull
   request to `main` and reported that nothing more changed.
2. **archive-pr-base** — S7: Archive (and `--abort`) can retarget the pull request while the remote outcome is
   unknown. With the remote unavailable after `--finish` began, Archive changed the pull request from `main`
   back to `dev`, then returned an error and left the switch pending.
3. **never-pushed-published** — S7: with the phase 1 `clear` request lost, repeating the switch of a
   never-pushed branch told the lead to run `--finish`, which created the branch on GitHub.
4. **push-tags** — S7: with `push.followTags=true`, the final push also sent an unrelated annotated tag.
5. **invalid-name** (Claude, as a note) — `machine/lib/base-switch.js` checks the branch name itself instead of
   asking `nameProblem` in `machine/lib/branches.js`, so an invalid name is reported as missing on GitHub.
6. **setting-lookup** — Owners, shortcut 1, `CONTRIBUTING.md:44`: with the branch list unavailable, the picker
   looks the project setting up itself (`viewer/pages/branch-picker.js`, `readSetting`) instead of getting it
   from `projectBaseBranchFor`.
7. **settings-order** — the Projects settings mockups place PR checks wait after Repo law; the build has it
   between Verification default and Starting branch (`viewer/pages/projects.html`).

## Judged rare paths (Accepted Risks, `verification-1`)

The old base rebased on GitHub before a switch; a file ignored only on the new base, written after the move
and then aborted; a helper started in the seconds a finish is running; an inherited base equal to a
repository default that later changed.

## Judged not gaps

- New thread captures: the extra lines (project discovery, verification help, repository count) were on the
  page before this build.
- Phone thread header: the one-line title, lead chip and export line were there before this build.
- `viewer/pages/projects.js` reads the settings map to show and edit each repository's own entry, as it does
  for the repo law file and PR checks wait. It does not decide what a thread starts from.
- Phone header order ("on dev" before the project name): asked of Collin through the lead.

## Tasks

- **R1** (gaps 1 to 5): `viewer/app/base-switch.js`, `machine/lib/base-switch.js`, `machine/API.md`,
  `viewer/test/app-base-switch.test.js`, `machine/test/base-switch.test.js`.
- **R2** (gaps 6 and 7): `viewer/app/routes.js`, `viewer/app/API.md`, `viewer/pages/branch-picker.js`,
  `viewer/pages/projects.html`, `viewer/test/app-settings.test.js`, `viewer/test/app-new-thread.spec.js`,
  `viewer/test/app-repo-law.spec.js`.
