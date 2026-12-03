---
slug: custom-repo-law
status: ready-for-review
created: 2026-12-02
---

# Custom repo law file per project

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

(None — all open questions are settled.)

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan mode is `thorough`. | User chose Thorough on the plan mode card. | user |
| 2 | Skip mockups for the Projects → Settings card. | The UI adds a single settings card matching the existing Verification default and PR checks wait cards in `viewer/pages/projects.html`. | defaulted |
| 3 | Accept only clean relative paths inside the repository (normalize `\` to `/`, strip leading `./`, reject absolute paths, `..`, `~`, control chars/newlines, trailing `/`); clearing the value restores the default `CONTRIBUTING.md` lookup. | Matches IDEA.md's non-goal of never loading files outside the checkout and keeps settings portable across machines. | defaulted |
| 4 | Changes to a project's repo law path apply to sessions started after saving. | Matches existing `Settings → Agent behavior` and `Verification default` behavior; prompts are composed at session start. | defaulted |
| 5 | Deliver configured repo law path(s) from the hub to the machine in the session-start payload, inject them alongside `repo-law.md` for the 7 repo-law roles (`lead`, `sub-lead`, `worker`, `mapper`, `designer`, `reviewer`, `verifier`), and reflect them in Settings prompt preview. | Keeps prompt composition centralized and keeps all 7 repo-law roles consistent. | defaulted |
| 6 | When a custom repo law file is configured, use only that path (no fallback to `CONTRIBUTING.md`); if the file is missing in the checkout, flag it as missing instead of silently skipping repo law. | Catches typos, renames, or missing rules files instead of silently disabling repo law or enforcing a different file. | user |
| 7 | Scope custom repo law paths per repository (keyed by normalized repo path, never `multi:<id>`), shared between standalone projects and multi-repo member repositories. A multi-repo project's Settings tab shows one input per member repository. | Different repos in a multi-repo project often use different rules files, and per-repo keying keeps standalone and multi-repo settings in sync automatically. | user |
| 8 | Supersedes #5 on transport mechanics: render the configured repo law line(s) inside `roleLayers()` in `viewer/app/settings.js` so they travel in the existing `role_layers` field of `POST /v1/sessions` and appear in `fullPrompt()` preview with no changes to `machine/service.js`. | Reuses the exact delivery path already used by thread verification level, keeps older machine services compatible, and guarantees `fullPrompt()` preview matches live session prompts. | defaulted |

## Spec

### 1. Settings store and path normalization (`viewer/app/settings.js`)

- Add `project_repo_law: {}` to `defaults()`. It maps normalized repository paths (never `multi:<id>` keys) to normalized relative file paths inside the repository (e.g. `AGENTS.md`, `docs/rules.md`).
- Add and export `normalizeRepoLawPath(raw)`:
  - If `raw === null || raw === undefined`, return `{ ok: true, value: null }`.
  - If `typeof raw !== 'string'`, return `{ ok: false, error: 'repo law path must be a string' }`.
  - Trim leading and trailing whitespace. If the result is `''`, return `{ ok: true, value: null }`.
  - Replace all `\` with `/`.
  - Strip repeated leading `./` segments (`while (s.startsWith('./')) s = s.slice(2)`).
  - Reject with `{ ok: false, error: 'invalid repo law path: must be a relative file path inside the repository' }` if any of these hold:
    - `s === ''`
    - `s.length > 260`
    - `/[\x00-\x1f\x7f]/.test(s)` (NUL, newlines, tabs, or other control characters)
    - `s.startsWith('/')` or `s.startsWith('~')` or `/^[A-Za-z]:/.test(s)`
    - `s.endsWith('/')`
    - `s.includes('//')`
    - any `/`-delimited segment is `.` or `..`
  - Otherwise return `{ ok: true, value: s }`.
- Add and export `projectRepoLawFor(settings, repoPath)`:
  - If `typeof repoPath !== 'string' || !repoPath` return `null`.
  - Normalize `key = normalizeProjectPath(repoPath)`.
  - If `!key || key.startsWith('multi:')` return `null`.
  - Return `Object.hasOwn(settings?.project_repo_law || {}, key) ? settings.project_repo_law[key] : null`.
- In `normalize(saved)`:
  - Normalize `saved.project_repo_law` into a plain object: ignore non-objects/arrays, skip keys that are empty or start with `multi:` (both raw and after `normalizeProjectPath`), normalize each value with `normalizeRepoLawPath(value)` and skip any entry where `!res.ok || res.value === null`. Prefer exact normalized keys over unnormalized duplicates (same precedence as `normalizeProjectMap(..., true)`). Use `Object.defineProperty` so prototype keys such as `__proto__` are safe.
- In `describe(hub)`:
  - Include `project_repo_law: settings.project_repo_law` in the returned settings object.
- Export `normalizeRepoLawPath` and `projectRepoLawFor` from `viewer/app/settings.js`.

### 2. Hub HTTP API (`viewer/app/routes.js`, `viewer/app/API.md`)

- Add `PUT /settings/project-repo-law` in `handleSettings()` (`viewer/app/routes.js`), matching the pattern of `PUT /settings/project-verification` and `PUT /settings/project-pr-ci-wait`:
  - Read `project = normalizeProjectPath(body?.project)` and `rawPath = body?.path`.
  - If `typeof project !== 'string' || !project || project.startsWith('multi:')`, throw `appError(400, 'invalid project path')`.
  - Validate `rawPath` via `settings.normalizeRepoLawPath(rawPath)`. If `!parsed.ok`, throw `appError(400, parsed.error)`.
  - Call `settings.update(hub, current => { ... })`:
    - If `parsed.value === null`, `delete current.project_repo_law[project]`.
    - Else `Object.defineProperty(current.project_repo_law, project, { value: parsed.value, writable: true, enumerable: true, configurable: true })`.
  - Return `200 { project, path: parsed.value, project_repo_law: value.project_repo_law }`.
- Update `viewer/app/API.md` to document `PUT /settings/project-repo-law` (request body, response shape, 400 errors, and clearing with `null`/`""`) and note `project_repo_law` in `GET /settings`.

### 3. Prompt delivery (`viewer/app/settings.js`, `viewer/app/sessions.js`)

- In `viewer/app/settings.js`:
  - In `roleLayers(settings, role, project, scout, provider, preview, extra)`:
    - When `ROLE_REPO_LAW.has(role)` and `!extra?.projectLead` and `!extra?.assistant` and `typeof project === 'string' && project && project !== 'all'`:
      - **Multi-repo** (`project.startsWith('multi:')` or `extra?.multiRepo`):
        - Resolve member repos from `extra?.multiRepo?.repos` when provided; otherwise find the matching group in `settings.multi_repo_projects` by `'multi:' + group.id === project` and use `group.repos`.
        - For each member `{ alias, path }`, look up `law = projectRepoLawFor(settings, path)`.
        - If at least one member has a configured `law`, append:
          ```text
          Configured repo law files for this multi-repo workspace (use only the configured file for each listed repository, no fallback to CONTRIBUTING.md; unlisted repositories use the default CONTRIBUTING.md lookup):
          - <alias>: <law>
          ```
      - **Single-repo**:
        - Look up `law = projectRepoLawFor(settings, project)`.
        - If non-null, append:
          ```text
          Configured repo law file for this repository: <law> (use only this file, no fallback to CONTRIBUTING.md).
          ```
    - When no custom repo law is configured for the repository (or for any member of a multi-repo workspace), append nothing (existing prompts remain byte-for-byte unchanged).
    - Excluded roles (`researcher`) and special threads (`extra.assistant`, `extra.projectLead`) never receive configured repo law lines.
  - In `assertFits(settings)`:
    - Include `Object.keys(settings.project_repo_law || {})` and `(settings.multi_repo_projects || []).map(g => 'multi:' + g.id)` in the `projects` set checked against the 12,000-character limit.
- In `viewer/app/sessions.js`:
  - At the `settingsStore.roleLayers(...)` call in `startSession()` (`viewer/app/sessions.js:403`), pass `assistant: Boolean(thread.assistant)` and `multiRepo: isMultiRepoThread(thread) ? thread.multi_repo : undefined` inside the `extra` object alongside `projectLead`, `levels`, and `verification`.
- Because `fullPrompt()` (`viewer/app/settings.js:292`) calls `roleLayers(settings, role, project, ...)`, Settings prompt preview automatically reflects configured repo law paths for both single-repo and multi-repo projects.

### 4. Protocol rules (`protocol/app/repo-law.md`)

- Update `protocol/app/repo-law.md` so the law-file resolution rule covers configured repo law paths:
  - If your starting instructions name a **configured repo law file** for a repository (either for the single repository or for a member alias in a multi-repo workspace), that path relative to the root of that checkout is the **only** law file for that repository. Do **not** fall back to `CONTRIBUTING.md`, `.github/CONTRIBUTING.md`, or `docs/CONTRIBUTING.md`.
  - If that configured file does not exist in the checkout (at the merge-base or working tree, as applicable for your role), **flag it as missing** instead of silently skipping repo law:
    - **Lead**: tell the user plainly (and post a `needs` or `question` card if planning or a fix cannot proceed without it) that the configured repo law file `<path>` was not found in the checkout so they can fix the path in Projects → Settings, add the file, or decide how to proceed.
    - **Sub-lead, worker, mapper, or designer**: report `blocked` (or message the lead for a sub-lead/worker) naming the missing configured repo law file `<path>`.
    - **Reviewer**: report `BLOCKED:` naming the missing configured repo law file `<path>`.
    - **Verifier**: report `VERDICT: BLOCKED` naming the missing configured repo law file `<path>`.
  - If no configured repo law file is named for a repository, keep the existing lookup order unchanged: first existing file among `CONTRIBUTING.md`, `.github/CONTRIBUTING.md`, `docs/CONTRIBUTING.md`; if none exists, repo law does nothing.
  - Steps-only verifier work (Check it yourself) still skips `repo-law.md` even when a custom repo law file is configured.

### 5. Projects Settings UI (`viewer/pages/projects.html`, `viewer/pages/projects.js`, `viewer/pages/views.css`)

- In `viewer/pages/projects.html`, inside `#panel-settings` right after the `PR checks wait` section and before `#project-tools`, add a `<section class="proj-verify" aria-labelledby="repo-law-heading">`:
  - Heading `<h2 id="repo-law-heading">Repo law file</h2>`
  - Hint `<p class="proj-hint">Point agents at a specific rules file inside the repository (for example AGENTS.md). Leave blank for the default CONTRIBUTING.md lookup. Changes apply to new sessions.</p>`
  - Container `<div id="repo-law-box" class="box proj-verify-box"></div>`
  - Shared-across-machines hint `<p id="repo-law-shared" class="proj-hint" hidden></p>`
- In `viewer/pages/projects.js`:
  - Track `repoLaw = {}` from `/settings` (`next.project_repo_law || {}`) inside `loadSettings()`, guarded by `inFlightProjectWrites === 0 && writeGen === pollStartGen` just like `verification` and `prCiWait`.
  - Maintain per-repo-path save state (`repoLawSaves` map: `{ queue, ticket, pending, text, bad }`) and per-repo-path draft input state (`repoLawDrafts` map: `repoPath -> string`) so background `/settings` polls never overwrite unsaved text while the user is editing.
  - Clear drafts when switching selected project (`selection` changes), and clear a repo's draft once its save or reset succeeds.
  - Render `#repo-law-box` for the current selection:
    - **Single-repo project**: one row for `selection.path` with:
      - Text input (`type="text"`, `placeholder="Default: CONTRIBUTING.md"`, `aria-label="Repo law file path"`, disabled until `settings` loads), showing draft text if present else the saved path (or `''`).
      - **Save** button (submits the trimmed input value to `PUT /api/settings/project-repo-law`; pressing Enter in the input also saves).
      - **Reset** button (clears back to default by sending `path: null`; disabled when no custom path is saved and draft is empty, or while `!settings`).
      - Status `<span class="note" role="status">` showing `Saved` (or error message with `.bad` class).
      - `#repo-law-shared` shows `Shared with <machines> (same path).` when another machine has the same normalized path (same logic as `verify-shared`).
    - **Multi-repo project**: one row per member in `group.repos`, each showing:
      - Label with `repo.alias` (plus `(primary)` when `repo.alias === group.primary`) and the repo's normalized path in muted text.
      - The same text input (`aria-label="Repo law file path for <alias>"`), **Save**, **Reset**, and status `<span role="status">`, saving to `PUT /api/settings/project-repo-law` with `project: normPath(repo.path)`.
      - Note under the rows (in `#repo-law-shared`) stating that each repository's setting is shared with its standalone project settings.
  - Reuse existing `.box`, `.proj-verify`, `.proj-verify-row`, `.note`, `.note.bad`, and button styles in `viewer/pages/views.css`; add minimal responsive CSS rules in `viewer/pages/views.css` so the text input and Save/Reset buttons wrap cleanly at phone widths without overflowing.

### 6. User Guide (`docs/guide/projects-and-tools.md`, `docs/guide/README.md`)

- In `docs/guide/projects-and-tools.md`:
  - Update **What can I see on the Projects page?** to mention **Repo law file** alongside Tools, Verification default, and PR checks wait, and update its `Source:` line numbers to match the edited `viewer/pages/projects.html`.
  - Add **How do I use a different file as a project's repo law?** explaining:
    - Under **Projects → Settings → Repo law file**, enter a relative file path inside the repository (such as `AGENTS.md`) and save.
    - Clearing or resetting it returns to the default `CONTRIBUTING.md` lookup.
    - When a custom file is set, agents use only that file (no fallback to `CONTRIBUTING.md`) and flag it if it is missing; changes apply to new sessions.
    - Multi-repo projects configure each member repository individually, shared with that repository's standalone settings.
    - Include accurate `Source:` line references.
- In `docs/guide/README.md`, add `- [How do I use a different file as a project's repo law?](projects-and-tools.md#how-do-i-use-a-different-file-as-a-projects-repo-law)` under `## Projects and tools`.

### 7. Non-goals and boundaries

- No freeform project-instructions text box in Wheelchair's UI (role-specific instructions stay in Settings → Agent behavior).
- No loading repo law files from outside the repository checkout.
- No changes to `machine/service.js` or `machine/API.md` (configured paths ride in existing `role_layers`).
- No changes to which roles receive repo law (`researcher`, `assistant`, and `project-lead` stay excluded; steps-only checks still skip repo law).

### 8. Validation

- New Node test suite `viewer/test/app-repo-law.test.js` covering:
  - `normalizeRepoLawPath` valid normalizations and invalid path rejections.
  - `PUT /settings/project-repo-law` set, clear (`null` and `""`), 400 rejections (`multi:` key, invalid path, empty project), persistence across reload, and `GET /settings` output.
  - `roleLayers` and `fullPrompt` inclusion for all 7 repo-law roles, omission for `researcher` / `assistant` / `project-lead` / unset repos, and multi-repo per-member rendering (both `extra.multiRepo` and `settings.multi_repo_projects` fallback).
  - `assertFits` accounting for `project_repo_law`.
- New Playwright browser spec `viewer/test/app-repo-law.spec.js` covering:
  - Single-repo: loading saved value, saving a new path, draft preservation across background polls, resetting to default, and displaying hub validation errors.
  - Multi-repo: per-member rows, saving a member's repo law path under its repo path, and seeing that saved path when opening the member standalone.
- Targeted validation commands:
  ```bash
  node --test viewer/test/app-repo-law.test.js
  node --test viewer/test/app-pr-ci-wait.test.js
  node --test viewer/test/app-lessons.test.js
  npm --prefix viewer run test:browser -- viewer/test/app-repo-law.spec.js
  ```

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-02

**Lanes:** pending

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log
