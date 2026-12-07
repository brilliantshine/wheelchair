---
slug: long-thread-chat
status: ready-for-review
created: 2026-12-07
---

# Speed up long threads

**Idea:** `IDEA.md`. Current code and prior work are mapped in `MAP.md`.

## Open Questions

None.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Use Thorough planning. | The user chose Thorough. | user |
| 2 | Plan the three performance changes together. | The user confirmed the idea, including the existing behaviors that must carry over. | user |
| 3 | Add an opt-in compact chat response for the main thread page. | Full-history and metadata consumers keep the existing contract and can migrate separately if needed. | defaulted |
| 4 | Add in-thread search for history beyond the loaded messages. | Browser find only sees rendered content. The current page has no full-history text search control of its own. | defaulted |
| 5 | Split full-history search into its own thread, superseding decision 4. | Collin wants this thread focused on load time and live responsiveness. See the Search within a thread stub card (259bca98-b68a-403e-8bad-70ea2cc2e74b). | idea-change |
| 6 | Do not require mockup approval for the remaining older-history button. | Use the existing thread page controls and styling. The only added control loads older messages. | defaulted |

## Spec

### Chat responses

- Keep the existing parameter-free chat contract for full-history consumers, including internal assistant history and aside validation. Audit route callers, shared helpers, and `wc.js` before changing shapes. Only the main thread page opts into the compact contract for this work.
- Start with the most recent 50 combined timeline entries. Use an older cursor with the same page size. Cards interleave in timestamp order with transcript rows, using deterministic tie-breakers and stable entry identities across pages, recurring equal text, and lead restarts. Perform existing sent reconciliation and peer folding before slicing. Apply the current import cutoff before page selection. Preserve existing short-thread ordering and links.
- Use one copy of each card body in the compact response. Represent timeline rows, pins and active cards by identity when they share a body. Keep active and pinned cards plus the card-backed sidebar, files, completion and aside state available independently of their place in history. Keep all required fields for live session state, live lead queues and ended lead summaries. Keep sent history and unrelated ended sessions server-side. Audit actual page and shared helper reads to verify the projection.
- Compress eligible chat JSON when gzip is accepted. Keep identity responses for clients that do not accept gzip, merge `Vary: Accept-Encoding`, and prevent strong ETag reuse across different encoded representations. Preserve conditional 304 responses with matching validators, including current proofs and write invalidation. Key response variants by thread and normalized request parameters, including cursor or lookup mode, and bound variant storage. A full-chat validator cannot validate a compact response.

### Thread page

- Use the existing layout and button styles. Show a keyboard-accessible “Load older messages” button above the oldest loaded entry when older history exists. A recent open stays at the bottom when appropriate. Loading older entries preserves the visible position. Keep loaded views and local pending state stable through live polls, page loads and retryable failures. Bound normal opening and live update work by the window and required metadata. Avoid re-rendering old markdown and re-scanning old credentials on live changes. Show an actionable loading error where the existing page presents retry controls.
- Preserve existing card links, reply/quote and aside targets by looking up an unloaded entry on demand, subject to the existing import cutoff. An old link must not force the browser to load all intervening messages. Browser find works on loaded content. Full-history search belongs to the separate thread.
- Reconcile pending and queued messages using identities or a history-aware proof that handles repeated equal text. Preserve send-now, take-back, 304 local updates and import resets. When a private replacement request is active, preserve the existing credential warning and its association with the relevant earlier message across a page boundary.

### Transcript reads

- Use the kept transcript offset and a generation proof for warm live reads. Make the machine read the requested file range without first allocating or reading the full file. Keep existing legacy transcript callers and conditional unchanged behavior. Read only complete kept records, keep absolute receipt coordinates and retain parser state or reparse the bounded unfinished provider turn where needed. A warm append must avoid transferring, rehashing and reparsing the whole prefix.
- Establish the machine writer's append invariant for offset reuse. Invalidate across kept transcript recreation, rewrite or truncation, even if later growth passes the cached length. Never accept a mismatched generation or an unproven splice. Fall back to a full read on mismatch, unsupported offset proof, parse context change, or truncation. Apply append state atomically and keep older in-flight responses from overwriting newer proof. Preserve strict transcript reads, local fallback semantics, provider output and import cutoff proofs.
- Use synthetic histories at the reported scale. Keep cold reads, warm appends and fallback cases distinct in test assertions. Include provider turn boundaries, multi-lead ordering, repeated same-text sends, and two overlapping requests. Verify that appending a small record transfers and processes only its tail plus any unfinished turn, and returns the same chat items and receipt positions as a fresh parse.

### Validation and guide

- Exercise the API in `npm --prefix viewer test -- test/app-chat.test.js test/app-asides.test.js`, with assertions for unchanged legacy behavior, compact omission and deduplication, negotiated gzip/identity and 304, page boundaries and invalidation, lookup, and incremental transcript behavior.
- Exercise the kept transcript contract with `node test-support/supervised-run.js --timeout-ms 600000 --label long-thread-transcript -- node --test machine/test/service.test.js`. Add regression coverage for append-only range reads, reset/truncation detection and legacy response behavior.
- Exercise a long conversation in `npm --prefix viewer run test:browser -- test/app-chat-stability.spec.js test/app-asides.spec.js`. Add coverage for bounded initial DOM, anchor-preserving older loads, updates while reading older messages, deep links to unloaded history, pinned/active updates, pending/queue reconciliation and import cutoffs. Include the scroll spec in `viewer/test/firefox-specs.js`. Use the isolated server helper.
- Update the relevant thread guide entry and its index for loading older messages and the reach of browser find. Update directory routers if ownership or their file-role descriptions change.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-07

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `b9e907c6138e17cc66c8dc73519f11a950031fdb`. **State:** reserved.

**Changed since prior round:** n/a (initial whole-Spec review).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

| Spec item | State | Evidence | Confidence |
|-----------|-------|----------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

## Log
