# Comparison groups remediation 4

Full run candidate `6ffad8161631642e785f71e96d61c8c8e1d6827c`. The Full run finished on this immutable checkout. Its unchanged suite summary and the separately confirmed baseline failure are in [COMPLETION.md](COMPLETION.md). Exact comparison commit `be105cff311f4e3129934264e79c6c69a27b378f` passed the matching isolated test.

GAP: Full viewer-node suite — `viewer/test/app-agents.test.js:304` “succession positions preserve handoffs, restart attribution and compact projection” fails in compact Agents data. The active succession position and session show `a removed account` where the existing full projection shows `Switched account`. A focused replay on the same candidate failed with that same comparison. At the comparison commit the same command and test passed.

Reproduction. `node --test --test-name-pattern='succession positions preserve handoffs, restart attribution and compact projection' viewer/test/app-agents.test.js`

### R4-1 · Preserve Compact Agents succession account attribution

Keep the existing agent graph's shared successor-session identity through comparison privacy projection. Retain all existing publication, comparison privacy and account attribution behavior.

Ownership. Application comparison/polling projection and focused fixtures.

Validation. `npm --prefix viewer test -- test/app-agents.test.js test/app-chat.test.js test/app-chat-wire.test.js test/app-session-history.test.js` and `git diff --check`.

Use the original GPT implementation provider. Lead session `wc-d1ba1ff177aa-lead`. Include exact focused output and one line per unbriefed choice or “none”. The retry verifier must carry the failed Full commit as picker base and name the failing test file.

GAP: Full viewer-browser suite — desktop `viewer/test/app-mockups.spec.js:1377`, “two versions sharing their first screen: switching to the earlier one updates the link in place and Back returns there,” failed at the exact Version 1 expectation on line 1401. The error context showed the generic thread picker after Back to thread, with no Mockups overlay. Twelve isolated runs of the same baseline test passed, so baseline treatment is unavailable.

### R4-2 · Initialize the exact picture return link before activation

Keep the existing exact comparison entry, legacy screenshot and Mockups version targets. Remove the navigation race rather than extending an assertion timeout.

Ownership. Picture return navigation and the existing affected browser fixture.

Validation. `npm --prefix viewer run test:browser -- test/app-mockups.spec.js test/app-screenshot-view.spec.js test/app-spot-comment.spec.js --grep 'full-size link follows the viewed version|comparison'`, including the initialization regression.

GAP: Full viewer-node suite — `viewer/test/app-post-verify.test.js:63` and `:171` fail on older unanswered start state. Confirmed cancellation leaves the verifier `ready` instead of `stopped`, and polling throws reading `comparison_build` from the missing legacy request body. The two exact isolated tests reproduce both failures on the candidate and both pass on the comparison commit.

### R4-3 · Preserve standalone cancellation of legacy unanswered starts

Recognize a planned comparison case only when a verifier or worker has its actual saved comparison binding. Keep exact build recovery and existing post-verification retirement behavior.

Ownership. Session reconciliation helper and narrow post-verification fixtures.

Validation. Existing post-verification and planned comparison launch, fallback and roster tests. Retain `viewer/test/app-post-verify.test.js` in the next independent verifier's brief.

GAP: Full machine suite — `machine/test/kimi-turns.test.js:88`, “fatal stop refuses input and waits for confirmed absence,” throws reading `get` from undefined in `MachineService.stop`. The focused fixture creates a service by prototype and does not initialize the constructor-owned start map. Exact isolated reproduction fails on `6ffad8161` and passes at `be105cff3`.

### R4-4 · Keep the fatal stop fixture consistent with service initialization

Preserve the production launch fence and retain every original fatal-stop assertion. Use the existing isolated Kimi fixture and initialize the state it needs.

Ownership. Machine Kimi test fixture and its narrow initialization path.

Validation. `bash machine/test/run.sh machine/test/service.test.js machine/test/kimi-turns.test.js` and `git diff --check`.

GAP: Full machine suite also timed out after 1,200,000 ms with `machine/test/win-service.test.js` active. The focused checkout passed the first two tests and stalled entering “stop and merge remove copies and archive waits for final reconciliation.” The same comparison-commit file passed all eight tests. The legacy standalone verifier Stop now waits for `win.onWorktreeRemoved`, which waits for the Windows stop task that this test releases only after Stop returns. The baseline removes the Linux checkout and schedules the Windows cleanup without delaying Stop.

### R4-5 · Preserve standalone Windows copy reconciliation timing

Restore the nonblocking standalone verifier Stop while keeping comparison custody and exact checkout retirement intact.

Ownership. Machine verifier retirement seam and focused Windows/cleanup fixtures.

Validation. `bash machine/test/run.sh machine/test/win-service.test.js machine/test/service.test.js machine/test/comparison-worker-cleanup.test.js` and `git diff --check`.
