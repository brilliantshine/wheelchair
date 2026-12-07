---
slug: viewer-polling-index
status: verifying
created: 2026-12-07
---

# Fix viewer polling disk thrash

**Idea** `IDEA.md` defines the goal and constraints.

## Open Questions

None.

## Watch List

None.

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan the index, scan safeguards, and realistic regression coverage together. | Each is part of the confirmed fix. | user |
| 2 | Check file identity on each shared listing pass. | The next listing detects external changes even if no file watcher event arrives. | defaulted |
| 3 | Keep the existing full-record interface and introduce compact polling reads. | Mutation callers and clients requesting full history retain their current contract. | defaulted |
| 4 | Keep one active and at most one pending pass for each kind of list read. | Batching late arrivals protects freshness and avoids accumulating work during writes. | review-round-1 |
| 5 | Retain exact public history fields where a poll already exposes them. | Imported history and the unreachable-machine Sessions response stay compatible. | review-round-1 |
| 6 | Apply the same batch admission cutoff to both list interfaces. | External changes have no hub write generation and must still appear in later requests. | review-round-2 |
| 7 | Continue plan review after round 3 (check-in card fc028d55-26eb-401a-8853-eb09883c1447). | Collin chose Keep going. | user |

## Spec

```mermaid
flowchart TD
  Poll[A page asks for an update] --> Check{Check for changed or missing files}
  Check -- File changed or disappeared --> Update[Refresh or remove that thread's summary]
  Check -- File unchanged --> Index[Use the compact thread summaries]
  Update --> Index
  Writes[Startup and saved changes update summaries] --> Index
  Index --> Output[Return the current page data]
```

### 1. Keep a compact thread index current

- Add a read-only polling interface to State and Hub. It returns per-thread metadata and
  derived facts for the consumers below, in existing list order. Keep full snapshots,
  mutable records, and indexed summaries distinct. Derive outcomes that require ordered
  cards or activity while the full record is available. Discard full records and any raw
  history or payload the polling responses do not expose, including private brief bodies,
  unexposed transcript and queue text, and raw cards. Keep existing public output data,
  including `imported.history` in lean Threads and the exact `publicSession` payload,
  including public steps, for live Sessions fallback records. Share projected fields
  across routes. Retained memory scales with thread metadata and actual public output
  bytes, independent of unexposed history size.
- Seed during `sweepSessionBriefs` using the committed normalized record and an identity
  verified for those exact bytes. Carry identity from the read or verified compaction
  publication. A seed that cannot be verified can be completed by the next reconciliation.
  Update after successful atomic writes and remove after committed deletes, alongside the
  existing lifecycle hooks. An unverifiable post-rename identity invalidates the entry
  for a fresh read and preserves durable-write and observer semantics. Initial calls
  before or overlapping the startup sweep work by reconciliation.
- Batch waiting polls into one reconciliation. Allow one active pass and at most one
  pending batch. Close admission to the active batch before it begins filesystem checks.
  Polls arriving after that point share the pending batch, whose checks begin after those
  arrivals. This catches external edits that completed before the poll started, even when
  a preceding pass already checked the affected file. Enumerate current filenames and
  check the existing stat identity (device, inode, size, nanosecond mtime and ctime).
  Use the existing settle policy for externally read bytes and fast path for verified hub
  writes. For new, changed, or unverified files, parse and normalize only affected bodies,
  project them immediately, and drop the full object. Confirm the loaded bytes match the
  observed identity. Share the bounded read mechanism in item 3.
- Remove disappeared indexed files even when they had no full-cache entry. Preserve
  existing request errors and absence semantics for invalid JSON, null records, ENOENT,
  and directory enumeration failure. An unsuccessful enumeration does not prove any
  thread was deleted. A failed pass releases its state for recovery on the next request.
  Protect the index from stale read, scan, or seed completions that overlap writes or
  deletes. Preserve existing thread observer behavior without false deletes. A polling
  pass started after a completed hub or external change must observe that change.

### 2. Use projections on polling routes

- Switch browser polls `GET /threads?view=list`, `GET /agents`, `GET /features` (includes
  Needs), `GET /boards` (Board data), and the ancillary read-only polls `GET /sessions`,
  `GET /assistant`, `GET /project-lead`, and `GET /new-thread` to the polling interface.
  Keep project discovery order, selected-project and popup status semantics, and live
  settings guards. Board mutations and other paths needing authoritative or mutable data
  continue to use the existing full-record APIs and locks.
- Keep status, needs, completion/merge and progress equivalent by reusing the existing
  derivation and preserving ordering and card cutoff rules. For Agents keep equivalent
  per-session activity, latest result, forwarded questions, waiting/restart state,
  internal children, and review facts. Preserve dynamic account-name and machine
  reachability lookups, live plan status, settings visibility, and package-member and
  board joins. Keep session identities for hidden-session filtering and the public
  Sessions fallback. Apply the same archive, special-thread, board visibility and
  unlinked package stub filters with the same join membership, ordering and output.
- Preserve the lean Threads payload, including legacy public fields the current serializer
  spreads, public asides, session projection, package item states and revoke notices, and
  all private field omissions. Preserve provider migration, slug discovery, and status
  persistence, including deferred work when the thread lock is held. Use compact facts
  to detect exceptions needing an authoritative read and keep the under-lock recheck for
  writes. Steady-state lean lists skip per-summary `readSnapshot` calls.
- After a successful remote plan refresh, take the existing thread lock. Validate only
  the reply's thread by its current file identity and check the existing thread,
  repository, slug and target PR guards. Do not enumerate the archive. Publish the
  returned plan-files list under the same lock as the validation. A reply that leaves
  persisted slug and status unchanged uses compact facts without reopening an unchanged
  body. If a reply needs a write, read the full thread under that lock and apply the same
  stale-reply guards before saving and publishing the file list.
- Preserve the payload of unqualified `GET /threads` and other callers requesting full
  history. Reuse the full records returned by the shared scan to assemble responses.
  Reload only exceptions that need an authoritative read for migration or actual state
  changes. Apply item 3's read budget to those exceptions and preserve the existing
  provider, slug, status and lock behavior.

### 3. Bound full scans and preserve hot entries

- Keep `State.allThreads()` returning sorted, deep-frozen full records. Use the same
  admission cutoff as polling reconciliation. Close the active batch before it begins
  filesystem checks, and let later callers share one pending batch whose checks begin
  after the active pass settles. This applies even when no hub write was observed.
  Keep at most one active full scan and one pending batch per State. The pending batch
  owns no files or partial records. Clear settled flights on success and failure.
  Preserve per-file identity checks and stale-enumeration protections. Responses can
  transiently hold full records. Keep no full-list cache after scan completion.
- Use one bound of at most eight in-flight thread-body reads per State across full
  scans, polling reconciliation, authoritative reloads, and persistence reads initiated by
  lists. This includes the previous-record read inside `State.save` or `updateThread`
  when a list-triggered migration, slug discovery or status refresh writes a thread.
  Enforce the budget at the thread-body file read, so a read slot does not cover lock
  waits, other disk reads, record projection or any operation that can take another read
  slot. Allocate active filesystem work in proportion to the limit. Drain or cancel
  scheduled work before clearing a failed flight.
- In addition to the file-read ceiling, allow at most four list-triggered updates to
  retain authoritative full records at a time across all polling and full-list routes,
  including deferred provider migration, slug discovery, plan status persistence and
  remote plan writeback. A task waiting for its thread lock carries only its ID and
  compact facts and holds no update slot. Acquire the slot inside the existing
  per-thread lock, before loading a full record or taking the settings lock. Keep the
  slot through the authoritative read, any save, and release of the operation's full
  records. While holding a slot, do not wait for another thread lock or update slot.
  Preserve existing contention behavior that lets a poll return while its thread is
  locked. Release slots on success and failure.
- Reuse identity-validated full cache hits. Admit cold misses only if they fit without
  capacity eviction, so scans preserve hot entries and avoid cycling the cache. Keep
  the 64-entry and 32 MiB defaults, configurable limits, direct read/write admission
  and promotion, and oversized-record behavior.

### 4. Verify route behavior and work at scale

- Add an isolated fixture with 150–200 saved threads and history-heavy bodies totaling
  more than 32 MiB. Mix archived and live threads with package and visibility cases.
  Run startup seeding and verify that settled, unchanged polling traffic across item 2
  reads zero thread JSON bodies. Exercise repeated and overlapping requests through the
  actual HTTP dispatch with assistant and project leads enabled, a selected project, an
  unreachable-machine fallback with public steps, and several successful unchanged remote
  plan replies after the refresh throttle expires. For the remote replies, assert that
  they publish their file lists without a directory enumeration and that a reply made
  stale by a committed thread change while it waits for the lock is discarded. Count
  body reads separately from directory and stat operations, including deferred poll work. Compare representative
  payloads and joins, including imported history and fallback session steps. Confirm
  the full-cache entry and byte limits and that a hot snapshot remains a cache hit.
  Use the isolated test-server or dispatch fixture and `test-support/run-dir.js`.
- Verify projected freshness after a hub write/delete and external same-size,
  same-mtime edit, atomic replace, addition and deletion. Check that unchanged settled
  neighbors are reused, malformed data is not served from stale summaries, the next
  poll recovers after repair, and stale reads or seed cannot undo newer writes or deletes.
  Exercise an external edit or deletion between overlapping poll arrivals as recorded
  under Check Once Built.
- Measure overlapping full scans and unqualified Threads requests at scale through HTTP
  dispatch. Check that full-list requests share the scan, avoid a second bulk body
  refresh, respect the concurrency ceiling through failures, and leave hot entries
  cached. Pause an active full scan across several writes and intervening requests.
  Verify that only one pending pass forms, later callers see committed data, and reads
  stay within the ceiling. Pause a full pass after enumerating and reading a file,
  apply an external change, then start another full request before releasing the first.
  Test addition, edit and deletion separately and check the second response in each case.
  Gate file reads at entry and make more than eight reads eligible for admission at once
  across a full scan, polling reconciliation and list-triggered writes, including a
  save's previous-body read. Assert one combined peak of at most eight. Fill all eight
  slots across the paths with spare demand from a path that still has fewer than eight
  reads running. With its own reads still held, show that the extra read waits until a
  slot is released by a different path. In a separate contention check, hold the settings
  lock while list-triggered slug or status saves queue for more than eight threads.
  Assert that at most four updates start loading full records before the settings lock
  is released and all updates then finish. Hold four thread locks in another test and
  queue a deferred list update behind each. Before releasing any of those locks, a poll
  that needs a change on a fifth, unlocked thread must return and persist that change.
  Retain the captured-response and lock-held provider, slug and status behavior checks.
- Targeted viewer checks:
  `npm --prefix viewer test -- test/app-snapshot.test.js test/app-thread-list.test.js test/app-agents.test.js test/project-board.test.js test/app-thread-work.test.js test/app-features.test.js test/app-new-thread.test.js`.
  Targeted machine check:
  `node test-support/supervised-run.js --timeout-ms 1200000 --label machine -- node --test machine/test/name-guard.test.js`.
  Run targeted checks selected by `node test-support/pick-tests.js --base <implementation-base>`
  on the implementation diff, including any separate new test file. Update the Viewer
  router if the change alters its State or route ownership descriptions.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| 1 | Pause a reconciliation after it checks a file, apply an external edit or deletion, and start a second poll before releasing the first. The second poll observes the change without a hub write notification. | 1 |

## Review Rounds

### Round 1 — 2026-12-07

**Lanes:** Intent (gpt / gpt-6.2-sol), mechanics (gpt / gpt-6.2-sol). Cross-family: no.

**Input:** `6cb74630d6cc2305e79cc975439c91052ea31453`. **Outcome:** unclean.

**Changed since Round N-1:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | blocking | Public import history and Sessions fallback steps are part of existing output (routes.js:1006, views.js:209, sessions.js:271). | upheld | Preserve public import history and exact public Sessions fallback payload. |
| Mechanics | blocking | Unchanged successful remote plan replies reopen the full thread (remote-plan.js:25–46). | upheld | Use a compact no-op check and cover a successful remote refresh. |
| Mechanics | blocking | A shared read limit still lets full scan generations accumulate partial lists (Spec 3). | upheld | Keep one active and one pending batch. |
| Mechanics | major | Assistant and project lead status popup polls still scan full records (nav.js:285–299,331, assistant.js:26, project-lead.js:130). | upheld | Migrate both popup status routes and test with settings enabled. |
| Mechanics | minor | The targeted checks omit the app-path name guard (test-map.json:160–165). | upheld | Add the supervised name guard command. |
| Mechanics | minor | A second poll during a paused pass must see a completed external edit or deletion (Spec 1). | check-once-built | Recorded above. |
| Intent | blocking | Projects periodically polls new-thread discovery, which scans the full archive (projects.js:1143,1177, routes.js:432). | upheld | Move discovery onto compact data and exercise it in the scale fixture. Assistant and project lead overlap the Mechanics finding. |
| Intent | blocking | Unreachable-machine fallback exposes raw steps (views.js:209, sessions.js:271). | declined | Same Sessions payload defect as the first Mechanics row. |
| Intent | blocking | Full Threads repeats bulk body reads through readSnapshot after allThreads (routes.js:955–982). | upheld | Reuse full scan results and bound exception reloads. |
| Intent | blocking | Full scan generations can accumulate across writes (Spec 3). | declined | Same generation defect as the third Mechanics row. |
| Intent | minor | Targeted coverage omits Features and needs to follow the changed app paths (CONTRIBUTING.md:79, pick-tests.js:88). | upheld | Add Features and run targeted commands from the implementation diff. Name guard overlaps the Mechanics finding. |

### Round 2 — 2026-12-07

**Lanes:** Intent (gpt / gpt-6.2-sol), mechanics (gpt / gpt-6.2-sol). Cross-family: no.

**Input:** `900cd24debce83afa2f18cca03e0c421997f2e71`. **Outcome:** unclean.

**Changed since Round 1:** Public histories and exact fallback fields; batching across
overlap and writes; popup and project discovery polls; remote refresh no-op; full Threads
scan reuse and bounded reloads; targeted and at-scale verification.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | blocking | Full Threads can join a pass that enumerated before a completed external addition (state.js:548). | upheld | Use one closed-admission active batch and one pending batch. Test external addition, edit and delete. |
| Intent | minor | A background remote reply could trigger another archive-wide enumeration (routes.js:982, remote-plan.js:35). | upheld | Check only the reply's thread and test several staggered replies without directory reads. |
| Mechanics | blocking | Full Threads may return pre-change history or membership to a caller after an external edit or deletion (routes.js:971–980). | declined | Same active-pass freshness defect as the Intent row. Cover edits and deletes as well as additions. |
| Mechanics | major | An unlocked remote reply can publish a file list while a permit changes the target (remote-plan.js:35–44, threads.js:868–885). | upheld | Validate and publish under the existing lock. Test a stale reply that waited for the lock. |
| Mechanics | blocking | State.save rereads previous bodies in parallel when several slug/status writes are triggered by lists (state.js:337–343). | upheld | Include previous-body reads in the shared limiter and scale test. |

### Round 3 — 2026-12-07

**Lanes:** Intent (gpt / gpt-6.2-sol), mechanics (gpt / gpt-6.2-sol). Cross-family: no.

**Input:** `18ee8d452bf70f5b7295654ae932afab67da968c`. **Outcome:** unclean.

**Changed since Round 2:** Full scan admission now handles external changes. Remote reply
validation is per-thread under the existing lock. The read limit covers list-triggered
persistence reads. Added the corresponding regression scenarios.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | blocking | List-triggered updates can retain full current and previous bodies while they wait for the settings lock (views.js:40–52,163–167, state.js:337–359). | upheld | Allow up to four updates to retain their full bodies through the save and test with a held settings lock. |
| Intent | minor | The overlapping full-scan regression allows just one external change case (Spec 4). | upheld | Require all three cases. |
| Mechanics | minor | Full freshness verification could skip edit and delete cases (Spec 4). | declined | Same omitted scenarios as the Intent test finding. |
| Mechanics | minor | Independent read limits could pass separate tests and break the shared bound (Spec 3 and 4). | upheld | Overlap all three paths and measure their combined peak. |

### Round 4 — 2026-12-07

**Lanes:** Intent (gpt / gpt-6.2-sol), mechanics (gpt / gpt-6.2-sol). Cross-family: no.

**Input:** `292658cbf03f9e1d61a6a4b5b1c750504a7623a3`. **Outcome:** unclean.

**Changed since Round 3:** Bound how many list-triggered updates can retain full records
while waiting on persistence. Test that bound under settings-lock contention, combine the
read peaks across routes, and require all three external-change cases for full scans.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | blocking | Four tasks awaiting busy thread locks can fill update slots before they load anything, delaying work on idle threads (hub.js:226–240, views.js:170–179). | upheld | Take the slot inside the thread lock. Test a fifth thread while four locks remain held. |
| Intent | minor | The combined peak test does not guarantee demand exceeds the read limit (Spec 4). | upheld | Gate more than eight ready reads and require the excess demand to wait. |
| Mechanics | blocking | Lock-blocked work can reserve all update slots and stall unrelated polls (hub.js:224–240, views.js:170–179). | declined | Duplicate of the Intent lock-admission finding above. |
| Mechanics | minor | Combined peak test needs more than eight eligible reads (Spec 4). | declined | Duplicate of the Intent demand finding above. |

### Round 5 — 2026-12-07

**Lanes:** Intent (gpt / gpt-6.2-sol), mechanics (gpt / gpt-6.2-sol). Cross-family: no.

**Input:** `87105d40d69d28c9e08106d9a87f52cbad8dd38f`. **Outcome:** clean.

**Changed since Round 4:** Acquire update slots only after the per-thread lock is held.
Test independent progress while other thread locks are held. Require more than eight
eligible body reads in the shared read-limit test.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | minor | A path-only limiter could block the extra read even when the other paths still have capacity (Spec 4). | upheld | Require admission in one path to wait for a read from a different path to finish. |

## Prior Work

None.

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|
| T1 | Implement State polling index, freshness, and scan bounds (tricky) | State, State helpers, snapshot tests | Standard (gpt-6.1-terra) | wc-6eb0115fd82b-worker-4 | Snapshot tests and Check Once Built 1 | done |
| T2 | Switch polling routes and bound authoritative list updates (tricky) | Hub, route and projection modules, Viewer router | Standard (gpt-6.1-terra) | wc-6eb0115fd82b-worker-2 | Existing route regression suites | done |
| T3 | Instrument production-shaped fixture and exercise integrated HTTP paths (tricky) | app-polling-index.test.js | Standard (gpt-6.1-terra) | wc-6eb0115fd82b-worker-5 | Scale, payload, full-list and external change checks | done |
| T4 | Measure shared body admission and list update contention (tricky) | app-polling-admission.test.js | Standard (gpt-6.1-terra) | wc-6eb0115fd82b-worker-6 | Cross-path gate, settings lock and thread locks | done |
| T5 | Preserve legacy aside values after independent verification (tricky) | polling.js, polling index HTTP fixture | Standard (gpt-6.1-terra) | wc-6eb0115fd82b-worker-7 | Polling index tests | done |
| T6 | Adapt remaining Agents and Features test doubles to polling (tricky) | app-questions.test.js and app-slug.test.js | Standard (gpt-6.1-terra) | wc-6eb0115fd82b-worker-8 | Questions and slug tests | done |
| T7 | Verify package export at the authoritative snapshot boundary (tricky) | project-lead.test.js | Standard (gpt-6.1-terra) | wc-6eb0115fd82b-worker-9 | Project lead suite | done |

## Log

- Round 3 review check-in settled. Continue review under Decision 7.
  Review check-in card `fc028d55-26eb-401a-8853-eb09883c1447`.
- Ready check passed. The hub and machine service answered, the latest review sessions
  started against the matching service, and the thread's Codex CLI and login preflight passed.
- 2026-12-07 — T1 first attempt was returned for a second startup read, an admission handoff gap, lost ENOENT observation, and an overlap test that let the first poll reload the edited file.
- 2026-12-07 — T3 first attempt measured the pre-index scale failure and left key integrated scenarios unwritten. Isolated the combined admission and update contention checks as T4 so both fixture lanes can finish independently.
- 2026-12-07 — T1 accepted (band: self): re-ran snapshot suite, 34 passed. The revised overlap check proved the first poll saw Alpha and the later poll saw Omega; the sweep tests count one startup body read and serialize against a concurrent save and delete.
- 2026-12-07 — Choice: T1, State loader: reuse the identity-checking cache loader for cold projections and track discovered file names to deduplicate delete observations.
- 2026-12-07 — Choice: T1, State fixture: inject a small projector to verify State while routes are built separately.
- 2026-12-07 — Integration: detach mutable startup projections, skip full-cache admission on polling misses, and confirm absence before reporting a delete from a potentially stale enumeration.
- 2026-12-07 — T4 accepted (band: self): re-ran all three admission fixtures on the integrated scratch candidate. Peak 8 with 1 update, 1 poll and 6 full-scan reads held; the seventh full-scan read entered when the poll released. Twelve updates requested admission with only four authoritative loads until settings unlocked. Fifth thread persisted while four other thread locks were held.
- 2026-12-07 — Choice: T4, test fault: inject one EIO at actual full-scan read entry after cross-path admission and verify both scan paths recover. Used a legacy migration for the save's previous-body read and real plan status writes for both lock checks.
- 2026-12-07 — T2 accepted (band: self): applied its owned commit and the T3 route-test doubles separately because its branch carried the superseded State attempt for local checks. Integrated coverage also retains a hub save that lands after a list has captured its rows.
- 2026-12-07 — Choice: T2, projection: precompute Agent tree facts and retain account IDs so names and handoff eligibility can be resolved at request time. Slug writes produce the requesting view before releasing the update slot. Remote guards compare the effective repository and default branch.
- 2026-12-07 — T3 accepted after integration fixes (band: self): settled fixture identities before seeding, used actual Threads dispatch for remote requests, and measured the cold reads in both full passes. Integrated HTTP tests also prove Check Once Built 1 and the three distinct external full-scan cases.
- 2026-12-07 — Choice: T3, fixture: use the real startup seed sweep with its thread-work and notice callbacks, without unrelated startup work or timers. Measure the 160-record fixture through in-process dispatch and scope the delayed file checks and reply guards to that fixture.
- 2026-12-07 — Integrated compatibility: records keep an in-memory publication token for later hub commits. Polling facts use a symbol so legacy saved string fields retain their public shape. Authoritative non-list status and slug operations keep their existing lock path.
- 2026-12-07 — Verification 1 failed on explicit legacy asides: null in lean Threads. All required targeted commands passed. Remediation 1 records the reproduction and scoped fix.
- 2026-12-07 — T5 accepted (band: self): explicit null and absent asides match the legacy response, array projection still omits private aside seed context, and the exact mtime probe distinguishes ctime-only edits. The two integrated polling files passed all 12 tests.
- 2026-12-07 — Verification 2 independently passed. While its pre-push run was queued, a targeted check found two remaining test doubles using the superseded list API. Cancelled the queued run for that commit and recorded Remediation 2.
- 2026-12-07 — T6 accepted (band: self): both fixtures now pass actual compact projections into the tested route code. The two test files passed all 16 cases on the worker commit and main comparison baseline; the previous build failed their two route cases.
- 2026-12-07 — Verification 3 found one broader viewer failure in the existing package export fixture. Its separate probe confirmed committed handoff is rejected at the current authoritative boundary. Remediation 3 updates that fixture.
- 2026-12-07 — T7 accepted (band: self): a one-shot hook commits the actual handoff before the member snapshot. Both snapshot and late-chat rejection assertions still pass, as do all 101 project-lead tests.
