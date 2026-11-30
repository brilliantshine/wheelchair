---
slug: smoother-install
status: planning
created: 2026-11-30
---

# One-command installer for wheelchair

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

### Q3: Where should the installer clone wheelchair by default?
- **Context:** Systemd and launchd services point directly at the canonical clone path, so the one-command installer needs a predictable default folder.
- **Options:**
  1. `~/wheelchair` (overridable via env var / flag).
  2. Prompt interactively during install, defaulting to `~/wheelchair`.
  3. `~/.local/share/wheelchair` (hidden directory).
- **Recommendation:** Option 1 (`~/wheelchair`, overridable) — easy to find, avoids `/mnt/c` on WSL, and keeps the run non-interactive except for real auth/sudo prompts.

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

## Spec

*(In progress — growing as Open Questions land.)*

### 1. Entry point & README
- New bootstrap script at `install/bootstrap.sh` (Bash 3.2+ compatible so it runs on macOS's default `/bin/bash` as well as Linux).
- `README.md` leads "Using the app → First time" with the one-command install (e.g. `bash <(curl -fsSL https://raw.githubusercontent.com/brilliantshine/wheelchair/main/install/bootstrap.sh)`), while keeping the existing manual instructions below it.

### 2. Supported platforms & dependency installation
- **Debian / Ubuntu (including WSL2):** detects `apt-get`, checks for `git`, `curl`, `tmux`, `python3`, `gh`, `node` (>= 20) + `npm`, and `tailscale`. Installs only what is missing (using official NodeSource 20+ repo if `node` is missing or < 20, official GitHub CLI apt repo if `gh` is missing, and Tailscale's official install script if `tailscale` is missing). On WSL2 without systemd enabled, detects it and prints the exact `/etc/wsl.conf` + `wsl --shutdown` steps and exits non-zero.
- **macOS (Darwin):** checks for Xcode Command Line Tools (`xcode-select -p`) and Homebrew (`brew`), installing or guiding clearly if missing; installs missing `node`, `tmux`, `git`, `gh`, `python3`, `curl` via `brew install` (or upgrades `node` if < 20), and checks for Tailscale CLI or `/Applications/Tailscale.app` (installing Tailscale via Homebrew cask or guiding to the Mac app if missing).
- **Other Linux distros:** if any required tool is missing, prints the exact missing tools and exits non-zero with a pointer to the manual README steps; if all tools are already installed, proceeds normally.

### 3. Inline sign-ins (`gh` and Tailscale)
- **GitHub CLI (`gh`):** check `gh auth status`. If not signed in, run `gh auth login` inline (connecting stdin to `/dev/tty` when available; if non-interactive, exit non-zero telling the user to run `gh auth login` and re-run the installer).
- **Tailscale:** check for a Tailscale DNS name (using the same `tailscale status --json` check `install.sh` uses). If not signed in / no DNS name:
  - On Linux (including WSL2): ensure `tailscaled` is running (via `sudo systemctl enable --now tailscaled` when systemd is active), then run `sudo tailscale up` inline.
  - On macOS: open `/Applications/Tailscale.app` if not running and prompt the user to sign in and press Enter (re-checking DNS name afterwards).
  - Verify a Tailscale DNS name is present before running `./install.sh --serve`; if still absent, exit non-zero with clear instructions to finish Tailscale sign-in and re-run the same command.

*(Clone location to be added once Q3 is settled.)*

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- 2026-11-30: IDEA.md confirmed; PLAN.md created in `planning` status. Checked `session leads`: no overlapping active threads.
- 2026-11-30: Q1 answered (Debian/Ubuntu + WSL2 + macOS). Resolved Watch List #1 (`install/test/run.sh:577-594`) and #2 (`origin` URL).
