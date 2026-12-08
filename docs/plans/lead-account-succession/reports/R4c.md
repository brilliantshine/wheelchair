# R4c — Second handoff abort

The abort came from a test-harness race. The fake machine registered the second candidate before the launch response reached the fixture. The test waited for that registration and marked the pane ready. The fixture then handled the launch response and overwrote the pane status with `starting`. At promotion, the hub candidate remained live and ready, but the machine inspection failed `pane.status === 'ready'` at `viewer/app/succession.js:221`.

## Reproduction under load

I temporarily logged every candidate predicate at the revalidation failure. In one shell I ran `node --test --test-concurrency=8 viewer/test/*.test.js`. Alongside it I ran the loop below. The sixth focused run reproduced the original abort. I stopped the background load run once the focused run captured the failure.

```bash
for i in $(seq 1 100); do
  log="$scratch/target-repro-$i.log"
  node --test --test-name-pattern='a second handoff' viewer/test/app-lead-succession.test.js > "$log" 2>&1
  rc=$?
  if [ "$rc" -ne 0 ]; then
    echo "target repro $i exit $rc"
    tail -n 38 "$log"
    break
  fi
done
```

```text
target repro 6 exit 1
TAP version 13
# R4c candidate check {"attempt":"c54e0062-f206-4cbe-9699-bf11ea8e673a","live":true,"ready":true,"succession_candidate":"c54e0062-f206-4cbe-9699-bf11ea8e673a","account":"default-gpt","expectedAccount":"default-gpt","provider":"gpt","expectedProvider":"gpt","inspection":"running","name":"wc-t1-lead-3","expectedName":"wc-t1-lead-3","restart_attempt":"c54e0062-f206-4cbe-9699-bf11ea8e673a","idle_start":true,"status":"starting","identityDisagreement":false}
# Subtest: a second handoff appends a second edge and Agents shows three lead positions
not ok 1 - a second handoff appends a second edge and Agents shows three lead positions
  ---
  duration_ms: 578.258935
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w29/viewer/test/app-lead-succession.test.js:974:1'
  failureType: 'testCodeFailure'
  error: 'candidate no longer ready'
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 'aborted'
  actual: 'aborted'
  operator: 'notStrictEqual'
  ...
# tests 1
# pass 0
# fail 1
```

The shared fake starts with `ready` and registers its pane before replying (`viewer/test/helpers/app-machine.js:320`, `:325`, `:326`). The real machine constructs the session as `starting`, registers it, then later writes `ready` before emitting that event (`machine/service.js:1392`, `:1421`, `:2155`, `:2185`). The fixture fix models that ordering. I removed the temporary revalidation logging.

## Implementation

| File and line | Behavior |
|---|---|
| `viewer/test/app-lead-succession.test.js:43` | Set newly registered idle panes to `starting` and initialize their lead-input state before publishing them in the fake machine's session map. |
| `viewer/test/app-lead-succession.test.js:91` | Return the launch reply without writing the pane state. |
| `viewer/test/app-lead-succession.test.js:205` | Install the same registration behavior after the restarted machine restores its original panes. |
| `viewer/test/app-lead-succession.test.js:993` | Wait for the second candidate's exact restart attempt before signaling ready. |

| Brief item | Test or check |
|---|---|
| 1. Reproduce and identify the failed condition | `a second handoff appends a second edge and Agents shows three lead positions`, `viewer/test/app-lead-succession.test.js:982`. |
| 2. Classify and fix | Forced launch-reply ordering in the same test, `viewer/test/app-lead-succession.test.js:982`. |
| 3. Repeat the focused file and full viewer suite | 20 runs of `viewer/test/app-lead-succession.test.js` and three runs of `viewer/test/*.test.js` at concurrency 4. The existing second-handoff case is at `viewer/test/app-lead-succession.test.js:982`. |

## Forced replay

A scratch-only preload delayed handling the second launch reply until the test's ready event completed, then held the fence until the fixture processed that reply. I ran the existing second-handoff test against the baseline source and the fixed source with that same ordering. The fix preserved the ready pane and both handoffs. There is no new committed test.

```bash
git show ce929dfa3:viewer/test/app-lead-succession.test.js > "$scratch/baseline-test.js"
for replay_source in "$scratch/baseline-test.js" ''; do
  R4C_TEST_SOURCE="$replay_source" node --require "$scratch/force-ready-before-reply.cjs" --test \
    --test-name-pattern='a second handoff' viewer/test/app-lead-succession.test.js
done
```

```text
baseline exit 1
# ready event processed, pane status: ready
# launch reply processed, pane status: starting
not ok 1 - a second handoff appends a second edge and Agents shows three lead positions
  error: 'candidate no longer ready'
# pass 0
# fail 1
fixed exit 0
# ready event processed, pane status: ready
# launch reply processed, pane status: ready
ok 1 - a second handoff appends a second edge and Agents shows three lead positions
# pass 1
# fail 0
```

## Choices

- `viewer/test/app-lead-succession.test.js` initializes idle starts at fake-machine registration because waiting on the reply alone would still expose a premature `ready` pane to hub inspection.
- The restarted fixture installs registration handling after restoring its saved panes so the setup applies to new starts.
- The second-handoff test matches its pane by `restart_attempt` before sending the ready event.
- The ordering replay used a scratch preload to compare baseline and fixed sources without adding a test-only hook to the repository.

## Repeated validation

I saved each invocation's complete TAP output and captured its exit code before filtering it. Logs are in `/tmp/wc-1000/19acd3a42982/wc-scratch-xw4rYN`.

### Succession test file, 20 runs

```bash
for i in $(seq 1 20); do
  log="$scratch/focused-$i.log"
  node --test viewer/test/app-lead-succession.test.js > "$log" 2>&1
  rc=$?
  echo "run $i exit $rc"
  tail -n 80 "$log" > "$scratch/focused-$i.tail"
  rg '^# fail' "$log"
done
```

```text
run 1 exit 0
# fail 0
run 2 exit 0
# fail 0
run 3 exit 0
# fail 0
run 4 exit 0
# fail 0
run 5 exit 0
# fail 0
run 6 exit 0
# fail 0
run 7 exit 0
# fail 0
run 8 exit 0
# fail 0
run 9 exit 0
# fail 0
run 10 exit 0
# fail 0
run 11 exit 0
# fail 0
run 12 exit 0
# fail 0
run 13 exit 0
# fail 0
run 14 exit 0
# fail 0
run 15 exit 0
# fail 0
run 16 exit 0
# fail 0
run 17 exit 0
# fail 0
run 18 exit 0
# fail 0
run 19 exit 0
# fail 0
run 20 exit 0
# fail 0
```

### Full viewer suite, three runs

```bash
for i in 1 2 3; do
  log="$scratch/viewer-$i.log"
  node --test --test-concurrency=4 viewer/test/*.test.js > "$log" 2>&1
  rc=$?
  echo "run $i exit $rc"
  tail -n 80 "$log" > "$scratch/viewer-$i.tail"
  rg '^# (pass|fail)' "$log"
done
```

```text
run 1 exit 1
# pass 2047
# fail 1
run 2 exit 0
# pass 2048
# fail 0
run 3 exit 0
# pass 2048
# fail 0
```

The second-handoff test produced this line in each of the three full runs.

```text
ok 765 - a second handoff appends a second edge and Agents shows three lead positions
```

### Separate failure in the first full run

The first full run passed the second-handoff test. The session-history test at `viewer/test/app-session-history.test.js:146` failed on a one-millisecond difference. Its file passed in isolation.

```text
not ok 1196 - credential retraction sorts at its retraction time
    Expected values to be strictly equal:
    + actual - expected

    + '2026-12-08T07:07:59.020Z'
    - '2026-12-08T07:07:59.021Z'
```

```bash
node --test viewer/test/app-session-history.test.js
```

```text
exit 0
ok 11 - credential retraction sorts at its retraction time
# tests 11
# pass 11
# fail 0
```

### Captured TAP tails

<details>
<summary>Succession test file run 1</summary>

```text
run 1 exit 0
ok 46 - initialization gate blocks keys and Send now and handles failed
  ---
  duration_ms: 113.992021
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles interrupted
ok 47 - initialization gate blocks keys and Send now and handles interrupted
  ---
  duration_ms: 112.689872
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles limited
ok 48 - initialization gate blocks keys and Send now and handles limited
  ---
  duration_ms: 107.630878
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles reset limit
ok 49 - initialization gate blocks keys and Send now and handles reset limit
  ---
  duration_ms: 111.035038
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles permission
ok 50 - initialization gate blocks keys and Send now and handles permission
  ---
  duration_ms: 104.268769
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles deadline
ok 51 - initialization gate blocks keys and Send now and handles deadline
  ---
  duration_ms: 122.331428
  type: 'test'
  ...
# Subtest: a second handoff appends a second edge and Agents shows three lead positions
ok 52 - a second handoff appends a second edge and Agents shows three lead positions
  ---
  duration_ms: 709.899307
  type: 'test'
  ...
# Subtest: confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
ok 53 - confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
  ---
  duration_ms: 235.065205
  type: 'test'
  ...
# Subtest: a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
ok 54 - a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
  ---
  duration_ms: 150.577383
  type: 'test'
  ...
# Subtest: handoff prompt carries current plan files, answers, children, recent exchange and history cursor
ok 55 - handoff prompt carries current plan files, answers, children, recent exchange and history cursor
  ---
  duration_ms: 108.529712
  type: 'test'
  ...
# Subtest: remote handoff context includes readable completion
ok 56 - remote handoff context includes readable completion
  ---
  duration_ms: 135.326006
  type: 'test'
  ...
# Subtest: promoted lead exposes its initialization context as a brief
ok 57 - promoted lead exposes its initialization context as a brief
  ---
  duration_ms: 117.196427
  type: 'test'
  ...
1..57
# tests 57
# suites 0
# pass 57
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 7926.823239
```

</details>

<details>
<summary>Succession test file run 2</summary>

```text
run 2 exit 0
ok 46 - initialization gate blocks keys and Send now and handles failed
  ---
  duration_ms: 108.197834
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles interrupted
ok 47 - initialization gate blocks keys and Send now and handles interrupted
  ---
  duration_ms: 108.381957
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles limited
ok 48 - initialization gate blocks keys and Send now and handles limited
  ---
  duration_ms: 108.156165
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles reset limit
ok 49 - initialization gate blocks keys and Send now and handles reset limit
  ---
  duration_ms: 108.450289
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles permission
ok 50 - initialization gate blocks keys and Send now and handles permission
  ---
  duration_ms: 103.224243
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles deadline
ok 51 - initialization gate blocks keys and Send now and handles deadline
  ---
  duration_ms: 107.061545
  type: 'test'
  ...
# Subtest: a second handoff appends a second edge and Agents shows three lead positions
ok 52 - a second handoff appends a second edge and Agents shows three lead positions
  ---
  duration_ms: 594.731026
  type: 'test'
  ...
# Subtest: confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
ok 53 - confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
  ---
  duration_ms: 190.390594
  type: 'test'
  ...
# Subtest: a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
ok 54 - a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
  ---
  duration_ms: 115.789147
  type: 'test'
  ...
# Subtest: handoff prompt carries current plan files, answers, children, recent exchange and history cursor
ok 55 - handoff prompt carries current plan files, answers, children, recent exchange and history cursor
  ---
  duration_ms: 107.509624
  type: 'test'
  ...
# Subtest: remote handoff context includes readable completion
ok 56 - remote handoff context includes readable completion
  ---
  duration_ms: 169.131051
  type: 'test'
  ...
# Subtest: promoted lead exposes its initialization context as a brief
ok 57 - promoted lead exposes its initialization context as a brief
  ---
  duration_ms: 134.023405
  type: 'test'
  ...
1..57
# tests 57
# suites 0
# pass 57
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 7494.479583
```

</details>

<details>
<summary>Succession test file run 3</summary>

```text
run 3 exit 0
ok 46 - initialization gate blocks keys and Send now and handles failed
  ---
  duration_ms: 119.585879
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles interrupted
ok 47 - initialization gate blocks keys and Send now and handles interrupted
  ---
  duration_ms: 114.318585
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles limited
ok 48 - initialization gate blocks keys and Send now and handles limited
  ---
  duration_ms: 129.50116
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles reset limit
ok 49 - initialization gate blocks keys and Send now and handles reset limit
  ---
  duration_ms: 126.117789
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles permission
ok 50 - initialization gate blocks keys and Send now and handles permission
  ---
  duration_ms: 120.867308
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles deadline
ok 51 - initialization gate blocks keys and Send now and handles deadline
  ---
  duration_ms: 132.325938
  type: 'test'
  ...
# Subtest: a second handoff appends a second edge and Agents shows three lead positions
ok 52 - a second handoff appends a second edge and Agents shows three lead positions
  ---
  duration_ms: 703.665427
  type: 'test'
  ...
# Subtest: confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
ok 53 - confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
  ---
  duration_ms: 227.894715
  type: 'test'
  ...
# Subtest: a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
ok 54 - a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
  ---
  duration_ms: 171.51323
  type: 'test'
  ...
# Subtest: handoff prompt carries current plan files, answers, children, recent exchange and history cursor
ok 55 - handoff prompt carries current plan files, answers, children, recent exchange and history cursor
  ---
  duration_ms: 147.773541
  type: 'test'
  ...
# Subtest: remote handoff context includes readable completion
ok 56 - remote handoff context includes readable completion
  ---
  duration_ms: 168.47901
  type: 'test'
  ...
# Subtest: promoted lead exposes its initialization context as a brief
ok 57 - promoted lead exposes its initialization context as a brief
  ---
  duration_ms: 131.290923
  type: 'test'
  ...
1..57
# tests 57
# suites 0
# pass 57
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 7713.696374
```

</details>

<details>
<summary>Succession test file run 4</summary>

```text
run 4 exit 0
ok 46 - initialization gate blocks keys and Send now and handles failed
  ---
  duration_ms: 115.506623
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles interrupted
ok 47 - initialization gate blocks keys and Send now and handles interrupted
  ---
  duration_ms: 104.119219
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles limited
ok 48 - initialization gate blocks keys and Send now and handles limited
  ---
  duration_ms: 112.107633
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles reset limit
ok 49 - initialization gate blocks keys and Send now and handles reset limit
  ---
  duration_ms: 105.889474
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles permission
ok 50 - initialization gate blocks keys and Send now and handles permission
  ---
  duration_ms: 120.228521
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles deadline
ok 51 - initialization gate blocks keys and Send now and handles deadline
  ---
  duration_ms: 109.229752
  type: 'test'
  ...
# Subtest: a second handoff appends a second edge and Agents shows three lead positions
ok 52 - a second handoff appends a second edge and Agents shows three lead positions
  ---
  duration_ms: 664.143626
  type: 'test'
  ...
# Subtest: confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
ok 53 - confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
  ---
  duration_ms: 201.135031
  type: 'test'
  ...
# Subtest: a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
ok 54 - a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
  ---
  duration_ms: 117.449741
  type: 'test'
  ...
# Subtest: handoff prompt carries current plan files, answers, children, recent exchange and history cursor
ok 55 - handoff prompt carries current plan files, answers, children, recent exchange and history cursor
  ---
  duration_ms: 107.777766
  type: 'test'
  ...
# Subtest: remote handoff context includes readable completion
ok 56 - remote handoff context includes readable completion
  ---
  duration_ms: 125.66561
  type: 'test'
  ...
# Subtest: promoted lead exposes its initialization context as a brief
ok 57 - promoted lead exposes its initialization context as a brief
  ---
  duration_ms: 106.440291
  type: 'test'
  ...
1..57
# tests 57
# suites 0
# pass 57
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 7570.049572
```

</details>

<details>
<summary>Succession test file run 5</summary>

```text
run 5 exit 0
ok 46 - initialization gate blocks keys and Send now and handles failed
  ---
  duration_ms: 127.238517
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles interrupted
ok 47 - initialization gate blocks keys and Send now and handles interrupted
  ---
  duration_ms: 143.955294
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles limited
ok 48 - initialization gate blocks keys and Send now and handles limited
  ---
  duration_ms: 131.926951
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles reset limit
ok 49 - initialization gate blocks keys and Send now and handles reset limit
  ---
  duration_ms: 122.081163
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles permission
ok 50 - initialization gate blocks keys and Send now and handles permission
  ---
  duration_ms: 109.877935
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles deadline
ok 51 - initialization gate blocks keys and Send now and handles deadline
  ---
  duration_ms: 119.246005
  type: 'test'
  ...
# Subtest: a second handoff appends a second edge and Agents shows three lead positions
ok 52 - a second handoff appends a second edge and Agents shows three lead positions
  ---
  duration_ms: 661.89669
  type: 'test'
  ...
# Subtest: confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
ok 53 - confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
  ---
  duration_ms: 209.478093
  type: 'test'
  ...
# Subtest: a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
ok 54 - a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
  ---
  duration_ms: 117.307927
  type: 'test'
  ...
# Subtest: handoff prompt carries current plan files, answers, children, recent exchange and history cursor
ok 55 - handoff prompt carries current plan files, answers, children, recent exchange and history cursor
  ---
  duration_ms: 98.31783
  type: 'test'
  ...
# Subtest: remote handoff context includes readable completion
ok 56 - remote handoff context includes readable completion
  ---
  duration_ms: 136.193605
  type: 'test'
  ...
# Subtest: promoted lead exposes its initialization context as a brief
ok 57 - promoted lead exposes its initialization context as a brief
  ---
  duration_ms: 109.920135
  type: 'test'
  ...
1..57
# tests 57
# suites 0
# pass 57
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 7649.012917
```

</details>

<details>
<summary>Succession test file run 6</summary>

```text
run 6 exit 0
ok 46 - initialization gate blocks keys and Send now and handles failed
  ---
  duration_ms: 138.089521
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles interrupted
ok 47 - initialization gate blocks keys and Send now and handles interrupted
  ---
  duration_ms: 122.649473
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles limited
ok 48 - initialization gate blocks keys and Send now and handles limited
  ---
  duration_ms: 133.993193
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles reset limit
ok 49 - initialization gate blocks keys and Send now and handles reset limit
  ---
  duration_ms: 123.991206
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles permission
ok 50 - initialization gate blocks keys and Send now and handles permission
  ---
  duration_ms: 132.549834
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles deadline
ok 51 - initialization gate blocks keys and Send now and handles deadline
  ---
  duration_ms: 118.575026
  type: 'test'
  ...
# Subtest: a second handoff appends a second edge and Agents shows three lead positions
ok 52 - a second handoff appends a second edge and Agents shows three lead positions
  ---
  duration_ms: 661.062986
  type: 'test'
  ...
# Subtest: confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
ok 53 - confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
  ---
  duration_ms: 217.573039
  type: 'test'
  ...
# Subtest: a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
ok 54 - a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
  ---
  duration_ms: 126.853427
  type: 'test'
  ...
# Subtest: handoff prompt carries current plan files, answers, children, recent exchange and history cursor
ok 55 - handoff prompt carries current plan files, answers, children, recent exchange and history cursor
  ---
  duration_ms: 106.313706
  type: 'test'
  ...
# Subtest: remote handoff context includes readable completion
ok 56 - remote handoff context includes readable completion
  ---
  duration_ms: 122.638882
  type: 'test'
  ...
# Subtest: promoted lead exposes its initialization context as a brief
ok 57 - promoted lead exposes its initialization context as a brief
  ---
  duration_ms: 110.510136
  type: 'test'
  ...
1..57
# tests 57
# suites 0
# pass 57
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 7829.934102
```

</details>

<details>
<summary>Succession test file run 7</summary>

```text
run 7 exit 0
ok 46 - initialization gate blocks keys and Send now and handles failed
  ---
  duration_ms: 108.104581
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles interrupted
ok 47 - initialization gate blocks keys and Send now and handles interrupted
  ---
  duration_ms: 108.623246
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles limited
ok 48 - initialization gate blocks keys and Send now and handles limited
  ---
  duration_ms: 113.796509
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles reset limit
ok 49 - initialization gate blocks keys and Send now and handles reset limit
  ---
  duration_ms: 118.628659
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles permission
ok 50 - initialization gate blocks keys and Send now and handles permission
  ---
  duration_ms: 102.136633
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles deadline
ok 51 - initialization gate blocks keys and Send now and handles deadline
  ---
  duration_ms: 112.862107
  type: 'test'
  ...
# Subtest: a second handoff appends a second edge and Agents shows three lead positions
ok 52 - a second handoff appends a second edge and Agents shows three lead positions
  ---
  duration_ms: 600.881667
  type: 'test'
  ...
# Subtest: confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
ok 53 - confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
  ---
  duration_ms: 200.101894
  type: 'test'
  ...
# Subtest: a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
ok 54 - a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
  ---
  duration_ms: 117.45698
  type: 'test'
  ...
# Subtest: handoff prompt carries current plan files, answers, children, recent exchange and history cursor
ok 55 - handoff prompt carries current plan files, answers, children, recent exchange and history cursor
  ---
  duration_ms: 97.439763
  type: 'test'
  ...
# Subtest: remote handoff context includes readable completion
ok 56 - remote handoff context includes readable completion
  ---
  duration_ms: 127.165284
  type: 'test'
  ...
# Subtest: promoted lead exposes its initialization context as a brief
ok 57 - promoted lead exposes its initialization context as a brief
  ---
  duration_ms: 110.749223
  type: 'test'
  ...
1..57
# tests 57
# suites 0
# pass 57
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 7716.264296
```

</details>

<details>
<summary>Succession test file run 8</summary>

```text
run 8 exit 0
ok 46 - initialization gate blocks keys and Send now and handles failed
  ---
  duration_ms: 117.355446
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles interrupted
ok 47 - initialization gate blocks keys and Send now and handles interrupted
  ---
  duration_ms: 112.093722
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles limited
ok 48 - initialization gate blocks keys and Send now and handles limited
  ---
  duration_ms: 112.56206
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles reset limit
ok 49 - initialization gate blocks keys and Send now and handles reset limit
  ---
  duration_ms: 104.918298
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles permission
ok 50 - initialization gate blocks keys and Send now and handles permission
  ---
  duration_ms: 112.345875
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles deadline
ok 51 - initialization gate blocks keys and Send now and handles deadline
  ---
  duration_ms: 102.729419
  type: 'test'
  ...
# Subtest: a second handoff appends a second edge and Agents shows three lead positions
ok 52 - a second handoff appends a second edge and Agents shows three lead positions
  ---
  duration_ms: 604.719444
  type: 'test'
  ...
# Subtest: confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
ok 53 - confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
  ---
  duration_ms: 194.54376
  type: 'test'
  ...
# Subtest: a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
ok 54 - a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
  ---
  duration_ms: 110.174571
  type: 'test'
  ...
# Subtest: handoff prompt carries current plan files, answers, children, recent exchange and history cursor
ok 55 - handoff prompt carries current plan files, answers, children, recent exchange and history cursor
  ---
  duration_ms: 107.012265
  type: 'test'
  ...
# Subtest: remote handoff context includes readable completion
ok 56 - remote handoff context includes readable completion
  ---
  duration_ms: 121.636327
  type: 'test'
  ...
# Subtest: promoted lead exposes its initialization context as a brief
ok 57 - promoted lead exposes its initialization context as a brief
  ---
  duration_ms: 103.066186
  type: 'test'
  ...
1..57
# tests 57
# suites 0
# pass 57
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 7275.441479
```

</details>

<details>
<summary>Succession test file run 9</summary>

```text
run 9 exit 0
ok 46 - initialization gate blocks keys and Send now and handles failed
  ---
  duration_ms: 112.553744
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles interrupted
ok 47 - initialization gate blocks keys and Send now and handles interrupted
  ---
  duration_ms: 102.877443
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles limited
ok 48 - initialization gate blocks keys and Send now and handles limited
  ---
  duration_ms: 105.390092
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles reset limit
ok 49 - initialization gate blocks keys and Send now and handles reset limit
  ---
  duration_ms: 103.600459
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles permission
ok 50 - initialization gate blocks keys and Send now and handles permission
  ---
  duration_ms: 113.800976
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles deadline
ok 51 - initialization gate blocks keys and Send now and handles deadline
  ---
  duration_ms: 111.638488
  type: 'test'
  ...
# Subtest: a second handoff appends a second edge and Agents shows three lead positions
ok 52 - a second handoff appends a second edge and Agents shows three lead positions
  ---
  duration_ms: 663.171123
  type: 'test'
  ...
# Subtest: confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
ok 53 - confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
  ---
  duration_ms: 202.533034
  type: 'test'
  ...
# Subtest: a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
ok 54 - a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
  ---
  duration_ms: 116.252298
  type: 'test'
  ...
# Subtest: handoff prompt carries current plan files, answers, children, recent exchange and history cursor
ok 55 - handoff prompt carries current plan files, answers, children, recent exchange and history cursor
  ---
  duration_ms: 104.031877
  type: 'test'
  ...
# Subtest: remote handoff context includes readable completion
ok 56 - remote handoff context includes readable completion
  ---
  duration_ms: 125.561405
  type: 'test'
  ...
# Subtest: promoted lead exposes its initialization context as a brief
ok 57 - promoted lead exposes its initialization context as a brief
  ---
  duration_ms: 110.382859
  type: 'test'
  ...
1..57
# tests 57
# suites 0
# pass 57
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 7294.544816
```

</details>

<details>
<summary>Succession test file run 10</summary>

```text
run 10 exit 0
ok 46 - initialization gate blocks keys and Send now and handles failed
  ---
  duration_ms: 125.34547
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles interrupted
ok 47 - initialization gate blocks keys and Send now and handles interrupted
  ---
  duration_ms: 109.304189
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles limited
ok 48 - initialization gate blocks keys and Send now and handles limited
  ---
  duration_ms: 120.954357
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles reset limit
ok 49 - initialization gate blocks keys and Send now and handles reset limit
  ---
  duration_ms: 110.505314
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles permission
ok 50 - initialization gate blocks keys and Send now and handles permission
  ---
  duration_ms: 113.627143
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles deadline
ok 51 - initialization gate blocks keys and Send now and handles deadline
  ---
  duration_ms: 110.26882
  type: 'test'
  ...
# Subtest: a second handoff appends a second edge and Agents shows three lead positions
ok 52 - a second handoff appends a second edge and Agents shows three lead positions
  ---
  duration_ms: 692.692225
  type: 'test'
  ...
# Subtest: confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
ok 53 - confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
  ---
  duration_ms: 214.073229
  type: 'test'
  ...
# Subtest: a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
ok 54 - a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
  ---
  duration_ms: 116.881163
  type: 'test'
  ...
# Subtest: handoff prompt carries current plan files, answers, children, recent exchange and history cursor
ok 55 - handoff prompt carries current plan files, answers, children, recent exchange and history cursor
  ---
  duration_ms: 111.759359
  type: 'test'
  ...
# Subtest: remote handoff context includes readable completion
ok 56 - remote handoff context includes readable completion
  ---
  duration_ms: 126.763641
  type: 'test'
  ...
# Subtest: promoted lead exposes its initialization context as a brief
ok 57 - promoted lead exposes its initialization context as a brief
  ---
  duration_ms: 99.68607
  type: 'test'
  ...
1..57
# tests 57
# suites 0
# pass 57
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 7536.201008
```

</details>

<details>
<summary>Succession test file run 11</summary>

```text
run 11 exit 0
ok 46 - initialization gate blocks keys and Send now and handles failed
  ---
  duration_ms: 114.151787
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles interrupted
ok 47 - initialization gate blocks keys and Send now and handles interrupted
  ---
  duration_ms: 108.322966
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles limited
ok 48 - initialization gate blocks keys and Send now and handles limited
  ---
  duration_ms: 116.174617
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles reset limit
ok 49 - initialization gate blocks keys and Send now and handles reset limit
  ---
  duration_ms: 109.656355
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles permission
ok 50 - initialization gate blocks keys and Send now and handles permission
  ---
  duration_ms: 106.675856
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles deadline
ok 51 - initialization gate blocks keys and Send now and handles deadline
  ---
  duration_ms: 113.838075
  type: 'test'
  ...
# Subtest: a second handoff appends a second edge and Agents shows three lead positions
ok 52 - a second handoff appends a second edge and Agents shows three lead positions
  ---
  duration_ms: 628.953325
  type: 'test'
  ...
# Subtest: confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
ok 53 - confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
  ---
  duration_ms: 207.992824
  type: 'test'
  ...
# Subtest: a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
ok 54 - a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
  ---
  duration_ms: 126.77387
  type: 'test'
  ...
# Subtest: handoff prompt carries current plan files, answers, children, recent exchange and history cursor
ok 55 - handoff prompt carries current plan files, answers, children, recent exchange and history cursor
  ---
  duration_ms: 98.965808
  type: 'test'
  ...
# Subtest: remote handoff context includes readable completion
ok 56 - remote handoff context includes readable completion
  ---
  duration_ms: 134.752443
  type: 'test'
  ...
# Subtest: promoted lead exposes its initialization context as a brief
ok 57 - promoted lead exposes its initialization context as a brief
  ---
  duration_ms: 102.662268
  type: 'test'
  ...
1..57
# tests 57
# suites 0
# pass 57
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 7423.406643
```

</details>

<details>
<summary>Succession test file run 12</summary>

```text
run 12 exit 0
ok 46 - initialization gate blocks keys and Send now and handles failed
  ---
  duration_ms: 103.305752
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles interrupted
ok 47 - initialization gate blocks keys and Send now and handles interrupted
  ---
  duration_ms: 111.716054
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles limited
ok 48 - initialization gate blocks keys and Send now and handles limited
  ---
  duration_ms: 118.946865
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles reset limit
ok 49 - initialization gate blocks keys and Send now and handles reset limit
  ---
  duration_ms: 121.38468
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles permission
ok 50 - initialization gate blocks keys and Send now and handles permission
  ---
  duration_ms: 107.928469
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles deadline
ok 51 - initialization gate blocks keys and Send now and handles deadline
  ---
  duration_ms: 113.972221
  type: 'test'
  ...
# Subtest: a second handoff appends a second edge and Agents shows three lead positions
ok 52 - a second handoff appends a second edge and Agents shows three lead positions
  ---
  duration_ms: 667.773516
  type: 'test'
  ...
# Subtest: confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
ok 53 - confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
  ---
  duration_ms: 198.129914
  type: 'test'
  ...
# Subtest: a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
ok 54 - a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
  ---
  duration_ms: 120.836469
  type: 'test'
  ...
# Subtest: handoff prompt carries current plan files, answers, children, recent exchange and history cursor
ok 55 - handoff prompt carries current plan files, answers, children, recent exchange and history cursor
  ---
  duration_ms: 97.143091
  type: 'test'
  ...
# Subtest: remote handoff context includes readable completion
ok 56 - remote handoff context includes readable completion
  ---
  duration_ms: 128.361273
  type: 'test'
  ...
# Subtest: promoted lead exposes its initialization context as a brief
ok 57 - promoted lead exposes its initialization context as a brief
  ---
  duration_ms: 99.563423
  type: 'test'
  ...
1..57
# tests 57
# suites 0
# pass 57
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 7408.731287
```

</details>

<details>
<summary>Succession test file run 13</summary>

```text
run 13 exit 0
ok 46 - initialization gate blocks keys and Send now and handles failed
  ---
  duration_ms: 105.925226
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles interrupted
ok 47 - initialization gate blocks keys and Send now and handles interrupted
  ---
  duration_ms: 106.018003
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles limited
ok 48 - initialization gate blocks keys and Send now and handles limited
  ---
  duration_ms: 105.115893
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles reset limit
ok 49 - initialization gate blocks keys and Send now and handles reset limit
  ---
  duration_ms: 110.18167
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles permission
ok 50 - initialization gate blocks keys and Send now and handles permission
  ---
  duration_ms: 119.24761
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles deadline
ok 51 - initialization gate blocks keys and Send now and handles deadline
  ---
  duration_ms: 105.072751
  type: 'test'
  ...
# Subtest: a second handoff appends a second edge and Agents shows three lead positions
ok 52 - a second handoff appends a second edge and Agents shows three lead positions
  ---
  duration_ms: 597.742597
  type: 'test'
  ...
# Subtest: confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
ok 53 - confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
  ---
  duration_ms: 192.037836
  type: 'test'
  ...
# Subtest: a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
ok 54 - a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
  ---
  duration_ms: 110.951076
  type: 'test'
  ...
# Subtest: handoff prompt carries current plan files, answers, children, recent exchange and history cursor
ok 55 - handoff prompt carries current plan files, answers, children, recent exchange and history cursor
  ---
  duration_ms: 105.559002
  type: 'test'
  ...
# Subtest: remote handoff context includes readable completion
ok 56 - remote handoff context includes readable completion
  ---
  duration_ms: 119.924609
  type: 'test'
  ...
# Subtest: promoted lead exposes its initialization context as a brief
ok 57 - promoted lead exposes its initialization context as a brief
  ---
  duration_ms: 102.709167
  type: 'test'
  ...
1..57
# tests 57
# suites 0
# pass 57
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 7195.949903
```

</details>

<details>
<summary>Succession test file run 14</summary>

```text
run 14 exit 0
ok 46 - initialization gate blocks keys and Send now and handles failed
  ---
  duration_ms: 105.872103
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles interrupted
ok 47 - initialization gate blocks keys and Send now and handles interrupted
  ---
  duration_ms: 108.642737
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles limited
ok 48 - initialization gate blocks keys and Send now and handles limited
  ---
  duration_ms: 111.152531
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles reset limit
ok 49 - initialization gate blocks keys and Send now and handles reset limit
  ---
  duration_ms: 102.610647
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles permission
ok 50 - initialization gate blocks keys and Send now and handles permission
  ---
  duration_ms: 110.012815
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles deadline
ok 51 - initialization gate blocks keys and Send now and handles deadline
  ---
  duration_ms: 105.44323
  type: 'test'
  ...
# Subtest: a second handoff appends a second edge and Agents shows three lead positions
ok 52 - a second handoff appends a second edge and Agents shows three lead positions
  ---
  duration_ms: 608.337426
  type: 'test'
  ...
# Subtest: confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
ok 53 - confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
  ---
  duration_ms: 210.715011
  type: 'test'
  ...
# Subtest: a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
ok 54 - a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
  ---
  duration_ms: 114.147977
  type: 'test'
  ...
# Subtest: handoff prompt carries current plan files, answers, children, recent exchange and history cursor
ok 55 - handoff prompt carries current plan files, answers, children, recent exchange and history cursor
  ---
  duration_ms: 101.442516
  type: 'test'
  ...
# Subtest: remote handoff context includes readable completion
ok 56 - remote handoff context includes readable completion
  ---
  duration_ms: 114.914126
  type: 'test'
  ...
# Subtest: promoted lead exposes its initialization context as a brief
ok 57 - promoted lead exposes its initialization context as a brief
  ---
  duration_ms: 98.440457
  type: 'test'
  ...
1..57
# tests 57
# suites 0
# pass 57
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 7328.166596
```

</details>

<details>
<summary>Succession test file run 15</summary>

```text
run 15 exit 0
ok 46 - initialization gate blocks keys and Send now and handles failed
  ---
  duration_ms: 115.661981
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles interrupted
ok 47 - initialization gate blocks keys and Send now and handles interrupted
  ---
  duration_ms: 118.839606
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles limited
ok 48 - initialization gate blocks keys and Send now and handles limited
  ---
  duration_ms: 115.613477
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles reset limit
ok 49 - initialization gate blocks keys and Send now and handles reset limit
  ---
  duration_ms: 117.194891
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles permission
ok 50 - initialization gate blocks keys and Send now and handles permission
  ---
  duration_ms: 105.469339
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles deadline
ok 51 - initialization gate blocks keys and Send now and handles deadline
  ---
  duration_ms: 119.886184
  type: 'test'
  ...
# Subtest: a second handoff appends a second edge and Agents shows three lead positions
ok 52 - a second handoff appends a second edge and Agents shows three lead positions
  ---
  duration_ms: 814.28242
  type: 'test'
  ...
# Subtest: confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
ok 53 - confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
  ---
  duration_ms: 227.582525
  type: 'test'
  ...
# Subtest: a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
ok 54 - a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
  ---
  duration_ms: 127.76753
  type: 'test'
  ...
# Subtest: handoff prompt carries current plan files, answers, children, recent exchange and history cursor
ok 55 - handoff prompt carries current plan files, answers, children, recent exchange and history cursor
  ---
  duration_ms: 105.113176
  type: 'test'
  ...
# Subtest: remote handoff context includes readable completion
ok 56 - remote handoff context includes readable completion
  ---
  duration_ms: 125.830064
  type: 'test'
  ...
# Subtest: promoted lead exposes its initialization context as a brief
ok 57 - promoted lead exposes its initialization context as a brief
  ---
  duration_ms: 111.002353
  type: 'test'
  ...
1..57
# tests 57
# suites 0
# pass 57
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 8279.172022
```

</details>

<details>
<summary>Succession test file run 16</summary>

```text
run 16 exit 0
ok 46 - initialization gate blocks keys and Send now and handles failed
  ---
  duration_ms: 117.021708
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles interrupted
ok 47 - initialization gate blocks keys and Send now and handles interrupted
  ---
  duration_ms: 107.802594
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles limited
ok 48 - initialization gate blocks keys and Send now and handles limited
  ---
  duration_ms: 122.038151
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles reset limit
ok 49 - initialization gate blocks keys and Send now and handles reset limit
  ---
  duration_ms: 108.439886
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles permission
ok 50 - initialization gate blocks keys and Send now and handles permission
  ---
  duration_ms: 116.234568
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles deadline
ok 51 - initialization gate blocks keys and Send now and handles deadline
  ---
  duration_ms: 107.148471
  type: 'test'
  ...
# Subtest: a second handoff appends a second edge and Agents shows three lead positions
ok 52 - a second handoff appends a second edge and Agents shows three lead positions
  ---
  duration_ms: 614.943707
  type: 'test'
  ...
# Subtest: confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
ok 53 - confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
  ---
  duration_ms: 189.968223
  type: 'test'
  ...
# Subtest: a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
ok 54 - a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
  ---
  duration_ms: 117.451212
  type: 'test'
  ...
# Subtest: handoff prompt carries current plan files, answers, children, recent exchange and history cursor
ok 55 - handoff prompt carries current plan files, answers, children, recent exchange and history cursor
  ---
  duration_ms: 103.198562
  type: 'test'
  ...
# Subtest: remote handoff context includes readable completion
ok 56 - remote handoff context includes readable completion
  ---
  duration_ms: 121.737094
  type: 'test'
  ...
# Subtest: promoted lead exposes its initialization context as a brief
ok 57 - promoted lead exposes its initialization context as a brief
  ---
  duration_ms: 97.885731
  type: 'test'
  ...
1..57
# tests 57
# suites 0
# pass 57
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 7478.635026
```

</details>

<details>
<summary>Succession test file run 17</summary>

```text
run 17 exit 0
ok 46 - initialization gate blocks keys and Send now and handles failed
  ---
  duration_ms: 105.60625
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles interrupted
ok 47 - initialization gate blocks keys and Send now and handles interrupted
  ---
  duration_ms: 104.70926
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles limited
ok 48 - initialization gate blocks keys and Send now and handles limited
  ---
  duration_ms: 105.195853
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles reset limit
ok 49 - initialization gate blocks keys and Send now and handles reset limit
  ---
  duration_ms: 116.766328
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles permission
ok 50 - initialization gate blocks keys and Send now and handles permission
  ---
  duration_ms: 120.548462
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles deadline
ok 51 - initialization gate blocks keys and Send now and handles deadline
  ---
  duration_ms: 126.807698
  type: 'test'
  ...
# Subtest: a second handoff appends a second edge and Agents shows three lead positions
ok 52 - a second handoff appends a second edge and Agents shows three lead positions
  ---
  duration_ms: 705.393992
  type: 'test'
  ...
# Subtest: confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
ok 53 - confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
  ---
  duration_ms: 196.206507
  type: 'test'
  ...
# Subtest: a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
ok 54 - a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
  ---
  duration_ms: 118.892766
  type: 'test'
  ...
# Subtest: handoff prompt carries current plan files, answers, children, recent exchange and history cursor
ok 55 - handoff prompt carries current plan files, answers, children, recent exchange and history cursor
  ---
  duration_ms: 103.574934
  type: 'test'
  ...
# Subtest: remote handoff context includes readable completion
ok 56 - remote handoff context includes readable completion
  ---
  duration_ms: 124.378058
  type: 'test'
  ...
# Subtest: promoted lead exposes its initialization context as a brief
ok 57 - promoted lead exposes its initialization context as a brief
  ---
  duration_ms: 100.642638
  type: 'test'
  ...
1..57
# tests 57
# suites 0
# pass 57
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 7251.814904
```

</details>

<details>
<summary>Succession test file run 18</summary>

```text
run 18 exit 0
ok 46 - initialization gate blocks keys and Send now and handles failed
  ---
  duration_ms: 112.535942
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles interrupted
ok 47 - initialization gate blocks keys and Send now and handles interrupted
  ---
  duration_ms: 111.722181
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles limited
ok 48 - initialization gate blocks keys and Send now and handles limited
  ---
  duration_ms: 131.877281
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles reset limit
ok 49 - initialization gate blocks keys and Send now and handles reset limit
  ---
  duration_ms: 116.559569
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles permission
ok 50 - initialization gate blocks keys and Send now and handles permission
  ---
  duration_ms: 115.349549
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles deadline
ok 51 - initialization gate blocks keys and Send now and handles deadline
  ---
  duration_ms: 118.412164
  type: 'test'
  ...
# Subtest: a second handoff appends a second edge and Agents shows three lead positions
ok 52 - a second handoff appends a second edge and Agents shows three lead positions
  ---
  duration_ms: 719.421946
  type: 'test'
  ...
# Subtest: confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
ok 53 - confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
  ---
  duration_ms: 226.305871
  type: 'test'
  ...
# Subtest: a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
ok 54 - a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
  ---
  duration_ms: 121.840409
  type: 'test'
  ...
# Subtest: handoff prompt carries current plan files, answers, children, recent exchange and history cursor
ok 55 - handoff prompt carries current plan files, answers, children, recent exchange and history cursor
  ---
  duration_ms: 110.732352
  type: 'test'
  ...
# Subtest: remote handoff context includes readable completion
ok 56 - remote handoff context includes readable completion
  ---
  duration_ms: 135.198983
  type: 'test'
  ...
# Subtest: promoted lead exposes its initialization context as a brief
ok 57 - promoted lead exposes its initialization context as a brief
  ---
  duration_ms: 108.10935
  type: 'test'
  ...
1..57
# tests 57
# suites 0
# pass 57
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 7499.083013
```

</details>

<details>
<summary>Succession test file run 19</summary>

```text
run 19 exit 0
ok 46 - initialization gate blocks keys and Send now and handles failed
  ---
  duration_ms: 120.947335
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles interrupted
ok 47 - initialization gate blocks keys and Send now and handles interrupted
  ---
  duration_ms: 115.811905
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles limited
ok 48 - initialization gate blocks keys and Send now and handles limited
  ---
  duration_ms: 127.362301
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles reset limit
ok 49 - initialization gate blocks keys and Send now and handles reset limit
  ---
  duration_ms: 110.060202
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles permission
ok 50 - initialization gate blocks keys and Send now and handles permission
  ---
  duration_ms: 121.325872
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles deadline
ok 51 - initialization gate blocks keys and Send now and handles deadline
  ---
  duration_ms: 116.553638
  type: 'test'
  ...
# Subtest: a second handoff appends a second edge and Agents shows three lead positions
ok 52 - a second handoff appends a second edge and Agents shows three lead positions
  ---
  duration_ms: 708.544717
  type: 'test'
  ...
# Subtest: confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
ok 53 - confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
  ---
  duration_ms: 200.092247
  type: 'test'
  ...
# Subtest: a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
ok 54 - a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
  ---
  duration_ms: 109.071185
  type: 'test'
  ...
# Subtest: handoff prompt carries current plan files, answers, children, recent exchange and history cursor
ok 55 - handoff prompt carries current plan files, answers, children, recent exchange and history cursor
  ---
  duration_ms: 99.15261
  type: 'test'
  ...
# Subtest: remote handoff context includes readable completion
ok 56 - remote handoff context includes readable completion
  ---
  duration_ms: 109.743325
  type: 'test'
  ...
# Subtest: promoted lead exposes its initialization context as a brief
ok 57 - promoted lead exposes its initialization context as a brief
  ---
  duration_ms: 102.928382
  type: 'test'
  ...
1..57
# tests 57
# suites 0
# pass 57
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 7435.352996
```

</details>

<details>
<summary>Succession test file run 20</summary>

```text
run 20 exit 0
ok 46 - initialization gate blocks keys and Send now and handles failed
  ---
  duration_ms: 128.099323
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles interrupted
ok 47 - initialization gate blocks keys and Send now and handles interrupted
  ---
  duration_ms: 133.487609
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles limited
ok 48 - initialization gate blocks keys and Send now and handles limited
  ---
  duration_ms: 137.245357
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles reset limit
ok 49 - initialization gate blocks keys and Send now and handles reset limit
  ---
  duration_ms: 117.461588
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles permission
ok 50 - initialization gate blocks keys and Send now and handles permission
  ---
  duration_ms: 123.536962
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles deadline
ok 51 - initialization gate blocks keys and Send now and handles deadline
  ---
  duration_ms: 149.734062
  type: 'test'
  ...
# Subtest: a second handoff appends a second edge and Agents shows three lead positions
ok 52 - a second handoff appends a second edge and Agents shows three lead positions
  ---
  duration_ms: 920.656632
  type: 'test'
  ...
# Subtest: confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
ok 53 - confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
  ---
  duration_ms: 290.105735
  type: 'test'
  ...
# Subtest: a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
ok 54 - a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
  ---
  duration_ms: 147.60588
  type: 'test'
  ...
# Subtest: handoff prompt carries current plan files, answers, children, recent exchange and history cursor
ok 55 - handoff prompt carries current plan files, answers, children, recent exchange and history cursor
  ---
  duration_ms: 128.263617
  type: 'test'
  ...
# Subtest: remote handoff context includes readable completion
ok 56 - remote handoff context includes readable completion
  ---
  duration_ms: 158.447475
  type: 'test'
  ...
# Subtest: promoted lead exposes its initialization context as a brief
ok 57 - promoted lead exposes its initialization context as a brief
  ---
  duration_ms: 118.642293
  type: 'test'
  ...
1..57
# tests 57
# suites 0
# pass 57
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 8005.916908
```

</details>

<details>
<summary>Full viewer suite run 1</summary>

```text
run 1 exit 1
ok 2016 - win windows passes the operation and unchanged arguments
  ---
  duration_ms: 40.073596
  type: 'test'
  ...
# Subtest: win shot passes the operation and unchanged arguments
ok 2017 - win shot passes the operation and unchanged arguments
  ---
  duration_ms: 39.652558
  type: 'test'
  ...
# Subtest: win stop passes the operation and unchanged arguments
ok 2018 - win stop passes the operation and unchanged arguments
  ---
  duration_ms: 38.962875
  type: 'test'
  ...
# Subtest: win path passes the operation and unchanged arguments
ok 2019 - win path passes the operation and unchanged arguments
  ---
  duration_ms: 45.009763
  type: 'test'
  ...
# Subtest: win non-2xx response is reported with the wc prefix
ok 2020 - win non-2xx response is reported with the wc prefix
  ---
  duration_ms: 40.251056
  type: 'test'
  ...
# Subtest: unknown win op fails without sending a request
ok 2021 - unknown win op fails without sending a request
  ---
  duration_ms: 32.793602
  type: 'test'
  ...
# Subtest: winRequest rejects unknown and missing operations
ok 2022 - winRequest rejects unknown and missing operations
  ---
  duration_ms: 0.518033
  type: 'test'
  ...
# Subtest: win info writes disk warnings to stderr and preserves JSON stdout
ok 2023 - win info writes disk warnings to stderr and preserves JSON stdout
  ---
  duration_ms: 39.392349
  type: 'test'
  ...
# Subtest: the page eligibility regex equals the machine one
ok 2024 - the page eligibility regex equals the machine one
  ---
  duration_ms: 1.20919
  type: 'test'
  ...
# Subtest: the page eligibility function
ok 2025 - the page eligibility function
  ---
  duration_ms: 0.307931
  type: 'test'
  ...
# Subtest: worker effort must be a supported level and cannot exceed the manifest ceiling
ok 2026 - worker effort must be a supported level and cannot exceed the manifest ceiling
  ---
  duration_ms: 2996.149771
  type: 'test'
  ...
# Subtest: stored ZIP has names and bytes readable by Python
ok 2027 - stored ZIP has names and bytes readable by Python
  ---
  duration_ms: 26.837838
  type: 'test'
  ...
1..2027
# tests 2048
# suites 0
# pass 2047
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 224466.715469
```

</details>

<details>
<summary>Full viewer suite run 2</summary>

```text
run 2 exit 0
ok 2016 - win windows passes the operation and unchanged arguments
  ---
  duration_ms: 39.915816
  type: 'test'
  ...
# Subtest: win shot passes the operation and unchanged arguments
ok 2017 - win shot passes the operation and unchanged arguments
  ---
  duration_ms: 41.849716
  type: 'test'
  ...
# Subtest: win stop passes the operation and unchanged arguments
ok 2018 - win stop passes the operation and unchanged arguments
  ---
  duration_ms: 41.437595
  type: 'test'
  ...
# Subtest: win path passes the operation and unchanged arguments
ok 2019 - win path passes the operation and unchanged arguments
  ---
  duration_ms: 44.771399
  type: 'test'
  ...
# Subtest: win non-2xx response is reported with the wc prefix
ok 2020 - win non-2xx response is reported with the wc prefix
  ---
  duration_ms: 42.474034
  type: 'test'
  ...
# Subtest: unknown win op fails without sending a request
ok 2021 - unknown win op fails without sending a request
  ---
  duration_ms: 33.107208
  type: 'test'
  ...
# Subtest: winRequest rejects unknown and missing operations
ok 2022 - winRequest rejects unknown and missing operations
  ---
  duration_ms: 0.615691
  type: 'test'
  ...
# Subtest: win info writes disk warnings to stderr and preserves JSON stdout
ok 2023 - win info writes disk warnings to stderr and preserves JSON stdout
  ---
  duration_ms: 40.163502
  type: 'test'
  ...
# Subtest: the page eligibility regex equals the machine one
ok 2024 - the page eligibility regex equals the machine one
  ---
  duration_ms: 1.4235
  type: 'test'
  ...
# Subtest: the page eligibility function
ok 2025 - the page eligibility function
  ---
  duration_ms: 0.350271
  type: 'test'
  ...
# Subtest: worker effort must be a supported level and cannot exceed the manifest ceiling
ok 2026 - worker effort must be a supported level and cannot exceed the manifest ceiling
  ---
  duration_ms: 3353.077563
  type: 'test'
  ...
# Subtest: stored ZIP has names and bytes readable by Python
ok 2027 - stored ZIP has names and bytes readable by Python
  ---
  duration_ms: 33.563082
  type: 'test'
  ...
1..2027
# tests 2048
# suites 0
# pass 2048
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 231191.278919
```

</details>

<details>
<summary>Full viewer suite run 3</summary>

```text
run 3 exit 0
ok 2016 - win windows passes the operation and unchanged arguments
  ---
  duration_ms: 38.509055
  type: 'test'
  ...
# Subtest: win shot passes the operation and unchanged arguments
ok 2017 - win shot passes the operation and unchanged arguments
  ---
  duration_ms: 40.482609
  type: 'test'
  ...
# Subtest: win stop passes the operation and unchanged arguments
ok 2018 - win stop passes the operation and unchanged arguments
  ---
  duration_ms: 39.272318
  type: 'test'
  ...
# Subtest: win path passes the operation and unchanged arguments
ok 2019 - win path passes the operation and unchanged arguments
  ---
  duration_ms: 39.458847
  type: 'test'
  ...
# Subtest: win non-2xx response is reported with the wc prefix
ok 2020 - win non-2xx response is reported with the wc prefix
  ---
  duration_ms: 40.850906
  type: 'test'
  ...
# Subtest: unknown win op fails without sending a request
ok 2021 - unknown win op fails without sending a request
  ---
  duration_ms: 32.830173
  type: 'test'
  ...
# Subtest: winRequest rejects unknown and missing operations
ok 2022 - winRequest rejects unknown and missing operations
  ---
  duration_ms: 0.853687
  type: 'test'
  ...
# Subtest: win info writes disk warnings to stderr and preserves JSON stdout
ok 2023 - win info writes disk warnings to stderr and preserves JSON stdout
  ---
  duration_ms: 40.48783
  type: 'test'
  ...
# Subtest: the page eligibility regex equals the machine one
ok 2024 - the page eligibility regex equals the machine one
  ---
  duration_ms: 1.129887
  type: 'test'
  ...
# Subtest: the page eligibility function
ok 2025 - the page eligibility function
  ---
  duration_ms: 0.36448
  type: 'test'
  ...
# Subtest: worker effort must be a supported level and cannot exceed the manifest ceiling
ok 2026 - worker effort must be a supported level and cannot exceed the manifest ceiling
  ---
  duration_ms: 3108.760324
  type: 'test'
  ...
# Subtest: stored ZIP has names and bytes readable by Python
ok 2027 - stored ZIP has names and bytes readable by Python
  ---
  duration_ms: 30.069028
  type: 'test'
  ...
1..2027
# tests 2048
# suites 0
# pass 2048
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 226366.888559
```

</details>
