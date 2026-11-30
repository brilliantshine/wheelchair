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

### Q1: Which platforms should the one-command installer support?
- **Context:** Wheelchair runs on Linux (systemd), macOS (launchd), and WSL2 (Linux with systemd). Installing missing dependencies (`node` 20+, `npm`, `tmux`, `git`, `gh`, `python3`, `curl`, `tailscale`) requires knowing which package managers to drive.
- **Options:**
  1. Debian/Ubuntu (including WSL2) + macOS (Homebrew) — clear manual fallback message on other distros.
  2. Linux (`apt`, `dnf`, `pacman`) + macOS (Homebrew).
  3. Debian/Ubuntu (including WSL2) only; macOS stays manual via README.
- **Recommendation:** Option 1 (Debian/Ubuntu + WSL2 + macOS) — covers the main platforms wheelchair documents and tests (including macOS CI) without maintaining untested Fedora/Arch package recipes.

### Q2: How should the installer handle GitHub (`gh`) and Tailscale sign-ins?
- **Context:** `install.sh --serve` needs a signed-in Tailscale tailnet (DNS name) to set up services and mappings, and wheelchair threads need `gh` signed in to open PRs. Today `install.sh` neither checks `gh` auth nor fails when Tailscale isn't signed in.
- **Options:**
  1. Run sign-in inline (`gh auth login`, `sudo tailscale up` on Linux / launch Tailscale app on macOS) when not yet signed in, then continue straight into `./install.sh --serve`.
  2. Install dependencies and clone the repo, then stop with exact sign-in commands and tell the user to re-run the same one-command installer once signed in.
- **Recommendation:** Option 1 (inline sign-in) — keeps it a single uninterrupted run for first-time users while still working cleanly if they Ctrl-C and re-run later.

### Q3: Where should the installer clone wheelchair by default?
- **Context:** Systemd and launchd services point directly at the canonical clone path, so the one-command installer needs a predictable default folder.
- **Options:**
  1. `~/wheelchair` (overridable via env var / flag).
  2. Prompt interactively during install, defaulting to `~/wheelchair`.
  3. `~/.local/share/wheelchair` (hidden directory).
- **Recommendation:** Option 1 (`~/wheelchair`, overridable) — easy to find, avoids `/mnt/c` on WSL, and keeps the run non-interactive except for real auth/sudo prompts.

## Watch List

Things noticed that need looking into — not yet decisions for the user. Written down the
moment they're spotted so they can't be forgotten, surfaced to the user one line at a
time as they appear, and emptied before Stage 1 exits.

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| 1 | 2026-11-30 | Check `install/test/run.sh` to see whether existing tests rely on `install.sh --serve` exiting 0 when Tailscale is missing/unauthenticated, before deciding whether `install.sh` or only the bootstrap script should fail on missing Tailscale. | no | open |
| 2 | 2026-11-30 | Check exact GitHub repo remote URL (`git remote get-url origin`) so the README one-liner and bootstrap clone URL match the canonical repository. | no | open |

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Skip UI mockups; this feature is a terminal bootstrap script and README update with no app UI changes. | No visible app screens are added or changed. | defaulted |
| 2 | Place the bootstrap script at `install/bootstrap.sh` and expose it as a one-line `curl` command at the top of `README.md`, keeping manual instructions below. | Fits the existing `install/` directory layout (`AGENTS.md`) without cluttering the repo root, and keeps existing manual docs intact. | defaulted |
| 3 | Make re-running the bootstrap script idempotent: skip already-installed tools (with Node >= 20), reuse an existing wheelchair clone, and skip already-authenticated `gh`/Tailscale. | Matches IDEA.md's "What good looks like" so stopping halfway and re-running always recovers cleanly. | defaulted |
| 4 | Run `./install.sh --serve` from the bootstrap script so the app and machine services are started automatically. | New users running the one-command installer want the app up and reachable from their browser/phone. | defaulted |

## Spec

To be filled as Open Questions are settled.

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
