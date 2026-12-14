# Verification attempt 1 remediation

Checked commit `cb7718cf4de9a111a1ab8f93cc0258fa14d682d1`. Independent verification passed before the full run. Full-run logs are under `/tmp/wc-e3ed47db7e64-memory/full-run-cb7718c`. Comparison commit `16bca475165285b189c210b9c828c1637c15b5fe`.

GAP: Project lead fixture admission — The older queue cleanup, attachment and nested-project test doubles omit settings or the read-only copy state that real project leads have — `viewer/test/app-hub.test.js:2897`, `viewer/test/app-new-stub.test.js:268`, `viewer/test/assistant.test.js:613` and `:639`, `viewer/test/project-lead-known-paths.test.js:12`. Targeted checks passed on the comparison commit.

GAP: Existing CLI error response — An assistant settings failure puts error before ok in the JSON output — `viewer/test/wc-cli.test.js:73`. The exact test passed on the comparison commit.

GAP: Threads current lead — Two older non-retired summary rows for the same normalized path render a create-style link instead of the first existing lead — `viewer/test/app-views.spec.js:1555`. The exact test passed on the comparison commit.

GAP: Ordinary split dispatch — The branch adds a blocking read before ordinary split delivery, outside job cleanup. The full run timed out waiting for a managed retry, an attached queued entry and the first queued user input — `viewer/test/app-codex-missed-turn-end.test.js:794`, `viewer/test/app-comparison-publication-integration.test.js:390` and `:664`. These cases passed on targeted baseline reruns. Remove the unrelated read from ordinary dispatch and retain the current-generation check on the project-lead path.

GAP: Legacy gallery modified-click test — Chromium reached the new tab but timed out waiting for its full load event — `viewer/test/app-mockups.spec.js:2563`. A targeted comparison run passed. Keep the navigation assertion and remove incidental page-load timing if the test permits.

## R1
Implement R1 in docs/plans/project-lead-memory/REMEDIATION-1.md. Read the approved PLAN.md and your repository law. Full run on cb7718cf4de9a111a1ab8f93cc0258fa14d682d1 shows older project-lead fixtures fail new admission: queue head cleanup in viewer/test/app-hub.test.js, attachment-only saved idea in viewer/test/app-new-stub.test.js, two dispatcher/attachment cases in viewer/test/assistant.test.js, and saved nested project in viewer/test/project-lead-known-paths.test.js. All five relevant cases and the queue-cleanup fixture pass at comparison commit 16bca475165285b189c210b9c828c1637c15b5fe. Update fixture data only. In viewer/test/helpers/app-machine.js, return the canonical project-lead read-only copy basename project-lead-<thread_id> for a project_lead launch while preserving explicit input.worktree and normal fake defaults. Put valid ready copy paths on the explicit project lead sessions in assistant and known-paths fixtures. Give the existing queue-cleanup hub double the project-on stored settings and canonical machine/folder identity expected by generation admission. Preserve all existing assertions. Own these four test files if needed, the shared fake-machine helper, and reports/R1.md. Run the five named regression selectors and the entire app-new-stub, assistant, and project-lead-known-paths files with the existing npm wrapper. Leave product code and other task files alone.

## R2
Implement R2 in docs/plans/project-lead-memory/REMEDIATION-1.md. Read approved PLAN.md and repo law. The Full run on cb7718cf4de9a111a1ab8f93cc0258fa14d682d1 failed existing viewer/test/wc-cli.test.js assistant settings reads retry and setting writes do not because non-memory failures serialized error before ok. Preserve preexisting {ok:false,error:...} field ordering in viewer/app/wc.js by starting the existing error object with ok:false before the optional memory marker. Keep the final ok:false override and keep memory-result marking on all paths. Use the existing CLI and renderer tests. Own only viewer/app/wc.js and reports/R2.md.

## R3
Implement R3 in docs/plans/project-lead-memory/REMEDIATION-1.md. Read PLAN.md, repo law, and viewer router. Full run on cb7718cf4de9a111a1ab8f93cc0258fa14d682d1 failed app-views.spec.js "Threads page picks the first project lead when duplicate path spellings exist"; it passes on comparison commit. The legacy/cached summary omits project_lead_retired. Preserve the first displayed non-retired entry for the normalized project when a group has no known retired record; a group that contains a retired entry must still use the authoritative current-generation lookup, and normal clicks still ensure current. Restore this fallback for the initial cache-backed render without presenting explicitly retired entries as current. Keep the existing current-first C4 behavior for saved-only reconnected projects and their direct historic links. Own viewer/pages/threads.js, its focused tests only if needed, and reports/R3.md. Run browser selectors for this app-views case and the real-hub Threads re-addition case in app-project-lead.spec.js in supported browsers. Run C4 using the isolated project-lead-memory probes under /tmp/wc-e3ed47db7e64-memory when available.

## R4
Implement R4 in docs/plans/project-lead-memory/REMEDIATION-1.md. Read PLAN.md and repo law. Full run on cb7718cf4de9a111a1ab8f93cc0258fa14d682d1 found three ordinary-delivery failures in app-codex-missed-turn-end.test.js (case 2, managed retry timeout) and app-comparison-publication-integration.test.js (attached A entry missing, first queued user input timeout). Targeted baseline repeats passed at 16bca475165285b189c210b9c828c1637c15b5fe. The generation-fence patch added an unconditional fresh hub read outside cleanup before every ordinary split dispatch. Keep the normal thread's preexisting dispatch path, and carry the project-only dispatch scope in both collected job shapes where the eligible project thread is already known. Inside the project-only dispatched operation, re-read and validate under the existing generation fence. Preserve the original cleanup if reading or dispatch admission fails and do not soften fence rules. Audit the other newly added awaits on ordinary delivery for real regressions; avoid changing failed tests or timeouts to make them pass. Own viewer/app/sessions.js and reports/R4.md, plus only directly necessary related test coverage. Run the failing files and project-lead/removal coverage and the C5 held legacy submission probe if possible.

## R5
Implement R5 in docs/plans/project-lead-memory/REMEDIATION-1.md. Read repo law and viewer router. In the first full run cb7718cf4de9a111a1ab8f93cc0258fa14d682d1, the Chromium legacy gallery case at viewer/test/app-mockups.spec.js:2537 timed out at :2563 waiting for page.waitForURL /app/picture/ with a full load event after a Control-click. The comparison checkout passed targeted. The fixture intent is that a new tab navigates to its direct picture URL without leaving the gallery popup open. Diagnose the wait and, if confirmed appropriate, assert the exact URL at navigation commit (waitUntil: 'commit'), independent of the rendered picture's resource completion. Preserve the gallery assertions, avoid raising blanket timeouts, and do not edit production code for an isolated test timing issue. Own viewer/test/app-mockups.spec.js and reports/R5.md. Run the targeted test in Chromium and Firefox (when configured), and read its fresh result.

## First full run

```text
commit cb7718cf4de9a111a1ab8f93cc0258fa14d682d1
suite viewer-browser exit 1 seconds 1781
suite viewer-node exit 1 seconds 654
suite machine exit 1 seconds 891
suite test-support exit 0 seconds 95
suite sensitivity exit 0 seconds 5
suite codex exit 0 seconds 25
suite install exit 0 seconds 104
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 33
```

Baseline-confirmed failures are the machine tool-name guard, the four account lead-waiting cases on both browsers, and the Chromium anchored-reader case. Details are retained in the run and comparison logs.
