---
slug: feature-packages
status: planning   # planning | ready-for-review | approved | implementing | verifying | done
created: 2026-11-30
---

# Feature packages

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

**Map:** `MAP.md` and `docs/maps/feature-package-hooks.md`.

## Open Questions

### Q1: Who opens a member thread when its turn comes?
- **Context:** Today a stub waits in the sidebar until Collin opens it. A package may have
  5–10 member threads, some waiting on earlier ones to merge.
- **Options:** (a) the coordinator opens each member itself once what it needs is merged;
  (b) members wait for Collin to open them, as stubs do today, and the coordinator only
  tells him which are ready.
- **Recommendation:** (a): the point of a coordinator is keeping the package moving.

### Q2: Agree the mockups
- **Context:** Sidebar package group, the package's own thread page, the Agents tab
  package tree. Designer started alongside the questions.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Mode is two-part, chosen before PLAN.md existed. | Collin picked it on the mode card. | user |
| 2 | The package's own thread is the coordinator's thread: it builds no code and opens no pull request of its own; every piece of work is a member thread. | Collin: the lead that creates the package takes the coordinator role; mixing building and coordinating in one lead clutters both. | defaulted |
| 3 | A package starts only in a new thread's first conversation (step 1): when the lead judges the ask too big for one feature, its offer card offers "Take it on as a package" instead of planning. A feature thread that splits something off still posts a plain stub, never a package. | IDEA.md Not doing; Collin: "This is mainly decided in a thread" and packages do not arise from splits. | defaulted |
| 4 | The coordinator decides package vs feature; it does not turn a package back into a single feature unless Collin cuts the scope to fit well within one. | IDEA.md Not doing. | defaulted |
| 5 | The coordinator's rough plan is a roadmap: an ordered list of member threads, each with a title, a few lines of scope and which earlier members it needs merged first. Collin confirms it with a question card; it gets no reviewer rounds. | "Very roughly"; each member plans and reviews its own part. | defaulted |
| 6 | A member that needs earlier members waits for their pull requests to merge, reusing today's "waits on parent merge" mechanism generalised to several prerequisites. Members with no unmerged prerequisites can run in parallel. | Reuses the existing dependency wait; keeps branches from building on unmerged work. | defaulted |
| 7 | The coordinator may change the roadmap later (add, drop, reorder members that have not started) only with Collin's agreement on a question card. Started members are never removed; dropping one means archiving it at his request. | Keeps the registry honest; membership is permanent once a thread exists. | defaulted |
| 8 | Membership is permanent: done and archived members stay listed under the package. | IDEA.md What good looks like. | defaulted |
| 9 | Member leads know they are in a package (their starting context names the package, the coordinator and the roadmap). They send package-wide questions to the coordinator as lead messages; the coordinator is told when a member posts `done`, is merged or is archived. | Lets Collin talk to members directly while the coordinator still tracks state. | defaulted |
| 10 | The coordinator may act for Collin in member threads with the project lead's existing action set (read, message, press a card, restart, archive), limited to its own members, and never sudo, reach or permit presses. It tells Collin in its thread what it did. | Reuses a proven action policy; Collin: it "can also act on behalf of the user if necessary". | defaulted |
| 11 | When Collin asks the coordinator about one member's details, it answers briefly if it knows and points him to that member thread; it does not relay a member's design questions through itself. | Collin: going through the coordinator for everything clutters things. | defaulted |
| 12 | A package is finished when every member is done and merged, or archived. The coordinator then posts a closing card summarising what shipped; the package thread can then be archived like any thread. | Package has no pull request of its own (Decision 2). | defaulted |

## Spec

To be written as decisions land.

## Deferred

| # | Item | Why it can wait | Source | Notes for the follow-up |
|---|------|-----------------|--------|-------------------------|

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Review Rounds

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log
