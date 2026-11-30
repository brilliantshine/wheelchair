---
slug: smoother-install
status: implementing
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
| 13 | Keep all post-install HTTP readiness checks, upfront path/directory checks, and the macOS CLI-only Tailscale manual fallback in this thorough plan rather than simplifying or deferring them. | User chose to keep all checks and continue review. | user |
| 14 | Split off post-install HTTP endpoint readiness polling and pre-serve stale `machine.json`/`machines.json` tailnet IP validation into a dependent follow-up thread (superseding the HTTP readiness portion of Decision 13). Keep `.serving` (`serve: true` + non-empty `origin`) and `systemctl --user is-active` / `launchctl print` service checks in this plan. | User accepted the split offer so the settled one-command installer can ship cleanly without blocking on HTTP/stale-IP edge cases. | user |

## Spec

```mermaid
flowchart TD
  A["Run one-command installer"] --> B{"Pre-checks pass? (not root, OS, systemd/launchctl, safe path, valid existing dir)"}
  B -- no --> X["Print plain fix and stop"]
  B -- yes --> C{"All required tools ready? (git, curl, tmux, python3, gh, Node 20+ & npm, Tailscale)"}
  C -- yes --> E["Check Linux node path has no spaces"]
  C -- no --> D["Install missing tools (apt on Debian/Ubuntu, brew on macOS, or list missing tools on other Linux)"]
  D --> E
  E --> F{"Target folder already exists?"}
  F -- yes --> G["Reuse existing wheelchair checkout (no git pull)"]
  F -- no --> H["Clone into staging folder, then move into target folder"]
  G --> I["Sign in to GitHub CLI and Tailscale if needed"]
  H --> I
  I --> J["Run ./install.sh --serve"]
  J --> K{"Serving active and both services running?"}
  K -- no --> X
  K -- yes --> L["Done: print reminder for any skipped Tailscale serve prompts"]
```

### 1. Bootstrap script (`install/bootstrap.sh`)

Create an executable Bash script `install/bootstrap.sh` (`#!/usr/bin/env bash`, `set -euo pipefail`) that is **Bash 3.2+ compatible** (no associative arrays, `mapfile`/`readarray`, `${var,,}`, or `|&`, so it runs on macOS's default `/bin/bash` as well as Linux). Clean up any temporary files or staging directories created during the run via a `trap` on `EXIT`.

#### Arguments and environment variables
- `--dir <path>`: target clone directory (overrides `WHEELCHAIR_DIR`).
- `-h` / `--help`: print short usage and exit 0.
- Missing value after `--dir` or any unknown flag: print usage to stderr and exit 2.
- Default target directory resolution (when neither `--dir` nor `WHEELCHAIR_DIR` is set):
  - If the current working directory (`$PWD`) is already a canonical wheelchair checkout (has `.git` directory, `install.sh`, `install/guard.sh`, and `viewer/server.js`, and is not a worktree — regardless of whether its `origin` is upstream or a fork), reuse `$PWD` and print a note naming that path.
  - Otherwise default to `$HOME/wheelchair`.
- Environment overrides:
  - `WHEELCHAIR_DIR`: target clone directory (overridden by `--dir`).
  - `WHEELCHAIR_REPO_URL`: git clone URL (default `https://github.com/brilliantshine/wheelchair.git`; SSH URLs require working SSH authentication before running).
  - `WHEELCHAIR_BRANCH`: optional branch passed to `git clone --branch` when set.
  - Testing seams (matching `install.sh` conventions):
    - `WHEELCHAIR_PLATFORM`: overrides `uname -s` (`Linux` or `Darwin`).
    - `WHEELCHAIR_ARCH`: overrides `uname -m` (`arm64` or `x86_64`).
    - `WHEELCHAIR_TAILSCALE_APP`: overrides `/Applications/Tailscale.app/Contents/MacOS/Tailscale`.
    - `WHEELCHAIR_TAILSCALE_APP_BUNDLE`: overrides `/Applications/Tailscale.app` for detecting the macOS Tailscale app bundle.
    - `WHEELCHAIR_SYSTEMD_RUN_DIR`: overrides `/run/systemd/system`.
    - `WHEELCHAIR_WSL_ENV`: `1` forces WSL2 detection, `0` disables it; when unset, detect WSL2 via `WSL_DISTRO_NAME` being non-empty or `/proc/version` containing `microsoft` (case-insensitive).
    - `WHEELCHAIR_WSL_MOUNT_ROOT`: overrides `/mnt` for the WSL2 Windows-drive guard so fixtures run portably on Linux and macOS without a real `/mnt/c`.
    - `WHEELCHAIR_BOOTSTRAP_TTY`: `1` treats the session as interactive (without opening `/dev/tty`), `0` treats it as non-interactive; when unset, interactive means `[ -t 0 ] || (exec 3</dev/tty) 2>/dev/null` (actually testing that `/dev/tty` can be opened, not just `[ -r /dev/tty ]`).
    - `WHEELCHAIR_EUID`: overrides `id -u` for root-refusal and macOS `launchctl print gui/<uid>` testing.
    - `WHEELCHAIR_NODESOURCE_URL` / `WHEELCHAIR_TAILSCALE_INSTALL_URL` / `WHEELCHAIR_HOMEBREW_INSTALL_URL`: optional URL overrides for fixture testing (defaulting to the official URLs below).
    - `WHEELCHAIR_BREW_FALLBACK_PATHS`: colon-separated list of fallback `brew` paths checked when `brew` is not on `PATH` (default `/opt/homebrew/bin/brew:/usr/local/bin/brew`; set empty in fixtures so macOS CI's host `brew` is not picked up).

#### Interactive input handling (pipe-safe)
- Helper `has_tty`: returns 0 if `WHEELCHAIR_BOOTSTRAP_TTY=1`; returns 1 if `WHEELCHAIR_BOOTSTRAP_TTY=0`; otherwise returns 0 iff `[ -t 0 ] || (exec 3</dev/tty) 2>/dev/null`.
- Helper `run_interactive <cmd...>`: runs `"$@"` directly when `[ -t 0 ]` or `WHEELCHAIR_BOOTSTRAP_TTY=1`; when `! [ -t 0 ]` and `has_tty` is true (and `WHEELCHAIR_BOOTSTRAP_TTY` is unset), runs `"$@" </dev/tty`. Never redirects stdin when `WHEELCHAIR_BOOTSTRAP_TTY=0` or when `has_tty` is false.
- Helper `run_sudo <cmd...>`: never pipes script content into `sudo`; runs `run_interactive sudo "$@"` (requiring `command -v sudo`, exiting 1 with a clear message if `sudo` is missing). All remote installer scripts (NodeSource, Tailscale) are downloaded to a temp file with `curl -fsSL <url> -o "$tmp"` first, verified non-empty, and then executed via `run_sudo bash "$tmp"` or `run_sudo sh "$tmp"` so piped stdin is never clobbered.

#### Step 1: Invoking-user, platform, path, and service-manager pre-checks
1. **Refuse root:** check `${WHEELCHAIR_EUID:-$(id -u)}`. If `0`, print `"Run this installer as your normal user, not as root/sudo. It will prompt for sudo only when installing system packages."` to stderr and exit 1 before making any changes.
2. **Platform & service-manager check:**
   - Read platform via `${WHEELCHAIR_PLATFORM:-$(uname -s)}`. If neither `Linux` nor `Darwin`, print a plain error naming the unsupported OS and pointing to `README.md`, and exit 1.
   - On `Darwin`, require `command -v launchctl >/dev/null 2>&1` (matching `install.sh`'s `platform_supports_serving`), exiting 1 with a clear message if absent.
3. **Target path resolution and validation:**
   - Resolve the physical path of `$target_dir` before any path check, clone, or reuse by walking up to its nearest existing ancestor directory, rejecting any `..` path component in the non-existent suffix (`case "/$suffix/" in */../*)` — exit 1 with a clear error telling the user to pass a normalized target path), resolving the existing ancestor with `cd -P "$ancestor" && pwd -P` (using `-P` so `..` after a symlink is resolved physically, not logically), and re-appending the remaining suffix.
   - **Whitespace check (on the resolved physical path):** reject any resolved physical `$target_dir` containing whitespace (`[[:space:]]`) with a clear error explaining that spaces in the install path are not supported by systemd service units, and exit 1. (Catches both literal spaces and relative paths or symlinks into directories with spaces.)
   - **Protected worktree path check (matching `install/guard.sh:15-31`):** unless `WHEELCHAIR_ALLOW_WORKTREE=1`, resolve `$HOME/.local/state/wheelchair/worktrees` (if it exists) with `pwd -P` and refuse if the resolved physical `$target_dir` equals or is inside that directory, exiting 1 with a clear message.
   - **WSL2 checks (when `Linux` and WSL2 detected):**
     - Using `mount_root="${WHEELCHAIR_WSL_MOUNT_ROOT:-/mnt}"` (resolved physically if it exists), refuse if the resolved physical `$target_dir` equals `"$mount_root"/[a-zA-Z]` or starts with `"$mount_root"/[a-zA-Z]/` (catches literal `/mnt/c/...`, relative paths from a Windows-drive CWD, and symlinks pointing into `/mnt/...`), explaining that Windows drives break git and file permissions and recommending `~/wheelchair`, exit 1.
     - Check `[ -d "${WHEELCHAIR_SYSTEMD_RUN_DIR:-/run/systemd/system}" ] && command -v systemctl >/dev/null 2>&1`. If absent, print the exact `/etc/wsl.conf` snippet (`[boot]` / `systemd=true`) and `wsl --shutdown` instructions and exit 1.
   - **Linux systemd check (non-WSL2):** if `Linux` (non-WSL2) and (`[ ! -d "${WHEELCHAIR_SYSTEMD_RUN_DIR:-/run/systemd/system}" ]` or `! command -v systemctl >/dev/null 2>&1`), print a clear error explaining that wheelchair's serving setup requires systemd on Linux and exit 1.
4. **Existing target directory pre-check (before installing any packages):**
   - If `$target_dir` already exists, validate it immediately before Step 2 modifies the system:
     - If `[ -f "$target_dir/.git" ]` (linked worktree): exit 1 with a clear message explaining that wheelchair must be installed from a canonical clone, not a worktree.
     - Require `[ -d "$target_dir/.git" ] && [ -f "$target_dir/install.sh" ] && [ -f "$target_dir/install/guard.sh" ] && [ -f "$target_dir/viewer/server.js" ]`.
     - Unless `$target_dir` was auto-reused from `$PWD` (no `--dir` or `WHEELCHAIR_DIR` passed), also verify its `origin` remote matches `normalize_repo_url "$repo_url"` (reading `git -C "$target_dir" remote get-url origin` only when `git` is usable — on `Darwin`, requiring `xcode-select -p >/dev/null 2>&1` first so Apple's stub `/usr/bin/git` is never invoked before Step 2's Xcode guidance — and falling back to parsing `$target_dir/.git/config` whenever `git` is unavailable or unusable; refuse if missing or different). If it does not match, print a clear error naming `$target_dir`, suggest passing `--dir <other-path>` or `WHEELCHAIR_DIR=<other-path>`, and exit 1 without modifying or executing anything.

#### Step 2: Dependency check and installation
Required tools:
- `git` (must be actually usable: `command -v git >/dev/null 2>&1 && git --version >/dev/null 2>&1` — on macOS, also check `xcode-select -p >/dev/null 2>&1` first so Apple's stub `/usr/bin/git` launcher does not look installed)
- `curl`, `tmux`, `python3`, `gh`
- `node` (major version >= 20) AND `npm`
- `tailscale` (found via `command -v tailscale`, or on `Darwin` via `-x "${WHEELCHAIR_TAILSCALE_APP:-/Applications/Tailscale.app/Contents/MacOS/Tailscale}"`)

- Helper `node_ok`: returns 0 iff `command -v node >/dev/null 2>&1` AND `command -v npm >/dev/null 2>&1` AND `node -e 'process.stdout.write(process.versions.node)'` outputs a numeric version with major >= 20.
- **Fast path (idempotent):** on `Darwin`, verify `xcode-select -p >/dev/null 2>&1` first if `git` or `python3` would rely on Apple's launchers. If every required tool is present and usable and `node_ok` succeeds, skip all package-manager commands (zero `sudo`), then still run the **Post-install verification** below before moving to Step 3.
- **Debian/Ubuntu (Linux with `command -v apt-get`):**
  - Install any missing base packages (`ca-certificates`, `gnupg`, plus whichever of `git`, `curl`, `tmux`, `python3` are missing) via `run_sudo apt-get update` and `run_sudo apt-get install -y ...`.
  - If `! node_ok`: download `${WHEELCHAIR_NODESOURCE_URL:-https://deb.nodesource.com/setup_22.x}` to a temp file (`curl -fsSL ... -o "$tmp"`), run `run_sudo bash "$tmp"`, then `run_sudo apt-get install -y nodejs`.
  - If `! command -v gh`: download GitHub CLI's official apt keyring to `/etc/apt/keyrings/githubcli-archive-keyring.gpg` (`curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg -o "$tmp"` then `run_sudo install -D -m 644 "$tmp" /etc/apt/keyrings/githubcli-archive-keyring.gpg`), write `/etc/apt/sources.list.d/github-cli.list`, run `run_sudo apt-get update`, and `run_sudo apt-get install -y gh`.
  - If Tailscale CLI is missing: download `${WHEELCHAIR_TAILSCALE_INSTALL_URL:-https://tailscale.com/install.sh}` to a temp file (`curl -fsSL ... -o "$tmp"`), then run `run_sudo sh "$tmp"`.
- **Other Linux (no `apt-get`):**
  - Print the exact list of missing tools (naming `node (20+)` and/or `npm` as appropriate), point to `README.md`, and exit 1.
- **macOS (`Darwin`):**
  - Check `xcode-select -p >/dev/null 2>&1` first. If missing: print that Xcode Command Line Tools are required, run `xcode-select --install` if `has_tty`, and exit 1 telling the user to re-run once Xcode Command Line Tools finish installing.
  - If `! command -v brew`: check each path in `${WHEELCHAIR_BREW_FALLBACK_PATHS-/opt/homebrew/bin/brew:/usr/local/bin/brew}` (note `${var-default}` so an explicit empty string disables fallback) and `eval "$(<brew> shellenv)"` if found. If still missing:
    - Read arch via `${WHEELCHAIR_ARCH:-$(uname -m)}`. If `x86_64` (Intel Mac), print that Homebrew's automated installer requires Apple Silicon and instruct the user to install the required tools directly (Xcode Command Line Tools, Node 20+ from `https://nodejs.org`, Tailscale from `https://tailscale.com/download/mac`, `tmux`, and `gh`) or install Homebrew manually before re-running, then exit 1.
    - Otherwise (Apple Silicon): when `has_tty`, download `${WHEELCHAIR_HOMEBREW_INSTALL_URL:-https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh}` to a temp file and run `run_interactive bash "$tmp"`, then `eval` its `shellenv`; when non-interactive, print instructions to install Homebrew from `https://brew.sh` and exit 1.
  - Install only the missing formulas among `git`, `curl`, `tmux`, `python3`, `gh` via `brew install ...`.
  - If `! node_ok`:
    - If `brew list --formula node >/dev/null 2>&1`: run `brew upgrade node || true`; if `! node_ok` still (e.g. `npm` missing), run `brew reinstall node`.
    - Otherwise run `brew install node`.
  - If Tailscale CLI is missing: run `brew install --cask tailscale`.
- **Post-install verification (runs on both install and fast paths):** re-check every required tool (`git` usable, `curl`, `tmux`, `python3`, `gh`, `node_ok`, Tailscale CLI).
  - If `! node_ok` specifically when `command -v node` exists, print the active `$(command -v node)` path and version, explain that an older Node or a Node without `npm` (such as from `nvm`, `mise`, or `asdf`) may be ahead on `PATH`, and exit 1.
  - On `Linux`, verify BOTH the literal `$(command -v node)` path AND its resolved physical path contain no whitespace (since `install.sh:425,455,468` interpolates `$(command -v node)` unquoted into systemd `ExecStart`); if either contains whitespace, print a clear error naming the path and exit 1.
  - If any other required tool is still missing, print what is missing and exit 1.

#### Step 3: Clone or reuse wheelchair
- Helper `normalize_repo_url`: strips trailing `/` and `.git` and normalizes `git@github.com:owner/repo` to `https://github.com/owner/repo` for comparison.
- If `$target_dir` does not exist:
  - Create its parent directory (`mkdir -p "$(dirname "$target_dir")"`).
  - Clone into a sibling staging directory (`stage="$(dirname "$target_dir")/.wheelchair-clone.$$"`, registered for cleanup on `EXIT`) via `git clone` (`--branch "$WHEELCHAIR_BRANCH"` if set) `"$repo_url" "$stage"`.
  - Only after `git clone` succeeds, atomically publish it with `mv "$stage" "$target_dir"`. (If killed or failed mid-clone, `$target_dir` is never left half-populated, so re-running recovers cleanly.)
- If `$target_dir` already exists (already pre-checked in Step 1, re-verifying `origin` with `git` now that `git` is guaranteed installed):
  - Reuse `$target_dir` as-is (do **not** run `git pull`, preserving local branches and matching `IDEA.md`'s non-goal).

#### Step 4: Inline sign-ins (`gh` and Tailscale)
1. **GitHub CLI (`gh`):**
   - Derive `gh_host` from `WHEELCHAIR_REPO_URL` when it is an HTTPS/SSH GitHub host URL, otherwise default to `github.com`.
   - Helper `gh_authed`: if `gh auth status --help 2>&1` mentions `--active`, run `gh auth status --hostname "$gh_host" --active >/dev/null 2>&1`; otherwise run `gh auth status --hostname "$gh_host" >/dev/null 2>&1`.
   - If `! gh_authed`:
     - If `has_tty`, print a short plain message ("Sign in to GitHub CLI so wheelchair can open pull requests:") and run `run_interactive gh auth login --hostname "$gh_host"`.
     - Re-check `gh_authed`. If still non-zero (or `! has_tty`), print `"GitHub CLI is not signed in to $gh_host. Run 'gh auth login --hostname $gh_host', then re-run this installer."` to stderr and exit 1.
2. **Tailscale:**
   - On `Darwin`, before checking sign-in state:
     - Determine whether Tailscale is app-backed: `[ -d "${WHEELCHAIR_TAILSCALE_APP_BUNDLE:-/Applications/Tailscale.app}" ]` AND either `tailscale` is not on `PATH` (so both bootstrap and `install.sh` use `Tailscale.app`), OR the `tailscale` found on `PATH` is app-backed (its resolved physical path is inside a `.app/` bundle, or it is a launcher wrapper script referencing `Tailscale.app/Contents/MacOS/Tailscale`, such as the standalone Mac app's `/usr/local/bin/tailscale`).
     - If not app-backed (either `Tailscale.app` is absent, or a non-app binary such as Homebrew's `tailscale` formula shadows `PATH`, whether signed in or signed out): print clear instructions telling the user that the one-command installer requires the Tailscale Mac app (`brew uninstall tailscale && brew install --cask tailscale`, and future runs of this script will keep stopping here until the Mac app CLI is active) — or, if intentionally using the Homebrew `tailscale` formula, to start `tailscaled`, run `sudo tailscale up --operator="$USER"`, and run `./install.sh --serve` directly inside `$target_dir` — then exit 1.
   - Helper `tailscale_ready`: runs `status_json=$("$ts" status --json 2>/dev/null || true)` (never aborting under `set -euo pipefail`) and parses it with `python3` to succeed **only** when `BackendState == "Running"` AND `Self.DNSName` (stripped of trailing `.`) is non-empty.
   - If `! tailscale_ready`:
     - On `Linux`:
       - If WSL2 is detected, print a reminder: `"Note (WSL2): make sure Tailscale on Windows is quit before signing in inside WSL2, or tailnet traffic will break."`
       - Ensure `tailscaled` is active (`systemctl is-active --quiet tailscaled || run_sudo systemctl enable --now tailscaled`).
       - If `has_tty`, print `"Sign in to Tailscale so your phone and browser can reach wheelchair:"` and run `run_sudo "$ts" up`.
     - On `Darwin` (Tailscale.app):
       - When `has_tty`, run `open -a "${WHEELCHAIR_TAILSCALE_APP_BUNDLE:-Tailscale}" >/dev/null 2>&1 || true`, print `"Sign in to the Tailscale menu bar app, then press Enter to continue:"`, and read a line interactively.
     - Re-check `tailscale_ready`. If still not ready (or `! has_tty`), print platform-appropriate Tailscale sign-in instructions and `"Then re-run this installer."` to stderr and exit 1.

#### Step 5: Run `./install.sh --serve` and verify serving & service readiness
- Change directory to `$target_dir` and run `run_interactive ./install.sh --serve`.
- Propagate `./install.sh --serve`'s exit code if non-zero.
- After `./install.sh --serve` exits 0, verify serving actually succeeded:
  1. Parse `"$HOME/.cache/agent-graphs/.serving"` with `python3` and require `serve is True` and a non-empty `origin` string (matching `install.sh`'s `is_serving`, so a stale `{"serve": false}` file fails).
  2. Verify both user services are active/loaded:
     - On `Linux`: `systemctl --user is-active --quiet wheelchair-viewer.service` AND `systemctl --user is-active --quiet wheelchair-machine.service`.
     - On `Darwin`: `launchctl print "gui/${WHEELCHAIR_EUID:-$(id -u)}/com.wheelchair.viewer" >/dev/null 2>&1` AND `launchctl print "gui/${WHEELCHAIR_EUID:-$(id -u)}/com.wheelchair.machine" >/dev/null 2>&1`.
  3. If either check fails, print a clear error naming what did not start and exit 1.
- Print a short closing note reminding the user that if they skipped a `tailscale serve` prompt, they should run the printed `tailscale serve` commands so other devices can reach the app.
- Never install or touch `sudo-helper`.

### 2. Documentation (`README.md` and `AGENTS.md`)

- **`README.md`:**
  - Under `## Using the app` → `### First time`, lead with a **Quick install** block using a per-run private temp file cleaned up on exit:
    ```bash
    (t=$(mktemp); trap 'rm -f "$t"' EXIT; curl -fsSL https://raw.githubusercontent.com/brilliantshine/wheelchair/main/install/bootstrap.sh -o "$t" && bash "$t")
    ```
  - Note in plain language:
    - Requires `curl` (already installed on macOS and most Debian/Ubuntu machines; otherwise `sudo apt install curl`).
    - Supports Debian/Ubuntu, macOS (Apple Silicon auto-installs Homebrew; Intel Macs install tools or Homebrew first), and WSL2 (untested; enable systemd in `/etc/wsl.conf` and quit Tailscale on Windows first).
    - Installs missing dependencies, clones to `~/wheelchair` (`--dir <path>` or `WHEELCHAIR_DIR=<path>` to change it), runs GitHub and Tailscale sign-ins if needed, and runs `./install.sh --serve`. Safe to re-run if you stop partway.
  - Keep steps 1–2 of the manual path under `#### Manual setup`, and keep the shared post-install steps (accepting `tailscale serve` mappings, opening the printed token link, following the home page checklist to install and sign in to an agent) in a shared `#### After install` subsection so Quick install users see them directly.
  - At the top of `### On macOS` and `### On Windows`, add a one-line pointer to **Quick install** above, framing the manual steps below as the fallback.
- **`AGENTS.md`:**
  - Update the `install/` row in the "Where to go" table to list `bootstrap.sh` (one-command dependency, clone, sign-in, and install bootstrapper) and `test/bootstrap-test.sh` (bootstrap fixtures).

### 3. Tests (`install/test/bootstrap-test.sh` and `install/test/run.sh`)

- Add `install/test/bootstrap-test.sh` (Bash 3.2 compatible, isolated temp homes/dirs, local bare git repo for `WHEELCHAIR_REPO_URL`, command shims only — no real network, sudo, or home changes).
- Invoke `bash "$repo/install/test/bootstrap-test.sh"` from `install/test/run.sh` (using `install/test/run.sh`'s existing `$repo` variable) so existing CI and `test-support/full-run.sh` run it automatically (including macOS CI).
- Test cases in `install/test/bootstrap-test.sh`:
  1. **All dependencies present & signed in:** clones local bare repo into `WHEELCHAIR_DIR`, skips package managers, invokes `./install.sh --serve`, verifies `.serving` (`serve: true` + `origin`) and service readiness, exits 0.
  2. **Idempotent re-run & CWD reuse (including fork CWD):** re-running on an existing matching wheelchair clone reuses it without pulling or re-cloning, invokes `./install.sh --serve`, exits 0; running from inside an existing fork wheelchair checkout with no `--dir`/`WHEELCHAIR_DIR` reuses that checkout.
  3. **Interrupted/failed clone recovery:** a failing first `git clone` leaves no partial `$target_dir` (staging dir cleaned up), and the next run succeeds cleanly.
  4. **Existing unrelated directory / wrong-origin git repo:** refuses cleanly with non-zero exit for (a) a non-git directory and (b) a git repo containing all three wheelchair marker files (`install.sh`, `install/guard.sh`, `viewer/server.js`) whose `origin` differs from `WHEELCHAIR_REPO_URL` (asserting origin mismatch caused refusal), without modifying or executing anything.
  5. **Linked worktree, protected worktree path & non-existent `..` suffix:** refuses cleanly when target `.git` is a file, when target (directly or via symlink) lands under `$HOME/.local/state/wheelchair/worktrees`, and when a non-existent suffix contains `..` (testing a path outside the worktree dir such as `$HOME/new/../wheelchair`, asserting the path-normalization diagnostic and that no package commands ran).
  6. **Root refusal & spaces in physical path / Node path:** refuses when `WHEELCHAIR_EUID=0`; refuses literal `--dir "/tmp/my wheelchair"`, relative path from a directory with spaces, symlink into a directory with spaces, and a Linux `node` executable whose literal `PATH` entry or resolved physical path contains spaces (verified on the fast path too).
  7. **Debian/Ubuntu missing deps (`apt-get` shim):** installs only missing tools, downloads NodeSource (`setup_22.x`) and Tailscale scripts to temp files and verifies the downloaded payload actually reaches the interpreter via `sudo` (not clobbered by `/dev/tty`), upgrades Node when < 20, skips already-present tools, and continues to clone + `./install.sh --serve`.
  8. **macOS missing deps (`WHEELCHAIR_PLATFORM=Darwin`, `brew` shim):**
     - Stub `/usr/bin/git` launcher with `xcode-select -p` failing: detects missing Xcode tools and exits 1 with Xcode message before running `brew` or `git clone`.
     - Intel Mac (`WHEELCHAIR_ARCH=x86_64`) without `brew` (`WHEELCHAIR_BREW_FALLBACK_PATHS=""` so macOS CI's host `brew` is not picked up): exits 1 with direct-install / manual Homebrew guidance instead of running Homebrew's installer.
     - Missing formulas, Node < 20 or missing `npm`, and missing Tailscale: installs via `brew` and continues to clone + `./install.sh --serve`.
     - CLI-only / shadowing Tailscale CLI on macOS: (a) no `Tailscale.app` bundle (signed-out or signed-in) and (b) `Tailscale.app` present while a signed-in non-app `tailscale` CLI shadows `PATH` both exit 1 with instructions to run `brew uninstall tailscale && brew install --cask tailscale` or `sudo tailscale up --operator="$USER"` + `./install.sh --serve`; (c) `Tailscale.app` present with a standalone launcher wrapper script on `PATH` referencing `Tailscale.app/Contents/MacOS/Tailscale` is accepted and proceeds normally.
     - Stale Node still ahead on `PATH` after install: prints active Node path/version guidance and exits 1.
  9. **Unsupported Linux (no `apt-get`, missing deps) & missing systemd:** prints missing tools and exits non-zero; refuses Linux without systemd dir or `systemctl`.
  10. **WSL2 guards (portable via `WHEELCHAIR_WSL_MOUNT_ROOT`):** rejects literal `$mount_root/c/wheelchair`, relative path from a `$mount_root/c` working directory, and a symlink pointing into `$mount_root/c`; rejects missing systemd dir and prints `/etc/wsl.conf` instructions; prints Windows Tailscale warning on WSL2 sign-in.
  11. **Inline sign-in recovery & failure + TTY handling + serving verification:**
      - Runs `gh auth login --hostname ...` when `gh auth status --hostname ...` fails and continues once it succeeds.
      - Handles Tailscale `status --json` exiting non-zero (starts `tailscaled` + runs `sudo tailscale up`) AND handles `BackendState: "Stopped"` with a stale `Self.DNSName` (does not treat as ready; runs `sudo tailscale up`).
      - Fails non-zero before `./install.sh --serve` when `WHEELCHAIR_BOOTSTRAP_TTY=0` or when there is no controlling terminal and sign-in is needed.
      - Fails non-zero if `./install.sh --serve` exits 0 with: (a) stale `{"serve": false}` in `.serving`, (b) `{"serve": true, "origin": ""}` (empty origin), (c) viewer service check failing while machine service succeeds, or (d) machine service check failing while viewer service succeeds.
  12. **CLI flag handling:** `--dir <path>` overrides clone target; `--help` exits 0; unknown flag or missing `--dir` value exits 2.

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
| Tailscale disconnecting in the brief window between Step 4's `tailscale_ready` check and Step 5's `install.sh --serve` on a machine that already has a prior `serve: true` record and running services. | Rare path (`realism.md`): requires both pre-existing running services and a Tailscale disconnect inside a few-second window. | 3 |
| Two simultaneous bootstrap runs cloning to the exact same absent `$target_dir` racing on the final `mv "$stage" "$target_dir"`. | Rare path (`realism.md`): sub-second race between two concurrent fresh installs targeting the same absent path. | 3 |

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
| mechanics | major | `bash <(curl ...)` requires `curl` and can silently exit 0 on download failure. | upheld | Switched README command to download-then-run and noted `curl` prerequisite (Spec §2). |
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

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 1:**
- Spec §1 (Arguments, Interactive input, Steps 1–5), Spec §2 (`README.md`), Spec §3 & §5 (Tests & validation) — all 20 Round 1 findings addressed.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Checking `.serving` existence does not prove `serve: true` + non-empty `origin` (`install.sh` writes `{"serve": false}`). | upheld | Parse `.serving` JSON in Step 5 for `serve is True` + non-empty `origin`, and check `systemctl`/`launchctl` in Step 1. |
| intent | minor | CWD auto-reuse enforced upstream `origin` match, causing forks to clone a second copy into `~/wheelchair`. | upheld | Skip `origin` match when auto-reusing `$PWD` (require only checkout markers and not-a-worktree) in Spec §1 & Test 2. |
| intent | minor | `README.md`'s "On macOS" and "On Windows" sections still lead with manual setup without pointing to Quick install. | upheld | Added one-line pointers to Quick install at the top of both sections in Spec §2. |
| intent | minor | Rare path: fixed `/tmp/wheelchair-bootstrap.sh` path in README one-liner can collide on multi-user machines. | upheld | Switched README one-liner to `(t=$(mktemp); trap 'rm -f "$t"' EXIT; curl -fsSL ... -o "$t" && bash "$t")` in Spec §2. |
| mechanics | blocking | `.serving` existence can pass on stale `serve: false` or failed service startup. | upheld | Step 5 parses `.serving` for `serve: true` + `origin` AND verifies viewer/machine service readiness (`systemctl --user is-active` / `launchctl print`); added fixtures in Test 11. |
| mechanics | blocking | Predictable `/tmp` filename in README one-liner can collide or be redirected. | downgraded | Downgraded to `minor` (multi-user `/tmp` collision is rare on personal dev machines) and fixed via per-run `mktemp` + `EXIT` trap in Spec §2. |
| mechanics | blocking | Fresh Intel Mac without Homebrew hits upstream Homebrew installer that rejects Intel. | downgraded | Downgraded to `major` (affects fresh Intel Macs without brew) and fixed: detect `WHEELCHAIR_ARCH`/`uname -m == x86_64` and print manual guidance instead of running brew installer (Spec §1 Step 2, Test 8). |
| mechanics | blocking | macOS CLI-only Tailscale (`brew install tailscale`) has no `Tailscale.app`, so `open -a Tailscale` fails. | upheld | Distinguish GUI (`Tailscale.app` bundle) vs CLI-only Tailscale on Darwin and run `run_sudo "$ts" up` for CLI-only (Spec §1 Step 4, Test 8). |
| mechanics | blocking | WSL relative-CWD fixture required a real `/mnt/c` directory, breaking portability on Linux/macOS CI. | upheld | Added `WHEELCHAIR_WSL_MOUNT_ROOT` testing seam (default `/mnt`) in Spec §1 & Test 10. |
| mechanics | blocking | Cloning directly into `$target_dir` leaves a partial directory if interrupted. | upheld | Clone into sibling staging dir (cleaned on `EXIT`) and atomically `mv` into `$target_dir` on success (Spec §1 Step 3, Test 3). |
| mechanics | major | Whitespace check ran before physical resolution and did not check `node` executable path. | upheld | Check whitespace on resolved physical `$target_dir` (Step 1) and resolved physical `node` path on Linux (Step 2, Test 6). |
| mechanics | minor | Wrong-origin fixture lacked all three marker files, so it could pass without testing origin mismatch. | upheld | Updated Test 4 to include all three marker files and assert origin-mismatch refusal. |

### Round 3 — 2026-11-30

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 2:**
- Spec §1 Step 1: check `systemctl` on Linux and `launchctl` on Darwin; resolve physical `$target_dir` BEFORE checking whitespace; add `WHEELCHAIR_WSL_MOUNT_ROOT` seam (default `/mnt`) and `WHEELCHAIR_ARCH` / `WHEELCHAIR_TAILSCALE_APP_BUNDLE` seams.
- Spec §1 Step 2: on Intel Mac (`x86_64`) without `brew`, print manual Homebrew guidance instead of running upstream brew installer; on Linux post-install, check physical `node` path has no whitespace.
- Spec §1 Step 3: clone into sibling staging dir (cleaned on `EXIT`) and atomically `mv` to `$target_dir`; skip `origin` match when auto-reusing `$PWD` (forks).
- Spec §1 Step 4: distinguish GUI (`Tailscale.app`) vs CLI-only Tailscale on Darwin (`run_sudo "$ts" up` for CLI-only).
- Spec §1 Step 5: parse `.serving` JSON for `serve is True` + non-empty `origin` and verify both viewer and machine services are active/loaded (`systemctl --user is-active` on Linux, `launchctl print` on Darwin).
- Spec §2 (`README.md`): use private `mktemp` + `EXIT` trap in one-liner; add Quick install pointers to `On macOS` and `On Windows`.
- Spec §3 (Tests): added fixtures for interrupted clone recovery, fork CWD reuse, wrong-origin with all 3 markers, spaces in resolved path & Linux `node` path, Intel Mac without `brew`, macOS CLI-only Tailscale, portable WSL mount root, and stale `.serving` / failed service startup.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Quick install note omits the "untested" wording for WSL2 (`CONTRIBUTING.md:50-51`, `README.md:63-64`). | upheld | Added "(untested; ...)" to WSL2 in Spec §2 Quick install note. |
| mechanics | blocking | macOS CLI-only Tailscale sign-in called `sudo tailscale up` without starting `tailscaled`. | upheld | Cut CLI-only macOS sign-in automation: if `Tailscale.app` is absent and `! tailscale_ready`, print manual instructions (install Tailscale Mac app or start `tailscaled` with `sudo tailscale up --operator="$USER"`) and exit 1 (Spec §1 Step 4, Test 8). |
| mechanics | blocking | CLI-only macOS `tailscaled` rejects unprivileged `tailscale serve` from `install.sh:339` unless `--operator` is set. | upheld | Resolved by cutting CLI-only macOS sign-in automation above and pointing users to the Tailscale Mac app or `--operator="$USER"` (Spec §1 Step 4, Test 8). |
| mechanics | blocking | Loaded `launchctl` job can satisfy Step 5 while the process is still starting or crashing. | upheld | Added HTTP readiness polling of viewer (`:7373/wheelchair`) and machine (`:7374/v1/status` with `machine.json` secret) matching `test-support/macos/check.sh:37-44` (Spec §1 Step 5, Test 11). |
| mechanics | major | Stale `serve: true` + running services + Tailscale disconnecting between Step 4 and Step 5. | accepted-risk | Rare path (`realism.md`): requires pre-existing running services and a mid-run Tailscale disconnect. Moved to Accepted Risks. |
| mechanics | major | Step 2 fast path skipped Linux `node` path whitespace check, and check only inspected physical path instead of `$(command -v node)`. | upheld | Run post-install verification (checking both literal `$(command -v node)` and resolved physical path on Linux) on both install and fast paths (Spec §1 Step 2, Test 6). |
| mechanics | major | Concurrent bootstrap runs cloning to the same absent destination can race on `mv`, nesting the second staging dir inside the first. | accepted-risk | Rare path (`realism.md`): sub-second race between two simultaneous fresh installs targeting the same absent path. Moved to Accepted Risks. |
| mechanics | major | SSH `WHEELCHAIR_REPO_URL` on a fresh machine without SSH keys fails at Step 3 before Step 4 `gh auth login`. | downgraded | Downgraded to `minor` (default `WHEELCHAIR_REPO_URL` is public HTTPS; SSH URLs are an explicit override for users with SSH git). Noted SSH auth prerequisite in Spec §1 Arguments. |
| mechanics | major | Intel Mac fallback pointed to `README.md` manual Mac path which also uses Homebrew. | downgraded | Downgraded to `minor` (wording on Intel Mac fallback). Named direct tool installs (Xcode CLT, Node from nodejs.org, Tailscale Mac app, tmux, gh) in Spec §1 Step 2 & §2. |
| mechanics | minor | Step 3 rejected unrelated `$target_dir` only after Step 2 could already install packages. | upheld | Moved existing-target pre-check to Step 1 before Step 2 installs packages (Spec §1 Step 1 & Step 3). |

### Round 4 — 2026-11-30

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 3:**
- Spec §1 Step 1: moved existing-target directory validation (worktree, wheelchair markers, origin match) before Step 2 installs packages; added `WHEELCHAIR_VIEWER_URL`, `WHEELCHAIR_MACHINE_URL`, `WHEELCHAIR_READY_TIMEOUT` seams and noted SSH `WHEELCHAIR_REPO_URL` auth prerequisite.
- Spec §1 Step 2: run post-install verification (checking both literal `$(command -v node)` and resolved physical path on Linux) on both install and fast paths; named direct tool installs for Intel Mac without Homebrew.
- Spec §1 Step 4: cut CLI-only macOS Tailscale sign-in automation — when `Tailscale.app` is absent and `! tailscale_ready`, print manual instructions (install Tailscale Mac app or run `sudo tailscale up --operator="$USER"`) and exit 1.
- Spec §1 Step 5: added HTTP readiness polling of viewer (`:7373/wheelchair`) and machine (`:7374/v1/status` with `machine.json` secret) matching `test-support/macos/check.sh:37-44`.
- Spec §2 (`README.md`): added "(untested; ...)" wording for WSL2 in Quick install note and updated Intel Mac note.
- Spec §3 (Tests): updated Tests 6, 8, and 11 for fast-path Node whitespace check, CLI-only macOS Tailscale exit-with-guidance, and HTTP readiness polling.
- Accepted Risks: recorded two rare paths from Round 3 (mid-run Tailscale disconnect with pre-existing running services; concurrent `mv` race to the same absent target dir).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Step 5 lowered HTTP readiness timeout to 15s while claiming to match `test-support/macos/check.sh:39` (60s). | upheld | Changed `WHEELCHAIR_READY_TIMEOUT` default to `60` seconds in Spec §1 Arguments & Step 5. |
| mechanics | blocking | Default machine readiness probe targeted `127.0.0.1:7374`, but signed-in installs bind the machine service to its Tailscale IP (`machine.json`'s `host` and `port`). | upheld | Read `hub_url`, `host`, `port`, and `secret_file` from `machine.json` in Step 5 and added non-loopback `host` test coverage in Test 11. |
| mechanics | blocking | `curl -H` exposes the machine secret in `/proc/<pid>/cmdline`, and arbitrary `WHEELCHAIR_MACHINE_URL` or inherited proxies could leak it. | upheld | Replaced `curl -H` with an inline `python3` `http.client.HTTPConnection` probe (no proxies, no redirects, secret read in-process from `secret_file`, validated IP/loopback targets) and removed `WHEELCHAIR_VIEWER_URL`/`WHEELCHAIR_MACHINE_URL` overrides (Spec §1 Arguments & Step 5). |
| mechanics | blocking | Already-signed-in CLI-only macOS Tailscale passes `tailscale_ready` without `--operator` and fails on unprivileged `tailscale serve`. | upheld | Moved the Darwin CLI-only Tailscale fallback check before `tailscale_ready` so both signed-in and signed-out CLI-only Macs get clear manual instructions and exit 1 (Spec §1 Step 4, Test 8). |
| mechanics | blocking | Intel-without-Homebrew fixture checks hardcoded `/opt/homebrew/bin/brew` and `/usr/local/bin/brew`, picking up macOS CI's host `brew`. | upheld | Added `WHEELCHAIR_BREW_FALLBACK_PATHS` seam (default `/opt/homebrew/bin/brew:/usr/local/bin/brew`; empty in fixture) in Spec §1 Arguments, Step 2, and Test 8. |

### Round 5 — 2026-11-30

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 4:**
- Spec §1 Arguments & Step 5: replaced `curl -H` readiness probe with an inline `python3` `http.client.HTTPConnection` probe reading `hub_url`, `host`, `port`, and `secret_file` from `machine.json` (no proxies, no redirects, secret kept in-process, default `WHEELCHAIR_READY_TIMEOUT=60`); removed `WHEELCHAIR_VIEWER_URL`/`WHEELCHAIR_MACHINE_URL`.
- Spec §1 Step 2: added `WHEELCHAIR_BREW_FALLBACK_PATHS` seam (default `/opt/homebrew/bin/brew:/usr/local/bin/brew`, empty string disables fallback) so the Intel-without-Homebrew fixture stays isolated on macOS CI.
- Spec §1 Step 4: moved the Darwin CLI-only Tailscale check ahead of `tailscale_ready` so both signed-in and signed-out CLI-only Macs get manual fallback instructions and exit 1.
- Spec §3 (Tests): updated Tests 8 and 11 for `WHEELCHAIR_BREW_FALLBACK_PATHS=""`, signed-in CLI-only macOS Tailscale, and non-loopback `machine.json` `host`/`port` HTTP probe.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| mechanics | blocking | Readiness probe hit `hub_url` (`/wheelchair`), which returns `308` in `viewer/server.js:2203-2212`, failing the `2xx` no-redirect check. | upheld | Changed viewer probe path to `/wheelchair/whoami` (returns `200`) and updated Test 11 stub to return `308` on `/wheelchair` and `200` on `/wheelchair/whoami`. |
| mechanics | blocking | Rare path (secret leak — always fixed per `realism.md`): literal-IP check allows a stale `machine.json` IP that no longer belongs to this node to receive the machine secret. | upheld | Validate `machine.json`'s `host` is either loopback (`127.0.0.1` / `::1`) or in this node's current `TailscaleIPs` from `"$ts" status --json`, and test rejection in Test 11. |
| mechanics | major | Installing `Tailscale.app` can leave Homebrew's `tailscale` formula CLI shadowing `PATH`, which `install.sh:51-55` prefers over `Tailscale.app`. | upheld | Detect any non-`.app` `tailscale` on `PATH` on Darwin (even when `Tailscale.app` is also present) and instruct `brew uninstall tailscale && brew install --cask tailscale` (or `--operator="$USER"` + `./install.sh --serve`) in Step 4 and Test 8. |

### Round 6 — 2026-11-30

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 5:**
- Spec §1 Step 4 & Test 8: detect any non-`.app` `tailscale` CLI shadowing `PATH` on Darwin (even when `Tailscale.app` is present) and instruct `brew uninstall tailscale && brew install --cask tailscale` (or `--operator="$USER"` + `./install.sh --serve`).
- Spec §1 Step 5 & Test 11: probe `/wheelchair/whoami` instead of `/wheelchair` (which returns `308` in `viewer/server.js:2203-2212`), and validate `machine.json`'s `host` is either loopback or one of this node's current `TailscaleIPs` from `"$ts" status --json`.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | macOS Homebrew `tailscale` formula users will keep hitting Step 4's stop on re-runs; message should be explicit that the one-command installer stops there until the Mac app is used. | upheld | Clarified Step 4 message to state that the one-command installer requires the Tailscale Mac app and will keep stopping there until the Mac app is installed (or run `./install.sh --serve` directly). |
| mechanics | blocking | Rejecting any `tailscale` CLI outside `.app/` falsely rejects the standalone Mac app's own `/usr/local/bin/tailscale` launcher. | upheld | Restored bundle-presence check (`Tailscale.app` absent) so `/usr/local/bin/tailscale` works when `Tailscale.app` is installed, and added Homebrew-shadowing hint if `tailscale_ready` fails after Mac app sign-in (Spec §1 Step 4, Test 8). |
| mechanics | blocking | `cd "$ancestor" && pwd -P` resolves `..` after a symlink logically instead of physically (`cd -P "$ancestor" && pwd -P`). | upheld | Changed Step 1 ancestor resolution to `cd -P "$ancestor" && pwd -P`. |
| mechanics | major | After switching tailnets, `install.sh:219` keeps the old `machine.json` IP and Step 5 gives no recovery guidance. | downgraded | Downgraded to `minor` (error-message recovery guidance for an existing `install.sh` tailnet-switch edge case). Added explicit instructions in Step 5 to update/remove `machine.json` and `machines.json` when `host` does not match loopback or current `TailscaleIPs`. |

### Round 7 — 2026-11-30

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 6:**
- Spec §1 Step 1: changed physical ancestor resolution to `cd -P "$ancestor" && pwd -P` so `..` after a symlink resolves physically.
- Spec §1 Step 4 & Test 8: restored bundle-presence check (`Tailscale.app` absent) so the standalone Mac app's `/usr/local/bin/tailscale` launcher is accepted; clarified that the one-command installer stops on CLI-only macOS until the Mac app is installed, and added a Homebrew-shadowing hint if `tailscale_ready` fails after Mac app sign-in.
- Spec §1 Step 5: added explicit recovery guidance (update or remove `machine.json` and `machines.json`) when `machine.json`'s `host` does not match loopback or this node's current `TailscaleIPs`.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Step 5 stale-IP recovery offered removing `machines.json`, which deletes remote machine registrations on a hub. | upheld | Changed Step 5 message to tell users to remove `machine.json` and update only this machine's own entry in `machines.json` (never remove `machines.json`). |
| mechanics | blocking | `cd -P "$ancestor"` leaves `..` components in the non-existent suffix unchecked (e.g. `$HOME/new/../.local/state/wheelchair/worktrees/demo`). | upheld | Reject any `..` path component in the non-existent suffix in Step 1 before package installation and added fixture in Test 5. |
| mechanics | blocking | Signed-in Homebrew `tailscale` CLI can still shadow `Tailscale.app` on `PATH` and pass `tailscale_ready`, then fail on unprivileged `tailscale serve`. | upheld | Require `tailscale` on `PATH` on Darwin to be app-backed (resolved inside `.app/` or a launcher wrapper script referencing `Tailscale.app/Contents/MacOS/Tailscale`), and added fixtures for both the standalone launcher (pass) and signed-in shadowing formula (reject) in Test 8. |
| mechanics | major | Stale-IP recovery offered removing `machines.json`, dropping remote workers on a hub. | upheld | Fixed alongside the intent finding above: remove `machine.json` and update only this machine's own entry in `machines.json`. |

### Round 8 — 2026-11-30

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 7:**
- Spec §1 Step 1 & Test 5: reject any `..` path component in the non-existent target suffix before package installation.
- Spec §1 Step 4 & Test 8: on Darwin, require any `tailscale` on `PATH` to be app-backed (resolved inside `.app/` or a launcher wrapper script referencing `Tailscale.app/Contents/MacOS/Tailscale`), covering standalone launcher (pass) and signed-in shadowing formula (reject).
- Spec §1 Step 5: stale-IP recovery now instructs removing `machine.json` and updating only this machine's own entry in `machines.json` (never removing `machines.json`).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Step 4 final `tailscale_ready` failure message still included the Homebrew-shadowing hint, which is now unreachable because the earlier app-backed check exits first. | upheld | Dropped the unreachable Homebrew-shadowing hint from Step 4's final `tailscale_ready` failure message. |
| mechanics | blocking | Existing `machine.json` stale Tailscale IP should be checked before running `./install.sh --serve` so the restarted viewer cannot send the secret to the old IP and recovery prints before service failure. | upheld | Added pre-serve check of existing `machine.json` `host` at the start of Step 5 before invoking `./install.sh --serve`. |
| mechanics | major | Stale-IP recovery told users to delete `machine.json`, which would reset custom `hub_url`/`port`/`secret_file`; tell them to update `host` in place. | downgraded | Downgraded to `minor` (error-message wording for tailnet-switch recovery) and fixed: instruct updating `host` in place in `machine.json` and this machine's matching entry in `machines.json`. |
| mechanics | minor | Test 5's `..` suffix example could pass via the worktree guard even if `..` rejection were missing. | upheld | Updated Test 5 to use `$HOME/new/../wheelchair` (outside worktrees), asserting the path-normalization diagnostic and that no package commands ran. |

### Round 9 — 2026-11-30

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 8:**
- Spec §1 Step 4: dropped unreachable Homebrew-shadowing hint from final `tailscale_ready` failure message.
- Spec §1 Step 5: check an existing `machine.json` `host` against loopback / current `TailscaleIPs` before running `./install.sh --serve`, and instruct updating `host` in place in `machine.json` and this machine's matching entry in `machines.json`.
- Spec §3 Test 5: use `$HOME/new/../wheelchair` outside worktrees and assert the path-normalization diagnostic and zero package commands.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Test 11 does not seed a stale `machine.json` before invoking bootstrap and assert `./install.sh --serve` was never called. | upheld | Split off to follow-up thread (Decision 14). |
| mechanics | blocking | Viewer routes the machine secret using `address`/`host` in `machines.json`, so checking only `machine.json` before restart can still leave the local `machines.json` entry pointing at an old IP. | upheld | Split off to follow-up thread (Decision 14). |
| mechanics | major | Step 5 derives the local viewer probe from `machine.json`'s `hub_url` (which is the machine callback URL and may point to a remote hub on workers) instead of the local viewer endpoint (`127.0.0.1:7373`). | upheld | Split off to follow-up thread (Decision 14). |
| mechanics | minor | Test 11 should seed stale `machine.json` before invoking bootstrap and assert `./install.sh --serve` was never called. | upheld | Split off to follow-up thread (Decision 14). |

### Round 10 — 2026-11-30

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 9:**
- Decision 14 (user-approved split): removed Step 5's post-install HTTP readiness polling and pre-serve stale `machine.json`/`machines.json` tailnet IP validation (along with `WHEELCHAIR_READY_TIMEOUT` and the corresponding Test 11 assertions), moving them to a dependent follow-up stub thread. Step 5 retains `.serving` (`serve: true` + non-empty `origin`) and `systemctl --user is-active` / `launchctl print` service-readiness checks.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| mechanics | minor | Step 1 existing-target origin check could invoke Apple's stub `/usr/bin/git` before Step 2's Xcode CLT check. | upheld | Use `.git/config` fallback whenever `git` is unavailable or unusable (including when `xcode-select -p` fails on Darwin) in Spec §1 Step 1. |
| mechanics | minor | Step 5 negative fixtures should independently test `serve: true` with empty `origin` and each service check failing while the other succeeds. | upheld | Added independent negative cases for empty `origin`, viewer-only failure, and machine-only failure in Spec §3 Test 11. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | tricky — `install/bootstrap.sh` (Spec §1) and fixtures `install/test/bootstrap-test.sh` + invocation from `install/test/run.sh` (Spec §3) | `install/bootstrap.sh`, `install/test/bootstrap-test.sh`, `install/test/run.sh` (invocation only) | standard / gpt-6.1-terra; attempt 2: standard / gpt-6.1-terra, effort xhigh (rung 1: rewritten brief + effort step after attempt 1 hit the fails-twice guardrail with tests 7 failing and many §3 sub-cases missing) | wc-7d75f32df197-worker (attempt 1, blocked); wc-7d75f32df197-worker-3 (attempt 2) | Spec §5 commands | done |
| T2 | README Quick install / Manual setup / After install split and pointers; `AGENTS.md` `install/` router row (Spec §2) | `README.md`, `AGENTS.md` | standard / gpt-6.1-terra (asked for claude; hub fell back to gpt) | wc-7d75f32df197-worker-2 | grep checks + `pick-tests.js` commands | done |

## Log

- 2026-11-30: IDEA.md confirmed; PLAN.md created in `planning` status. Checked `session leads`: no overlapping active threads.
- 2026-11-30: Q1 answered (Debian/Ubuntu + WSL2 + macOS). Resolved Watch List #1 (`install/test/run.sh:577-594`) and #2 (`origin` URL).
- 2026-11-30: Q2 answered (inline sign-ins).
- 2026-11-30: Q3 answered (`~/wheelchair`, overridable). Checked `session leads`: no active overlaps. Finalized Spec and set `status: ready-for-review`.
- 2026-11-30: Round 1 triaged (20 findings, all upheld) and fixed in Spec; starting Round 2.
- 2026-11-30: Round 2 triaged (12 findings: 10 upheld, 2 downgraded and fixed) and fixed in Spec; starting Round 3.
- 2026-11-30: Round 3 triaged (10 findings: 6 upheld, 2 downgraded, 2 rare-path accepted-risk) and fixed in Spec. Review budget reached (3 triaged rounds without a clean one); posting `needs` card for user decision.
- 2026-11-30: User chose "Keep all checks and continue" (budget reset); starting Round 4.
- 2026-11-30: Round 4 triaged (5 findings, all upheld) and fixed in Spec; starting Round 5.
- 2026-11-30: Round 5 triaged (3 findings, all upheld) and fixed in Spec; starting Round 6.
- 2026-11-30: Round 6 triaged (4 findings: 3 upheld, 1 downgraded to minor) and fixed in Spec. Review budget reached (3 triaged rounds since last user decision without a clean one); posting `needs` card.
- 2026-11-30: User chose "Run another check pass" (budget reset); starting Round 7.
- 2026-11-30: Round 7 triaged (4 findings, all upheld) and fixed in Spec; starting Round 8.
- 2026-11-30: Round 8 triaged (4 findings: 3 upheld, 1 downgraded to minor) and fixed in Spec; starting Round 9.
- 2026-11-30: Round 9 triaged (4 findings, all upheld, all in Step 5's HTTP readiness & stale-IP verification — 3rd consecutive round for that part with rest of Spec settled). Offering split per `lead.md`.
- 2026-11-30: User chose "Split it off" (Decision 14). Removed HTTP readiness polling and stale-IP verification from Spec, posting dependent stub card, and starting Round 10.
- 2026-11-30: Round 10 clean (0 intent, 2 minor mechanics fixed). Added Spec Mermaid diagram, passed Ready check (`session list` ok, `project_tools.problems: []`, Codex preflight fresh 75h), set `status: approved`, and posted `approval` card.
- 2026-11-30: Build started (status: implementing). Prior Work empty. Dispatched T1 and T2 in parallel (disjoint files).
- 2026-11-30 — Choice: T2, README.md Windows/macOS fallbacks: Windows step 5 links Manual setup and After install; macOS step 2 links After install.
- 2026-11-30 — Choice: T2, README.md After install: the `tailscale serve` acceptance sentence moved from old step 2 into After install item 1 (Spec puts mapping acceptance in After install); steps renumbered 1-3.
- 2026-11-30 — Choice: T2, README.md Quick install: WSL2 named only in the "untested" sentence; Apple Silicon worded "installs Homebrew if needed"; `--dir` shown inline as `bash "$t" --dir <path>`.
- 2026-11-30 — Choice: T2, AGENTS.md `install/` row: `bootstrap.sh` listed first, `test/bootstrap-test.sh` after `test/run.sh`.
- 2026-11-30 — T2 accepted (band: scout): Spec §2 items present, cross-references fixed, only `README.md` and `AGENTS.md` changed; worker reported 1 of the 4 choices, scout listed the rest.
- 2026-11-30: T1 attempt 1 came back blocked (fails-twice guardrail; Test 7 apt failing, several §3 sub-cases missing, `run.sh` not run). Not merged. Rewrote brief (lists defects and missing sub-cases, clarifies the stop rule applies only after the work is believed complete) and started attempt 2 at standard with effort xhigh.
- 2026-11-30 — Choice: T1, `install/test/bootstrap-test.sh` no-controlling-terminal case: uses `setsid` when present, prints a `SKIP` line otherwise.
- 2026-11-30 — Choice: T1, `install/bootstrap.sh` argument parsing: a `--dir` value starting with `-` is treated as missing (exit 2).
- 2026-11-30 — Choice: T1, `install/bootstrap.sh` Homebrew install: after running Homebrew's installer, `shellenv` is taken from `/opt/homebrew/bin/brew` (Apple Silicon only reaches this branch).
- 2026-11-30 — Choice: T1, `install/bootstrap.sh` gh apt source: the `github-cli.list` line is written to the shared temp file and placed with `sudo install -D -m 644`, arch from `dpkg --print-architecture`.
- 2026-11-30 — Choice: T1, `install/bootstrap.sh` Linux Tailscale: `tailscaled` is enabled via sudo even when no terminal is available, before the sign-in check fails.
- 2026-11-30 — Choice: T1, `install/test/run.sh`: bootstrap suite runs after run.sh's own `RESULT` line, so a run.sh failure stops before it (set -e) and a bootstrap failure fails run.sh.
- 2026-11-30 — T1 accepted (band: self, tricky): read the whole of `install/bootstrap.sh` against Spec §1 and the fixture harness; re-ran `bash -n` for both files and `bash install/test/run.sh` (217 passed + 49 passed, exit 0). Worker reported 1 choice; I listed 5 more from the diff. Attempt-1 branch `wc-7d75f32df197-w1` was superseded, not merged.
