---
slug: starting-branch
status: planning   # planning | ready-for-review | approved | implementing | verifying | done
created: 2026-12-25
---

# Choose the branch threads start from

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves.

## Open Questions

### Q3: How is a running thread's work moved, and what does the user see while it happens?
- **Context:** needs a new machine operation (no reset or rebase exists today). See Evidence.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | Moving a thread rewrites its branch | Which saved commit ids (done heads, build results, comparison evidence, planning input commits) go stale, and how a build in progress is paused | yes | |
| W2 | Thread d33b7dd4b4fe changes the same finishing code | Overlap confirmed by its lead | no | Settled by Decision 10; reread that branch before building |
| W3 | GitHub closes a PR when its base branch is deleted in some cases | What a thread does when its chosen branch disappears | no | |
| W4 | An older machine service ignores unknown start fields | A thread asked to start from `dev` must never silently start from `main` | no | |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan mode: two-part, then changed to thorough before PLAN.md existed; hardening is in scope | "let's do the full hardening as well here" | user |
| 2 | The branch is set per project and can be changed per thread on the New thread screen | Set once, one-offs still possible | user |
| 3 | A running thread can switch by telling its agent, any time before its work is merged; only its own changes move | Wrong branch is often noticed late | idea-change |
| 4 | A missing branch can be created from the app; `wc/` branches are never listed | Asked for directly | user |
| 5 | The project setting is stored on the hub per repository path, like the repo law setting; a multi-repo project has one per member repository | Existing pattern (`viewer/app/routes.js:650`), and member repos have separate branches | defaulted |
| 6 | Changing a project's setting affects only threads started afterwards | A running thread should not move without being told to | defaulted |
| 7 | If the chosen branch is gone when a thread starts, the start fails and says so; it never falls back to another branch | Falling back would send work to `main` unnoticed | defaulted |
| 8 | A follow-up that depends on its parent starts from the parent's branch; an independent one uses the project setting | The parent's merged work is only on the parent's branch | defaulted |
| 9 | A new branch starts from the repository's default branch unless the user picks another branch in the create form | "default main. but it should let the user choose as well" | user |
| 10 | Overlap with d33b7dd4b4fe: shared work is the branch a new round starts from, which that thread builds now as always the repository default. A new round keeps the thread's chosen branch; this plan changes that thread's round start to use it, and is built after that thread merges (overlap card ba83054e-b828-e967-8490-0d8463fac8d8) | A `dev` thread's next round must not go to `main` unnoticed | user |
| 11 | Mockups agreed: question 256a0b0e-8482-c6e4-4d31-6358ee572315, group ga-ba86503d-b785-4d28-b9e5-a1024a5192fc, version gv-2b29ede1-f640-4e17-819b-552d9d729c3c. Files in order: `docs/plans/starting-branch/artifacts/mockup-picker-phone-v2.html` (New thread: find a branch, 390x1000, 299c919b-e90c-40e5-8f1e-9d5501e2f7a6); `docs/plans/starting-branch/artifacts/mockup-picker-desktop-v2.html` (New thread: find a branch, 1200x1000, 54b4f68a-1138-446e-aff0-85d89eab6196); `docs/plans/starting-branch/artifacts/mockup-create-phone-v2.html` (New thread: create a branch, 390x1050, accd1b84-f418-4777-b9b6-281610ea9bdc); `docs/plans/starting-branch/artifacts/mockup-create-desktop-v2.html` (New thread: create a branch, 1200x1050, 845be700-e4fb-41aa-9a85-9a661eddc7ae); `docs/plans/starting-branch/artifacts/mockup-settings-phone-v3.html` (Project settings: starting branch, 390x1000, cf8380dc-61a4-4385-a175-b1664a253da2); `docs/plans/starting-branch/artifacts/mockup-settings-desktop-v3.html` (Project settings: starting branch, 1200x1000, df07adaa-e3ad-41d2-9422-83462f5f25a1); `docs/plans/starting-branch/artifacts/mockup-settings-phone-create.html` (Project settings: create a branch, 390x1000, a873839d-a64b-4498-a572-a00152dcf541); `docs/plans/starting-branch/artifacts/mockup-settings-desktop-create.html` (Project settings: create a branch, 1200x1000, bc71bd81-5e2d-4cdb-9a9d-8e579031d409); `docs/plans/starting-branch/artifacts/mockup-multi-phone-v2.html` (New thread: multiple repositories, 390x1000, aff3b107-ab12-40eb-a0cd-1adcabd2edcf); `docs/plans/starting-branch/artifacts/mockup-thread-phone-v2.html` (Thread: starting branch, 390x800, a9f0e6dd-e087-4266-ace2-4c6918b03ed7); `docs/plans/starting-branch/artifacts/mockup-offline-phone-v2.html` (New thread: branches unavailable, 390x900, 0db3770b-639b-48fc-8501-2cd5b566f14b) | "this is good, but make sure the dropdown arrows aren't just characters when this is built" | user |
| 12 | Dropdown arrows in the build are drawn icons (SVG), never text characters such as ⌄ or ⌃; the mockups' arrow characters are placeholders | Same answer | user |

## Evidence

Found by the lead from source; MAP.md is partial.

- The first lead start creates the checkout. `machine/service.js:1834-1848` fetches, then uses
  `input.base || origin/<repo default>`, and always reports the repo default back.
- `adoptLeadReceipt` (`viewer/app/sessions.js:497`) writes the reported default onto the thread on
  every single-repo start that reports one, so a chosen branch kept only in `default_branch` would be
  overwritten. A start with an existing `worktree` echoes the value sent (`machine/service.js:1774`),
  but a new verifier or worker checkout, a planning checkout (`:1693`) and an imported checkout
  (`:1833`) recompute it.
- Multi-repo starts recompute each member's default even for existing checkouts (`machine/service.js:1880`).
- These trust `thread.default_branch` or the member's: `viewer/app/pr-gate.js:21,52`,
  `viewer/app/auto-merge.js:161`, `viewer/app/cards.js:61,253-273`, `viewer/app/views.js:51,138`,
  `viewer/app/threads.js:963`, `viewer/app/remote-plan.js:17,30`, `viewer/app/comparison-media.js:100`,
  `machine/lib/multi-repo.js:51-60`, `viewer/app/live-restart.js:27,541`.
- `wc.js git pr` passes its arguments to `gh pr create` with no base (`machine/service.js:7335`), so GitHub's
  default is used unless the lead passes `--base`.
- `wc.js git` allows no reset or rebase (`machine/service.js:7309`); push arguments are not filtered.
- `session list` returns no base branch (`viewer/app/sessions.js:4780`), nor does the restart context
  (`viewer/app/threads.js:restartContextState`), so agents cannot learn it.
- Verification level is the closest existing pattern: per project, per thread, on New thread, in the
  handoff file (`viewer/app/handoff.js:25,130`), and in the assistant and project-lead commands
  (`viewer/app/assistant-actions.js:189`, `viewer/app/project-lead-actions.js:483,540`).
- Thread d33b7dd4b4fe (branch `wc/keep-going-in-a-thread-after-its-pr-is/d33b7dd4b4fe`, unmerged) adds
  `machine/lib/thread-round.js`, whose line 119 cuts a round's branch from the repository default, and
  `viewer/app/rounds.js` and `round-start.js`. Round branches are named `wc/<name>-r<N>/<thread id>`.
- No route lists branches. `ls-remote` is already used on the machine (`machine/service.js:7708`,
  `machine/lib/project-tools.js:66`), and `project-tools.js:268` creates a remote branch safely with
  `--force-with-lease=refs/heads/<new>:`.
- Project tools, shared tools and the project lead use the repository default on purpose.

## Spec

Not written yet, except the agreed mockups.

### Mockups

The build matches these, except that every dropdown arrow is a drawn SVG icon, never a text character.

| File | Screen | Size |
|---|---|---|
| `docs/plans/starting-branch/artifacts/mockup-picker-phone-v2.html` | New thread: find a branch | 390x1000 |
| `docs/plans/starting-branch/artifacts/mockup-picker-desktop-v2.html` | New thread: find a branch | 1200x1000 |
| `docs/plans/starting-branch/artifacts/mockup-create-phone-v2.html` | New thread: create a branch | 390x1050 |
| `docs/plans/starting-branch/artifacts/mockup-create-desktop-v2.html` | New thread: create a branch | 1200x1050 |
| `docs/plans/starting-branch/artifacts/mockup-settings-phone-v3.html` | Project settings: starting branch | 390x1000 |
| `docs/plans/starting-branch/artifacts/mockup-settings-desktop-v3.html` | Project settings: starting branch | 1200x1000 |
| `docs/plans/starting-branch/artifacts/mockup-settings-phone-create.html` | Project settings: create a branch | 390x1000 |
| `docs/plans/starting-branch/artifacts/mockup-settings-desktop-create.html` | Project settings: create a branch | 1200x1000 |
| `docs/plans/starting-branch/artifacts/mockup-multi-phone-v2.html` | New thread: multiple repositories | 390x1000 |
| `docs/plans/starting-branch/artifacts/mockup-thread-phone-v2.html` | Thread: starting branch | 390x800 |
| `docs/plans/starting-branch/artifacts/mockup-offline-phone-v2.html` | New thread: branches unavailable | 390x900 |

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log
