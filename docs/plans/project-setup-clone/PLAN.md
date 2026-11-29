---
slug: project-setup-clone
status: ready-for-review
created: 2026-11-29
---

# Easier project setup and cloning

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

(None — all planning questions settled.)

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Default clone destination when folder is left blank is `<default_folder>/<repo-name>` (from the machine's Default project folder in Settings); if no default folder is set, require choosing/entering a destination folder. | Matches the user's request ("the folder to put it in, if unspecified, uses the repo name") using the machine's existing Default project folder setting. | defaulted |
| 2 | Normalize GitHub URLs across HTTPS (`https://github.com/owner/repo[.git]`), SSH (`git@github.com:owner/repo[.git]`, `ssh://git@github.com/owner/repo[.git]`), and `owner/repo` shorthand into canonical lowercase `owner/repo` for validation, `gh` access checks, and duplicate matching. | Reuses the existing GitHub origin normalization pattern (`machine/service.js:99-104`) and avoids false negatives between HTTPS and SSH clones. | defaulted |
| 3 | Validate GitHub URL accessibility via `gh repo view` (using the machine's `gh` auth) before cloning, and refuse non-GitHub URLs or inaccessible repos with a clear error before creating any folder. | Meets IDEA.md constraint that cloned URLs must be valid GitHub URLs accessible to the user's GitHub account, without leaving empty or broken folders behind. | defaulted |
| 4 | Put "Start new project" and "Clone from GitHub" on the New thread screen (with a link from the Projects page). | Keeps project setup right where threads are started without duplicating UI across pages. | user |
| 5 | For a brand-new project from a folder, initialize git, make an initial commit, create a GitHub repo via `gh` (private by default, with a private/public toggle), and push `origin` so normal threads and PRs work immediately. | Normal wheelchair threads branch from `origin/<default>` and push PRs to GitHub; `gh` is already signed in on the machine. | user |
| 6 | Accessible folders for duplicate detection (and discovery) are the machine's Default project folder scanned recursively up to 3 levels deep (skipping hidden folders, `node_modules`, and `.git` interiors), plus saved directories and previously used project paths on that machine. | Catches nested project layouts like `~/projects/personal/wheelchair` while staying strictly within configured accessible folders. | user |
| 7 | When a duplicate repo or project is detected, auto-select the existing project in the New thread picker, show a clear notice with its path and a link to its Projects page, and skip creating or cloning a duplicate. | Preserves any draft message on New thread and avoids extra clicks while clearly showing which existing copy was selected. | user |
| 8 | Agreed the 8 New thread mockups (`mockup-new-desktop.html`, `mockup-new-phone.html`, `mockup-clone-desktop.html`, `mockup-clone-phone.html`, `mockup-saved-desktop.html`, `mockup-saved-phone.html`, `mockup-duplicate-desktop.html`, `mockup-duplicate-phone.html`). Per Decision 5, New project always creates the GitHub repo (no local-only toggle; only the Private/Public visibility select). | User approved the mockups after settling Decision 5. | user |
| 9 | During new-project init, if the target folder already contains files (and no `.git`), stage and commit them as `"Initial commit"`; if empty or newly created, create a minimal `README.md` (`# <repo-name>\n`) and commit it as `"Initial commit"`. If git `user.name` or `user.email` is unset on a fresh machine, pass fallback `-c user.name=wheelchair -c user.email=wheelchair@local` for that commit. | Ensures a valid initial commit exists on a brand-new machine without failing on empty folders or missing global git identity. | defaulted |
| 10 | Use a 120-second machine-client timeout for `POST /v1/projects/init` and `POST /v1/projects/clone`, and a 15-second timeout for `GET /v1/projects` (depth-3 scan), `GET /v1/projects/browse`, and `POST /v1/projects/check-duplicate`. | `machine-client.js` defaults to 5s, which is too short for `git clone` and `gh repo create`. | defaulted |

## Spec

### Mockups

| Path | Screen / State | Size |
|---|---|---|
| `docs/plans/project-setup-clone/artifacts/mockup-new-desktop.html` | New thread — New project tab (desktop) | 1280 × 800 |
| `docs/plans/project-setup-clone/artifacts/mockup-new-phone.html` | New thread — New project tab (phone) | 390 × 844 |
| `docs/plans/project-setup-clone/artifacts/mockup-clone-desktop.html` | New thread — Clone from GitHub tab (desktop) | 1280 × 800 |
| `docs/plans/project-setup-clone/artifacts/mockup-clone-phone.html` | New thread — Clone from GitHub tab (phone) | 390 × 844 |
| `docs/plans/project-setup-clone/artifacts/mockup-saved-desktop.html` | New thread — Save existing folder tab (desktop) | 1280 × 800 |
| `docs/plans/project-setup-clone/artifacts/mockup-saved-phone.html` | New thread — Save existing folder tab (phone) | 390 × 844 |
| `docs/plans/project-setup-clone/artifacts/mockup-duplicate-desktop.html` | New thread — Duplicate detected notice (desktop) | 1280 × 800 |
| `docs/plans/project-setup-clone/artifacts/mockup-duplicate-phone.html` | New thread — Duplicate detected notice (phone) | 390 × 844 |

Note on `mockup-new-*`: Per Decision 5, New project always creates a GitHub repository (omit the "Create a GitHub repository" checkbox and always show the **Repository visibility** select defaulting to `Private`, with `Public` as the second option).

### 1. Machine-side project setup, cloning, browsing, and duplicate detection (`machine/lib/projects.js`, `machine/service.js`, `machine/API.md`, `machine/AGENTS.md`)

Create `machine/lib/projects.js` (and register it in `machine/AGENTS.md` and `machine/API.md`) containing the pure helpers and filesystem/`git`/`gh` operations, wired into `machine/service.js`:

1. **GitHub URL parsing & normalization (`parseGitHubRepo(input)`)**:
   - Accepts trimmed strings in any of these forms:
     - `https://github.com/<owner>/<repo>` or `http://github.com/<owner>/<repo>` (with optional `.git` and/or trailing `/`)
     - `git@github.com:<owner>/<repo>` or `ssh://git@github.com/<owner>/<repo>` (with optional `.git` and/or trailing `/`)
     - `<owner>/<repo>` shorthand (exactly two segments, no host, no scheme)
   - Validates `<owner>` matches `/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/` and `<repo>` matches `/^[A-Za-z0-9._-]+$/` (not `.` or `..`, no `..`).
   - Rejects any non-GitHub host (e.g. `gitlab.com`, `bitbucket.org`), extra path segments (e.g. `/pull/1`, `/tree/main`), query strings, fragments, or whitespace.
   - Returns `{ owner, repo, slug: `${owner}/${repo}`.toLowerCase() }` or `null` if invalid.
   - Also export `readGitHubOrigin(repoPath, runCmd)` which runs `git -C <repoPath> remote get-url origin` and passes stdout through `parseGitHubRepo` (returning `slug` or `null`).

2. **Recursive accessible-folder discovery (`scanProjects(folder, maxDepth = 3)`)**:
   - Expands `~` / `~/...` via `os.homedir()`, strips trailing slashes (preserving `/`). Requires an absolute path.
   - Walks subdirectories up to `maxDepth = 3` levels below `folder`:
     - Skips entries whose name starts with `.` (hidden directories), equals `node_modules`, or fails `nameOk(name)` (`/^[A-Za-z0-9._-]+$/` and `!name.includes('..')`).
     - Tracks visited `realpath` values to prevent symlink cycles.
     - When a directory contains `.git` (`fsp.lstat(path.join(dir, '.git'))` succeeds), record `{ name: path.basename(dir), path: dir }` and **do not recurse inside it**.
     - Sort entries deterministically by `path`.
   - `GET /v1/projects?folder=<dir>&check=<dir>` in `machine/service.js` uses `scanProjects(dir, 3)` for `folder` (preserving existing `found`, `folder_error`, and `checked` response shapes).

3. **Accessible folder index for duplicate detection (`findDuplicate({ defaultFolder, knownPaths, targetPath, targetOrigin }, runCmd)`)**:
   - Builds the candidate list strictly from folders wheelchair can access on this machine:
     1. All git repos returned by `scanProjects(defaultFolder, 3)` (when `defaultFolder` is non-empty and readable).
     2. Every path in `knownPaths` (saved directories + previously used project paths sent by the hub) that exists as a directory with `.git`.
   - Deduplicates candidates by `realpath` (falling back to normalized absolute path).
   - Matching order:
     1. **Path match**: if `targetPath` is given, resolve its canonical path (`realpath` if it exists, else normalized absolute path). If it matches a candidate's canonical path (or if `targetPath` itself already exists on disk as a directory containing `.git`), return `{ duplicate: true, reason: 'path', project: { path: candidate.path, name: path.basename(candidate.path), origin } }`.
     2. **Repo origin match**: if `targetOrigin` (canonical lowercase `owner/repo`) is given, read `readGitHubOrigin` for each candidate; the first candidate whose origin equals `targetOrigin` returns `{ duplicate: true, reason: 'repo', project: { path: candidate.path, name: path.basename(candidate.path), origin: targetOrigin } }`.
   - Never scans outside `defaultFolder` and `knownPaths`.

4. **Folder browser (`GET /v1/projects/browse?root=<dir>&path=<dir>`)**:
   - Expands `root` (required, must be an absolute existing directory) and resolves `rootReal = await fsp.realpath(root)`.
   - `path` is optional (defaults to `root`). Expands `path`, resolves `targetReal = await fsp.realpath(target)`.
   - **Boundary check**: `targetReal` must equal `rootReal` or start with `rootReal + path.sep`; otherwise return HTTP 400 `{ error: 'path is outside the default project folder' }`.
   - Lists non-hidden immediate subdirectories of `targetReal` (skipping `node_modules` and names failing `nameOk`), returning `{ root: rootReal, path: targetReal, parent: targetReal === rootReal ? null : path.dirname(targetReal), dirs: [{ name, path, is_git: boolean }] }` sorted by `name`.

5. **Duplicate check route (`POST /v1/projects/check-duplicate`)**:
   - Body: `{ path, default_folder?, known_paths? }`.
   - Expands `path`, verifies it is a valid git directory (same checks as `GET /v1/projects?check=`), reads its `origin` via `readGitHubOrigin`, and runs `findDuplicate` against `default_folder` + `known_paths` (excluding nothing; if `path` matches an existing accessible project by canonical `realpath` or by same GitHub `origin`, returns `{ duplicate: true, reason, project }`). Otherwise returns `{ duplicate: false, path: expandedPath, origin }`.

6. **Clone from GitHub (`POST /v1/projects/clone`)**:
   - Body: `{ url, folder?, default_folder?, known_paths? }`.
   - Steps:
     1. Parse `url` with `parseGitHubRepo(url)`. If `null`, return HTTP 400 `{ error: 'Enter a valid GitHub repository URL (e.g. https://github.com/owner/repo).' }`.
     2. Verify accessibility via `gh repo view <owner>/<repo> --json nameWithOwner,isEmpty,defaultBranchRef` (timeout 30s).
        - If `gh` is not installed/authenticated or returns auth/401/403/404, return HTTP 400 with a plain error (e.g. `GitHub repository <owner>/<repo> was not found or is not accessible with this machine's gh login.`).
        - Canonical `slug = data.nameWithOwner.toLowerCase()`, canonical repo name = `data.nameWithOwner.split('/')[1]`.
     3. Resolve destination `dest`:
        - If `folder` is empty/omitted: require non-empty `default_folder` (else HTTP 400 `'Set a default project folder in Settings or enter a destination folder.'`), set `dest = path.join(expand(default_folder), repoName)`.
        - If `folder` is relative (does not start with `/` or `~`): reject if it contains `..` or starts with `.`; require `default_folder` (else HTTP 400), set `dest = path.join(expand(default_folder), folder)`.
        - If `folder` is absolute or `~/...`: `dest = expand(folder)`.
        - Validate `nameOk(path.basename(dest))` (else HTTP 400).
     4. Run `findDuplicate({ defaultFolder: default_folder, knownPaths: known_paths, targetPath: dest, targetOrigin: slug })`.
        - If duplicate found: return HTTP 200 `{ duplicate: true, reason, project }`. Do not clone or touch disk.
     5. Check `dest` on disk: if it already exists as a file or non-empty directory (and wasn't a git repo matched above), return HTTP 409 `{ error: `${dest} already exists and is not empty.` }`.
     6. Create parent directory (`fsp.mkdir(path.dirname(dest), { recursive: true })`), track whether `dest` already existed (empty dir) vs newly created.
     7. Run `gh repo clone <nameWithOwner> <dest>` (timeout 110s).
        - On failure: if `dest` was newly created by this call, remove `dest` (`fsp.rm(dest, { recursive: true, force: true })`); return HTTP 502 with the last stderr line.
     8. Return HTTP 201 `{ duplicate: false, project: { path: dest, name: path.basename(dest), origin: slug } }`.

7. **New project from folder (`POST /v1/projects/init`)**:
   - Body: `{ path, visibility?, default_folder?, known_paths? }`.
   - `visibility` must be `'private'` (default) or `'public'`; any other value returns HTTP 400.
   - Steps:
     1. Resolve `dest`:
        - Require non-empty `path`.
        - If relative (no leading `/` or `~`): reject if it contains `..` or starts with `.`; require `default_folder` (else HTTP 400), set `dest = path.join(expand(default_folder), path)`.
        - Otherwise `dest = expand(path)`.
        - Validate `nameOk(path.basename(dest))` (else HTTP 400).
     2. Run `findDuplicate({ defaultFolder: default_folder, knownPaths: known_paths, targetPath: dest, targetOrigin: null })`.
        - If duplicate found (either already in accessible projects or `dest` already has `.git`): return HTTP 200 `{ duplicate: true, reason: 'path', project }`.
     3. If `dest` exists and is not a directory, return HTTP 400 `{ error: `${dest} is not a directory.` }`.
     4. Verify `gh` login and check for GitHub repo name collision BEFORE mutating disk:
        - Run `gh api user --jq .login` (timeout 15s). If it fails, return HTTP 400 `'GitHub CLI (gh) is not signed in on this machine.'`.
        - Let `repoName = path.basename(dest)` and `slug = `${login}/${repoName}`.toLowerCase()`.
        - Check `findDuplicate({ defaultFolder: default_folder, knownPaths: known_paths, targetPath: null, targetOrigin: slug })`: if a local clone of `<login>/<repoName>` already exists in accessible folders, return HTTP 200 `{ duplicate: true, reason: 'repo', project }`.
        - Run `gh repo view <login>/<repoName> --json nameWithOwner` (timeout 15s). If it exits 0 (repo already exists on GitHub), return HTTP 409 `{ error: `GitHub repository ${login}/${repoName} already exists. Use Clone from GitHub instead.` }`.
     5. Prepare directory and initial commit (tracking created artifacts for rollback on failure):
        - If `dest` does not exist, `fsp.mkdir(dest, { recursive: true })` (mark `createdDir = true`).
        - Run `git init -b main` in `dest`.
        - Check entries in `dest` excluding `.git`: if empty, write `README.md` with `# ${repoName}\n` (mark `createdReadme = true`).
        - Check `git -C <dest> config user.name` and `user.email`; if either is empty, pass `-c user.name=wheelchair -c user.email=wheelchair@local` to `git commit`.
        - Run `git -C <dest> add -A` and `git -C <dest> commit -m "Initial commit"`.
        - Run `gh repo create <repoName> --<visibility> --source <dest> --remote origin --push` (timeout 90s).
        - On any failure in step 5: roll back (`if (createdDir) rm -rf dest; else { rm -rf dest/.git; if (createdReadme) rm -f dest/README.md; }`) and return HTTP 502 with the error.
     6. Return HTTP 201 `{ duplicate: false, project: { path: dest, name: repoName, origin: slug } }`.

### 2. Hub routes (`viewer/app/routes.js`, `viewer/app/API.md`)

1. **`GET /projects/browse?machine=<m>&path=<dir>`**:
   - Resolves `machine` (default `'hub'`, 404 if unknown).
   - Reads `default_project_folder` from settings; if empty, returns HTTP 400 `{ error: 'Set a default project folder in Settings first.' }`.
   - Calls machine `GET /v1/projects/browse?root=<default_project_folder>&path=<path>` with timeout `15000` and returns the JSON body.

2. **Helper `knownProjectPaths(hub, machine)`**:
   - Collects saved directory paths for `machine` + previous non-special thread project paths on `machine` (matching `newThread()`'s machine resolution, deduplicated).

3. **`POST /projects/init` and `POST /projects/clone`**:
   - Validate `machine` (default `'hub'`, 404 if unknown).
   - Load `default_project_folder` and `known_paths = await knownProjectPaths(hub, machine)`.
   - Forward to machine `POST /v1/projects/init` or `POST /v1/projects/clone` with timeout `120000`.
   - When the machine returns `{ duplicate, project }` (200 or 201):
     - Remove `{ canonicalMachine, project.path }` from `disconnected_projects` if present.
     - Check whether `project.path` will appear in `newThread()`'s `found` (i.e. inside `default_project_folder` at depth ≤ 3) or is already in `saved_dirs` or `previous`. If not (for example, cloned/initialized at an explicit path outside `default_project_folder`), auto-add it to `saved_dirs` for `machine` (using `project.name`, disambiguating with `-2`, `-3`, ... if that name is already taken on `machine`).
   - Return HTTP 200 (for `duplicate: true`) or 201 (for `duplicate: false`) with `{ duplicate, reason?, project }`.

4. **`POST /settings/saved-dirs`** (updated for duplicate detection):
   - After validating `name`, `path`, and `checkProject`, call machine `POST /v1/projects/check-duplicate` (timeout `15000`) with `{ path: checked.path, default_folder: value.default_project_folder, known_paths }`.
   - If `{ duplicate: true, reason, project }`: un-disconnect `project.path` if present, do NOT add a duplicate entry to `saved_dirs`, and return HTTP 200 `{ duplicate: true, reason, project, saved: value.saved_dirs.filter(e => e.machine === machine) }`.
   - Otherwise save as before and return HTTP 200 `{ duplicate: false, saved }`.

5. **Update `GET /new-thread?machine=`**:
   - Call `GET /v1/projects?folder=...` with timeout `15000` (depth-3 scan).
   - When multiple `found` repos share the same `name`, disambiguate their displayed labels in `viewer/pages/new.js` (showing parent/name or full path, just like `previous` already does).

### 3. UI (`viewer/pages/new.html`, `viewer/pages/new.css`, `viewer/pages/new.js`, `viewer/pages/projects.html`, `viewer/pages/projects.js`)

1. **New thread screen (`viewer/pages/new.html`, `new.css`, `new.js`)**:
   - Match the 8 agreed mockups:
     - Keep the Machine, Project, Verification, First message, Attachments, and Start / Save for later / Import a handoff controls at the top.
     - Add `#nt-duplicate-notice` directly below the Project field (hidden by default): shows `Duplicate detected`, plain explanation (`This repository already exists on this machine and has been selected for you.` or `This folder is already a project on this machine and has been selected for you.`), monospace path, and link `Open its Projects page` (`/wheelchair/app/projects?machine=<m>&project=<path>`). Clears when the user manually changes Machine or Project.
     - Replace the standalone saved-dirs section with the collapsible **Add or set up a project** card (`<section class="setup">`) with header toggle (collapsed by default when projects exist, expanded automatically when the machine has 0 projects, or when `?setup=new|clone|saved` query param is present) and 3 tabs:
       - **New project**: Project folder input + `Browse…` button, Repository visibility select (`Private` default, `Public`), `Initialize git & set up project` button, inline error alert.
       - **Clone from GitHub**: GitHub URL input, Destination folder (optional) input + `Browse…` button, live destination hint (`If left blank: <default_folder>/<repo>` when a valid GitHub URL is typed and `default_folder` is set; or a hint to set a default folder in Settings or enter a path when `default_folder` is empty), `Clone` button, inline error alert.
       - **Save existing folder**: existing saved-folders list (`#saved-list`) with Remove buttons and existing add form (`#add-form`, `#add-name`, `#add-path`, `#add-go`, `#add-error`), wired so a `{ duplicate: true }` response triggers the same auto-select + `#nt-duplicate-notice` routing.
     - **Inline Folder Browser** (opened by `Browse…` in New project or Clone):
       - Fetches `GET /projects/browse?machine=<m>&path=<current>`.
       - Shows current path, an `Up` button (when `parent` is non-null), list of subdirectories (tapping a folder enters it; existing git repos show a small `git` badge), and a `Use this folder` button that fills the active folder input and closes the browser.
       - If no `default_project_folder` is set, shows a clear inline message pointing to Settings.
     - **After `POST /projects/init` or `POST /projects/clone` succeeds**:
       - Reload `/new-thread?machine=<m>` passing `keep = res.project.path` so the created/cloned/existing project is selected in `#nt-project` while preserving `#nt-message` draft text and attachments.
       - If `res.duplicate` is true: show `#nt-duplicate-notice` with `res.project.path` and the Projects link, and scroll the notice into view.
       - If `res.duplicate` is false: clear the form inputs, hide any duplicate notice, and collapse the setup panel so the user can immediately click Start.
     - Disable submit buttons and show in-progress text (`Setting up…` / `Cloning…`) while a request is in flight.

2. **Projects page link (`viewer/pages/projects.html`, `viewer/pages/projects.js`)**:
   - Add a `New project / Clone` link (`<a href="/wheelchair/app/new?setup=new">`) in the Projects page top bar / empty state (passing `?machine=<selected>&setup=new` when a machine is selected) so users starting from Projects can jump straight into the setup panel.

### 4. Non-goals & boundaries

- Never scan, browse, or check duplicates outside the machine's `default_project_folder` (depth ≤ 3) and the hub's known `saved_dirs` / `previous` project paths.
- Never support non-GitHub git hosts or create local-only repos without GitHub `origin`.
- Never configure `gh` authentication or SSH keys on behalf of the user.
- Keep `machine/API.md`, `viewer/app/API.md`, and `machine/AGENTS.md` updated in the same change.

### 5. Targeted validation commands

- Machine unit & route tests (new `machine/test/projects-setup.test.js` with fake `git`/`gh` shims and `test-support/run-dir.js` temp dirs):
  - `node --test machine/test/projects-setup.test.js`
- Hub API tests (new `viewer/test/project-setup.test.js` covering `/projects/browse`, `/projects/init`, `/projects/clone`, and duplicate routing on `/settings/saved-dirs`):
  - `node --test viewer/test/project-setup.test.js`
- Existing New thread / Projects hub tests:
  - `node --test viewer/test/app-threads.test.js`
- Browser UI spec (new `viewer/test/project-setup.spec.js` testing New project, Clone from GitHub, Folder browser, and Duplicate detected auto-select on desktop & phone viewports):
  - `npx --prefix viewer playwright test viewer/test/project-setup.spec.js`

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-11-29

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

- 2026-11-29: Plan created after confirmed IDEA.md and MAP.md (`01563eb2`). Checked `session leads`: no overlapping active threads.
- 2026-11-29: All 4 design questions and mockup agreement settled. Re-checked `session leads`: no overlapping active threads. Spec finalized; status set to `ready-for-review`.
