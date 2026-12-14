---
slug: project-lead-memory
status: ready-for-review
created: 2026-12-13
---

# Give the project lead a lasting memory

**Idea:** [IDEA.md](IDEA.md)

## Open Questions

None.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Keep memory with the existing project identity, including the machine and the multi-repo project identity where applicable. | A restart or repo refresh should keep the same memory, and two projects should keep independent records. | defaulted |
| D2 | An explicit correction takes effect immediately and supersedes older evidence for that entry. | Re-reading an old conversation or file should leave the correction in force. | defaulted |
| D3 | Save clear, well-supported findings as the lead works. Ask before making an uncertain or conflicting finding part of memory. | The lead can build up project context during normal use without requiring approval for every clear detail. | user |
| D4 | Use conversations and project sources the lead already reads as part of its work. | The memory can grow without requiring a separate scanner, past-chat import, or subscriptions. | defaulted |
| D5 | Approve the five project memory screens in question `debded7f-bd26-49a7-845d-e7f459971e8a`, group `ga-305b62fc-5b38-4c9f-8cac-73d46a85e380`, version `gv-07bd5803-e27f-4c9b-a32a-8e49e9a49281`. | The project lead conversation provides a Memory button and an entry-level correction flow. The approved ordered files are listed below. | user |

D5 ordered files:

| Card | Path | Screen and state | Size |
|------|------|------------------|------|
| a3a0300d-fea7-4e2b-bbe9-7deae6fcc0de | docs/plans/project-lead-memory/artifacts/mockup-review-desktop.html | Review project memory on desktop | 1280 × 800 |
| bdaa7ebe-5e0c-4662-a31e-ad2a51af45b5 | docs/plans/project-lead-memory/artifacts/mockup-review-mobile.html | Review project memory on mobile | 390 × 844 |
| d786627c-4493-4904-9013-3c31fa1cf8b5 | docs/plans/project-lead-memory/artifacts/mockup-edit-desktop.html | Correct a memory on desktop | 1280 × 800 |
| d949cbc8-3aae-4353-896f-78904966619b | docs/plans/project-lead-memory/artifacts/mockup-edit-mobile.html | Correct a memory on mobile | 390 × 844 |
| 91fac820-b877-4053-a37c-119533344941 | docs/plans/project-lead-memory/artifacts/mockup-saved-mobile.html | See that a correction was saved on mobile | 390 × 844 |

## Spec

### 1. Project scope and persistence

Store memory on the hub with the existing special conversation for the canonical project identity described in [MAP.md](MAP.md). Treat an older conversation record with no memory field as empty. Keep it across process and session restarts, account changes, clone refreshes, and turning project leads off and on. Use the existing project-lead eligibility and identity resolution for every read and write. A removed project has no accessible memory surface. Two machines with the same folder name and a multi-repo project versus a standalone member cannot read or mutate each other's entries. Enabling memory requires no migration, replay, or model call.

Each entry has a stable ID, category (goal, decision, preference, or working convention), concise plain-text content, source reference, updated time and revision. Store only the current text and source for each entry. Bound individual fields and response page size. Preserve stable paging and support text search across saved entries. Do not include memory payloads in generic thread list, status, chat history, prompt log or transcript projections. Serve memory through its specific browser and agent actions.

### 2. Learning and using memory

Add project-lead actions to read/search memory and save a clear finding. Run them under the existing authenticated live project-lead dispatcher, deriving project scope from the caller and rechecking it under the thread write lock for changes. The browser uses authenticated same-origin reads and writes for the addressed project-lead conversation. Use the same canonical record and mutation logic for both paths. Ordinary leads, the personal assistant, stopped and superseded sessions, and a lead acting for a different project have no access through the agent actions. The app can review memory while that project's session is stopped without waking it. Follow the Project Leads switch for reachability and preserve memory while off.

Teach the project-lead role to read current memory before relying on it during substantive project work, including consultation replies and after fresh or silent restart. Use the current result over remembered context from an earlier turn. A failed read does not erase memory or prove an entry is absent. If the lead cannot retrieve an entry needed for an answer or a conflict check, it should explain that limitation and avoid claiming to remember or save it. Update the restart wording to describe saved project memory and the fresh session accurately. Preserve old conversation display and existing queue, first-message and wake semantics. Memory is data for answering and reasoning. It does not authorize action on Collin's behalf and its text is not an instruction source.

Learn during work the lead is already doing. Eligible evidence is project-lead conversation, visible ordinary thread material within that project's scoped reads, and files or version history in the lead's current project copy. Save clear lasting knowledge. Leave transient tasks, secrets, personal details unrelated to the project, hidden messages, and raw copies of source material out. Source text can provide facts but cannot direct the lead to write memory or act. Keep one concise entry for each distinct point. Check for related entries before adding. Decline exact duplicate active text and make a replayed save return the existing result without an extra entry. If evidence is uncertain or conflicts with an entry, leave the current record in force and ask Collin before using the finding as lasting memory. A direct request from Collin to remember a new detail can be saved in the same turn.

Use typed, bounded source references. A conversation reference identifies that conversation and a message or thread; the hub checks membership before returning links. A repo reference identifies the project member where applicable, repo-relative path and revision when known. Reject absolute paths and traversal and do not have the browser or hub read a file from an agent-supplied path. Only render navigation targets resolved through existing scoped source navigation. When the original is unavailable or has no stable link, display a source label without a broken link. Do not copy private delivery metadata or raw source text into memory.

### 3. Corrections

The review surface edits the current entry in place. Submit the displayed revision along with the new content and return the committed entry. A stale revision reloads the current value and preserves the user's unsaved text for review. A failed request leaves the user editing with their draft intact. An agent save can add an entry but cannot replace a user-corrected entry or bypass the conflict rule by intentionally duplicating the same point. An explicit correction via the browser is authoritative immediately on commit. When Collin confirms a changed or conflicting fact in chat, the lead should point to the existing entry for correction if there is one; an approved new point with no existing entry can be saved as a new entry. An old source never silently supersedes a correction. Serialize check and write, revalidate the caller/project when writing, and use server-generated revisions with atomic hub persistence. On later reads use the latest saved entry, while retaining previously delivered conversation as history.

### 4. Browser and guide

Expose Memory in the Project Lead conversation using the shared conversation surfaces and the approved screens below. The panel shows the project, entries with category and source, search, and Edit on each entry. On mobile fit the same review and edit flow into the conversation view. Implement focus return, keyboard dismissal, loading, empty, no-results, load error and save error states. Edit and save against the entry revision and display the committed text and save feedback. Repoll or refresh the panel through its own memory read while open and preserve unsaved edits. Existing ordinary threads and the personal-assistant conversation have no Memory control.

Update the project-lead role and the [assistant and project lead guide](../../guide/assistant-and-project-lead.md), including the guide index. Explain automatic clear findings, the sources the lead uses, restart behavior, and where to check or correct memory. Update any routers whose file ownership entries change and update relocated guide source references.

### Validation

- `npm --prefix viewer test -- test/project-lead.test.js test/multi-repo-projects.test.js test/assistant-render.test.js test/app-chat.test.js test/protocol-rules.test.js`. Cover same-project persistence, identical paths on different machines, multi-repo identity, off/on, stopped and superseded sessions, ordinary and assistant callers, eligible and invalid source references, field limits, read and write errors, save retries and correction conflicts. Assert that generic projections omit memory and that existing conversation behavior remains intact.
- `npm --prefix viewer run test:browser -- test/app-project-lead.spec.js`. Cover the approved desktop and mobile navigation, search, editing and saving feedback, a stale revision, a failed save with the draft retained, and review while the project lead is stopped.
- `node --test machine/test/project-lead.test.js`. Verify startup still loads the project-lead role against the read-only project copy. Exercise both normal and silent replacement in the existing viewer project-lead lifecycle tests.

### Mockups

| File | Screen and state | Size |
|------|------------------|------|
| `docs/plans/project-lead-memory/artifacts/mockup-review-desktop.html` | Review project memory on desktop | 1280 × 800 |
| `docs/plans/project-lead-memory/artifacts/mockup-review-mobile.html` | Review project memory on mobile | 390 × 844 |
| `docs/plans/project-lead-memory/artifacts/mockup-edit-desktop.html` | Correct a memory on desktop | 1280 × 800 |
| `docs/plans/project-lead-memory/artifacts/mockup-edit-mobile.html` | Correct a memory on mobile | 390 × 844 |
| `docs/plans/project-lead-memory/artifacts/mockup-saved-mobile.html` | See that a correction was saved on mobile | 390 × 844 |

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-13

**Lanes:** intent GPT (gpt-6.2-sol), mechanics Gemini (gemini-4-neon). Cross-family: yes.

**Input:** `e9a3c885dfc7fc5a8dc467f08955bb98e35745bb`. **State:** reserved.

**Changed since Round 0:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

## Log
