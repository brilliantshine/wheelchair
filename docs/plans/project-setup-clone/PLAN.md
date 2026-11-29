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
| 9 | (Superseded by Decision 11) Initial commit behavior for non-empty folders. | Replaced in Round 1 to eliminate secret-leak risk from automatic `git add -A`. | defaulted |
| 10 | Use a 120-second machine-client timeout for `POST /v1/projects/init` and `POST /v1/projects/clone` (with a 110-second end-to-end deadline on the machine), and a 15-second timeout for `GET /v1/projects`, `GET /v1/projects/browse`, and `POST /v1/projects/check-duplicate`. | Ensures machine operations finish or cancel cleanly before the hub socket times out. | defaulted |
| 11 | Supersedes Decision 9: for an empty or newly created folder, `init` creates `README.md` (`# <repo-name>\n`), stages only `README.md`, and commits `"Initial commit"`. For a pre-existing non-empty folder, `init` never stages existing files; it runs `git commit --allow-empty -m "Initial commit"`, pushes `main`, and returns `existing_files_left_uncommitted: true` so the UI informs the user. Fallback `-c user.name=wheelchair -c user.email=wheelchair@local` is passed only when git identity is unset. | Prevents accidental secret leaks (`.env`, credentials, `node_modules`) when pushing a non-empty folder while still leaving `origin/main` ready for threads. | review-round-1 |
| 12 | Confine `scanProjects` and `browse` strictly inside `realpath(root)` (never following symlinks that resolve outside the configured root), and update `machine/API.md` and `machine/test/service.test.js:1217-1225` to match. | Enforces the IDEA.md constraint that discovery and duplicate detection stay strictly within folders wheelchair can access. | review-round-1 |
| 13 | Refuse cloning empty GitHub repositories (`isEmpty: true` or missing `defaultBranchRef`) before touching disk, and refuse `init` on a folder that already has `.git` with no GitHub `origin` remote. | Normal threads require `origin/<default>` with at least one commit; failing clearly up front avoids leaving a broken setup. | review-round-1 |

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

Create `machine/lib/projects.js` (registered in `machine/AGENTS.md` and `machine/API.md`) and wire its routes into `machine/service.js`. **All `/v1/projects*` routes require the hub secret (`x-wheelchair-machine-secret`), just like existing `/v1/projects` (`machine/service.js:2364`).**

1. **Path & containment helpers**:
   - `expandPath(value)`: expands `~` / `~/...` via `os.homedir()`, strips trailing slashes (preserving `/`). Rejects `~otheruser`.
   - `nameOk(name)`: `/^[A-Za-z0-9._-]+$/` and `!name.includes('..')` and `name !== '.'` and `name !== '..'`.
   - `isWithinRoot(rootReal, targetReal)`: returns `targetReal === rootReal || (rootReal === '/' ? targetReal.startsWith('/') : targetReal.startsWith(rootReal + path.sep))`.
   - `resolveNearestExistingReal(target)`: walks up from `target` until an existing path is found, resolves its `fsp.realpath()`, and rejoins the remaining non-existent segments.
   - `isInsideGitMetadata(target)`: checks that no path segment of `target` is `.git` and that walking up from the nearest existing ancestor does not pass through a `.git` directory or a bare/git metadata dir (rejects setup writes inside `.git` metadata with HTTP 400).
   - `resolveDestination(raw, defaultFolder)`:
     - Rejects empty strings, NUL bytes, or paths inside `.git` metadata.
     - If `raw` is relative (does not start with `/` or `~`): rejects if any segment is `.` or `..` or starts with `.`; requires non-empty `defaultFolder` (else HTTP 400); resolves `rootReal = await fsp.realpath(expandPath(defaultFolder))`, joins `candidate = path.join(expandPath(defaultFolder), raw)`, and verifies `isWithinRoot(rootReal, await resolveNearestExistingReal(candidate))` (prevents symlink escape from a relative destination).
     - If `raw` is absolute or `~/...`: `candidate = expandPath(raw)` (explicit user-entered destination, authorized by hub-authenticated browser request). Still rejects paths inside `.git` metadata.
     - Validates `nameOk(path.basename(candidate))` (else HTTP 400).

2. **GitHub URL parsing & pinned `gh` execution**:
   - `parseGitHubRepo(input)` accepts trimmed strings in:
     - `https://github.com/<owner>/<repo>` or `http://github.com/<owner>/<repo>` (optional `.git` and/or trailing `/`)
     - `git@github.com:<owner>/<repo>` or `ssh://git@github.com/<owner>/<repo>` (optional `.git` and/or trailing `/`)
     - `<owner>/<repo>` shorthand (two segments, no scheme/host)
   - Validates `<owner>` matches `/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/` and `<repo>` matches `/^[A-Za-z0-9._-]+$/` (not `.` or `..`, no `..`). Rejects non-GitHub hosts, extra path segments, query strings, fragments, or whitespace. Returns `{ owner, repo, slug: `${owner}/${repo}`.toLowerCase() }` or `null`.
   - Every `gh` subprocess runs with `env: { ...process.env, GH_HOST: 'github.com' }` so a machine's `GH_HOST` cannot redirect `github.com` lookups, clones, or repo creation.
   - Subprocesses run through a helper `runWithDeadline(cmd, args, opts)` that spawns with `detached: true` (on POSIX), enforces the remaining end-to-end deadline, and on timeout kills the process group (`process.kill(-child.pid, 'SIGTERM')`, escalating to `SIGKILL` after 2s) so no orphaned `git`/`gh` process keeps running after timeout.
   - `readGitHubOrigin(repoPath, runCmd)` runs `git -C <repoPath> remote get-url origin` and passes stdout through `parseGitHubRepo`, returning `slug` or `null`.

3. **Recursive accessible-folder discovery (`scanProjects(folder, maxDepth = 3)`)**:
   - Expands `folder`, requires an absolute existing directory, resolves `rootReal = await fsp.realpath(dir)`.
   - Walks subdirectories up to `maxDepth = 3` levels below `dir`:
     - Skips entries whose name starts with `.`, equals `node_modules`, or fails `nameOk(name)`.
     - Resolves `entryReal = await fsp.realpath(full)`; skips if `!isWithinRoot(rootReal, entryReal)` (strict containment: never follows symlinks outside `rootReal`) or if `entryReal` is already in the visited set (cycle protection).
     - If `full` contains `.git` (`fsp.lstat(path.join(full, '.git'))` succeeds), records `{ name: path.basename(full), path: full }` and **does not recurse inside it**.
     - Sorts results deterministically by `path`.
   - `GET /v1/projects?folder=<dir>&check=<dir>` in `machine/service.js` uses `scanProjects(dir, 3)` for `folder`, preserving `found`, `folder_error`, and `checked` response shapes. Update `machine/API.md` line 29 to document the depth-3 contained scan.

4. **Accessible-folder duplicate index (`findCatalogDuplicate({ defaultFolder, knownPaths, targetPath, targetOrigin }, runCmd)`)**:
   - Builds the candidate list **strictly from accessible folders**:
     1. All repos returned by `scanProjects(defaultFolder, 3)` (when `defaultFolder` is non-empty and readable).
     2. Every path in `knownPaths` (saved dirs + previous ordinary thread paths supplied by the hub) that exists as a directory with `.git`.
   - Deduplicates candidates by `realpath` (falling back to normalized absolute path).
   - **Never treats an uncatalogued `targetPath` on disk as a catalog match** (that check is explicit per route below).
   - Matching:
     - If `targetOrigin` is given: checks each candidate's `readGitHubOrigin(c.path)` for equality with `targetOrigin`. First match returns `{ duplicate: true, reason: 'repo', project: { path: c.path, name: path.basename(c.path), origin: targetOrigin } }`.
     - If `targetPath` is given: resolves `targetReal` (via `fsp.realpath` if it exists, else `resolveNearestExistingReal`). If any candidate has `c.real === targetReal`:
       - When `targetOrigin` was ALSO given (Clone route): only treat as a match if `readGitHubOrigin(c.path) === targetOrigin` (otherwise it is a different repo occupying the destination, handled as 409 by Clone).
       - When `targetOrigin` is `null` (Init / Save routes): returns `{ duplicate: true, reason: 'path', project: { path: c.path, name: path.basename(c.path), origin: await readGitHubOrigin(c.path) } }`.

5. **Per-destination serialization lock (`withDestinationLock(canonicalDest, fn)`)**:
   - Maintains an in-memory `Set` of active canonical destination paths in `machine/lib/projects.js`.
   - Rejects a concurrent `init` or `clone` whose canonical destination equals, is a parent of, or is a child of an in-flight destination with HTTP 409 `{ error: 'A setup or clone for this folder is already in progress.' }`. Releases in `finally`.

6. **Folder browser (`GET /v1/projects/browse?root=<dir>&path=<dir>`)**:
   - Expands `root` (required, absolute existing directory), resolves `rootReal = await fsp.realpath(root)`.
   - `path` is optional (defaults to `root`). Expands `path`, resolves `targetReal = await fsp.realpath(target)`.
   - Verifies `isWithinRoot(rootReal, targetReal)` (else HTTP 400 `{ error: 'path is outside the default project folder' }`).
   - Lists non-hidden immediate subdirectories of `targetReal` (skipping `node_modules` and names failing `nameOk`), checking `isWithinRoot(rootReal, childReal)` for EVERY child BEFORE probing `.git` or including it.
   - Returns `{ root: rootReal, path: targetReal, parent: targetReal === rootReal ? null : path.dirname(targetReal), dirs: [{ name, path: childReal, is_git: boolean }] }` sorted by `name`.

7. **Duplicate check route (`POST /v1/projects/check-duplicate`)**:
   - Body: `{ path, default_folder?, known_paths? }`.
   - Expands `path`, verifies it is a valid git directory (same checks as `GET /v1/projects?check=`, else 400), reads `origin = await readGitHubOrigin(expandedPath)`.
   - Calls `findCatalogDuplicate({ defaultFolder: default_folder, knownPaths: known_paths, targetPath: expandedPath, targetOrigin: origin })`:
     - If matched in catalog: returns HTTP 200 `{ duplicate: true, reason, project }`.
     - Otherwise (first-time folder outside catalog): returns HTTP 200 `{ duplicate: false, path: expandedPath, origin }`.

8. **Clone from GitHub (`POST /v1/projects/clone`)** — end-to-end deadline `110000`ms:
   - Body: `{ url, folder?, default_folder?, known_paths? }`.
   - Steps:
     1. Parse `url` with `parseGitHubRepo(url)`. If `null`, return HTTP 400 `{ error: 'Enter a valid GitHub repository URL (e.g. https://github.com/owner/repo).' }`.
     2. Preflight via `gh repo view <owner>/<repo> --json nameWithOwner,isEmpty,defaultBranchRef` (timeout `min(15000, remaining)`).
        - On failure (not logged in, 401/403/404, network): return HTTP 400 with a plain message (e.g. `GitHub repository <owner>/<repo> was not found or is not accessible with this machine's gh login.`).
        - If `data.isEmpty === true || !data.defaultBranchRef`: return HTTP 400 `{ error: `GitHub repository ${data.nameWithOwner} is empty (no commits yet). Push an initial commit or use New project instead.` }`.
        - `slug = data.nameWithOwner.toLowerCase()`, `repoName = data.nameWithOwner.split('/')[1]`.
     3. Resolve `dest`:
        - If `folder` is empty/omitted: require `default_folder` (else HTTP 400 `'Set a default project folder in Settings or enter a destination folder.'`), `dest = await resolveDestination(repoName, default_folder)`.
        - Otherwise `dest = await resolveDestination(folder, default_folder)`.
     4. Acquire `withDestinationLock(await resolveNearestExistingReal(dest))`:
        - Run `findCatalogDuplicate({ defaultFolder: default_folder, knownPaths: known_paths, targetPath: dest, targetOrigin: slug })`. If duplicate found, return HTTP 200 `{ duplicate: true, reason, project }` without touching disk.
        - Check `dest` on disk:
          - If `dest` exists and has `.git`: read its origin. If `origin === slug`, return HTTP 200 `{ duplicate: true, reason: 'path', project: { path: dest, name: path.basename(dest), origin: slug } }`. Otherwise return HTTP 409 `{ error: `${dest} already contains a different git repository.` }`.
          - If `dest` exists as a file or non-empty directory: return HTTP 409 `{ error: `${dest} already exists and is not empty.` }`.
        - Track newly created parent directories (`createdParents`, created one level at a time). Reserve `dest` if it does not exist, or note `preExistingEmptyDir = true` if it already existed as an empty directory.
        - Run `gh repo clone <data.nameWithOwner> <dest>` with remaining deadline.
          - On failure: if `!preExistingEmptyDir`, remove `dest` and prune any empty `createdParents`; if `preExistingEmptyDir`, remove only entries created inside `dest` (leaving the pre-existing directory itself intact); return HTTP 502 with the last stderr line.
        - Return HTTP 201 `{ duplicate: false, project: { path: dest, name: path.basename(dest), origin: slug } }`.

9. **New project from folder (`POST /v1/projects/init`)** — end-to-end deadline `110000`ms:
   - Body: `{ path, visibility?, default_folder?, known_paths? }`.
   - `visibility` must be `'private'` (default) or `'public'` (else HTTP 400).
   - Steps:
     1. Require non-empty `path`; `dest = await resolveDestination(path, default_folder)`.
     2. Acquire `withDestinationLock(await resolveNearestExistingReal(dest))`:
        - Run `findCatalogDuplicate({ defaultFolder: default_folder, knownPaths: known_paths, targetPath: dest, targetOrigin: null })`.
          - If matched AND matched project has a GitHub `origin`: return HTTP 200 `{ duplicate: true, reason: 'path', project }`.
          - If matched AND matched project has NO GitHub `origin`: return HTTP 409 `{ error: `${dest} is already a git repository with no GitHub origin remote. Add a GitHub origin or choose another folder.` }`.
        - If `dest` exists on disk:
          - If not a directory: return HTTP 400 `{ error: `${dest} is not a directory.` }`.
          - If it has `.git`: read `origin = await readGitHubOrigin(dest)`. If `origin` is non-null, return HTTP 200 `{ duplicate: true, reason: 'path', project: { path: dest, name: path.basename(dest), origin } }`; else return HTTP 409 `{ error: `${dest} is already a git repository with no GitHub origin remote. Add a GitHub origin or choose another folder.` }`.
        - Verify `gh` login via `gh api user --jq .login` (timeout `min(15000, remaining)`). If it fails, return HTTP 400 `'GitHub CLI (gh) is not signed in on this machine.'`.
        - `repoName = path.basename(dest)`, `slug = `${login}/${repoName}`.toLowerCase()`.
        - Check `findCatalogDuplicate({ defaultFolder: default_folder, knownPaths: known_paths, targetPath: null, targetOrigin: slug })`: if a local clone of `slug` already exists in accessible folders, return HTTP 200 `{ duplicate: true, reason: 'repo', project }`.
        - Collision check via `gh repo view <login>/<repoName> --json nameWithOwner` (timeout `min(15000, remaining)`):
          - Exit 0: return HTTP 409 `{ error: `GitHub repository ${login}/${repoName} already exists. Use Clone from GitHub instead.` }`.
          - Non-zero with not-found stderr (`/not found|could not resolve to a repository|404/i`): proceed.
          - Any other error (network, timeout, auth): return HTTP 502 with stderr and abort BEFORE touching disk.
        - Track owned artifacts (`createdParents`, `createdDest`, `createdReadme`, `createdGit`):
          - If `dest` does not exist: create missing parents one level at a time, then `fsp.mkdir(dest)` (non-recursive so `EEXIST` fails safely; `createdDest = true`).
          - Check existing entries in `dest`: `const hadFiles = (await fsp.readdir(dest)).length > 0`.
          - Run `git init -b main` in `dest` (`createdGit = true`).
          - Check `git -C <dest> config user.name` and `user.email`; build identity args `['-c', 'user.name=wheelchair', '-c', 'user.email=wheelchair@local']` only if either is empty.
          - If `!hadFiles`: write `README.md` (`# ${repoName}\n`, `createdReadme = true`), run `git -C <dest> add -- README.md`, and `git -C <dest> ... commit -m "Initial commit"`.
          - If `hadFiles`: run `git -C <dest> ... commit --allow-empty -m "Initial commit"` (never stages or pushes existing files).
          - Run `gh repo create <repoName> --<visibility> --source <dest> --remote origin --push` with remaining deadline.
          - On failure in git/gh steps:
            - Check if `origin` was already set (`readGitHubOrigin(dest)`): if `origin` IS set (remote repo created, push failed), leave `.git` intact and return HTTP 502 with a clear message naming the repo and path so the user can push or inspect without hitting a silent name conflict.
            - If `origin` is NOT set: roll back owned artifacts (`if (createdGit) rm -rf dest/.git; if (createdReadme) rm -f dest/README.md; if (createdDest) rmdir/rm dest and prune empty createdParents`) and return HTTP 502 with the error.
        - Return HTTP 201 `{ duplicate: false, existing_files_left_uncommitted: hadFiles, project: { path: dest, name: repoName, origin: slug } }`.

### 2. Hub routes (`viewer/app/routes.js`, `viewer/app/API.md`)

1. **Route dispatch & whitelisting**:
   - Register `GET /projects/browse`, `POST /projects/init`, and `POST /projects/clone` BEFORE the existing `/projects` catalog handler in `viewer/app/routes.js` (or match `/projects` strictly).
   - The hub forwards ONLY whitelisted browser fields (`path`, `url`, `folder`, `visibility`) and always computes `default_folder` and `known_paths` itself from hub settings and thread state.

2. **`GET /projects/browse?machine=<m>&path=<dir>`**:
   - Resolves `machine` (default `'hub'`, 404 if unknown).
   - Reads `default_project_folder` from settings; if empty, returns HTTP 400 `{ error: 'Set a default project folder in Settings first.' }`.
   - Calls machine `GET /v1/projects/browse?root=<default_project_folder>&path=<path>` with timeout `15000`.

3. **Helper `knownProjectPaths(hub, machine)` & picker-membership guarantee**:
   - Resolves `machine` via `hub.state.resolveMachine` and collects saved dirs whose resolved machine matches + previous non-special thread project paths on that machine (deduplicated).
   - Helper `ensureSelectable(hub, machine, project)`:
     - Removes `{ canonicalMachine, project.path }` from `disconnected_projects` if present.
     - Calls `newThread(hub, machine)` to check whether `normalizeProjectPath(project.path)` is already present in `found`, `saved`, or `previous`.
     - If not present (e.g., outside `default_project_folder`, >3 levels deep, or hidden parent), auto-adds `{ name: uniqueSavedName, path: normalizeProjectPath(project.path), machine }` to `saved_dirs` (disambiguating `project.name` with `-2`, `-3`, ... if that name is taken on `machine`).

4. **`POST /projects/init` and `POST /projects/clone`**:
   - Validate `machine` (default `'hub'`, 404 if unknown), load `default_project_folder` and `known_paths`.
   - Forward to machine `POST /v1/projects/init` or `POST /v1/projects/clone` with timeout `120000`.
   - Call `ensureSelectable(hub, machine, res.project)` so the returned project is guaranteed to appear in `GET /new-thread?machine=<machine>`.
   - Return HTTP 200 (when `res.duplicate`) or HTTP 201 (when `!res.duplicate`) with `{ duplicate, reason?, existing_files_left_uncommitted?, project }`.

5. **`POST /settings/saved-dirs`** (backward-compatible duplicate check):
   - Preserves HTTP `201` on a normal new save (matching `viewer/app/API.md:54` and existing tests).
   - After `checkProject` succeeds, calls machine `POST /v1/projects/check-duplicate` (timeout `15000`) with `{ path: checked.path, default_folder: value.default_project_folder, known_paths }`.
   - If the machine returns `404` (older machine service without the route), proceed with the existing save behavior.
   - If `{ duplicate: true, reason, project }`: call `ensureSelectable(hub, machine, project)` (un-disconnects if needed), do NOT add a duplicate entry to `saved_dirs`, and return HTTP 200 `{ duplicate: true, reason, project, saved: currentSaved }`.
   - Otherwise save as before and return HTTP 201 `{ duplicate: false, saved }`.

6. **`GET /new-thread?machine=`**:
   - Calls machine `GET /v1/projects?folder=...` with timeout `15000` (depth-3 scan).

### 3. UI (`viewer/pages/new.html`, `viewer/pages/new.css`, `viewer/pages/new.js`, `viewer/pages/projects.html`, `viewer/pages/projects.js`)

1. **New thread screen (`viewer/pages/new.html`, `new.css`, `new.js`)**:
   - Match the 8 agreed mockups (plus Decision 5: New project omits the checkbox and always shows Repository visibility `Private`/`Public`, default `Private`):
     - Keep `#nt-note` text (`Only git repositories in <default_folder> are listed.`). Disambiguate `found` items that share a basename (showing relative/parent path) just like `previous`.
     - Add `#nt-duplicate-notice` directly below the Project field (hidden by default): displays `Duplicate detected`, plain explanation (`This repository already exists on this machine and has been selected for you.` or `This folder is already a project on this machine and has been selected for you.`), monospace path, and link `Open its Projects page` (`/wheelchair/app/projects?machine=<m>&project=<path>`). Clears when the user manually changes Machine or Project.
     - Add `#nt-init-note` (optional info notice) when `init` returns `existing_files_left_uncommitted: true`, informing the user that existing files in the folder were left uncommitted so nothing sensitive was pushed automatically.
     - Collapsible **Add or set up a project** card (`<section class="setup">`) with header toggle (collapsed by default when projects exist, expanded automatically when the machine has 0 projects or `?setup=new|clone|saved` is in the URL) and 3 tabs:
       - **New project**: `#init-path` input + `Browse…` button, `#init-visibility` select (`Private` / `Public`), `#init-go` button (`Initialize git & set up project`), `#init-error` alert.
       - **Clone from GitHub**: `#clone-url` input, `#clone-folder` optional input + `Browse…` button, live `#clone-hint` (`If left blank: <default_folder>/<repo>` — always visible when `default_folder` is set, substituting `<repo>` with the parsed repo name as the user types a valid URL; when `default_folder` is empty, explains to set a default folder in Settings or enter a path), `#clone-go` button (`Clone`), `#clone-error` alert.
       - **Save existing folder**: existing `#saved-list`, `#saved-empty`, `#add-form`, `#add-name`, `#add-path`, `#add-go`, `#add-error`. When `POST /settings/saved-dirs` returns `{ duplicate: true, project }`, reloads with `keep = project.path` and shows `#nt-duplicate-notice`.
     - **Inline Folder Browser** (opened by `Browse…`): backed by `GET /projects/browse?machine=<m>&path=<dir>`, shows current path, `Up` button (when `parent` is non-null), subdirectory list (with `git` badge on git repos), and `Use this folder` button.
     - **Stale-response guard**: capture `reqMachine = state.machine` and a monotonic sequence token before every `init`, `clone`, `save`, and `browse` request. Discard responses if `machineEl.value !== reqMachine` or the sequence is stale; reset/close the folder browser and clear duplicate notices on machine change.
     - **Membership verification after setup/clone/duplicate**: reload `/new-thread?machine=<reqMachine>` with `keep = res.project.path`, verify `projectEl.value === res.project.path` before showing `#nt-duplicate-notice` (otherwise show an inline error), preserve `#nt-message` draft and attachments, and collapse the setup panel on non-duplicate success.

2. **Projects page link (`viewer/pages/projects.html`, `viewer/pages/projects.js`)**:
   - Add a `New project / Clone` link (`/wheelchair/app/new?setup=new`, appending `&machine=<selected>` when a machine is selected) in the Projects page top bar / empty state.

### 4. Non-goals & boundaries

- Never scan, browse, or check duplicates outside `default_project_folder` (depth ≤ 3, realpath-contained) and the hub's known `saved_dirs` / `previous` project paths.
- Never support non-GitHub git hosts or create local-only repos without GitHub `origin`.
- Never configure `gh` authentication or SSH keys on behalf of the user.
- Update `machine/API.md`, `viewer/app/API.md`, and `machine/AGENTS.md` in the same change.

### 5. Targeted validation commands & affected existing tests

- New & updated machine tests (update `machine/test/service.test.js:1217-1225` for depth-3 contained scan; add `machine/test/projects-setup.test.js` with fake `git`/`gh` shims and `test-support/run-dir.js` temp dirs):
  - `node --test machine/test/projects-setup.test.js machine/test/service.test.js`
- New & updated hub API tests (update `viewer/test/helpers/app-machine.js` for new machine routes; add `viewer/test/project-setup.test.js`):
  - `node --test viewer/test/project-setup.test.js viewer/test/app-new-thread.test.js viewer/test/app-remove-project.test.js`
- Browser UI specs (update `viewer/test/app-new-thread.spec.js` for the collapsible tabbed setup panel and duplicate-on-save behavior; add `viewer/test/project-setup.spec.js`, and list it in `viewer/test/firefox-specs.js` since it checks phone overflow/scroll):
  - `npm --prefix viewer run test:browser -- project-setup.spec.js app-new-thread.spec.js`
- Name-guard check (selected by `test-support/test-map.json` for `machine/` and `viewer/` edits):
  - `node --test test-support/test/owner-name-guard.test.js`

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-11-29

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Save existing folder (`check-duplicate`) can never save a first-time folder because `findDuplicate` matches any on-disk `.git` | upheld | Restricted `findCatalogDuplicate` strictly to catalog candidates (§1.4, §1.7) |
| intent | major | `git add -A` + `gh repo create --push` on non-empty folder risks leaking `.env`/secrets | upheld | Superseded Decision 9 with Decision 11: empty folder commits `README.md` only; non-empty folder uses `--allow-empty` initial commit and leaves existing files uncommitted (§1.9) |
| intent | major | Clone fetches `isEmpty` from `gh repo view` but never acts on it; empty repo fails Start | upheld | Added Decision 13 & §1.8 step 2: refuse empty repos (`isEmpty` or missing `defaultBranchRef`) with 400 before touching disk |
| intent | minor | Init pointed at existing `.git` with no `origin` routes as duplicate and fails Start | upheld | Added Decision 13 & §1.9 step 2: return 409 when existing `.git` has no GitHub `origin` |
| intent | minor | Clone destination holding a different git repo routes to that unrelated repo | upheld | Fixed §1.4 & §1.8 step 4: Clone only treats destination `.git` as duplicate if `origin === slug`, else 409 |
| intent | minor | Mockup hint text (`Only git repositories in ...` and `If left blank:`) vs Spec inconsistency | upheld | Clarified §3.1 to keep `#nt-note` text and always show `#clone-hint` when `default_folder` is set |
| intent | major | Validation commands named nonexistent `app-threads.test.js` and omitted affected suites | upheld | Replaced §5 with exact real suites (`service.test.js`, `app-new-thread.test.js`, `app-remove-project.test.js`, `app-new-thread.spec.js`, `owner-name-guard.test.js`) |
| intent | minor | `npx --prefix viewer playwright test` from repo root omits `viewer/playwright.config.js` | upheld | Switched §5 to `npm --prefix viewer run test:browser -- project-setup.spec.js app-new-thread.spec.js` |
| mechanics | blocking | Save existing folder can never save first-time folder (`findDuplicate` matches uncatalogued `.git`) | upheld | Same fix as intent #1 (§1.4, §1.7) |
| mechanics | blocking | Clone selects unrelated repo at destination before comparing origin | upheld | Same fix as intent #5 (§1.4, §1.8 step 4) |
| mechanics | blocking | Scan and browse lack complete symlink containment boundary; conflicts with `service.test.js:1217-1224` | upheld | Added Decision 12 & `isWithinRoot` check on every scanned and browsed child realpath (§1.1, §1.3, §1.6) and named `service.test.js` + `machine/API.md` updates (§5) |
| mechanics | blocking | Destination validation lacks resolved-parent check, `.git` metadata protection, and hub-secret/field-whitelisting contract | upheld | Added `resolveDestination`, `isInsideGitMetadata`, hub-secret requirement, and hub field whitelisting (§1.1, §2.1) |
| mechanics | blocking | Non-empty folder `git add -A` publishes secrets | upheld | Same fix as intent #2 (Decision 11, §1.9) |
| mechanics | blocking | Concurrent setup requests lack serialization and rollback ownership | upheld | Added `withDestinationLock` and strict owned-artifact rollback (§1.5, §1.8, §1.9) |
| mechanics | major | Partial failure can strand local/remote state (pre-existing empty dir, created parents, remote created before push failed) | upheld | Defined per-phase owned-artifact rollback and `origin`-checked recovery (§1.8, §1.9) |
| mechanics | major | Clone/init timeout budget (140s) exceeds hub 120s socket timeout; subprocess tree not killed | upheld | Added 110s end-to-end machine deadline inside 120s hub timeout with POSIX process-group kill (§1.2, §1.8, §1.9, Decision 10) |
| mechanics | major | Empty GitHub repo clones and fails Start | upheld | Same fix as intent #3 (Decision 13, §1.8 step 2) |
| mechanics | major | `GH_HOST` not pinned to `github.com` and collision check does not distinguish 404 vs network/auth failure | upheld | Pinned `GH_HOST=github.com` on all `gh` calls and distinguished 404 vs error in `init` collision check (§1.2, §1.9) |
| mechanics | major | Hub can return a project not selectable by `newThread()` (depth/hidden/machine alias) | upheld | Added `ensureSelectable` checking actual `newThread()` membership + UI verification of `projectEl.value` (§2.3, §3.1) |
| mechanics | major | `POST /settings/saved-dirs` regresses on older machines (404) and changes HTTP 201 to 200 | upheld | Preserved HTTP 201 on normal save, HTTP 200 on duplicate, and 404 fallback on older machines (§2.5) |
| mechanics | major | Slow setup/browse responses can apply to wrong machine after picker change | upheld | Added `reqMachine` + monotonic sequence guard in `new.js` (§3.1) |
| mechanics | major | Validation omitted affected existing tests (`service.test.js`, `app-new-thread.spec.js`, `app-machine.js`, `owner-name-guard.test.js`) | upheld | Named all affected tests, fixture updates, and `owner-name-guard.test.js` in §5 |
| mechanics | major | Nonexistent `app-threads.test.js` and wrong Playwright invocation; Firefox spec list | upheld | Fixed commands in §5 and added `viewer/test/firefox-specs.js` requirement |
| mechanics | minor | Containment check fails when root is `/`; `/projects/browse` dispatch order vs `/projects` | upheld | Handled `rootReal === '/'` in `isWithinRoot` (§1.1) and ordered `/projects/browse`, `/projects/init`, `/projects/clone` before `/projects` (§2.1) |

### Round 2 — 2026-11-29

**Lanes:** pending

**Changed since Round 1:**
- Restricted `findCatalogDuplicate` strictly to accessible-folder catalog candidates (fixing first-time Save existing folder) and required origin equality for Clone destination matches (409 on unrelated repo).
- Replaced `git add -A` on non-empty folders with `--allow-empty` initial commit + UI notice (Decision 11); empty folders commit only `README.md`.
- Refused empty GitHub repos on Clone and existing local-only `.git` folders on Init (Decision 13).
- Added strict `isWithinRoot` realpath containment (including `/` root) for recursive scan, folder browser, and relative destinations, plus `.git` metadata protection, hub-secret/field-whitelisting contract, and `GH_HOST=github.com` pinning + 404 vs error distinction.
- Added `withDestinationLock` concurrency guard, owned-artifact rollback, partial-push recovery, and a 110s end-to-end deadline with process-group kill inside the 120s hub timeout.
- Added `ensureSelectable` hub membership guarantee, backward-compatible HTTP 201 / 404 fallback on `POST /settings/saved-dirs`, and stale-response machine guards in `new.js`.
- Fixed §5 validation commands, affected existing tests, `owner-name-guard.test.js`, and `firefox-specs.js`.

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
- 2026-11-29: Round 1 triaged (24 findings upheld across intent and mechanics; all resolved in Spec). Starting Round 2.
