---
slug: smoother-install
status: ready-for-review
created: 2026-11-30
---

# One-command installer for wheelchair

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

*(None — all settled.)*

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Skip UI mockups; this feature is a terminal bootstrap script and README update with no app UI changes. | No visible app screens are added or changed. | defaulted |
| 2 | Place the bootstrap script at `install/bootstrap.sh` and expose it as a one-line `curl` command at the top of `README.md`, keeping manual instructions below. | Fits the existing `install/` directory layout (`AGENTS.md`) without cluttering the repo root, and keeps existing manual docs intact. | defaulted |
| 3 | Make re-running the bootstrap script idempotent: skip already-installed tools (with Node >= 20), reuse an existing wheelchair clone, and skip already-authenticated `gh`/Tailscale. | Matches IDEA.md's "What good looks like" so stopping halfway and re-running always recovers cleanly. | defaulted |
| 4 | Run `./install.sh --serve` from the bootstrap script so the app and machine services are started automatically. | New users running the one-command installer want the app up and reachable from their browser/phone. | defaulted |
| 5 | Support Debian/Ubuntu (including WSL2) via `apt` and macOS via Homebrew (`brew`); on other Linux distributions, print clear manual install instructions for any missing dependencies and exit non-zero without breaking anything. | Covers the platforms wheelchair documents and tests (including macOS CI) without maintaining untested Fedora/Arch package recipes. | user |
| 6 | Keep `install.sh --serve` exit behavior unchanged when Tailscale is missing/unauthenticated (existing fixtures `tailscale_missing` and `tailscale_empty_name` in `install/test/run.sh:577-594` rely on it), and verify Tailscale readiness in `install/bootstrap.sh` instead. | Preserves existing `install.sh` contracts while ensuring the one-command bootstrapper never silently finishes without serving. | defaulted |
| 7 | Use `https://github.com/brilliantshine/wheelchair.git` as the default clone URL and `https://raw.githubusercontent.com/brilliantshine/wheelchair/main/install/bootstrap.sh` in the README one-liner (overridable via `WHEELCHAIR_REPO_URL` for testing/forks). | Matches `git remote get-url origin`. | defaulted |
| 8 | Run `gh` and Tailscale sign-ins inline during the bootstrap script when not already authenticated, then continue straight into `./install.sh --serve`. | Keeps first-time setup to one uninterrupted run while still recovering cleanly if stopped and re-run. | user |
| 9 | Clone wheelchair into `~/wheelchair` by default, overridable via `--dir <path>` or `WHEELCHAIR_DIR`. | Easy to find, avoids `/mnt/c` on WSL2, and avoids an extra interactive prompt. | user |
| 10 | Reuse an existing wheelchair clone without running `git pull` (superseding any pull behavior in Decision 3); if invoked without `--dir`/`WHEELCHAIR_DIR` from inside an existing canonical wheelchair checkout, reuse that checkout instead of cloning a second copy. | Matches IDEA.md's non-goal ("not changing how existing clones update") and prevents overwriting developer branches or creating duplicate clones. | review-round-1 |
| 11 | Install Node 22 LTS (`setup_22.x`) on Debian/Ubuntu when Node is missing or < 20, while keeping the `>= 20` floor. | Node 20 reached EOL on 2026-04-30; Node 22 LTS is the active supported LTS matching macOS Homebrew. | review-round-1 |
| 12 | Refuse running `install/bootstrap.sh` as `root` (UID 0), refuse install paths containing whitespace (systemd `ExecStart` in `install.sh:455,468` is unquoted), and download remote scripts to a temp file before running with `sudo` instead of piping into `sudo`. | Prevents root-owned `/root` installs, broken systemd units, and `/dev/tty` redirection clobbering piped script stdin. | review-round-1 |

## Spec

### 1. Bootstrap script (`install/bootstrap.sh`)

Create an executable Bash script `install/bootstrap.sh` (`#!/usr/bin/env bash`, `set -euo pipefail`) that is **Bash 3.2+ compatible** (no associative arrays, `mapfile`/`readarray`, `${var,,}`, or `|&`, so it runs on macOS's default `/bin/bash` as well as Linux). Clean up any temporary files created during the run via a `trap` on `EXIT`.

#### Arguments and environment variables
- `--dir <path>`: target clone directory (overrides `WHEELCHAIR_DIR`).
- `-h` / `--help`: print short usage and exit 0.
- Missing value after `--dir` or any unknown flag: print usage to stderr and exit 2.
- Default target directory resolution (when neither `--dir` nor `WHEELCHAIR_DIR` is set):
  - If the current working directory (`$PWD`) is already a canonical wheelchair checkout (passes the wheelchair checkout check below and is not a worktree), reuse `$PWD` and print a note naming that path.
  - Otherwise default to `$HOME/wheelchair`.
- Environment overrides:
  - `WHEELCHAIR_DIR`: target clone directory (overridden by `--dir`).
  - `WHEELCHAIR_REPO_URL`: git clone URL (default `https://github.com/brilliantshine/wheelchair.git`).
  - `WHEELCHAIR_BRANCH`: optional branch passed to `git clone --branch` when set.
  - Testing seams (matching `install.sh` conventions):
    - `WHEELCHAIR_PLATFORM`: overrides `uname -s` (`Linux` or `Darwin`).
    - `WHEELCHAIR_TAILSCALE_APP`: overrides `/Applications/Tailscale.app/Contents/MacOS/Tailscale`.
    - `WHEELCHAIR_SYSTEMD_RUN_DIR`: overrides `/run/systemd/system`.
    - `WHEELCHAIR_WSL_ENV`: `1` forces WSL2 detection, `0` disables it; when unset, detect WSL2 via `WSL_DISTRO_NAME` being non-empty or `/proc/version` containing `microsoft` (case-insensitive).
    - `WHEELCHAIR_BOOTSTRAP_TTY`: `1` treats the session as interactive (without opening `/dev/tty`), `0` treats it as non-interactive; when unset, interactive means `[ -t 0 ] || (exec 3</dev/tty) 2>/dev/null` (actually testing that `/dev/tty` can be opened, not just `[ -r /dev/tty ]`).
    - `WHEELCHAIR_EUID`: overrides `id -u` for root-refusal testing.
    - `WHEELCHAIR_NODESOURCE_URL` / `WHEELCHAIR_TAILSCALE_INSTALL_URL` / `WHEELCHAIR_HOMEBREW_INSTALL_URL`: optional URL overrides for fixture testing (defaulting to the official URLs below).

#### Interactive input handling (pipe-safe)
- Helper `has_tty`: returns 0 if `WHEELCHAIR_BOOTSTRAP_TTY=1`; returns 1 if `WHEELCHAIR_BOOTSTRAP_TTY=0`; otherwise returns 0 iff `[ -t 0 ] || (exec 3</dev/tty) 2>/dev/null`.
- Helper `run_interactive <cmd...>`: runs `"$@"` directly when `[ -t 0 ]` or `WHEELCHAIR_BOOTSTRAP_TTY=1`; when `! [ -t 0 ]` and `has_tty` is true (and `WHEELCHAIR_BOOTSTRAP_TTY` is unset), runs `"$@" </dev/tty`. Never redirects stdin when `WHEELCHAIR_BOOTSTRAP_TTY=0` or when `has_tty` is false.
- Helper `run_sudo <cmd...>`: never pipes script content into `sudo`; runs `run_interactive sudo "$@"` (requiring `command -v sudo`, exiting 1 with a clear message if `sudo` is missing). All remote installer scripts (NodeSource, Tailscale) are downloaded to a temp file with `curl -fsSL <url> -o "$tmp"` first, verified non-empty, and then executed via `run_sudo bash "$tmp"` or `run_sudo sh "$tmp"` so piped stdin is never clobbered.

#### Step 1: Invoking-user, platform, path, and systemd pre-checks
1. **Refuse root:** check `${WHEELCHAIR_EUID:-$(id -u)}`. If `0`, print `"Run this installer as your normal user, not as root/sudo. It will prompt for sudo only when installing system packages."` to stderr and exit 1 before making any changes.
2. **Platform check:** read platform via `${WHEELCHAIR_PLATFORM:-$(uname -s)}`. If neither `Linux` nor `Darwin`, print a plain error naming the unsupported OS and pointing to `README.md`, and exit 1.
3. **Target path resolution and validation:**
   - Reject any target path containing whitespace (`[[:space:]]`) with a clear error explaining that spaces in the install path are not supported by systemd service units, and exit 1.
   - Resolve the physical path of `$target_dir` before cloning or reusing by walking up to its nearest existing ancestor directory, resolving that ancestor with `cd "$ancestor" && pwd -P`, and re-appending the remaining path suffix.
   - **Protected worktree path check (matching `install/guard.sh:15-31`):** unless `WHEELCHAIR_ALLOW_WORKTREE=1`, resolve `$HOME/.local/state/wheelchair/worktrees` (if it exists) with `pwd -P` and refuse if the resolved `$target_dir` equals or is inside that directory, exiting 1 with a clear message.
   - **WSL2 checks (when `Linux` and WSL2 detected):**
     - Refuse if the resolved physical `$target_dir` equals `/mnt/[a-zA-Z]` or starts with `/mnt/[a-zA-Z]/` (catches literal `/mnt/c/...`, relative paths from a Windows-drive CWD, and symlinks pointing into `/mnt/...`), explaining that Windows drives break git and file permissions and recommending `~/wheelchair`, exit 1.
     - Check `[ -d "${WHEELCHAIR_SYSTEMD_RUN_DIR:-/run/systemd/system}" ]`. If absent, print the exact `/etc/wsl.conf` snippet (`[boot]` / `systemd=true`) and `wsl --shutdown` instructions and exit 1.
   - **Linux systemd check (non-WSL2):** if `Linux` (non-WSL2) and `[ ! -d "${WHEELCHAIR_SYSTEMD_RUN_DIR:-/run/systemd/system}" ]`, print a clear error explaining that wheelchair's serving setup requires systemd on Linux and exit 1.

#### Step 2: Dependency check and installation
Required tools:
- `git` (must be actually usable: `command -v git >/dev/null 2>&1 && git --version >/dev/null 2>&1` — on macOS, also check `xcode-select -p >/dev/null 2>&1` first so Apple's stub `/usr/bin/git` launcher does not look installed)
- `curl`, `tmux`, `python3`, `gh`
- `node` (major version >= 20) AND `npm`
- `tailscale` (found via `command -v tailscale`, or on `Darwin` via `-x "${WHEELCHAIR_TAILSCALE_APP:-/Applications/Tailscale.app/Contents/MacOS/Tailscale}"`)

- Helper `node_ok`: returns 0 iff `command -v node >/dev/null 2>&1` AND `command -v npm >/dev/null 2>&1` AND `node -e 'process.stdout.write(process.versions.node)'` outputs a numeric version with major >= 20.
- **Fast path (idempotent):** on `Darwin`, verify `xcode-select -p >/dev/null 2>&1` first if `git` or `python3` would rely on Apple's launchers. If every required tool is present and usable and `node_ok` succeeds, skip all package-manager commands and move directly to Step 3 (works on any Linux distro and macOS with zero `sudo`).
- **Debian/Ubuntu (Linux with `command -v apt-get`):**
  - Install any missing base packages (`ca-certificates`, `gnupg`, plus whichever of `git`, `curl`, `tmux`, `python3` are missing) via `run_sudo apt-get update` and `run_sudo apt-get install -y ...`.
  - If `! node_ok`: download `${WHEELCHAIR_NODESOURCE_URL:-https://deb.nodesource.com/setup_22.x}` to a temp file (`curl -fsSL ... -o "$tmp"`), run `run_sudo bash "$tmp"`, then `run_sudo apt-get install -y nodejs`.
  - If `! command -v gh`: download GitHub CLI's official apt keyring to `/etc/apt/keyrings/githubcli-archive-keyring.gpg` (`curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg -o "$tmp"` then `run_sudo install -D -m 644 "$tmp" /etc/apt/keyrings/githubcli-archive-keyring.gpg`), write `/etc/apt/sources.list.d/github-cli.list`, run `run_sudo apt-get update`, and `run_sudo apt-get install -y gh`.
  - If Tailscale CLI is missing: download `${WHEELCHAIR_TAILSCALE_INSTALL_URL:-https://tailscale.com/install.sh}` to a temp file (`curl -fsSL ... -o "$tmp"`), then run `run_sudo sh "$tmp"`.
- **Other Linux (no `apt-get`):**
  - Print the exact list of missing tools (naming `node (20+)` and/or `npm` as appropriate), point to `README.md`, and exit 1.
- **macOS (`Darwin`):**
  - Check `xcode-select -p >/dev/null 2>&1` first. If missing: print that Xcode Command Line Tools are required, run `xcode-select --install` if `has_tty`, and exit 1 telling the user to re-run once Xcode Command Line Tools finish installing.
  - If `! command -v brew`: check `/opt/homebrew/bin/brew` and `/usr/local/bin/brew` and `eval "$(<brew> shellenv)"` if found. If still missing: when `has_tty`, download `${WHEELCHAIR_HOMEBREW_INSTALL_URL:-https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh}` to a temp file and run `run_interactive bash "$tmp"`, then `eval` its `shellenv`; when non-interactive, print instructions to install Homebrew from `https://brew.sh` and exit 1.
  - Install only the missing formulas among `git`, `curl`, `tmux`, `python3`, `gh` via `brew install ...`.
  - If `! node_ok`:
    - If `brew list --formula node >/dev/null 2>&1`: run `brew upgrade node || true`; if `! node_ok` still (e.g. `npm` missing), run `brew reinstall node`.
    - Otherwise run `brew install node`.
  - If Tailscale CLI is missing: run `brew install --cask tailscale`.
- **Post-install verification:** re-check every required tool (`git` usable, `curl`, `tmux`, `python3`, `gh`, `node_ok`, Tailscale CLI).
  - If `! node_ok` specifically when `command -v node` exists, print the active `$(command -v node)` path and version, explain that an older Node or a Node without `npm` (such as from `nvm`, `mise`, or `asdf`) may be ahead on `PATH`, and exit 1.
  - If any other required tool is still missing, print what is missing and exit 1.

#### Step 3: Clone or reuse wheelchair
- Helper `normalize_repo_url`: strips trailing `/` and `.git` and normalizes `git@github.com:owner/repo` to `https://github.com/owner/repo` for comparison.
- If `$target_dir` does not exist:
  - Create its parent directory (`mkdir -p "$(dirname "$target_dir")"`) and run `git clone` (`--branch "$WHEELCHAIR_BRANCH"` if set) `"$repo_url" "$target_dir"`.
- If `$target_dir` already exists:
  - If `[ -f "$target_dir/.git" ]` (linked worktree): exit 1 with a clear message explaining that wheelchair must be installed from a canonical clone, not a worktree.
  - Verify it is a wheelchair checkout: require `[ -d "$target_dir/.git" ] && [ -f "$target_dir/install.sh" ] && [ -f "$target_dir/install/guard.sh" ] && [ -f "$target_dir/viewer/server.js" ]`.
  - Also verify its `origin` remote (if present) matches `normalize_repo_url "$repo_url"` (or, when `WHEELCHAIR_REPO_URL` was not overridden, matches `https://github.com/brilliantshine/wheelchair`). If the directory is not a matching wheelchair checkout, print a clear error telling the user `$target_dir` already exists and does not match the expected wheelchair repo, suggest passing `--dir <other-path>` or `WHEELCHAIR_DIR=<other-path>`, and exit 1 without modifying or executing anything.
  - Otherwise, reuse `$target_dir` as-is (do **not** run `git pull`, preserving local branches and matching `IDEA.md`'s non-goal).

#### Step 4: Inline sign-ins (`gh` and Tailscale)
1. **GitHub CLI (`gh`):**
   - Derive `gh_host` from `WHEELCHAIR_REPO_URL` when it is an HTTPS/SSH GitHub host URL, otherwise default to `github.com`.
   - Helper `gh_authed`: if `gh auth status --help 2>&1` mentions `--active`, run `gh auth status --hostname "$gh_host" --active >/dev/null 2>&1`; otherwise run `gh auth status --hostname "$gh_host" >/dev/null 2>&1`.
   - If `! gh_authed`:
     - If `has_tty`, print a short plain message ("Sign in to GitHub CLI so wheelchair can open pull requests:") and run `run_interactive gh auth login --hostname "$gh_host"`.
     - Re-check `gh_authed`. If still non-zero (or `! has_tty`), print `"GitHub CLI is not signed in to $gh_host. Run 'gh auth login --hostname $gh_host', then re-run this installer."` to stderr and exit 1.
2. **Tailscale:**
   - Helper `tailscale_ready`: runs `status_json=$("$ts" status --json 2>/dev/null || true)` (never aborting under `set -euo pipefail`) and parses it with `python3` to succeed **only** when `BackendState == "Running"` AND `Self.DNSName` (stripped of trailing `.`) is non-empty.
   - If `! tailscale_ready`:
     - On `Linux`:
       - If WSL2 is detected, print a reminder: `"Note (WSL2): make sure Tailscale on Windows is quit before signing in inside WSL2, or tailnet traffic will break."`
       - If `[ -d "${WHEELCHAIR_SYSTEMD_RUN_DIR:-/run/systemd/system}" ]` and `command -v systemctl >/dev/null 2>&1`: ensure `tailscaled` is active (`systemctl is-active --quiet tailscaled || run_sudo systemctl enable --now tailscaled`).
       - If `has_tty`, print `"Sign in to Tailscale so your phone and browser can reach wheelchair:"` and run `run_sudo "$ts" up`.
     - On `Darwin`:
       - If `has_tty`, run `open -a Tailscale >/dev/null 2>&1 || true`, print `"Sign in to the Tailscale menu bar app, then press Enter to continue:"`, and read a line via `run_interactive` (or `read -r _ </dev/tty` when `! [ -t 0 ] && [ "${WHEELCHAIR_BOOTSTRAP_TTY:-}" != 1 ]`).
     - Re-check `tailscale_ready`. If still not ready (or `! has_tty`), print platform-appropriate Tailscale sign-in instructions and `"Then re-run this installer."` to stderr and exit 1.

#### Step 5: Run `./install.sh --serve` and verify serving state
- Change directory to `$target_dir` and run `run_interactive ./install.sh --serve`.
- Propagate `./install.sh --serve`'s exit code if non-zero.
- After `./install.sh --serve` exits 0, verify `"$HOME/.cache/agent-graphs/.serving"` exists (confirming serving was actually configured rather than skipped). If absent, print a clear error explaining that serving setup did not complete and exit 1.
- Print a short closing note reminding the user that if they skipped a `tailscale serve` prompt, they should run the printed `tailscale serve` commands so other devices can reach the app.
- Never install or touch `sudo-helper`.

### 2. Documentation (`README.md` and `AGENTS.md`)

- **`README.md`:**
  - Under `## Using the app` → `### First time`, lead with a **Quick install** block:
    ```bash
    curl -fsSL https://raw.githubusercontent.com/brilliantshine/wheelchair/main/install/bootstrap.sh -o /tmp/wheelchair-bootstrap.sh && bash /tmp/wheelchair-bootstrap.sh
    ```
  - Note in plain language:
    - Requires `curl` (already installed on macOS and most Debian/Ubuntu machines; otherwise `sudo apt install curl`).
    - Supports Debian/Ubuntu, WSL2 (enable systemd in `/etc/wsl.conf` and quit Tailscale on Windows first), and macOS.
    - Installs missing dependencies, clones to `~/wheelchair` (`--dir <path>` or `WHEELCHAIR_DIR=<path>` to change it), runs GitHub and Tailscale sign-ins if needed, and runs `./install.sh --serve`. Safe to re-run if you stop partway.
  - Keep steps 1–2 of the manual path under `#### Manual setup`, and keep the shared post-install steps (accepting `tailscale serve` mappings, opening the printed token link, following the home page checklist to install and sign in to an agent) in a shared `#### After install` subsection so Quick install users see them directly.
- **`AGENTS.md`:**
  - Update the `install/` row in the "Where to go" table to list `bootstrap.sh` (one-command dependency, clone, sign-in, and install bootstrapper) and `test/bootstrap-test.sh` (bootstrap fixtures).

### 3. Tests (`install/test/bootstrap-test.sh` and `install/test/run.sh`)

- Add `install/test/bootstrap-test.sh` (Bash 3.2 compatible, isolated temp homes/dirs, local bare git repo for `WHEELCHAIR_REPO_URL`, command shims only — no real network, sudo, or home changes).
- Invoke `bash "$repo/install/test/bootstrap-test.sh"` from `install/test/run.sh` (using `install/test/run.sh`'s existing `$repo` variable, not `$ROOT`) so existing CI and `test-support/full-run.sh` run it automatically (including macOS CI).
- Test cases in `install/test/bootstrap-test.sh`:
  1. **All dependencies present & signed in:** clones local bare repo into `WHEELCHAIR_DIR`, skips package managers, invokes `./install.sh --serve`, verifies `.serving` exists, exits 0.
  2. **Idempotent re-run & CWD reuse:** re-running on an existing matching wheelchair clone reuses it without pulling or re-cloning, invokes `./install.sh --serve`, exits 0; running from inside an existing wheelchair checkout with no `--dir`/`WHEELCHAIR_DIR` reuses that checkout.
  3. **Existing unrelated directory / wrong-origin git repo:** refuses cleanly with non-zero exit (both non-git directory and a git repo with an `install.sh` from a different origin) without modifying or executing anything.
  4. **Linked worktree & protected worktree path:** refuses cleanly when target `.git` is a file, and refuses when target (directly or via symlink) lands under `$HOME/.local/state/wheelchair/worktrees`.
  5. **Root refusal & spaces in path:** refuses when `WHEELCHAIR_EUID=0`; refuses `--dir "/tmp/my wheelchair"`.
  6. **Debian/Ubuntu missing deps (`apt-get` shim):** installs only missing tools, downloads NodeSource (`setup_22.x`) and Tailscale scripts to temp files and verifies the downloaded payload actually reaches the interpreter via `sudo` (not clobbered by `/dev/tty`), upgrades Node when < 20, skips already-present tools, and continues to clone + `./install.sh --serve`.
  7. **macOS missing deps (`WHEELCHAIR_PLATFORM=Darwin`, `brew` shim):**
     - Stub `/usr/bin/git` launcher with `xcode-select -p` failing: detects missing Xcode tools and exits 1 with Xcode message before running `brew` or `git clone`.
     - Missing formulas, Node < 20 or missing `npm`, and missing Tailscale: installs via `brew` and continues to clone + `./install.sh --serve`.
     - Stale Node still ahead on `PATH` after install: prints active Node path/version guidance and exits 1.
  8. **Unsupported Linux (no `apt-get`, missing deps) & missing systemd:** prints missing tools and exits non-zero; refuses Linux without systemd dir.
  9. **WSL2 guards:** rejects literal `/mnt/c/wheelchair`, relative path from a `/mnt/c` working directory, and a Linux symlink pointing into `/mnt/c`; rejects missing systemd dir and prints `/etc/wsl.conf` instructions; prints Windows Tailscale warning on WSL2 sign-in.
  10. **Inline sign-in recovery & failure + TTY handling:**
      - Runs `gh auth login --hostname ...` when `gh auth status --hostname ...` fails and continues once it succeeds.
      - Handles Tailscale `status --json` exiting non-zero (starts `tailscaled` + runs `sudo tailscale up`) AND handles `BackendState: "Stopped"` with a stale `Self.DNSName` (does not treat as ready; runs `sudo tailscale up`).
      - Fails non-zero before `./install.sh --serve` when `WHEELCHAIR_BOOTSTRAP_TTY=0` or when there is no controlling terminal (`</dev/tty` cannot open) and sign-in is needed.
      - Fails non-zero if `./install.sh --serve` exits 0 without creating `.serving`.
  11. **CLI flag handling:** `--dir <path>` overrides clone target; `--help` exits 0; unknown flag or missing `--dir` value exits 2.

### 4. Non-goals (from `IDEA.md`)
- No AI-agent-driven install prompt or workflow.
- No automatic installation or updates of `sudo-helper`.
- No changes to `install.sh`'s existing `--serve` exit behavior when Tailscale is missing (`install/test/run.sh:577-594`).
- No Fedora (`dnf`) or Arch (`pacman`) auto-install recipes.

### 5. Targeted validation commands
- `bash -n install/bootstrap.sh && bash -n install/test/bootstrap-test.sh`
- `bash install/test/bootstrap-test.sh`
- `bash install/test/run.sh`

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-11-30

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | `setup_20.x` is EOL (2026-04-30); use a supported LTS while keeping the >= 20 floor. | upheld | Switched apt NodeSource script to `setup_22.x` (Node 22 LTS) in Spec §1 Step 2 and Decision 11. |
| intent | minor | Putting all First-time steps under Manual setup hides post-install steps 3–4 from Quick install readers. | upheld | Split `README.md` into Quick install, Manual setup (steps 1–2), and shared After install (Tailscale mappings, token link, home checklist) in Spec §2. |
| intent | minor | WSL2 path omits the warning to quit Tailscale on Windows. | upheld | Added Windows Tailscale warning to both WSL2 bootstrap Tailscale prompt (Spec §1 Step 4) and README Quick install (Spec §2). |
| intent | minor | Re-running on an existing clone did `git pull --ff-only`, conflicting with IDEA's non-goal not to change how clones update. | upheld | Removed `git pull` on reuse in Spec §1 Step 3 and Decision 10. |
| intent | minor | Running from inside an existing wheelchair clone outside `~/wheelchair` would clone a second copy into `~/wheelchair`. | upheld | Default target dir reuses `$PWD` when run from inside a canonical wheelchair checkout with no `--dir`/`WHEELCHAIR_DIR` (Spec §1, Decision 10). |
| mechanics | blocking | Redirecting every `sudo` from `/dev/tty` replaces piped script stdin for NodeSource and Tailscale installers. | upheld | Download remote scripts to a temp file first, then run `run_sudo bash "$tmp"` / `run_sudo sh "$tmp"` (Spec §1, Decision 12, Test 6). |
| mechanics | blocking | Checkout check accepted any git repo with `install.sh` before executing it. | upheld | Require `.git` dir, `install.sh`, `install/guard.sh`, `viewer/server.js`, and matching `origin` remote (Spec §1 Step 3, Test 3). |
| mechanics | blocking | Tailscale sign-in + exit 0 from `install.sh --serve` does not confirm serving succeeded (non-systemd Linux, skipped `.serving`, deferred mapping). | upheld | Require systemd dir on all Linux before running, verify `.serving` exists after `install.sh --serve`, and print closing reminder for deferred Tailscale serve prompts (Spec §1 Steps 1 & 5, Test 10). |
| mechanics | major | `bash <(curl ...)` requires `curl` and can silently exit 0 on download failure. | upheld | Switched README command to `curl -fsSL ... -o /tmp/wheelchair-bootstrap.sh && bash /tmp/wheelchair-bootstrap.sh` and noted `curl` prerequisite (Spec §2). |
| mechanics | major | `[ -r /dev/tty ]` can succeed with no controlling terminal and abort under `set -e`. | upheld | Check `(exec 3</dev/tty) 2>/dev/null` in `has_tty`, honor `WHEELCHAIR_BOOTSTRAP_TTY=0`, and test both (Spec §1, Test 10). |
| mechanics | major | Fresh macOS exposes a stub `/usr/bin/git` launcher before Xcode Command Line Tools are installed. | upheld | Check `xcode-select -p` first on Darwin and check `git --version` usability (Spec §1 Step 2, Test 7). |
| mechanics | major | macOS Node repair missed Node >= 20 without `npm`, and stale version-manager Node can shadow newly installed system Node on `PATH`. | upheld | Handle missing `npm` via `brew upgrade`/`reinstall node` and diagnose shadowing `PATH` Node in post-install verification (Spec §1 Step 2, Test 7). |
| mechanics | major | Tailscale status probe can exit non-zero under `set -euo pipefail` or see a stale `DNSName` when `BackendState != Running`. | upheld | Guard status command with `|| true` and require `BackendState == "Running"` + non-empty `Self.DNSName` (Spec §1 Step 4, Test 10). |
| mechanics | major | Unscoped `gh auth status` can accept enterprise-only auth or fail on an expired secondary account. | upheld | Scope `gh auth status` and `gh auth login` with `--hostname` (and `--active` when supported by installed `gh`) (Spec §1 Step 4, Test 10). |
| mechanics | major | WSL `/mnt/<letter>` check could be bypassed by relative paths from `/mnt/c` or symlinks into `/mnt/`. | upheld | Resolve nearest existing ancestor with `pwd -P` before checking `/mnt/[a-zA-Z]` (Spec §1 Step 1, Test 9). |
| mechanics | major | Worktree refusal only checked `.git` file, not paths physically under `$HOME/.local/state/wheelchair/worktrees`. | upheld | Check resolved physical target path against `$HOME/.local/state/wheelchair/worktrees` before clone/reuse (Spec §1 Step 1, Test 4). |
| mechanics | major | `--dir` allowed spaces, which break unquoted `ExecStart` in `install.sh:455,468`. | upheld | Refuse whitespace in target path in `install/bootstrap.sh` (Spec §1 Step 1, Decision 12, Test 5). |
| mechanics | major | Running as UID 0 would configure `/root` and fail at `systemctl --user`. | upheld | Refuse UID 0 at startup with clear message and `WHEELCHAIR_EUID` test seam (Spec §1 Step 1, Decision 12, Test 5). |
| mechanics | minor | `install/test/run.sh` defines `$repo`, not `$ROOT`. | upheld | Changed Spec §3 to `bash "$repo/install/test/bootstrap-test.sh"`. |
| mechanics | minor | `bash -n a.sh b.sh` only checks the first script. | upheld | Changed Spec §5 to `bash -n install/bootstrap.sh && bash -n install/test/bootstrap-test.sh`. |

### Round 2 — 2026-11-30

**Lanes:** pending

**Changed since Round 1:**
- Spec §1 (Arguments, Interactive input, Steps 1–5): refused UID 0 and whitespace in target path; resolved physical target path for WSL2 `/mnt/` and protected worktree-dir checks; switched remote installers to download-to-temp-file before `sudo`; upgraded apt NodeSource to `setup_22.x`; added macOS `xcode-select -p` + `git --version` usability check, missing-`npm` brew repair, and PATH-shadowing Node diagnostic; hardened `has_tty` to open `/dev/tty`; hardened checkout reuse (required `install/guard.sh`, `viewer/server.js`, matching origin; removed `git pull`; added CWD checkout reuse); scoped `gh auth status`/`login` to `--hostname` (with `--active` when supported); checked Tailscale `BackendState == "Running"` + non-empty `DNSName` safely under `set -e`; added Linux non-WSL systemd pre-check, WSL2 Windows Tailscale warning, and post-`install.sh` `.serving` verification.
- Spec §2 (`README.md`): switched one-liner to download-then-run (`curl -fsSL ... -o /tmp/wheelchair-bootstrap.sh && bash /tmp/wheelchair-bootstrap.sh`), noted `curl` prerequisite and WSL2 Windows Tailscale warning, and split shared post-install steps into `#### After install`.
- Spec §3 & §5 (Tests & validation): used `$repo` in `install/test/run.sh`, separated `bash -n` calls, and expanded `bootstrap-test.sh` cases to cover all new guards and fixes.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- 2026-11-30: IDEA.md confirmed; PLAN.md created in `planning` status. Checked `session leads`: no overlapping active threads.
- 2026-11-30: Q1 answered (Debian/Ubuntu + WSL2 + macOS). Resolved Watch List #1 (`install/test/run.sh:577-594`) and #2 (`origin` URL).
- 2026-11-30: Q2 answered (inline sign-ins).
- 2026-11-30: Q3 answered (`~/wheelchair`, overridable). Checked `session leads`: no active overlaps. Finalized Spec and set `status: ready-for-review`.
- 2026-11-30: Round 1 triaged (20 findings, all upheld) and fixed in Spec; starting Round 2.
