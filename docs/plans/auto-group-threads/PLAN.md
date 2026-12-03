---
slug: auto-group-threads
status: planning
created: 2026-12-02
---

# Auto-place threads into project groups

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

### Agree the mockups
- **Context:** Designer started to mock up the Group picker on the New thread screen and in the Thread page header (phone and desktop).
- **Options:** Agree or request changes once mockups arrive.
- **Recommendation:** Review when posted.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---|---|---|---|
| 3 | 2026-12-02 | Check which `docs/guide/` pages describe project boards, groups, New thread, or Project lead so they are updated per `CONTRIBUTING.md`. | no | open |

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|---|---|---|
| 1 | Add a Group picker on both the New thread form (defaulting to Auto, plus each project group and explicit Ungrouped) and the Thread page header; choosing a named group or explicit Ungrouped prevents auto-placement. | Matches Collin's goal of specifying a group in threads and stops agents from re-grouping a thread the user explicitly left ungrouped. | user |
| 2 | Overlap with fd891ce1f25f: Keep the plan as it is for `viewer/app/boards.js` placement tracking and `docs/guide/projects-and-tools.md` updates; at this time `fd891ce1f25f` is doing board UI search/drag and guide updates and not doing `boards.js` placement tracking or move-API changes (overlap card 6a8a8b78-0bb1-41bd-91d3-758747c91cc0) | The two threads cover different parts (board UI vs auto-placement and thread pickers) and should both proceed. | user |
| 3 | When a project has groups but none clearly fits the thread, leave the thread ungrouped and never create new groups automatically. | Keeps the board's group list under the user's control. | user |
| 4 | When a lead creates a new stub via a `stub` card, it checks the project's groups and sets a fitting `group` right away; if the stub is still ungrouped when opened later, its own lead tries to place it. | Places agent-created stubs on the board immediately even when Project lead is off, with the stub's own lead as fallback. | user |
| 5 | Automatic "Save for later" group-placement requests to the Project lead are sent as hidden background requests (`[wc:from app]`) rather than visible chat messages. | Keeps the Project lead conversation clean for user chats while saved ideas quietly land in their group on the board. | user |

## Spec

### User group selection & explicit Ungrouped
- **New thread screen (`viewer/pages/new.html`, `viewer/pages/new.js`):** When the selected project has one or more board groups, show a Group selector defaulting to **Auto** (let the lead / Project lead pick), followed by the project's groups, and an explicit **Ungrouped** option. When the selected project has no groups, hide or disable the selector (thread stays ungrouped).
- **Thread page (`viewer/pages/thread.html`, `viewer/pages/thread.js`):** Show a group picker in the thread header when the project has groups, displaying the current group (or Ungrouped) and allowing the user to move the thread to any group or explicitly set Ungrouped.
- **Board state (`viewer/app/boards.js`):** Track whether a thread's group placement was explicitly chosen by the user (including explicit Ungrouped) versus unplaced/auto, so auto-placement never overrides a user's choice.
- **No-fit / no-groups rule:** Agents only place threads into existing groups that clearly fit. If a project has no groups or no existing group fits, the thread stays ungrouped and no new group is created.
- **Agent-created stubs:** When posting a new `stub` card (not `adds_to`), the posting lead checks the project's groups and passes an optional `group` field when a viable group exists so the stub lands in that group right away. If a stub is still ungrouped (and not explicitly pinned Ungrouped) when opened later, the stub's own lead tries to place it on its first turn.
- **Save for later + Project lead:** When the user clicks "Save for later" with Group left on Auto (not a named group and not explicit Ungrouped), if the Project lead is enabled (`project_leads === 'on'`) and the project has at least one group, the hub delivers a hidden `[wc:from app]` placement request to that project's Project lead (starting it if needed). If Project lead is disabled or the project has no groups, nothing is sent and the saved stub stays ungrouped.

## Accepted Risks

| Risk | Why accepted | Round |
|---|---|---|

## Check Once Built

| # | What to check | Round |
|---|---|---|

## Review Rounds

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|---|---|---|---|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|---|---|---|---|---|---|

## Log

- 2026-12-02: IDEA.md confirmed in `thorough` mode. Created PLAN.md and messaged `wc-fd891ce1f25f-lead` to check board overlap.
