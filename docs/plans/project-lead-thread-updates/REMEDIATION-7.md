# Remediation 7

Both verifiers passed `eb262dea5766c8257467513aefe05d849be2189c`. The full run on that exact commit found a mandatory archive and polling read regression in `viewer-node`. The machine suite reported only the already reproduced baseline name-guard assertion.

## Full run summary

```text
commit eb262dea5766c8257467513aefe05d849be2189c
suite viewer-browser exit 0 seconds 1534
suite viewer-node exit 1 seconds 520
suite machine exit 1 seconds 809
suite test-support exit 0 seconds 83
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 19
suite install exit 0 seconds 90
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 34
```

## Full run gap and retry command

GAP: Follow-update reconciliation opens unrelated archived and idle thread files during periodic polling and settings writes. The failing viewer assertions require confined reads. The exact hub cases pass on the comparison commit, as do all 50 polling and hot-path checks. Use the same failed candidate as the next picker base. The failing files are `viewer/test/app-hub.test.js`, `viewer/test/app-polling-index.test.js`, `viewer/test/app-scan-hot-paths.test.js`.

```sh
npm --prefix viewer test -- test/app-hub.test.js test/app-polling-index.test.js test/app-scan-hot-paths.test.js
```

Failure output from the runner

- steady-state private-secret, queue-retry, quiet, live-restart, and pollDead ticks do zero archive reads above cache capacity
- pollDead processes archived explicit post_verify cancellations without scanning idle archive
- settled polling dispatch does not reread a history-heavy archive
- polls reflect committed and external file changes without rereading settled neighbors
- remote refresh publishes staggered files and rejects a reply stale under its thread lock
- 9. releaseLimits opens only live limited threads and still releases a passed limit
- 10. expireCommands reads only threads with a waiting command and still expires it
- 11. pollMerged reads only watched threads, package coordinators and their members, through reconcileInto
- 12. periodic reconcileAll reads only the coordinator, its members and pending marks
- (a) retry-a
- (f) retry-f
- 13. retryWaiting reads only its bucket, one subtest per arm
- 14. Hub.event with a reading runs retryWaiting without a scan
- 7. a cross-thread message card resolves the target lead by name
- 18. listLeads, reachTarget, commandOutcome and project-switch status read only what they name

## T21

Plan project-lead-thread-updates, task T21, Lead wc-20356466d8cb-lead. Fix the repository full-run viewer-node regression in archived-thread and polling read fences. Full-run candidate eb262dea5766c8257467513aefe05d849be2189c; comparison 16bca475165285b189c210b9c828c1637c15b5fe. Source writes and settings callbacks currently schedule follow reconciliation through hub.allThreads(), which expands the bounded hot path into full archive reads, including before startup indexing finishes. Use the existing ThreadWork index and shared snapshot helper for eligible follow destinations (active or paused subscriptions and pending delivery or recovery). Use those snapshots in source reconciliation, periodic/startup reconciliation and compaction. Get the exact related source snapshot where needed, without an archive scan, and skip a source lookup when there is no live follow for it. Preserve startup replay, scope/lifecycle recheck, journal cursor/compaction proof, settings and connection holds, queued recovery and D19 behavior. Do not launch background source or settings sweeps over disk during pre-init, since the startup sweep reconciles persisted state once the work index has been seeded. Guard only pre-init background scheduling, keeping the existing direct helper behavior for callers and fixtures. Own viewer/app/project-follow.js, thread-work.js and the existing hook in hub.js, plus focused tests or the router entry if needed. The coordinator scratch prototype directory is listed in /tmp/wc-20356466d8cb-build/archive-full-probe.path; it is a read-only implementation reference, and scratch test files include temporary diagnostic instrumentation that must never be copied. Existing scoped baseline checks pass. Prototype passes the two named app-hub cases, all 50 checks in app-polling-index and app-scan-hot-paths, and all 46 follow checks. Run npm --prefix viewer test -- test/app-hub.test.js test/app-polling-index.test.js test/app-scan-hot-paths.test.js test/app-project-follow.test.js test/app-project-follow-delivery.test.js test/app-project-follow-recovery.test.js and report actual exits. If a case fails twice for the same reason, report instead of iterating. Deliver docs/plans/project-lead-thread-updates/reports/T21.md and result with any choices or 'none'.
