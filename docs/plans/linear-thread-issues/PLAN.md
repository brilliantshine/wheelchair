---
slug: linear-thread-issues
status: planning
created: 2026-12-31
---

# Give new threads a Linear issue and keep it current

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

None waiting.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | The board's create sends `by_user: true`, which omits the agent line (`viewer/app/linear-board/actions.js:227`) | Automatic creation needs the line, through the same store step so a manual and an automatic create cannot both run | no | |
| W2 | Plan statuses are read when a page asks, not announced (`viewer/app/views.js:160`) | Steps must be worked out from saved state on a timer or at saves, and repeated safely | no | |
| W3 | `issueOf` can be null while a link exists (`viewer/app/linear-board/index.js:182`) | "Has an issue" must be read from the link store, not from `issueOf` | no | |
| W4 | A dropped create may still exist in Linear (`viewer/app/linear/writes.js:343`) | Retry must reuse the same issue id | no | |
| W5 | Following a Linear project can involve several teams | Which team new issues go to | no | |
| W6 | Handoff files carry no Linear link (`viewer/app/handoff.js:15`) | An imported thread must not create a second issue; the handoff part carries the link later | no | |
| W7 | Threads open when the switch turns on | Left alone per IDEA.md; say how "new" is recorded | no | |
| W8 | A Linear team can be set to close a parent when its sub-issues close, and sub-issues when the parent closes | Package issue may already be Done, or be closed early between parts; what our own close does then | no | |
| W9 | The board holds one issue link per item | A new round needs the current link replaced while the earlier issue is remembered | no | |
| W10 | `writes.js` has no `parent_id` on issues | Add to create, update and the record read back | no | |

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Plan mode is thorough | Later parts build on these issues, and mistakes show to teammates | user |
| D2 | IDEA.md confirmed as written | | user |
| D3 | No separate mockups | The visible part here is one more switch in the project's existing Linear section; the wording teammates see is agreed through questions | defaulted |
| D4 | Overlap with 2b3878b37f0c: keep the plan as it is. That thread creates or links issues for items already on the board and adds label, team, state and project creation; this one covers threads started after the switch is on, and progress updates. It was doing its share when this was logged. Both use the board's one reserved create step, so an item never gets two issues | The package split and the confirmed IDEA.md (Not doing) already settle who does what | user |
| D5 | A saved idea or follow-up gets its issue when it is started, not when it is saved. One already linked keeps its issue. Create an issue on the board stays for sharing an idea sooner | Linear shows only real work; about 50 unopened ideas would be noise, and no lead exists yet to write for teammates | user |
| D6 | Each issue has one status comment, rewritten as work moves. A new comment is added only when the pull request is ready, the work is blocked, or it is merged | Always current without a stream of notifications; those three are what a teammate may act on | user |
| D7 | Blocked means the work cannot go on. A thread waiting for the user's answer to a question or approval is not blocked | Otherwise every question would post to teammates | defaulted |
| D8 | The thread's lead writes the title, description and update text in its own words and posts without approval. The issue is created when the lead supplies that text, soon after the thread starts | It should happen by itself; an approval card per thread would get old | user |
| D9 | When a thread's work is merged, its issue moves to Done, whether it was made for the thread or the thread started from it | Most issues are one piece of work; reopening one is easier than closing all by hand | user |
| D10 | Archiving without a merge leaves the issue's state alone and its status says the work stopped | The app cannot tell whether the idea was dropped or someone else will continue | defaulted |
| D11 | Each later round gets its own new issue; the earlier one stays Done. The new issue's description links the earlier one | Finished work stays finished and each pull request has its own issue (card 231f3a0f-b060-6ab5-b720-89f1a0294157) | user |
| D12 | A package is one issue with its parts as sub-issues. The package's issue closes when the package is done, not when any one part merges. The thread's existing issue becomes the package's issue | "packages are issues with sub-issues attached, and the issue closes when the package is done" (same card) | user |
| D13 | If Linear refuses a sub-issue, the part gets an ordinary issue with a link to the package's issue in its description | "if sub-issues doesn't work, just link them some way to the parent package issue". Linear's published schema accepts `parentId` on create and update, across teams | user |
| D14 | All of a package's parts get sub-issues at once, when the user confirms the roadmap. The coordinator can add, reword and drop them as the roadmap changes. An exception to D5 | "all at once. and the coordinator should be able to manage them as needed if the roadmap changes" (card f9775b50-2044-6653-8865-854714bff0f5) | user |
| D15 | A part dropped from the roadmap has its sub-issue moved to a cancelled state, never deleted | Teammates keep the history and any comments | defaulted |
| D16 | A thread that is only a question gets no issue. The lead makes one when the thread turns into a fix or a feature | Teammates care about work; question issues would never close | user |

## Spec

Grows as decisions land.

- Saving an idea, stub or follow-up sends nothing to Linear. Starting it gives it an issue if it has none linked (D5), once there is work to do; a thread that is only a question gets none (D16).
- One status comment per issue, rewritten at each major step. New comments only for pull request ready, blocked and merged (D6). Waiting on the user's answer is not blocked (D7).
- The lead writes the issue's title, description and update text for teammates, never copying the user's messages or a stub's summary, and posts without approval (D8).
- Merged: the issue moves to a completed state (D9). Archived without a merge: state unchanged, status says the work stopped (D10).
- Each later round makes a new issue that links the earlier one (D11).
- A package's issue is the parent and its parts are sub-issues; it closes when the package finishes (D12). Fallback when a parent is refused: an ordinary issue linking the package's (D13).
- Every part gets its sub-issue when the roadmap is confirmed, and its thread uses that issue when it starts. The coordinator adds, rewords and drops sub-issues as the roadmap changes (D14); a dropped part's is cancelled, not deleted (D15).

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
