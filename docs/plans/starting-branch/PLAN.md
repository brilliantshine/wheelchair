---
slug: starting-branch
status: planning   # planning | ready-for-review | approved | implementing | verifying | done
created: 2026-12-25
---

# Choose the branch threads start from

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves.

## Open Questions

### Q1: What does a newly created branch start from?
- **Context:** `dev` may not exist on GitHub yet; the app creates it there.
- **Options:** always the repository's default branch; or let the user choose, default preselected.
- **Recommendation:** always the default branch.

### Q2: Agree the mockups
- **Context:** Projects setting, New thread picker, create-branch form, where a thread shows its branch.

### Q3: How is a running thread's work moved, and what does the user see while it happens?
- **Context:** needs a new machine operation (no reset or rebase exists today). See Evidence.

### Overlap with d33b7dd4b4fe (Keep going in a thread after its PR is done): the branch a new round starts from
- **Context:** built, being re-verified, not merged (branch `wc/keep-going-in-a-thread-after-its-pr-is/d33b7dd4b4fe`). After a merge it lets the same thread start another round with a new branch and PR. Its `machine/lib/thread-round.js:119` cuts that branch from the repository default, so round 2 of a `dev` thread would start from `main`. It also edits `machine/service.js`, `sessions.js`, `auto-merge.js`, `threads.js`, `routes.js`, `lead.md`, `cards.md` and `cards-lead.md`; `pr-gate.js`, `sub-lead.md` and `verifier.md` are untouched. Its rules are still changing: read it again before building.
- **Options:** keep the thread's branch for new rounds and build this after that thread merges; go back to the project setting for new rounds; leave new rounds out of this plan (they start from the repository default).
- **Recommendation:** keep the thread's branch, and build on that thread once merged.
- Asked after Q1 is answered.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | Moving a thread rewrites its branch | Which saved commit ids (done heads, build results, comparison evidence, planning input commits) go stale, and how a build in progress is paused | yes | |
| W2 | Thread d33b7dd4b4fe changes the same finishing code | Overlap confirmed by its lead | no | Promoted to an Open Question |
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
- No route lists branches. `ls-remote` is already used on the machine (`machine/service.js:7708`,
  `machine/lib/project-tools.js:66`), and `project-tools.js:268` creates a remote branch safely with
  `--force-with-lease=refs/heads/<new>:`.
- Project tools, shared tools and the project lead use the repository default on purpose.

## Spec

Not written yet.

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
