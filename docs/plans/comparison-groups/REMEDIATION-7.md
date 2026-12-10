# Comparison groups remediation 7

Verification attempt 7 passed both independent verifiers (Claude and GPT) on `d3ff9cfdb68e61dd38c0ba262fa8f364df40b8fe`. The fourth Full run on that commit then failed only in the viewer Node suite, with two tests outside the comparison code. Every other suite passed, including the whole browser suite. The comparison commit is `be105cff311f4e3129934264e79c6c69a27b378f`. [COMPLETION.md](COMPLETION.md) records the summary and the baseline attempts. Neither failure reproduced on either commit: the whole viewer Node suite passed once on each (2,499 tests on the comparison commit, 2,566 on the candidate), and isolated repeats passed on both. Both failures match load-timing races, but neither was confirmed on main, so both are must-fix.

GAP: Full viewer-node suite — `viewer/test/lifecycle.test.js:342`, “a post-bind .server rename failure rolls back listener and record,” failed at line 346 with `Missing expected rejection.` The child exited 1 as expected, but a TCP connect to its freed port succeeded. In a parallel suite another test can bind a port that `freePort()` released, so the check races port reuse. Six isolated repeats passed on each commit.

GAP: Full viewer-node suite — `viewer/test/app-planning-experience.test.js:79`, “S4 answers during a held draft, adopts the corrected proposal, and resumes after a lead restart,” failed after 28 s in `until` (line 29) called from line 200: `wc-1c2efec4740d-lead never received Would I need an account for reminders?`. The fixed 20 s deadline in `until` expired under full-suite load. Four isolated repeats passed on the candidate and three on the comparison commit.

### R7-1 · Prove the lifecycle rollback without racing port reuse

Keep the exit code 1 and `.server` absence assertions. Replace the bare connect-must-fail check with one that still proves the failed server released its listener, but cannot be fooled by an unrelated process binding the freed port.

Ownership. `viewer/test/lifecycle.test.js` (that test and any helper it alone uses) and its task report.

Validation. `node --test viewer/test/lifecycle.test.js`, the exact case repeated 12 times, and `git diff --check`.

### R7-2 · Give the S4 planning story a load-tolerant wait

Keep every S4 assertion and step. Make the story's waits tolerate a loaded parallel suite while still failing at a bounded deadline inside the test's timeout.

Ownership. `viewer/test/app-planning-experience.test.js` and its task report.

Validation. `npm --prefix viewer test -- test/app-planning-experience.test.js`, the exact case repeated 12 times, and `git diff --check`.
