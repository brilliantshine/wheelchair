---
slug: wheelchair-guide
status: planning   # planning | ready-for-review | approved | implementing | verifying | done
created: 2026-11-30
---

# A quick-answer guide to wheelchair

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

### Q1: How does the guide stay true as wheelchair changes?
- **Context:** A guide that drifts gives confident wrong answers, worse than reading code.
  No existing finish step updates documentation (MAP.md, "Finish and update placement").
  README already has a stale claim: it says the user merges every PR (`README.md:121`),
  but the app can auto-merge (`protocol/app/lead.md:550`).
- **Options:** (a) every thread whose change alters what a user can do updates the guide
  in its own pull request, as a lead rule that reviewers and verifiers check; (b) no rule,
  refresh the guide by hand now and then; (c) (a) plus a scheduled re-check thread.
- **Recommendation:** (a). The guide changes in the same PR as the behaviour, so it is
  checked by the same verifier and never lags.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan mode is two-part | Collin's pick | user |
| 2 | One guide for people and agents alike: plain words, organised by question | Collin's pick; one copy cannot drift from another | user |
| 3 | Guide lives in `docs/guide/`: `README.md` is the index (one line per question, grouped by topic, linking to its answer), plus one page per topic | Index-then-one-page keeps an agent's lookup to two small reads; topic pages are browsable on GitHub | defaulted |
| 4 | Leads, project leads and assistants find the guide through a short pointer in `lead.md`, `project-lead.md` and `assistant.md`, read on demand; nothing is inlined into starting instructions | IDEA constraint: must not bloat starting instructions. Pointer pattern already used for `protocol/tools.md` (`protocol/app/lead.md:17`) | defaulted |
| 5 | When the guide does not cover a question, the agent falls back to role files and code, and says the guide lacks it | Keeps answers correct; makes gaps visible | defaulted |
| 6 | Each guide answer ends with a short "Source:" line of `file:line` references | Repo law: human-facing claims carry `file:line` (`CONTRIBUTING.md` Editing conventions); also lets an agent confirm a doubtful answer in one read | defaulted |
| 7 | README keeps install and onboarding, links to the guide for "what can it do / how do I", and its stale "you merge every PR" claim is corrected | Avoid two homes for the same answer; fix known drift | defaulted |
| 8 | The guide describes behaviour for users; `protocol/` stays the only home of agent rules. The guide never instructs agents beyond the lookup pointer | Repo law: keep rules in one place | defaulted |

## Spec

(Grows as decisions land.)

### S1. The guide
- New directory `docs/guide/`.
- `docs/guide/README.md`: a one-paragraph intro, then the index. Topics as headings; under
  each, one line per question ("Can I …?", "How do I …?", "What happens when …?") linking to
  the answer's anchor on the topic page.
- One page per topic. Starting topics (from MAP.md's capability inventory): threads and
  small fixes vs planned features; plan modes; review and verification levels; cards and
  decisions; agents, providers, accounts and models; projects, tools and keys; multi-repo
  projects; stubs and follow-ups; pull requests, checks and auto-merge; handoffs
  (export/import); the personal assistant and project lead; asides, diagrams and mockups;
  running root commands (sudo); machines and Windows; settings and appearance; plus
  "How do I approach…" recipes for common goals.
- Each answer: the question as a heading, a plain-language answer (yes / no / partly, then
  how, then limits), and a final "Source:" line with `file:line` references. A "No" answer
  says the closest thing wheelchair does instead.
- Plain words per the writing style; no codenames; terms grounded before use.

### S2. Pointers in role files
- `protocol/app/lead.md`, `protocol/app/project-lead.md`, `protocol/app/assistant.md`
  each gain one short rule: for questions about what wheelchair can do or how to approach
  something with it, read `<root>/docs/guide/README.md`, then the one linked page; answer
  from it with a link; if it does not cover the question, check role files or code and say
  the guide lacks it.

### S3. README and routers
- `README.md` links to `docs/guide/README.md`; its "you merge every PR" statement is
  corrected to match auto-merge.
- Root `AGENTS.md`'s `docs/` row mentions the guide.

## Deferred

| # | Item | Why it can wait | Source | Notes for the follow-up |
|---|------|-----------------|--------|-------------------------|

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
