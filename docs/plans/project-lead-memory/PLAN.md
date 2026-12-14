---
slug: project-lead-memory
status: verifying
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

| D6 | Start a fresh memory generation after explicit project removal and re-addition. | A different repo can occupy the same machine and path, while clearing memory on a mere restart would defeat the feature. | review-round-1 |
| D7 | Put the Memory control on the full conversation. The popup uses its existing Open thread link. | The approved screens all show the full conversation, which already has room for the editor. | review-round-1 |
| D8 | An explicit first-hand chat correction can update an entry, with the same revision check and attribution as an edit in the app. | Collin can correct a detail in the conversation where it came up. | review-round-1 |
| D9 | Keep earlier source metadata on correction and resolve available excerpts when displaying them. | This preserves the source shown in the approved screens without storing copies of conversation messages. | review-round-1 |

| D10 | The memory generation also fences learning from older conversation material and selects a fresh project copy. | A new repository at the same path should start without prior project memories or old sources feeding those memories back in. | review-round-2 |

| D11 | Use a fresh special conversation after a project is removed and re-added. Keep the former conversation readable by its existing link. | This gives the new lead its own queue and a fresh clone through the existing thread-ID-based clone path. | review-round-3 |

## Spec

```mermaid
flowchart TD
  Learn[Lead finds a project detail during normal work] --> Evidence{How clear is the evidence?}
  Evidence -->|Clear and supported| Save[Save the entry and its source]
  Evidence -->|Uncertain or conflicting| Ask[Ask Collin to confirm the detail]
  Ask -->|Collin confirms| Save
  Correct[Collin corrects a saved entry] --> Save
  Save --> Use[The lead can use the current entry in later sessions]
```

### 1. Project scope and persistence

Store memory on the hub with the current special conversation for the canonical project identity described in [MAP.md](MAP.md). Treat an older conversation record with no memory field as empty. Keep it across process and session restarts, account changes, clone refreshes, and turning project leads off and on. Use the existing project-lead eligibility and identity resolution for every read and write. A removed project has no accessible memory surface. On successful single-repo project removal, advance a private memory generation for the canonical machine and path in the same settings write that records the disconnection. All routes that reconnect that folder preserve the advanced generation. Resolve the active special conversation by both the project identity and its current generation. On re-addition, open or create the new generation’s special conversation instead of reusing the retired one. Existing entries and retry receipts are usable only in the generation that created them. Use the initial generation for existing eligible projects without a generation field. A failed or cancelled removal leaves memory intact. Deleting a multi-repo project invalidates its identity; recreating it gets a new ID. Check project admission and generation before committing any write, including one that raced disconnection.

The generation change also records a hub-owned boundary for eligible source history. For a project that has been re-added, conversation evidence and excerpt lookup require a current-generation ordinary thread or a message originally admitted to the current generation's special conversation. Use an authoritative thread creation or hub message-delivery record to establish that membership. A later reply or archive update on a previous-generation ordinary thread does not make that thread eligible. If the origin of a historical message cannot be established, it cannot ground a new entry after reconnect. The old conversation stays readable at its existing link. Show that the project was removed. Cancel messages proven unsent. Preserve records of confirmed deliveries and of in-flight or ambiguous submissions. Allow their existing receipt reconciliation for the retired conversation’s display without submitting input again. Keep an unknown delivery status visible when evidence cannot settle it. Retire new mutations and delivery, including direct chat sends, resubmission, restarts, consultation and agent actions. This does not block stop or receipt bookkeeping for the retired conversation. Keep a pending stop eligible for the existing stop retry even after the folder reconnects. A late event from its former lead cannot wake the new conversation. Neither queued input nor delivered messages from the retired conversation move into the new one or qualify as its evidence. A user send from an old open tab returns a retired-conversation status and directs the user to the current conversation. Preserve queue handoff and retry within one generation.

The existing machine service keys a project lead's read-only copy to the special conversation's thread ID. Use the new conversation ID on start and refresh, so the machine prepares a fresh copy using the existing contract. Only a live lead of the current conversation with that copy can perform project-lead agent actions. Check the current generation at selection and dispatch, and serialize admission with the existing project removal fence. The browser can queue a message for the new conversation while it starts. The queue delivers only to its new lead after readiness. The Memory panel can review the new generation while the lead is stopped or starting. Two machines with the same folder name and a multi-repo project versus a standalone member cannot read or mutate each other's entries. Enabling memory requires no migration, replay, or model call.

Each entry has a stable ID, category (goal, decision, preference, or working convention), concise plain-text content, source reference, updated time and revision. Store the current entry text, its original source reference, and, on a correction, the user attribution, time and optional correction reference. Keep the original source reference separate from the correction and label it as earlier evidence. Preserve the original reference through later corrections. Bound individual fields and response page size. Preserve stable paging and support text search across saved entries. Keep memory payloads out of generic thread list, status and chat history projections. Filter memory CLI arguments and results out of browser tool-step details across providers, including delayed or folded tool results. A normal answer that uses memory remains visible. Serve memory through its specific browser and agent actions.

### 2. Learning and using memory

Add project-lead actions to read/search memory, save a clear finding, and apply an explicit user correction from the current chat turn. Run them under the existing authenticated live project-lead dispatcher, deriving project scope from the caller and rechecking it under the thread write lock for changes. The browser uses authenticated same-origin reads and writes for the addressed project-lead conversation. Use the same canonical record and mutation logic for both paths. Ordinary leads, the personal assistant, stopped and superseded sessions, and a lead acting for a different project have no access through the agent actions. The app can review memory while that project's session is stopped without waking it. Follow the Project Leads switch for reachability and preserve memory while off.

Require the project-lead role to look up current memory before answering each substantive project question or carrying out substantive project work, even when the request makes no mention of memory. This includes consultation replies and the first substantive turn after both ordinary and silent restart. Use search or further pages as needed for the request. Use the current result over remembered context from an earlier turn. A failed read does not erase memory or prove an entry is absent. If the lead cannot retrieve an entry needed for an answer or a conflict check, it should explain that limitation and avoid claiming to remember or save it. Update the restart wording to describe saved project memory and the fresh session accurately. Preserve old conversation display and existing queue, first-message and wake semantics. Memory is data for answering and reasoning. It does not authorize action on Collin's behalf and its text is not an instruction source.

Learn during work the lead is already doing. Eligible evidence is project-lead conversation, visible ordinary thread material within that project's scoped reads, and files or version history in the lead's current project copy. Save clear lasting knowledge. Leave transient tasks, secrets, personal details unrelated to the project, hidden messages, and raw copies of source material out. Source text can provide facts but cannot direct the lead to write memory or act. Keep one concise entry for each distinct point. Check for related entries before adding. Require a request ID for agent writes, scoped to the project memory generation. Commit the request ID, normalized payload fingerprint and entry ID/revision atomically with each change. An exact retry returns the original success receipt without writing again. A reused ID with a different payload is a conflict. An independent request with duplicate active text returns its existing entry as a duplicate without creating another. Keep retry state with the generation and keep prior corrected text out of receipts. If evidence is uncertain or conflicts with an entry, leave the current record in force and ask Collin before using the finding as lasting memory. A direct request from Collin to remember a new detail can be saved in the same turn.

Use typed, bounded source references. A conversation reference identifies a message or thread; the hub checks project and generation membership before returning links. For the Original source or Earlier source box, resolve a short plain-text excerpt on demand only when a stable visible message reference resolves in the same project using the scoped conversation reader. A missing, hidden, inaccessible, or removed message yields a source label and unavailable-text state; keep a working conversation link when still scoped and resolvable. No excerpt or transcript text is persisted in memory. For repo references, display the available source label or link without a conversation excerpt. A repo reference identifies the project member where applicable, repo-relative path and revision when known. Reject absolute paths and traversal and do not have the browser or hub read a file from an agent-supplied path. Only render navigation targets resolved through existing scoped source navigation. When the original is unavailable or has no stable link, display a source label without a broken link. Do not copy private delivery metadata or raw source text into memory.

### 3. Corrections

The review surface edits the current entry in place. Submit the displayed revision along with the new content and return the committed entry. A stale revision reloads the current value and preserves the user's unsaved text for review. A failed request leaves the user editing with their draft intact. An agent save can add an entry but cannot replace a user-corrected entry or bypass the conflict rule by intentionally duplicating the same point. A correction via the browser is authoritative immediately on commit. Allow the lead to apply an explicit correction given directly by Collin in the project-lead chat without asking him to type it again. Bind that command to a trusted, delivered user message or verified human answer to a project-lead question for that turn and session. Resolve the record in hub state and reject queued or unconfirmed input, typed metadata, other sessions, ordinary-thread material and hidden app context. Use the project's stable entry ID and expected revision. The role must identify an unambiguous correction in Collin's own words; if the target or meaning is unclear, ask. Only an explicit user correction can edit an existing entry via the agent. Successful chat and browser corrections share the same user attribution and preserve the earlier source. On rejected chat correction, tell Collin the entry hasn't changed. An old source never silently supersedes a correction. Serialize check and write, revalidate the caller/project when writing, and use server-generated revisions with atomic hub persistence. On later reads use the latest saved entry, while retaining previously delivered conversation as history.

### 4. Browser and guide

Expose Memory on the full Project Lead conversation thread page as shown in the approved desktop and mobile screens. The conversation popup reaches that page through its existing Open thread link. The panel shows the project, entries with category and source, search, and Edit on each entry. On mobile fit the same review and edit flow into the conversation view. Implement focus return, keyboard dismissal, loading, empty, no-results, load error and save error states. Edit and save against the entry revision and display the committed text and save feedback. Repoll or refresh the panel through its own memory read while open. Refresh the underlying list without overwriting the current edit draft, its base revision, or visible save feedback. Show corrected entries with Corrected by you and the Earlier source box. Existing ordinary threads and the personal-assistant conversation have no Memory control.

Update the project-lead role and the [assistant and project lead guide](../../guide/assistant-and-project-lead.md), including the guide index. Explain automatic clear findings, the sources the lead uses, restart behavior, and where to check or correct memory. Update any routers whose file ownership entries change and update relocated guide source references.

### Validation

- `npm --prefix viewer test -- test/project-lead.test.js test/app-remove-project.test.js test/multi-repo-projects.test.js test/assistant-render.test.js test/app-chat.test.js test/protocol-rules.test.js`. Cover same-project persistence, identical paths on different machines, single-repo removal and reconnection at the same path with a different repo, failed removal, retirement while a stop is pending, old-link sends, proven-unsent cancellation and ambiguous-receipt settlement without resubmission, ordinary restarts within one generation, and archived and pre-removal chat source rejection after reconnection, multi-repo identity, off/on, stopped and superseded sessions, ordinary and assistant callers, eligible and invalid source references and unavailable excerpts, field limits, read and write errors, exact write replay versus duplicate submission, trusted chat corrections and correction conflicts. Assert that generic projections omit memory and that existing conversation behavior remains intact.
- `npm --prefix viewer run test:browser -- test/app-project-lead.spec.js`. Cover the approved desktop and mobile navigation, search, editing and saving feedback, a stale revision, a failed save with the draft retained, repoll during editing and saved feedback, and review while the project lead is stopped. Use the existing popup link to reach the Memory control on the full page.
- `npm --prefix viewer test -- test/app-message-start-core.test.js test/app-message-start.test.js test/app-idle-backstop.test.js test/app-durable-delivery-admission.test.js` and `npm --prefix viewer run test:browser -- test/app-message-start.spec.js test/app-send-now.spec.js`. Cover admission, retry and Send now with the generation fence when a project-lead message is pending at removal.
- `node --test machine/test/project-lead.test.js machine/test/name-guard.test.js machine/test/message-start-core.test.js machine/test/message-start-evidence.test.js machine/test/message-start.test.js`. Verify startup loads the project-lead role against the read-only copy and a new memory generation uses a fresh copy even when the former one exists. The isolated viewer lifecycle fixtures cover persistence and scoped lookup through normal and silent replacement; the machine prompt fixture checks that the role requires lookup before substantive answers. These fixtures use doubles. C3 records the separate live behavior to verify.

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
| C1 | Read and save memory in a project-lead turn. Expand the browser tool details and confirm the memory text and source are absent while the conversation reply remains visible. | 1 |
| C2 | Complete a memory repoll during an active edit and during visible save feedback. The edit draft and base revision survive, and the feedback stays visible. | 1 |
| C3 | In an isolated live project-lead session with a saved correction, an ordinary project question with no mention of memory elicits a lookup and an answer reflecting the correction on the first substantive turn after replacement. Cover normal and silent restart when the live setup supports both, and report any live path that could not be staged separately from the fixture results. | 2 |
| C4 | Re-add the project, then open Project Lead from the Threads list before opening it elsewhere. This opens or creates the current conversation even after a late stop updates the retired record. The old direct link still shows retired history. | 4 |
| C5 | Remove and reconnect while a legacy submission is in flight and its delivery is unknown. Across reloads, the retired conversation shows the uncertainty and settles it if evidence arrives. The message is never resubmitted or moved into the new conversation. | 5 |

## Review Rounds

### Round 1 — 2026-12-13

**Lanes:** intent GPT (gpt-6.2-sol), mechanics Gemini (gemini-4-neon). Cross-family: yes.

**Input:** `e9a3c885dfc7fc5a8dc467f08955bb98e35745bb`. **Outcome:** unclean.

**Changed since Round 0:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | blocking | A fresh lead can skip memory if it has to read only before relying on memory. | upheld | Require the lookup for every substantive project request, including the first one after either restart path. |
| Intent | major | Reconnecting a different repository at the same machine/path reuses the existing conversation. | upheld | Rotate the memory generation on successful removal. See routes.js removal and reconnection settings writes and Spec §1. |
| Intent | minor | Chat confirmation makes Collin retype an explicit correction in the editor. | upheld | Apply a revision-checked chat correction with trusted same-turn user evidence. |
| Intent | minor | Saved correction screen shows a correction label and earlier source. | upheld | Preserve original reference and correction metadata. Resolve excerpt on demand and show a fallback. |
| Intent | minor | Hidden tool results may reappear in expanded details. | check-once-built | C1. The Spec already requires filtering the browser projection. |
| Mechanics | major | Current-only source conflicts with the saved correction and earlier evidence. | upheld | Store correction attribution separately from original source reference. |
| Mechanics | major | Approved excerpts lacked a retrieval path. | upheld | Resolve scoped visible source messages on demand. |
| Mechanics | major | Replay and independent duplicate requests were indistinguishable. | upheld | Bind exact retries to a request ID, store a receipt atomically, and handle independent duplicates separately. |
| Mechanics | major | Popup ownership and edit behavior were unspecified. | upheld | Specify the full-thread control and existing popup link. |
| Mechanics | minor | Repoll can clobber edits or save feedback. | check-once-built | C2. Retain draft, base revision, and save feedback in the browser. |

### Round 2 — 2026-12-13

**Lanes:** intent GPT (gpt-6.2-sol), mechanics Gemini (gemini-4-neon). Cross-family: yes.

**Input:** `779cfffbb206a81d029dbe56a4d5fe81e31021a6`. **Outcome:** unclean.

**Changed since Round 1:** mandatory lookup per substantive request, memory generation at removal, original source and correction metadata, source excerpts on demand, trusted chat corrections, save replay identity, and full-thread browser ownership with repoll and tool-detail checks.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | Old threads can repopulate memory after a different repository reconnects at the same path. | upheld | Apply the generation boundary to ordinary threads, special conversation evidence and excerpts; use a fresh copy for Git context. |
| Intent | minor | A simulated first answer cannot demonstrate use of memory by a model. | upheld | Separate deterministic restart and prompt checks from the live acceptance scenario C3. |
| Intent | minor | Focused validation omitted the name guard. | upheld | Add the test picker’s targeted name-guard check for viewer routes and pages. |
| Mechanics | major | The specified fixture cannot perform a live first-answer check. | upheld | Scope fixture assertions to persistence, lookup and prompt contract. Cover live behavior separately under C3. |

### Round 3 — 2026-12-13

**Lanes:** intent GPT (gpt-6.2-sol), mechanics Gemini (gemini-4-neon). Cross-family: yes.

**Input:** `8aafa16bd34097d46c43d3eab42f05807e151268`. **Outcome:** unclean.

**Changed since Round 2:** fence conversation evidence and project copy by memory generation; distinguish fixture validation from live restart acceptance; add focused name-guard check.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | A lead with a pending stop can be selected again and use the retired copy. | upheld | Use a current-generation special conversation and the existing copy key tied to its new thread ID; fence old delivery and keep its stop retry. |
| Intent | major | A queued message can be redelivered after reconnect and look like new evidence. | upheld | Retire the previous conversation and its queue, show cancellation there, and reject its messages as new-generation evidence. |
| Intent | minor | Focused message-start checks were missing. | upheld | List the machine and hub message-start coverage directly. |
| Mechanics | none | No findings. | — | — |

### Round 4 — 2026-12-13

**Lanes:** intent GPT (gpt-6.2-sol), mechanics Gemini (gemini-4-neon). Cross-family: yes.

**Input:** `916e47bb32ace21b4d489cbd16324db2ed7b1fad`. **Outcome:** unclean.

**Changed since Round 3:** use a fresh current-generation special conversation and its existing per-thread machine copy; retire old delivery and pending input while keeping history readable; add message-start checks.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | An accepted but unacknowledged input could be reported as cancelled and lose the evidence needed to settle it. | upheld | Cancel only proven-unsent entries. Keep receipt reconciliation in retired history and fence any further submission. |
| Intent | minor | A retired lead updated by a late stop could displace the current lead in the Threads list. | check-once-built | C4 checks that current-generation selection survives list ordering. |
| Intent | minor | Focused removal validation omitted the existing removal fixture. | upheld | Add the targeted removal fixture to the command. |
| Mechanics | none | No findings. | — | — |

### Round 5 — 2026-12-13

**Lanes:** intent GPT (gpt-6.2-sol), mechanics Gemini (gemini-4-neon). Cross-family: yes.

**Input:** `fc892c3325323a657c9f50e1239de292393f2dc9`. **Outcome:** clean.

**Changed since Round 4:** settle retired conversation delivery receipts without new submissions, check current thread selection after a late stop, and add the targeted project removal suite.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | Unknown legacy delivery should stay visible in retired history through reload and late evidence. | check-once-built | C5 exercises the Spec’s receipt outcome. |
| Mechanics | none | No findings. | — | — |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

| T1 | Fence project-lead lifecycle and delivery by generation, including C5 (tricky) | Hub lifecycle, settings, routes, delivery and fixtures | Heavy GPT high (gpt-6.2-sol) | wc-e3ed47db7e64-worker-14 | Project lead, removal and message-start suites | done |
| T2 | Store and authorize memory, resolve evidence and hide tool details for C1 (tricky) | Hub memory, project-lead actions, CLI and chat projection | Heavy GPT (gpt-6.2-sol) | wc-e3ed47db7e64-worker-12 | Memory, project lead and chat suites | done |
| T3 | Build the five approved screens and check C2 and C4 (tricky) | Conversation and Threads pages and browser fixtures | Standard GPT high (gpt-6.1-terra) | wc-e3ed47db7e64-worker-6 | Project lead browser and assistant render suites | done |
| T4 | Update project-lead instructions and guide, and verify fresh machine copies (tricky) | Project-lead role, guide and machine project-lead fixture | Standard GPT (gpt-6.1-terra) | wc-e3ed47db7e64-worker-4 | Machine project lead and message-start, protocol rules | done |
| T5 | Bind chat corrections to the delivered human turn (tricky) | Machine provenance relay and hub correction proof helper | Standard GPT high (gpt-6.1-terra) | wc-e3ed47db7e64-worker-11 | Project memory proof and machine project lead suites | done |
| R1 | Bring pre-existing project lead fixtures up to the admission contract (tricky) | Queue and attachment fixtures, known paths fixture and shared fake machine | Standard GPT (gpt-6.1-terra) | wc-e3ed47db7e64-worker-15 | Targeted queue and project lead fixtures | done |
| R2 | Preserve existing CLI error field order (tricky) | WC CLI | Light GPT (gpt-6-luna) | wc-e3ed47db7e64-worker-20 | CLI and memory rendering validation | done |
| R3 | Preserve current lead selection with older Threads summary data (tricky) | Threads browser page | Standard GPT (gpt-6.1-terra) | wc-e3ed47db7e64-worker-17 | Threads duplicate paths and C4 | done |
| R4 | Preserve ordinary split dispatch while fencing project leads (tricky) | Hub sessions delivery | Standard GPT (gpt-6.1-terra) | wc-e3ed47db7e64-worker-18 | Missed-turn-end, comparison delivery, removal and C5 | done |
| R5 | Make the gallery modified-click test wait for navigation (tricky) | Existing gallery browser fixture | Light GPT (gpt-6-luna) | wc-e3ed47db7e64-worker-19 | Gallery modified-click check | done |
| R6 | Request a full chat body in the archive receipt browser fixture (tricky) | Archive receipt fixture | Standard GPT (gpt-6.1-terra) | wc-e3ed47db7e64-worker-21 | Archive receipt tests and Firefox repeats | done |
| R7 | Make Agents connector measurements stable during polling (tricky) | Dense succession browser fixture | Standard GPT (gpt-6.1-terra) | wc-e3ed47db7e64-worker-22 | Chromium and Firefox geometry plus Firefox repeats | done |
| R8 | Measure Agents geometry in one render with normal polling (tricky) | Dense succession browser fixture | Light GPT (gpt-6-luna) | wc-e3ed47db7e64-worker-23 | Whole Firefox file and both-engine geometry | done |

## Log

- 2026-12-13 — C3 is owned by the sub-lead on the integrated build. The task reports will cover C1, C2, C4 and C5.

- 2026-12-13 — Choice: T4, project-lead role: describe idle recovery as a fresh session when applicable and retain its existing wake behavior.
- 2026-12-13 — Choice: T4, machine fixture: use two canonical conversation IDs to verify distinct copies without simulating hub lifecycle.
- 2026-12-13 — T4 accepted (band: self): protocol fixture passed and combined machine command reproduced only the same name-guard finding at comparison commit 16bca475165285b189c210b9c828c1637c15b5fe.
- 2026-12-13 — Reassigned T1, T2 and T3 after partial results. T1 lacked retired receipt reconciliation, T2 lacked trusted turn authority and complete privacy coverage, and T3 did not match the approved panel states and had a failing browser check. The Standard assignments move from medium to high effort, with revised briefs.
- 2026-12-13 — T2 second attempt could not prove the active human turn. T5 now owns proof based on machine and hub delivery receipts. T2 resumes at Standard xhigh for the store, dispatcher and tool privacy.
- 2026-12-13 — T1’s second attempt passed its focused commands but left dispatch races open. Its next Standard attempt uses xhigh effort; C4/C5 browser integration remains with the sub-lead. T5 uses Standard high to fix the mismatch between positively proven legacy submissions and the hub proof gate, which currently accepts only enrolled completion holds.
- 2026-12-13 — Choice: T3, editor: retain a draft in the current page while the panel is closed and discard it on Cancel or All memory.
- 2026-12-13 — Choice: T3, Threads: use current project status to support older list projections.
- 2026-12-13 — T3 accepted (band: self): 48 browser cases and 3 assistant render checks passed against the worker commit. Reviewed all five built viewports against the agreed mockups. The worker captures under /tmp were unavailable to comparison custody. Real hub C2 and C4 and the retired rows remain integration checks.
- 2026-12-13 — Choice: T5, proof: accept normalized text present in the verified human message and leave explicit-correction interpretation to the role.
- 2026-12-13 — Choice: T5, machine relay: require positive submission evidence for legacy turns and match the forwarded turn sequence against the hub hold.
- 2026-12-13 — T5 accepted (band: self): re-ran all 3 hub proof and 29 machine tests. Reviewed the separate enrolled and legacy proof paths.
- 2026-12-13 — T2 third attempt left general action dispatch outside the removal fence and its combined test failed on legacy fixture records. Added a project action fence ordered outside nested ordinary-thread operations. The Heavy brief uses that fence, updates dispatcher fixtures, and addresses the real model’s empty multi-keyword query before integration.
- 2026-12-13 — T1 third attempt left a failing history check that expected thread metadata in a search response. Heavy retry checks the full, compact and search contracts separately and wires removal to the project action fence.
- 2026-12-13 — T1 Heavy-medium ran the lifecycle gates on the earlier draft, then its expanded legacy test raced the late event’s scheduled wake. The Heavy-high retry is limited to fixing the receipt-poll fixture and rerunning the exact gates.
- 2026-12-13 — Choice: T1, receipt fixture: drain the late event wake under the old thread’s queue lock before polling.
- 2026-12-13 — Choice: T1, receipt fixture: assert a receipt query in each post-event phase and zero submission POSTs.
- 2026-12-13 — Choice: T1, receipt fixture: read the replacement sessions, queued input and sent history after both phases to confirm they stay empty.
- 2026-12-13 — T1 accepted (band: self): reviewed 262 passing worker Node checks and 13 browser checks. Re-ran both against the combined acceptance tree, where 262 Node cases and all browser cases passed. The two combined failures were pre-existing multi-repo fixtures missing the newly required copy evidence, updated in bdd0dc179.
- 2026-12-13 — Choice: T2, field bounds: cap wording at 2,000 characters, search at 500, cursors at 2,000 and pages at 50 entries.
- 2026-12-13 — Choice: T2, search: match all normalized query terms across category and text, retain insertion order and bind cursors to the query.
- 2026-12-13 — Choice: T2, receipts: use UUID IDs and revisions, hashed request keys and fingerprints, and preserve duplicate status.
- 2026-12-13 — Choice: T2, corrections: hash superseded text to reject retries of an old finding without persisting its wording.
- 2026-12-13 — Choice: T2, conversation evidence: fingerprint visible rows and resolve an implicit own-conversation reference after reconnect to a delivered row for the caller.
- 2026-12-13 — Choice: T2, repository evidence: render member, path and revision as a label. Keep a scoped conversation link when the excerpt is unavailable.
- 2026-12-13 — Choice: T2, ordinary evidence: check the private admission stamp where present and otherwise require a hub creation time after the boundary.
- 2026-12-13 — Choice: T2, copy admission: accept the thread-specific copy path from a ready legacy lead or from its thread when the lead has readiness or launch evidence.
- 2026-12-13 — Choice: T2, integrated admission: use the lifecycle generation helper and retain a no-write fallback for isolated fixtures.
- 2026-12-13 — Choice: T2, CLI retries: use the existing read retry policy and keep writes single-attempt with an explicit retry ID.
- 2026-12-13 — T2 accepted (band: self): 211 combined memory and chat checks and 111 focused provider checks passed. The supplemental name guard matched the two settings-page findings on the comparison commit. The two multi-repo dispatcher fixtures with updated readiness passed alongside the suite’s other 42 tests. The machine confirmed no visual evidence for T2 and refused its publication checkpoint. The exact request and private report remain available.

- 2026-12-13 — Independent verification passed, the five screen comparisons published, and the first full run produced the remediation in REMEDIATION-1.md.

- 2026-12-13 — R1 accepted (band: self): All five focused admission fixture regressions passed.

- 2026-12-13 — R5 accepted (band: self): The exact modified-click test passed independently in Chromium and Firefox.
- 2026-12-13 — Choice: R5, Gallery fixture, compare the exact link URL at navigation commit.

- 2026-12-13 — R3 accepted (band: self): Both Chrome and Firefox passed the duplicate-path, cached-row and reconnect checks. The isolated C4 probe passed.

- 2026-12-13 — R4 accepted (band: self): The three ordinary-delivery cases and the isolated retired-delivery C5 probe passed.

- 2026-12-13 — R2 committed code and its report, but the worker turn ended without an accepted result and the follow-up message did not start it. The replacement reuses its committed work.

- 2026-12-13 — The guarded replacement was refused by the machine service, so R2 was dispatched from the reviewed patch to a fresh worktree.

- 2026-12-13 — R2 accepted (band: self): All 22 CLI, project memory and assistant rendering checks passed. The recovered code matches the reviewed repair.

- 2026-12-13 — The second independent verification passed the repaired behavior and retry tests. A final guide audit updated 14 source references shifted by R3 and R4 before final verification.

- 2026-12-13 — Final verification passed on e350e3ac2. Its full run exposed two late Firefox fixture failures without the same baseline error; follow REMEDIATION-3.md.

- 2026-12-13 — R7 accepted (band: self): The static Agents geometry fixture passed three repetitions in Chromium and Firefox.
- 2026-12-13 — Choice: R7, Agents measurements, hold later responses during the existing geometry assertions.

- 2026-12-14 — R6 accepted (band: self): The reopened-thread and older-message archive cases passed independently in both Chromium and Firefox.
- 2026-12-14 — Choice: R6, Archive fixtures, preserve compact pagination while fetching an unconditional thread snapshot.

- 2026-12-14 — Verification on d7cfd17a passed the archive repair and found an Agents fixture startup deadlock. The second repair measures rendered geometry without holding polling.

- 2026-12-14 — R8 accepted (band: self): The exact patch passed eight repeated cases across both engines and the full-file Firefox preview passed the affected case.
