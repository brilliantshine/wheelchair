# T2b — real-machine switch verification

All seven requested cases pass with the shipped default, the real hub and machine services, scripted Codex, and the shared tmux stand-in. The new coverage lives in `viewer/test/app-native-pilot.test.js`. The hub implementation already in the checkout satisfied the new tests.

The earlier native-to-terminal refusal was a fixture setup error. Handover reservation now reads the saved thread and asserts its checkout before reserving at `viewer/test/app-native-pilot.test.js:2160`. The machine receives that same checkout with the idle start at `viewer/test/app-native-pilot.test.js:2193` and admits the candidate while the predecessor still runs. The live and gated restart proofs in both switch directions remain at `viewer/test/app-native-pilot.test.js:2011`. The earlier pre-stop refusal and unanswered-status checks also remain at `viewer/test/app-lead-succession.test.js:1371` and `viewer/test/app-lead-succession.test.js:1423`.

## Numbered tests

| # | Check | Evidence | Result and mutation |
|---|---|---|---|
| 1 | Native → terminal handover | `viewer/test/app-native-pilot.test.js:2200`, `viewer/test/app-native-pilot.test.js:2206`, `viewer/test/app-native-pilot.test.js:2178`, `viewer/test/app-native-pilot.test.js:2180` | Pass. The machine receives the saved worktree, the terminal successor becomes active, and the native predecessor stops. Removing the reserved worktree failed the machine-request assertion. |
| 2 | Terminal → native handover with a plan and a mapper | `viewer/test/app-native-pilot.test.js:2233`, `viewer/test/app-native-pilot.test.js:2246`, `viewer/test/app-native-pilot.test.js:2248` | Pass. The new active lead adopts the committed idea and starts the mapper with its own session tool. The mapper reads the idea through its document tool. Removing `resume_plan` left the lead's assignment at `@thread` and failed the test. |
| 3 | Group terminal → native handover with a plan | `viewer/test/app-native-pilot.test.js:2263`, `viewer/test/app-native-pilot.test.js:2265` | Pass. The native successor adopts the plan and keeps both worktrees. Removing `resume_plan` left the assignment at `@thread`. |
| 4 | Group terminal → native live restart with a plan | `viewer/test/app-native-pilot.test.js:2285`, `viewer/test/app-native-pilot.test.js:2288`, `viewer/test/app-native-pilot.test.js:2290` | Pass. The restart succeeds with the plan and both worktrees. Removing `resume_plan` left the assignment at `@thread`. |
| 5 | Assistant and project lead terminal → native restart | `viewer/test/app-native-pilot.test.js:2295`, `viewer/test/app-native-pilot.test.js:2319`, `viewer/test/app-native-pilot.test.js:2324`, `viewer/test/app-native-pilot.test.js:2327` | Pass for assistant, single-repo project lead and grouped project lead. Requiring the native predecessor protocol for terminal sources refused all three restarts. |
| 6 | Uncertain message stays with its original delivery and the unsent one moves once | `viewer/test/app-native-pilot.test.js:2375`, `viewer/test/app-native-pilot.test.js:2392`, `viewer/test/app-native-pilot.test.js:2394` | Pass. The native predecessor accepts the first message, the hub loses the reply, and succession waits for receipt recovery. The successor receives only the unsent message. Removing the unsettled-delivery check allowed an early reservation. Dropping the migrated queue entry prevented its delivery. |
| 7 | Real settings refusal on ordinary start, live restart, gated restart and handover | `viewer/test/app-native-pilot.test.js:2427`, `viewer/test/app-native-pilot.test.js:2464`, `viewer/test/app-native-pilot.test.js:2467`, `viewer/test/app-native-pilot.test.js:2484` | Pass for all four. The machine rejects the missing model and every hub path saves `{ code: 'native_settings', status: 422 }` on its attempted session. An ordinary relaunch of the same reservation clears it. The other paths settle a definite refusal and allocate a new name for a later attempt. Removing the code from the allowlist failed all four cases. Removing successful-start clearing failed the same-reservation retry. |

## Validation

### Focused handover without a worktree

`node --test --test-name-pattern 'handover follows the real machine switch from native to terminal' viewer/test/app-native-pilot.test.js`

```text
exit 1
  ...
1..1
# tests 1
# suites 0
# pass 0
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 1510.874455
```

### Restored native-to-terminal handover

`node --test --test-name-pattern 'handover follows the real machine switch from native to terminal' viewer/test/app-native-pilot.test.js`

```text
exit 0
  ...
1..1
# tests 1
# suites 0
# pass 1
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 1826.500817
```

### Both plan handovers without plan resumption

`node --test --test-name-pattern 'hands over' viewer/test/app-native-pilot.test.js`

```text
exit 1
  ...
1..2
# tests 2
# suites 0
# pass 0
# fail 2
# cancelled 0
# skipped 0
# todo 0
# duration_ms 4476.642011
```

### Restored plan and mapper handover

`node --test --test-name-pattern 'terminal lead hands over to a native lead whose mapper' viewer/test/app-native-pilot.test.js`

```text
exit 0
  ...
1..1
# tests 1
# suites 0
# pass 1
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 2709.041902
```

### Restored group plan handover

`node --test --test-name-pattern 'group terminal lead hands over' viewer/test/app-native-pilot.test.js`

```text
exit 0
  ...
1..1
# tests 1
# suites 0
# pass 1
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 2383.850771
```

### Group live restart without plan resumption

`node --test --test-name-pattern 'group live restart on the real machine' viewer/test/app-native-pilot.test.js`

```text
exit 1
  ...
1..1
# tests 1
# suites 0
# pass 0
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 2142.764094
```

### Restored group live restart

`node --test --test-name-pattern 'group live restart on the real machine' viewer/test/app-native-pilot.test.js`

```text
exit 0
  ...
1..1
# tests 1
# suites 0
# pass 1
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 2117.110156
```

### Special restarts with a native pin applied to terminal sources

`node --test --test-name-pattern '(assistant|project lead) live restart follows the real machine' viewer/test/app-native-pilot.test.js`

```text
exit 1
  ...
1..3
# tests 3
# suites 0
# pass 0
# fail 3
# cancelled 0
# skipped 0
# todo 0
# duration_ms 2755.648765
```

### Restored special restarts

`node --test --test-name-pattern '(assistant|project lead) live restart follows the real machine' viewer/test/app-native-pilot.test.js`

```text
exit 0
  ...
1..3
# tests 3
# suites 0
# pass 3
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 5032.642979
```

### Handover with the receipt check removed

`node --test --test-name-pattern 'handover waits for an uncertain receipt' viewer/test/app-native-pilot.test.js`

```text
exit 1
  ...
1..1
# tests 1
# suites 0
# pass 0
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 1390.792574
```

### Handover with the unsent entry dropped

`node --test --test-name-pattern 'handover waits for an uncertain receipt' viewer/test/app-native-pilot.test.js`

```text
exit 1
  ...
1..1
# tests 1
# suites 0
# pass 0
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 13738.176771
```

### Restored receipt and queue handover

`node --test --test-name-pattern 'handover waits for an uncertain receipt' viewer/test/app-native-pilot.test.js`

```text
exit 0
  ...
1..1
# tests 1
# suites 0
# pass 1
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 1882.983661
```

### Settings failures with the code removed from the allowlist

`node --test --test-name-pattern "saves the real machine's native settings refusal" viewer/test/app-native-pilot.test.js`

```text
exit 1
  ...
1..4
# tests 4
# suites 0
# pass 0
# fail 4
# cancelled 0
# skipped 0
# todo 0
# duration_ms 5404.753782
```

### Same-session retry with clearing removed

`node --test --test-name-pattern 'ordinary start saves the real machine' viewer/test/app-native-pilot.test.js`

```text
exit 1
  ...
1..1
# tests 1
# suites 0
# pass 0
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 1146.679455
```

### Restored settings refusals

`node --test --test-name-pattern "saves the real machine's native settings refusal" viewer/test/app-native-pilot.test.js`

```text
exit 0
  ...
1..4
# tests 4
# suites 0
# pass 4
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 5770.833523
```

### Focused run after switching the fixture to ordinary thread creation

`node --test --test-name-pattern "handover|hands over|group live restart on the real machine|native settings refusal" viewer/test/app-native-pilot.test.js`

```text
exit 0
  ...
1..10
# tests 10
# suites 0
# pass 10
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 16373.129544
```

### Requested six-file suite

`npm --prefix viewer test -- test/app-native-pilot.test.js test/app-native-special.test.js test/app-planning-remote-single.test.js test/app-lead-succession.test.js test/app-live-restart.test.js test/start-problems.test.js`

```text
exit 0
      ...
    1..2
ok 309 - stopped lead restart falls back to a usable AI or waits with a card
  ---
  duration_ms: 40.360257
  type: 'test'
  ...
1..309
# tests 384
# suites 0
# pass 384
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 139602.083984
```

### Picker

`node test-support/pick-tests.js --base 0d674a960`

```text
exit 0
node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node -- viewer/test/app-native-pilot.test.js
```

### Picker-selected viewer file

`node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node -- viewer/test/app-native-pilot.test.js`

```text
exit 0
[cache] viewer-node: 0/1 cached (~0.0s CPU saved), 1 to run
  PASS viewer/test/app-native-pilot.test.js (99.0s) [1/1]
[cache] viewer-node: 1 passed, 0 failed, 0 cached
```

## List each decision you made that this brief did not settle, one line each, naming the file or piece of the design it affected. Write 'none' if there were none.

- `app-native-pilot.test.js` connects the machine's durable events and session-tool requests to the in-process hub through a loopback-only callback server on an ephemeral port.
- `terminalCodex` gives the terminal stand-in a stable idle boundary and separate startup and receipt-bound completion identities.
- `switchLead` uses ordinary thread creation with fixture Codex placement, and the mapper case selects the scripted Codex provider explicitly.
- `fixturePlan` commits only `IDEA.md` in the primary checkout to cover the Spec's minimum saved plan. The mapper reads that file to prove the assigned plan is usable.
- The special restart matrix includes a separate group project lead case.
- The queue case drops a successful machine submit response and temporarily hides the corresponding receipt, then checks the actual submit calls as well as the saved sent history.
- The refusal matrix removes the model at the machine's start boundary and reuses the ordinary launch's saved reservation to check same-session clearing. The restart and handover cases use definite refusals.
