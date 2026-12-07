# R1-E Report — Switch continuation receipt fixture

## Changes

- [machine/test/switch-http.test.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-w25/machine/test/switch-http.test.js): Deepened the fake `tmux` in `Check Once Built: machine restart just after tmux respawn before session state write recovers one respawn and one continuation` so `load-buffer` saves the buffer to `tmux.buffer` (and appends a newline in `commands.log`), `paste-buffer` updates `FAKE_PANE` to show the pasted text in the focused Codex composer (`› <text>`), and `send-keys ... Enter` appends a bound `task_started` (`turn-cob-1`) and `user_message` entry to the restarted Codex rollout under `.wheelchair/accounts/other/` while clearing the composer to a working pane. Added assertions proving one `tmux respawn-pane`, one post-retry continuation `tmux paste-buffer`, one post-retry `tmux send-keys ... Enter`, one `GET /switch/cob-1` lookup, one `POST /submit`, one durable `sent` row tied to `turn-cob-1` on account `other` (`pane_generation: 2`, `turn_ended: false`, `env2` active turn `turn-cob-1`), and `queued-one` remaining queued.

## Validation

### Focused case

```text
$ node --test --test-name-pattern="Check Once Built: machine restart just after tmux respawn before session state write recovers one respawn and one continuation" machine/test/switch-http.test.js > "$SCRATCH/focused.log" 2>&1
focused exit 0
TAP version 13
# machine service listening on 127.0.0.1:44299
# machine service listening on 127.0.0.1:44413
# Subtest: Check Once Built: machine restart just after tmux respawn before session state write recovers one respawn and one continuation
ok 1 - Check Once Built: machine restart just after tmux respawn before session state write recovers one respawn and one continuation
  ---
  duration_ms: 613.812195
  type: 'test'
  ...
1..1
# tests 1
# suites 0
# pass 1
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 716.991695
```

### Full file suite

```text
$ node --test machine/test/switch-http.test.js > "$SCRATCH/switch-http.log" 2>&1
switch-http exit 0
# Subtest: protected switch rejects non-Codex and non-lead sessions and preserves post-respawn state on write error
ok 11 - protected switch rejects non-Codex and non-lead sessions and preserves post-respawn state on write error
  ---
  duration_ms: 501.396253
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33437
# hook_timing receipt {"stage":"receipt","session":"wc-t-lead","trace_id":"5272fd0d-719b-4b72-a005-87c1256efce8","bridge_started_at":"2026-12-07T04:43:12.633Z","provider":"codex","provider_event":"agent-turn-complete","machine_received_at":"2026-12-07T04:43:12.642Z","receipt_source":"direct"}
# hook_timing receipt {"stage":"receipt","session":"wc-t-lead","delivery_id":"3c1cc1f8-edb1-460c-b383-d3060947e47a","trace_id":"5272fd0d-719b-4b72-a005-87c1256efce8","bridge_started_at":"2026-12-07T04:43:12.633Z","provider":"codex","provider_event":"agent-turn-complete","machine_received_at":"2026-12-07T04:43:12.643Z","receipt_source":"raw-spool"}
# Subtest: ordinary switch retains previous_pane snapshot, forwards stamped source hooks during switching and after completion without clearing current turn
ok 12 - ordinary switch retains previous_pane snapshot, forwards stamped source hooks during switching and after completion without clearing current turn
  ---
  duration_ms: 258.761833
  type: 'test'
  ...
# machine service listening on 127.0.0.1:32935
# Subtest: protected switch rejects esc to interrupt at acceptance and rechecks idle pane before respawn
ok 13 - protected switch rejects esc to interrupt at acceptance and rechecks idle pane before respawn
  ---
  duration_ms: 213.670796
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33537
# machine service listening on 127.0.0.1:38453
# machine service listening on 127.0.0.1:40247
# Subtest: restart from durable acceptance before launch and again after durable readiness
ok 14 - restart from durable acceptance before launch and again after durable readiness
  ---
  duration_ms: 353.239021
  type: 'test'
  ...
1..14
# tests 14
# suites 0
# pass 14
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 6267.568959
```

## Gaps

None.

## Choices

- `machine/test/switch-http.test.js`: Scoped the `tmux` paste-buffer and Enter-to-rollout fake overrides to the `Check Once Built` test and sliced `commands.log` from before `retryQueues` so initial `[wc:role]` startup commands in `setup` do not mix with continuation physical counts.
