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
| 6 | When a project changes workspace or stops using Linear, it says how many of that project's posts are waiting; going ahead drops them. Other projects' posts for the same workspace are untouched | Matches sign-out, and nothing reaches a workspace the project has left | user |
| 7 | A project's issue links are kept but inactive after it leaves a workspace, and work again if it returns. No links exist yet; the board part builds them to this rule | Links are cheap to keep and tedious to rebuild; the user was told and can overrule | defaulted |
| 8 | The eleven mockups are agreed (question 9dd01455-bec0-6aa2-be76-6a7593041324, group ga-c4445510-48a7-43eb-9699-9968862c7b0e), in this order: cc2db223-7d90-4f43-8d93-7155366cb547 `docs/plans/linear-workspaces/artifacts/mockup-project-choose.html` Project settings — choose a workspace 390x844; 9e2f8d4f-3276-4cde-8208-21a87e96a783 `docs/plans/linear-workspaces/artifacts/mockup-project-empty.html` Project settings — no sign-ins 390x844; 1cbcc1c5-5ecd-4478-a6d5-715e3e053585 `docs/plans/linear-workspaces/artifacts/mockup-project-register-v2.html` Project settings — register and sign in 390x844; 6d31dc54-48d2-4ef7-af87-f4f3d3bff1f5 `docs/plans/linear-workspaces/artifacts/mockup-project-connected-v2.html` Project settings — connected 390x844; 920993c2-8dbb-4512-87dd-41dd152881fd `docs/plans/linear-workspaces/artifacts/mockup-project-ended-v3.html` Project settings — sign-in ended 390x844; dc106ec1-cdf5-4cca-8e43-1f21a33198ee `docs/plans/linear-workspaces/artifacts/mockup-project-change-v2.html` Project settings — change workspace with posts waiting 390x844; ef1a81fe-c4c6-47cd-b6df-61e5e49197ce `docs/plans/linear-workspaces/artifacts/mockup-project-stop-confirm.html` Project settings — stop using Linear 390x844; 30ee8cbb-5c23-44a7-b2ce-33bda8320256 `docs/plans/linear-workspaces/artifacts/mockup-settings-list-v2.html` Settings — workspace list 390x844; e36a8565-1719-41e1-8c00-f36d9df58e56 `docs/plans/linear-workspaces/artifacts/mockup-settings-signout.html` Settings — sign-out confirmation 390x844; 86760b91-e0a7-4fbd-923a-1278c822952c `docs/plans/linear-workspaces/artifacts/mockup-project-connected-desktop-v2.html` Project settings — connected, desktop 1280x800; 40f56d91-a531-4bbe-92e4-99afbcd308c4 `docs/plans/linear-workspaces/artifacts/mockup-settings-list-desktop-v2.html` Settings — workspace list, desktop 1280x800 | They follow the decisions above and keep the agreed look of the Linear section. If the Q1 test contradicts one, only the affected screens are agreed again | user |

## Spec

### Mockups

| Path | Screen / state | Size |
|---|---|---|
| `docs/plans/linear-workspaces/artifacts/mockup-project-choose.html` | Project settings — choose a workspace | 390x844 |
| `docs/plans/linear-workspaces/artifacts/mockup-project-empty.html` | Project settings — no sign-ins | 390x844 |
| `docs/plans/linear-workspaces/artifacts/mockup-project-register-v2.html` | Project settings — register and sign in | 390x844 |
| `docs/plans/linear-workspaces/artifacts/mockup-project-connected-v2.html` | Project settings — connected | 390x844 |
| `docs/plans/linear-workspaces/artifacts/mockup-project-ended-v3.html` | Project settings — sign-in ended | 390x844 |
| `docs/plans/linear-workspaces/artifacts/mockup-project-change-v2.html` | Project settings — change workspace with posts waiting | 390x844 |
| `docs/plans/linear-workspaces/artifacts/mockup-project-stop-confirm.html` | Project settings — stop using Linear | 390x844 |
| `docs/plans/linear-workspaces/artifacts/mockup-settings-list-v2.html` | Settings — workspace list | 390x844 |
| `docs/plans/linear-workspaces/artifacts/mockup-settings-signout.html` | Settings — sign-out confirmation | 390x844 |
| `docs/plans/linear-workspaces/artifacts/mockup-project-connected-desktop-v2.html` | Project settings — connected, desktop | 1280x800 |
| `docs/plans/linear-workspaces/artifacts/mockup-settings-list-desktop-v2.html` | Settings — workspace list, desktop | 1280x800 |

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
