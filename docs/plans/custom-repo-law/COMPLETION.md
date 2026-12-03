---
slug: custom-repo-law
date: 2026-12-02
implemented-by: standard / gpt-6.1-terra (T1, T2, T3, T4)
verified-by: []
---

# Completion Report — Custom repo law file per project

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|---|---|---|---|
| §1 `project_repo_law: {}` default, `normalizeRepoLawPath`, `projectRepoLawFor`, `normalize`, `describe`, exports | this run | `viewer/app/settings.js:68-82`, `viewer/app/settings.js:102`, `viewer/app/settings.js:420-436`, `viewer/app/settings.js:674-698` | `node --test viewer/test/app-repo-law.test.js` (tests 1–3) |
| §2 `PUT /settings/project-repo-law`, validation, persistence, `[wc:from app]` live thread notices, `API.md` | this run | `viewer/app/routes.js:455-486`, `viewer/app/API.md:56`, `viewer/app/API.md:61` | `node --test viewer/test/app-repo-law.test.js` (tests 4–6) |
| §3 Prompt delivery in `roleLayers`, `assertFits`, `fullPrompt`, and `sessions.js` `startSession` | this run | `viewer/app/settings.js:273-340`, `viewer/app/sessions.js:403` | `node --test viewer/test/app-repo-law.test.js` (tests 7–11), machine-composed prompt review check |
| §4 Protocol rules (`repo-law.md`, `realism.md`, `lead.md`, `sub-lead.md`) and `protocol-rules.test.js` | this run | `protocol/app/repo-law.md:1-106`, `protocol/app/realism.md:16`, `protocol/app/lead.md:486`, `protocol/app/lead.md:1126`, `protocol/app/sub-lead.md:318`, `viewer/test/protocol-rules.test.js:87` | `node --test viewer/test/protocol-rules.test.js`, `node --test machine/test/name-guard.test.js`, machine-composed prompt review check |
| §5 Projects Settings UI (`Repo law file` card, queued saves, draft preservation, single & multi-repo rows, responsive CSS) | this run | `viewer/pages/projects.html:127-132`, `viewer/pages/projects.js:50-55`, `viewer/pages/projects.js:659-755`, `viewer/pages/views.css:80-81`, `viewer/pages/views.css:195-196` | `npm --prefix viewer run test:browser -- viewer/test/app-repo-law.spec.js` (6/6 passed) |
| §6 User Guide update (`projects-and-tools.md`, `README.md`) and script-driven `Source:` line audit across `docs/guide/*.md` | this run | `docs/guide/projects-and-tools.md:13-33`, `docs/guide/README.md:66`, `docs/guide/{pull-requests,recipes,settings,sudo,threads}.md` | `difflib` `Source:` line audit (17 guide files, 13 shifted/changed refs, 0 stale) + README anchor check |
| §7 Non-goals & boundaries (no freeform box, no out-of-repo reads, no `machine/service.js` or `machine/API.md` edits, excluded roles unchanged) | this run | `git diff --name-only bad3e2f00de8e5b7c5e3e3d1babefcb2f81c825f..HEAD` (no `machine/` edits); `viewer/app/settings.js:273-315` | `node --test viewer/test/app-repo-law.test.js` (test 8), machine-composed prompt review check |
| §8 Validation suites, machine-composed prompt review, `pick-tests.js` | this run | `viewer/test/app-repo-law.test.js`, `viewer/test/app-repo-law.spec.js` | All 6 Spec §8 targeted suites + machine-composed prompt review + `pick-tests.js` |

## Deviations from plan

None.

## Routers

None — this change moved no ownership and no router named a file it touched.

## Validation evidence

### 1. Targeted Node and Playwright suites (all run on merged tree)

```text
$ node --test viewer/test/app-repo-law.test.js
✔ 1: valid path normalization
✔ 2: invalid paths
✔ 3: normalized mapping and prototype safety
✔ 4 and 5: HTTP settings persistence, clearing and validation
✔ 6: notices target live sessions and survive delivery failure
✔ 7 and 8: role and full prompt inclusion and exclusions
✔ 9: multi-repo snapshot and current preview
✔ 10: startSession sends single and saved multi-repo laws to machine
✔ 11: size limit considers configured single and multi projects
ℹ tests 9 / pass 9 / fail 0

$ node --test viewer/test/protocol-rules.test.js
ℹ tests 56 / pass 56 / fail 0

$ node --test viewer/test/app-pr-ci-wait.test.js
ℹ tests 10 / pass 10 / fail 0

$ node --test viewer/test/app-lessons.test.js
ℹ tests 10 / pass 10 / fail 0

$ node --test machine/test/name-guard.test.js
ℹ tests 2 / pass 2 / fail 0

$ npm --prefix viewer run test:browser -- viewer/test/app-repo-law.spec.js
Running 6 tests using 1 worker
  ✓ 1 [chromium] › test/app-repo-law.spec.js:32:1 › single repo saves and reloads
  ✓ 2 [chromium] › test/app-repo-law.spec.js:39:1 › preserves draft across settings polls
  ✓ 3 [chromium] › test/app-repo-law.spec.js:43:1 › queued saves do not erase newer typing
  ✓ 4 [chromium] › test/app-repo-law.spec.js:53:1 › reset sends null and disables reset
  ✓ 5 [chromium] › test/app-repo-law.spec.js:60:1 › shows validation error and retains draft
  ✓ 6 [chromium] › test/app-repo-law.spec.js:65:1 › group members share settings with standalone projects
  6 passed (2.9s)
```

### 2. Machine-composed prompt review check (Spec §8 / `CONTRIBUTING.md:97-99`)

Inspected the prompt composed by `machine/service.js`'s `composeRolePrompt` combining `protocol/app/{repo-law,realism,lead,sub-lead}.md` with `settings.roleLayers(...).text` across all 7 repo-law roles (`lead`, `sub-lead`, `worker`, `mapper`, `designer`, `reviewer`, `verifier`) with and without a configured path (`AGENTS.md`):
- All 7 repo-law roles include `--- repo-law.md ---`, include the exact `Configured repo law file for this repository: AGENTS.md (use only this file, no fallback to CONTRIBUTING.md).` line (+111 chars) when set, omit it when unset, and no longer contain `breaking the project's CONTRIBUTING.md`.
- `researcher`, `assistant`, and `project-lead` omit both `--- repo-law.md ---` and configured repo law lines.
- `lead` carries both blocked-reviewer and blocked-verifier pause-on-blocked exceptions (`2` matches) plus `mapper`/`designer` pause-and-rebrief guidance; `sub-lead` carries the blocked-verifier pause-and-relay (`asks: true`) exception (`1` match).

### 3. Guide `Source:` line audit (Spec §6)

- Ran `difflib.SequenceMatcher` audit from merge-base `bad3e2f00de8e5b7c5e3e3d1babefcb2f81c825f` across all 17 `docs/guide/*.md` files covering all 11 edited source files: 13 shifted/changed references updated, 0 stale `Source:` lines remaining, 181 `Source:` refs to edited files in range, and README anchor `#how-do-i-use-a-different-file-as-a-projects-repo-law` matches heading in `docs/guide/projects-and-tools.md`.

### 4. Test picker check (`node test-support/pick-tests.js --base bad3e2f00de8e5b7c5e3e3d1babefcb2f81c825f`)

Selected all suites (covered by the pre-push full run after verifiers pass).

## Known gaps / residual risks

- See `PLAN.md` Accepted Risks (6 rare-path items accepted during plan review rounds 3 and 5).
- Full-suite run (`bash test-support/full-run.sh`) will run after verification passes, per `AGENTS.md` `Test picker and full run`.

## Remediation rounds

(None yet.)
