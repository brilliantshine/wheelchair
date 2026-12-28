# T3b — personal tool servers

Base: `ae073b9139132e93cdc5e74ec80d8bdbd9cb6a87`. Code and initial tests: `7c27e56bb`; transport fixture follow-up: `533173df4`.

| Brief item | Evidence | Result |
|---|---|---|
| 1. Read personal files; validate and report without values | `machine/lib/personal-tools.js:10`, `machine/lib/personal-tools.js:40`, `machine/test/personal-tools.test.js:15` | Passed; shared `entryReason` is used. |
| 2. Precedence and reservations | `machine/lib/personal-tools.js:56`, `machine/test/personal-tools.test.js:51` | Passed. |
| 3. Claude fd 3 and strict permissions | `machine/lib/native/lead.js:413`, `connectors/claude/native.js:10`, `machine/test/native-providers.test.js:2098` | Passed. |
| 4. ACP servers and permissions | `connectors/native-acp.js:15`, `connectors/native-acp.js:174`, `machine/test/native-providers.test.js:2025` | Passed; unsupported transport names are reported. |
| 5. Pi arguments | `connectors/pi/native.js:8`, `machine/test/native-providers.test.js:2057` | Passed. |
| 6. Eligibility and exclusions | `machine/lib/native/lead.js:413`, `machine/test/native-providers.test.js:2092`, `machine/test/native-providers.test.js:2105` | Passed. |

| Brief test | Evidence | Result |
|---|---|---|
| 1. Formats and locations | `machine/test/personal-tools.test.js:15` | Passed; project and worktree Claude keys, both account/home locations, Kimi transport forms and Antigravity. |
| 2. Three precedence pairs and reservations | `machine/test/personal-tools.test.js:51` | Passed. |
| 3. Unreadable, invalid JSON and entry, agent starts | `machine/test/native-providers.test.js:2077`, `machine/test/native-providers.test.js:2114` | Passed; `EACCES` is injected on the file open and its message contains the planted value. |
| 4. No planted value in logs, problems, status or saved sessions | `machine/test/native-providers.test.js:2102`, `machine/test/native-providers.test.js:2124`, `machine/test/native-providers.test.js:2127` | Passed. |
| 5. Claude arguments and descriptor by role | `machine/test/native-providers.test.js:1498`, `machine/test/native-providers.test.js:2092`, `machine/test/native-runner.test.js:5087` | Passed; real runner descriptor fixture and real mapper/reviewer launch with strict mode and personal data. |
| 6. Kimi new/load and titles | `machine/test/native-providers.test.js:2030`, `machine/test/native-providers.test.js:2044`, `machine/test/personal-tools.test.js:61` | Passed, including stdio, HTTP and SSE, unpassed and overlapping names. |
| 7. Antigravity doubled-name limits | `machine/test/native-providers.test.js:2049`, `machine/test/personal-tools.test.js:61` | Passed; stdio and HTTP are carried, and SSE is skipped and named. |
| 8. Pi lead, reviewer, project lead | `machine/test/native-providers.test.js:2057` | Passed. |
| 9. Assistant, project lead, researcher helper | `machine/test/native-providers.test.js:2105` | Passed through native launch. |
| 10. Real launch mapper and reviewer | `machine/test/native-providers.test.js:2092` | Passed; no project server. |

Each new test was deliberately broken and observed to fail, then restored: formats, bad entry, clashes, ACP conversion, ACP permissions, Pi arguments, and real launch; the Kimi transport/SSE changes and restricted-role/unreadable checks were broken and checked separately. The mutations each exited 1 with one failed test. The last real-launch unreadable mutation also failed after changing the fixture to inject `EACCES`. The transport follow-up also failed when HTTP was mapped to the wrong type and when typed servers were removed from the session request; both mutations were restored.

## Validation

All commands used an empty HOME; `KIMI_CODE_HOME` was unset for final runs. The browser run used the installed browser binaries. The first combined run was before the later Kimi format and connector-dispatch fixes. The final assigned command below ran on `7c27e56bb`; the picker suites ran on the code revisions named below, before the final test-only commits. Passing snippets are tails, not whole output.

`node --test machine/test/personal-tools.test.js machine/test/native-providers.test.js machine/test/native-runner.test.js machine/test/project-mcp*.test.js machine/test/folder-tools-launch.test.js` — exit 0; 379 pass, 0 fail, 1 skipped.

```text
  ...
1..380
# tests 380
# suites 0
# pass 379
# fail 0
# cancelled 0
# skipped 1
# todo 0
# duration_ms 29766.046125
```

Earlier run of the same command: exit 1, 377 pass, 2 fail, 1 skipped. `folder-tools-launch.test.js` expected its own Kimi home, but the test invocation supplied `KIMI_CODE_HOME`; `native-providers.test.js` expected the old Pi argv (`read,edit,write,grep,find,ls` without `codemode` and the extension flags). The latter expectation was updated; the former was rerun with that variable unset. `node --test machine/test/native-providers.test.js machine/test/folder-tools-launch.test.js` then exited 0: 150 pass, 0 fail.

`node test-support/pick-tests.js --base ae073b9139132e93cdc5e74ec80d8bdbd9cb6a87` — exit 0; nine suite commands listed below.

`node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine` — exit 1; 139 files pass, 3 fail, 0 cached; tested 8aa2a4576.

```text
  PASS machine/test/win-tool-service.test.js (7.3s) [139/142]
  PASS machine/test/try-recover.test.js (85.6s) [140/142]
  PASS machine/test/win.test.js (22.4s) [141/142]
  PASS machine/test/base-switch.test.js (341.1s) [142/142]
[cache] machine: 139 passed, 3 failed, 0 cached
```

Machine failures and standalone results:

- `machine/test/name-guard.test.js`: direct provider-name dispatch detected in `lead.js` and `personal-tools.js`. Moved provider capabilities to connectors. `node --test machine/test/name-guard.test.js machine/test/personal-tools.test.js`: exit 0, 6 pass, 0 fail.
- `machine/test/folder-tools-codex-sandbox.test.js`: 0 pass, 2 fail; the empty HOME was under `/tmp`, making the test's outside fixture writable to the sandbox. `node --test machine/test/folder-tools-codex-sandbox.test.js` with an empty HOME outside `/tmp`: exit 0, 2 pass, 0 fail.
- `machine/test/multi-repo-workspace.test.js`: 87 pass, 1 fail in the broad run and alone. Standalone failure: `group project lead uses native special tools after restart and starts a researcher`: `Codex preflight failed: Codex is signed out. Sign in under Settings → AI providers → Accounts.` The HOME was deliberately empty. No live credentials were used. The broad runner clipped this failure's text; the standalone log supplied it. Reported to the sub-lead.

`node --test machine/test/name-guard.test.js machine/test/personal-tools.test.js` — exit 0; 6 pass, 0 fail; tested connector dispatch fix.

```text
1..6
# tests 6
# suites 0
# pass 6
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 689.874408
```

`node --test machine/test/folder-tools-codex-sandbox.test.js` — exit 0; 2 pass, 0 fail.

```text
1..2
# tests 2
# suites 0
# pass 2
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 334.710324
```

`node --test machine/test/multi-repo-workspace.test.js` — exit 1; 87 pass, 1 fail.

```text
1..48
# tests 88
# suites 0
# pass 87
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 19783.503437
```

`node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node` — exit 1; 211 files pass, 4 fail, 0 cached; tested 9a8d1de22.

```text
# skipped 0
# todo 0
# duration_ms 171404.531955
  PASS viewer/test/project-lead.test.js (78.5s) [215/215]
[cache] viewer-node: 211 passed, 4 failed, 0 cached
```

Viewer Node failures in the broad run, with individual reruns below:

- `app-codex-missed-turn-end`: `machine recorded lead session`; also `Cannot set properties of undefined (setting 'account_dir')`.
- `app-project-schedule-e2e`: `assert.ok(mSession)`.
- `branch-name`: `machine recorded lead session`.
- `app-planning-remote-single`: broad runner clipped the failure text; the standalone file passed.

The first three standalone failures occurred with an empty HOME and were reported to the sub-lead; their cause is not established. These files are outside this task's boundary.

`npm --prefix viewer test -- test/app-codex-missed-turn-end.test.js` — exit 1; 1 pass, 15 fail.

```text
1..16
# tests 16
# suites 0
# pass 1
# fail 15
# cancelled 0
# skipped 0
# todo 0
# duration_ms 13780.976432
```

`npm --prefix viewer test -- test/app-project-schedule-e2e.test.js` — exit 1; 0 pass, 9 fail.

```text
1..9
# tests 9
# suites 0
# pass 0
# fail 9
# cancelled 0
# skipped 0
# todo 0
# duration_ms 4626.766047
```

`npm --prefix viewer test -- test/branch-name.test.js` — exit 1; 20 pass, 6 fail.

```text
1..26
# tests 26
# suites 0
# pass 20
# fail 6
# cancelled 0
# skipped 0
# todo 0
# duration_ms 3967.510677
```

`npm --prefix viewer test -- test/app-planning-remote-single.test.js` — exit 0; 36 pass, 0 fail.

```text
1..36
# tests 36
# suites 0
# pass 36
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 144230.782704
```

`node test-support/supervised-run.js --timeout-ms 3600000 --label viewer-browser -- node test-support/cached-run.js --suite viewer-browser` — exit 0; 83 files pass, 0 fail, 0 cached; tested 9a8d1de22.

```text
  PASS viewer/test/run.spec.js (17.5s) [80/83]
  PASS viewer/test/theme-editor.spec.js (28.9s) [81/83]
  PASS viewer/test/touch.spec.js (11.3s) [82/83]
  PASS viewer/test/theme-rendering.spec.js (46.4s) [83/83]
[cache] viewer-browser: 83 passed, 0 failed, 0 cached
```

`node test-support/supervised-run.js --timeout-ms 600000 --label test-support -- node test-support/cached-run.js --suite test-support` — exit 0; 10 files pass, 0 fail; tested 9a8d1de22.

```text
  PASS test-support/test/verifier-pane-cleanup.test.js (3.0s) [7/10]
  PASS test-support/test/supervised-run.test.js (22.7s) [8/10]
  PASS test-support/test/full-run.test.js (35.2s) [9/10]
  PASS test-support/test/pick-tests.test.js (53.2s) [10/10]
[cache] test-support: 10 passed, 0 failed, 0 cached
```

`node test-support/supervised-run.js --timeout-ms 600000 --label sensitivity -- node test-support/cached-run.js --suite sensitivity` — exit 0; 67 pass, 0 fail; tested 9a8d1de22.

```text
PASS real AGENTS.md is byte-identical after suite
PASS structured report preserves divergent levels
PASS structured report requires a block in every present file
PASS structured report names absent blocks
RESULT 67 passed, 0 failed
```

`node test-support/supervised-run.js --timeout-ms 600000 --label codex -- node test-support/cached-run.js --suite codex` — exit 0; 251 pass, 0 fail; tested 9a8d1de22.

```text
PASS remote Auto is rejected
PASS cached show skips missing cache without running agy
PASS cached set writes remote alias without running agy
PASS cached show reads stale cache without running agy
RESULT 251 passed, 0 failed
```

`node test-support/supervised-run.js --timeout-ms 600000 --label install -- node test-support/cached-run.js --suite install` — exit 0; 49 pass, 0 fail in final installer fixture; tested 9a8d1de22.

```text
ok - 10: WSL sign-in warns about Windows Tailscale
ok - 11: status error starts daemon and signs in
ok - 11: no controlling terminal fails before installer
ok - 12: --dir overrides WHEELCHAIR_DIR
RESULT 49 passed, 0 failed
```

`node test-support/supervised-run.js --timeout-ms 600000 --label sudo-helper -- node test-support/cached-run.js --suite sudo-helper` — exit 0; 9 pass, 0 fail and installer pass; tested 9a8d1de22.

```text
----------------------------------------------------------------------
Ran 9 tests in 1.847s

OK
PASS helper installer, idempotence, uninstall and refusals
```

`node test-support/supervised-run.js --timeout-ms 600000 --label secret-helper -- node test-support/cached-run.js --suite secret-helper` — exit 0; 36 pass, 0 fail and installer pass; tested 9a8d1de22.

```text
----------------------------------------------------------------------
Ran 36 tests in 7.621s

OK
PASS secret-helper installer, renewal, sleep lifecycle, uninstall, and refusals
```

`node --test machine/test/native-providers.test.js` — exit 0; 83 pass, 0 fail; before the final unreadable-test-only change.

```text
1..83
# tests 83
# suites 0
# pass 83
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 4369.174818
```

`node --test --test-name-pattern 'native mapper and reviewer launch with personal' machine/test/native-providers.test.js` — exit 0; 1 pass, 0 fail; after the unreadable-test-only change.

```text
1..1
# tests 1
# suites 0
# pass 1
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 1291.086722
```

`node --test machine/test/personal-tools.test.js machine/test/native-providers.test.js` — exit 0; 87 pass, 0 fail; tested transport fixture follow-up `533173df4`.

```text
1..87
# tests 87
# suites 0
# pass 87
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 4423.288218
```

## P6 live transport checks

The lead's ACP initialize checks advertised HTTP and SSE for Kimi 2.11.0 and HTTP for Antigravity 1.6.4; the earlier live trial called only a stdio server. P6 still needs a real call to a throwaway local HTTP server from each AI and a real call to a throwaway local SSE server from Kimi. Advertisement and fixture coverage do not prove those calls work.

## Choices

- `personal-tools.js`: where a Claude project path and its worktree both define the same personal name, the worktree entry wins.
- `personal-tools.js`: a missing personal file is silent; a non-regular file is reported as unreadable. A Kimi entry without `transport` infers stdio from `command` or HTTP from `url`, matching the installed program.
- `personal-tools.js`: ACP personal entries with names outside letters, digits, underscore and hyphen are skipped and named; Antigravity SSE is skipped, while Kimi SSE is carried.
- `lead.js`: personal problems use the existing per-session keyed problem lines so they are visible for mappers and reviewers as well as project-tool roles.
- `connectors/*/native.js`: connector metadata describes the personal file and supported transports, keeping provider-name dispatch in connectors. Entries are prepared before ACP `initialize` returns capabilities, so the supported list is static at that preparation point.
- Tests: the native launch fixture disables plan-document assignment so mapper and reviewer server access can be exercised without creating a plan; `EACCES` is injected to make unreadability deterministic.
- Tests: the broad suites used an empty HOME outside `/tmp` when needed for the Codex sandbox fixture; the first combined command used a temporary Kimi home, which altered one unrelated terminal fixture expectation.
