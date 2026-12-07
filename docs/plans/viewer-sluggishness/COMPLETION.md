---
slug: viewer-sluggishness
date: 2026-12-06
implemented-by: "standard (Gemini gemini-4-hydrogen)"
verified-by:
  - round: 1
    lane: GPT gpt-6.2-sol
    checks: Gemini gemini-4-hydrogen
  - round: 2
    lane: GPT gpt-6.2-sol
    checks: Gemini gemini-4-hydrogen
  - round: 3
    lane: GPT gpt-6.2-sol
    checks: Gemini gemini-4-hydrogen
  - round: 4
    lane: GPT gpt-6.2-sol
    checks: Gemini gemini-4-hydrogen
  - round: 5
    lane: GPT gpt-6.2-sol
    checks: Gemini gemini-4-hydrogen
  - round: 6
    lane: GPT gpt-6.2-sol
    checks: Gemini gemini-4-hydrogen
  - round: 7
    lane: GPT gpt-6.2-sol
    checks: Gemini gemini-4-hydrogen
---

# Completion Report — Fix viewer sluggishness

## Spec coverage

| Spec item | Origin | Implemented at | Validated by |
|---|---|---|---|
| 1. Retain live, waiting and recoverable launch inputs and remove stale stopped starts | this run | `viewer/app/session-briefs.js:60`, `viewer/app/session-briefs.js:74` | Live and inactive waiting, unanswered and matching live-restart fixtures in `app-ended.test.js` and `app-snapshot.test.js` |
| 1. Omit duplicate machine launch prompts from hub copies and public projections | this run | `viewer/app/sessions.js:320`, `viewer/app/sessions.js:271` | Ordinary, unanswered and live-restart receipt tests in `app-ended.test.js` |
| 1. Relocate briefs durably and preserve exact access, titles and history | this run | `viewer/app/session-briefs.js:160`, `viewer/app/state.js:395`, `viewer/app/routes.js:1325` | Brief API, public redaction, handoff, fsync and commit-failure checks |
| 1. Compact eligible terminal and legacy data using thread ownership, and clean up with deletion | this run | `viewer/app/state.js:399`, `viewer/app/state.js:447`, `viewer/app/hub.js:109` | Oversized repeat sweep, startup and rollback fixtures |
| 2. Track aside pump and cancel candidates from persisted startup and committed writes | this run | `viewer/app/thread-work.js:33`, `viewer/app/hub.js:161` | Pending delivery/cancellation after restart, interleaved writes, failure, non-overlap and idle access counts |
| 2. Reuse exact immutable committed snapshots and bound cache residency | this run | `viewer/app/state.js:258`, `viewer/app/state.js:465` | Rename identity, same-mtime/size external edits, transient failures, prepublication CAS, concurrent stale read and hot-record checks |
| 2. Keep scheduled archive work bounded while retaining private secret, queue and liveness behavior | this run | `viewer/app/private-secrets.js:565`, `viewer/app/sessions.js:1838`, `viewer/app/thread-work.js:33` | Oversized steady-state archive probe in `viewer/test/app-hub.test.js:3865` |
| 3. Send exact JSON with a validator and skip full assembly/serialization on a proved match | this run | `viewer/app/routes.js:49`, `viewer/app/routes.js:1156`, `viewer/app/chat-cache.js:357` | Large repeated conditional requests, HTTP JSON parity, private headers and empty 304 probes |
| 3. Revalidate transcript, notices, settings, board, parent, plans/documents, timing and handoff inputs | this run | `viewer/app/chat-cache.js:277`, `viewer/app/chat.js:66`, `viewer/app/hub.js:109` | Direct dependency tests in `app-chat.test.js`, notice indexing in `assistant.test.js` and the authenticated HTTP integration |
| 3. Reuse applied validators and skip idle browser chat processing | this run | `viewer/pages/thread.js:3293`, `viewer/pages/assistant-popup.js:575` | Changed 200, unchanged 304, conversation replacement and popup traversal probes |
| 3. Keep local actions, clock-driven controls and package displays current | this run | `viewer/pages/thread.js:299`, `viewer/pages/thread.js:3126`, `viewer/pages/thread.js:3246` | Both force-refresh outcomes, out-of-order checks, load error recovery, rate-limit expiry and relevant package changes |
| API, router and Guide source anchors | this run | `viewer/AGENTS.md:19`, `viewer/AGENTS.md:52`, `viewer/AGENTS.md:62`, `viewer/app/API.md:19`, `viewer/app/API.md:52`, `viewer/app/API.md:200` | Source mapping inspection, diff check and name guard |

## Deviations from plan

None.

## Routers

The viewer router now names private brief storage, scheduled work indexing, write-driven notice indexing and conditional chat caching. Its state entry describes the bounded committed snapshot cache and the migration/deletion responsibilities.

## Validation evidence

- Session compaction, restart and handoff rollback check. `111 passed, 0 failed`.
- Committed snapshot, aside, hub and auto-merge check. `241 passed, 0 failed`.
- Chat engine and assistant notice check. `82 passed, 0 failed`.
- Thread and assistant popup Playwright suites. `96 passed` across Chromium and Firefox.
- Authenticated server chat integration. `278 passed, 0 failed`. An isolated large-conversation fixture exercised repeated empty 304 responses without calling full assembly or serialization.
- Name guard passed both cases. An independent comparison at `43ff7dd6a` confirmed 157 equal-span Source remaps across 13 guides and valid endpoints for five replaced spans. The latter spans were checked against the corresponding claims in the T5 report.

The isolated session fixture went from 145,509 bytes to 1,773 bytes and preserved history. The idle aside tick performed zero thread-directory listings, stats and reads. In a warmed archive over cache capacity, the private-secret, queue, quiet and liveness sweeps made zero archive full-record reads. The active snapshot was reused. See the individual reports for the fixtures, counts and commands.

The targeted runs used the following commands and returned exit 0.

```bash
node --test viewer/test/app-agents.test.js viewer/test/app-ended.test.js viewer/test/app-session-meta.test.js viewer/test/app-snapshot.test.js viewer/test/app-live-restart.test.js viewer/test/app-restart-queue.test.js viewer/test/app-handoff-ops.test.js
node --test viewer/test/app-snapshot.test.js viewer/test/app-asides.test.js viewer/test/app-hub.test.js viewer/test/app-auto-merge.test.js
node --test viewer/test/app-chat.test.js viewer/test/assistant.test.js
node --test viewer/test/app-chat.test.js viewer/test/app-hub.test.js viewer/test/app-snapshot.test.js viewer/test/assistant.test.js
npm --prefix viewer run test:browser -- app-chat-stability.spec.js app-assistant-popup.spec.js
node --test machine/test/name-guard.test.js machine/test/session-compaction.test.js machine/test/switch-http.test.js
```

The picked machine checks returned `28 passed, 0 failed`. During task acceptance two auto-merge deletion fixtures passed on the comparison commit and failed on the then-current candidate because an independent merge poll completed before the API log assertions. Matching the neighboring fixture's poll stub restored all 21 checks without changing the deletion assertions.

## Known gaps / residual risks

None recorded before independent verification.

## Remediation rounds

### Remediation 1

Independent verification 1 examined `f8c715aa2bdb19ac80a1f3efccb82ee0f2f4fa9e` with comparison and picker base `43ff7dd6a0daf6193ac13072a083ce24caee880d`. The verifier found three must-fix gaps recorded in [REMEDIATION-1.md](REMEDIATION-1.md).

| Independent check | Evidence |
|---|---|
| Compaction and sessions | 59 passed |
| Aside work and snapshots | 222 passed |
| Chat and notices | 278 passed |
| Browser validation | 90 passed and 6 failed. Three popup fixtures failed in each browser when trying to decode an empty 304 |
| Popup comparison baseline | 66 passed. My focused rerun of the same three tests across both browsers also passed all 6 |
| Name guard and picked machine files | 2 and 28 passed |
| Recovery, restart queue and handoff | 61 passed |
| Agents live restart browser scenarios | 32 passed |

The verifier's five-session fixture went from 617,184 to 1,494 bytes and preserved cards, history, titles and exact briefs. A repeat sweep rewrote zero threads. Three isolated aside ticks over 128 archived threads plus private-secret and queue sweeps made zero directory listings, stats or reads. The active snapshot was reused. Three unchanged polls with populated history emitted empty 304s with zero repeat assemblies or serializations and performed the lightweight machine read each time. Adding one lead with valid empty history caused all three polls to rebuild, which R2 addresses.

- R1 repaired the browser fixtures that transform upstream chat JSON. They now fetch JSON without an upstream validator and remove the original ETag and byte length before serving modified data. The existing cases that exercise conditional polling continue to test both bodies and empty 304s. Independent reruns passed all 96 cases in the approved pair, all 308 across the other affected fixtures and all 292 supplemental Threads and theme cases.
- R2 gave confirmed empty machine transcripts a reusable identity, retained local and late writes, and guarded concurrent local fallback. The 1,000-item mixed-history case showed three subsequent 304s with zero full assemblies or serializations. All 282 independently rerun Spec 3 Node checks passed.
- R3 corrected the Guide reference to the queue count and waiting copy at `viewer/pages/thread.js:3105-3107` and checked the anchors moved by the empty-transcript change. Diff check and both name-guard cases passed.

### Remediation 2

Independent verification 2 examined `e88be065cad8634b60da06e3ce519ee013204ffa` using comparison commit `43ff7dd6a0daf6193ac13072a083ce24caee880d` and picker base `f8c715aa2bdb19ac80a1f3efccb82ee0f2f4fa9e`. All approved suites and the picked test passed. Additional failure probes found the two must-fix items in [REMEDIATION-2.md](REMEDIATION-2.md).

| Independent check | Result |
|---|---|
| Spec 1, 2 and 3 Node suites | 59, 222 and 282 passed |
| Required Chromium and Firefox suites | 96 passed, including all remediated popup cases |
| Name guard | 2 passed |
| Recovery, restart queue and handoff | 61 passed |
| Agents live restart in Chromium and Firefox | 32 passed |

The second five-session compaction probe shrank the thread from 704,834 to 1,499 bytes, with exact briefs, titles, cards and history preserved. Repeating it rewrote zero threads. Three isolated aside ticks over 128 archived threads performed zero directory listings, stats or reads. The private-secret and queue ticks made zero archive reads and five active snapshot lookups reused the same object. Three mixed-history polls emitted empty 304s without reassembly or serialization. A late transcript returned 200 with 1,001 items, and the local fallback became visible after an earlier empty receipt. A failed machine check still let old parsed data count as proof, and a failed Send now stayed busy after a 304. The failed Send now case passed on the comparison commit.

- R4 separated request-local transcript proof from the cached parsed history. A failed or unverified machine response returns readable JSON and leaves the prior history available. The 284 independently rerun checks included populated and empty fallback, concurrent healthy and failed reads, and recovery to an empty 304.
- R5 repaired the Send now control and pending bubble state when an action finishes after an unchanged reply. The focused case failed before the fix and passed in both browsers afterwards. The independent verification by the sub-lead passed all 98 required browser and six Send now cases. The worker's first run had a popup fixture socket hangup, and its rerun and the independent run passed.
- R6 remapped shifted Guide references after the two application changes, including the queued count and waiting copy at `viewer/pages/thread.js:3101-3103`. Both name-guard cases and diff check passed.

### Remediation 3

Independent verification 3 examined `5aa39fb49421d2fc708dfaa0b34ebfc15672c83a` with comparison commit `43ff7dd6a0daf6193ac13072a083ce24caee880d` and picker base `e88be065cad8634b60da06e3ce519ee013204ffa`. The outage and failed action probes passed. A successful delayed Send now reply could add a duplicate after the transcript had already rendered, and one uploaded-draft Guide citation landed on an unrelated brace. The two findings are recorded in [REMEDIATION-3.md](REMEDIATION-3.md).

| Independent check | Result |
|---|---|
| Spec 1, 2 and 3 Node suites | 59, 222 and 284 passed |
| Required Chromium and Firefox suites | 98 passed |
| Recovery, restart queue and handoff | 61 passed |
| Agents live restart in Chromium and Firefox | 32 passed |
| Existing Send now and attachment recovery checks | 6 and 4 passed |
| Name guard | 2 passed |

The first Spec 2 run hit a loopback port collision. The exact retry passed all 222 tests, and a separate rerun of the affected permission fixture passed. A six-session compaction fixture shrank from 758,125 to 1,862 bytes. A second sweep rewrote zero records. Across 128 archived threads, three ticks each for asides, private secrets and queue retry made zero listings, stats or reads of the archive. The active snapshot was reused. Three mixed-history unchanged polls skipped assembly and serialization. An outage affecting one or both histories returned a 200, and a proved machine refresh returned to 304. A later write returned the new item. Chromium and Firefox each reproduced a duplicate optimistic bubble in the real-HTTP success race on the candidate and passed on the comparison commit.

- R7 tracks the queued occurrence before Send now is submitted and reconciles it against the already applied transcript before showing an optimistic sent bubble. The original real-HTTP race now yields one bubble and zero pending copies across two empty 304s in both browsers. All 100 cases in the independent browser rerun and all six Send now checks passed. The subsequently isolated popup fixture passed in both browsers without depending on repeated upstream GETs for synthetic payloads.
- R8 updated the uploaded-draft Guide sources to persistence and rehydration at `viewer/pages/thread.js:3356-3368` and `viewer/pages/thread.js:3443-3455`, and checked the shifted queue and seen-marker references. Both name-guard cases and diff check passed.

### Remediation 4

Independent verification 4 checked `7cd51b32fb0727d382b2c746df180d04ca4f7d48` against comparison commit `43ff7dd6a0daf6193ac13072a083ce24caee880d`. The picker used `5aa39fb49421d2fc708dfaa0b34ebfc15672c83a`. All approved suites passed. The probe for two equal-text, distinct-identity sends overlapping before either reply found one missing optimistic bubble. Both sends reached the machine. The same isolated test showed two pending bubbles on the comparison commit in Chromium and Firefox. The gap is recorded in [REMEDIATION-4.md](REMEDIATION-4.md).

The verifier's performance fixture reduced 751,509 bytes to 1,773, retained history and exact brief access, and rewrote no thread on a second sweep. Three scheduled cycles over 128 archived threads made zero archive listings, stats or reads and reused the active snapshot. Three matching polls on a 1,000-item chat skipped reassembly and serialization while revalidating the machine transcript, and a late write returned fresh JSON.

| Check | Result |
|---|---|
| Approved Spec Node groups | 59, 222 and 284 passed |
| Approved Chromium and Firefox suites | 100 passed |
| Recovery, restart queue and handoff | 61 passed |
| Agents live restart in Chromium and Firefox | 32 passed |
| Existing Send now and uploaded-draft recovery | 6 and 4 passed |
| Name guard | 2 passed |

The original real-HTTP delayed-POST race rendered a single message after two matching 304s with no pending copy or full signature. The failed POST restored its button after an unchanged refresh. The uploaded-draft Guide sources point at storage and rehydration.

- R9 keeps separately identified local pending entries distinct when both sends are in flight. Comparable IDs take precedence over timestamps. Comparable timestamps take precedence over a legacy text-only match. The approved chat and popup pair passed all 100 checks and the focused Send now spec passed all seven. A separate HTTP probe passed both the original delayed-success case and the equal-text overlap case in Chromium and Firefox. It observed two machine submissions and two optimistic copies, then one reconciliation per ordered transcript occurrence. The guide remap found no moved anchors.


### Remediation 5

Independent verification 5 checked `df4ced24479d7c54d2211810ab3bb1841dcab7dc` against `43ff7dd6a0daf6193ac13072a083ce24caee880d` using picker base `7cd51b32fb0727d382b2c746df180d04ca4f7d48`. All approved Spec Node groups passed (59, 222 and 284), as did the approved browser pair (100), focused Send now (7), name guard (2), active-start recovery and handoff (61), Agents live restart (32) and uploaded-draft recovery (4). The checked Guide sources reached the associated behaviors.

The five-session fixture shrank from 826,337 to 1,685 bytes with exact brief access, titles, cards and history intact. A second sweep rewrote zero threads. Three scheduled cycles over 128 archived threads made zero listings, archive stats or archive reads and reused the active snapshot. Three matching polls on a 1,000-item chat returned empty 304s without repeat assemblies, serializations or hashes. Each poll revalidated the machine transcript. A late ended transcript returned fresh JSON.

Both browsers passed two overlapping successful sends, a single delayed successful send after transcript rendering, and button recovery after machine rejection and HTTP 409. In a mixed case, the earlier equal-text send failed with its reply held and consumed the later successful send's already rendered transcript occurrence. The current commit showed one transcript bubble, one duplicate sent bubble and one queued bubble. Both browsers showed only the transcript and legitimately queued bubble at the comparison commit. See [REMEDIATION-5.md](REMEDIATION-5.md).

- R10 pairs pending entries with the current server queue and only lets eligible entries claim a transcript occurrence. Each claim advances a peer baseline only if the peer did not already observe that occurrence. The scout reproduced a duplicate on the initial worker commit when the second send started after the first transcript arrival. The final worker commit fixed it, and the exact pre-fix fixture failed and then passed in Chromium and Firefox. The independent final runs passed the 100-case approved browser pair, all 11 focused Send now tests and 22 real-HTTP browser checks. The latter included both mixed reply orders, a rejected local message followed by natural delivery, explicit retry, two successful replies arriving out of order and the staggered baseline.
- R11 remapped 52 Source references spanning eight Guide files. My comparison found 51 identical source spans, one updated queue pairing span with valid endpoints and no Guide prose changes. Direct checks confirmed waiting queue copy, seen markers and upload persistence and rehydration. Both name-guard cases and diff checks passed.

## Independent verification 6

The verifier returned PASS for `518b49071f7ff9674eeea9a2f225b4e0bd0daca9`. The comparison commit was `43ff7dd6a0daf6193ac13072a083ce24caee880d` and the picker base was `df4ced24479d7c54d2211810ab3bb1841dcab7dc`. It ran the picked name guard. The browser and viewer Node whole suites selected by the picker were exercised by the first full run below.

| Validation | Passed |
|---|---:|
| Approved Spec 1, 2 and 3 Node groups | 59, 222 and 284 |
| Approved chat stability and assistant popup browser suites | 100 |
| Focused Send now spec and independent HTTP ordering cases | 11 and 16 |
| Active-start recovery, restart queue and handoff | 61 |
| Agents live restart in Chromium and Firefox | 32 |
| Name guard | 2 |

Both browsers passed both mixed-outcome reply orders, explicit retry of the rejected entry, two overlapping successes, and the staggered pre-send observation case. A single successful reply delayed until its transcript appeared kept one message across matching 304s. Rejected actions recovered on an unchanged poll. The first isolated disk-fallback probe timed out on an incorrect expectation of a 304. The corrected test confirmed fresh 200 responses for local fallback, and a separate machine-backed browser probe confirmed empty matching 304s.

Compaction shrank an isolated five-session record from 798,756 to 1,412 bytes with exact briefs, titles, cards and history retained. A repeat sweep rewrote zero records. Three aside, private-secret and queue retry cycles over 129 archived threads made zero archive directory listings, stats or reads, reused the active snapshot and kept the cache within eight entries. For a 1,000-item chat, three matching polls produced empty 304s with zero repeat assemblies, serializations or hashes. Each poll checked the machine transcript. New and late ended transcripts returned fresh JSON.

The Guide audit found 51 identical source spans and one updated span that still supports the queue claim. The waiting copy, seen markers, and uploaded-draft persistence and rehydration references checked out. All verification used isolated fixtures.

### First full run

The browser suite returned one failing fixture in Chromium and Firefox, with 2,754 other cases passed and 47 skipped. The fixture expected stale JSON while a verification-level save was held, then attempted to parse a valid empty 304. The same browser cases passed at the comparison commit. The eight non-browser suites passed. See [REMEDIATION-6.md](REMEDIATION-6.md).

```text
commit 518b49071f7ff9674eeea9a2f225b4e0bd0daca9
suite viewer-browser exit 1 seconds 1035
suite viewer-node exit 0 seconds 293
suite machine exit 0 seconds 214
suite test-support exit 0 seconds 57
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 21
suite install exit 0 seconds 57
suite sudo-helper exit 0 seconds 10
suite secret-helper exit 0 seconds 36
```

### Remediation 6

R12 scopes an unconditional chat read to the held-save fixture while retaining both stale JSON assertions and the header mutation check. The earlier commit failed the focused test in both browsers. The repaired fixture, other verification-option tests and the unchanged chat-stability tests passed 70 cases in the independent rerun. Four opt-in screenshot tests were skipped. No application or Guide code changed after the first full run.

## Independent verification 7

The verifier returned PASS for `28f6e507bab8828949de7e96fe21b315650df4ac` using comparison `43ff7dd6a0daf6193ac13072a083ce24caee880d` and picker base `518b49071f7ff9674eeea9a2f225b4e0bd0daca9`. The only picker-selected command was `npm --prefix viewer run test:browser -- app-verification-options.spec.js`.

| Validation | Passed |
|---|---:|
| Approved Spec 1, 2 and 3 Node groups | 59, 222 and 284 |
| Approved chat stability and assistant popup browser suites | 100 |
| Verification-options in Chromium and Firefox | 40, with four opt-in screenshots skipped |
| Name guard | 2 |
| Active-start recovery, restart queue and handoff | 61 |
| Agents live restart in Chromium and Firefox | 32 |

The held-save fixture verified two real HTTP 200 responses with the stale server level while the header stayed on the newly selected level. The verifier also checked real conditional responses in the chat stability suite. An initial supplemental Agents test selector matched no cases. The corrected `app-views.spec.js -g 'live restart'` command passed all 32 cases across both browsers.

The five-session fixture shrank from 881,110 to 1,387 bytes with exact briefs, titles, cards and history retained. A second sweep rewrote zero records. Three cycles each of aside, private-secret and queue retry work across 129 archived threads made zero archive listings, stats or reads. The active snapshot was reused and the cache stayed within eight entries. Three unchanged polls of a 1,000-item chat returned empty 304s with zero repeat assembly, serialization or hashing. Each poll checked the machine transcript. A late ended transcript returned fresh HTTP 200 JSON with 1,001 items. All viewer checks used isolated fixtures.

The verifier checked 1,098 Guide Source references, including queue, seen markers and uploaded-draft recovery spans. Product code and documentation were identical to the earlier verified target.

## Final full run

All nine suites exited 0 on `28f6e507bab8828949de7e96fe21b315650df4ac`. Playwright passed 2,756 cases and skipped 47. The viewer Node suite passed 1,823 cases. The repaired held-save case passed in both Chromium and Firefox. There were no full-suite baseline failures, accepted rare paths or outstanding product gaps.

```text
commit 28f6e507bab8828949de7e96fe21b315650df4ac
suite viewer-browser exit 0 seconds 1182
suite viewer-node exit 0 seconds 347
suite machine exit 0 seconds 262
suite test-support exit 0 seconds 58
suite sensitivity exit 0 seconds 6
suite codex exit 0 seconds 26
suite install exit 0 seconds 84
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 41
```

Build and verification used feature and worker worktrees and isolated fixtures. Live viewer state was untouched and no deployment ran. One stopped worker checkout was retained because it still contains an uncommitted merge. The feature checkout is clean.
