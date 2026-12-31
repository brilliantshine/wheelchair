---
slug: linear-board
status: planning
created: 2026-12-30
---

# Connect project board items to Linear issues

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first.

## Open Questions

### Q6: Agree the mockups
- **Context:** Board cards with people, linking, taking on, reassigning, trouble states and the project settings, on phone and desktop.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | Board keys and Linear project keys can differ for the local machine (MAP.md, Board and identity) | One owner that turns a board into its Linear project | no | |
| W2 | Permanent deletion gives no change event (MAP.md, Linear surface) | How a linked item learns its issue is gone | no | |
| W3 | Changes arrive for the whole workspace, not the chosen team or project | Filtering, and issues moved out of the chosen team or project | no | |
| W4 | Issue records and filters have no creator | Add to reads | no | |
| W5 | Removing a project and removing a saved idea were not fully traced | What happens to links and settings | no | |
| W7 | A Linear project can include several teams, each with its own states, and a new issue needs a team | Matching per team, and which team a new issue goes to | no | |
| W6 | Agents read the board through project-lead tools | Which Linear details agents see on it | no | |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Plan mode is thorough | Later parts build on these links | user |
| D2 | IDEA.md confirmed as written | | user |
| D3 | Open issues assigned to or created by the user, with no thread here, appear as cards in the normal lanes, marked with issue number and who has them | One place to see all work | user |
| D4 | Start on an issue opens the New thread screen filled in with its title and description; sending it links the issue and assigns it to the user | Issues are often short or written by someone else, so the user checks before an agent acts | user |
| D5 | Saving that filled-in screen for later links the issue without changing who has it | Saving an idea is not taking the work on; it matches "assigned when you send" | defaulted |
| D6 | Starting an issue a teammate has shows who has it, then lets the user take it over; there is no "start but leave it theirs" choice | Stops accidental grabs without blocking, and the name in Linear matches who is working | user |
| D7 | The issue is read again when the user sends. If its owner changed since the user looked, nothing starts until they choose Go back or Take it anyway. If someone else ends up with it afterwards, the thread keeps running and the card says who has it | Linear has no "only if still free" assignment, so a small gap remains and must be visible | defaulted |
| D8 | Lanes and Linear states follow each other both ways for items with an issue | Things only need moving once, the same way reassigning works | user |
| D9 | Lanes match by state type: Active = started, Up next = unstarted, Backlog = backlog and triage. Someday matches nothing unless the user picks a state for it. Project settings can change which state each lane sends | Works without setup, and Linear has no usual step meaning Someday | defaulted |
| D10 | Several Linear states can belong to one lane. A move is sent only when the issue's state is not already in that lane | Moving a card must not push In Review back to In Progress | defaulted |
| D11 | When an issue is finished or cancelled in Linear, a card that is only an issue leaves the board; a thread or saved idea stays and says so. Archiving or merging here does not finish the issue | Work here is never hidden by Linear; updating issues at major steps is the next part | defaulted |
| D12 | A category with no label of the same name stays on this board only, with a small note. It starts matching if such a label appears | Categories keep working with no setup; the project-lead part creates labels | user |
| D13 | Where a label of the same name exists (ignoring case), a linked item's category and that label follow each other both ways. Changing category removes the old matching label and adds the new one; other labels are never touched. An issue with several matching labels keeps its current category if it is one of them, else takes the first in board order | Same both-ways rule as lanes, without disturbing labels the board does not know | defaulted |

## Spec

- An issue with no thread here is a board card of its own, in the normal lanes. Only open issues (not finished or cancelled) assigned to or created by the signed-in person, within the chosen team or project, appear this way. When an issue is linked to a thread or saved idea on this board, only that item's card shows, never two.
- Start on an issue card opens the New thread screen filled in with the issue's title and description, both editable. Nothing changes in Linear until the user sends. Sending starts the thread, links it to the issue and assigns the issue to the signed-in person. Saving for later instead links the saved idea and leaves the assignee alone; opening that idea later then takes the issue on the same way. Leaving the screen changes nothing.
- If a teammate has the issue, Start first names them and offers Cancel or Continue. On send, the issue is read again; if its owner is not the one the user was shown, nothing starts and nothing is written until the user picks Go back or Take it anyway. If someone else ends up with it after the thread started, the thread keeps running and its card shows the new owner with a dismissible note and a way to take it back.
- Lanes and states follow each other for items with an issue, by the matching in D9 to D11. Starting a thread from an issue puts it in Active, which sends the started state. A card in Someday with no matched state stays there, and Linear is left alone, until its state next changes in Linear.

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

- 2026-12-30: Looked at other threads. None in progress overlaps; the unopened idea "Make the project board scroll sideways" (233e27bf86aa) touches the same page.
