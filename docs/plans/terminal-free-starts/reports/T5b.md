# T5b — first-message custody and refusal reasons

Base: `416fcce15f6e78d558e66077d7da4d65aee77303`. Code and tests: through `95b97d8a2`. The lead granted the narrow changes to `viewer/app/sessions.js` and `machine/lib/native/tools.js`; both correct earlier tasks at their owners, in cause-noted commits `e78025935`, `313b806fe` and `defcded80`. The explicit confirmation field is a follow-up because the enqueue fix had already been committed when its grant arrived. The restored patch is `19dcdf8aa`.

The worker's question about whether the new lead instruction excludes records with `first_message` or `worktree` is still open. This report records the current implementation, which uses `launch_confirmed` alone in accordance with the original item 3, and must not be submitted as a result until that question is answered.

## Work items

| # | Evidence |
|---|---|
| 1 | `viewer/app/threads.js:335` loads and catches the failed start under `hub.withThread`; `:168` queues and `:174` saves the same thread while the lock is held. |
| 2 | `viewer/app/threads.js:150` deduplicates `_base_held`; `:345` and `:559` do not create an additional failed record on `baseProblem`. `:548` resolves bases before the start try as before: the board lane has moved, but the thread still has `stub: true` and no session at that point. The base-failure attempt itself is the pre-existing failed session, not an extra record from `keepFailedFirst`. |
| 3 | `viewer/app/sessions.js:1300` and `:1439` initialize false for ordinary leads without overwriting true. `viewer/app/threads.js:180` requires every lead to have exactly false, and `:181` permits any non-live state. Historical missing fields, confirmed leads, and a true value remain ineligible. The worktree/first_message clarification is open as noted above. |
| 4 | `viewer/app/sessions.js:1305` and `:1436` enqueue the prepared entry before the corresponding save; `:1804` suppresses duplicates and `:1814`, `:1819`, `:1822` retain continuation, association and `user_at`. The fallback uses the same option at `viewer/app/threads.js:168`. |
| 5 | `viewer/app/assistant-actions.js:201` and `viewer/app/project-lead-actions.js:514` set `_throw_start_error` internally; `viewer/app/routes.js:1396` drops it from browser creation and `:1833` constructs the open input. Package opens call ordinary `openStub` at `viewer/app/packages.js:683`; its old tests that expected an error or zero records are listed under Validation. |
| 6 | The existing drain retains `unsentFirst` at `viewer/app/threads.js:683` and drops old restart notes at `:684`; `:876`–`:883` refuse restart before moving queues when stop cannot be confirmed. |
| 7 | `viewer/test/app-hub-delivery.test.js:339` and `:514` assert saved thread, error, one message and no machine launch; `:865` retains the helper 409. `viewer/test/app-new-thread.test.js:1024` checks a pre-save 409 with no saved thread. |
| 8 | `machine/lib/native/tools.js:807` normalizes the marked hub error body once before existing classification and safe filtering. `viewer/test/app-planning-remote-single.test.js:1239` runs actual hub and machine HTTP through Codex adapter, MCP client and Pi extension; it injects an unmarked 409 and 500 at the isolated machine-to-hub link. |

## Required tests

| # | Evidence |
|---|---|
| 1 | `viewer/test/app-new-thread.test.js:911`: first message, failed record/reason, no `lead_start_error`, and exactly-once delivery after Restart. |
| 2 | `viewer/test/app-new-thread.test.js:949`: upload and attachment message after failure, delivered after Restart. |
| 3 | `viewer/test/app-new-stub.test.js:467`: prepared saved-idea context and tracking record survive Restart exactly once. |
| 4 | `viewer/test/app-new-thread.test.js:911`: first and later messages delivered once, in order. |
| 5 | `viewer/test/app-new-thread.test.js:987`: lost Restart reply, second Restart, settlement and once-only delivery. |
| 6 | `viewer/test/app-restart-routing.test.js:791`: real second Hub on the same state while first start is held, absent lead, later message and both deliveries in order. The lead identified that submitted text has a hidden follow-through block; `:848` strips that block for the assertion. Removing launch state or the first queue item makes the test fail. |
| 7 | `viewer/test/app-new-thread.test.js:436` and `viewer/test/app-new-stub.test.js:434`: one held entry, no additional failed record, and exactly-once delivery after replacing the missing branch. |
| 8 | `viewer/test/app-new-thread.test.js:1009` covers a successful first start; `:760` covers account waiting and retry with one entry and tracking record. |
| 9 | `viewer/test/app-new-thread.test.js:1024`: 400 invalid project and 409 disconnected project both fail before save and leave no thread. |
| 10 | `viewer/test/assistant.test.js:295`: error answer with saved thread and queued first message. |
| 11 | `viewer/test/app-project-delegation.test.js:2383`: failed project-lead idea open keeps context and throws; `viewer/test/app-new-thread.test.js:976` and `viewer/test/app-new-stub.test.js:505` reject browser injection of the internal option. |
| 12 | `viewer/test/app-new-thread.test.js:949`: upload and message both accepted before first launch and both refused after a launched lead ends. `:939` also checks historical and confirmed records. |
| 13 | `viewer/test/app-restart-queue.test.js:1599`: unknown old-lead stop preserves the queue and starts no new lead; confirmed stop then moves it once. |
| 14 | `viewer/test/app-new-thread.test.js:911` and `:1009`: failed and successful starts in the terminal fixture. |
| 15 | `viewer/test/app-hub-delivery.test.js:339`, `:514`, `:865`; the pre-save 409 is `viewer/test/app-new-thread.test.js:1024`. |
| 16 | `viewer/test/app-planning-remote-single.test.js:1239`: real hub/machine refusal reaches Codex, MCP and Pi; unmarked 409 and 500 stay unknown. `machine/test/native-runner.test.js:5673` covers an already-refused done card, hidden unmarked detail and credential filtering. |

## Mutation checks

Each new test's behavior was broken and observed failing before restoration: first-start route admission, idea-context drain, duplicate base holding, browser option filtering, agent error option, lost-restart settlement, pre-save admission, explicit launch state, repeated failed attempts, enqueue timestamp and deduplication, continuation and consent association, and real hub reason forwarding. A separate mutation returned an incorrect redaction sentence without printing the planted credential; its test failed. The reopened-hub gate was initially stopped after two fixture attempts; the lead diagnosed hidden tracking text and explicitly resumed it.

## Choices

- `viewer/app/threads.js`: the pre-admission failure creates a synthetic failed lead with an explicit false confirmation and uses the same queue owner as a dispatched start.
- `viewer/app/threads.js`: `firstStartQueueTarget` accepts false regardless of saved `worktree` or `first_message`; this is the original brief's rule and is pending the lead's clarification of a later conflicting instruction.
- `viewer/app/sessions.js`: `_entry` carries an already-prepared queue entry; deduplication occurs before any normal enqueue side effects. This is the lead-granted interface.
- `viewer/app/assistant-actions.js`, `project-lead-actions.js` and `routes.js`: `_throw_start_error` is the single internal option; both browser routes construct or filter their input.
- `viewer/test/app-new-thread.test.js`: the pre-save conflict uses a disconnected project; tests of continuation and association seed an existing offer and interrupted request.
- `viewer/test/app-restart-routing.test.js`: a second in-process Hub reads the same state while the first launch is held; the fake machine returns unsupported lead-input, accepts submits, and strips hidden follow-through text only for comparison.
- `viewer/test/app-planning-remote-single.test.js`: the real machine and hub are connected to Codex's adapter, MCP stdio and Pi's extension via a scoped local runner socket; a local fault server supplies the unmarked and 500 responses. No model turn is used.

## Validation

The required checks below ran on `95b97d8a2`, except the planning and native runs on `5334e72dc` (the only later code change adds the pre-save test). The picker-selected viewer run on `95b97d8a2` uses its content cache; 116 files were cached, two passed and three out-of-scope files failed. Earlier on `5334e72dc` the same selection ran 69 files, cached 49 and failed the same three. Each outside file was rerun alone on `5334e72dc`: package 68/72, live restart 130/131, board 13/15. The lead was notified. The package/live-restart and one board expectation require the old error or no lead record, while the new Spec returns a thread and saves a failed lead; the second board failure is the archive visibility assertion and needs the lead's review. The outside files were not changed. No browser suite or full run was run, as directed.

`npm --prefix viewer test -- test/app-new-thread.test.js test/app-new-stub.test.js test/app-restart-routing.test.js test/app-restart-queue.test.js test/app-hub-delivery.test.js test/app-project-delegation.test.js test/assistant.test.js`

```text
exit 0
ok 270 - sign-in notices: (3) initial vs later diagnosis, (12) assistant restart, (13) opt-out and public payload privacy
  ---
  duration_ms: 112.371702
  type: 'test'
  ...
# Subtest: sign-in notices: a sign-in card and another needs card in one save get their own notices, once
ok 271 - sign-in notices: a sign-in card and another needs card in one save get their own notices, once
  ---
  duration_ms: 0.368156
  type: 'test'
  ...
# Subtest: completion notices are scoped, ordered and do not backfill after opt-out
ok 272 - completion notices are scoped, ordered and do not backfill after opt-out
  ---
  duration_ms: 0.712046
  type: 'test'
  ...
# Subtest: package finish notices cover new finish, stopped, re-finish, disabled interval, historical startup, closing replay, member notices, and privacy
ok 273 - package finish notices cover new finish, stopped, re-finish, disabled interval, historical startup, closing replay, member notices, and privacy
  ---
  duration_ms: 151.501683
  type: 'test'
  ...
# Subtest: assistant notice index avoids archive scans on 304 and invalidates on cross-thread writes/deletions with unseeded fallback
ok 274 - assistant notice index avoids archive scans on 304 and invalidates on cross-thread writes/deletions with unseeded fallback
  ---
  duration_ms: 10.923633
  type: 'test'
  ...
# Subtest: assistant notice index streaming startup seed preserves concurrent writes/deletes without buffering archive
ok 275 - assistant notice index streaming startup seed preserves concurrent writes/deletes without buffering archive
  ---
  duration_ms: 3.14518
  type: 'test'
  ...
# Subtest: assistant start passes a chosen base to the thread and its lead, and none without one
ok 276 - assistant start passes a chosen base to the thread and its lead, and none without one
  ---
  duration_ms: 99.632318
  type: 'test'
  ...
# Subtest: assistant start takes alias:branch for several repositories and refuses bad bases before creating anything
ok 277 - assistant start takes alias:branch for several repositories and refuses bad bases before creating anything
  ---
  duration_ms: 36.09906
  type: 'test'
  ...
# Subtest: assistant start sends every --base as an array and refuses one without a value
ok 278 - assistant start sends every --base as an array and refuses one without a value
  ---
  duration_ms: 4.12036
  type: 'test'
  ...
# Subtest: retired cards are silent and Restart lead remains a notice
ok 279 - retired cards are silent and Restart lead remains a notice
  ---
  duration_ms: 0.812478
  type: 'test'
  ...
# Subtest: only an unqueued first lead start failure retains its notice
ok 280 - only an unqueued first lead start failure retains its notice
  ---
  duration_ms: 0.583108
  type: 'test'
  ...
# Subtest: first start excludes saved ideas, imports, and sent user messages
ok 281 - first start excludes saved ideas, imports, and sent user messages
  ---
  duration_ms: 0.273164
  type: 'test'
  ...
1..281
# tests 301
# suites 1
# pass 301
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 18602.902058
```

`npm --prefix viewer test -- test/app-planning-remote-single.test.js`

```text
exit 0
  ---
  duration_ms: 11734.417325
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41127
# Subtest: a native lead shares a workspace file and its replacement builder inherits only a registered image
ok 28 - a native lead shares a workspace file and its replacement builder inherits only a registered image
  ---
  duration_ms: 2861.434374
  type: 'test'
  ...
# machine service listening on 127.0.0.1:37537
# machine: launch hop=machine-start action=start attempt=strict elapsed_ms=1 outcome=terminal-refusal
# Subtest: strict native pilot refuses an ineligible drafter without opening a terminal
ok 29 - strict native pilot refuses an ineligible drafter without opening a terminal
  ---
  duration_ms: 1788.641826
  type: 'test'
  ...
# machine service listening on 127.0.0.1:39907
# Subtest: a stream reviewer reports committed evidence to the lead
ok 30 - a stream reviewer reports committed evidence to the lead
  ---
  duration_ms: 1748.738456
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35947
# Subtest: a stream reviewer reports committed evidence to the lead across repositories
ok 31 - a stream reviewer reports committed evidence to the lead across repositories
  ---
  duration_ms: 1742.2218
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43687
# Subtest: a stream mapper reports committed evidence to the lead
ok 32 - a stream mapper reports committed evidence to the lead
  ---
  duration_ms: 1545.886641
  type: 'test'
  ...
# machine service listening on 127.0.0.1:36805
# Subtest: a stream mapper reports committed evidence to the lead across repositories
ok 33 - a stream mapper reports committed evidence to the lead across repositories
  ---
  duration_ms: 1731.151912
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43769
# Subtest: a stream designer reports committed evidence to the lead
ok 34 - a stream designer reports committed evidence to the lead
  ---
  duration_ms: 1518.203668
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43391
# Subtest: a stream designer reports committed evidence to the lead across repositories
ok 35 - a stream designer reports committed evidence to the lead across repositories
  ---
  duration_ms: 1715.483368
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33815
# machine: launch hop=machine-forward action=start attempt=refused-build elapsed_ms=5 outcome=terminal-refusal
# machine: launch hop=machine-forward action=start attempt=refused-build elapsed_ms=2 outcome=terminal-refusal
# machine: launch hop=machine-forward action=start attempt=refused-build elapsed_ms=2 outcome=terminal-refusal
# Subtest: hub refusals reach Codex, MCP and Pi through the machine service
ok 36 - hub refusals reach Codex, MCP and Pi through the machine service
  ---
  duration_ms: 658.969905
  type: 'test'
  ...
1..36
# tests 36
# suites 0
# pass 36
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 138105.753768
```

`node --test machine/test/native-runner.test.js`

```text
exit 0
ok 147 - owner distinguishes stopped startup from an unconfirmed startup
  ---
  duration_ms: 31.299697
  type: 'test'
  ...
# Subtest: a definite build startup failure settles its saved receipt
ok 148 - a definite build startup failure settles its saved receipt
  ---
  duration_ms: 8.20096
  type: 'test'
  ...
# Subtest: a replacement verifier stopped while starting keeps its retired receipt
ok 149 - a replacement verifier stopped while starting keeps its retired receipt
  ---
  duration_ms: 7.189021
  type: 'test'
  ...
# Subtest: a replacement verifier stopped while starting keeps its starting receipt
ok 150 - a replacement verifier stopped while starting keeps its starting receipt
  ---
  duration_ms: 5.89027
  type: 'test'
  ...
# Subtest: native tool reasons are filtered before truncation and uncertain writes are stable
ok 151 - native tool reasons are filtered before truncation and uncertain writes are stable
  ---
  duration_ms: 3.300847
  type: 'test'
  ...
# Subtest: uncertain tool replies and disposition reminders preserve their evidence
ok 152 - uncertain tool replies and disposition reminders preserve their evidence
  ---
  duration_ms: 24.731757
  type: 'test'
  ...
# Subtest: Codex MCP and Pi relay native tool failure text
ok 153 - Codex MCP and Pi relay native tool failure text
  ---
  duration_ms: 111.263386
  type: 'test'
  ...
# Subtest: an unanswered steer releases its slot when its turn settles
ok 154 - an unanswered steer releases its slot when its turn settles
  ---
  duration_ms: 0.565434
  type: 'test'
  ...
# Subtest: uncertain input receipt reports its own settled turn from the saved journal
ok 155 - uncertain input receipt reports its own settled turn from the saved journal
  ---
  duration_ms: 7.766166
  type: 'test'
  ...
# Subtest: a silent Codex steer cannot block the prompt after that turn settles
ok 156 - a silent Codex steer cannot block the prompt after that turn settles
  ---
  duration_ms: 138.148661
  type: 'test'
  ...
# Subtest: settle-start confirms a running native owner without a saved session in one call
ok 157 - settle-start confirms a running native owner without a saved session in one call
  ---
  duration_ms: 304.218923
  type: 'test'
  ...
# Subtest: settle-start returns unknown promptly when a running native owner never confirms stop
ok 158 - settle-start returns unknown promptly when a running native owner never confirms stop
  ---
  duration_ms: 237.922132
  type: 'test'
  ...
1..158
# tests 158
# suites 0
# pass 158
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 27296.132017
```

`node test-support/pick-tests.js --base 416fcce15f6e78d558e66077d7da4d65aee77303`

```text
exit 0
node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node -- viewer/test/app-activity.test.js viewer/test/app-agy-balancer.test.js viewer/test/app-agy-succession.test.js viewer/test/app-archive-confirmed-gaps.test.js viewer/test/app-archive-confirmed.test.js viewer/test/app-asides.test.js viewer/test/app-auto-merge.test.js viewer/test/app-auto-update.test.js viewer/test/app-balancer.test.js viewer/test/app-base-switch.test.js viewer/test/app-chat.test.js viewer/test/app-check-card.test.js viewer/test/app-codex-missed-turn-end.test.js viewer/test/app-codex-stop.test.js viewer/test/app-command-card.test.js viewer/test/app-compaction.test.js viewer/test/app-comparison-fallback.test.js viewer/test/app-comparison-launch-integration.test.js viewer/test/app-comparison-launch.test.js viewer/test/app-comparison-publication-integration.test.js viewer/test/app-comparison-verifier-delivery.test.js viewer/test/app-comparison-workflow-integration.test.js viewer/test/app-comparisons.test.js viewer/test/app-durable-delivery-admission.test.js viewer/test/app-durable-lead-delivery.test.js viewer/test/app-edit-stub.test.js viewer/test/app-ended.test.js viewer/test/app-follow-through-consent.test.js viewer/test/app-follow-through-http.test.js viewer/test/app-follow-through-publication.test.js viewer/test/app-follow-through-quota.test.js viewer/test/app-follow-through-restart.test.js viewer/test/app-follow-through.test.js viewer/test/app-follow-up-recovery.test.js viewer/test/app-follow-up-reservation.test.js viewer/test/app-gallery-recovery.test.js viewer/test/app-gallery.test.js viewer/test/app-handoff-import.test.js viewer/test/app-handoff-restart.test.js viewer/test/app-handoff.test.js viewer/test/app-harnesses.test.js viewer/test/app-hub-delivery.test.js viewer/test/app-hub-planning-typing.test.js viewer/test/app-hub-runtime.test.js viewer/test/app-idle-backstop.test.js viewer/test/app-internal-agents.test.js viewer/test/app-kimi-hub.test.js viewer/test/app-lead-messages.test.js viewer/test/app-lead-receipt-limits.test.js viewer/test/app-lead-succession-init.test.js viewer/test/app-lead-succession-routing.test.js viewer/test/app-lead-succession.test.js viewer/test/app-live-restart.test.js viewer/test/app-merged.test.js viewer/test/app-message-start-core.test.js viewer/test/app-message-start-recovery.test.js viewer/test/app-message-start.test.js viewer/test/app-mockup-access.test.js viewer/test/app-native-history.test.js viewer/test/app-native-pilot.test.js viewer/test/app-native-special.test.js viewer/test/app-new-stub.test.js viewer/test/app-new-thread.test.js viewer/test/app-openrouter-hub.test.js viewer/test/app-packages.test.js viewer/test/app-planning-remote-single.test.js viewer/test/app-planning-split.test.js viewer/test/app-polling-admission.test.js viewer/test/app-polling-index.test.js viewer/test/app-post-verify.test.js viewer/test/app-pr-ci-wait.test.js viewer/test/app-project-delegation-ui.test.js viewer/test/app-project-delegation.test.js viewer/test/app-project-follow-delivery.test.js viewer/test/app-project-follow-recovery.test.js viewer/test/app-project-follow.test.js viewer/test/app-project-lead-helpers.test.js viewer/test/app-project-lead-parity.test.js viewer/test/app-project-schedule-delivery.test.js viewer/test/app-project-schedule-e2e.test.js viewer/test/app-project-schedule-routes.test.js viewer/test/app-project-tools-card.test.js viewer/test/app-project-tools.test.js viewer/test/app-queue-watchdog.test.js viewer/test/app-quiet.test.js viewer/test/app-remove-project.test.js viewer/test/app-repo-law.test.js viewer/test/app-report-retry.test.js viewer/test/app-restart-queue.test.js viewer/test/app-restart-routing.test.js viewer/test/app-round-start.test.js viewer/test/app-rounds.test.js viewer/test/app-scan-hot-paths.test.js viewer/test/app-session-history.test.js viewer/test/app-session-meta.test.js viewer/test/app-settings.test.js viewer/test/app-shared-tools-setting.test.js viewer/test/app-snapshot.test.js viewer/test/app-succession-policy.test.js viewer/test/app-switch.test.js viewer/test/app-thread-helpers.test.js viewer/test/app-thread-list.test.js viewer/test/app-thread-storage.test.js viewer/test/app-verification-options.test.js viewer/test/assistant.test.js viewer/test/branch-name.test.js viewer/test/char-hub-dispatch.test.js viewer/test/graph-auto-layout.test.js viewer/test/multi-repo-projects.test.js viewer/test/pi-project-lead-delivery.test.js viewer/test/problem-report.test.js viewer/test/project-board.test.js viewer/test/project-lead-attachment-history.test.js viewer/test/project-lead-handoffs.test.js viewer/test/project-lead-known-paths.test.js viewer/test/project-lead-memory.test.js viewer/test/project-lead.test.js viewer/test/report-default.test.js viewer/test/routes.test.js viewer/test/start-problems.test.js viewer/test/wc-cli.test.js
node test-support/supervised-run.js --timeout-ms 3600000 --label viewer-browser -- node test-support/cached-run.js --suite viewer-browser -- viewer/test/app-assistant-popup.spec.js viewer/test/app-message-start.spec.js viewer/test/app-project-lead.spec.js viewer/test/app-send-now.spec.js
node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine -- machine/test/comparison-exact-entrypoint.test.js machine/test/comparison-fallback.test.js machine/test/comparison-launch.test.js machine/test/comparison-runtime.test.js machine/test/comparison-worker-cleanup.test.js machine/test/comparison-worker-results.test.js machine/test/lead-input.test.js machine/test/name-guard.test.js machine/test/native-providers.test.js machine/test/native-runner.test.js machine/test/planning-sub-lead.test.js machine/test/project-lead-delegation.test.js machine/test/session-compaction.test.js machine/test/switch-http.test.js
```

`picker-selected viewer Node command (first line printed above)`

```text
exit 1
  duration_ms: 124.056387
  type: 'test'
  ...
# Subtest: a start-problem placement refuses a live restart before stopping its lead
ok 104 - a start-problem placement refuses a live restart before stopping its lead
  ---
  duration_ms: 7.631341
  type: 'test'
  ...
# Subtest: a program becoming unavailable after the stop leaves one waiting card until restart succeeds
ok 105 - a program becoming unavailable after the stop leaves one waiting card until restart succeeds
  ---
  duration_ms: 47.034767
  type: 'test'
  ...
# Subtest: live restart drops an inherited blocked Antigravity pool for a usable AI
ok 106 - live restart drops an inherited blocked Antigravity pool for a usable AI
  ---
  duration_ms: 92.776867
  type: 'test'
  ...
# Subtest: quota alone leaves a live restart waiting after its original lead stops
ok 107 - quota alone leaves a live restart waiting after its original lead stops
  ---
  duration_ms: 13.578893
  type: 'test'
  ...
1..107
# tests 131
# suites 0
# pass 130
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 6900.651333
  FAIL viewer/test/app-packages.test.js (exit 1, 12.3s) [3/5]
ok 68 - a member Archive notice is withheld until ownership resolves, then sent once
  ---
  duration_ms: 0.356173
  type: 'test'
  ...
# Subtest: a coordinator record with no persisted session or queue lists still takes its member Archive notice once
ok 69 - a coordinator record with no persisted session or queue lists still takes its member Archive notice once
  ---
  duration_ms: 0.353578
  type: 'test'
  ...
# stall {"thread":"113494ba7899","at":"2026-12-28T04:58:00.500Z","session":"wc-113494ba7899-lead","reason":"ended","step":0,"outcome":"reported"}
# stall {"thread":"932d90a0a9ed","at":"2026-12-28T04:58:00.501Z","session":"wc-932d90a0a9ed-lead","reason":"ended","step":0,"outcome":"reported"}
# Subtest: R21 a member archived during an unresolved export settles locally, and one restart yields one Archive outcome
ok 70 - R21 a member archived during an unresolved export settles locally, and one restart yields one Archive outcome
  ---
  duration_ms: 723.983221
  type: 'test'
  ...
# Subtest: R21b the last member is archived while its export is in flight; its exact rejection settles locally and one restart yields one Archive outcome
ok 71 - R21b the last member is archived while its export is in flight; its exact rejection settles locally and one restart yields one Archive outcome
  ---
  duration_ms: 805.562911
  type: 'test'
  ...
# Subtest: R22 an away member and a concurrent in-flight reconcile never count an unresolved member
ok 72 - R22 an away member and a concurrent in-flight reconcile never count an unresolved member
  ---
  duration_ms: 133.520072
  type: 'test'
  ...
1..72
# tests 72
# suites 0
# pass 68
# fail 4
# cancelled 0
# skipped 0
# todo 0
# duration_ms 12238.187661
  PASS viewer/test/app-hub-delivery.test.js (15.5s) [4/5]
  PASS viewer/test/app-new-thread.test.js (20.3s) [5/5]
[cache] viewer-node: 2 passed, 3 failed, 116 cached
```

`picker-selected machine command for tools.js (third line of the earlier tools.js picker)`

```text
exit 0
[cache] machine: 1/11 cached (1 via executed-code match) (~1.1s CPU saved), 10 to run
  PASS machine/test/comparison-worker-cleanup.test.js (0.6s) [1/10]
  PASS machine/test/comparison-fallback.test.js (1.5s) [2/10]
  PASS machine/test/comparison-exact-entrypoint.test.js (1.7s) [3/10]
  PASS machine/test/name-guard.test.js (1.9s) [4/10]
  PASS machine/test/native-providers.test.js (3.4s) [5/10]
  PASS machine/test/project-lead-delegation.test.js (4.9s) [6/10]
  PASS machine/test/planning-sub-lead.test.js (5.5s) [7/10]
  PASS machine/test/comparison-launch.test.js (7.2s) [8/10]
  PASS machine/test/comparison-runtime.test.js (10.2s) [9/10]
  PASS machine/test/native-runner.test.js (38.7s) [10/10]
[cache] machine: 10 passed, 0 failed, 1 cached
```

`npm --prefix viewer test -- test/app-packages.test.js`

```text
exit 1
ok 61 - R17 startup replaces a stale historical stamp and keeps an equivalent historical repost
  ---
  duration_ms: 437.26219
  type: 'test'
  ...
# Subtest: R18 confirmation interrupted before recompute recovers on restart
ok 62 - R18 confirmation interrupted before recompute recovers on restart
  ---
  duration_ms: 534.27887
  type: 'test'
  ...
# Subtest: R19 transiently blocked unopened dependents wake exactly once on reconciliation
ok 63 - R19 transiently blocked unopened dependents wake exactly once on reconciliation
  ---
  duration_ms: 18.810081
  type: 'test'
  ...
# Subtest: R20 no duplicate finish on replay and stale package_done refuses after re-finish including archive gate
ok 64 - R20 no duplicate finish on replay and stale package_done refuses after re-finish including archive gate
  ---
  duration_ms: 108.414673
  type: 'test'
  ...
# Subtest: an edited roadmap item starts with its current scope after an unlinked stub was saved
ok 65 - an edited roadmap item starts with its current scope after an unlinked stub was saved
  ---
  duration_ms: 76.277852
  type: 'test'
  ...
# Subtest: an archived member counts as Archived only once no export, import or undo can change its ownership
ok 66 - an archived member counts as Archived only once no export, import or undo can change its ownership
  ---
  duration_ms: 0.451295
  type: 'test'
  ...
# Subtest: a coordinator export carries a member as archived only when its ownership is settled
ok 67 - a coordinator export carries a member as archived only when its ownership is settled
  ---
  duration_ms: 0.840752
  type: 'test'
  ...
# Subtest: a member Archive notice is withheld until ownership resolves, then sent once
ok 68 - a member Archive notice is withheld until ownership resolves, then sent once
  ---
  duration_ms: 0.295897
  type: 'test'
  ...
# Subtest: a coordinator record with no persisted session or queue lists still takes its member Archive notice once
ok 69 - a coordinator record with no persisted session or queue lists still takes its member Archive notice once
  ---
  duration_ms: 0.304193
  type: 'test'
  ...
# Subtest: R21 a member archived during an unresolved export settles locally, and one restart yields one Archive outcome
ok 70 - R21 a member archived during an unresolved export settles locally, and one restart yields one Archive outcome
  ---
  duration_ms: 623.125962
  type: 'test'
  ...
# Subtest: R21b the last member is archived while its export is in flight; its exact rejection settles locally and one restart yields one Archive outcome
ok 71 - R21b the last member is archived while its export is in flight; its exact rejection settles locally and one restart yields one Archive outcome
  ---
  duration_ms: 597.188257
  type: 'test'
  ...
# Subtest: R22 an away member and a concurrent in-flight reconcile never count an unresolved member
ok 72 - R22 an away member and a concurrent in-flight reconcile never count an unresolved member
  ---
  duration_ms: 86.713218
  type: 'test'
  ...
1..72
# tests 72
# suites 0
# pass 68
# fail 4
# cancelled 0
# skipped 0
# todo 0
# duration_ms 9964.050929
```

`npm --prefix viewer test -- test/app-live-restart.test.js`

```text
exit 1
    # Subtest: ended lead, archive
    ok 3 - ended lead, archive
      ---
      duration_ms: 28.469289
      type: 'test'
      ...
# stall {"thread":"t1","at":"2026-12-28T04:55:39.061Z","session":"wc-t1-lead","reason":"ended","step":0,"outcome":"reported"}
# stall {"thread":"t1","at":"2026-12-28T04:55:39.061Z","session":"wc-t1-lead","reason":"ended","step":2,"outcome":"card"}
    # Subtest: ended lead, archive-confirmed
    ok 4 - ended lead, archive-confirmed
      ---
      duration_ms: 28.259498
      type: 'test'
      ...
    1..4
ok 102 - Archive closes the Restart lead card and a press waiting for admission starts nothing
  ---
  duration_ms: 113.403628
  type: 'test'
  ...
# stall {"thread":"t1","at":"2026-12-28T04:55:39.090Z","session":"wc-t1-lead","reason":"ended","step":0,"outcome":"reported"}
# stall {"thread":"t1","at":"2026-12-28T04:55:39.090Z","session":"wc-t1-lead","reason":"ended","step":2,"outcome":"card"}
# stall {"thread":"t1","at":"2026-12-28T04:55:39.090Z","session":"wc-t1-lead","reason":"ended","step":2,"outcome":"cleared","cause":"replaced"}
# Subtest: Restart lead C9: an ended lead waits for a slot, closes on success and can retry failure
    # Subtest: slot start succeeds
    ok 1 - slot start succeeds
      ---
      duration_ms: 31.429594
      type: 'test'
      ...
# stall {"thread":"t1","at":"2026-12-28T04:55:39.121Z","session":"wc-t1-lead","reason":"ended","step":0,"outcome":"reported"}
# stall {"thread":"t1","at":"2026-12-28T04:55:39.121Z","session":"wc-t1-lead","reason":"ended","step":2,"outcome":"card"}
# stall {"thread":"t1","at":"2026-12-28T04:55:39.121Z","session":"wc-t1-lead-2","reason":"startup","step":0,"outcome":"reported"}
# stall {"thread":"t1","at":"2026-12-28T04:55:39.121Z","session":"wc-t1-lead","reason":"ended","step":2,"outcome":"cleared","cause":"replaced"}
# stall {"thread":"t1","at":"2026-12-28T04:55:39.121Z","session":"wc-t1-lead-2","reason":"startup","step":2,"outcome":"cleared","cause":"replaced"}
    # Subtest: slot start fails
    ok 2 - slot start fails
      ---
      duration_ms: 64.300983
      type: 'test'
      ...
    1..2
ok 103 - Restart lead C9: an ended lead waits for a slot, closes on success and can retry failure
  ---
  duration_ms: 96.167344
  type: 'test'
  ...
# Subtest: a start-problem placement refuses a live restart before stopping its lead
ok 104 - a start-problem placement refuses a live restart before stopping its lead
  ---
  duration_ms: 6.89569
  type: 'test'
  ...
# Subtest: a program becoming unavailable after the stop leaves one waiting card until restart succeeds
ok 105 - a program becoming unavailable after the stop leaves one waiting card until restart succeeds
  ---
  duration_ms: 26.379002
  type: 'test'
  ...
# Subtest: live restart drops an inherited blocked Antigravity pool for a usable AI
ok 106 - live restart drops an inherited blocked Antigravity pool for a usable AI
  ---
  duration_ms: 74.506077
  type: 'test'
  ...
# Subtest: quota alone leaves a live restart waiting after its original lead stops
ok 107 - quota alone leaves a live restart waiting after its original lead stops
  ---
  duration_ms: 8.893289
  type: 'test'
  ...
1..107
# tests 131
# suites 0
# pass 130
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 4854.842664
```

`npm --prefix viewer test -- test/project-board.test.js`

```text
exit 1
  ...
# Subtest: agent start and failed launch retain up next; failed stub launch moves to active
not ok 6 - agent start and failed launch retain up next; failed stub launch moves to active
  ---
  duration_ms: 63.461213
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w57/viewer/test/project-board.test.js:122:1'
  failureType: 'testCodeFailure'
  error: 'Missing expected rejection.'
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  operator: 'rejects'
  stack: |-
    async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w57/viewer/test/project-board.test.js:135:3)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# Subtest: explicit and automatic group state survives board operations
ok 7 - explicit and automatic group state survives board operations
  ---
  duration_ms: 33.01842
  type: 'test'
  ...
# Subtest: setThreadBoard and setThreadLane preserve explicit choices and handle deleted groups
ok 8 - setThreadBoard and setThreadLane preserve explicit choices and handle deleted groups
  ---
  duration_ms: 17.133557
  type: 'test'
  ...
# Subtest: board visibility defaults for new and existing entries and normalizes stored values
ok 9 - board visibility defaults for new and existing entries and normalizes stored values
  ---
  duration_ms: 19.283389
  type: 'test'
  ...
# Subtest: lane visibility persists toggles including all unchecked and re-enabled
ok 10 - lane visibility persists toggles including all unchecked and re-enabled
  ---
  duration_ms: 12.300581
  type: 'test'
  ...
# Subtest: lane visibility rejects invalid lanes and non-boolean values
ok 11 - lane visibility rejects invalid lanes and non-boolean values
  ---
  duration_ms: 12.532656
  type: 'test'
  ...
# Subtest: lane visibility is isolated per project
ok 12 - lane visibility is isolated per project
  ---
  duration_ms: 7.522772
  type: 'test'
  ...
# Subtest: lane visibility supports multi-repo projects
ok 13 - lane visibility supports multi-repo projects
  ---
  duration_ms: 17.202179
  type: 'test'
  ...
# Subtest: auto-only moves place eligible stubs and skip existing choices or opened threads
ok 14 - auto-only moves place eligible stubs and skip existing choices or opened threads
  ---
  duration_ms: 32.406898
  type: 'test'
  ...
# Subtest: auto-only moves validate their flag and group combinations
ok 15 - auto-only moves validate their flag and group combinations
  ---
  duration_ms: 11.058471
  type: 'test'
  ...
1..15
# tests 15
# suites 0
# pass 13
# fail 2
# cancelled 0
# skipped 0
# todo 0
# duration_ms 1363.032736
```

Failure excerpts from `packages-final-rerun.log`:

```text
not ok 20 - 13 open reuses an unstarted member and refuses a member with a session
  ---
  duration_ms: 41.716866
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w57/viewer/test/app-packages.test.js:357:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:

    1 !== 0

  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 0
  actual: 1
  operator: 'strictEqual'
not ok 21 - 14 failed member start recovers by ordinary restart with stub summary
  ---
  duration_ms: 45.418972
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w57/viewer/test/app-packages.test.js:373:1'
  failureType: 'testCodeFailure'
  error: 'Expected "actual" to be strictly unequal to: 200'
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 200
  actual: 200
  operator: 'notStrictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w57/viewer/test/app-packages.test.js:378:76)
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Test.run (node:internal/test_runner/test:1054:7)
not ok 49 - R7 restart after a saved link succeeds with no session, a reopened prerequisite and newer unconfirmed roadmap
  ---
  duration_ms: 92.103001
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w57/viewer/test/app-packages.test.js:1128:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:

    1 !== 0

  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 0
  actual: 1
  operator: 'strictEqual'
not ok 51 - R9 linked start with zero sessions blocks coordinator archive
  ---
  duration_ms: 50.478293
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w57/viewer/test/app-packages.test.js:1177:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:

    1 !== 0

  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 0
  actual: 1
  operator: 'strictEqual'
```

Failure excerpts from `live-final-rerun.log`:

```text
not ok 94 - the first start still returns its error before the user message is queued
  ---
  duration_ms: 13.642674
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w57/viewer/test/app-live-restart.test.js:3983:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly deep-equal:
    + actual - expected

      {
        body: {
    +     archived: false,
    +     asides: [],
    +     cards: [],
    +     cli: 'claude',
```

Failure excerpts from `board-final-rerun.log`:

```text
not ok 3 - browser stub lane is protected, opening preserves group and archive hides placement
  ---
  duration_ms: 314.670021
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w57/viewer/test/project-board.test.js:62:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:

    true !== false

  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: false
  actual: true
  operator: 'strictEqual'
not ok 6 - agent start and failed launch retain up next; failed stub launch moves to active
  ---
  duration_ms: 63.461213
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w57/viewer/test/project-board.test.js:122:1'
  failureType: 'testCodeFailure'
  error: 'Missing expected rejection.'
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  operator: 'rejects'
  stack: |-
    async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w57/viewer/test/project-board.test.js:135:3)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# Subtest: explicit and automatic group state survives board operations
```
