---
slug: edit-thread-stub
status: planning
created: 2026-12-02
---

# Edit a thread stub

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

### Q1: What should you be able to edit on an unopened stub?
- **Context:** A saved stub stores a `title`, its `context` (the idea text, any notes added from other threads, and any `[attached: ...]` lines), optional attachments, and optional parent dependency (`depends_on_parent`). Verification level already has its own selector in the thread header.
- **Options:**
  1. Title and text only (keep existing attachments untouched)
  2. Title, text, and attachments (also add or remove attached files while editing)
  3. Title, text, and parent wait (also toggle whether a dependent stub waits for its parent PR)
- **Recommendation:** Title and text only — covers the common case of fixing wording or adding context cleanly without adding machine-side file-deletion flows.

### Q2: Where should the Edit button live?
- **Context:** Tapping a stub in the Threads list or Project board already opens the stub page without starting a lead.
- **Options:**
  1. On the stub page only (an Edit button inside the stub card, next to Open and start)
  2. On the stub page and as a shortcut on Project board stub cards
- **Recommendation:** On the stub page only — keeps list and board cards uncluttered and one tap away.

## Watch List

Things noticed that need looking into — not yet decisions for the user. Written down the
moment they're spotted so they can't be forgotten, surfaced to the user one line at a
time as they appear, and emptied before Stage 1 exits.

Each item ends up settled by the agent (noted in the Log), promoted to an Open Question,
promoted to a Constraint or Accepted Risk, or waved off by the user.

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| 1 | 2026-12-02 | Check how `viewer/pages/thread.js` handles polling while the user has unsaved edits open in the inline stub editor, so a background poll does not wipe their typing. | no | open |
| 2 | 2026-12-02 | Check how `(saved from the New thread screen)` prefix in `context` (used by `lead.md` stub rules) should be handled when editing a saved-idea stub so users don't accidentally see or corrupt internal markers. | no | open |

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Only unopened, non-archived, non-frozen, non-package-member stubs can be edited (`stub && !sessions.length && !archived && !package_of`, not handed off). | Package member stubs are owned by the package coordinator's roadmap; editing them directly would drift from the roadmap. Started, archived, or handed-off threads are no longer editable stubs. | defaulted |
| 2 | Editing a stub does not retroactively rewrite historical `stub` cards in a parent thread's chat log. | The parent thread's card is a historical record of what it emitted; the stub thread itself (header, Threads list, Project board, peer discovery, and lead start context) reflects the edits. | defaulted |
| 3 | Verification level remains controlled by its existing header selector (`PUT /threads/:id/verification`) rather than being duplicated in the stub edit form. | Avoids two competing controls for the same field. | defaulted |

## Spec

To be filled as decisions land.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- 2026-12-02: IDEA.md confirmed. Created PLAN.md and checked `session leads` (two active threads in this project: `fd891ce1f25f` Project board search and quick manage, `11c3c30baf51` Auto-place threads into groups; no overlap with stub editing on the stub page).
