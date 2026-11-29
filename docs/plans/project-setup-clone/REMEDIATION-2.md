# Remediation 2 — project-setup-clone

## Verifier 1 (Claude — `claude-opus-5-5`)
`VERDICT: PASS` (no gaps; all 4 Remediation 1 fixes confirmed).

## Verifier 2 (GPT — `gpt-6.2-sol`)
`VERDICT: FAIL` (all 4 Remediation 1 fixes confirmed; 5 new edge-case/layout GAPs raised).

Verbatim GAP list:
- `GAP: §1.3 Recursive discovery — An alphabetically earlier symlink with an invalid project name hides a valid checkout. An isolated scan found widget until an alias named A shortcut was added, then returned []. The scan marks the real path visited before validating the name. machine/lib/projects.js:239` -> **Rare path recorded in PLAN.md Accepted Risks (`verification-2`).**
- `GAP: §1.5 and §4 Folder browsing depth — Browse lists a shortcut whose target is four levels below the root. Clicking it returns HTTP 400. The depth check applies to the current directory, while listed children are checked only for containment and directory type. machine/lib/projects.js:378 and machine/lib/projects.js:385` -> **Rare path recorded in PLAN.md Accepted Risks (`verification-2`).**
- `GAP: §1.1 Relative destination handling — widget resolves under the default folder, while widget/ returns HTTP 400 invalid relative path. The relative branch rejects the trailing empty segment before stripping the slash. machine/lib/projects.js:82`
- `GAP: §3.1 Live clone hint — Chromium showed ~/code/<repo> for https://GitHub.com/acme/widget and ~/code/widget.GIT for https://github.com/acme/widget.GIT. The machine parses both as widget. viewer/pages/new.js:141 and machine/lib/projects.js:106`
- `GAP: §3.1 Clone and Duplicate phone mockups — The introductory copy wraps to two lines in both approved mockups and fits on one line in the build. Measured from the top of the setup card, the Clone button sits 19–20 px higher in the build.` -> **Font-metric rendering difference recorded in PLAN.md Accepted Risks (`verification-2`).**

## Remediation tasks

### R2-1 (GAP 3 — `gpt`)
- **Ownership:** `machine/lib/projects.js`, `machine/test/projects-setup.test.js`, `docs/plans/project-setup-clone/reports/R2-1.md`
- **Fix:** In `resolveDestination` (`machine/lib/projects.js`), strip trailing `/` characters from a trimmed relative path before splitting and validating segments (still rejecting empty string, internal double slashes like `a//b`, `.`, `..`, and dot-prefixed segments), so `widget/` resolves to `<default_folder>/widget`. Add a regression test in `machine/test/projects-setup.test.js`.
- **Validation:** `node --test machine/test/projects-setup.test.js machine/test/service.test.js` && `node --test machine/test/name-guard.test.js`

### R2-2 (GAP 4 — `claude`)
- **Ownership:** `viewer/pages/new.js`, `viewer/test/project-setup.spec.js`, `docs/plans/project-setup-clone/reports/R2-2.md`
- **Fix:** In `viewer/pages/new.js` (`repoName`), add the case-insensitive `/i` flag to the regex so mixed-case hosts (`https://GitHub.com/acme/widget`) and uppercase `.GIT` suffix (`https://github.com/acme/widget.GIT`) parse as `widget` just like `machine/lib/projects.js:parseGitHubRepo`. Add both URLs to the live clone hint test in `viewer/test/project-setup.spec.js`.
- **Validation:** `npm --prefix viewer run test:browser -- project-setup.spec.js app-new-thread.spec.js` && `node --test machine/test/name-guard.test.js`
