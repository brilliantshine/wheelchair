---
slug: keep-lead-model
date: 2026-12-06
implemented-by: "Gemini gemini-4-hydrogen workers and GPT gpt-6.2-sol sub-lead"
verified-by: []
---

# Completion Report — Keep GPT leads on their assigned model

| Spec item | Origin | Implemented at | Validated by |
|---|---|---|---|
| 1. Detect completed Codex downgrade and bind it to the originating pane | This run | `connectors/codex/machine.js:416`, `machine/service.js:2552`, `viewer/app/lead-recovery.js:250` | Independent rollout cursor, two spooled hooks, legacy hook validation, and delayed source evidence during and after an ordinary switch. |
| 2. Hold the queue and protect accepted input | This run | `connectors/codex/machine.js:372`, `machine/service.js:2012`, `machine/service.js:2144`, `viewer/app/sessions.js:664`, `viewer/app/sessions.js:914`, `viewer/app/lead-recovery.js:359` | New-turn, steered and unbound input, overlapping submits, matched abort, lost acknowledgements, stale pane events, Send Now and compaction guards. |
| 3. Use regular account quota | This run | `viewer/app/usage.js:240`, `viewer/app/usage.js:296`, `viewer/app/usage-poll.js:18`, `viewer/app/lead-recovery.js:89` | Reserve and legacy cap exclusion, explicit denial and null, ordinary window expiry and a live account's recovery-only probe. |
| 4. Resume with the assigned model and original effort | This run | `viewer/app/balancer.js:129`, `machine/service.js:1150`, `machine/service.js:1321`, `viewer/app/lead-recovery.js:124` | Alternate account scheduling, sole-account reset, recheck before dispatch, explicit and recovered effort, first-turn default and isolated Codex resume. |
| 5. Recover a protected switch across process failure | This run | `machine/service.js:1256`, `machine/service.js:1749`, `viewer/app/lead-recovery.js:427`, `viewer/app/lead-recovery.js:541` | Restart before launch, after tmux respawn and after durable readiness. Terminal failure restores the recorded source and leaves a retry card. |
| 6. Verify and update the guide | This run | `machine/test/switch-http.test.js:464`, `viewer/test/app-switch.test.js:104`, `docs/guide/agents-and-models.md:17`, `docs/guide/README.md:53` | Targeted tests, integrated machine-and-hub check and isolated Codex 0.172.0 fixture. |

## Deviations from plan

None. The restart fixture passes actual machine lookup output into a hub queue retry and delivers the matching readiness event twice. It checks that the same ID results in one respawn, one continuation and retention of the next queued message.

## Routers

`viewer/AGENTS.md` names the hub recovery module. `connectors/README.md` records the rollout and submission interface and the optional fallback model pattern.

## Validation evidence

The Check Once Built fixture interrupts persistence after the fake tmux accepts the respawn. The restarted machine identifies the replacement pane, records readiness for the original ID, and returns that outcome to the hub. The hub submits one continuation under the original conversation, and duplicate readiness leaves the queue intact. I also confirmed that both the PID and start command change on respawn in an isolated tmux 3.5a server.

Codex CLI 0.172.0 resumed a synthetic Luna/low rollout in an isolated home with no account credentials. The control returned Luna/low. The explicit model and effort returned gpt-6.1-sol/high. The model-only override returned gpt-6.1-sol with no explicit effort. All three returned the original thread ID. The upstream cold resume code and its override tests cover the same precedence. [Codex 0.172.0 settings merge](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/app-server/src/request_processors/thread_processor.rs#L289-L350), [Codex 0.172.0 cold resume fixture](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/app-server/tests/suite/v2/thread_resume.rs#L1772-L1828).

```text
control gpt-6-luna low same thread
configured override gpt-6.1-sol high same thread
Codex default gpt-6.1-sol None same thread
```

```text
$ node --test viewer/test/app-switch.test.js viewer/test/app-usage.test.js
# tests 70
# pass 70
# fail 0
# cancelled 0
# skipped 0
exit 0

$ node --test machine/test/service.test.js machine/test/switch.test.js machine/test/switch-http.test.js machine/test/name-guard.test.js
# tests 177
# pass 177
# fail 0
# cancelled 0
# skipped 0
exit 0

$ node --test viewer/test/assistant.test.js viewer/test/project-lead.test.js machine/test/assistant.test.js machine/test/project-lead.test.js
# tests 162
# pass 162
# fail 0
# cancelled 0
# skipped 0
exit 0

$ node --test machine/test/codex-lead-recovery.test.js machine/test/connectors-contract.test.js machine/test/accounts.test.js
# tests 26
# pass 26
# fail 0
# cancelled 0
# skipped 0
exit 0

$ node --test --test-name-pattern='Check Once Built' machine/test/switch-http.test.js
# tests 1
# pass 1
# fail 0
# cancelled 0
# skipped 0
exit 0
```

## Known gaps and residual risks

Codex can run a Luna turn before its completion hook supplies evidence. This is the accepted risk in the plan.

## Remediation rounds

### Attempt 1

GPT and Gemini independently verified `13f3f85e61832643fd94f18f41eee3954fa69b84`. [REMEDIATION-1.md](REMEDIATION-1.md) includes the reported gaps and their resolutions.

- The hook bridge now preserves both timing and source identity. The resume command stamps the replacement generation. First-turn input waits past the actual ISO boundary before Enter.
- Ordinary switch rejection preserves a pending downgrade hold. Confirmation compares the destination against the original effort before updating saved evidence.
- An alternate account with its own earlier downgrade requires fresh affirmative ordinary evidence. Concurrent machine state writes cannot replace a durably ready switch with an older running state.
- A process stop between persisting an unaccepted submission intent and pressing Enter can leave that intent paused. The message remains queued. This is the one rare path recorded during verification.

The targeted checks after remediation reported the following totals.

```text
Hub and usage: 73 passed, exit 0
Machine and name guard: 179 passed, exit 0
Assistant and project-lead: 162 passed, exit 0
Connector: 26 passed, exit 0
Check Once Built: 1 passed, exit 0
```

### Attempt 2

GPT and Gemini independently checked `7bc1a239ecc16d57a491cb0b97a05958cde64fa1`. [REMEDIATION-2.md](REMEDIATION-2.md) includes the reported gaps and their resolutions.

- The protected rollback uses the independently classified ordinary reset, even when the separately reported general cap expires much later.
- Recovery wording and saved evidence use the effort the machine confirms it restored.
- Ordinary usage rollups reach the account named in the reading. Ordinary submission retry retains its original submit ID and sequence boundary. Stale same-pane events preserve metadata and reporting side effects while the active turn stays busy.

The targeted checks after the compatibility fixes reported the following totals.

```text
Hub and usage: 76 passed, exit 0
Machine and name guard: 179 passed, exit 0
Assistant and project-lead: 162 passed, exit 0
Connector: 26 passed, exit 0
Check Once Built: 1 passed, exit 0
Ordinary balancer and hub compatibility: 213 passed, exit 0
```

### Attempt 3

Gemini passed `a94b3737e67914b7a005556fd59917c53452beda`. GPT confirmed the compatibility corrections and found two more cases involving historical rollout records. [REMEDIATION-3.md](REMEDIATION-3.md) records the findings and fixes.

- Quota scanning respects both the incremental usage cursor and the pane boundary. A replacement's reserve-only turn cannot publish an unread ordinary cap copied from its source account.
- The machine now supplies the originating pane's explicit launch effort when available. Remembered launch effort is tied to the confirmed destination account and generation, so a subsequent downgrade cannot replace it with older context from the copied rollout.

The targeted checks after the rollout-history fixes reported the following totals.

```text
Hub and usage: 77 passed, exit 0
Machine and name guard: 179 passed, exit 0
Assistant and project-lead: 162 passed, exit 0
Connector: 27 passed, exit 0
Check Once Built: 1 passed, exit 0
Ordinary balancer and hub compatibility: 213 passed, exit 0
```

### Attempt 4

Gemini passed `070c2a62b6dd012427288d3a20ecf78c9ab8727f`. GPT confirmed the copied-history fixes and found two races in overlapping switch requests and continuation retry. [REMEDIATION-4.md](REMEDIATION-4.md) records the findings, red fixtures and fixes.

- Switch admission now serializes requests per session through the durable acceptance write. Two authenticated POSTs with the same ID admit one operation, start one replacement pane and emit one matching ready event.
- A terminal same-ID receipt after a lost continuation acknowledgement no longer starts a new busy turn. Its continuation appears once in sent history, and the next queued message can proceed.

The targeted checks after the replay fixes reported the following totals.

```text
Hub and usage: 78 passed, exit 0
Machine and name guard: 180 passed, exit 0
Assistant and project-lead: 162 passed, exit 0
Connector: 27 passed, exit 0
Check Once Built: 1 passed, exit 0
Ordinary balancer and hub compatibility: 213 passed, exit 0
```

### Attempt 5

GPT and Gemini checked `d6528a961fd5cdf82f90e5fa86d28f723c0ff938` and closed the replay races. [REMEDIATION-5.md](REMEDIATION-5.md) records the launch compatibility finding, the dispatch eligibility window, and committed restart coverage.

- Launch calls without a known account identity retain their temp-directory setup. Managed Codex panes still carry account and generation.
- A destination that loses eligibility while the request is being saved is checked again before POST. Its queue stays held and its unaccepted request is retired.
- The committed restart fixtures cover durable acceptance before launch, durable readiness after launch, and a fresh hub retry after an ambiguous unaccepted request.

The targeted checks after the launch compatibility and dispatch recheck fixes reported the following totals.

```text
Hub and usage: 80 passed, exit 0
Machine and name guard: 181 passed, exit 0
Assistant and project-lead: 162 passed, exit 0
Connector: 27 passed, exit 0
Check Once Built: 1 passed, exit 0
Ordinary balancer and hub compatibility: 213 passed, exit 0
Tmp-cleanup compatibility: 17 passed, exit 0
```

### Attempts 6 and 7

Gemini passed `d8a44829dedd9b8a3fad2c20377c530d1822a7c6`. GPT reproduced a protected lookup reporting readiness before its state write. [REMEDIATION-6.md](REMEDIATION-6.md) records the fixture and resolution. Same-ID GET and POST report running until persistence succeeds. A failed readiness write leaves the switch active for retry.

I withdrew `2a8985f4b7317fac3d4bcf046d89ff025c6a50c6` when the ordinary switch rollback fixture exposed a readiness gate that assumed the service constructor had run. Protected readiness now creates the gate on first use. The ordinary switch path works before that gate exists.
