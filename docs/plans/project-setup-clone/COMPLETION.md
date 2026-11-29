---
slug: project-setup-clone
date: 2026-11-29
implemented-by: standard + high (gpt / gpt-6.1-terra: T1), standard (gpt / gpt-6.1-terra: T2), standard (claude / claude-sonnet-5-5: T3)
verified-by:
  - round: 1
    lane: claude / claude-opus-5-5
    checks: standard + high (gpt / gpt-6.1-terra: T1, T2), standard (claude / claude-sonnet-5-5: T3)
    verdict: PASS
  - round: 1
    lane: gpt / gpt-6.2-sol
    checks: standard + high (gpt / gpt-6.1-terra: T1, T2), standard (claude / claude-sonnet-5-5: T3)
    verdict: FAIL (4 actionable gaps fixed in Remediation 1; 3 shared app chrome diffs recorded in Accepted Risks)
  - round: 2
    lane: claude / claude-opus-5-5
    checks: Remediation 1 (gpt / gpt-6.1-terra: R1-1, R1-2; claude / claude-sonnet-5-5: R1-3)
    verdict: PASS
  - round: 2
    lane: gpt / gpt-6.2-sol
    checks: Remediation 1 (gpt / gpt-6.1-terra: R1-1, R1-2; claude / claude-sonnet-5-5: R1-3)
    verdict: FAIL (all 4 Remediation 1 fixes confirmed; 2 new normal-use gaps fixed in Remediation 2; 3 rare paths / font-metric diffs recorded in Accepted Risks)
  - round: 3
    lane: claude / claude-opus-5-5
    checks: Remediation 2 (gpt / gpt-6-luna: R2-1; claude / claude-haiku-5-5: R2-2)
    verdict: PASS
  - round: 3
    lane: gpt / gpt-6.2-sol
    checks: Remediation 2 (gpt / gpt-6-luna: R2-1; claude / claude-haiku-5-5: R2-2)
    verdict: PASS (1 rare path for https://github.com/acme/.git recorded in Accepted Risks)
---

# Completion Report — Easier project setup and cloning

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|---|---|---|---|
| §1.1 Path & containment helpers (`expandPath`, `nameOk`, `isWithinRoot`, `resolveNearestExistingReal`, `isInsideGitMetadata`, `resolveDestination`) | this run | `machine/lib/projects.js:10-100` | `node --test machine/test/projects-setup.test.js` (tests 1, 2, 8) |
| §1.2 GitHub URL parsing, pinned `GH_HOST=github.com`, `resolveGitProtocol`, `cloneUrlFor`, `runWithDeadline` (POSIX process-group kill), `readGitHubOrigin` (`insteadOf` fallback) | this run | `machine/lib/projects.js:101-215` | `node --test machine/test/projects-setup.test.js` (tests 1, 5, 6, 8, 10) |
| §1.3 Recursive accessible-folder discovery `scanProjects(folder, 3)` confined to `realpath(root)` + `GET /v1/projects` update + `machine/API.md` & `service.test.js` update | this run | `machine/lib/projects.js:220-258`, `machine/service.js:2035-2037`, `machine/API.md:29` | `node --test machine/test/projects-setup.test.js machine/test/service.test.js` (tests 2, 11; `service.test.js:1220-1225`) |
| §1.4 Accessible-folder duplicate index `findCatalogDuplicate` (strictly catalog candidates, `disconnectedPaths`, `pathFirst`, `pathCheckPaths`, non-null `targetOrigin`) | this run | `machine/lib/projects.js:259-357` | `node --test machine/test/projects-setup.test.js` (tests 3, 12) |
| §1.5 Folder browser `GET /v1/projects/browse?root=&path=` | this run | `machine/lib/projects.js:358-395`, `machine/service.js:2361`, `machine/API.md:30` | `node --test machine/test/projects-setup.test.js machine/test/service.test.js` (test 2; `service.test.js:2013-2046`) |
| §1.6 Duplicate check route `POST /v1/projects/check-duplicate` | this run | `machine/lib/projects.js:396-424`, `machine/service.js:2362-2367`, `machine/API.md:31` | `node --test machine/test/projects-setup.test.js machine/test/service.test.js` (tests 3, 12; `service.test.js:2048-2097`) |
| §1.7 Clone from GitHub `POST /v1/projects/clone` (110s deadline, 90s cap, plain `git clone`, empty repo refusal, dot-prefixed default leaf, rollback, 504 timeout) | this run | `machine/lib/projects.js:425-645`, `machine/service.js:2362-2367`, `machine/API.md:32` | `node --test machine/test/projects-setup.test.js machine/test/service.test.js` (tests 4, 6, 7, 9, 14; `service.test.js:2048-2097`) |
| §1.8 New project from folder `POST /v1/projects/init` (Decisions 5, 13, 14: empty/new folder required, 409 on non-empty or local-only `.git`, collision check, `README.md`, `-c commit.gpgsign=false`, `gh repo create`, `git remote add origin`, plain `git push`, rollback vs post-create 502) | this run | `machine/lib/projects.js:425-718`, `machine/service.js:2362-2367`, `machine/API.md:33` | `node --test machine/test/projects-setup.test.js machine/test/service.test.js` (tests 4, 5, 6, 13; `service.test.js:2048-2097`) |
| §2.1 Route dispatch order, field whitelisting, and per-machine lock `hub.projectSetupInFlight` | this run | `viewer/app/routes.js:138-158` | `node --test viewer/test/project-setup.test.js` |
| §2.2 Canonical picker machine helpers (`pickerMachineName`, `knownProjectPaths`, `savedProjectPaths`, `disconnectedProjectPaths`, `ensureSelectable` with `reconnect` & name disambiguation) | this run | `viewer/app/routes.js:267-315` | `node --test viewer/test/project-setup.test.js` |
| §2.3 `GET /projects/browse?machine=&path=` | this run | `viewer/app/routes.js:138-144`, `viewer/app/API.md` | `node --test viewer/test/project-setup.test.js` |
| §2.4 `POST /projects/init` and `POST /projects/clone` (120s timeout, `ensureSelectable`, 409 on disconnected duplicate, 200 vs 201) | this run | `viewer/app/routes.js:145-158`, `viewer/app/API.md` | `node --test viewer/test/project-setup.test.js` |
| §2.5 `POST /settings/saved-dirs` (exact-path reconnect first, `check-duplicate` 15s, 404 fallback, 200 duplicate vs 201 saved) | this run | `viewer/app/routes.js:364-386`, `viewer/app/API.md` | `node --test viewer/test/project-setup.test.js viewer/test/app-new-thread.test.js viewer/test/app-remove-project.test.js` |
| §2.6 `GET /new-thread?machine=` 15s timeout | this run | `viewer/app/routes.js:246-265` | `node --test viewer/test/app-new-thread.test.js` |
| §3.1 New thread screen (collapsible 3-tab setup card, Decision 5 no checkbox, Decision 14 inline errors, live `#clone-hint`, inline folder browser, `#nt-duplicate-notice`, stale-response guard inside `load()`, membership check, found-item disambiguation) | this run | `viewer/pages/new.html:28-186`, `viewer/pages/new.css:9-85`, `viewer/pages/new.js:22-599` | `npm --prefix viewer run test:browser -- project-setup.spec.js app-new-thread.spec.js browser.spec.js` (208 passed, Chromium + Firefox) |
| §3.2 Projects page `New project / Clone` link carrying `?setup=new` and `&machine=` | this run | `viewer/pages/projects.html:26`, `viewer/pages/projects.js:602-610` | `npm --prefix viewer run test:browser -- project-setup.spec.js` |
| §4 & §5 Docs, routers, test helpers, and Firefox spec list | this run | `machine/AGENTS.md:15-16`, `machine/API.md:29-33`, `viewer/app/API.md`, `viewer/test/helpers/app-machine.js`, `viewer/test/firefox-specs.js:31-32`, `viewer/test/app-remove-project.spec.js:123` | All targeted suites + `node --test machine/test/name-guard.test.js` |

## Deviations from plan

- Updated `viewer/test/app-remove-project.spec.js:123` (`/app/new` -> `/app/new?setup=saved`) because the setup card is now collapsed by default when projects exist (§3.1) and that existing test fills `#add-name` directly on `/app/new`. Verified 18/18 tests pass in `app-remove-project.spec.js` (Chromium + Firefox).
- No deviations from the Spec itself.

## Routers

- `machine/AGENTS.md`: registered `lib/projects.js` ("Project discovery, duplicate checks, browsing, cloning and initialization.") and `test/projects-setup.test.js` ("Project setup and discovery tests.") in the file/role table.
- `viewer/AGENTS.md`: no ownership moved and no new files in `viewer/app/` or `viewer/pages/` were added (only existing files `routes.js`, `API.md`, `new.*`, `projects.*` were updated).

## Validation evidence

1. `node --test machine/test/projects-setup.test.js machine/test/service.test.js` (T1):
```text
ℹ tests 149
ℹ suites 0
ℹ pass 149
ℹ fail 0
ℹ duration_ms 40901.583886
```

2. `node --test viewer/test/project-setup.test.js viewer/test/app-new-thread.test.js viewer/test/app-remove-project.test.js` (T2):
```text
ℹ tests 36
ℹ suites 0
ℹ pass 36
ℹ fail 0
ℹ duration_ms 2850.919917
```

3. `npm --prefix viewer run test:browser -- project-setup.spec.js app-new-thread.spec.js browser.spec.js` (T3, Chromium + Firefox):
```text
208 passed (1.3m)
```

4. `npm --prefix viewer run test:browser -- app-remove-project.spec.js` (post-merge check for the 1-line fix):
```text
18 passed (14.2s)
```

5. `node --test machine/test/name-guard.test.js`:
```text
ℹ tests 2
ℹ suites 0
ℹ pass 2
ℹ fail 0
ℹ duration_ms 246.128498
```

6. Full run (`bash test-support/full-run.sh`, `summary.txt`):
```text
commit c083efeced07cf3f02691a53689c252c86bf849a
suite viewer-browser exit 0 seconds 580
suite viewer-node exit 0 seconds 140
suite machine exit 0 seconds 174
suite test-support exit 0 seconds 40
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 21
suite install exit 0 seconds 42
suite sudo-helper exit 0 seconds 9
```

## Known gaps / residual risks

- All Accepted Risks from `PLAN.md` apply as documented (synchronous 90s clone timeout cap, post-create push failure leaving `.git` intact with 502 naming URL + path, sub-second crash window during `git init`, pre-existing `gh repo clone` forks, hub-to-machine drop mid-clone, symlinked disconnected repo selected via Browse realpath, dangling symlink at destination on failed clone).
- Browser specs exercise the real hub routes against `viewer/test/helpers/app-machine.js`, while `machine/test/projects-setup.test.js` and `machine/test/service.test.js` exercise the real machine service routes against fake `git`/`gh` shims.

## Remediation rounds

### Remediation 1
- **R1-1** (`gpt / gpt-6.1-terra`, `viewer/app/routes.js`, `viewer/test/project-setup.test.js`): Removed early saved-name rejection before `checkProject` and `/v1/projects/check-duplicate` so saving a second checkout under an existing saved name routes as HTTP 200 `{ duplicate: true }` while non-duplicate saves still reject conflicting names with HTTP 409. Validated: `node --test viewer/test/project-setup.test.js viewer/test/app-new-thread.test.js viewer/test/app-remove-project.test.js` (37/37 pass) + `node --test machine/test/name-guard.test.js` (2/2 pass).
- **R1-2** (`gpt / gpt-6.1-terra`, `machine/lib/projects.js`, `machine/test/projects-setup.test.js`): Tracked shallowest visited depth per `realpath` in `scanProjects` (deduplicating discovered repos by `realpath`) so a depth-3 symlink cannot hide a shallower target, and capped `browseDirectory` at depth 3 (depth > 3 returns 400, depth === 3 returns `dirs: []`). Validated: `node --test machine/test/projects-setup.test.js machine/test/service.test.js` (151/151 pass) + `node --test machine/test/name-guard.test.js` (2/2 pass).
- **R1-3** (`claude / claude-sonnet-5-5`, `viewer/pages/new.js`, `viewer/test/app-new-thread.spec.js`): Collapsed the setup panel and scrolled `projectEl` into view after successful non-duplicate `Save existing folder`, matching Init and Clone. Validated: `npm --prefix viewer run test:browser -- project-setup.spec.js app-new-thread.spec.js app-remove-project.spec.js` (104/104 Chromium+Firefox pass) + `node --test machine/test/name-guard.test.js` (2/2 pass).
- Shared app chrome diffs vs mockup stand-ins (`nav.js` header tab order, pre-existing `#nt-message` height, `views.css` desktop button width) recorded in `PLAN.md` Accepted Risks under `verification-1`.

### Remediation 2
- **R2-1** (`gpt / gpt-6-luna`, `machine/lib/projects.js`, `machine/test/projects-setup.test.js`): Trimmed trailing `/` characters on relative paths in `resolveDestination` before segment validation so `widget/` resolves to `<default_folder>/widget` while `a//b` still returns HTTP 400. Validated: `node --test machine/test/projects-setup.test.js machine/test/service.test.js` (151/151 pass) + `node --test machine/test/name-guard.test.js` (2/2 pass).
- **R2-2** (`claude / claude-haiku-5-5`, `viewer/pages/new.js`, `viewer/test/project-setup.spec.js`): Added `/i` flag to the `repoName` regex in `viewer/pages/new.js` so mixed-case hosts (`https://GitHub.com/acme/widget`) and uppercase `.GIT` suffixes (`https://github.com/acme/widget.GIT`) match `machine/lib/projects.js:parseGitHubRepo`. Validated: `npm --prefix viewer run test:browser -- project-setup.spec.js app-new-thread.spec.js` (86/86 Chromium+Firefox pass) + `node --test machine/test/name-guard.test.js` (2/2 pass).
- 3 rare paths / font-metric diffs (in-root symlink with invalid name hiding checkout, in-root symlink jumping past depth 3, and 1-line vs 2-line phone wrap of Clone intro copy in Inter font) recorded in `PLAN.md` Accepted Risks under `verification-2`.
