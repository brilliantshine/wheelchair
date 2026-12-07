# Keep lead model map

```text
Codex turn -> notify (agent-turn-complete) -> machine onTurnEnded reads rollout rate_limits
  |                                             |
  | (no notify if CLI stalls on limit prompt)   v (reached -> limited_until)
  |                                          hub event() -> chooseSwitch (same provider)
  |                                                           |              |
  |                                                      no account       account + preflight
  |                                                           v              v
  |                                                     pause for reset   POST /switch (model, no effort)
  |                                                           |              v
  |                                                           v           copy transcript -> codex -m <model> -c effort resume <id>
  v                                                      Continue.           |
CLI-native fallback (tui-luna-reserve / gpt-luna?) <-------------------------+ (if -m missing/ignored or CLI switched)
```

## Current flow

1. **Limit events**: Codex's connector translates only `agent-turn-complete` to `turn-ended` (`connectors/codex/machine.js:237`); there is no Codex `limit-hit` hook. On `turn-ended`, `onTurnEnded` tails the rollout JSONL from `session.usage_offset` and `usageFrom` marks `reached: true` when `rate_limits.rate_limit_reached_type != null` (`connectors/codex/machine.js:181-199`, `:238`). The machine sets `reading.limited_until` via `limitedUntil` (`machine/service.js:2192-2198`). Background usage polling (`viewer/app/usage-poll.js:53`) records probe readings only and does not trigger live switchover.
2. **Normal account switch or pause**: In `viewer/app/sessions.js:867-884`, a future `limited_until` records the account limit, sets `target.limited_until`, and calls `chooseSwitch` (`viewer/app/balancer.js:114-128`), which considers only same-provider accounts, ranks them via `usage.rank`, and runs `POST /v1/preflight` for Codex. If no account is eligible, `target.limited_until` remains set and the session pauses on its original account until `releaseLimits` enqueues `Continue.` (`viewer/app/sessions.js:1273-1282`). If an account is chosen, `pendingSwitch` sends `POST /v1/sessions/:name/switch` with `model: target.model ?? null` and does not send `effort` (`viewer/app/sessions.js:882`).
3. **Codex resume launch**: `switchSession` / `runSwitch` (`machine/service.js:1070-1135`) copies the rollout JSONL into the new account's `CODEX_HOME/sessions/...`, builds `launchInput = { ...session, model: input.model, ... }` (`:1120`), and respawns tmux with `resume = true`. Because the machine's `session` record stores `effort` at initial `startIn` (`machine/service.js:1027`) but not `model`, `runSwitch` relies on `input.model` from the hub and `session.effort` on the machine (which is absent if the session was recovered from tmux by `recoverFromTmux`, `machine/service.js:656-673`). `connectors/codex/machine.js:205,231` builds `codex ... -m <input.model> -c model_reasoning_effort=<session.effort> ... resume <codex_thread_id>`. On `ready`, the hub enqueues `[wc:context switch]` (`viewer/app/sessions.js:918-927`).
4. **CLI-native downgrade**: Installed `codex-cli 0.172.0` (`/home/collin/.codex/packages/standalone/releases/0.172.0-x86_64-unknown-linux-musl/bin/codex`) contains strings for a native usage-limit model fallback (`blocked_model_slug`, `fallback_model_slugs`, `tui-luna-reserve`, `"You've hit your usage limit for ... Switch to another model now,"`, `"Switch to ... for lower credit usage?"`, `openai.gpt-6-luna`, `openai.gpt-5.6-luna`). Wheelchair never reads the active model back from Codex's rollout JSONL (`onTurnEnded` reads only `rate_limits`).
5. **Model and account display**: The thread page (`viewer/pages/thread.js:504`, `:2484`) and Agents view (`viewer/app/agents.js:65-69`, `:87`; `viewer/pages/agents.js:309`) display `session.model`, `session.effort`, `session.account`, and `session.switches` from the hub's session record.
6. **Manual restart context**: `restartLead` (`viewer/app/threads.js:296-305`) refuses with `409 'lead is still live'` while a lead is live; dead-lead restart resolves fresh `lead` model and effort from `codex/model.sh` via `startSession` (`viewer/app/threads.js:359-362`; `viewer/app/sessions.js:134-143`).

## Evidence of what changed vs. hypotheses for the three reports

- **Verified in code and git history**: `model: target.model ?? null` has been in `viewer/app/sessions.js` since the initial live-switch commit (`008c5af0e5`), and `-m <input.model>` / `-c model_reasoning_effort=<session.effort>` have been in `connectors/codex/machine.js:205` across recent commits. `connectors/codex/manifest.js:110,122` pins `light` to `gpt-6-luna` and `lead` to `gpt-6.1-sol`.
- **Hypotheses (unverified against live sessions)**:
  - *Missed hook / CLI-native fallback*: When Codex hits a usage limit mid-turn without emitting `agent-turn-complete`, no `turn-ended` hook reaches wheelchair, so Codex stays in-process and its native `tui-luna-reserve` / `fallback_model_slugs` flow switches the session to `gpt-luna` while the hub still shows the original `session.model`.
  - *Resume override or missing `-m` / `effort`*: On `codex ... -m <model> ... resume <thread_id>`, either `codex resume` ignores `-m` when resuming a rollout/config that already recorded a fallback model, or `target.model` / `session.effort` was null (for example on a recovered session), omitting `-m` / `-c model_reasoning_effort`.

## Safe evidence and isolated fixture reproduction

- **Safe evidence available**: Repo source and git history above; `codex-cli 0.172.0` binary strings; existing unit fixtures `machine/test/switch.test.js`, `machine/test/switch-http.test.js`, and `viewer/test/app-switch.test.js` (note: `viewer/test/app-switch.test.js:39` asserts `model: 'saved-model'` in `/switch`, and `machine/test/switch.test.js:69` asserts `input.model` in `prepareLaunch`, but neither asserts `effort` or real `codex resume` argv precedence).
- **Isolated reproduction**:
  1. Hub + machine unit fixture: simulate a GPT lead with `model: 'gpt-6.1-sol'`, `effort: 'high'`, and a `turn-ended` rollout line with `rate_limit_reached_type` -> assert `/switch` receives `model` and `effort`, and `codex` argv includes `-m gpt-6.1-sol`, `-c model_reasoning_effort=high`, and `resume <id>` (including after `recoverFromTmux`, and when no second account has room -> pause with `limited_until`).
  2. Isolated `CODEX_HOME` CLI check (fake/temp home, no real credentials): inspect `codex --help` / `codex resume` behavior with a synthetic rollout file whose `turn_context` records `gpt-6-luna` while argv passes `-m gpt-6.1-sol` before `resume <id>`, to verify whether `codex resume` honors `-m` and `-c model_reasoning_effort`.

## Peer thread `0c86c36989b9` overlap and stable seams

- **Overlap**: Both touch GPT lead continuity around usage limits (`0c86c36989b9` plans a same-thread successor before usage runs out; `keep-lead-model` preserves assigned full-strength model and effort on limit-hit account switchover or pauses for reset).
- **Stable seams**: `viewer/app/balancer.js` (`chooseSwitch` vs `choose`), `viewer/app/sessions.js` (`event()` limit-hit switchover vs `startSession`), `machine/service.js` (`POST /v1/sessions/:name/switch` vs `POST /v1/sessions`), and `connectors/codex/machine.js` (`command` with/without `context.resume`, `onTurnEnded`/`usageFrom`).

Not looked at: live thread/session/rollout files for `0fed5ee123a9`, `a4102d8f545b`, `bb4dfa1a4674`, or `0c86c36989b9`; live credentials or `CODEX_HOME/config.toml`; or running `codex resume` against a real OpenAI endpoint.
