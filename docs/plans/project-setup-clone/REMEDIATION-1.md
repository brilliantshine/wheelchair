# Remediation 1 — project-setup-clone

## Verifier 1 (Claude — `claude-opus-5-5`)
`VERDICT: PASS` (no gaps).

## Verifier 2 (GPT — `gpt-6.2-sol`)
`VERDICT: FAIL`

Verbatim GAP list:
- `GAP: §2.5 Save existing folder — A saved name can block duplicate routing. Saving a second checkout of the same repository as widget returned HTTP 409. The same checkout submitted as another returned HTTP 200 with duplicate: true. The name check runs before the duplicate lookup at viewer/app/routes.js:365.`
- `GAP: §1.3 Recursive discovery — A symlink encountered at the depth limit can hide repositories under its shallower target. In an isolated Git fixture, scanProjects returned widget until a level-three alias to its level-one parent was added. It then returned []. The scan marks the target visited before deciding whether it can descend at machine/lib/projects.js:245.`
- `GAP: §4 Folder browsing boundary — The browser lists directories beyond the specified depth of three. An isolated listing at depth three returned its level-four child d. The browse handler checks realpath containment without checking depth at machine/lib/projects.js:366.`
- `GAP: §3.1 Successful save — Save existing folder selected the newly saved project and left the setup panel expanded. Chromium reported aria-expanded="true" after success. The save handler reloads the picker without collapsing the panel at viewer/pages/new.js:334.`
- `GAP: §3.1 All eight mockups — The built navigation puts Projects before Threads, reversing their approved order. The screenshot pairs below show the difference in the existing shared header. viewer/pages/nav.js:57` -> **Accepted as out-of-scope shared app chrome in PLAN.md Accepted Risks (`verification-1`).**
- `GAP: §3.1 All eight mockups — The built first-message textarea is 16 px taller, and the setup card starts 21–25 px lower across the captures.` -> **Accepted as out-of-scope pre-existing `#nt-message` height in PLAN.md Accepted Risks (`verification-1`).**
- `GAP: §3.1 New project desktop mockup — The built Initialize git & set up project button is 202 px wide versus 240 px in the approved mockup.` -> **Accepted as out-of-scope shared `views.css` button sizing in PLAN.md Accepted Risks (`verification-1`).**

## Remediation tasks

### R1-1 (GAP 1 — `gpt`)
- **Ownership:** `viewer/app/routes.js`, `viewer/test/project-setup.test.js`, `docs/plans/project-setup-clone/reports/R1-1.md`
- **Fix:** In `addSavedDir` (`viewer/app/routes.js:365-386`), run `checkProject` and `/v1/projects/check-duplicate` BEFORE rejecting duplicate saved `name` with HTTP 409, so saving a second checkout of an already-accessible repository under an already-used saved name routes as HTTP 200 `{ duplicate: true, ... }` instead of failing with HTTP 409. Keep the HTTP 409 duplicate-name check for non-duplicate saves (at `settings.update` / after the duplicate check). Add a regression test in `viewer/test/project-setup.test.js`.
- **Validation:** `node --test viewer/test/project-setup.test.js viewer/test/app-new-thread.test.js viewer/test/app-remove-project.test.js` && `node --test machine/test/name-guard.test.js`

### R1-2 (GAPs 2 & 3 — `gpt`)
- **Ownership:** `machine/lib/projects.js`, `machine/test/projects-setup.test.js`, `docs/plans/project-setup-clone/reports/R1-2.md`
- **Fix:**
  1. In `scanProjects` (`machine/lib/projects.js:220-257`), track visited directories in a `Map` (`real -> minDepth`, initialized with `root -> 0`) and only skip when `seen.get(real) <= depth` (so a symlink encountered at `maxDepth` never hides repositories under its shallower real target). Deduplicate `found` by `realpath` if needed. Add a regression test where a level-3 symlink to a level-1 parent precedes the parent alphabetically.
  2. In `browseDirectory` (`machine/lib/projects.js:366-394`), compute the directory depth of `targetReal` relative to `rootReal` (0 at `rootReal`, 1 for immediate child, etc.). Reject `depth > 3` with HTTP 400 (`'path is outside the default project folder'`). When `depth === 3`, return `dirs: []` so level-4 children are never listed while the depth-3 folder itself remains selectable with "Use this folder". Add a regression test.
- **Validation:** `node --test machine/test/projects-setup.test.js machine/test/service.test.js` && `node --test machine/test/name-guard.test.js`

### R1-3 (GAP 4 — `claude`)
- **Ownership:** `viewer/pages/new.js`, `viewer/test/app-new-thread.spec.js`, `docs/plans/project-setup-clone/reports/R1-3.md`
- **Fix:** In `viewer/pages/new.js` (`$('add-form')` submit handler), after non-duplicate `POST /settings/saved-dirs` succeeds and `await load(added ? added.path : '', ctx.seq)` returns `'applied'` (and `!ctx.stale()`), collapse the setup panel (`setupOpen = false; showSetup(false);`) just like Init and Clone. Update `viewer/test/app-new-thread.spec.js` (e.g. `save a directory, pick it, then remove it`) to re-open the saved tab if it needs to interact with `#saved-list` after saving, and assert the card collapses after a successful save.
- **Validation:** `npm --prefix viewer run test:browser -- project-setup.spec.js app-new-thread.spec.js app-remove-project.spec.js` && `node --test machine/test/name-guard.test.js`
