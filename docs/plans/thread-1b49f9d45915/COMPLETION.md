---
slug: thread-1b49f9d45915
date: 2026-12-23
implemented-by: standard (gpt-6.1-terra; T1 at medium effort, T2 to T6 at high)
verified-by: []
---

# Completion Report — Catch regressions across Wheelchair components

Integrated build checked: `4b758ea093f3da03938b4ce70138ebaaadb6bd06`. Comparison commit: `720fea1c37da4b6a371c7974e7ca0e8f34b7290c` (merge base with `origin/main` after a fetch). No production code changed: the diff is rule text, tests, the picker map and guide references.

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| 1. Follow changed state to its readers and gates; name untraced ones | this run | `protocol/app/mapper.md:56`; prompts at `protocol/templates/MAP.md:23` and `:41` | `viewer/test/protocol-rules.test.js:582`, `:588` |
| 2. Resolve the unchecked items the Spec relies on before review, and again on revision | this run | `protocol/app/lead.md:471`, directly before `Set status: ready-for-review` | `viewer/test/protocol-rules.test.js:596` |
| 3. Mechanics review flags a changed handoff with no real evidence, including one Validation omits | this run | `protocol/app/reviewer.md:36`; disposition rule at `protocol/app/realism.md:37` | `viewer/test/protocol-rules.test.js:601`, `:607` |
| 4. Mechanics review flags default-on automation without compatibility evidence or a recovery path | this run | `protocol/app/reviewer.md:36` | `viewer/test/protocol-rules.test.js:601` |
| 5. Failure after allocation: cleanup, preserved state, same-path retry, sibling paths | this run | `protocol/testing.md:26` (Coverage for risky changes) | `viewer/test/protocol-rules.test.js:612` |
| 6. Large overlapping payloads, bounded routes, real transport, complete delivery | this run | `protocol/testing.md:26` | `viewer/test/protocol-rules.test.js:612` |
| 6. Opening sentence, and pointers naming the three triggers | this run | `protocol/testing.md:3`, `protocol/app/worker.md:56`, `protocol/app/verifier.md:62`, `protocol/AGENTS.md:20` | `viewer/test/protocol-rules.test.js:618` covers the worker and verifier pointers; the opening and router row were read |
| Validation: refreshed Claude 2.1.348 → 2.1.357 and Kimi 2.10.1 → 2.11.0 reach native launch | this run | `machine/test/native-providers.test.js:943` | The test itself. Both cases return 422 at the second launch when versions must match exactly |
| Validation: real Kimi status, pending then settled, reaches the scheduler | this run | `viewer/test/app-harnesses.test.js:440` | The test itself. It fails when the pending guard in `viewer/app/harness-update.js` is removed |
| Validation: single-repo failed start is cleaned up and retried on the same native path | this run | `machine/test/service.test.js:3391` | The test itself. It fails when new-branch cleanup is disabled |
| Validation: multi-repo parity | pre-existing | `machine/test/multi-repo-workspace.test.js:62` (cleanup and retry), `:95` (existing branch preserved) | Read, and run in the machine command below |
| Validation: parallel large replies under forced pressure | this run | `machine/test/native-runner.test.js:3632` | The test itself. It fails when `send` throws while blocked, and when the queue drops the second reply |
| Validation: picker reader edges for newly asserted files | this run | `test-support/test-map.json:322`, `:330` | `test-support/test/pick-tests.test.js:178`, and the reuse queries below |
| Validation: audit of `protocol/app/`, templates and the protocol test | this run | `docs/plans/thread-1b49f9d45915/reports/T1.md`, Audit | No duplicate or contradictory rule found |

### Incidents against the new text

| Incident | What would have caught it |
|----------|---------------------------|
| Launchers rejected upgraded Claude and Kimi | The mapper names every gate that can reject changed state, with this case as its example. The reviewer asks for the real producer feeding the real consumer |
| Kimi recorded `version_after: null` | The same reviewer question, applied to machine status and the scheduler |
| Failed single-repo starts left branches behind | Failure after allocation, including the same-path retry and sibling paths |
| Pipe backpressure reported as an unavailable CLI | Large overlapping payloads, with forced pressure and continued use |

## Deviations from plan

- The version launch test records the version by wrapping `nativeOwners.start` with a pass-through that calls the original. Nothing on the launch path is replaced.
- The backpressure test loads a small script into the runner process to log each `send`. A queued reply never reaches `stdin.write`, so logging writes alone could not show it. The child pipe and the queue are the real ones.
- The rollback test injects its failure by controlling the version that `cliStatus` returns, as it did before this change.
- `docs/guide/` `Source:` references were remapped because the rule edits shifted cited lines. `CONTRIBUTING.md` requires this. No guide prose changed.

## Routers

`protocol/AGENTS.md`: the `testing.md` row now says it also covers choosing coverage for fallible allocations, raised payload limits and stream concurrency. No other router became untrue.

## Validation evidence

All run by the sub-lead on `4b758ea09`. The plan has no Check Once Built rows.

```text
$ bash machine/test/run.sh machine/test/service.test.js machine/test/kimi.test.js machine/test/native-providers.test.js machine/test/multi-repo-workspace.test.js machine/test/native-runner.test.js
machine exit 0
# tests 357
# pass 357
# fail 0

$ npm --prefix viewer test -- test/protocol-rules.test.js test/app-harnesses.test.js
viewer exit 0
# tests 133
# pass 133
# fail 0

$ node --test test-support/test/pick-tests.test.js
pick exit 0
# tests 23
# pass 23
# fail 0
```

`node test-support/pick-tests.js --base 720fea1c3 --head 4b758ea09 --json` exits 0 and selects whole suites, including `viewer-node`, whose reasons list `protocol/templates/{PLAN,COMPLETION,MAP}.md` and `protocol/testing.md`.

Reuse query from `4b758ea09` to a commit changing one prose file, in a scratch clone:

```text
protocol/testing.md        eligible true   files: viewer/test/protocol-rules.test.js   reason: map: protocol/testing.md
protocol/templates/MAP.md  eligible true   files: viewer/test/protocol-rules.test.js   reason: map: protocol/templates/{PLAN,COMPLETION,MAP}.md
```

Guide references: a separate script mapped every cited line from the comparison commit to the T4 commit. It checked 1,323 references: 86 moved and none were wrong.

Each worker also ran its new test ten times in a row with no failures. Those runs and the failing output for each deliberate break are in `reports/T2.md` to `reports/T6.md`.

### Full run and later checks

- Full run: pending. It runs after the verifiers pass.

| Tested commit | Candidate commit | Command | Result (passed, or also on main with evidence) |
|---------------|------------------|---------|------------------------------------------------|
| None yet | | | |

## Known gaps / residual risks

- The protocol tests prove that each rule is present and in its section. They cannot prove that an agent follows it.
- Deliberate breaks were run for each test's main behaviour, not for every smaller assertion (`reports/T2.md`, `reports/T3.md`).
- `idle usage timeout kills the child without blocking status` in `machine/test/service.test.js` failed once while T2's worker was running other tests in parallel. It passed on the rerun and in both sub-lead runs. This change does not touch it.
- Updater compatibility enforcement, rollback D2 and failure backoff D3 stay in stub `1cf1b14f8e3f`.

## Remediation rounds

None.
