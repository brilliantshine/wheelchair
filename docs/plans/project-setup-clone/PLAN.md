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
| 9 | (Superseded by Decision 11, then Decision 14) Initial commit behavior for non-empty folders. | Replaced to prevent secret leaks and missing-code worktrees. | defaulted |
| 10 | Use a 120-second machine-client timeout for `POST /v1/projects/init` and `POST /v1/projects/clone` (110s machine end-to-end deadline, 90s cap on primary git/gh subprocesses reserving 20s for termination, cleanup, and response), and a 15-second timeout for `GET /v1/projects`, `GET /v1/projects/browse`, and `POST /v1/projects/check-duplicate`. | Ensures machine operations finish or cancel cleanly before the hub socket times out; timed-out clones report a clear timeout error. | defaulted |
| 11 | (Superseded by Decision 14) Non-empty folder `--allow-empty` initial commit. | Superseded after Round 2 review raised that empty-commit threads would miss existing files. | review-round-1 |
| 12 | Confine `scanProjects` and `browse` strictly inside `realpath(root)` (never following symlinks that resolve outside the configured root), and update `machine/API.md` and `machine/test/service.test.js:1217-1225` to match. | Enforces the IDEA.md constraint that discovery and duplicate detection stay strictly within folders wheelchair can access. | review-round-1 |
| 13 | Refuse cloning empty GitHub repositories (`isEmpty: true` or missing `defaultBranchRef`) before touching disk, and refuse `init` on a folder that already has `.git` with no GitHub `origin` remote. | Normal threads require `origin/<default>` with at least one commit; refusing local-only `.git` also prevents accidentally pushing unknown local commit history. | review-round-1 |
| 14 | Supersedes Decision 11: New project requires an empty or brand-new folder (creates `README.md` with `# <repo-name>\n`, stages only `README.md`, commits `"Initial commit"` with `-c commit.gpgsign=false`, and pushes). If the chosen folder already contains files (and no `.git`), refuse with HTTP 409 advising the user to pick an empty folder or initialize/push it first and use Save existing folder. | Prevents accidental secret leaks (`.env`, credentials) and avoids starting threads with missing code. | user |
| 15 | Use plain `git clone <cloneUrl> <dest>` (never `gh repo clone`) and plain `git push -u origin main` (after `gh repo create <login>/<repoName> --<visibility>` + `git remote add origin <cloneUrl>`). | Guarantees the machine's normal `git` credentials work for Start (`git fetch origin`) and ensures fresh fork clones target their own `origin` rather than an upstream parent repo. | review-round-2 |
| 16 | Serialize setup/clone operations per machine on the hub (`hub.projectSetupInFlight` keyed by `pickerMachine`) and per destination on the machine, and keep duplicate routing simple (no `ls-remote` gate on duplicate matches; no automatic retry-push state machine after a failed post-create push). | Eliminates cross-operation lock-key races and keeps error recovery predictable without fragile remote-ownership heuristics. | review-round-3 |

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

Note on `mockup-new-*`: Per Decision 5, New project always creates a GitHub repository (omit the "Create a GitHub repository" checkbox and always show the **Repository visibility** select defaulting to `Private`, with `Public` as the second option). Per Decision 14, non-empty folders without `.git` are refused with an inline error in `#init-error`.

### 1. Machine-side project setup, cloning, browsing, and duplicate detection (`machine/lib/projects.js`, `machine/service.js`, `machine/API.md`, `machine/AGENTS.md`)

Create `machine/lib/projects.js` (registered in `machine/AGENTS.md` and `machine/API.md`) and wire its routes into `machine/service.js`. **All `/v1/projects*` routes require the hub secret (`x-wheelchair-machine-secret`), just like existing `/v1/projects` (`machine/service.js:2364`).**

1. **Path & containment helpers**:
   - `expandPath(value)`: expands `~` / `~/...` via `os.homedir()`, strips trailing slashes (preserving `/`). Rejects `~otheruser`.
   - `nameOk(name)`: `/^[A-Za-z0-9._-]+$/` and `!name.includes('..')` and `name !== '.'` and `name !== '..'`.
   - `isWithinRoot(rootReal, targetReal)`: returns `targetReal === rootReal || (rootReal === '/' ? targetReal.startsWith('/') : targetReal.startsWith(rootReal + path.sep))`.
   - `resolveNearestExistingReal(target)`: walks up from `target` until an existing path is found, resolves its `fsp.realpath()`, and rejoins the remaining non-existent segments.
   - `isInsideGitMetadata(target)`: checks that no path segment of `target` is `.git` and that walking up from the nearest existing ancestor does not pass through a `.git` directory or bare/git metadata dir (rejects setup writes inside `.git` metadata with HTTP 400).
   - `resolveDestination(raw, defaultFolder)`:
     - Rejects empty strings, NUL bytes, or paths inside `.git` metadata.
     - If `raw` is relative (does not start with `/` or `~`): rejects if any segment is `.` or `..` or starts with `.`; requires non-empty `defaultFolder` (else HTTP 400); resolves `rootReal = await fsp.realpath(expandPath(defaultFolder))`, joins `candidate = path.join(expandPath(defaultFolder), raw)`, and verifies `isWithinRoot(rootReal, await resolveNearestExistingReal(candidate))`.
     - If `raw` is absolute or `~/...`: `candidate = expandPath(raw)` (explicit user-entered destination, authorized by hub-authenticated browser request). Still rejects paths inside `.git` metadata.
     - Validates `nameOk(path.basename(candidate))` (else HTTP 400).

2. **GitHub URL parsing, pinned `gh`, and plain `git` execution**:
   - `parseGitHubRepo(input)` accepts trimmed strings in:
     - `https://github.com/<owner>/<repo>` or `http://github.com/<owner>/<repo>` (optional `.git` and/or trailing `/`) -> `protocol: 'https'`
     - `git@github.com:<owner>/<repo>` or `ssh://git@github.com/<owner>/<repo>` (optional `.git` and/or trailing `/`) -> `protocol: 'ssh'`
     - `<owner>/<repo>` shorthand (two segments, no scheme/host) -> `protocol: null`
   - Validates `<owner>` matches `/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/` and `<repo>` matches `/^[A-Za-z0-9._-]+$/` (not `.` or `..`, no `..`). Rejects non-GitHub hosts, extra path segments, query strings, fragments, or whitespace. Returns `{ owner, repo, slug: `${owner}/${repo}`.toLowerCase(), protocol }` or `null`.
   - Every `gh` subprocess runs with `env: { ...process.env, GH_HOST: 'github.com' }`.
   - `resolveGitProtocol(inputProtocol, runCmd, timeoutMs)`: if `inputProtocol` is `'ssh'` or `'https'`, returns it; otherwise runs `gh config get git_protocol --host github.com` (defaulting to `'https'` on error/other value).
   - `cloneUrlFor(nameWithOwner, protocol)`: `'ssh'` -> `git@github.com:${nameWithOwner}.git`, `'https'` -> `https://github.com/${nameWithOwner}.git`.
   - `runWithDeadline(cmd, args, opts)`: spawns with `detached: true` (POSIX) and enforces the caller's timeout; on timeout kills the process group (`process.kill(-child.pid, 'SIGTERM')`, escalating to `SIGKILL` after 2s) and returns `{ ok: false, timedOut: true, stderr }`.
   - `readGitHubOrigin(repoPath, runCmd)` runs `git -C <repoPath> remote get-url origin` and passes stdout through `parseGitHubRepo`, returning `slug` or `null`.

3. **Recursive accessible-folder discovery (`scanProjects(folder, maxDepth = 3)`)**:
   - Expands `folder`, requires an absolute existing directory, resolves `rootReal = await fsp.realpath(dir)`.
   - Walks subdirectories up to `maxDepth = 3` levels below `dir`:
     - Skips entries whose name starts with `.`, equals `node_modules`, or fails `nameOk(name)`.
     - Resolves `entryReal = await fsp.realpath(full)`; skips if `!isWithinRoot(rootReal, entryReal)` or if `entryReal` is already in the visited set.
     - If `full` contains `.git` (`fsp.lstat(path.join(full, '.git'))` succeeds), records `{ name: path.basename(full), path: full }` and **does not recurse inside it**.
     - Sorts results deterministically by `path`.
   - `GET /v1/projects?folder=<dir>&check=<dir>` in `machine/service.js` uses `scanProjects(dir, 3)` for `folder`, preserving `found`, `folder_error`, and `checked` response shapes. Update `machine/API.md` line 29 to document the depth-3 contained scan.

4. **Accessible-folder duplicate index (`findCatalogDuplicate({ defaultFolder, knownPaths, disconnectedPaths, targetPath, targetOrigin, pathFirst }, runCmd)`)**:
   - Builds candidates **strictly from accessible folders**:
     1. All repos returned by `scanProjects(defaultFolder, 3)` (when `defaultFolder` is non-empty and readable).
     2. Every path in `knownPaths` (saved dirs + previous ordinary thread paths supplied by the hub) that exists as a directory with `.git`.
   - Resolves `disconnectedSet` from `disconnectedPaths` (realpath + normalized path) and excludes any candidate in `disconnectedSet` so disconnected projects are never silently reconnected by origin matching.
   - Deduplicates candidates by `realpath` (falling back to normalized absolute path).
   - **Never treats an uncatalogued `targetPath` on disk as a catalog match.**
   - Matching:
     - Path match helper: resolves `targetReal` (via `fsp.realpath` if it exists, else `resolveNearestExistingReal`), matches candidate with `c.real === targetReal`.
     - Origin match helper: matches first candidate whose `readGitHubOrigin(c.path)` equals `targetOrigin`.
     - When `pathFirst` is true (used by `check-duplicate`): checks exact path match first, then origin match.
     - When `pathFirst` is false (used by `clone` and `init`): checks origin match first; for `clone`, a path match counts only if `readGitHubOrigin(c.path) === targetOrigin` (else Clone handles the occupied path as 409).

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
   - Body: `{ path, default_folder?, known_paths?, disconnected_paths? }`.
   - Expands `path`, verifies it is a valid git directory (same checks as `GET /v1/projects?check=`, else 400), reads `origin = await readGitHubOrigin(expandedPath)`.
   - Calls `findCatalogDuplicate({ defaultFolder: default_folder, knownPaths: known_paths, disconnectedPaths: disconnected_paths, targetPath: expandedPath, targetOrigin: origin, pathFirst: true })`.
   - Returns HTTP 200 `{ duplicate: true, reason, project }` if matched, else HTTP 200 `{ duplicate: false, path: expandedPath, origin }`.

8. **Clone from GitHub (`POST /v1/projects/clone`)** — machine deadline `110000`ms (primary `git clone` capped at `90000`ms, reserving 20s for termination/cleanup/response):
   - Body: `{ url, folder?, default_folder?, known_paths?, disconnected_paths? }`.
   - Steps:
     1. Parse `url` with `parseGitHubRepo(url)`. If `null`, return HTTP 400 `{ error: 'Enter a valid GitHub repository URL (e.g. https://github.com/owner/repo).' }`.
     2. Preflight via `gh repo view <owner>/<repo> --json nameWithOwner,isEmpty,defaultBranchRef` (timeout 15s).
        - On failure: return HTTP 400 with a plain message (`GitHub repository <owner>/<repo> was not found or is not accessible with this machine's gh login.`).
        - If `data.isEmpty === true || !data.defaultBranchRef`: return HTTP 400 `{ error: `GitHub repository ${data.nameWithOwner} is empty (no commits yet). Push an initial commit or use New project instead.` }`.
        - `slug = data.nameWithOwner.toLowerCase()`, `repoName = data.nameWithOwner.split('/')[1]`.
        - Determine `cloneUrl = cloneUrlFor(data.nameWithOwner, await resolveGitProtocol(parsed.protocol))`.
     3. Resolve `dest`:
        - If `folder` is empty/omitted: require `default_folder` (else HTTP 400 `'Set a default project folder in Settings or enter a destination folder.'`), `dest = await resolveDestination(repoName, default_folder)`.
        - Otherwise `dest = await resolveDestination(folder, default_folder)`.
     4. Acquire `withDestinationLock(await resolveNearestExistingReal(dest))`:
        - Run `findCatalogDuplicate({ defaultFolder: default_folder, knownPaths: known_paths, disconnectedPaths: disconnected_paths, targetPath: dest, targetOrigin: slug, pathFirst: false })`.
          - If matched: return HTTP 200 `{ duplicate: true, reason: match.reason, project: match.project }` without touching disk.
        - Check `dest` on disk:
          - If `dest` exists and has `.git`: read its origin. If `origin === slug`, return HTTP 200 `{ duplicate: true, reason: 'path', project: { path: dest, name: path.basename(dest), origin: slug } }`. Otherwise return HTTP 409 `{ error: `${dest} already contains a different git repository.` }`.
          - If `dest` exists as a file or non-empty directory: return HTTP 409 `{ error: `${dest} already exists and is not empty.` }`.
        - Track newly created parent directories (`createdParents`, created one level at a time) and whether `dest` pre-existed as an empty directory (`preExistingEmptyDir`).
        - Run plain `git clone <cloneUrl> <dest>` (never `gh repo clone`, so only `origin` is configured—forks target their own `origin`, never an upstream parent—and normal `git` credentials are verified immediately), timeout `min(90000, remainingBeforeReserve)`.
          - On failure: if `!preExistingEmptyDir`, remove `dest` and prune any empty `createdParents`; if `preExistingEmptyDir`, remove only entries created inside `dest`; if `res.timedOut`, return HTTP 504 `{ error: 'Clone timed out after 90 seconds. For very large repositories, clone it in a terminal and use Save existing folder.' }`; otherwise return HTTP 502 with the last stderr line.
        - Return HTTP 201 `{ duplicate: false, project: { path: dest, name: path.basename(dest), origin: slug } }`.

9. **New project from folder (`POST /v1/projects/init`)** — machine deadline `110000`ms (primary create/push capped at `90000`ms, reserving 20s for termination/cleanup/response):
   - Body: `{ path, visibility?, default_folder?, known_paths?, disconnected_paths? }`.
   - `visibility` must be `'private'` (default) or `'public'` (else HTTP 400).
   - Steps:
     1. Require non-empty `path`; `dest = await resolveDestination(path, default_folder)`.
     2. Acquire `withDestinationLock(await resolveNearestExistingReal(dest))`:
        - Verify `gh` login via `gh api user --jq .login` (timeout 15s). If it fails, return HTTP 400 `'GitHub CLI (gh) is not signed in on this machine.'`.
        - `repoName = path.basename(dest)`, `slug = `${login}/${repoName}`.toLowerCase()`.
        - Check if `dest` already exists on disk:
          - If not a directory: return HTTP 400 `{ error: `${dest} is not a directory.` }`.
          - If it has `.git`:
            - Read `origin = await readGitHubOrigin(dest)`.
            - If `!origin`: return HTTP 409 `{ error: `${dest} is already a git repository with no GitHub origin remote. Add a GitHub origin first, then use Save existing folder.` }`.
            - Return HTTP 200 `{ duplicate: true, reason: 'path', project: { path: dest, name: repoName, origin } }`.
          - If it has no `.git` and `(await fsp.readdir(dest)).length > 0`: return HTTP 409 `{ error: `${dest} already has files. Pick an empty or new folder, or initialize and push it first and use Save existing folder.` }` (Decision 14).
        - Check `findCatalogDuplicate({ defaultFolder: default_folder, knownPaths: known_paths, disconnectedPaths: disconnected_paths, targetPath: dest, targetOrigin: slug, pathFirst: false })`:
          - If matched: return HTTP 200 `{ duplicate: true, reason: match.reason, project: match.project }`.
        - Collision check via `gh repo view <login>/<repoName> --json nameWithOwner` (timeout 15s):
          - Exit 0: return HTTP 409 `{ error: `GitHub repository ${login}/${repoName} already exists. Use Clone from GitHub instead.` }`.
          - Non-zero with not-found stderr (`/not found|could not resolve to a repository|404/i`): proceed.
          - Any other error (network, timeout, auth): return HTTP 502 with stderr and abort BEFORE touching disk.
        - Determine `cloneUrl = cloneUrlFor(`${login}/${repoName}`, await resolveGitProtocol(null))`.
        - Track owned artifacts (`createdParents`, `createdDest`, `createdReadme`, `createdGit`):
          - Helper `rollbackLocal()`: removes `dest/.git` (if `createdGit`), `dest/README.md` (if `createdReadme`), `dest` (if `createdDest`), and prunes empty `createdParents`.
          - Local setup: if `dest` does not exist, create missing parents one level at a time, then `fsp.mkdir(dest)` (`createdDest = true`). Run `git init -b main` (`createdGit = true`), write `README.md` (`# ${repoName}\n`, `createdReadme = true`), check `git config user.name` / `user.email` (passing `-c user.name=wheelchair -c user.email=wheelchair@local` only if either is empty), run `git -C <dest> add -- README.md`, and `git -C <dest> -c commit.gpgsign=false commit -m "Initial commit"`. On any failure here, call `rollbackLocal()` and return HTTP 502 with the error.
          - Remote create: run `gh repo create <login>/<repoName> --<visibility>` (no `--source`, no `--push`), timeout `min(30000, remainingBeforeReserve)`. On failure, call `rollbackLocal()` and return HTTP 504 (if timed out, naming `https://github.com/${login}/${repoName}` to check on GitHub) or HTTP 502 with stderr.
          - Wire remote & push: run `git -C <dest> remote add origin <cloneUrl>` and plain `git -C <dest> push -u origin main` (timeout `min(60000, remainingBeforeReserve)`). On failure, leave local `.git` intact and return HTTP 502 with a plain message naming `https://github.com/${login}/${repoName}`, `${dest}`, and git's stderr so the user can fix git access and push.
        - Return HTTP 201 `{ duplicate: false, project: { path: dest, name: repoName, origin: slug } }`.

### 2. Hub routes (`viewer/app/routes.js`, `viewer/app/API.md`)

1. **Route dispatch, whitelisting, and per-machine concurrency guard**:
   - Register `GET /projects/browse`, `POST /projects/init`, and `POST /projects/clone` BEFORE the existing `/projects` catalog handler in `viewer/app/routes.js` (or match `/projects` strictly).
   - The hub forwards ONLY whitelisted browser fields (`path`, `url`, `folder`, `visibility`) and always computes `default_folder`, `known_paths`, and `disconnected_paths` itself from hub settings and thread state.
   - Maintain an in-memory `Set` on the hub (`hub.projectSetupInFlight`, keyed by `pickerMachine`) held across the machine call AND `ensureSelectable` catalog update for both `POST /projects/init` and `POST /projects/clone`, returning HTTP 409 `{ error: 'Another project setup or clone is already in progress on this machine.' }` if a concurrent request arrives for the same machine (Decision 16).

2. **Canonical picker machine helper (`pickerMachineName(hub, machine)`)**:
   - Resolves `machine` via `hub.state.resolveMachine` (404 if unknown). If it resolves to the same machine as `'hub'`, returns `'hub'` (matching `newThread()` at `viewer/app/routes.js:248-251`); otherwise returns `machine`.
   - `knownProjectPaths(hub, machine)` collects all `saved_dirs` whose resolved machine equals `known` + previous non-special thread project paths on `known`, excluding `disconnected_projects` for that canonical machine (deduplicated).
   - `disconnectedProjectPaths(hub, machine)` returns the list of `disconnected_projects` paths for that canonical machine.
   - `ensureSelectable(hub, pickerMachine, project)`:
     - Removes `{ canonicalMachine, project.path }` from `disconnected_projects` if present.
     - Calls `newThread(hub, pickerMachine)` to check whether `normalizeProjectPath(project.path)` is already present in `found`, `saved`, or `previous`.
     - If not present, auto-adds `{ name: uniqueSavedName, path: normalizeProjectPath(project.path), machine: pickerMachine }` to `saved_dirs` (disambiguating `project.name` with `-2`, `-3`, ... if that name is taken on `pickerMachine`).

3. **`GET /projects/browse?machine=<m>&path=<dir>`**:
   - Resolves `pickerMachine = await pickerMachineName(hub, machine)`.
   - Reads `default_project_folder` from settings; if empty, returns HTTP 400 `{ error: 'Set a default project folder in Settings first.' }`.
   - Calls machine `GET /v1/projects/browse?root=<default_project_folder>&path=<path>` with timeout `15000`.

4. **`POST /projects/init` and `POST /projects/clone`**:
   - Resolves `pickerMachine = await pickerMachineName(hub, machine)`, loads `default_project_folder`, `known_paths`, and `disconnected_paths`.
   - Acquires `hub.projectSetupInFlight` lock for `pickerMachine`, forwards to machine `POST /v1/projects/init` or `POST /v1/projects/clone` with timeout `120000`.
   - Calls `ensureSelectable(hub, pickerMachine, res.project)`.
   - Returns HTTP 200 (when `res.duplicate`) or HTTP 201 (when `!res.duplicate`) with `{ duplicate, reason?, project }`.

5. **`POST /settings/saved-dirs`** (backward-compatible duplicate check & exact-path reconnect):
   - Preserves HTTP `201` on a normal new save (matching `viewer/app/API.md:54` and existing tests).
   - After `checkProject` succeeds:
     - First check if `{ canonicalMachine, normalizeProjectPath(checked.path) }` is currently in `disconnected_projects`. If so, reconnect that exact path as before (remove from `disconnected_projects`, save it, return HTTP 201 `{ duplicate: false, saved }`) without routing to a different clone of the same repo.
     - Otherwise call machine `POST /v1/projects/check-duplicate` (timeout `15000`) with `{ path: checked.path, default_folder: value.default_project_folder, known_paths, disconnected_paths }`.
     - If the machine returns `404` (older machine service without the route), proceed with the existing save behavior.
     - If `{ duplicate: true, reason, project }`: routing a second clone of an already-accessible repo to the existing copy is intentional; call `ensureSelectable(hub, pickerMachine, project)`, do NOT add a duplicate entry to `saved_dirs`, and return HTTP 200 `{ duplicate: true, reason, project, saved: currentSaved }`.
     - Otherwise save as before and return HTTP 201 `{ duplicate: false, saved }`.

6. **`GET /new-thread?machine=`**:
   - Calls machine `GET /v1/projects?folder=...` with timeout `15000` (depth-3 scan).

### 3. UI (`viewer/pages/new.html`, `viewer/pages/new.css`, `viewer/pages/new.js`, `viewer/pages/projects.html`, `viewer/pages/projects.js`)

1. **New thread screen (`viewer/pages/new.html`, `new.css`, `new.js`)**:
   - Match the 8 agreed mockups (omitting the "Create a GitHub repository" checkbox per Decision 5):
     - Keep `#nt-note` text (`Only git repositories in <default_folder> are listed.`). Disambiguate `found` items that share a basename (showing relative/parent path) just like `previous`.
     - Add `#nt-duplicate-notice` directly below the Project field (hidden by default): displays `Duplicate detected`, plain explanation (`This repository already exists on this machine and has been selected for you.` or `This folder is already a project on this machine and has been selected for you.`), monospace path, and link `Open its Projects page` (`/wheelchair/app/projects?machine=<m>&project=<path>`). Clears when the user manually changes Machine or Project.
     - Collapsible **Add or set up a project** card (`<section class="setup">`) with header toggle (collapsed by default when projects exist, expanded automatically when the machine has 0 projects or `?setup=new|clone|saved` is in the URL) and 3 tabs:
       - **New project**: `#init-path` input + `Browse…` button, `#init-visibility` select (`Private` / `Public`, default `Private`), `#init-go` button (`Initialize git & set up project`), `#init-error` alert.
       - **Clone from GitHub**: `#clone-url` input, `#clone-folder` optional input + `Browse…` button, live `#clone-hint` (`If left blank: <default_folder>/<repo>` — always visible when `default_folder` is set, substituting `<repo>` with the parsed repo name as the user types a valid URL; when `default_folder` is empty, explains to set a default folder in Settings or enter a path), `#clone-go` button (`Clone`), `#clone-error` alert.
       - **Save existing folder**: existing `#saved-list`, `#saved-empty`, `#add-form`, `#add-name`, `#add-path`, `#add-go`, `#add-error`. When `POST /settings/saved-dirs` returns `{ duplicate: true, project }`, reloads with `keep = project.path` and shows `#nt-duplicate-notice`.
     - **Inline Folder Browser** (opened by `Browse…`): backed by `GET /projects/browse?machine=<m>&path=<dir>`, shows current path, `Up` button (when `parent` is non-null), subdirectory list (with `git` badge on git repos), and `Use this folder` button.
     - **Stale-response guard inside `load()` and across completion**: increment `setupSeq` and `browseSeq` on every `machineEl` `change` event (also closing the folder browser and clearing `#nt-duplicate-notice`). Disable all three setup submit buttons (`#init-go`, `#clone-go`, `#add-go`) while any setup/clone/save is in flight. Capture `reqMachine = state.machine` and `const seq = ++setupSeq` before every request; pass `seq` into `load(keep, expectedSetupSeq)` so `load()` checks `(expectedSetupSeq == null || expectedSetupSeq === setupSeq)` BEFORE updating `state` or calling `fillProjects(keep)`, and re-check `seq === setupSeq && machineEl.value === reqMachine` after `await load(...)` before showing `#nt-duplicate-notice`, clearing inputs, or collapsing the setup panel.
     - **Membership verification**: after `await load(res.project.path, seq)` passes the stale guard, verify `projectEl.value === res.project.path` before showing `#nt-duplicate-notice` (otherwise show an inline error), preserve `#nt-message` draft and attachments, and collapse the setup panel on non-duplicate success.

2. **Projects page link (`viewer/pages/projects.html`, `viewer/pages/projects.js`)**:
   - Add a `New project / Clone` link (`/wheelchair/app/new?setup=new`, appending `&machine=<selected>` when a machine is selected) in the Projects page top bar / empty state.

### 4. Non-goals & boundaries

- Never scan, browse, or check duplicates outside `default_project_folder` (depth ≤ 3, realpath-contained) and the hub's known `saved_dirs` / `previous` project paths.
- Never support non-GitHub git hosts or create local-only repos without GitHub `origin`.
- Never configure `gh` authentication or SSH keys on behalf of the user.
- Update `machine/API.md`, `viewer/app/API.md`, and `machine/AGENTS.md` in the same change.

### 5. Targeted validation commands & affected existing tests

- New & updated machine tests (update `machine/test/service.test.js:1217-1225` for depth-3 contained scan; add `machine/test/projects-setup.test.js` with fake `git`/`gh` shims including fork clone origin-only check, plain `git` auth check, and `test-support/run-dir.js` temp dirs):
  - `node --test machine/test/projects-setup.test.js machine/test/service.test.js`
- Name-guard check (selected by `test-support/test-map.json` for `machine/` and `viewer/` edits):
  - `node --test machine/test/name-guard.test.js`
- New & updated hub API tests (update `viewer/test/helpers/app-machine.js` for new machine routes; add `viewer/test/project-setup.test.js`):
  - `node --test viewer/test/project-setup.test.js viewer/test/app-new-thread.test.js viewer/test/app-remove-project.test.js`
- Browser UI specs (update `viewer/test/app-new-thread.spec.js` for the collapsible tabbed setup panel and duplicate-on-save behavior; add `viewer/test/project-setup.spec.js`; list BOTH `project-setup.spec.js` and `app-new-thread.spec.js` in `viewer/test/firefox-specs.js` since both assert horizontal overflow/scroll):
  - `npm --prefix viewer run test:browser -- project-setup.spec.js app-new-thread.spec.js`

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| Machine-service restart or crash during the ~1s window between `git init` and `origin` being added leaves a local `.git` without `origin` that a retry refuses as an existing local-only repo | Rare path per `realism.md` (requires service crash inside a sub-second window of a single setup call); the user can remove the empty folder or pick a fresh name. | review-round-2 |
| Synchronous `git clone` is capped at 90s (inside the 120s hub call timeout); very large repositories or very slow links time out with HTTP 504 | Explicitly accepted limit for v1: timed-out clones clean up partial directories and return a clear message telling the user to clone in a terminal and use Save existing folder. | review-round-3 |
| A failure or timeout after `gh repo create` succeeds (before `git push -u origin main` finishes) leaves an empty remote on GitHub and a local repo that the user pushes manually | Rare path per `realism.md` (requires network/auth failure right after `gh` succeeded); leaving `.git` intact and returning a clear error naming the remote URL and folder avoids fragile auto-push ownership heuristics. | review-round-3 |
| Pre-existing fork checkouts cloned outside wheelchair with `gh repo clone` may still have `gh-resolved` pointing at the upstream parent when routed to as a duplicate | Wheelchair guarantees fresh clones use plain `git clone` (origin-only) and does not mutate git config on pre-existing user-cloned repositories. | review-round-3 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-11-29

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Save existing folder (`check-duplicate`) can never save a first-time folder | upheld | Restricted `findCatalogDuplicate` strictly to catalog candidates (§1.4, §1.7) |
| intent | major | `git add -A` + `gh repo create --push` on non-empty folder risks leaking secrets | upheld | Superseded by Decision 14 (require empty or new folder) |
| intent | major | Clone fetches `isEmpty` from `gh repo view` but never acts on it | upheld | Added Decision 13 & §1.8 step 2: refuse empty repos with 400 |
| intent | minor | Init pointed at existing `.git` with no `origin` routes as duplicate | upheld | Added Decision 13 & §1.9 step 2: return 409 |
| intent | minor | Clone destination holding a different git repo routes to unrelated repo | upheld | Fixed §1.4 & §1.8 step 4: 409 on different repo |
| intent | minor | Mockup hint text vs Spec inconsistency | upheld | Clarified §3.1 |
| intent | major | Validation commands named nonexistent `app-threads.test.js` and omitted affected suites | upheld | Replaced §5 with real affected suites |
| intent | minor | `npx --prefix viewer playwright test` from repo root omits `viewer/playwright.config.js` | upheld | Switched §5 to `npm --prefix viewer run test:browser -- ...` |
| mechanics | blocking | Save existing folder can never save first-time folder | upheld | Same fix as intent #1 |
| mechanics | blocking | Clone selects unrelated repo at destination before comparing origin | upheld | Same fix as intent #5 |
| mechanics | blocking | Scan and browse lack complete symlink containment boundary | upheld | Added Decision 12 & `isWithinRoot` check on every child realpath |
| mechanics | blocking | Destination validation lacks resolved-parent check, `.git` metadata protection, and hub-secret/field-whitelisting contract | upheld | Added `resolveDestination`, `isInsideGitMetadata`, hub-secret requirement, and hub field whitelisting |
| mechanics | blocking | Non-empty folder `git add -A` publishes secrets | upheld | Same fix as intent #2 (Decision 14) |
| mechanics | blocking | Concurrent setup requests lack serialization and rollback ownership | upheld | Added `withDestinationLock` and strict owned-artifact rollback |
| mechanics | major | Partial failure can strand local/remote state | upheld | Defined per-phase owned-artifact rollback |
| mechanics | major | Clone/init timeout budget exceeds hub 120s socket timeout; subprocess tree not killed | upheld | Added 110s machine deadline with POSIX process-group kill |
| mechanics | major | Empty GitHub repo clones and fails Start | upheld | Same fix as intent #3 |
| mechanics | major | `GH_HOST` not pinned to `github.com` and collision check does not distinguish 404 vs error | upheld | Pinned `GH_HOST=github.com` and distinguished 404 vs error |
| mechanics | major | Hub can return a project not selectable by `newThread()` | upheld | Added `ensureSelectable` + UI verification |
| mechanics | major | `POST /settings/saved-dirs` regresses on older machines (404) and changes HTTP 201 to 200 | upheld | Preserved HTTP 201 on normal save, HTTP 200 on duplicate, and 404 fallback |
| mechanics | major | Slow setup/browse responses can apply to wrong machine after picker change | upheld | Added `reqMachine` + sequence guard in `new.js` |
| mechanics | major | Validation omitted affected existing tests | upheld | Named all affected tests and fixture updates in §5 |
| mechanics | major | Nonexistent `app-threads.test.js` and wrong Playwright invocation; Firefox spec list | upheld | Fixed commands in §5 and added `viewer/test/firefox-specs.js` |
| mechanics | minor | Containment check fails when root is `/`; `/projects/browse` dispatch order | upheld | Handled `rootReal === '/'` and ordered new routes before `/projects` |

### Round 2 — 2026-11-29

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 1:** See Round 1 resolutions above.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Decision 11 empty commit on non-empty folder leaves user's files absent from thread worktrees | user-decision | Asked Collin; he chose "Require an empty or new folder" (Decision 14, §1.9) |
| intent | minor | Decision 13 refuses `init` on existing `.git` with no `origin` | declined | Deliberate safety boundary: pushing unknown existing local commit history risks leaking secrets |
| intent | minor | Failed push retry returns `duplicate: true` for unpushed remote | upheld | Simplified in Round 3 (Decision 16) and recorded post-create push failure in Accepted Risks |
| intent | minor | Mockup checkbox and `#nt-init-note` divergence | upheld | Clarified Mockups note (checkbox omitted per Decision 5; `#nt-init-note` removed per Decision 14) |
| intent | minor | Save existing folder routing second clone by origin should be stated as intentional | upheld | Stated explicitly in §2.5 |
| mechanics | blocking | `gh repo clone` / `gh repo create --push` use `gh` credential helper while Start runs plain `git fetch origin` | upheld | Switched to plain `git clone` and plain `git push -u origin main` (Decision 15) |
| mechanics | blocking | `gh repo clone` on a fork sets parent repo as `gh`'s default PR target | upheld | Switched to plain `git clone <cloneUrl>` (origin-only, Decision 15) |
| mechanics | blocking | Failed/timed-out `gh repo create --push` can leave remote without local `origin` | upheld | Separated `gh repo create` -> `git remote add origin` -> `git push -u origin main` |
| mechanics | blocking | Duplicate return skips remote readiness check | upheld | Initially added `checkOriginReady`, then simplified in Round 3 (Decision 16) to match Save existing folder |
| mechanics | major | 110s budget left no reserve for process kill, recovery, and response | upheld | Capped primary subprocesses at 90s inside 110s machine deadline / 120s hub timeout |
| mechanics | major | Machine-service restart during setup loses in-memory lock/ownership | accepted-risk | Rare path per `realism.md`; recorded in Accepted Risks |
| mechanics | major | Two concurrent Clone requests for same repo at different destinations can race | upheld | Upgraded to per-machine lock `hub.projectSetupInFlight` in Round 3 (Decision 16) |
| mechanics | major | Save existing folder origin match can beat exact-path reconnect of disconnected project | upheld | Checked exact disconnected path first in `POST /settings/saved-dirs` |
| mechanics | major | `ensureSelectable` used raw request machine string instead of canonical picker name (`hub`) | upheld | Added `pickerMachineName` mapping hub hostname to `'hub'` |
| mechanics | major | Stale-response guard did not cover `load()` reload completion | upheld | Moved stale-response guard inside `load()` in Round 3 (§3.1) |
| mechanics | minor | Non-empty Init notice omitted missing-files consequence on Start | upheld | Resolved by Decision 14 (non-empty folders refused; notice removed) |
| mechanics | blocking | Name-guard command named nonexistent `test-support/test/owner-name-guard.test.js` | upheld | Fixed §5 to `node --test machine/test/name-guard.test.js` |
| mechanics | minor | `app-new-thread.spec.js` omitted from `viewer/test/firefox-specs.js` | upheld | Added both `project-setup.spec.js` and `app-new-thread.spec.js` to `viewer/test/firefox-specs.js` |

### Round 3 — 2026-11-29

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 2:** See Round 2 resolutions above.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | 90s clone timeout returns unhelpful last stderr line and undocumented size limit | upheld | Return HTTP 504 with clear 90s timeout message advising terminal clone + Save existing folder (§1.8), and recorded synchronous 90s limit in Accepted Risks |
| intent | minor | Duplicate routing blocked by `checkOriginReady` on network blip, inconsistent with Save existing folder | upheld | Cut `checkOriginReady` from duplicate routing (Decision 16, §1.8, §1.9) |
| intent | minor | Rare path: Init lock keyed by destination path rather than repo name | upheld | Switched hub lock to per-machine `hub.projectSetupInFlight` (Decision 16, §2.1) |
| intent | minor | Wrong error wording for empty non-user origin | upheld | Removed along with the over-engineered retry-resume branch (Decision 16, §1.9) |
| mechanics | blocking | Init retry-resume pushes arbitrary local `main` on any same-slug empty origin without ownership/visibility check | upheld | Cut automatic retry-resume push entirely (Decision 16, §1.9); post-create push failure leaves `.git` intact with clear manual-push error (Accepted Risks) |
| mechanics | blocking | Failed-create 5s probe confuses unknown outcome / competing repo with owned creation | upheld | Cut 5s create-failure probe (Decision 16, §1.9); failed `gh repo create` rolls back local files and returns 502/504 naming the repo if timed out (Accepted Risks) |
| mechanics | major | Init lacked rollback for failed `git add`/`commit` (e.g. GPG signing) or `remote add` | upheld | Added `-c commit.gpgsign=false`, explicit `rollbackLocal()` for all local git failures before `gh repo create`, and clear 502 after `gh repo create` (§1.9) |
| mechanics | major | Pre-existing fork cloned with `gh repo clone` outside wheelchair still has upstream PR target when routed to as duplicate | accepted-risk | Wheelchair guarantees fresh clones are origin-only and does not mutate git config on pre-existing user-cloned repos (Accepted Risks) |
| mechanics | major | `ls-remote --heads` can pass single-branch checkout whose default branch Start can't fetch | upheld | Cut `checkOriginReady` from duplicate routing (Decision 16); fresh clones use plain `git clone` |
| mechanics | major | Init and Clone used different hub lock keys (`slug` vs path) | upheld | Unified hub lock to per-machine `hub.projectSetupInFlight` (Decision 16, §2.1) |
| mechanics | major | Saving another checkout can match a disconnected copy via scan/previous and silently reconnect it | upheld | Excluded `disconnected_paths` from `known_paths` and from `findCatalogDuplicate` candidates (§1.4, §2.2, §2.5) |
| mechanics | major | Post-`load()` guard ran after `load()` already mutated the project picker | upheld | Disabled all setup submit buttons during in-flight setup and moved `expectedSetupSeq === setupSeq` guard inside `load()` before applying catalog response (§3.1) |

### Round 4 — 2026-11-29

**Lanes:** pending

**Changed since Round 3:**
- Cut the over-engineered Init retry-resume push, 5s create-failure probe, and duplicate-routing `checkOriginReady` gate (Decision 16); recorded post-create push failure, >90s synchronous clone limit, and pre-existing `gh repo clone` fork config in Accepted Risks.
- Added `-c commit.gpgsign=false` and explicit `rollbackLocal()` for all local git failures before `gh repo create`, and HTTP 504 with a clear 90s timeout message on `git clone` timeout (§1.8, §1.9).
- Unified hub concurrency guard to a per-machine lock `hub.projectSetupInFlight` for both Init and Clone (§2.1).
- Excluded `disconnected_paths` from `known_paths` and `findCatalogDuplicate` so saving a different checkout never silently reconnects a disconnected project (§1.4, §2.2, §2.5).
- Disabled all setup submit buttons during in-flight setup and moved the `expectedSetupSeq === setupSeq` guard inside `load()` before mutating the picker (§3.1).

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
- 2026-11-29: Round 2 triaged (1 user-decision settled as Decision 14, 15 upheld, 1 declined, 1 rare-path accepted-risk). Starting Round 3.
- 2026-11-29: Round 3 triaged (11 upheld, 1 accepted-risk; simplified Init/duplicate-routing per Decision 16). Starting Round 4.
