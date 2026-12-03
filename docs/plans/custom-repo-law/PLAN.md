---
slug: custom-repo-law
status: done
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
| 4 | Superseded by #10: changes to a project's repo law path apply to new sessions and notify live `lead` and `sub-lead` sessions on affected active threads. | Keeps running threads aligned when a user updates or fixes a repo law path in Settings. | defaulted |
| 5 | Deliver configured repo law path(s) from the hub to the machine in the session-start payload, inject them alongside `repo-law.md` for the 7 repo-law roles (`lead`, `sub-lead`, `worker`, `mapper`, `designer`, `reviewer`, `verifier`), and reflect them in Settings prompt preview. | Keeps prompt composition centralized and keeps all 7 repo-law roles consistent. | defaulted |
| 6 | When a custom repo law file is configured, use only that path (no fallback to `CONTRIBUTING.md`); if the file is missing in the checkout, flag it as missing instead of silently skipping repo law. | Catches typos, renames, or missing rules files instead of silently disabling repo law or enforcing a different file. | user |
| 7 | Scope custom repo law paths per repository (keyed by normalized repo path, never `multi:<id>`), shared between standalone projects and multi-repo member repositories. A multi-repo project's Settings tab shows one input per member repository. | Different repos in a multi-repo project often use different rules files, and per-repo keying keeps standalone and multi-repo settings in sync automatically. | user |
| 8 | Supersedes #5 on transport mechanics: render the configured repo law line(s) inside `roleLayers()` in `viewer/app/settings.js` so they travel in the existing `role_layers` field of `POST /v1/sessions` and appear in `fullPrompt()` preview with no changes to `machine/service.js`. | Reuses the exact delivery path already used by thread verification level, keeps older machine services compatible, and guarantees `fullPrompt()` preview matches live session prompts. | defaulted |
| 9 | Update `protocol/app/realism.md:16` from `CONTRIBUTING.md` to `repo law`, enforce symlink containment in `protocol/app/repo-law.md`, anchor existence/contents at merge-base with named-creation exception, and require leads to pause (not auto-retry) on missing/rejected repo-law `BLOCKED:` reports. | Resolves Round 1 intent and mechanics findings cleanly. | review-round-1 |
| 10 | Have `PUT /settings/project-repo-law` send a `[wc:from app]` change notice to live `lead` and `sub-lead` sessions on affected active threads (matching `PUT /threads/:id/verification`), drop "restart the lead" wording, add `protocol/app/sub-lead.md` pause/relay rule, read merge-base blobs via git while checking on-disk containment for working-tree amendments, allow lead-authorized mapper/designer pass-through for named creation, and capture draft identity at Save/Reset press time. | Eliminates impossible "restart a running lead" instruction, prevents mid-thread law splits across lead/sub-lead/verifier, and closes queued-save and symlink edge cases from Round 2. | review-round-2 |
| 11 | Allow symlinks whose target resolves to a regular file inside the repository (e.g. `AGENTS.md` -> `CLAUDE.md`); reject only symlinks that escape the checkout, loop, or point to a non-regular file. | User confirmed on question card (`9d195009-69b8-4038-917f-eb6cf9cccc07`); matches common in-repo symlink conventions while upholding IDEA.md's non-goal of never reading outside the checkout. | user |

## Spec

```mermaid
flowchart TD
  A["User sets a repo law path in Projects -> Settings"] --> B{"Valid relative path inside repo?"}
  B -- no --> C["Show error and keep draft"]
  B -- yes --> D["Save per repository path"]
  D --> E["Notify active leads and sub-leads on matching threads"]
  D --> F["Include configured path in new session prompts"]
  E --> G["Agent resolves path at merge-base"]
  F --> G
  G --> H{"Regular file inside repo?"}
  H -- yes --> I["Follow as sole repo law (no CONTRIBUTING.md fallback)"]
  H -- no --> J["Flag missing or rejected file and pause"]
```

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
  - Call `settings.update(hub, current => { ... })`, recording `before = settings.projectRepoLawFor(current, project)` before mutating:
    - If `parsed.value === null`, `delete current.project_repo_law[project]`.
    - Else `Object.defineProperty(current.project_repo_law, project, { value: parsed.value, writable: true, enumerable: true, configurable: true })`.
  - If `before !== parsed.value`, notify live `lead` and `sub-lead` sessions on active (non-special, non-archived) threads referencing `project` (matching `PUT /threads/:id/verification`'s `[wc:from app]` delivery pattern in `viewer/app/routes.js:923-928`):
    - Find matching threads via `await hub.allThreads()`: either `normalizeProjectPath(t.project) === project`, or `multiRepo.isMultiRepoThread(t)` with a member in `t.multi_repo?.repos` where `normalizeProjectPath(r.path) === project`.
    - For each matching thread that has at least one live `lead` or `sub-lead` session, run inside `hub.withThread(t.id, async () => { ... })`, re-read `thread = await hub.thread(t.id)`, and build the notice:
      - Single-repo: `[wc:from app] Configured repo law file changed to ${parsed.value ? `${parsed.value} (use only this file, no fallback to CONTRIBUTING.md)` : 'default (CONTRIBUTING.md lookup)'}.`
      - Multi-repo (for each matching member `alias`): `[wc:from app] Configured repo law file for ${alias} (${project}) changed to ${parsed.value ? `${parsed.value} (use only this file, no fallback to CONTRIBUTING.md)` : 'default (CONTRIBUTING.md lookup)'}.`
    - Enqueue for each live `lead`/`sub-lead` session with `sessions.enqueue(hub, thread, session.name, notice, 'app', false, { save: false, deliver: false })`, `await hub.save(thread)`, and deliver via `sessions.deliver(hub, thread, session)` (catching per-session delivery failures so a dead/unreachable session never breaks the `200` save response).
  - Return `200 { project, path: parsed.value, project_repo_law: value.project_repo_law }`.
- Update `viewer/app/API.md` to document `PUT /settings/project-repo-law` (request body, response shape, 400 errors, clearing with `null`/`""`, and live thread notification) and note `project_repo_law` in `GET /settings`.

### 3. Prompt delivery (`viewer/app/settings.js`, `viewer/app/sessions.js`)

- In `viewer/app/settings.js`:
  - In `roleLayers(settings, role, project, scout, provider, preview, extra)`:
    - When `ROLE_REPO_LAW.has(role)` and `!extra?.projectLead` and `!extra?.assistant` and `typeof project === 'string' && project && project !== 'all'`:
      - **Multi-repo** (`project.startsWith('multi:')` or `extra?.multiRepo`):
        - Resolve member repos from `extra?.multiRepo?.repos` when provided (live sessions in an existing multi-repo thread use the thread's saved member snapshot); otherwise find the matching group in `settings.multi_repo_projects` by `'multi:' + group.id === project` and use `group.repos` (`fullPrompt()` preview reflects the current project definition).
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
- Because `fullPrompt()` (`viewer/app/settings.js:292`) calls `roleLayers(settings, role, project, ...)`, Settings prompt preview automatically reflects configured repo law paths for both single-repo and multi-repo projects (against the current project definition).
- **In-flight setting changes:** New sessions receive the current setting in `role_layers` at start. When `PUT /settings/project-repo-law` changes a repository's effective path, it queues and delivers a `[wc:from app]` notice to every live `lead` and `sub-lead` session on active threads referencing that repository (delivered at the next turn boundary, matching `PUT /threads/:id/verification`) so running threads stay aligned without restarting.

### 4. Protocol rules (`protocol/app/repo-law.md`, `protocol/app/realism.md`, `protocol/app/lead.md`, `protocol/app/sub-lead.md`)

- Update `protocol/app/repo-law.md`:
  - **Configured law file:** If your starting instructions (or a later `[wc:from app]` repo-law change notice) name a **configured repo law file** for a repository (either for the single repository or for a member alias in a multi-repo workspace), that path relative to the root of that checkout is the **only** law file for that repository. Do **not** fall back to `CONTRIBUTING.md`, `.github/CONTRIBUTING.md`, or `docs/CONTRIBUTING.md`.
  - **Governing revision and named creation:** Existence and base contents are determined at the **merge-base** (the same merge-base already governing repo law; during initial planning or small-fix start before commits exist, HEAD is the merge-base). Named amendments in the plan's Spec or the user's small-fix request apply on top of the merge-base law — including creating the configured repo law file when it is missing at the merge-base (a named amendment to the configured path also covers the edit landing on its resolved in-repo symlink target). For planned work before the Spec exists, once the user explicitly agrees to create the missing configured repo law file in this thread, the lead passes that explicit authorization in the **mapper's** and **designer's** briefs (and records it in `IDEA.md` / `PLAN.md`), so neither pre-Spec role blocks before planning. Once the Spec or small-fix request names that creation, downstream roles (sub-lead, worker, reviewer, verifier) do not block on its absence at the merge-base and treat that named creation as the amendment. Conversely, keeping `protocol/app/repo-law.md`'s existing rule-change vs upkeep distinction: if the configured file exists at the merge-base and a branch adds, loosens, or removes a rule in the resolved law file — or deletes or retargets the file or any symlink in its resolution chain — without a named Spec/request edit, the merge-base law still governs and the unapproved change is a repo-law violation (routine upkeep still follows the file's own rules).
  - **Symlink containment:**
    - For the **governing merge-base file**: resolve the configured path **one path component at a time** in the merge-base tree (resolving each symlink component before applying any following `..` segment, with a cycle/hop limit) using literal path matching and unquoted output (for example `git -c core.quotePath=false --literal-pathspecs ls-tree -z <merge-base> -- <component-path>`). If a component is a symlink (`120000`), read its target from the merge-base blob and continue resolving within the merge-base tree: allow valid in-repo symlinks (such as `AGENTS.md` -> `CLAUDE.md` or a symlinked parent directory inside the repo) whose final resolved target is a regular file blob (`100644`/`100755`) inside the repository, and reject any symlink whose target escapes the checkout root, loops, is missing, or is not a regular file. Once resolved to `<resolved-path>`, read its contents via `git show <merge-base>:<resolved-path>`. Reading from the merge-base ensures a branch that deletes the file or replaces it with a directory or escaping symlink cannot reject or mask the governing merge-base law.
    - For an **authorized on-disk amendment or named creation** in the working tree: verify that the target and every parent directory resolve via `realpath` inside the checkout root and that the target is a regular file (valid in-repo symlinks resolving inside the checkout are allowed). If the configured path (at the merge-base or in an authorized working-tree edit) escapes the checkout root, loops, or is not a regular file, refuse to read it and flag it the same way as a missing configured repo law file, naming the path and stating that it resolves outside the checkout (or is not a regular file).
  - **Missing or rejected configured file:** If a configured repo law file is missing at the governing revision (and not authorized for creation) or fails containment:
    - **Lead**: do not silently skip repo law. Tell the user plainly and post a `needs` card (or `question` card if a choice is needed) naming the repository and configured path, so they can fix the path in **Projects → Settings** (which notifies this thread automatically), or — when the file is missing — ask to create it in this thread.
    - **Sub-lead, worker, mapper, or designer**: report `blocked` (or message the lead for a sub-lead/worker) naming the repository and configured repo law path and whether it is missing or resolves outside the checkout.
    - **Reviewer**: report `BLOCKED:` naming the repository and configured repo law path and whether it is missing or resolves outside the checkout.
    - **Verifier**: report `VERDICT: BLOCKED` naming the repository and configured repo law path and whether it is missing or resolves outside the checkout.
  - **In-flight setting change and pause-on-blocked:**
    - When a running **lead** receives a `[wc:from app] Configured repo law file ... changed to ...` notice, it adopts the updated setting immediately for that repository: if the new file is missing or rejected (and not an authorized creation), post a `needs` card and wait; if it exists and planning/Spec or build work already ran under a different law file, re-check the Spec or built work against the new law file (and reconcile any conflicts before approving, advancing, or finishing).
    - When a running **sub-lead** receives a `[wc:from app] Configured repo law file ... changed to ...` notice, it adopts the updated setting for that repository, relays the change to the lead if a build or verification is already in flight so prior judgments can be reconciled, and pauses if the new file is missing or rejected.
    - When a **lead** receives a `BLOCKED:` / `VERDICT: BLOCKED` report, a `blocked` result from a `mapper` or `designer`, or a sub-lead relay that a repository's configured repo law file is missing or rejected, the lead does **not** auto-restart the blocked role in a loop; instead it posts a `needs` card (or `question` card) naming the repository and path and waits for the user to fix the setting (the `[wc:from app]` notice will wake the thread) or — when the file is missing at the merge-base — authorize creating it. Once resolved, the lead rebriefs and restarts the blocked `mapper` or `designer` (carrying any creation authorization in the brief) or resumes review/verification.
    - When a **sub-lead** receives a `VERDICT: BLOCKED` report from a verifier (or a blocked report from a worker) naming a missing or rejected configured repo law file, it does **not** auto-start a fresh verifier; it relays the repository and path to the lead (`message` with `asks: true`) and pauses retries until the lead tells it to resume. (If a `mapper`, `designer`, or `sub-lead` dies while a missing/rejected-law `needs` card is open, the lead waits until that `needs` card is resolved before starting a replacement.)
  - **Default lookup unchanged:** When no configured repo law file is named for a repository, keep the existing lookup order unchanged: first existing file among `CONTRIBUTING.md`, `.github/CONTRIBUTING.md`, `docs/CONTRIBUTING.md`; if none exists, repo law does nothing.
  - **Steps-only exemption unchanged:** Steps-only verifier work (Check it yourself) still skips `repo-law.md` even when a custom repo law file is configured.
- Update `protocol/app/realism.md:16` and `viewer/test/protocol-rules.test.js:87`:
  - Change `breaking the project's CONTRIBUTING.md in this change` to `breaking the project's repo law in this change` in `protocol/app/realism.md:16`.
  - Update the corresponding assertion in `viewer/test/protocol-rules.test.js:87` from `always.includes('CONTRIBUTING.md')` to `always.includes('repo law')`.
- Update `protocol/app/lead.md`:
  - At the blocked-reviewer rule (`protocol/app/lead.md:489`) and blocked-verifier rule (`protocol/app/lead.md:1129`), add a brief parenthetical exception pointing to `repo-law.md` ("except a missing or rejected configured repo law file: do not auto-restart; surface it in a `needs` card per `repo-law.md`").
- Update `protocol/app/sub-lead.md`:
  - At the blocked-verifier rule (`protocol/app/sub-lead.md:317-318`), add a brief parenthetical exception pointing to `repo-law.md` ("except a missing or rejected configured repo law file: do not start a fresh verifier; relay the repository and path to the lead with `asks: true` and pause retries until the lead tells you to resume").

### 5. Projects Settings UI (`viewer/pages/projects.html`, `viewer/pages/projects.js`, `viewer/pages/views.css`)

- In `viewer/pages/projects.html`, inside `#panel-settings` right after the `PR checks wait` section and before `#project-tools`, add a `<section class="proj-verify" aria-labelledby="repo-law-heading">`:
  - Heading `<h2 id="repo-law-heading">Repo law file</h2>`
  - Hint `<p class="proj-hint">Point agents at a specific rules file inside the repository (for example AGENTS.md). Leave blank for the default CONTRIBUTING.md lookup. Changes apply to new sessions and notify active threads automatically.</p>`
  - Container `<div id="repo-law-box" class="box proj-verify-box"></div>`
  - Shared-across-machines hint `<p id="repo-law-shared" class="proj-hint" hidden></p>`
- In `viewer/pages/projects.js`:
  - Track `repoLaw = {}` from `/settings` (`next.project_repo_law || {}`) inside `loadSettings()`, guarded by `inFlightProjectWrites === 0 && writeGen === pollStartGen` just like `verification` and `prCiWait`.
  - Maintain per-repo-path save state (`repoLawSaves` map: `{ queue, ticket, pending, text, bad }`), a monotonically increasing `repoLawDraftSeq` counter (never reset across project switches), and per-repo-path draft state (`repoLawDrafts` map: `repoPath -> { value, id }`, where every input edit assigns a fresh `id = ++repoLawDraftSeq`) so background `/settings` polls never overwrite unsaved text while the user is editing.
  - Clear drafts when switching selected project (`selection` changes). At the moment the user clicks **Save** or **Reset** (or presses Enter), capture both the submitted `value` and `submittedDraftId = repoLawDrafts.get(key)?.id ?? null` before enqueueing the request. On a successful Save or Reset response, clear the repo's draft **only if** `ticket === save.ticket` and `(repoLawDrafts.get(key)?.id ?? null) === submittedDraftId` (so even if Save B queues behind Save A and the user types C before B dispatches, neither A nor B erases C).
  - Render `#repo-law-box` for the current selection:
    - **Single-repo project**: one row for `selection.path` with:
      - Text input (`type="text"`, `placeholder="Default: CONTRIBUTING.md"`, `aria-label="Repo law file path"`, disabled until `settings` loads), showing draft `value` if present else the saved path (or `''`).
      - **Save** button (submits the trimmed input value to `PUT /api/settings/project-repo-law`; pressing Enter in the input also saves).
      - **Reset** button (clears back to default by sending `path: null`; disabled when no custom path is saved and draft is empty, or while `!settings`).
      - Status `<span class="note" role="status">` showing `Saved` (or error message with `.bad` class).
      - `#repo-law-shared` shows `Shared with <machines> (same path).` when another machine has the same normalized path (same logic as `verify-shared`).
    - **Multi-repo project**: one row per member in `group.repos`, each showing:
      - Label with `repo.alias` (plus `(primary)` when `repo.alias === group.primary`) and the repo's normalized path in muted text.
      - The same text input (`aria-label="Repo law file path for <alias>"`), **Save**, **Reset**, and status `<span role="status">`, saving to `PUT /api/settings/project-repo-law` with `project: normPath(repo.path)`.
      - Note in `#repo-law-shared`: `Each repository's setting is shared with its standalone project settings.`
  - Reuse existing `.box`, `.proj-verify`, `.proj-verify-row`, `.note`, `.note.bad`, and button styles in `viewer/pages/views.css`; add minimal responsive CSS rules in `viewer/pages/views.css` so the text input and Save/Reset buttons wrap cleanly at phone widths without overflowing.

### 6. User Guide (`docs/guide/`)

- In `docs/guide/projects-and-tools.md`:
  - Update **What can I see on the Projects page?** to mention **Repo law file** alongside Tools, Verification default, and PR checks wait, and update its `Source:` line numbers to match the edited `viewer/pages/projects.html`.
  - Add **How do I use a different file as a project's repo law?** explaining:
    - Under **Projects → Settings → Repo law file**, enter a relative file path inside the repository (such as `AGENTS.md`) and save.
    - Clearing or resetting it returns to the default `CONTRIBUTING.md` lookup.
    - When a custom file is set, agents use only that file (no fallback to `CONTRIBUTING.md`) and flag it if it is missing; changes apply to new sessions and notify active threads automatically.
    - Multi-repo projects configure each member repository individually, shared with that repository's standalone settings.
    - Include accurate `Source:` line references.
- In `docs/guide/README.md`, add `- [How do I use a different file as a project's repo law?](projects-and-tools.md#how-do-i-use-a-different-file-as-a-projects-repo-law)` under `## Projects and tools`.
- Audit and update any `Source:` line references across all `docs/guide/*.md` files pointing to **any** file edited by this change (`viewer/app/{settings,sessions,routes}.js`, `viewer/pages/{projects.html,projects.js,views.css}`, and `protocol/app/{repo-law,realism,lead,sub-lead}.md`) (`CONTRIBUTING.md:43`).

### 7. Non-goals and boundaries

- No freeform project-instructions text box in Wheelchair's UI (role-specific instructions stay in Settings → Agent behavior).
- No loading repo law files from outside the repository checkout (lexically or via symlinks).
- No changes to `machine/service.js` or `machine/API.md` (configured paths ride in existing `role_layers`).
- No changes to which roles receive repo law (`researcher`, `assistant`, and `project-lead` stay excluded; steps-only checks still skip repo law).

### 8. Validation

- New Node test suite `viewer/test/app-repo-law.test.js` covering:
  - `normalizeRepoLawPath` valid normalizations and invalid path rejections.
  - `PUT /settings/project-repo-law` set, clear (`null` and `""`), 400 rejections (`multi:` key, invalid path, empty project), persistence across reload, `GET /settings` output, and `[wc:from app]` notification delivery to live `lead` and `sub-lead` sessions on affected active single-repo and multi-repo threads (skipping archived, special, unrelated threads, and no-op saves).
  - `roleLayers` and `fullPrompt` inclusion for all 7 repo-law roles, omission for `researcher` / `assistant` / `project-lead` / unset repos, and multi-repo per-member rendering (both `extra.multiRepo` snapshot and `settings.multi_repo_projects` current-definition preview when a group has been edited).
  - Hub `startSession` integration test (with a fake machine handler) verifying the outgoing `role_layers` payload sent to `/v1/sessions` for a single-repo thread and a multi-repo thread whose saved `thread.multi_repo` differs from the current group definition.
  - `assertFits` accounting for `project_repo_law`.
- New Playwright browser spec `viewer/test/app-repo-law.spec.js` covering:
  - Single-repo: loading saved value, saving a new path, draft preservation across background polls, draft preservation when Save B queues behind delayed Save A and the user types C before B dispatches, resetting to default, and displaying hub validation errors.
  - Multi-repo: per-member rows, saving a member's repo law path under its repo path, and seeing that saved path when opening the member standalone.
- Protocol review check (`CONTRIBUTING.md:97-99`): inspect the **machine-composed prompt** (via `machine/service.js`'s prompt composer combining `protocol/app/{repo-law,realism,lead,sub-lead}.md` with `role_layers`, not `fullPrompt()`'s placeholders) for the 7 repo-law roles with and without a configured path, and confirm that missing/rejected repo-law blocks route to and pause the responsible role (`lead` for review, small-fix verification, and `mapper`/`designer` pause-and-rebrief; `sub-lead` → `lead` for planned-build verification).
- Targeted validation commands (and run `node test-support/pick-tests.js --base <merge-base>` to confirm no other targeted suite was missed):
  ```bash
  node --test viewer/test/app-repo-law.test.js
  node --test viewer/test/protocol-rules.test.js
  node --test viewer/test/app-pr-ci-wait.test.js
  node --test viewer/test/app-lessons.test.js
  node --test machine/test/name-guard.test.js
  npm --prefix viewer run test:browser -- viewer/test/app-repo-law.spec.js
  ```

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| Setting changes while a thread's lead is stopped: restarted lead gets the new path in `role_layers` without a change notice. | Rare path (requires editing repo law while a thread's lead is dead/stopped); the restarted lead still enforces the new file on all subsequent steps. | 3 |
| Turn-boundary delivery timing: a busy lead or sub-lead finishes its current turn before seeing a `[wc:from app]` repo-law change notice. | Rare path (matches `PUT /threads/:id/verification`'s existing `enqueue` + `deliver` turn-boundary delivery; in normal use, fixing a missing path happens while the lead is paused on a `needs` card). | 3 |
| Crash or thread-save failure between writing `settings.json` and saving queued per-thread notices. | Rare path on a single-user local hub; adding two-phase outbox persistence would over-engineer a local settings save. | 3 |
| Sub-lead dying during the pause waiting for a missing-law `needs` card to resolve. | Rare path; mitigated in Spec §4 by having the lead wait until the open missing-law `needs` card is resolved before starting a replacement sub-lead. | 3 |
| Mapper/designer dying or lead restarting while an open missing/rejected-law `needs` card is waiting on the user. | Rare path; mitigated in Spec §4 by having the lead wait until the open `needs` card is resolved before replacing a dead mapper, designer, or sub-lead. | 5 |
| Removing an ordinary directory traversed before `..` in a symlink target (e.g. `docs/../RULES.md`) without changing the symlink or `RULES.md`. | Rare path; merge-base law still governs and standard symlink-chain diff checks cover normal in-repo symlinks. | 5 |
| Overlapping concurrent `PUT /settings/project-repo-law` requests for the same repo from separate clients racing on notice delivery order. | Rare path; the Projects UI queues saves sequentially per repository, so overlapping requests only occur if two separate clients save different paths simultaneously. | lead-check |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-02

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Spec §4 tells lead to send user to fix path in Settings, but running lead keeps old `role_layers` from start while new sessions get the new path. | upheld | Updated Spec §3 and §4: missing-file card explicitly tells user to restart the lead after fixing the path in Projects → Settings so all sessions use the same law file. |
| intent | minor | `protocol/app/realism.md:16` still names `CONTRIBUTING.md` on the always-fixed list. | upheld | Added `protocol/app/realism.md:16` update in Spec §4 ("breaking the project's repo law in this change"). |
| intent | minor | Missing-file rule blocks creating a configured repo law file when the file does not yet exist at merge-base. | upheld | Added named-creation exception in Spec §4: when the Spec or small-fix request explicitly creates the configured file, downstream roles treat it as an amendment instead of blocking. |
| intent | minor | §8 omits rendered protocol output review (`CONTRIBUTING.md:97-99`) and `pick-tests.js` check. | upheld | Added rendered prompt review and `pick-tests.js` check to Spec §8. |
| mechanics | blocking | Path checks only verify lexical containment; a symlink inside the repo can escape the checkout. | upheld | Added symlink containment check in Spec §4 (`protocol/app/repo-law.md`): verify merge-base blob mode / `realpath` stays inside checkout root; reject and flag escapes like missing files. |
| mechanics | blocking | Missing-file rule is ambiguous between working tree and merge-base when a branch adds/removes/replaces the file. | upheld | Anchored existence and base contents explicitly at merge-base in Spec §4, with named amendments (including creation) on top and unapproved edits/deletions treated as repo-law violations. |
| mechanics | major | Blocked reviewer (`BLOCKED:`) on missing configured file conflicts with `lead.md:489` auto-restart loop. | upheld | Added explicit pause/recovery rule in Spec §4 (`repo-law.md` and `lead.md`): do not auto-restart; post a `needs` card naming repo and path and wait for user. |
| mechanics | major | Clearing draft on Save/Reset response can erase newer text typed while request was in flight. | upheld | Updated Spec §5 to tie draft clearing to both `ticket === save.ticket` and `draftVersion === submittedVersion`, and added delayed-response Playwright test in Spec §8. |
| mechanics | major | Settings change between planning and verification can split one work cycle across two law files. | upheld | Defined in-flight setting behavior in Spec §3 and §4: changes apply to sessions started after saving; changing mid-thread requires restarting the lead (or a new thread), and a detected mismatch pauses with a `needs` card. |
| mechanics | minor | `fullPrompt()` preview uses current group while live sessions use thread's saved member snapshot. | upheld | Clarified both behaviors in Spec §3 and added both test cases in Spec §8. |
| mechanics | minor | Validation tests helpers in isolation without starting a session through hub `startSession()`. | upheld | Added hub `startSession()` integration test checking outgoing `role_layers` for single-repo and multi-repo threads in Spec §8. |
| mechanics | minor | Guide `Source:` line audit limited to `projects-and-tools.md` instead of all affected `docs/guide/*.md`. | upheld | Expanded Spec §6 to audit and update all shifted `Source:` references across `docs/guide/*.md`. |
| mechanics | minor | Validation omits `node --test machine/test/name-guard.test.js`. | upheld | Added `node --test machine/test/name-guard.test.js` to Spec §8 targeted commands. |

### Round 2 — 2026-12-02

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 1:**
- Spec §3 & §4: clarified in-flight setting changes (new sessions only; restart lead after fixing/changing a path mid-thread) and preview vs live-thread multi-repo member resolution.
- Spec §4: added symlink containment check (`protocol/app/repo-law.md`), merge-base existence/contents rule with named-creation exception, pause-and-surface rule on missing/rejected repo-law `BLOCKED:` reports (`repo-law.md` and `lead.md`), and `protocol/app/realism.md:16` wording update.
- Spec §5: tied draft clearing to `ticket === save.ticket` and `draftVersion === submittedVersion` so in-flight typing is never erased.
- Spec §6: expanded `Source:` line audit to all `docs/guide/*.md` files.
- Spec §8: added hub `startSession()` outgoing `role_layers` test, delayed-response draft-preservation browser test, rendered protocol prompt check, `pick-tests.js`, and `machine/test/name-guard.test.js`.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | "Restart lead" button only appears when the lead has stopped (`viewer/pages/thread.js:1067-1074`); telling users to restart a running lead is impossible. | upheld | Replaced "restart the lead" with `[wc:from app]` change notices sent by `PUT /settings/project-repo-law` to live `lead` and `sub-lead` sessions on affected active threads (matching `PUT /threads/:id/verification`), and updated Spec §2, §3, §4, §6, §8. |
| intent | minor | Spec §4's "or discovers" clause for mid-thread path changes never triggers because roles only see their startup path. | upheld | Replaced with explicit handling of the `[wc:from app]` repo-law change notice in Spec §4. |
| mechanics | blocking | Named-creation exception starts too late for planned work because the mapper runs before the Spec exists. | upheld | Updated Spec §4 so the lead passes explicit user authorization to create the missing law file in the mapper's brief (and records it in `IDEA.md`/`PLAN.md`). |
| mechanics | blocking | On-disk `realpath` containment check can reject a valid merge-base law file if the branch deletes or replaces it with a directory or escaping symlink. | upheld | Split containment check in Spec §4: verify/read merge-base law via `git ls-tree` + `git show <merge-base>:<path>`, and check on-disk `realpath` containment separately for authorized working-tree amendments/creations. |
| mechanics | major | Saving a different valid law file mid-thread can split live `lead`/`sub-lead` from newly started reviewers/verifiers. | upheld | Solved by the `[wc:from app]` change notice from `PUT /settings/project-repo-law` to live `lead` and `sub-lead` sessions plus reconciliation rules in Spec §4. |
| mechanics | major | Pause-on-blocked exception misses planned-build verification where `VERDICT: BLOCKED` routes to `sub-lead` (`protocol/app/sub-lead.md:317-318`). | upheld | Added `protocol/app/sub-lead.md` update in Spec §4: sub-lead pauses retries and relays repo/path to the lead with `asks: true`. |
| mechanics | major | Capturing draft version at dispatch time can erase text typed between queueing Save B and dispatching B. | upheld | Updated Spec §5 to capture `{ value, submittedDraftId }` (monotonic `repoLawDraftSeq` across project switches) when Save/Reset is pressed, and updated Spec §8 browser test. |
| mechanics | minor | Guide `Source:` audit omitted `viewer/app/routes.js` and `protocol/app/*.md`. | upheld | Expanded Spec §6 to audit `Source:` references for every file edited by this change across all `docs/guide/*.md`. |
| mechanics | minor | `fullPrompt()` uses placeholders and cannot serve as the rendered protocol review (`CONTRIBUTING.md:97-99`). | upheld | Updated Spec §8 to require inspecting the machine-composed prompt (`machine/service.js`) and checking blocked-report routing to the pausing role. |

### Round 3 — 2026-12-02

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 2:**
- Spec §2, §3, §4, §6, §8: `PUT /settings/project-repo-law` sends `[wc:from app]` change notices to live `lead` and `sub-lead` sessions on affected active threads (removing all "restart the lead" wording), with lead/sub-lead reconciliation rules and unit tests.
- Spec §4: added mapper brief pass-through for user-authorized named creation before planning, split merge-base (`git ls-tree`/`git show`) vs working-tree (`realpath`) containment checks, and added `protocol/app/sub-lead.md` pause-and-relay rule for blocked verifiers/workers.
- Spec §5 & §8: capture `{ value, submittedDraftId }` using a monotonic `repoLawDraftSeq` at Save/Reset press time and test queued Save A + Save B + typing C.
- Spec §6 & §8: broadened guide `Source:` audit to every edited file (`routes.js`, `protocol/app/*.md`, etc.) and required machine-composed prompt inspection in §8.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Merge-base containment rule rejects valid in-repo symlinks (`120000`) such as `AGENTS.md` -> `CLAUDE.md`, violating IDEA.md's non-goal scope. | upheld | Updated Spec §4 to resolve in-repo symlinks within the merge-base tree (with a hop limit) and reject only targets that escape the checkout, loop, or are not regular files. |
| intent | minor | Settings card hint and Decision Log #4 still say changes apply only to new sessions. | upheld | Updated Decision Log #4 and Spec §5 hint to match §6 ("apply to new sessions and notify active threads automatically"). |
| intent | minor | Rare path: setting changes while lead is stopped sends no change notice to the restarted lead. | accepted-risk | Recorded in Accepted Risks (rare path; restarted lead still gets the new path in `role_layers`). |
| mechanics | blocking | Pre-Spec named-creation authorization only reaches mapper, not designer (which also runs before Spec is settled). | upheld | Extended Spec §4 pre-Spec brief pass-through to both `mapper` and `designer`. |
| mechanics | major | `deliver()` waits for a turn boundary, so a busy lead or sub-lead could finish its current turn before seeing the notice. | downgraded (rare path) | Softened "immediately" to "at the next turn boundary" in Spec §3 (matching `PUT /threads/:id/verification`) and recorded in Accepted Risks. |
| mechanics | major | Setting becomes durable before per-thread notices do; hub crash or thread-save failure mid-fan-out could leave a live session unnotified. | downgraded (rare path) | Recorded in Accepted Risks (crash-mid-fanout on single-user local hub). |
| mechanics | major | Sub-lead pause rule has no restart state if the sub-lead dies while paused on a missing-law `VERDICT: BLOCKED`. | downgraded (rare path) | Added one-line mitigation in Spec §4 (lead waits to restart a dead sub-lead until any open missing-law `needs` card is resolved) and recorded in Accepted Risks. |
| mechanics | minor | `git ls-tree` without `--literal-pathspecs` can interpret Git pathspec magic in accepted filenames. | upheld | Required literal path matching (`git --literal-pathspecs ls-tree`) and exact returned path check in Spec §4. |
| mechanics | minor | Guide `Source:` audit omitted `viewer/pages/views.css`. | upheld | Added `viewer/pages/views.css` to Spec §6's audit list. |

### Round 4 — 2026-12-02

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 3:**
- Decision Log #4 marked superseded by #10; Decision Log #11 records user confirmation to allow in-repo symlinks.
- Spec §3: softened "immediately" to "at the next turn boundary" for `[wc:from app]` change notices.
- Spec §4: allow in-repo symlinks at the merge-base (with hop limit and literal path matching `git --literal-pathspecs ls-tree`), extend pre-Spec named-creation brief pass-through to `designer` as well as `mapper`, and note that the lead waits to restart a dead sub-lead until any open missing-law `needs` card is resolved.
- Spec §5: updated Settings card hint to mention active thread notifications.
- Spec §6: added `viewer/pages/views.css` to the `Source:` audit list.
- Accepted Risks: recorded 4 rare-path items from Round 3.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Rare path: `git ls-tree` on `dir/AGENTS.md` finds no entry when `dir` is a symlink; resolution must walk one component at a time. | upheld | Updated Spec §4 to resolve paths component by component before applying `..`. |
| mechanics | blocking | `protocol/app/realism.md:16` wording change breaks existing assertion in `viewer/test/protocol-rules.test.js:87`. | upheld | Added `viewer/test/protocol-rules.test.js:87` update to Spec §4 and added `node --test viewer/test/protocol-rules.test.js` to Spec §8. |
| mechanics | major | Merge-base symlink resolution must walk component by component before applying `..` and use `-z` / `core.quotePath=false` for unquoted path comparisons. | upheld | Updated Spec §4 symlink containment rule with component-by-component resolution and `git -c core.quotePath=false --literal-pathspecs ls-tree -z`. |
| mechanics | major | Amendment/diff check covers configured path but leaves edits to the resolved symlink target (e.g. `CLAUDE.md` via `AGENTS.md`) implicit. | upheld | Clarified in Spec §4 that the diff/amendment check covers both the resolved law file and every symlink in its resolution chain. |
| mechanics | major | Lead recovery rule covers reviewers, verifiers, and sub-lead relays, but not a `blocked` result from `mapper` or `designer`. | upheld | Extended Spec §4 lead recovery rule to cover `blocked` results from `mapper` and `designer` (rebrief and restart once setting is fixed or creation is authorized). |

### Round 5 — 2026-12-02

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 4:**
- Spec §4 & §8: added `viewer/test/protocol-rules.test.js:87` update and test command for the `realism.md:16` wording change.
- Spec §4: specified component-by-component merge-base symlink resolution with `git -c core.quotePath=false --literal-pathspecs ls-tree -z`, clarified that diff/amendment checks cover the resolved law file and every symlink in its chain, and extended lead recovery to `blocked` `mapper`/`designer` results.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Spec §4 wording forbade any unnamed edit to the resolved law file, stricter than `protocol/app/repo-law.md:30-32` which allows routine upkeep. | upheld | Restored `repo-law.md:30-32`'s rule-change vs upkeep distinction in Spec §4 (forbidding unnamed rule changes and symlink deletion/retargeting while keeping routine upkeep). |
| intent | minor | Rare path: clarify that a named amendment to a symlinked configured path covers the edit landing on its resolved target. | upheld | Added parenthetical clarification in Spec §4. |
| mechanics | major | Creation option was offered for both missing and rejected files, but creation exception only covers absence at merge-base. | upheld | Scoped the "ask to create it in this thread" option in Spec §4 strictly to missing files (rejected targets require fixing the path in Settings). |
| mechanics | major | Restart rules for dead mapper/designer or restarted lead do not explicitly carry an unresolved repo-law block. | downgraded (rare path) | Generalized Spec §4's wait-until-resolved parenthetical to `mapper`/`designer`/`sub-lead` and recorded in Accepted Risks. |
| mechanics | minor | Rare path: removing an ordinary directory traversed before `..` in a symlink target without touching symlink or target. | accepted-risk | Recorded in Accepted Risks. |
| mechanics | minor | Protocol review check in §8 omitted mapper/designer pause-and-rebrief flow. | upheld | Added `mapper`/`designer` pause-and-rebrief to §8's protocol review check. |

### Round 6 — 2026-12-02

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 5:**
- Spec §4: restored `repo-law.md:30-32`'s rule-change vs routine-upkeep distinction (plus clarifying that a named amendment to a symlinked configured path covers its resolved target), scoped the "create in this thread" option strictly to missing files, and generalized the dead-role wait parenthetical to `mapper`/`designer`/`sub-lead`.
- Spec §8: added `mapper`/`designer` pause-and-rebrief to the protocol review check.
- Accepted Risks: recorded 2 rare-path items from Round 5.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| mechanics | minor | Blocked-report recovery rule still offered creation for rejected paths rather than only missing-at-merge-base files. | upheld | Scoped creation authorization in §4's blocked-report recovery rule to files missing at the merge-base. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Hub settings store, HTTP API, prompt delivery, and Node tests (Spec §§1–3, §8) | `viewer/app/{settings,routes,sessions}.js`, `viewer/app/API.md`, `viewer/test/app-repo-law.test.js` | standard / gpt-6.1-terra | `wc-301df6540e6d-worker` | `node --test viewer/test/app-repo-law.test.js viewer/test/app-pr-ci-wait.test.js viewer/test/app-lessons.test.js` | done |
| T2 | Protocol rules and protocol-rules test update (Spec §4) | `protocol/app/{repo-law,realism,lead,sub-lead}.md`, `viewer/test/protocol-rules.test.js` | standard / gpt-6.1-terra | `wc-301df6540e6d-worker-2` | `node --test viewer/test/protocol-rules.test.js machine/test/name-guard.test.js` | done |
| T3 | Projects Settings UI and Playwright browser spec (Spec §5, §8) | `viewer/pages/{projects.html,projects.js,views.css}`, `viewer/test/app-repo-law.spec.js` | standard / gpt-6.1-terra | `wc-301df6540e6d-worker-3` | `npm --prefix viewer run test:browser -- viewer/test/app-repo-law.spec.js` | done |
| T4 | User Guide update and script-driven Source: line audit (Spec §6) | `docs/guide/*.md` | standard / gpt-6.1-terra | `wc-301df6540e6d-worker-4` | script audit of `Source:` lines across `docs/guide/*.md` | done |

## Log

- 2026-12-02 — Choice: T2, `protocol/app/repo-law.md`: condensed and restructured prose paragraphs while preserving all Spec §4 rules.
- 2026-12-02 — T2 accepted (band: scout): Updated `protocol/app/{repo-law,realism,lead,sub-lead}.md` and `viewer/test/protocol-rules.test.js`; `protocol-rules.test.js` (56/56) and `name-guard.test.js` (2/2) passed.
- 2026-12-02 — Choice: T1, `viewer/app/routes.js`: introduced helper `matches(t)` for single-repo and multi-repo live notification matching.
- 2026-12-02 — Choice: T1, `viewer/test/app-repo-law.test.js`: structured test helpers (`put`, mock `enqueue`/`deliver` spies) covering tests 1–11 across 9 test blocks.
- 2026-12-02 — T1 accepted (band: scout): Implemented settings store, `PUT /settings/project-repo-law` with live thread notifications, `roleLayers`/`startSession` prompt delivery, `API.md`, and `viewer/test/app-repo-law.test.js` (9/9), `app-pr-ci-wait.test.js` (10/10), `app-lessons.test.js` (10/10).
- 2026-12-02 — Choice: T3, `viewer/test/app-repo-law.spec.js`: used route-backed settings fixtures on the isolated `startWorld` server for deterministic poll, queue, and validation scenarios.
- 2026-12-02 — Choice: T3, `viewer/pages/projects.js`: kept row DOM elements stable across refreshes via `box.dataset.signature` to preserve input focus during background polls.
- 2026-12-02 — Choice: T3, `viewer/pages/views.css`: added `.repo-law-input` and `.repo-law-row` responsive layout rules for clean phone-width wrapping.
- 2026-12-02 — T3 accepted (band: scout): Implemented Projects Settings Repo law file card in `viewer/pages/{projects.html,projects.js,views.css}` and `viewer/test/app-repo-law.spec.js` (6/6 passed).
- 2026-12-02 — Choice: T4, `docs/guide/threads.md`: replaced a pre-existing blank-line citation (`viewer/app/routes.js:881`) with the actual status-resolution line (`viewer/app/routes.js:917`).
- 2026-12-02 — Choice: T4, `docs/guide/projects-and-tools.md`: corrected pre-existing imprecise overview citations against the current `viewer/pages/projects.html`.
- 2026-12-02 — T4 accepted (band: scout): Updated `docs/guide/projects-and-tools.md`, `docs/guide/README.md`, and remapped shifted `Source:` citations across 7 guide files (13 shifted/changed refs, 0 stale, anchor verified).
