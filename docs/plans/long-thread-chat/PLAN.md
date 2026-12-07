---
slug: long-thread-chat
status: verifying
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
| 7 | Keep negotiated gzip for eligible chat JSON. | Reducing uncompressed chat transfer was explicit in the original request. Measure the compact identity body and gzip wire body separately on the same fixture. | review-round-1 |
| 8 | Use contiguous pages, including a separate history position when opening an unloaded link. | Keeps cursor boundaries understandable and reuses the existing jump-to-latest control. | review-round-1 |

## Spec

```mermaid
flowchart TD
  A[Open a long thread] --> B[Show recent messages and active cards]
  B -- Load older messages --> C[Add an older page and keep your place]
  B -- Follow a message link --> D[Show the older message and nearby replies]
  B -- New activity arrives --> E[Refresh recent messages and active cards]
```

### Chat responses

- Keep the existing parameter-free chat contract for full-history consumers, including internal assistant history and aside validation. Audit route callers, shared helpers, and `wc.js` before changing shapes. Only the main thread page opts into the compact contract for this work.
- Start with the most recent 50 combined timeline entries. Use an older cursor with the same page size. Preserve the current renderer’s order for the unified sequence. Walk the assembled transcript rows in existing order. Before each transcript row, emit cards from the existing ordered card list while the next card timestamp is strictly earlier than the row timestamp. Emit remaining cards at the end. Use stable row identities for cursor and merge, without reordering ties or sorting transcript rows by timestamp. Perform existing sent reconciliation and peer folding before slicing. Apply the current import cutoff and the legacy renderer’s visibility rules before counting or slicing entries. Internal session-to-session cards do not count toward the 50 visible entries.
- Use one copy of each card body in the compact response. Represent timeline rows, pins and active cards by identity when they share a body. Keep active and pinned cards plus the card-backed sidebar, files, completion and aside state available independently of their place in history. For assistant threads, keep source notices discoverable independently of the recent page through the existing source-notice index. Expose newly arrived or previously unseen notices even when their timestamp predates that page. On open or after an invalidated notice proof, discover notices independently in bounded pages. Continue opening discovery through pages of already seen notices until the first unseen notice in the existing reveal order is found or the index is exhausted. Use an independent notice change cursor or equivalent validator for warm polls to deliver changed notices without resending unchanged notice bodies. Carry removed IDs or replace the cached notice set after a reset so removed notices and their source links disappear. A backdated entry is a change regardless of its display timestamp. Merge by notice ID, preserve current reveal and in-viewport read marking, and keep notice metadata out of ordinary thread responses. Keep all required fields for live session state, live lead queues and ended lead summaries. Keep sent history and unrelated ended sessions server-side. Audit actual page and shared helper reads to verify the projection.
- Compress eligible chat JSON when gzip is accepted. Keep identity responses for clients that do not accept gzip, merge `Vary: Accept-Encoding`, and prevent strong ETag reuse across different encoded representations. Preserve conditional 304 responses with matching validators, including current proofs and write invalidation. Key response variants by thread and normalized request parameters, including cursor or lookup mode, and bound variant storage. A full-chat validator cannot validate a compact response.
- Bound ordinary compact poll serialization to recent or requested page entries and required metadata. Keep durable sent inputs reusable while their source revision is unchanged. Index receipt identity and coordinates and batch unmatched fallback placement so neither matching nor inserting a durable send requires a separate scan of the full transcript. Check the work on a warm single-append fixture with many durable sends, including spilled sends. Assert that the unchanged spill is not reread, and count matched receipt lookups and unmatched fallback placement work to rule out a complete timeline scan for every durable send.

### Thread page

- Use the existing layout and button styles. Show a keyboard-accessible “Load older messages” button above the oldest loaded entry when older history exists. A recent open stays at the bottom when appropriate. Loading older entries preserves the visible position. Keep loaded views and local pending state stable through live polls, page loads and retryable failures. Track the loaded contiguous interval separately from the server's latest position. Merge overlapping latest pages by identity. If a poll returns a disjoint latest page, switch to it when following the bottom, with skipped rows still reachable via its older cursor. If reading history, keep the anchored interval and offer the existing jump-to-latest control, which moves to the fresh page with its own cursor. Never join disjoint intervals as if adjacent.
- Poll current active and pinned state independently of the displayed interval. Present unanswered cards beyond the displayed interval through the existing pinned area or the decision jump, even when the card is absent from the chat DOM. The jump opens and focuses the current actionable card. If the same card is already rendered, keep its row and avoid adding a second timeline row.
- Track revisions of loaded pages and refresh affected cached rows on historical edit, removal or insertion. Use current card IDs and state to update previously active copies. Answered and withdrawn cards lose their actionable copy, but keep their timeline row, card link and recorded outcome or withdrawal note. Remove a superseded timeline row only when the current legacy renderer omits it. Absence from the newest page is never a removal signal. Keep the visible anchor while reconciling. Ordinary append polls must not refetch or serialize already loaded unchanged pages. Discard responses from a previous import cutoff or view request that has been superseded. Bound normal opening and live update work by the window and required metadata. Avoid re-rendering old markdown and re-scanning old credentials on live changes. Show an actionable loading error where the existing page presents retry controls.
- Preserve existing card links, reply/quote and aside targets. Focus an already loaded target in place. An unloaded target opens a contiguous page around it, with cursors for that page and the existing jump-to-latest control. Fresh polls update active state while the older target remains in view. Honor the import cutoff. Browser find works on loaded content. Full-history search belongs to the separate thread.
- Reconcile pending and queued messages using identities or a history-aware proof that handles repeated equal text. Preserve send-now, take-back, 304 local updates and import resets. When a private replacement request is active, preserve the existing credential warning and its association with the relevant earlier message across a page boundary.

### Transcript reads

- Use the kept transcript offset and a generation proof for warm live reads. Make the machine read the requested file range without first allocating or reading the full file. Keep existing legacy transcript callers and conditional unchanged behavior. Read only complete kept records, keep absolute receipt coordinates and retain parser state or reparse the bounded unfinished provider turn where needed. A warm append must avoid transferring, rehashing and reparsing the whole prefix.
- Establish the machine writer's append invariant for offset reuse. Invalidate across kept transcript recreation, rewrite or truncation, even if later growth passes the cached length. Never accept a mismatched generation or an unproven splice. Fall back to a full read on mismatch, unsupported offset proof, parse context change, or truncation. Apply append state atomically and keep older in-flight responses from overwriting newer proof. Preserve strict transcript reads, local fallback semantics, provider output and import cutoff proofs.
- Use synthetic histories at the reported scale. Keep cold reads, warm appends and fallback cases distinct in test assertions. Include provider turn boundaries, multi-lead ordering, repeated same-text sends, and two overlapping requests. Verify that appending a small record transfers and processes only its tail plus any unfinished turn, and returns the same chat items and receipt positions as a fresh parse.

### Validation and guide

- Exercise the API in `npm --prefix viewer test -- test/app-chat.test.js test/app-asides.test.js`, with assertions for unchanged legacy behavior, compact omission and deduplication, negotiated gzip/identity and 304, page boundaries and invalidation, lookup, and incremental transcript behavior. On the same long-thread fixture record the uncompressed legacy and compact body sizes and the actual gzip wire size for the compact response. Assert that compact removes the known bloat before gzip and that gzip further reduces transfer. Append a transcript row without a notice change and verify that unchanged notice bodies stay out, then add a backdated notice and verify its delivery.
- Exercise the kept transcript contract with `bash machine/test/run.sh machine/test/service.test.js machine/test/name-guard.test.js`. Add regression coverage for append-only range reads, reset/truncation detection and legacy response behavior.
- Exercise a long conversation in `npm --prefix viewer run test:browser -- test/app-chat-stability.spec.js test/app-asides.spec.js test/app-assistant.spec.js`. Add coverage for bounded initial DOM, anchor-preserving older loads, a more-than-one-page poll gap, late backdated assistant notices, unseen notices behind an all-seen discovery page, notice removal, an old card answered or replaced in another tab, and a historical withdrawal that preserves its link and note and disables its actions. Also cover deep links to unloaded history, pending/queue reconciliation and import cutoffs. Include the scroll spec in `viewer/test/firefox-specs.js`. Use the isolated server helper.
- Update the relevant thread guide entry and its index for loading older messages and the reach of browser find. Update directory routers if ownership or their file-role descriptions change.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| Legacy transcript fallback may retain a stale stamp after a same-length rewrite or show a torn final record. | Both cases require an older machine and an atypical alteration of the kept file. The comparison commit reproduces them, and the current machine rejects both. | verification-4 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| 1 | Hold an older-page response across an import reset. When it arrives, the new timeline and pending state remain intact and pre-import rows stay out. | 1 |
| 2 | Insert a historical row at the boundary between two loaded pages while the reader is anchored there. After refresh, the new row and both former boundary rows appear exactly once in order, and the reader keeps their place. | 2 |

## Review Rounds

### Round 1 — 2026-12-07

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `b9e907c6138e17cc66c8dc73519f11a950031fdb`. **Outcome:** unclean.

**Changed since prior round:** n/a (initial whole-Spec review).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | Compression could be removed or recorded. | upheld | Keep gzip because the original request explicitly identified uncompressed transfer. Record the decision and measure wire bytes separately. |
| Intent | minor | The behavior after opening an unloaded link is unspecified. | upheld | Open a contiguous target page with its own cursors and the existing jump to latest. |
| Mechanics | major | Disjoint latest polls can leave an inaccessible gap. | upheld | Define bottom-follow and anchored-history behavior with contiguous page cursors. |
| Mechanics | major | Historical loaded rows can keep stale card state. | upheld | Refresh affected loaded pages and reconcile historical card state by ID. |
| Mechanics | major | An old unanswered card can be inaccessible. | upheld | Define access independently of a rendered chat row and keep the decision jump. |
| Mechanics | major | Backdated assistant notices can disappear in a recent-only response. | upheld | Keep notice discovery independent and exercise the existing reveal regression. |
| Mechanics | minor | A direct lookup can break the older cursor. | upheld | Use cursors of the contiguous target page. |
| Mechanics | minor | Compact ordering may differ from the existing timeline. | upheld | Use visible renderer order and preserve the legacy API session order. |
| Mechanics | minor | Changed hub assembly can repeatedly scan durable inputs. | upheld | Reuse stable sent inputs and index receipt matching. Measure work on a warm append. |
| Mechanics | minor | Targeted machine validation omits the name guard. | upheld | Add it to the targeted machine command. |
| Mechanics | minor | An in-flight older page can arrive across import reset. | check-once-built | Carry scenario in Check Once Built. |

### Round 2 — 2026-12-07

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `4d9fa35bc0fe28f28998e225f91fb7d6f3d9a0e8`. **Outcome:** unclean.

**Changed since Round 1 (`b9e907c61`):** Contiguous page and live-poll behavior, historical mutation and active-card handling, backdated assistant notices, hub assembly work and added validation. Clarified compact versus legacy ordering and recorded the original gzip decision.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | Compression rationale lacks a reference in the idea. | upheld | Name response compression in IDEA.md, matching the original request. |
| Intent | minor | Separate gzip measurement is missing from validation. | upheld | State the fixture and required byte measurements in the Spec. |
| Intent | minor | The Decision Log table is broken. | upheld | Remove the blank line between its rows. |
| Mechanics | major | Withdrawn cards can lose their history row and link. | upheld | Keep the history row and withdrawal note while clearing its actions. Retain legacy superseded-row behavior. |
| Mechanics | minor | Ordering rule still implies timeline timestamp sort. | upheld | Describe the existing interleaving and keep identity separate from ordering. |
| Mechanics | minor | Assistant notices can resend unchanged bodies. | upheld | Require a distinct bounded discovery and warm notice-change path, including backdated notices. |
| Mechanics | minor | Unmatched durable sends can still scan the whole timeline to place fallback rows. | upheld | Batch placement and assert work for both matched and unmatched entries. |
| Mechanics | minor | Inserting a row at a loaded page boundary can affect ordering and scroll. | check-once-built | Carry scenario in Check Once Built. |

### Round 3 — 2026-12-07

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `f0dd78a8df62b005aa89ae34418c28c4fb105bca`. **Outcome:** clean.

**Changed since Round 2 (`4d9fa35bc`):** Preserve withdrawn history rows, specify existing interleaving order, send only changed assistant notices on warm polls, cover unmatched durable send placement, and measure compression on the same fixture.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | minor | Internal cards can consume visible page slots. | upheld | Apply existing visibility rules before counting. |
| Mechanics | minor | Opening reveal can stop after a page of seen notices. | upheld | Continue until the first unseen notice or exhaustion, and cover the path in the browser test. |
| Mechanics | minor | Removed notices can survive in the warm browser cache. | upheld | Carry removals or replace the cached set after a reset. |
| Mechanics | minor | Withdrawal behavior lacks a targeted paginated-card regression. | upheld | Check the older card’s note, link and disabled actions. |

## Prior Work

| Spec item | State | Evidence | Confidence |
|-----------|-------|----------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|
| T1 | Prove and serve kept transcript tails (tricky) | machine/ | Standard gpt-6.1-terra | wc-373f4059e53f-worker | machine service and name guard | done |
| T2 | Consume transcript tails (tricky) | viewer chat assembly, hub parser code and tail tests | Standard/high gpt-6.1-terra | wc-373f4059e53f-worker-6 | app-chat-tail, app-chat and app-asides | done |
| T3 | Add compact chat pages and metadata (tricky) | viewer hub chat routes, cache, projections and API tests | Standard/high gpt-6.1-terra | wc-373f4059e53f-worker-7 | app-chat and app-asides | done |
| T4 | Render contiguous windows and live state (tricky) | thread and aside page UI | Standard/high gpt-6.1-terra | wc-373f4059e53f-worker-10 | Existing browser suites and integrated T5 | done |
| T5 | Verify paging and live-state scenarios (tricky) | browser specs, Firefox matrix and thread guide | Standard/high gpt-6.1-terra | wc-373f4059e53f-worker-13 | chat stability, aside and assistant browser specs; Check Once Built 1 and 2 | done |
| T6 | Index and reuse durable sent inputs (tricky) | durable sent module and tests | Standard gpt-6.1-terra | wc-373f4059e53f-worker-8 | synthetic warm receipt and spill work | done |
| T7 | Serve bounded assistant notices, negotiate gzip and measure wire sizes (tricky) | independent notice/encoding modules and API evidence | Standard gpt-6.1-terra | wc-373f4059e53f-worker-9 | assistant delta and three actual HTTP body sizes | done |
| T9 | Preserve Codex parser turn state (tricky) | Codex hub parser and synthetic tests | Standard gpt-6.1-terra | wc-373f4059e53f-worker-11 | Codex tail and existing chat checks | done |
| T10 | Preserve Antigravity, Kimi and OpenRouter parser state (tricky) | respective hub parsers and synthetic tests | Standard gpt-6.1-terra | wc-373f4059e53f-worker-12 | provider tail and existing chat checks | done |
| T11 | Update existing browser fixtures for compact requests | browser fixtures outside T5 | Standard gpt-6.1-terra | wc-373f4059e53f-worker-14 | changed browser specs | done |

## Log

- Ready check before approval. Hub session listing responded. The hub and machine services are active and started together from the same canonical checkout. Both configured reviewer CLIs recently ran there, and Codex preflight passed. The app reruns its service version and login checks on Start building.
- 2026-12-07 — T2 and T3 first attempts reported incomplete with no implementation. Narrowed both briefs around explicit parser and timeline designs. T2 no longer owns durable sent optimization. T3 no longer owns notice changes, gzip and wire measurement. Both retry at Standard/high after Standard/medium.
- 2026-12-07 — T1 accepted (band: self): the independent machine/name-guard rerun passed all 178 tests. The wire suffix uses the existing `data` field.
- 2026-12-07 — Choice: T1, machine proof: process-local random generations matched to file identity and disk revision, with reset on process restart or inconsistent read.
- 2026-12-07 — Choice: T1, validation: instrumented kept-file reads and simulated generation loss by clearing the process-local map.
- 2026-12-07 — Choice: T1, machine API: retain `data` and `offset` on tail responses.
- 2026-12-07 — Landed T2's independently checked Claude parser and viewer cache path as partial. T9 and T10 own remaining adapters; integrated validation still open.
- 2026-12-07 — T3's compact projection and separate validator tests passed 84 assertions in the independent rerun. It is integrated as partial pending the metadata and warm revision audit.
- 2026-12-07 — T4 first attempt delivered no code; retry at Standard/high against the landed compact route with paging and pending scoped separately from notice/deep-link work.
- 2026-12-07 — Landed T7's independently checked notice delta and compression helpers as partial. Wire integration and synthetic byte evidence remain.
- 2026-12-07 — Machine proof tightened independently to allow only issued complete-record ends and bound the process-local state. The machine and name-guard rerun passed 178 tests.
- 2026-12-07 — T2, T6, T9 and T10 accepted (band: self) after the integrated 99-test Node run. The Claude, Codex, Antigravity, Kimi and Pi parser states and hub splice checks preserve fresh output. The overlap regression held an older full response across a new generation.
- 2026-12-07 — Choice: T2, parser state: inherit provider timestamp and retain mutable parser state separately from immutable published rows. Unsupported machines and contexts reread the file.
- 2026-12-07 — Choice: T9, Codex receipts: render a copy of the open turn and close the durable receipt event interval when the provider closes it.
- 2026-12-07 — Choice: T10, provider parsers: preserve Antigravity's unreadable notice, Kimi step ownership and Pi's existing receipt coordinate behavior.
- 2026-12-07 — Choice: T6, sent work: stat-proof spill reuse, coordinate indexes, prefix timestamp maxima and per-gap insertion trees to preserve unsorted legacy row placement.
- 2026-12-07 — T3 and T7 accepted (band: self) after integrated API and actual HTTP validation. Identity and gzip share the authoritative dependency checks and their ETags identify their own bytes.
- 2026-12-07 — Choice: T3, pages: normalized cursor modes, 50 contiguous rows around a lookup, and stable revision for a pure append. Line order wins over timestamp sorting.
- 2026-12-07 — Choice: T7, notices: a bounded 256-event journal with a restart-scoped epoch, independently paginated discovery, and explicit removal IDs.
- 2026-12-07 — T4 and T5 accepted (band: self) after integration fixed the initial stale-response, history, pending and fixture gaps. The specified browser run passed 81 tests. Both Check Once Built rows passed in Chromium and Firefox, including the strengthened full interval and post-import local submission assertions.
- 2026-12-07 — Choice: T4, browser: retain one displayed interval and the separate latest page, keep an anchor by surviving keyed rows, and use submission timestamps for legacy pending rows lacking IDs.
- 2026-12-07 — Choice: T5, evidence: 130 seeded rows and a 110-row append cross two boundaries. The seam test keeps the newer-side row at the visible edge and checks a three-pixel tolerance.
- 2026-12-07 — T11 is integrated as a browser fixture compatibility change; the broader rerun is still in progress.
- 2026-12-07 — T11 accepted (band: self). The compatibility rerun passed 754 browser tests and reported five existing skips. The stale command poll, command retries, credentials, handoffs and legacy consumers passed.
- 2026-12-07 — Choice: T11, fixtures: latest poll matchers accept normalized compact pending queries, while fixtures that mutate full chat JSON fetch the legacy representation and clear stale body headers.
- 2026-12-07 — The final machine fixture bootstraps a complete legacy response into a proved warm tail. The final viewer fixture applies overlapping ranges once without rereading the prefix. The machine rerun passed 178 tests.
- 2026-12-07 — Verification 1 found three must-fix regressions and independently confirmed both Check Once Built scenarios and the wire and warm-work evidence. The hub fell back to a GPT verifier after it could not place a different provider.
- 2026-12-07 — Remediation 1 preserves Files ordering, carries historical merged PR status, and retains explicit navigation while refreshing a raced revision. All ten focused cases and 87 specified browser tests passed. No paths were accepted as rare.
- 2026-12-07 — Verification 2 cleared the first three gaps and both Check Once Built checks, then reproduced two new cases involving a disjoint page with an edit and seen notices after reload.
- 2026-12-07 — Remediation 2 keeps bottom-following readers current and retains seen notices and source links within loaded history. The integrated browser suite passed 91 tests. No paths were accepted as rare.
- 2026-12-07 — Verification 3 cleared the five prior regressions and both Check Once Built checks. It found a silent notice-only retry and an incomplete final record on cold reads. Complete kept records are explicit in the approved Spec, so both gaps were fixed.
- 2026-12-07 — Remediation 3 preserves a retryable label and failure detail and requests the complete kept prefix on cold reads. The final targeted rerun passed 93 browser tests, 87 API tests and 100 expanded Node tests. No paths were accepted as rare.
- 2026-12-07 — Verification 4 passed the current machine proof, the retested regressions and both Check Once Built rows. It reproduced the accepted legacy fallback risk on the comparison commit. The first full run found two browser fixture failures on the feature commit.
