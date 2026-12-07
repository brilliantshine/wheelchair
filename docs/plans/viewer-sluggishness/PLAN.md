---
slug: viewer-sluggishness
status: verifying
created: 2026-12-06
---

# Fix viewer sluggishness

**Idea** [IDEA.md](IDEA.md)

## Open Questions

None.

## Watch List

None.

## Decision Log

| # | Decision | Rationale | Source |
|---|---|---|---|
| 1 | Use the Thorough plan and fix all three slowdowns together. | Collin chose Thorough and confirmed the scope. | user |
| 2 | Keep finished session briefs available on demand outside the thread record. Drop the duplicate launch prompt. | Keep the Agents screen’s existing access to briefs while taking large strings out of frequently read records. | defaulted |
| 3 | Seed aside work from persisted threads once and maintain it through committed writes. Keep a bounded cache of immutable thread snapshots. | Restarts preserve pending work and idle scans no longer grow with the thread archive. | defaulted |
| 4 | Use conditional chat requests with a validator tied to the full response and cheap dependency checks. | Idle tabs avoid full chat work while clients can still fetch recent updates and ordinary JSON. | defaulted |

## Spec

### 1. Compact session payloads safely

- Keep launch, wait and recovery inputs for live sessions and any retryable or unanswered start. The waiting-start retry selects sessions only when `live === true` and `status === 'waiting'`. Recheck eligibility against the latest saved record under the existing ownership and write serialization. A finish that can still recover is ineligible until its recovery input is no longer needed. Drop a stale `pending_start` from stopped or archived waiting sessions once the existing lifecycle makes that start ineligible for retry.
- Hub copies of the machine’s `pending_initial` duplicate the machine’s launch input. Remove the field for finished, non-recoverable sessions and omit it when copying machine session results into the hub where it has no consumer. Leave the machine service and its own saved input alone.
- Move finished, non-recoverable sessions’ `brief` text into private hub storage outside `threads/`. Keep a compact reference in each thread session and preserve the existing display title, including the fallback derived from a brief. Keep the Agents “Read its brief” action and its authenticated route working with inline and relocated briefs. Keep prompt payloads out of public session/chat projections and out of handoff exports.
- Write the brief durably before committing a thread reference or removing the inline copy. Use the thread’s state ownership and file queue so retries can reuse a saved brief and never replace a newer thread record with an older one. Keep inline text if relocation fails, and allow a later pass or write to retry. Clean up relocated briefs with existing permanent thread deletion, keeping them across archive, handoff freeze, and restart whenever the thread is retained.
- Apply the cleanup on ordinary terminal writes and run one bounded, restart-safe sweep of existing thread files. Sweep archived and eligible legacy records too, keeping live and recoverable records intact. Avoid rewriting files with no eligible payload and preserve metadata, identifiers, timestamps and side effects unrelated to the cleanup. A failed or interrupted individual migration leaves that thread readable and does not prevent the rest from being compacted. Exercise this using isolated fixtures.
- Validate with `node --test viewer/test/app-agents.test.js viewer/test/app-ended.test.js viewer/test/app-session-meta.test.js viewer/test/app-snapshot.test.js`. Cover terminal and waiting/retryable sessions, restart with existing oversized files, exact on-demand brief and title, repeated sweep, and failure before the reference is committed. Include an archived record with `live: false`, `status: 'waiting'`, and stale `pending_start`. Compare thread byte size before and after on a multi-session fixture and verify history is retained.

### 2. Bound aside timer work and thread-cache churn

- On hub initialization, seed pending aside and cancellation IDs from persisted state. Keep membership current through successful thread writes and deletion. The two-second tick reads/pumps only candidate IDs, with the same pending predicate, cancel sweep behavior, failure retry, non-overlap and shutdown handling as before. Include pending cancellations that belong to archived or handed-off threads. Seed without losing writes that occur during startup. Recover correctly when a candidate no longer exists. Preserve the behavior of other scheduled jobs.
- Reuse a detached, immutable snapshot of the exact committed record immediately after a hub write. Publish it only on successful persistence and prevent stale concurrent reads or subsequent caller mutations from replacing or altering it. Preserve external replacement, edits, unlink detection and lock-free snapshot reads. A safe fast path for a known atomic hub write may bypass the settling window for its verified file identity, with the existing conservative freshness behavior for outside writes. Keep cache residency bounded across long lists and startup scans, including when records are large. Avoid rereading, parsing or repeatedly freezing an unchanged committed record on subsequent polls. Admission on a broad scan must preserve hot entries. Existing frequent background scans must avoid cycling through full records for the entire archive once the archive exceeds the cache capacity.
- Validate with `node --test viewer/test/app-snapshot.test.js viewer/test/app-asides.test.js viewer/test/app-hub.test.js`. Instrument isolated fixtures to show zero thread-directory listings and zero unrelated thread-file stats/reads from an idle aside tick across many stored threads, correct retries across writes and restart, and no JSON reread on repeated snapshots of a recent hub write. Cover external mutations with unchanged mtime and size, immutable snapshots, write failure and concurrency. Run steady-state private-secret and queue-retry ticks with an unchanged archive larger than the cache. After startup and warm-up, expect zero full-record reads of those archived threads when none has pending work, bounded cache residency, and reuse of the active thread snapshot.

### 3. Skip full chat work on unchanged polls

- Keep the authenticated `GET /threads/:id/chat` JSON contract for callers without a validator. Give successful responses an ETag tied to the exact public representation, after route-specific stub fields and hub-derived handoff data are accounted for. Honor matching `If-None-Match` with an empty HTTP 304 response before assembling, serializing or hashing the large items/cards payload again. Keep private cache policy, access checks and error status intact. Bound the retained server cache by memory and discard entries when state is deleted or the process restarts.
- Validate the cheap path against current inputs. Include authoritative thread changes, lead transcript generations or stable parsed-result identity including late writes and local fallback, settings, assistant notices, parent PR data, board, local/remote plan and document metadata, handoff data, stub fields and time-dependent projections such as command-start expiry. Continue existing remote-refresh and transcript revalidation work when due. For a dependency that cannot be checked safely, rebuild instead of returning an unproved 304. Use write-driven notice invalidation or another targeted equivalent so an unchanged assistant poll does not itself enumerate the thread archive. Ensure a concurrent refresh cannot publish newer dependency evidence with an older response. Normal conditional polls still check lead transcript freshness through the machine’s existing lightweight conditional read.
- Send the last successfully applied validator from the thread page and the assistant/project-lead popup, keyed by conversation. A 304 keeps the prior data and skips JSON decoding and rendering of unchanged chat, including the thread’s full items/cards signatures. Treat a 304 with matching applied data as a successful refresh. Clear prior load errors and complete local refresh-dependent state such as a command submission or stop. Preserve out-of-order protection, optimistic UI, and clock-driven UI such as the rate-limit banner. Refresh those local displays without recomputing the full chat signature. Refresh package summaries and stages independently, reacting only to changes for the viewed package and its related threads. First loads, changed responses, and ordinary one-shot callers continue to work.
- Validate with `node --test viewer/test/app-chat.test.js viewer/test/app-hub.test.js viewer/test/app-snapshot.test.js viewer/test/assistant.test.js` and `npm --prefix viewer run test:browser -- app-chat-stability.spec.js app-assistant-popup.spec.js`. Show that repeated conditional polls for a large fixture return empty 304 responses without invoking full assembly or full serialization and that the browser skips processing unchanged polls. Exercise transcript-only changes (including a late ended transcript), thread/card writes, changes without a write to the viewed thread, and command expiry. Verify recovery from a load error on 304 and completion of forced refresh after a local action. Exercise idle package polls with unchanged summaries and stages, and again when an unrelated thread advances. Both skip the full chat comparison. Test a rate-limit deadline elapsing during unchanged polls. Verify changed chat, local UI state and package updates render on their existing paths.

```mermaid
flowchart TD
  Poll[Ask whether the open chat has changed] --> Check{Check for new messages, cards, and status}
  Check -->|Nothing changed| Keep[Keep the chat already on screen]
  Check -->|The chat may have changed| Send[Send and show the updated chat]
```

Keep application changes in the viewer. Update its router and API contract where needed, and repair any shifted `Source:` references in `docs/guide/` as required by `CONTRIBUTING.md`. Run the shared name guard with `node --test machine/test/name-guard.test.js`.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1

**Lanes** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family review.

**Changed since the previous round** First review covers the whole Spec.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

| Intent | major | The viewer-only boundary prevents correcting shifted guide references. | upheld | Permit and require the guide reference edits under CONTRIBUTING.md:43. |
| Mechanics | minor | Stopped waiting sessions can still carry the brief in stale pending_start. | upheld | Remove it only after retry eligibility ends. |
| Mechanics | minor | A broad scan can churn a bounded snapshot cache. | upheld | Preserve hot entries and run the background scans with an archive larger than cache capacity. |
| Mechanics | minor | A 304 can strand a load error or pending command refresh. | upheld | Count a matching 304 as a successful refresh and test both states. |
| Mechanics | minor | Unchanged package summaries can still trigger full chat comparison. | upheld | Check that unchanged summaries and stages skip chat rendering. |
| Mechanics | minor | Targeted validation omits the shared name guard. | upheld | Add the command selected by test-support/test-map.json:160–173. |

### Round 2

**Lanes** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family review.

**Changed since the previous round**

- Remove stale stopped-session launch inputs and exercise cache behavior across full background scans.
- Clarify 304 success handling and package polling, with tests for unchanged package data.
- Permit and require guide citation repairs and add the shared name guard command.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

| Intent | — | No findings. | — | — |
| Mechanics | minor | Archived waiting sessions can keep a stale launch input even after becoming non-live. | upheld | Match the waiting retry predicate and test that persisted form. |
| Mechanics | minor | The cache test lacked names and a pass condition for scheduled archive reads. | upheld | Name the private-secret and queue-retry timers and require zero full-record reads of idle archived threads after warm-up. |
| Mechanics | minor | A quiet chat can leave a rate-limit banner visible after expiry. | upheld | Preserve clock-driven updates on a 304 and test deadline behavior without the full signature. |
| Mechanics | minor | An unrelated thread's stage change can trigger a full package chat render. | upheld | Use only package-related data for that render decision and test an unrelated stage change. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Compact finished session payloads and preserve brief access | Session persistence, brief API and session tests | Standard · Gemini gemini-4-hydrogen xhigh | wc-115b92458eb3-worker-6 | Spec 1 Node suites, restart and handoff suites | done |
| T2 | Index pending scheduled work and cache committed snapshots | Thread state and hub scheduling after T1 | Standard · Gemini gemini-4-hydrogen high | wc-115b92458eb3-worker-10 | Spec 2 Node suites | done |
| T3 | Build conditional chat validation and notice indexing | Chat modules, chat and assistant Node suites | Standard · Gemini gemini-4-hydrogen high | wc-115b92458eb3-worker-7 | Chat and assistant Node suites | done |
| T6 | Integrate conditional responses and committed notice updates | Hub, chat route and HTTP fixtures after T2 and T3 | Standard · Gemini gemini-4-hydrogen | wc-115b92458eb3-worker-9 | All Spec 3 Node suites | done |
| T4 | Skip unchanged thread and popup rendering | Browser poll callers and browser specs | Standard · Gemini gemini-4-hydrogen high | wc-115b92458eb3-worker-4 | Spec 3 browser suites | done |
| T5 | Reconcile viewer router and guide source references | Viewer router and guide after code stabilizes | Standard · Gemini gemini-4-hydrogen | wc-115b92458eb3-worker-11 | Compare guide references with final code and run name guard | done |
| R1 | Fix browser chat fixtures that assume upstream JSON | Viewer browser test fixtures | Standard · Gemini gemini-4-hydrogen | wc-115b92458eb3-worker-12 | Approved browser specs and changed fixtures | done |
| R2 | Reuse validated empty transcript identity | Viewer chat transcript/cache and server tests | Standard · Gemini gemini-4-hydrogen | wc-115b92458eb3-worker-13 | Spec 3 Node suites | done |
| R3 | Cite queue text and remap remaining guide anchors | Guide Source lines after R2 | Standard · Gemini gemini-4-hydrogen | wc-115b92458eb3-worker-14 | Source check and name guard | done |
| R4 | Require transcript proof after a failed machine check | Viewer chat and server tests | Standard · Gemini gemini-4-hydrogen | wc-115b92458eb3-worker-15 | Spec 3 Node suites | done |
| R5 | Restore Send now controls after an unchanged refresh | Thread page and browser tests | Standard · Gemini gemini-4-hydrogen | wc-115b92458eb3-worker-16 | Approved browser pair and Send now tests | done |
| R6 | Reconcile source references after R4 and R5 | Guide Source lines | Standard · Gemini gemini-4-hydrogen | wc-115b92458eb3-worker-17 | Source check and name guard | done |
| R7 | Avoid duplicate sent bubble when the transcript arrives first | Thread page and focused browser regression | Standard · Gemini gemini-4-hydrogen | wc-115b92458eb3-worker-18 | Approved browser pair and Send now tests | done |
| R8 | Cite attachment recovery and verify final guide anchors | Guide Source lines after R7 | Standard · Gemini gemini-4-hydrogen | wc-115b92458eb3-worker-19 | Source check and name guard | done |
| R9 | Preserve distinct overlapping Send now occurrences | Thread page and focused browser regression | Standard · Gemini gemini-4-hydrogen | wc-115b92458eb3-worker-20 | Approved browser pair and Send now tests | done |
| R10 | Reconcile overlapping sends by confirmed outcome | Thread page and focused browser regression | Standard · Gemini gemini-4-hydrogen | wc-115b92458eb3-worker-21 | Approved browser pair, focused Send now and real HTTP in both browsers | done |
| R11 | Remap Guide sources after browser reconciliation | Guide Source lines after R10 | Standard · Gemini gemini-4-hydrogen | wc-115b92458eb3-worker-22 | Source check and name guard | done |
| R12 | Keep held-save browser fixture asserting stale JSON | Verification-options Playwright spec only | Standard · Gemini gemini-4-hydrogen | wc-115b92458eb3-worker-23 | Affected spec in Chromium and Firefox, plus chat stability | done |

## Log

- Ready check passed on hearth. The viewer and machine services are reachable and started together from the same checkout. The lead session is ready and Codex preflight passed.

- 2026-12-06 — Merged current origin/main at 43ff7dd6a before integrating workers. Preserve the new live lead restart recovery fields and UI paths.
- 2026-12-06 — T1 initial diff review (bigger-scout) found the existing deletion route bypassing cleanup, a replacement brief could alter the previously committed reference, and brief writes lacked sync ordering. The retry also integrates and tests current main recovery.
- 2026-12-06 — T4 initial diff review (bigger-scout) identified overlapping action refresh ordering, popup full-payload traversal and thread replacement, and explicit package member dependencies. Retry also verifies the integration with main.
- 2026-12-06 — Split the chat engine from its HTTP and persistence wiring. T3 owns disjoint files and can start while compaction is refined. T6 wires the finished engine after both the committed snapshot and notice change interfaces stabilize.
- 2026-12-06 — T1 follow-up passed 108 independent checks. Self review found general hub writes gained sync work and could miss their hook after rename, and reference reuse needed to re-establish durability after a prior fsync failure. Final refinement limits sync to brief storage and explicitly retains live launch inputs.
- 2026-12-06 — T3 engine passed 79 independent Node checks. Self review found retained invalidation metadata and snapshot references outside the byte bound, and a handoff projection could be sampled separately from its validator evidence. Retry addresses those and HTTP weak comparison.
- 2026-12-06 — T2 begins with work and fixtures outside T1 ownership. Its shared state edits begin after T1 acceptance and integration.
- 2026-12-06 — T1 accepted (band: self): Final candidate f204f73e2 passed all 111 independently rerun Spec 1, live-restart, restart-queue and handoff-ops tests. Fixture recorded 145509 → 1773 bytes with history retained.
- 2026-12-06 — Choice: T1, private brief storage: content-addressed text references and a separate fallback title preserve on-demand data and title behavior.
- 2026-12-06 — Choice: T1, durability: sync the brief and its private directory chain before publishing or reusing the reference, retaining inline on isolated failures.
- 2026-12-06 — Choice: T1, session recovery: match pending lead restart by attempt and replacement identity, retain pending starts for live or recoverable sessions, and copy sanitized machine start results.
- 2026-12-06 — Choice: T1, deletion and coverage: wire the create rollback through State.deleteThread and place focused live restart and startup cases with the compaction tests.
- 2026-12-06 — T3 accepted (band: self): Final engine candidate ec8ea51b3 passed all 82 independently rerun chat and assistant Node tests, including bounded proof storage, weak matching, timed and concurrent invalidation, and streaming notice seeding. HTTP wiring remains T6.
- 2026-12-06 — Choice: T3, chat-cache.js: dedicated LRU response cache with a 32 MiB body/proof budget and 256 entries, weak proof identities and active-only invalidation tokens.
- 2026-12-06 — Choice: T3, assistant-notices.js: streaming notice seed preserves concurrently touched IDs and publishes its version after completion.
- 2026-12-06 — Choice: T3, handoff projection: one sampled set of dynamic inputs is used for decoration and proof, with due work retained.
- 2026-12-06 — T6 begins with the chat route and independent HTTP fixtures. T2 retains shared hub and persistence files until acceptance.
- 2026-12-06 — T2 self review found publication sampling after the asynchronous write, stale stat/unlink races, and ongoing per-file version retention. Retry also preserves startup work on a failed compaction and checks the liveness timer against the idle archive.
- 2026-12-06 — T4 accepted (band: self): Final candidate 82ba34ab1 passed all 96 independently rerun Chromium and Firefox chat and popup cases. Checks included both command refresh paths, local clock expiry, relevant package changes, and same-project conversation replacement.
- 2026-12-06 — Choice: T4, thread.js: partial render for package and clock state, monotonic command refresh generations, and targeted command-card DOM replacement preserving focus and scroll.
- 2026-12-06 — Choice: T4, package polling: compare the union of relevant related IDs, including explicit package member links with absent or stale summary ownership.
- 2026-12-06 — Choice: T4, assistant-popup.js: replace the conversation object on thread identity changes, cache newest and notice markers per applied data, and accept only a matching applied validator.
- 2026-12-06 — T2 accepted (band: self): Final candidate 7f3ad3d8a passed 241 independently rerun Spec 2 and auto-merge checks. Oversized archive fixtures measured zero idle directory listings, archive stats, reads or parses, with bounded residency and active snapshot reuse.
- 2026-12-06 — Choice: T2, state.js: 64-entry and 32 MiB cache defaults, hot/cold eviction, verified nanosecond identity from the renamed inode and exact normalized serialized snapshots.
- 2026-12-06 — Choice: T2, state.js: bound concurrent read/scan metadata to live operations; preserve skipped commits and notify after committed unlink even if subsidiary cleanup fails.
- 2026-12-06 — Choice: T2, scheduled work: one write-driven ID index with existing predicate owners, startup interleave protection, absence-scoped pruning and settled-job non-overlap.
- 2026-12-06 — Choice: T2, test fixtures: isolated two auto-merge branch-deletion assertions from independent background merge polling after the cache made it complete sooner.
- 2026-12-06 — T6 accepted (band: bigger-scout): Final server candidate a91e5e315 passed 278 independently rerun Spec 3 Node checks. Empty authenticated 304, exact stub/public fields, cross-thread notices, deletion, and zero large-payload assembly/serialization were covered.
- 2026-12-06 — Choice: T6, server JSON: one privacy replacer for ordinary strings and cached chat bytes; minimal mocks can retain the existing hub.chat fallback.
- 2026-12-06 — Choice: T6, hub lifecycle: share existing transcript and handoff wrappers; seed the notice index in the compaction stream and invalidate it from authoritative writes and deletion.
- 2026-12-06 — Choice: T6, test fixtures: sequence direct state writes and hub restarts in two assistant fixtures to maintain single-writer ownership.
- 2026-12-06 — T5 accepted (band: scout): Final documentation candidate 4aa4c5e7c passed the two independently rerun name-guard checks. Script remapped 157 anchors and five replaced spans were checked directly across the affected guides.
- 2026-12-06 — Verification 1 reported three must-fix gaps on f8c715aa2. See REMEDIATION-1.md. Compaction, archive scheduling and non-empty transcript fast-path probes matched the Spec.
- 2026-12-06 — R2 accepted (band: bigger-scout): e98cac091 passed all 282 independently rerun Spec 3 Node checks. Valid no-gen and file-backed empty receipts reuse their parsed identity, preserving conditional transcript checks, late writes and fresh local fallback.
- 2026-12-06 — Choice: R2, transcript cache: preserve an existing populated entry on a no-gen empty receipt, and verify current store identity after any awaited local fallback.
- 2026-12-06 — R3 accepted (band: scout): 7c771c486 now cites the real queue count and waiting copy at viewer/pages/thread.js:3105–3107 and remaps the affected chat.js references. Name guard passed both independent checks.
- 2026-12-06 — R1 accepted (band: scout): 1cec893b0 and its preceding landed fixture commit passed 96 approved and 308 affected-spec cases, plus 292 supplemental Threads and theme cases, on independent reruns. Intentional conditional test fixtures were preserved.
- 2026-12-06 — Choice: R1, browser fixture helper: fetch upstream JSON without If-None-Match when transforming a test body, then strip the upstream ETag and content-length from the replacement.
- 2026-12-06 — Verification 2 confirmed the first remediation and found two new must-fix gaps on e88be065c in failure-time transcript proof and Send now control refresh. All approved validation commands passed. See REMEDIATION-2.md.
- 2026-12-06 — R4 accepted (band: bigger-scout): 399dc9284 passed all 284 independently rerun Spec 3 Node checks, including healthy, failed and concurrent machine reads with populated and empty transcripts.
- 2026-12-06 — Choice: R4, transcript proof: pass request-local proof separately from the parsed array through cache hits, misses and prefetched samples, preserving the existing item-only API.
- 2026-12-06 — Choice: R4, fallback: keep prior parsed history on failure and decline a conditional validator without verified evidence; preserve the existing ended TTL and require valid fields on an unchanged machine receipt.
- 2026-12-06 — R5 accepted (band: scout): e62cd21d8 passed all 98 independently rerun Chromium and Firefox cases and all six Send now regressions. Failed Send now restores the control after an unchanged 304 without a full chat signature.
- 2026-12-06 — Choice: R5, thread page: reuse the pending-entry builder and reconcile only pending bubbles when the poll has not already rendered, maintaining the queued note, focus and scroll.
- 2026-12-06 — Choice: R5, browser fixture: add the direct failure case to the two-browser chat stability suite and retain the existing optimistic-send coverage.
- 2026-12-06 — R6 accepted (band: scout): 016ffd693 remapped 55 equivalent Source anchors and checked the relocated queue note at viewer/pages/thread.js:3101–3103. Final authored diff was guide-only. Both independently rerun name-guard checks passed.
- 2026-12-06 — Verification 3 confirmed both round 2 fixes. It found a separate successful Send now ordering regression and one attachment recovery citation on 5aa39fb49. All approved validation commands passed, with Spec 2 rerun after a fixture port collision. See REMEDIATION-3.md.
- 2026-12-06 — R7 accepted (band: scout): Final app candidate f4c7d54d5 passed all 100 independently rerun browser cases and six Send now cases. The subsequent fixture-only change 3cecb028d passed both focused browser reruns and preserves the same validator assertions.
- 2026-12-06 — Choice: R7, Send now: register the queued occurrence before submitting and reconcile with already applied human occurrences before showing an optimistic sent bubble.
- 2026-12-06 — Choice: R7, queue matching: use queued timestamp when ID is unavailable before the existing text fallback.
- 2026-12-06 — Choice: R7, popup verification fixture: use sampled payload shapes for deliberately held and synthetic responses, keeping every conditional assertion without repeated upstream fixture requests.
- 2026-12-06 — R8 accepted (band: scout): a7c1a9e07 remapped 51 Source anchors and directly verified the uploaded-draft and queue sources against final code. Both independent name-guard cases passed.
- 2026-12-06 — Choice: R8, guide anchors: include the complete save/load draft helper range and cite rememberSeen directly where a remapped range otherwise began at a closing brace.
- 2026-12-06 — Verification 4 confirmed that an already rendered transcript stays a single bubble. A different overlap on 7cd51b32 coalesced two distinct queued IDs with equal text before either entered the transcript. All approved commands and the attachment citation passed. See REMEDIATION-4.md.
- 2026-12-06 — R9 accepted (band: scout): Independent reruns passed the approved chat and popup pair (100), the focused Send now spec (7), and both real-HTTP ordering probes in Chromium and Firefox (4). Exact IDs remain distinct during overlapping POSTs and both occurrences reconcile in order. Diff check and the Guide source dry run are clean.
- 2026-12-06 — Choice: R9, fixture: placed the overlap regression and route cleanup in the focused Send now spec.

- 2026-12-06 — Verification 5 passed all approved suites and performance probes. A mixed-outcome Send now overlap reproduced in both browsers and passed at the comparison commit. R10 dispatched to reconcile transcript occurrences with confirmed outcomes.

- 2026-12-06 — R11 dispatched after the R10 browser source stabilized at `11dfe894a`. A dry run identified 52 moved Guide anchors.
- 2026-12-06 — R10 accepted (band: bigger-scout): Final 11dfe894a passed 100 browser pair checks, 11 Send now checks and 22 real-HTTP checks across Chromium and Firefox. Independent probes confirmed both mixed reply orders and staggered observed-count behavior, explicit retry and natural delivery. The earlier worker commit failed the staggered probe in both browsers.
- 2026-12-06 — Choice: R10, reconciliation: matched server queue entries through a common identity helper, gated transcript claims on outcomes and only advanced earlier baselines.
- 2026-12-06 — Choice: R10, fixture: kept committed regressions in the focused Send now suite, with a scratch override for Firefox and independent HTTP overlap permutations.
- 2026-12-06 — R11 accepted (band: scout): Independent check found 52 Source remaps across eight Guides. All source endpoints are in range, 51 source spans are identical and the updated queue-pairing range supports the original claim. Waiting, seen and uploaded-draft anchors verified directly. Both name-guard cases passed.

- 2026-12-06 — Independent verification 6 passed `518b49071`. The full run passed eight suites and failed one legacy fixture in Chromium and Firefox. Both cases passed on the comparison commit. R12 dispatched.
- 2026-12-06 — R12 accepted (band: scout): Independent rerun passed 70 cases across Chromium and Firefox, including both held-save cases and dedicated 304 checks. Four opt-in screenshots skipped. The fixture is the only code change since the first full-run candidate. Branch diff check clean.
- 2026-12-06 — Choice: R12, fixture: removed only the validator via a test-local pass-through because the body is not transformed.
- 2026-12-06 — Choice: R12, cleanup: released the held PUT and removed routes in a test-local finally block.
