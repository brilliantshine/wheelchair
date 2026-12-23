---
slug: thread-11075c7c41de
status: verifying
created: 2026-12-23
---

# Fix native project-lead tools

**Idea:** `IDEA.md`

## Open Questions

None.

## Watch List

None.

## Decision Log

| # | Decision | Rationale | Source |
|---|---|---|---|
| 1 | Use Thorough mode and cover all three reported gaps. | The user selected Thorough and confirmed the scope. | user |
| 2 | Bound project-lead detail reads before transport and return continuation information. | Increasing the response cap alone leaves transcript fan-out and oversized individual entries. | defaulted |
| 3 | Add a narrow native escalation surface over the existing machine and hub card path. | Those layers already know which project chat and turn are authorized. | defaulted |
| 4 | Verify the six existing native actions with the actual discovery and dispatch path. | The parity commit is present on main, and its fixture passes. The affected running session's tool list remains unverified. | defaulted |
| 5 | Use a bounded native thread overview with explicit omissions and a link to the full thread. | The project-lead CLI promises full card and queue details. The native overview can remain useful when a transcript cannot be safely decoded within its budget. | review-round-1 |
| 6 | Include the supported update or restart steps when version evidence shows the running tool list is stale. | Fresh discovery and the affected session's tool list can differ. | review-round-1 |

| 7 | Use existing bounded, already-reconciled chat projections for optional recent history. | The native overview is useful without new transcript parsing or cache infrastructure. | review-round-2 |

## Spec

```mermaid
flowchart TD
  A[Native project-lead tool call] --> B{Which action?}
  B -->|Read a thread| C[Check project access and return a bounded overview]
  C --> D{Safe recent chat available?}
  D -->|Yes| E[Include eligible recent messages]
  D -->|No| F[Mark history as partial or unavailable]
  B -->|Raise or close a card| G[Check project chat and follow-update permissions]
  G --> H[Return the card delivery outcome]
  B -->|Board, ideas, stubs or memory| I[Use the existing scoped project action]
```

### Busy thread detail reads

- Make the native project-lead `thread` call return a compact overview through the authenticated project-lead route. Preserve useful small-thread detail and eligible pre-import messages. The existing CLI `thread <id>` and assistant reads retain their current response contracts. Use a machine-selected native variant or a separate authenticated read operation so ordinary callers do not opt into the compact response implicitly.
- Always prioritize the authorized thread identity and status, current waiting card identifiers and summaries, lead status, and verified unopened-stub context and attachment references within the response budget. Use an explicit summary projection. Bound the number and size of card, queue, peer, imported-history and attachment fields and mark omissions or clipping. Include a link to the full authorized thread for remaining detail. Return a well-formed serialized UTF-8 response below the existing 512 KiB native cap, with clipping at character boundaries.
- Include up to 30 recent eligible chat items from an existing bounded, already-parsed public chat projection when it is available and its thread identity, visibility and freshness can be established within the request budget. Preserve existing sent-message reconciliation and allowed attachment references. Reuse existing cache and projection behavior. If obtaining or validating the projection would require full chat collection, a cold transcript or sent-spill read, or unbounded fan-out, skip recent history and return the overview. Do not add parser checkpoints, transcript indexes, or a parallel cache for this feature.
- Mark when recent history is partial or unavailable. A fresh read can include eligible details once an existing safe projection is available. The thread page link shows history available in that page, which can exclude pre-import transcript rows; do not present it as a complete copy of omitted history. The existing CLI remains the full project-lead read where it is supported. Apply project scope and sanitization on every call, including for cached data.

### Escalation in project chat

- Expose only question, needs, resolve and retract from the native project-lead role's escalation surface. Reuse existing card validation, delivery identity, and machine/hub project-lead card admission. Reject other card types locally and keep thread and follow-submit identity machine-derived. Resolve and retract use the existing eligible-card rules and target only the project lead's own chat. A confirmed close returns the target card ID and the resolved or retracted outcome. A queued or unconfirmed delivery returns its actual state without claiming that the card closed. If a repeated delivery is acknowledged only as a duplicate, return an explicit already-recorded delivery state with the requested target ID and delivery ID. Report a confirmed close outcome only when the stored or returned result proves it.
- A delegated follow update can post a question or needs that is visible in project chat although its plain response stays hidden. A later authorized turn can close the card. Read-only follow updates, quiet scheduled turns and stale or out-of-scope identities retain their existing denials. Provider transport changes outside the native path are out of scope.

### Existing project actions

- Verify native discovery for save-idea, board-move, board-group, edit-stub, memory-save and memory-correct and confirm each forwards through its current scoped dispatch. Extend the existing native parity fixture for missing dispatch coverage and reuse the project-lead parity fixtures for application behavior. Keep placement, stub preconditions, and memory write proof checks in their current owners.
- Compare the machine service revision and a fresh native project-lead tools listing with the affected session's tool list where safely observable. Record the builds and results, including checks unavailable in the current environment. If a fresh connection exposes and routes all six actions, keep the existing implementation. When evidence identifies a stale session or machine service, the handoff names it and gives the exact supported app restart or update steps in order, followed by how to check the tool list again. If the affected running session cannot be inspected, state that limit and give the same check and conditional recovery steps. Keep state-changing checks in isolated fixtures. Existing user sessions and services are restarted only with authorization.

### Validation

- `node --test machine/test/native-runner.test.js machine/test/project-lead-delegation.test.js`
- `npm --prefix viewer test -- test/app-project-lead-parity.test.js test/app-project-delegation.test.js test/project-lead.test.js`
- Extend the existing project-lead fixtures for bounded overview and denied-card coverage. Cover a response with large Unicode fields, many historical sessions, crowded waiting cards and queues, and an unavailable or stale projection. Assert the actual serialized byte limit, useful waiting IDs and omission markers, compatible ordinary CLI fields, existing eligibility of pre-import messages when the source includes them, and a confirmed close, duplicate delivery and pending close response. Follow the repo's test picker for touched paths. Update the project-lead tool contract and the matching guide entry and index if the user-facing instructions change.

## Accepted Risks

| # | Risk | Reason | Round |
|---|---|---|---|
| 1 | A native `thread` overview waits for the calling project lead's own thread lock during admission, so if another operation holds that lock for more than ten seconds the call misses the transport deadline. | Rare path: it needs the caller's own thread lock to be held for over ten seconds while that same lead is mid tool call. The verifier produced it by holding the lock by hand. Every native project-lead action had the same admission wait before this change. | verification-3 |
| 2 | Plan-slug discovery inside `listThreads` (`viewer/app/routes.js:1191`) runs before the overview's budgeted status lookup, so a hung discovery delays the overview past the ten-second deadline. | Rare path: `discoverSlug` (`viewer/app/views.js:134-140`) returns early for remote threads and otherwise runs only local fs and git on the hub's own worktree for a thread with no slug yet. A stall of over ten seconds needs a hung local git or filesystem. The verifier produced it with a stub that never settles. | verification-4 |
| 3 | The overview decompresses and parses a chosen cache entry synchronously, outside the history timer. | Rare path: reaching the ten-second deadline would need a latest compact page of real chat that inflates to gigabytes. The verifier's crafted 42.6 MB body took 141 ms, and the hub had already built that same body in memory to serve the page. | verification-5 |

## Check Once Built

| # | What to check | Round |
|---|---|---|
| 1 | With cold or stalled history, the native overview returns current waiting card IDs and a missing-history marker before the ten-second transport deadline. On a fresh call after an eligible existing projection becomes available, the overview includes its recent messages. | review-round-2 |

## Review Rounds


### Round 1 — 2026-12-23

**Lanes:** intent (Claude Opus 5.5), mechanics (GPT-6.2 Sol). Cross-family: yes.

**Input:** `71d076cd6422526f3aafc5888cd54307b2b67372`.
**Outcome:** unclean

**Changed since Round 0:** Initial whole-Spec review.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | Running tool discovery can be stale without a recovery path. | upheld | Deliver a targeted update or restart check with steps and version evidence. |
| Intent | minor | Separate card and queue cursor contracts add scope and may break the CLI promise. | upheld | Bound the native overview independently and preserve the existing CLI read. |
| Mechanics | blocking | A new import cutoff would remove eligible project-lead history. | upheld | Preserve the current project-lead eligibility. |
| Mechanics | blocking | Partial parsing can lose turn visibility, sent reconciliation or attachments. | upheld | Require complete parsed sources or valid checkpoints and preserve reconciliation. |
| Mechanics | major | Cold transcript and sent-spill reads can exceed the native deadline. | upheld | Set source, byte and deadline limits before cold reads and return the overview on partial history. |
| Mechanics | major | A page cursor can skip timed-out source ranges. | upheld | Use a fresh overview retry and link to full history. |
| Mechanics | minor | Summary histories and waiting fields can consume the response budget. | upheld | Use an explicit bounded projection and prioritize current waiting details. |
| Mechanics | minor | Card acknowledgments can omit the close outcome and target. | upheld | Preserve target-specific confirmation and distinguish pending delivery. |

### Round 2 — 2026-12-23

**Lanes:** intent (Claude Opus 5.5), mechanics (GPT-6.2 Sol). Cross-family: yes.

**Input:** `5af31d92d3e1200a8e7f52f6b80049c494302c37`.
**Outcome:** clean

**Changed since Round 1:** Bounded native overview preserves the CLI contract and existing visibility. Added partial-history recovery, close acknowledgments, and a stale-tool recovery handoff.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | Optional recent chat could introduce new parser checkpoints and caches. | upheld | Use only existing proven projections and mark unavailable history. |
| Intent | minor | Validation still calls for native pagination. | upheld | Specify overview, omission and CLI compatibility checks. |
| Intent | minor | Decision Log rows were split from the table. | upheld | Remove the blank line. |
| Mechanics | minor | The thread page can omit pre-import transcript rows. | upheld | State the link's limit and preserve the existing CLI option. |
| Mechanics | minor | Duplicate card delivery leaves closure acknowledgment ambiguous. | upheld | Return an explicit duplicate state and require proof for confirmed closure. |
| Mechanics | minor | Busy-thread checks no longer named the cases that exercise the byte limit. | upheld | Restore those cases as overview checks. |
| Mechanics | minor | Check once built: cold history must not hide waiting card IDs or consume the native deadline. | check-once-built | Added scenario 1. |

## Prior Work

- Native discovery declarations for save-idea, board-move, board-group, edit-stub, memory-save and memory-correct: `pre-existing` (`machine/lib/native/special.js:60-82`, parity commit `78e4ad997` on main). T2 extends only their dispatch test coverage.
- Machine and hub project-lead card admission for question, needs, resolve and retract, including delegated follow-update stamping: `pre-existing` (`machine/service.js:8597`, `viewer/app/cards.js:292`). T2 adds only the native tool over it.

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Hub `thread-overview` action: bounded overview with cached-only recent history (Check Once Built 1) | `viewer/app/project-lead-overview.js` (new), `viewer/app/project-lead-actions.js`, `viewer/app/assistant-actions.js` (helper extraction), `viewer/app/chat-cache.js` (export), `viewer/test/project-lead.test.js`, `viewer/test/app-project-lead-parity.test.js`, `viewer/test/app-project-delegation.test.js` | top (guarded build launch) claude-opus-5-5 | wc-11075c7c41de-worker | `npm --prefix viewer test -- test/app-project-lead-parity.test.js test/app-project-delegation.test.js test/project-lead.test.js`; picker commands | done |
| T2 | Native project-lead `wheelchair_card` escalation tool, `thread` → `thread-overview` routing, six-action dispatch parity | `machine/lib/native/special.js`, `machine/lib/native/tools.js`, `machine/test/native-runner.test.js`, `machine/test/project-lead-delegation.test.js`, `viewer/test/app-native-special.test.js` | top (guarded build launch) claude-opus-5-5 | wc-11075c7c41de-worker-2 | `node --test machine/test/native-runner.test.js machine/test/project-lead-delegation.test.js`; `npm --prefix viewer test -- test/app-native-special.test.js`; picker commands | done |
| T1b | Overview reads the thread page's compact latest cache entries (gzip and identity) by exact key before the plain keys; `history.source`; Check Once Built 1 re-proven through the real page chat route | `viewer/app/project-lead-overview.js`, `viewer/app/chat-cache.js` (key helper), `viewer/test/app-project-lead-parity.test.js` | top (guarded build launch) claude-opus-5-5 | wc-11075c7c41de-worker-3 | `npm --prefix viewer test -- test/app-project-lead-parity.test.js test/app-project-delegation.test.js test/project-lead.test.js test/app-chat.test.js` | done |
| T3 | Project-lead contract and guide text for the native overview and card tool; fix three shifted Source: references (same-line edits only) | `protocol/app/project-lead.md`, `docs/guide/assistant-and-project-lead.md`, `docs/guide/projects-and-tools.md` | top (guarded build launch) claude-opus-5-5 | wc-11075c7c41de-worker-4 | line counts unchanged; each cited line checked | done |
| R1a | Remediation 1 gaps 1, 2, 7: overview status lookup bounded inside listThreads, no action fence for thread-overview, in-memory-only cache validation, test hygiene | `viewer/app/project-lead-overview.js`, `viewer/app/project-lead-actions.js`, `viewer/app/routes.js` (listThreads option), `viewer/test/app-project-lead-parity.test.js` | top (guarded build launch) claude-opus-5-5 | wc-11075c7c41de-worker-5 | `npm --prefix viewer test -- test/app-project-lead-parity.test.js test/app-project-delegation.test.js test/project-lead.test.js test/app-chat.test.js` | done |
| R1b | Remediation 1 gap 3: unconfirmed project-lead card delivery on 5xx/timeout instead of a generic error | `machine/lib/native/tools.js`, `machine/test/project-lead-delegation.test.js` | top (guarded build launch) claude-opus-5-5 | wc-11075c7c41de-worker-6 | `node --test machine/test/native-runner.test.js machine/test/project-lead-delegation.test.js` | done |
| R1c | Remediation 1 gaps 4, 6: guide wording about the thread page and guide index | `docs/guide/assistant-and-project-lead.md`, `docs/guide/README.md` | top (guarded build launch) claude-opus-5-5 | wc-11075c7c41de-worker-7 | line counts unchanged | done |
| R2a | Remediation 2 gaps 1, 2: first valid cache entry wins; bounded peer_log with omission marker | `viewer/app/project-lead-overview.js`, `viewer/test/app-project-lead-parity.test.js` | top (guarded build launch) claude | wc-11075c7c41de-worker-8 | `npm --prefix viewer test -- test/app-project-lead-parity.test.js test/app-project-delegation.test.js test/project-lead.test.js test/app-chat.test.js` | done |
| R3a | Remediation 3 gap 2: cached history from a thread with a live lead is marked partial as-of the hub's last transcript read | `viewer/app/project-lead-overview.js`, `viewer/test/app-project-lead-parity.test.js`, `protocol/app/project-lead.md`, `docs/guide/assistant-and-project-lead.md` | top (guarded build launch) claude | wc-11075c7c41de-worker-9 | `npm --prefix viewer test -- test/app-project-lead-parity.test.js test/app-project-delegation.test.js test/project-lead.test.js test/app-chat.test.js` | done |
| R4a | Remediation 4 gap 2: cache proof reuses the request's polling rows for the delegation lookup (no hub-wide rescan) | `viewer/app/routes.js`, `viewer/app/project-delegation.js`, `viewer/app/chat-cache.js`, `viewer/app/project-lead-overview.js`, `viewer/test/app-project-lead-parity.test.js`, `viewer/test/app-project-delegation.test.js` | top (guarded build launch) claude | wc-11075c7c41de-worker-10 | `npm --prefix viewer test -- test/app-project-lead-parity.test.js test/app-project-delegation.test.js test/project-lead.test.js test/app-chat.test.js` | done |
| R5a | Remediation 5 gap 1: `as_of` uses only the time of the last proved transcript read | `viewer/app/chat.js`, `viewer/app/project-lead-overview.js`, `viewer/test/app-project-lead-parity.test.js`, `viewer/test/app-chat.test.js` | top (guarded build launch) claude | wc-11075c7c41de-worker-11 | `npm --prefix viewer test -- test/app-project-lead-parity.test.js test/app-project-delegation.test.js test/project-lead.test.js test/app-chat.test.js` | done |
Check Once Built row 1 is task-owned by T1 (test 3 in its brief). The live tool-list comparison and recovery handoff are sub-lead-owned, recorded in `COMPLETION.md`.

## Log

- 2026-12-23 — Build started from approved revision d1d4afc43; repo law `CONTRIBUTING.md` read at merge-base 3fffafc33 (origin/main, includes parity commit 78e4ad997).
- 2026-12-23 — Decomposed into T1 (hub), T2 (machine/native), T3 (docs, after T1 and T2). T1 and T2 have disjoint boundaries and run in parallel.
- 2026-12-23 — Guarded build launches refuse `wc.js session start --tier`; workers started through the build worker tool, which pins tier top. T1 and T2 dispatched on claude (claude-opus-5-5).
- 2026-12-23 — T1 brief amended at the lead's request: the overview looks up the thread page's compact latest cache keys (gzip and identity) by exact key before the plain keys, records `history.source`, and test 3 populates the cache through the real page chat route.
- 2026-12-23 — At the lead's request the sub-lead took the one-line machine/service.js read-only follow-update allowlist edit for `thread-overview` (6e1ce311d). T2 brief amended: service.js leaves T2's boundary, and the thread-overview relay test (T2 test 7) is sub-lead-owned, added in machine/test/project-lead-delegation.test.js after T2 merges.
- 2026-12-23 — T1 accepted (band: bigger-scout; no bigger-changes scout tool available in this session, so the sub-lead read the whole diff itself): brief validation re-run by sub-lead on 511a93674, 208/208 pass. Merged as d56fa9ca5. Its tests all sit in app-project-lead-parity.test.js (whole-file write limit). The whole viewer-node suite and browser suite were not run by the worker; left to integration and full run.
- 2026-12-23 — T1 finished before the compact-key amendment reached it and implemented the plain-key lookup only; the amendment becomes follow-up task T1b.
- 2026-12-23 — Choice: T1, project-lead-overview.js: title clipped to 1000 code points and last_status to 500.
- 2026-12-23 — Choice: T1, project-lead-overview.js: queued keeps the first 10 entries (next to be delivered).
- 2026-12-23 — Choice: T1, project-lead-overview.js: card title is question, then title, then the first non-blank line of text, label or summary, else null.
- 2026-12-23 — Choice: T1, project-lead-overview.js: recent items projected to type, at, session, by, text, visible_text (clipped to 4000) and attachments; other cached fields dropped.
- 2026-12-23 — Choice: T1, project-lead-overview.js: recent is always present (empty when unavailable); omitted.recent counts only byte-guard drops.
- 2026-12-23 — Choice: T1, project-lead-overview.js: a status lookup that times out or throws falls back to the summary's last_status.
- 2026-12-23 — Choice: T1, project-lead-overview.js: a missing thread argument gives 400 'thread is required'.
- 2026-12-23 — Choice: T1, project-lead-overview.js: the cache entry is read with entries.get so LRU order is not changed.
- 2026-12-23 — Choice: T1, project-lead-actions.js: test budgets injected through dispatch deps as deps.overview; runAction gained an optional deps parameter.
- 2026-12-23 — Choice: T1, app-project-lead-parity.test.js: all ten tests placed in this file; test 4's stale entry is made by restoring the pre-write entry after invalidation.
- 2026-12-23 — T2 accepted (band: bigger-scout; no scout tool in this session, so the sub-lead read the whole diff itself). Merged 5f571cd1e as 71016b36d. The sub-lead removed the todo marker on the read-only thread-overview relay test (9c5d1080f) and confirmed that the test fails with the service.js allowlist line reverted. `node --test machine/test/native-runner.test.js machine/test/project-lead-delegation.test.js` passes 114/114 on the integrated branch; the worker's 3 bubblewrap failures were sandbox-only. With the lead's approval, T2's new tests went in project-lead-delegation.test.js and the native-runner parity fixture is unchanged.
- 2026-12-23 — Choice: T2, tools.js: project-lead card validation calls validate(kind, payload) with no role, matching the card.js CLI.
- 2026-12-23 — Choice: T2, tools.js: the local kind guard runs before the generic schema check, so its error names the allowed kinds.
- 2026-12-23 — Choice: T2, tools.js: a duplicate answer is checked before a spooled one; a question or needs answer without an id or proof returns unconfirmed with card null and its delivery_id.
- 2026-12-23 — Choice: T2, project-lead-delegation.test.js: the "refused where thread is refused" relay case uses a project-lead helper session.
- 2026-12-23 — T1b accepted (band: scout; no scout tool in this session, so the sub-lead read the diff itself): brief validation re-run by the sub-lead on 62949daa2, 312/312 pass; the test diff touches only the thread-overview section. Merged as 58065c7d5. Recent chat is filled only when a thread page read (or another compact-latest or plain chat read) of this thread has completed since the last thread change without pending sends, and its cache entry is still valid within the 3 s budget.
- 2026-12-23 — Choice: T1b, project-lead-overview.js: when the byte guard turns history partial it keeps `source`.
- 2026-12-23 — Choice: T1b, project-lead-overview.js: the stored bytes must be a non-empty Uint8Array; a gunzip or JSON failure gives stale.
- 2026-12-23 — Choice: T1b, app-project-lead-parity.test.js: the stalled transcript route holds requests until release, so test 3 can finish the in-flight page request; added test 15 for the compact partial rule.
- 2026-12-23 — T3 first launch (attempt nplt-T3-a1) got a terminal hub refusal with no reason, after machine-forward timeouts; it was relaunched as attempt nplt-T3-a2 on worker-4. Source: remaps computed by a difflib line map from merge-base 3fffafc33 (assistant-actions.js 163→176, 193-196→206-209; project-lead-actions.js 589→590), and the brief keeps all edits on existing lines so no other citations move.
- 2026-12-23 — T3 accepted (band: scout; no scout tool in this session, so the sub-lead read the word diff itself; it confirmed every changed citation against the merged tree). Merged 874a38a10 as cfd78822b. The worker's line numbers differ from the brief's: the card sentence went on project-lead.md:109 (110 is blank), so the guide cites :107-109, and two older guide citations of the blank :110 now point to :111 (the attribution and security-card rule they describe).
- 2026-12-23 — Choice: T3, assistant-and-project-lead.md / projects-and-tools.md: corrected two older `project-lead.md:110` citations to `:111`, approved by the lead.
- 2026-12-23 — Sub-lead added the `viewer/AGENTS.md` router row for the new `viewer/app/project-lead-overview.js` (repo law: keep routers true), a one-line docs edit found while writing COMPLETION.md.
- 2026-12-23 — Verification attempt 1: round dee98517 opened with 1 slot (all builders claude, review_families both). GPT verifier attempts nplt-verifier-1 and -1b got terminal hub refusals while the hub-to-machine status check was slow; once the lead confirmed authenticated status answered in about 1.3–1.4 s, attempt nplt-verifier-1c started wc-11075c7c41de-verifier.
- 2026-12-23 — Verification attempt 1 FAIL with 7 gaps (REMEDIATION-1.md); none judged a rare path. Gap 5 (recovery runbook order) is fixed by the sub-lead in COMPLETION.md; R1a, R1b and R1c take the rest.
- 2026-12-23 — R1c accepted (band: scout; sub-lead read the 6-line word diff itself). Merged 67e20c19a as 9c160b3df. Line counts unchanged. Choices: none reported, none visible in the diff.
- 2026-12-23 — R1b accepted (band: scout; the sub-lead read the diff itself). The sub-lead re-ran `node --test machine/test/native-runner.test.js machine/test/project-lead-delegation.test.js` on 1334ba3e6: 117/117 pass on the host. Merged as 31434e319.
- 2026-12-23 — Choice: R1b, tools.js projectLeadCardDelivery: any relay error, a plain connection refusal included, is reported as unconfirmed unless the session signal aborted.
- 2026-12-23 — Choice: R1b, tools.js: the old dispatch is split into a front `dispatch` and an unchanged `relay`.
- 2026-12-23 — Choice: R1b, tools.js: a refusal status with a non-JSON body gives unconfirmed for project-lead cards.
- 2026-12-23 — Choice: R1b, project-lead-delegation.test.js: the unreachable-hub step is appended to the existing delegated test, closing the fake hub.
- 2026-12-23 — R1a accepted (band: scout; the sub-lead read the diff and the decoded patch itself). The worker's whole-file write limit blocked the routes.js and test-file commits. At the lead's direction, worker-5 sent a gzip/base64 patch against 67a37fcbe; the sub-lead decoded and inspected it (2 files only), merged worker commits 25d366cee as 8551a0f2f, ran `git apply --check` (clean), applied it, matched both sha256 values the worker gave, and committed 13a8fa4a9 (routes.js) and cba2919bd (tests). `npm --prefix viewer test -- test/app-project-lead-parity.test.js test/app-project-delegation.test.js test/project-lead.test.js test/app-chat.test.js` on cba2919bd: 315/315 pass.
- 2026-12-23 — Choice: R1a, project-lead-overview.js: the list and row status lookups share one status deadline.
- 2026-12-23 — Choice: R1a, project-lead-overview.js: raceStatus takes an explicit fallback (null for the list, summary.last_status for the row).
- 2026-12-23 — Choice: R1a, project-lead-overview.js: an expired entry or a snapshot mismatch reports stale.
- 2026-12-23 — Choice: R1a, chat-cache.js: the validateCachedEntry export is replaced by isDynamicProofCurrent (nothing else imported it).
- 2026-12-23 — Choice: R1a, app-project-lead-parity.test.js: test 16 uses a 1000 ms status budget with a 2500 ms bound; test 17 also proves the fence is held by a queued fenced `threads` action.
- 2026-12-23 — Remediation 1 complete (7/7 gaps). Verification attempt 2: round 3b2c04aa opened, verifier wc-11075c7c41de-verifier-2 (gpt) checks df90d324e with picker base e9cc90055.
- 2026-12-23 — Verification attempt 2 FAIL with 4 gaps (REMEDIATION-2.md); none judged a rare path. The sub-lead fixed gap 3 (native tool description, bae7b89d1 and test assertion cc6ce4adc, machine focused 117/117) and gap 4 plus stale COMPLETION notes (2ce56401d). R2a takes gaps 1 and 2. This is the first fix attempt for each of these gaps.
- 2026-12-23 — R2a dispatched to wc-11075c7c41de-worker-8 (attempt nplt-R2a-a2; the first attempt nplt-R2a-a1 was refused by the hub with no reason, retried once).
- 2026-12-23 — R2a accepted (band: scout; no scout tool was available, so the sub-lead read the 72-line diff itself under the no-scout fallback). Code 8a4622c9e and report bb77e37d4 merged as dc22c6c14. The test file was too large for the worker's write tool, so the worker sent a patch; the sub-lead read all 121 appended lines, `git apply --check` was clean, the resulting sha256 b2a65607…8007 matched, and it was committed as dae7e58e2. Validation: 320/320. The guide Source line was updated to `project-lead-overview.js:100-157` (73b9f4e8e).
- 2026-12-23 — Choice: R2a, overview cachedHistory: an entry with no bodyBytes or deps is skipped and does not count as existing, so it still yields not-loaded.
- 2026-12-23 — Choice: R2a, overview cachedHistory: after a timed-out proof, later entries are still tried with whatever budget remains (possibly 0 ms).
- 2026-12-23 — Choice: R2a, overview byte guard: when every peer entry is dropped, peer_log stays as an empty array, with the count in omitted.peer_log.
- 2026-12-23 — Choice: R2a, overview response: peer_log sits after queued and before context.
- 2026-12-23 — Choice: R2a, parity test 23: lowers the exported LIMITS.responseBytes and restores it, instead of building a 450 KB fixture.
- 2026-12-23 — Remediation 2 complete (4/4 gaps). Verification attempt 3: round f23c1f33 opened; verifier wc-11075c7c41de-verifier-3 (gpt) checks 25e203a75 with picker base df90d324e.
- 2026-12-23 — Verification attempt 3 FAIL with 2 gaps (REMEDIATION-3.md). Gap 1 (admission waits on the caller's own thread lock) was judged a rare path and recorded in Accepted Risks #1. Gap 2 (cached history labelled complete while a live transcript may have advanced) goes to R3a. This is the first fix attempt for it.
- 2026-12-23 — R3a dispatched to wc-11075c7c41de-worker-9 (attempt nplt-R3a-a1).
- 2026-12-23 — R3a accepted (band: scout; the sub-lead read the 19-line diff itself, since no scout tool was available). Code and docs c55cd4bd3 merged as bfa0846c5. The test patch was read in full and its sha256 66e52049…0ce4 matched; committed as 490e86f8a. Validation: 324/324.
- 2026-12-23 — Choice: R3a, overview: a lead counts as live unless `live === false && ended_at`, the exact complement of chat.js's `ended` (the brief named that rule as the reference).
- 2026-12-23 — Choice: R3a, overview: for a live lead the as-of mark replaces the compact truncation mark; both are `partial`.
- 2026-12-23 — Choice: R3a, parity test 26: the missing store entry case deletes the entry only after the real proof passes.
- 2026-12-23 — Choice: R3a, parity test 24: an injected `hub.now` clock shows that `as_of` is the entry's lastRead, not the call time.
- 2026-12-23 — Choice: R3a, docs/guide/README.md left unchanged: the index note already names the quick thread read.
- 2026-12-23 — Remediation 3 complete (1/1 gap; 1 rare path accepted). Verification attempt 4: round ff307648 opened; verifier wc-11075c7c41de-verifier-4 (gpt, attempt nplt-verifier-4c) checks 82d4cf7f6 with picker base 25e203a75. The hub refused attempts 4a and 4b while the attempt 3 verifier was still live; it was stopped and 4c started.
- 2026-12-23 — Verification attempt 4 FAIL with 2 gaps. Gap 1 (slug discovery can delay the overview) was judged a rare path and recorded in Accepted Risks #2. Gap 2 (the reused cache proof's delegation lookup enumerates every thread's polling record) went to the lead with asks: the sub-lead recommends it is not a gap. The attempt's outcome waits for the answer.
- 2026-12-23 — Lead decided attempt 4 gap 2 is must-fix (Spec excludes unbounded fan-out in history validation); gap 1 stays an accepted rare path. Attempt 4 FAIL; R4a added (REMEDIATION-4.md).
- 2026-12-23 — R4a dispatched to wc-11075c7c41de-worker-10 (attempt nplt-R4a-a1).
- 2026-12-23 — R4a accepted (band: scout; the sub-lead read the diff and all four patches itself, since no scout tool was available). Committed parts 210ecabc6 merged as 6ee6d8446. The patches for routes.js, chat-cache.js and the two test files were applied with matching sha256 values. Validation: 328/328. Guide Source lines were remapped with difflib.
- 2026-12-23 — Choice: R4a, project-delegation.js: `Array.isArray(threads)` decides whether the given rows are used; any other value falls back to the existing scan.
- 2026-12-23 — Choice: R4a, project-delegation.js: the existing `hub.pollingThreads ?` test still decides whether candidates are re-read (keeps allThreads-only hubs unchanged).
- 2026-12-23 — Choice: R4a, parity test 30: the other project's lead and the plain threads are saved after the delegation, so they sort ahead of the match and their re-reads are counted.
- 2026-12-23 — Choice: R4a, parity tests: polling-file reads are counted by wrapping `hub.state._pollingFile`.
- 2026-12-23 — Choice: R4a, chat-cache.js sent as a patch rather than retyped whole.
- 2026-12-23 — Remediation 4 complete (1/1 gap; 1 rare path accepted). Verification attempt 5: round 70c61da5 opened; verifier wc-11075c7c41de-verifier-5 (gpt) checks 4ea8b81e6 with picker base 82d4cf7f6.
- 2026-12-23 — Verification attempt 5 FAIL with 2 gaps (REMEDIATION-5.md). Gap 2 (decode outside the history timer) was judged a rare path and recorded in Accepted Risks #3. Gap 1 (a failed transcript refresh advances `as_of`) is a defect in the R3a fix, so this is the second fix attempt for that gap; if it survives, it goes to the lead. R5a added.
- 2026-12-23 — R5a dispatched to wc-11075c7c41de-worker-11 (attempt nplt-R5a-a1).
- 2026-12-23 — R5a accepted (band: scout; the sub-lead read the diff and both test patches itself). Code commits merged as 18e7ba918; the two test patches were applied with matching sha256. Validation: 331/331. Guide Source lines were remapped with difflib.
- 2026-12-23 — Choice: R5a, chat.js: a tail reply with `result.end <= current.end` sets provedAt only when the ends are equal (the one proved return).
- 2026-12-23 — Choice: R5a, chat.js: the older-end full reply sets provedAt, since it returns proved after a machine reply.
- 2026-12-23 — Choice: R5a, parity test 33: wraps `hub.call` locally to give a real unchanged reply for the URL-encoded `known=` route, leaving the shared fixture unchanged.
- 2026-12-23 — Choice: R5a, parity fixture: adds a `machine.failing` flag; the call is counted before it throws.
- 2026-12-23 — Choice: R5a, parity test 26: clears provedAt instead of lastRead.
- 2026-12-23 — Remediation 5 complete (1/1 gap; 1 rare path accepted). Verification attempt 6: round 4ce12a60 opened; verifier wc-11075c7c41de-verifier-6 (gpt) checks a63d514b7 with picker base 4ea8b81e6.
- 2026-12-23 — Verification attempt 6 PASS on a63d514b7. The full run on f7a417ddf passed (all suites exit 0) after one rerun for three unrelated machine files that failed under load and passed alone. 3 rare paths accepted in total.
