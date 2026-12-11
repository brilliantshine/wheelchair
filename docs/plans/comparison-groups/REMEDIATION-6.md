# Comparison groups remediation 6

Full run candidate `757faf60d9c61ebfe8ccab56467c37df755dbf8b`. The viewer-node suite returned exit 1 for the failure below. All seven browser failures reproduced on the comparison commit. [COMPLETION.md](COMPLETION.md) records the unchanged Full summary and the comparison evidence. The comparison commit is `be105cff311f4e3129934264e79c6c69a27b378f`.

GAP: Full viewer-node suite — `viewer/test/app-comparison-publication-integration.test.js:140`, “real machine and hub deliver the original stopped verifier capture after delayed intake,” fails at the event assertion on line 176. The authenticated Hub event returned `{"error":"app-error","detail":"session not found in thread"}` before pending intake could be observed. The comparison commit lacks this feature and test. Twelve isolated repetitions on the failing commit passed. The test writes through two separate Hubs sharing one state directory, which the existing server helper explicitly disallows.

### R6-1 · Give the delayed-intake integration fixture one live Hub writer

Seed the complete planned thread and appropriate machine fixtures before starting the viewer. Preserve authenticated event selection, stopped-verifier custody past the cleanup grace, real Hub retry, the publication checkpoint and replay, original bytes, and public privacy checks.

Ownership. Isolated real-machine test setup, the affected integration fixture and its task report.

Validation. `npm --prefix viewer test -- test/app-comparison-publication-integration.test.js test/app-comparison-launch-integration.test.js test/app-comparison-fallback.test.js test/app-uploads-archive.test.js`, the exact case repeated 12 times, and `git diff --check`.
