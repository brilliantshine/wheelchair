# Verification attempt 1 remediation

Checked commit `7c50a2aea3adf8f0c0d93da51819f66a64032201`. Comparison commit `fa073ec815d6dca839bf80b7d9cdac625a4e2d44`.

- GAP: Spec 2 and 3, conflicting merge evidence — A partial GitHub response erases a previously confirmed wrong merge head. In the isolated hub, one poll stored anyMismatch: true. When only the other PR responded on the next poll, the saved value became false, so a replacement Done can queue the incompatible set again. completion-merges.js
- GAP: Spec 2, legacy import watcher — Rare path: A stage-less import followed by a blank legacy Done loses its PR lookup. The old lookup returned the imported URL. The new watcher returned no snapshot, and two isolated sweeps produced neither a merged card nor a PR marker. The accepted risk covers Done-stage imports. completion-merges.js
- GAP: Spec 2, package callback deduplication — Reusing a primary PR reported before upgrade repeats its package callback if a later PR replaced the old URL marker. The isolated sweep invoked memberEvent(..., 'merged') for PR A even though its historical merged card was still present and PR B held the latest marker. threads.js
- GAP: Spec 3, Threads package search — The package row lets a plan-status-only Verifying override the prior raw merged marker when there is no Done boundary and no newer progress. The existing `app-threads.spec.js` package search test failed in Chromium and Firefox at line 1265 (Merged query found no package). The same test passed in both browsers at the comparison commit.

The no-stage import finding is in the approved legacy-lookups validation. Preserve this supported older format, including an unusable newer Done, while leaving the accepted Done-stage import risk separate.

## R1 — Preserve observed merge facts and legacy PR-level reports

Owner GPT Standard. Own `viewer/app/completion-merges.js`, `viewer/app/threads.js` merge sweep, the relevant existing sweep/multi-repo/status Node tests and `reports/R1.md`. Make confirmed per-PR merge state and known observed heads durable across missing/partial results for this exact snapshot. Preserve the pending earlier mismatch rule and full-set requirement for current conflict terminal handling. Use a shared scoped observation helper for sweep and replacement gate, so a new Done does not inherit unrelated proof. Add end-to-end regression for mismatch then unavailable, followed by replacement accepting a different affected set. Allow the no-stage import snapshot when the current legacy Done is malformed and no eligible usable Done was found; record its own fallback side effects with canonical scope untouched. Dedup raw callback from both the previous marker and historical system merged cards' primary URLs, including older different primary with a newer marker present. A historical raw callback is distinct from the completion notice or system-card effect for a new verified completion. No package coordinator edits.

Exact validation:

```sh
node --test viewer/test/app-merged.test.js viewer/test/multi-repo-projects.test.js viewer/test/app-status.test.js viewer/test/app-done-gate.test.js viewer/test/app-packages.test.js
node --test viewer/test/app-handoff-restart.test.js viewer/test/app-pr-ci-wait.test.js machine/test/name-guard.test.js
```

## R2 — Keep package search aligned with newer accepted work

Owner GPT Standard. Own `viewer/pages/threads.js`, `viewer/test/app-packages.spec.js`, `viewer/test/app-threads.spec.js` if needed, and `reports/R2.md`. A prior raw merge marker yields to newer canonical progress after a Done boundary for an active local package member. A bare plan-status Verifying or Building with no accepted Done boundary should leave existing package status and search behavior alone. The lean Threads response already has member.status.done and the applicable canonical stage. Preserve away and archive behavior and the real persisted Verifying/Verified browser test. Keep the original package-search fixture and assertion.

Exact validation:

```sh
npm --prefix viewer run test:browser -- app-threads.spec.js -g 'package searches use displayed member status'
npm --prefix viewer run test:browser -- app-packages.spec.js
node --test viewer/test/app-thread-list.test.js
```
