---
slug: working-plan-links
status: ready-for-review
created: 2026-12-18
---

# Open plan links from chat

**Idea:** `IDEA.md`

## Open Questions

None.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Cover new replies and recognizable older links in one change. | The reported link is already in a conversation. | user |
| 2 | Keep the existing thread document page and explicitly match legacy targets to thread metadata. | The document page already handles access and availability. A guessed target can show the wrong work. | defaulted |
| 3 | Interpret repository-relative plan paths within the conversation they appear in. | The path supplies a plan slug but no other thread identity. | defaulted |

## Spec

### 1. Give agents a stable chat link

- In agent instructions for user-facing chat, use `/wheelchair/app/doc?thread=<thread-id>&file=<name>` for links to a known thread's IDEA.md, MAP.md or PLAN.md. Encode both query values. Document where the agent can obtain the thread ID from its Wheelchair context. When the intended thread is unknown, refer to its Documents panel in prose.
- Update the relevant user guide page and its index as required by CONTRIBUTING.md. Explain what opens from chat and where the same documents can be found on the thread.

### 2. Open recognizable links that agents have already sent

- Preserve canonical document URLs. In main thread chat and the assistant or project lead popups, handle links to the three supported files in either `docs/plans/<slug>/<name>` (with optional leading `./`) or an absolute Wheelchair worktree path ending in `/wc/<thread-id>/docs/plans/<slug>/<name>`. Support the corresponding locally rendered Codex file link when it includes a numeric line suffix. Open the named document as a whole. For the absolute form, recognize the complete structure and validate the worktree prefix and slug against the target thread's trusted metadata before navigating.
- Resolve repository-relative links against the conversation that owns the message, including in the popup. Require an exact slug match. For absolute worktree links, use the embedded thread ID only as a candidate, then require an exact match against that thread's recorded primary worktree and plan slug. Use verified retained original worktree identity for archived or moved threads where it exists. Insufficient or mismatched identity produces an unavailable result. Never search for a slug across other threads or switch to the currently displayed thread as a fallback.
- Route legacy links through an authenticated app path. Resolve from existing hub thread records and then navigate to the canonical document page. Use its existing read path for local, remote and archived contents and its existing missing-document state when a bound document is unavailable. Treat the supplied path solely as text for matching, never as a filesystem path, Git argument, or machine-service instruction. Keep the normal thread and document access checks on both resolution and read.
- A recognizable legacy link that cannot be confidently bound opens a page showing that the document is unavailable. Keep the message wording and link label intact. Leave ordinary web and app links working. Keep the renderer's existing unsafe URL handling. Require exact path segments with the existing slug and document allowlists, reject traversal and ambiguous path encodings for resolution, and preserve visible-text extraction and stored chat Markdown. Generic file links, attachments and links inside an open document keep their existing behavior.
- The reported path shape is `/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc/6797facb6cb2/docs/plans/thread-6797facb6cb2/PLAN.md`. Reproduce it in a fixture with its own corresponding thread record and saved draft plus a different current thread. Clicking “draft plan” must show that draft.

### 3. Validate through the supported entry points

- `npm --prefix viewer test -- app-hub.test.js app-remote-plan.test.js`. Cover positive bindings, unknown targets, path/slug mismatches, duplicate slugs on distinct threads, missing documents, and archived or remote reads using the existing fixtures. Verify unauthorized requests cannot resolve or read and arbitrary file paths cannot be opened.
- `npm --prefix viewer run test:browser -- app-doc.spec.js app-threads.spec.js`. Cover clicking the reported link, a same-conversation repository-relative link, a canonical link, an unavailable link, and a normal external link. Exercise the main chat and popup with different thread identities.
- `npm --prefix viewer test -- protocol-rules.test.js` for the updated agent instructions.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-18

**Lanes:** pending.

**Input:** `1a7022d9587bc262d25f2e33c125a35aea4a245f`. **State:** reserved.

**Changed since prior round:** n/a (initial whole-Spec review).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

## Log
