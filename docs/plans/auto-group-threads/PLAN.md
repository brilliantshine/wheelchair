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

### Overlap with fd891ce1f25f (Project board search and quick manage): shared `docs/guide/projects-and-tools.md` and possibly `viewer/app/boards.js`
- **Context:** Thread `fd891ce1f25f` ("Project board search and quick manage") is changing the Projects → Board UI (`viewer/pages/project-board.js`, `viewer/pages/views.css`, board tests, and `docs/guide/projects-and-tools.md`). Its lead confirmed it is not changing `viewer/app/routes.js` or the `PUT /boards/items/:id` move API, and would only touch `viewer/app/boards.js` if Collin asks to include stub summaries in `GET /boards` for search. Our plan touches `viewer/app/boards.js` (tracking explicit vs auto group placement) and `docs/guide/projects-and-tools.md`.
- **Options:** Keep the plan as it is, or leave the shared board/guide work out of this plan for a follow-up.
- **Recommendation:** Keep the plan as it is — the two changes are complementary (board UI search/drag vs backend auto-placement and New thread / Thread pickers) and only lightly overlap on `docs/guide/projects-and-tools.md` and possibly `boards.js`.

### Q2: What if a project has groups, but none of them fit the thread?
- **Context:** When a project has no groups at all, threads stay ungrouped. When it does have groups, a thread may still be unrelated to all of them.
- **Options:**
  1. Leave it ungrouped (never create new groups automatically).
  2. Let the lead / Project lead create a new group if nothing fits.
- **Recommendation:** Option 1 — keeps the board's group list under the user's control.

### Q3: How should an agent-created thread (stub) get its group?
- **Context:** A `stub` card creates an unopened stub without starting a lead session until the user opens it.
- **Options:**
  1. The posting lead checks groups and sets the group on the `stub` card right away (and if still ungrouped when opened later, the stub's own lead tries).
  2. Leave stubs ungrouped until opened, then let the stub's own lead place it.
  3. Ask the Project lead when a stub is created (if enabled); otherwise wait until opened.
- **Recommendation:** Option 1 — the posting lead already knows the stub's topic, so it lands in the right group immediately even when Project lead is off.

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
| 1 | 2026-12-02 | Check overlap with thread `fd891ce1f25f` ("Project board search and quick manage") on `boards.js` / `routes.js` / `project-board.js` (messaged its lead). | yes | promoted to Open Question (`Overlap with fd891ce1f25f`) |
| 2 | 2026-12-02 | Decide after Q1 whether the group picker UI is trivial enough to skip a designer mockup or needs one. | no | settled: started designer for New thread + Thread page group pickers |
| 3 | 2026-12-02 | Check which `docs/guide/` pages describe project boards, groups, New thread, or Project lead so they are updated per `CONTRIBUTING.md`. | no | open |

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|---|---|---|
| 1 | Add a Group picker on both the New thread form (defaulting to Auto, plus each project group and explicit Ungrouped) and the Thread page header; choosing a named group or explicit Ungrouped prevents auto-placement. | Matches Collin's goal of specifying a group in threads and stops agents from re-grouping a thread the user explicitly left ungrouped. | user |

## Spec

### User group selection & explicit Ungrouped
- **New thread screen (`viewer/pages/new.html`, `viewer/pages/new.js`):** When the selected project has one or more board groups, show a Group selector defaulting to **Auto** (let the lead / Project lead pick), followed by the project's groups, and an explicit **Ungrouped** option. When the selected project has no groups, hide or disable the selector (thread stays ungrouped).
- **Thread page (`viewer/pages/thread.html`, `viewer/pages/thread.js`):** Show a group picker in the thread header when the project has groups, displaying the current group (or Ungrouped) and allowing the user to move the thread to any group or explicitly set Ungrouped.
- **Board state (`viewer/app/boards.js`):** Track whether a thread's group placement was explicitly chosen by the user (including explicit Ungrouped) versus unplaced/auto, so auto-placement never overrides a user's choice.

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
