# Remediation 4 — Restart a live lead

Verified commit: 98262986aa76c19414f9bf11bdbbc13ef34070df

The independent verifier passed. The required full run then found five ordinary start regressions. The three failing machine files passed 82/82 at the comparison commit, `6fc1699d72b8e42e4828710f40ace998b33c0b93`.

GAP: Ordinary machine startup compatibility — The Kimi retry in `machine/test/kimi-turns.test.js:300`, “HTTP start retry and listing keep Kimi binding state private”, returned `409` where the ordinary retry expected `201`.
The Kimi launch fixtures at `machine/test/kimi.test.js:222`, `:284` and `:405` failed with `Cannot read properties of undefined (reading 'set')` at the new start metadata map. The existing assertions cover executable recheck, absolute home and executable, and allocated session name in the role message.
The ordinary cancellation in `machine/test/multi-repo-workspace.test.js:162`, “failed and cancelled starts clean worktrees and fatal verifier stop removes each member”, returned `409` where ordinary cancellation expected `400`.

GAP: Ordinary approval-card press test — Firefox timed out waiting for the approval POST at viewer/test/app-threads.spec.js:762, “cards: every kind renders and presses call the press route”. Six focused Firefox desktop runs at the comparison commit passed. Preserve the assertions and synchronize the successive card interactions.

| ID | Objective | Ownership | Validation |
|---|---|---|---|
| R15 | Restore ordinary start, cancellation and Kimi fixtures while preserving exact restart identity | machine/service.js and focused machine tests | Kimi start and turns, multi-repo workspace, service and name guard |
| R16 | Stabilize the existing ordinary card press assertions in Firefox | app-threads browser spec | focused Chromium and Firefox card tests, repeated Firefox desktop |

The machine failures share one isolated worker checkout. The browser failure has a separate owner.

```text
commit 98262986aa76c19414f9bf11bdbbc13ef34070df
suite viewer-browser exit 1 seconds 971
suite viewer-node exit 0 seconds 246
suite machine exit 1 seconds 216
suite test-support exit 0 seconds 39
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 21
suite install exit 0 seconds 59
suite sudo-helper exit 0 seconds 9
```

The full-run Chromium failure in “ordinary thread polling does not fetch package summaries” at `viewer/test/app-packages.spec.js:50` was also reproduced at the comparison commit with the same `expect(lists).toBe(initialLists)` failure, expected `1`, received `2`. The focused baseline rerun used `npm --prefix viewer run test:browser -- app-packages.spec.js --project=chromium --grep 'ordinary thread polling does not fetch package summaries' --repeat-each=12 --workers=6` and reproduced the assertion four times.
