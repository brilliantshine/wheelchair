---
slug: linear-workspaces
status: planning
created: 2026-12-30
---

# Sign in to Linear from each project's settings

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first.

## Open Questions

### Q1: How do we test two real workspaces at once?
- **Context:** The design depends on one sign-in covering one workspace and on several being held together. Linear's docs suggest both and state neither. Only the user can sign in. The installed app predates the Linear section and holds one sign-in.
- **Options:** a temporary private test page that holds two sign-ins; design for either result and test after the build.
- **Recommendation:** the test page. It reports person and workspace for each, whether the first still works after the second, whether each renews on its own, and whether ending one leaves the other.

### Q4: What happens to waiting posts and issue links when a project changes workspace?
- **Context:** Posts normally wait seconds, longer only when Linear is down or the sign-in ended. Issue links arrive in a later part; this part sets the rule. The same rule covers a project that stops using Linear.
- **Options:** drop them after a warning with the count; send them to the old workspace anyway; refuse to switch while posts wait. Links are kept and inactive in every option.
- **Recommendation:** drop after a warning, which matches sign-out and keeps "a project only ever writes its own workspace" true.

### Q5: Agree the mockups

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| 1 | Linear's private apps can be used only by their own workspace | Each workspace then needs its own registration and client ID; confirm in the Q1 test | no | |
| 2 | Some per-project settings are keyed by path alone and shared across machines; project leads and boards use machine and path | Which identity the workspace choice uses | no | |
| 3 | A limit pause, queue, timer check, notice and attempt are each single today | Each must belong to one workspace so a problem in one never stops the others | no | |
| 4 | Removing a project leaves its path-keyed settings behind | What happens to its workspace choice | no | |
| 5 | Upgrade can find an interrupted renewal, interrupted sign-out or unreadable file | The move to the new layout must carry all three files together | no | |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan thoroughly | Later parts build on this, and a mistake could post to the wrong company's Linear | user |
| 2 | One person per workspace: projects sharing a workspace share its sign-in and post as the same person | Follows from the idea | defaulted |
| 3 | An existing sign-in is kept and listed, and no project is attached to it automatically | Nothing uses it yet, and guessing could point a project at the wrong company | defaulted |
| 4 | Main Settings keeps a Linear page listing every signed-in workspace, its person, its state and the projects using it, with Reconnect and Sign out. New sign-ins start from a project | Signing out can affect several projects, so it belongs where they all show | user |
| 5 | A project can stop using a workspace without signing out, and the sign-in stays even when no project uses it. Signing out happens only in main Settings and names every project it disconnects | Nothing is disconnected by surprise, and returning takes one press | user |

## Spec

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

- 2026-12-30: overlap look found no running thread on this work apart from the package coordinator. The unopened "Notice changes made in Linear" builds on this part.
- 2026-12-30: Linear's app manifest docs say apps are private by default and only the current workspace can use them.
- 2026-12-30: the user chose the test page for Q1. It runs as the user service `linear-two-test` from `~/.cache/linear-two-test/page.js` on loopback port 18447, holds sign-ins in memory, and writes findings without names or tokens to `results.json` beside it. Its address is `https://<private address>:8447/<KEY>/`; the key is in `systemctl --user show linear-two-test -p Environment`. The Tailscale address needs a root command, asked on a sudo card, and is removed by a timer after two days. When the test is over, stop the service and delete the folder.
