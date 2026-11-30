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

## Spec

### 1. Bootstrap script (`install/bootstrap.sh`)

Create an executable Bash script `install/bootstrap.sh` (`#!/usr/bin/env bash`, `set -euo pipefail`) that is **Bash 3.2+ compatible** (no associative arrays, `mapfile`/`readarray`, `${var,,}`, or `|&`, so it runs on macOS's default `/bin/bash` as well as Linux).

#### Arguments and environment variables
- `--dir <path>`: target clone directory (overrides `WHEELCHAIR_DIR`; default `$HOME/wheelchair`).
- `-h` / `--help`: print short usage and exit 0.
- Missing value after `--dir` or any unknown flag: print usage to stderr and exit 2.
- Environment overrides:
  - `WHEELCHAIR_DIR`: default target clone directory (default `$HOME/wheelchair`).
  - `WHEELCHAIR_REPO_URL`: git clone URL (default `https://github.com/brilliantshine/wheelchair.git`).
  - `WHEELCHAIR_BRANCH`: optional branch passed to `git clone --branch` when set.
  - Testing seams (matching `install.sh` conventions):
    - `WHEELCHAIR_PLATFORM`: overrides `uname -s` (`Linux` or `Darwin`).
    - `WHEELCHAIR_TAILSCALE_APP`: overrides `/Applications/Tailscale.app/Contents/MacOS/Tailscale`.
    - `WHEELCHAIR_SYSTEMD_RUN_DIR`: overrides `/run/systemd/system`.
    - `WHEELCHAIR_WSL_ENV`: `1` forces WSL2 detection, `0` disables it; when unset, detect WSL2 via `WSL_DISTRO_NAME` being non-empty or `/proc/version` containing `microsoft` (case-insensitive).
    - `WHEELCHAIR_BOOTSTRAP_TTY`: `1` treats the session as interactive (without opening `/dev/tty`), `0` treats it as non-interactive; when unset, interactive means `[ -t 0 ] || [ -r /dev/tty ]`.

#### Interactive input handling (pipe-safe)
- When running interactive commands (`sudo`, `gh auth login`, `tailscale up`, macOS Enter prompt, `./install.sh --serve`), if stdin is not a terminal (`! [ -t 0 ]`), `WHEELCHAIR_BOOTSTRAP_TTY` is not `1`, and `/dev/tty` is readable, redirect stdin from `/dev/tty` so both `bash <(curl -fsSL ...)` and `curl -fsSL ... | bash` work cleanly.

#### Step 1: Platform and WSL2 pre-checks
1. Read platform via `WHEELCHAIR_PLATFORM:-$(uname -s)`. If neither `Linux` nor `Darwin`, print a plain error naming the unsupported OS and pointing to `README.md`, and exit 1.
2. On `Linux` when WSL2 is detected:
   - Reject any target directory under `/mnt/[a-zA-Z]/` (or equal to `/mnt/[a-zA-Z]`) with a clear message explaining that Windows drives under `/mnt/` break git and file permissions, recommending `~/wheelchair`, and exit 1.
   - Check `[ -d "${WHEELCHAIR_SYSTEMD_RUN_DIR:-/run/systemd/system}" ]`. If absent, print the exact `/etc/wsl.conf` snippet (`[boot]` / `systemd=true`) and `wsl --shutdown` instruction and exit 1.

#### Step 2: Dependency check and installation
Required tools: `git`, `curl`, `tmux`, `python3`, `gh`, `node` (major version >= 20) with `npm`, and `tailscale` (found via `command -v tailscale`, or on `Darwin` via `-x "${WHEELCHAIR_TAILSCALE_APP:-/Applications/Tailscale.app/Contents/MacOS/Tailscale}"`).

- Helper `node_ok`: returns 0 iff `command -v node` and `command -v npm` both succeed and `node -e 'process.stdout.write(process.versions.node)'` reports a numeric version with major >= 20.
- **Fast path (idempotent):** if every required tool is present and `node_ok` succeeds, skip all package-manager commands and move directly to Step 3 (works on any Linux distro and macOS with zero `sudo`).
- **Debian/Ubuntu (Linux with `command -v apt-get`):**
  - Helper `run_sudo`: if `$(id -u)` is 0, runs `"$@"`; otherwise requires `command -v sudo` (exiting 1 with a clear message if absent) and runs `sudo "$@"`.
  - If any of `git`, `curl`, `tmux`, `python3` are missing (or `ca-certificates`/`gnupg` are needed for adding `node`/`gh` repos), run `run_sudo apt-get update` and `run_sudo apt-get install -y` for the needed base packages.
  - If `! node_ok`: add the NodeSource Node 20 repository (`curl -fsSL https://deb.nodesource.com/setup_20.x | run_sudo bash -`) and run `run_sudo apt-get install -y nodejs`.
  - If `! command -v gh`: install GitHub CLI's official apt keyring (`/etc/apt/keyrings/githubcli-archive-keyring.gpg`) and apt source (`/etc/apt/sources.list.d/github-cli.list`), run `run_sudo apt-get update`, and `run_sudo apt-get install -y gh`.
  - If Tailscale CLI is missing: run `curl -fsSL https://tailscale.com/install.sh | run_sudo sh`.
- **Other Linux (no `apt-get`):**
  - Print the exact list of missing tools (naming `node (20+)` when Node is missing or < 20), point to `README.md`, and exit 1.
- **macOS (`Darwin`):**
  - If `! command -v git` or `! command -v python3`, check `xcode-select -p >/dev/null 2>&1`. If missing, tell the user Xcode Command Line Tools are required, trigger `xcode-select --install` when interactive, and exit 1 telling them to re-run once Xcode tools finish installing.
  - If `! command -v brew`: check `/opt/homebrew/bin/brew` and `/usr/local/bin/brew` and `eval "$(<brew> shellenv)"` if present. If still missing: when interactive, run the official Homebrew install script (`curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh`) and `eval` its `shellenv`; when non-interactive, print instructions to install Homebrew from `https://brew.sh` and exit 1.
  - For missing `git`, `curl`, `tmux`, `python3`, `gh`: install only the missing formulas via `brew install ...`.
  - If `! node_ok`: if `command -v node` is absent, run `brew install node`; if present with version < 20, run `brew upgrade node` (falling back to `brew install node` if not brew-managed).
  - If Tailscale CLI is missing: run `brew install --cask tailscale`.
- **Post-install verification:** re-check every required tool (`git`, `curl`, `tmux`, `python3`, `gh`, `node_ok`, Tailscale CLI). If anything is still missing, print what is missing and exit 1.

#### Step 3: Clone or reuse wheelchair
- If `$target_dir` does not exist:
  - Create its parent directory (`mkdir -p "$(dirname "$target_dir")"`) and run `git clone` (`--branch "$WHEELCHAIR_BRANCH"` if set) `"$repo_url" "$target_dir"`.
- If `$target_dir` already exists:
  - Verify it is a wheelchair git checkout (`[ -e "$target_dir/.git" ] && [ -f "$target_dir/install.sh" ]`).
  - If not (an unrelated existing file or non-empty directory), print a clear error telling the user `$target_dir` already exists and to pass `--dir <path>` or `WHEELCHAIR_DIR=<path>`, and exit 1 without modifying or deleting anything.
  - If `$target_dir/.git` is a regular file (linked worktree), exit 1 with a clear message explaining that wheelchair must be installed from a canonical clone, not a worktree (matching `install/guard.sh`).
  - Otherwise, reuse `$target_dir`. If `git -C "$target_dir" status --porcelain --untracked-files=no` is empty and `git -C "$target_dir" remote get-url origin >/dev/null 2>&1`, attempt `git -C "$target_dir" pull --ff-only` (on failure, print a warning and continue with the existing checkout rather than failing or discarding commits).

#### Step 4: Inline sign-ins (`gh` and Tailscale)
1. **GitHub CLI (`gh`):**
   - Run `gh auth status >/dev/null 2>&1`.
   - If non-zero:
     - If interactive, print a short plain message and run `gh auth login`.
     - Re-check `gh auth status >/dev/null 2>&1`. If still non-zero (or non-interactive), print `"GitHub CLI is not signed in. Run 'gh auth login', then re-run this installer."` to stderr and exit 1.
2. **Tailscale:**
   - Read `Self.DNSName` via `"$ts" status --json` parsed by `python3` (same logic as `install.sh:274-281`, stripping trailing `.`).
   - If empty:
     - On `Linux`: if `[ -d "${WHEELCHAIR_SYSTEMD_RUN_DIR:-/run/systemd/system}" ]` and `command -v systemctl`, ensure `tailscaled` is running (`systemctl is-active --quiet tailscaled || run_sudo systemctl enable --now tailscaled`). If interactive, print a short plain message and run `run_sudo "$ts" up`.
     - On `Darwin`: if interactive, run `open -a Tailscale >/dev/null 2>&1 || true`, print a prompt asking the user to sign in to the Tailscale app and press Enter, and wait for Enter.
     - Re-check `Self.DNSName`. If still empty (or non-interactive), print platform-appropriate Tailscale sign-in instructions and `"Then re-run this installer."` to stderr and exit 1.

#### Step 5: Run `./install.sh --serve`
- Change directory to `$target_dir` and run `./install.sh --serve` (attaching stdin to `/dev/tty` when piped and interactive, so `install.sh`'s Tailscale mapping confirmation prompts work).
- Propagate `./install.sh --serve`'s exit code.
- Never install or touch `sudo-helper`.

### 2. Documentation (`README.md` and `AGENTS.md`)

- **`README.md`:**
  - Under `## Using the app` → `### First time`, lead with a **Quick install** section containing the single command:
    ```bash
    bash <(curl -fsSL https://raw.githubusercontent.com/brilliantshine/wheelchair/main/install/bootstrap.sh)
    ```
  - Briefly explain in plain language what it does (supports Debian/Ubuntu, WSL2 with systemd enabled, and macOS; installs missing tools, clones to `~/wheelchair`, walks through GitHub and Tailscale sign-ins if needed, and runs `./install.sh --serve`; safe to re-run; `--dir <path>` or `WHEELCHAIR_DIR` changes the folder).
  - Keep all existing manual steps intact directly below under `#### Manual setup`, plus existing `On macOS` and `On Windows` sections.
- **`AGENTS.md`:**
  - Update the `install/` row in the "Where to go" table to list `bootstrap.sh` and `test/bootstrap-test.sh`.

### 3. Tests (`install/test/bootstrap-test.sh` and `install/test/run.sh`)

- Add `install/test/bootstrap-test.sh` (Bash 3.2 compatible, isolated temp homes/dirs, local bare git repo for `WHEELCHAIR_REPO_URL`, command shims only — no real network, sudo, or home changes).
- Invoke `bash "$ROOT/install/test/bootstrap-test.sh"` from `install/test/run.sh` so existing CI and `test-support/full-run.sh` run it automatically (including macOS CI).
- Test cases in `install/test/bootstrap-test.sh`:
  1. **All dependencies present & signed in:** clones local bare repo into `WHEELCHAIR_DIR`, skips package managers, invokes `./install.sh --serve`, exits 0.
  2. **Idempotent re-run:** re-running on an existing clean clone pulls ff-only, skips re-cloning, invokes `./install.sh --serve`, exits 0.
  3. **Existing unrelated directory:** refuses cleanly with non-zero exit and leaves directory contents untouched.
  4. **Linked worktree target:** refuses cleanly with non-zero exit when target `.git` is a file.
  5. **Debian/Ubuntu missing deps (`apt-get` shim):** installs only missing tools, upgrades Node when < 20, skips already-present tools, and continues to clone + `./install.sh --serve`.
  6. **macOS missing deps (`WHEELCHAIR_PLATFORM=Darwin`, `brew` shim):** installs missing formulas and Tailscale cask via `brew`, continues to clone + `./install.sh --serve`.
  7. **Unsupported Linux (no `apt-get`, missing deps):** prints missing tools and exits non-zero.
  8. **WSL2 guards:** rejects `/mnt/c/wheelchair` target; rejects missing systemd dir and prints `/etc/wsl.conf` instructions.
  9. **Inline sign-in recovery & failure:** runs `gh auth login` when `gh auth status` fails and continues once it succeeds; runs `sudo tailscale up` on Linux when DNS name is empty and continues once DNS name appears; fails non-zero before `./install.sh --serve` when non-interactive or sign-in stays incomplete.
  10. **CLI flag handling:** `--dir <path>` overrides clone target; `--help` exits 0; unknown flag exits 2.

### 4. Non-goals (from `IDEA.md`)
- No AI-agent-driven install prompt or workflow.
- No automatic installation or updates of `sudo-helper`.
- No changes to `install.sh`'s existing `--serve` exit behavior when Tailscale is missing (`install/test/run.sh:577-594`).
- No Fedora (`dnf`) or Arch (`pacman`) auto-install recipes.

### 5. Targeted validation commands
- `bash -n install/bootstrap.sh install/test/bootstrap-test.sh`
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

- 2026-11-30: IDEA.md confirmed; PLAN.md created in `planning` status. Checked `session leads`: no overlapping active threads.
- 2026-11-30: Q1 answered (Debian/Ubuntu + WSL2 + macOS). Resolved Watch List #1 (`install/test/run.sh:577-594`) and #2 (`origin` URL).
- 2026-11-30: Q2 answered (inline sign-ins).
- 2026-11-30: Q3 answered (`~/wheelchair`, overridable). Checked `session leads`: no active overlaps. Finalized Spec and set `status: ready-for-review`.
