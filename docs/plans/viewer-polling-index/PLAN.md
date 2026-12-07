---
slug: viewer-polling-index
status: ready-for-review
created: 2026-12-07
---

# Fix viewer polling disk thrash

**Idea** `IDEA.md` defines the goal and constraints.

## Open Questions

None.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
None.

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan the index, scan safeguards, and realistic regression coverage together. | Each is part of the confirmed fix. | user |
| 2 | Check file identity on each shared listing pass. | The next listing detects external changes even if no file watcher event arrives. | defaulted |
| 3 | Keep the existing full-record interface and introduce compact polling reads. | Mutation callers and clients requesting full history retain their current contract. | defaulted |

## Spec

### 1. Keep a compact thread index current

- Add a read-only polling interface to State and Hub. It returns per-thread metadata and
  derived facts needed by the consumers below, in the existing list order. Keep full
  snapshots, mutable records, and indexed summaries distinct. The index holds data needed
  for polling output and joins, with no references to full thread records, histories,
  private brief bodies, transcript or queue payloads that the polling routes do not expose,
  or raw card and step histories. Derive outcomes that require ordered histories while the
  full record is available. Retained memory may grow with the number of threads and genuine
  response fields, not with unexposed history. Avoid retaining copies of public output
  fields across route projections where they can share the same compact data.
- Seed during `sweepSessionBriefs` using the committed, normalized record and an identity
  verified for those exact bytes. Carry identity from the read or verified compaction
  publication rather than tagging pre-write bytes with a later path stat. A seed that
  cannot be verified can be completed by the next reconciliation. Update after successful
  atomic writes and remove after committed deletes, alongside the existing lifecycle
  hooks. An unverifiable post-rename identity invalidates the index entry for a fresh read
  and preserves the current durable-write and observer semantics. Initial calls before or
  overlapping the startup sweep work by reconciliation.
- Coalesce overlapping polling reconciliations. Enumerate current filenames and check the
  existing stat identity (device, inode, size, nanosecond mtime and ctime) before serving
  an entry. Use the existing settle policy for externally read bytes and fast path for
  verified hub writes. For new, changed, or unverified files, parse and normalize only
  affected bodies, project them immediately, and drop the full object. Confirm the loaded
  bytes match the observed identity so a replace or in-place write during a read cannot
  tag old bytes as current. Share the bounded file-read mechanism in item 3; concurrent
  poll routes should not trigger separate thread-tree scans.
- Remove disappeared indexed files even when they had no full-cache entry. Keep current
  error and deletion semantics for invalid JSON, null records, ENOENT, and directory
  enumeration failure. Do not treat an unsuccessful listing as proof that all threads
  were deleted from the index or notify observers for it. A failed pass must release its
  single-flight state and allow the next request to see recovery. Protect the index from
  stale read, scan, or seed completions that overlap writes or deletes, and preserve
  current observer semantics without false delete notifications. After a completed
  write/delete or completed external file change, a new polling pass must not return
  earlier membership or data due to reusing pre-change work.

### 2. Use projections on polling routes

- Switch actual browser polls `GET /threads?view=list`, `GET /agents`,
  `GET /features` (includes Needs), `GET /boards` (Board data), and the
  `GET /sessions` nav poll to the polling interface. Preserve full response behavior
  for unqualified `GET /threads` and equivalent callers that request full history.
  Board mutations and other paths that require authoritative or mutable thread data
  continue to use their existing full-record APIs under the existing locks.
- Keep status, needs, completion/merge and progress facts equivalent by reusing the
  existing derivation and preserving ordering and card cutoff rules. For Agents,
  keep the response-equivalent per-session activity, latest result, forwarded questions,
  waiting/restart state, internal children, and review facts. Preserve account-name and
  machine reachability lookups, live plan status, settings visibility, and package-member
  or board joins at request time so changes outside thread files are still visible.
  Include the session identities/public fields required by the sessions poll fallback and
  hidden-session filtering. Apply the same archive, special-thread, board visibility,
  and unlinked package stub filters with the same join membership, ordering and output.
- Preserve the lean Threads payload, including applicable legacy public fields that the
  current serializer spreads, public asides, session projection, package item states
  and revoke notices, and all private field omissions. Preserve provider migration,
  slug discovery, and status persistence including deferred work when the thread lock
  is held. Use compact facts to detect exceptions that need an authoritative read and
  retain the existing under-lock recheck for writes. Steady-state lean lists must not
  refresh each summary via `readSnapshot`. Settings and plan reads, migrations, and
  genuine per-thread mutations remain distinct from scanning thread bodies.

### 3. Bound full scans and preserve hot entries

- Keep `State.allThreads()` returning the sorted full deep-frozen records its callers
  expect. Share an in-flight scan across concurrent callers for the same scan generation,
  clear it after success or failure, and prevent a caller starting after an intervening
  committed write or delete from inheriting the old view. Preserve per-file freshness
  and stale-enumeration protections. Requests may have transient full results while a
  full scan is in use, with no retained full-list cache after it finishes.
- Use a fixed bounded concurrency for scan file work, at most eight in-flight scan body
  reads total per State across full scans and polling reconciliation. Allocation should
  be proportional to the concurrency limit for active filesystem operations. Error
  handling must drain or cancel scheduled work before releasing the flight. Preserve
  identity-validated full cache hits. Admit cold misses only if they fit without
  capacity eviction, so scans cannot cycle entries or evict hot records. Keep the
  existing 64-entry and 32 MiB defaults, configurable limits, direct read/write admission
  and promotion, and oversized-record behavior.

### 4. Verify route behavior and work at scale

- Add an isolated regression fixture of 150–200 representative saved threads with
  history-heavy bodies, total body bytes over 32 MiB, and a mix of archived and live
  threads, package and visibility cases. Run startup seeding and prove that after settling
  and with no changes, repeated and overlapping authenticated polling route requests
  through the actual HTTP dispatch read zero thread JSON bodies. Count body reads
  separately from directory/stat operations, including actor-independent follow-up
  reads. Check the significant response fields and joins, a hot snapshot remains cached,
  and the full cache entry/byte limits remain intact. Use a dispatch fixture or the
  isolated test-server helper and `test-support/run-dir.js`.
- Verify fresh projected output after a hub write/delete and an external same-size,
  same-mtime edit, atomic replace, addition and deletion. Check that unchanged settled
  neighbors are reused, an externally malformed record is not silently served from
  stale data and recovery works, and an old seed/read/enumeration cannot resurrect or
  overwrite a newly committed change. Separately measure overlapping full scans sharing
  body reads, the concurrency ceiling through overlap and failure, cache admission
  behavior and recovery on the next call. Retain the existing captured-response and
  lock-held provider/slug/status behavior checks with the polling interface.
- Targeted checks: `npm --prefix viewer test -- test/app-snapshot.test.js test/app-thread-list.test.js test/app-agents.test.js test/project-board.test.js test/app-thread-work.test.js`.
  Add the targeted command for any separate new test file. Update the Viewer router if
  the change alters its State or route ownership descriptions.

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
| Mechanics | blocking | Public import history and Sessions fallback steps are part of existing output (routes.js:1006, views.js:209, sessions.js:271). | upheld | Pending Spec clarification. |
| Mechanics | blocking | Unchanged successful remote plan replies reopen the full thread (remote-plan.js:25–46). | upheld | Pending compact recheck and test. |
| Mechanics | blocking | A shared read limit still lets full scan generations accumulate partial lists (Spec 3). | upheld | Pending bound on queued and active passes. |
| Mechanics | major | Assistant and project lead status popup polls still scan full records (nav.js:285–299,331, assistant.js:26, project-lead.js:130). | upheld | Pending migration and scale coverage. |
| Mechanics | minor | The targeted checks omit the app-path name guard (test-map.json:160–165). | upheld | Pending targeted command. |
| Mechanics | minor | A second poll during a paused pass must see a completed external edit or deletion (Spec 1). | check-once-built | Recorded above. |
| Intent | blocking | Projects periodically polls new-thread discovery, which scans the full archive (projects.js:1143,1177, routes.js:432). | upheld | Pending discovery migration. Assistant and project lead overlap the Mechanics finding. |
| Intent | blocking | Unreachable-machine fallback exposes raw steps (views.js:209, sessions.js:271). | declined | Same Sessions payload defect as the first Mechanics row. |
| Intent | blocking | Full Threads repeats bulk body reads through readSnapshot after allThreads (routes.js:955–982). | upheld | Pending full-list reuse and exception budget. |
| Intent | blocking | Full scan generations can accumulate across writes (Spec 3). | declined | Same generation defect as the third Mechanics row. |
| Intent | minor | Targeted coverage omits Features and needs to follow the changed app paths (CONTRIBUTING.md:79, pick-tests.js:88). | upheld | Pending Features command and picker coverage. Name guard overlaps the Mechanics finding. |

## Prior Work

None.

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

## Log
