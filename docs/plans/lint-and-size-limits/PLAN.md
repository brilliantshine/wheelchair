---
slug: lint-and-size-limits
status: planning
created: 2026-12-28
---

# Linting and file size limits

**Idea:** `IDEA.md`. Read it first. **Map:** `MAP.md`.

## Open Questions

### Q1: What happens when a change has to grow a frozen file?
- **Context:** in the 30 days to 2026-12-28 main took 231 merges. `machine/service.js` was in
  82 and grew in 75, `viewer/pages/thread.js` 79/65, `viewer/app/sessions.js` 67/60,
  `viewer/app/routes.js` 69/61. The can't-grow rule will bite on ordinary work.
- **Options:** strict with user-approved exceptions; strict with none; small one-time cushion.
- **Recommendation:** strict, with user-approved exceptions.

### Q2: What is the limit for very long functions?
- **Context:** app JavaScript has 249 functions over 100 lines, 94 over 200, 53 over 300, 32
  over 500 and 8 over 1,000. Some are page-wide wrappers that hold a whole file.
- **Options:** to be settled after Q1.
- **Recommendation:** fail over 200, record today's.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | Page scripts share names across files through script order | How the linter learns each page's shared names without hiding real misspellings | no | |
| W2 | Page-wide wrapper functions | Whether a wrapper that holds a whole file counts as a long function | no | |
| W3 | Inline script in `viewer/index.html`, not covered by a file-extension scan | Lint it or leave it out | no | |
| W4 | A pull request opened before this lands can merge later and push main over a recorded size | Later pull requests must not fail for growth they did not cause | no | |
| W5 | The picker skips map entries for changed test files | How the new checks get selected for changed tests | no | |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Two-part mode | Three splits wait on this; hardening can follow | user |
| D2 | ESLint, bug-catching rules only, as a dev dependency beside Playwright in `viewer/package.json` | Standard tool; the installer and agent worktrees already handle that folder; not a runtime dependency | defaulted |
| D3 | pyflakes for Python and ShellCheck for shell, required in the Linux pull request check | Only bug-level findings; few files, few findings today | defaulted |
| D4 | Fix undefined names everywhere and unused names in app code; record unused names in tests | 474 unused names today, 262 of them in tests, where cleanup has little value | defaulted |
| D5 | File size limits cover JavaScript, Python, shell, CSS and HTML, not Markdown or data | These are the files agents edit as code | defaulted |

## Spec

Not written yet.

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

## Prior Work

None.

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- 2026-12-28: first look at other threads: no live thread overlaps. PR 437 is open and should be
  checked for growth of recorded files when sizes are recorded.
