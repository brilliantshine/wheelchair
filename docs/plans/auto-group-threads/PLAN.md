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

### Q4: Should "Save for later" placement requests to the Project lead be hidden or shown in the Project lead chat?
- **Context:** Project lead currently takes only user messages. Sending an automatic placement request when "Save for later" creates an ungrouped stub needs a clear delivery rule.
- **Options:**
  1. Hidden background request (`[wc:from app]`) so the Project lead places the thread without cluttering its chat.
  2. Visible message and reply in the Project lead chat.
- **Recommendation:** Option 1 — keeps Project lead chat focused on user conversations while the thread lands in its group on the board.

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

## Spec

### User group selection & explicit Ungrouped
- **New thread screen (`viewer/pages/new.html`, `viewer/pages/new.js`):** When the selected project has one or more board groups, show a Group selector defaulting to **Auto** (let the lead / Project lead pick), followed by the project's groups, and an explicit **Ungrouped** option. When the selected project has no groups, hide or disable the selector (thread stays ungrouped).
- **Thread page (`viewer/pages/thread.html`, `viewer/pages/thread.js`):** Show a group picker in the thread header when the project has groups, displaying the current group (or Ungrouped) and allowing the user to move the thread to any group or explicitly set Ungrouped.
- **Board state (`viewer/app/boards.js`):** Track whether a thread's group placement was explicitly chosen by the user (including explicit Ungrouped) versus unplaced/auto, so auto-placement never overrides a user's choice.
- **No-fit / no-groups rule:** Agents only place threads into existing groups that clearly fit. If a project has no groups or no existing group fits, the thread stays ungrouped and no new group is created.
- **Agent-created stubs:** When posting a new `stub` card (not `adds_to`), the posting lead checks the project's groups and passes an optional `group` field when a viable group exists so the stub lands in that group right away. If a stub is still ungrouped (and not explicitly pinned Ungrouped) when opened later, the stub's own lead tries to place it on its first turn.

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
