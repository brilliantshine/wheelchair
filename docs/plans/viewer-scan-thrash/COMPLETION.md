---
slug: viewer-scan-thrash
date: 2026-12-10
implemented-by: "standard: three Claude Code helper agents of the sub-lead (claude-opus-5-5), T1 S2, T2 S4, T3 S1/S3/S7; built outside the hub with Collin's permission, relayed by the lead, because the hub could not start sessions"
verified-by: []
---

# Completion Report — Stop the viewer re-reading every thread

Written for a hostile reviewer: every claim checkable, no claim without evidence.

```yaml
verified-by: []
```

Base: origin/main `7f1ad0856` merged into the branch first (`43c864810`). File:line references are at the build tip.

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| S1 session name -> thread: parse `wc-<12hex>-`, `threadSnapshot`, membership check, `structuredClone`; fallback scan only for non-matching names | this run (T3) | `viewer/app/threads.js:161` | tests 1, 2, 3, 5, 6 in `viewer/test/app-scan-hot-paths.test.js` |
| S1 cross-thread message card uses the lookup, 404 -> 422 `no lead by that name` | this run (T3) | `viewer/app/cards.js:516-523` | test 7 |
| S2 new ThreadWork kinds (exact predicate copies; throwing predicate counts in) | this run (T1) | `viewer/app/thread-work.js:67` (`WORK_PREDICATES`) | test 20 in `viewer/test/app-thread-work.test.js` |
| S2 `snapshotsFor(hub, kind)` | this run (T1) | `viewer/app/thread-work.js:238` | tests 8-17 |
| S2 `pollWaiting` | this run (T1) | `viewer/app/threads.js:1438` | tests 8, 19 |
| S2 `releaseLimits` | this run (T1) | `viewer/app/sessions.js:3427` | tests 9, 19 |
| S2 `expireCommands` | this run (T1) | `viewer/app/hub.js:532` | tests 10, 19 |
| S2 `pollMerged` parts 1 and 2 | this run (T1) | `viewer/app/threads.js:1390` | tests 11, 19 |
| S2 `reconcileAll` (periodic) and `reconcileInto` without a scan | this run (T1) | `viewer/app/packages.js:263`, `:273`, `:488` | tests 11, 12, 19 |
| S2 `retryWaiting` arms (a)-(e) plus (f) the receipt loop main added | this run (T1, tests strengthened in T3) | `viewer/app/sessions.js:3354` | test 13 (a)-(f), 14, 19 |
| S2 `activeTurns` via `maybe_active`, newest-first | this run (T1) | `viewer/app/auto-update.js:5` | test 16 |
| S2 `machineSeen` via `project_lead_stop` | this run (T1) | `viewer/app/project-lead.js:390` | test 15 |
| S3 live-session counters via `has_live_session` | this run (T3) | `usage.js:912`, `settings.js:776`, `harnesses.js:20`, `balancer.js:153`, `:171`, `:212`, `succession-policy.js:85`, `usage-poll.js:71`, `:81` | test 17; 13(a), 14 run the real balancer |
| S3 `listLeads` (non_archived, newest-updated sort), `reachTarget`, `commandOutcome`, project-switch title, assistant-actions | this run (T3) | `peers.js:48`, `peers.js:18`, `cards.js:896`, `routes.js` (project-switch status), `assistant-actions.js` | test 18 |
| S3 `permitContext`, consultation `caller`, `moveItems`, `saveWithLeadName` on `pollingThreads()` | this run (T3) | `cards.js:34`, `consultation.js`, `boards.js`, `hub.js` (`saveWithLeadName`) | existing suites (spec commands 2, 3) |
| S4 rule 2 offload hidden context bodies >16 KiB, stand-in, `readSentBody` | this run (T2) | `viewer/app/session-briefs.js:257` (stand-in), `:298` (`compactRecord`); `viewer/app/state.js:566` | tests 21, 22, 24, 28 in `viewer/test/app-thread-storage.test.js` |
| S4 rule 1 drop duplicate `visible_text` | this run (T2) | `viewer/app/session-briefs.js:298` | test 23 |
| S4 rule 3 trim ended sessions after 10 min, sidecar `<id>.sessions.jsonl`, `readSessionHistory` | this run (T2) | `viewer/app/session-briefs.js:298`; `viewer/app/state.js:577` | test 24 |
| S4 rule 4 compact thread JSON | this run (T2) | `viewer/app/state.js:26` | test 25 |
| S4 migration in startup sweep; second sweep writes nothing | this run (T2) | `viewer/app/state.js` `compactThread` | test 25 |
| S4 `deleteThread` removes sidecar | this run (T2) | `viewer/app/state.js` `deleteThread` | test 26 |
| S4 strip `text_ref`/`text_bytes` from API output | this run (T2) | `viewer/app/routes.js:1102` (`withoutSentRefs`, used for non-lean `/threads` and `POST /threads/:id/open`); `viewer/app/follow-through-publication.js:218` | test 29 |
| S4 handoff export unchanged | this run (T2) | — | test 27 |
| S5 edge cases | this run | as in S4 (sidecar fsync before thread write; last line wins) | tests 24, 25 |
| S7 routers | this run (T3) | `viewer/AGENTS.md` rows for `app/thread-work.js`, `app/state.js`, `app/session-briefs.js` | read |

## Deviations from plan

- `retry_waiting` has a sixth arm, (f) `awaitingWaitingReceipt`. After the Spec was written, main added a loop to `retryWaiting` for sessions waiting on the reply to a start-from-waiting. Without this arm that loop would stop running. Test 13(f) covers it.
- `reconcileInto` also stops scanning on the startup path once the index is ready. Only `reconcileAll({startup: true})` keeps its own full scan.
- Rule 2 offloads an entry only when it carries a `[wc:context <kind>]` marker. An `[wc:init]` entry with no context marker stays inline, so its chat row does not change. Every producer today emits a marker.
- Process: the workers were the sub-lead's own Claude Code helper agents, not hub sessions, because the hub could not start sessions. Collin gave permission through the lead. No hub verifier has run yet.

## Routers

`viewer/AGENTS.md` changed in three rows. The `app/thread-work.js` row now names the new kinds and `snapshotsFor`. The `app/state.js` row now covers compact thread JSON, `readSentBody`, the sessions sidecar and `readSessionHistory`. The `app/session-briefs.js` row now says it also stores offloaded sent bodies (`compactRecord`). Minor gap: that row's kind list leaves out the older `follow_through` kind.

## Validation evidence

Spec validation commands, run by the sub-lead on the integrated tip `de25dade2`:

```
npm --prefix viewer test -- test/app-scan-hot-paths.test.js test/app-thread-storage.test.js test/app-thread-work.test.js test/app-polling-index.test.js test/app-snapshot.test.js
# tests 83 # pass 83 # fail 0
npm --prefix viewer test -- test/app-hub.test.js test/app-merged.test.js test/app-packages.test.js test/app-command-card.test.js test/app-auto-update.test.js test/multi-repo-projects.test.js test/assistant.test.js
# tests 433 # pass 433 # fail 0
npm --prefix viewer test -- test/app-balancer.test.js test/app-switch.test.js test/app-usage.test.js test/app-harnesses.test.js test/app-succession-policy.test.js test/app-lead-list.test.js test/project-board.test.js test/project-lead.test.js
# tests 306 # pass 306 # fail 0
npm --prefix viewer test -- test/app-session-history.test.js test/app-post-verify.test.js test/app-compaction.test.js test/app-chat-sent.test.js test/app-chat.test.js test/app-activity.test.js test/app-durable-lead-delivery.test.js test/app-follow-through-publication.test.js
# tests 229 # pass 229 # fail 0
npm --prefix viewer test -- test/app-handoff.test.js test/app-handoff-ops.test.js test/app-lead-succession.test.js test/app-lead-succession-init.test.js test/app-live-restart.test.js test/app-codex-stop.test.js test/app-follow-through-quota.test.js
# tests 242 # pass 242 # fail 0
```

Picker (`node test-support/pick-tests.js --base 7f1ad0856`): it printed two commands, both run on `de25dade2`:

```
node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node --test <133 viewer test files>
# tests 2319 # pass 2319 # fail 0 # cancelled 0  (exit 0)
node test-support/supervised-run.js --timeout-ms 1200000 --label machine -- node --test machine/test/lead-input.test.js machine/test/name-guard.test.js machine/test/service.test.js machine/test/session-compaction.test.js machine/test/switch-http.test.js
# tests 230 # pass 230 # fail 0 # cancelled 0  (exit 0)
```

Break checks reported by the helpers: with the old job code, all 15 T1 tests failed. With `viewer/app` reverted to the base, 10 of the T3 tests failed; test 2 passes on the old code by design. T2 made 15 single mutations, and each one failed at least one of tests 21-29.

**Check once built:** not run. It needs the migrating restart of the real `wheelchair-viewer` on hearth, which happens after merge and install from the canonical clone. Measure the viewer's disk reads, CPU and writes for 10 minutes afterwards. Reads should be near idle with no agent activity, and CPU and writes per event should be well below 50-62% CPU, 58-85 MB/s of reads and ~1.1 MB/s of writes. An isolated test server can't reproduce hearth's 423-file store, and the rules forbid modifying the real store, so this is left as a post-merge step.

### Full run and later checks

First full run, on `b3b78364a`. It did not pass:

```
commit b3b78364a3b4c6ae16a59983b46eb47694226a26
suite viewer-browser exit 1 seconds 1230
suite viewer-node exit 1 seconds 410
suite machine exit 1 seconds 756
suite test-support exit 0 seconds 78
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 18
suite install exit 0 seconds 91
suite sudo-helper exit 0 seconds 8
suite secret-helper exit 0 seconds 34
```

- viewer-node: 1 failure out of 2748. `app-planning-experience.test.js` "S4 answers during a held draft ... resumes after a lead restart" timed out waiting for delivery. It passes alone on the branch (1/1). Main has already given this test load-tolerant waits (`12558c7e4`). It has not been confirmed on main.
- machine: 1 failure out of 1503. `machine/test/screen.test.js` "marker mode and app umask preserve service umask" failed with ENOENT on a temporary umask file. No `machine/` code changed on this branch, and the file passes alone (46 pass, 0 fail).
- viewer-browser: 5 failures. On a targeted rerun, three of them passed. `app-threads.spec.js` "dead lead offers Restart" kept failing, and that was caused by this change. The shared test helper `test/helpers/app-threads-world.js` `patch` rewrote a thread file in place as compact JSON. Now that the hub also writes compact JSON, that rewrite could keep the same size within one coarse timestamp tick, so the hub's stat identity (ino, size, mtime, ctime) did not see the edit. The fix is in the helper (remediation below).

Second full run, on `94471c58c`:

```
commit 94471c58c9fc68fc80da7448f218b26b18119877
suite viewer-browser exit 1 seconds 1243
suite viewer-node exit 0 seconds 414
suite machine exit 0 seconds 754
suite test-support exit 0 seconds 78
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 18
suite install exit 0 seconds 88
suite sudo-helper exit 0 seconds 10
suite secret-helper exit 0 seconds 34
```

- viewer-browser: 1 failure out of 3205 tests (3147 passed, 57 skipped). It was `app-views.spec.js:1435`, "discovery refresh rejects superseded results and retries failures" (chromium). Rerun alone on `94471c58c` it passed 3 times out of 3 (both projects each time). This branch changes nothing in `viewer/pages/` or in that spec. It has not been confirmed on main, so strictly this run does not meet the passing bar.
- Every other suite exited 0.

Focused checks on later commits: None.

## Known gaps / residual risks

- No hub-started verifier has run, because the hub was down. The lead decides on verification.
- These are the Accepted Risks in PLAN.md: a hand edit to a thread file is missed by the new buckets until restart; a torn sidecar append; a late hook more than 10 minutes after a session ended.
- The first restart after install rewrites every thread file once, about 60 MB, archived threads included. Test 25 covers this on temp roots only.

## Remediation rounds

### Remediation 1 (full-run failure)

- The full-run failure in `app-threads.spec.js` "dead lead offers Restart" is fixed in `viewer/test/helpers/app-threads-world.js`. `patch` now writes pretty JSON, so its edit always changes the file size. After the fix the test passed in 3 of 3 runs, and all 57 files that use the helper passed (1907 passed, 15 skipped, 0 failed).
- Product note: a hand edit that keeps the same size and lands within one timestamp tick of a hub write can be missed by the cache. That falls under the Accepted Risk for external edits, and the compact format makes equal sizes more likely.
