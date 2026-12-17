# Replace tmux for agent sessions

**Implementation plan · 15 December 2026 · Baseline `f78ec313b`**

**Implementation update · Linux, 16 December 2026**  All five native CLIs passed live Linux checks, including [Claude Code after sign-in](#live-claude-code-after-sign-in). Claude saved an active correction in 6 ms and accepted it on the next turn after 5,136 ms. [All nine regression suites passed](#linux-upgrade-and-reinstall-verification). The [role matrix](#provider-and-role-matrix) and platform checks remain open. [Recovery on a copy](#linux-cutover-rehearsal) accounted for both historical receipts and 27 retained events. The stopped installation still needs reconciliation. Login terminals stay in place. Agent tmux removal depends on the [rollout checks](#6-roll-out-drain-and-remove).

This is a standalone engineering plan. It has no Wheelchair thread, stage status or implied review approval. The checklist below tracks work on the redesign. Nothing in this document authorizes changes to a running installation.

[Scope](#decisions-and-scope) · [Provider findings](#provider-behavior-to-preserve-and-verify) · [Delivery](#delivery-contract) · [Runtime](#runtime-design) · [Build checklist](#build-order-and-exit-criteria) · [Verification](#verification-and-completion-record)

## What success looks like

Send a thought to a working lead, then immediately send a correction. Both messages appear in order. The lead can act on the correction during its current work where the CLI supports it. If it has to wait, the chat says why. A broken session on the same machine cannot stall that exchange.

After a service restart, the same lead continues wherever possible. If delivery is uncertain, Wheelchair shows which message needs attention and avoids silently sending it twice. The user can inspect the agent and regain control.

## Decisions and scope

| Settled decision | Consequence for the build |
|---|---|
| Retire tmux for agent sessions across all five CLIs and all roles. | Existing sessions may finish on their original transport. Remove agent TUI driving after migration. No permanent fallback or transport preference. |
| **Leave account login and management untouched.** | Keep interactive login terminals, tmux, account setup, sign-in recovery, configuration and credentials exactly as they work today. Keep installer support for login. Agent cleanup must never target a login session. |
| Use each installed CLI and its own authentication. | Preserve the selected account, provider, model, effort and permission settings. Pi continues to use the configured OpenRouter account. Never extract credentials or route one provider's subscription through another. |
| The hub owns message ordering. Direct conversation with a lead takes priority. | Save input immediately. Send eligible corrections during work by default. Explicitly queued messages, worker reports and automation wait for their appropriate boundary. |
| Providers report execution state. Sessions run independently. | Each agent has an isolated owner for its CLI connection. A control request, message receipt, turn ending and task success are different facts. |

**Scope rule.** Include a change only if it implements a decision above, preserves an existing behavior affected by the migration, or proves a phase complete. Record unrelated findings separately. If an exception is genuinely required, record the failed scenario, smallest proposed change and affected exit test here before expanding scope.

Keep the existing hub, workflow, thread and role rules, cards, project policy, worktrees, chat history and machine trust boundaries. Exclude a general UI refresh, new providers, a database migration, a rewrite of planning or review, new model routing, and a general terminal emulator. Limit stabilization work to measured failures that affect this delivery path. No deletion of live spool files, old histories or unresolved receipts as a shortcut.

**Separate follow-up.** [Personal assistant emergency repair](../assistant-recovery/proposal.md) covers owner-directed repairs when Wheelchair itself fails. Keep recovery possible without a working hub, machine service or session runner. Do not expand routine assistant permissions as part of this migration.

## Evidence behind the design

The experiments below describe observed behavior on the baseline. Repeat them when CLI versions change. Tests used synthetic content. The relay experiment exchanged markers through a harness. Real Wheelchair card delivery and sustained load still need verification.

- The [composer](../../../viewer/pages/thread.js) waits for the message response before adding the pending bubble and keeps its sending guard through a chat poll. The [route](../../../viewer/app/routes.js) saves under the thread lock, then awaits the first delivery pass. [Send now](../../../viewer/app/hub.js) can hold the thread lock through a machine call.
- With a real isolated hub and one fake machine submit held for one second, the ordinary response took 1,060 ms. Send now took 1,028 ms and the next same-thread request returned at 1,031 ms. Returning after save in an experimental wrapper took 3 ms. There was one machine write and one remaining queued thought. This measured HTTP handling, excluding browser rendering and model time.
- One Antigravity startup had a genuine Stop event and over 2,300 idle observations while its receipt remained pending. The machine repeatedly rewrote a 2.2 MB registry. Repeated screen teardown failures were independent of CLI transport. The historical memory peak alone does not establish a heap leak.
- All five CLIs completed two authenticated turns and recalled a marker after process restart. Codex and Antigravity also recovered a marker after a mid-response crash. These tests do not establish recovery of every tool side effect.

### Provider behavior to preserve and verify

| CLI tested | Native interface | Direct follow-up and completion |
|---|---|---|
| Codex 0.178.0 | App Server | Use `turn/start`, then `turn/steer` with the expected turn ID. Two inputs shared one turn. A correction prevented the next test read. Wait for the started event before interrupting. Inspect completion status, including interruption and failure. |
| Claude Code 2.1.348 | Bidirectional stream JSON | Send a user event with a UUID. The correction prevented a second tool call, but a text-only answer finished first. Correlate echoed input and results. Echo can be late. Do not assume one result per input or durable deduplication by UUID. |
| Pi 1.10.0 | RPC | Use steering for direct input and distinguish started, queued and handled dispositions. The test skipped the next tool call. Track individual replies and wait for `agent_settled` before automatic work. A handled input may start no run. |
| Antigravity 1.5.31 | ACP | Overlapping prompts produced an early `end_turn` followed by further tool activity. The correction did not prevent the second read in either test. Keep ordinary follow-ups in the hub until the active request settles unless the adapter can prove correlation and safe overlap. Preserve explicit cancellation. Reapply and verify model and effort on resume. |
| Kimi Code 2.10.1 | ACP | Queue while busy. An explicit `turn.agent_busy` rejected the second request. Retrying after completion succeeded. Handle cancellation separately. Verify selected model through available native evidence. |

The tested versions are a starting point. Record versions and capabilities on launch. Require a passing contract test for each supported combination. An unknown or incompatible CLI should show an actionable error and preserve queued input. Do not silently change models, accounts, permissions or transports.

## Delivery contract

### What the user sees

| Action | Expected result |
|---|---|
| Send | Save immediately and steer a working lead where supported. Otherwise show the specific reason for waiting. No extra Send now click. |
| Queue | Save for the next eligible turn even if steering is available. |
| Stop | Request cancellation of the intended turn. Show pending until confirmed. Preserve unsent input and prevent automatic continuation from undoing the stop. |
| Stop and send | Save the replacement, cancel the intended turn and submit only after the old work is confirmed settled. On uncertainty show the hold. Never imply previously executed actions were undone. |

Use the existing composer and chat. Show **Saving** locally, **Saved** after hub persistence, **Waiting** with a reason when blocked, **Accepted** only on evidence from the provider, and **Delivery uncertain** when the outcome cannot be proved. An accepted steering request does not promise the next tool call will stop. Do not cancel automatically to simulate steering.

Keep draft recovery, attachment upload progress, credential checks, take-back and message history. Allow take-back only before any possibly effective dispatch or after confirmed non-delivery. Preserve intentional duplicate text, even after reload. When a chat poll fails after a save, report refresh trouble and keep the receipt.

### How a message moves

The browser assigns a stable message ID before posting and reuses it for retries. The hub validates and saves the message under the thread lock. A successful save returns the existing 202 receipt and frees the composer immediately. A background task selects and reserves eligible work. The hub releases its lock for machine I/O and checks the reservation again on return. An explicit rejection can wait for a readiness change. An ambiguous result requires reconciliation.

```mermaid
flowchart TD
  A[Send a thought] --> B[Save it once in the thread queue]
  B --> C[Return the receipt and free the composer]
  B --> D{Can this input go now?}
  D -->|Held| E[Show why it is waiting]
  E -->|Condition changes| D
  D -->|Yes| F[Reserve the message and release the lock]
  F --> G[Start or steer through the native CLI]
  G --> H{What did the provider confirm?}
  H -->|Accepted| I[Record acceptance and follow the turn]
  H -->|Busy and rejected| E
  H -->|Unknown| J[Check the original session and history]
  J -->|Accepted| I
  J -->|Proven unsent| D
  J -->|Still unclear| K[Show the unresolved message]
```

1. **Save once.** Scope the client ID to the thread and sender. Compare the original text, attachment identities and intent. A matching retry returns the original receipt even after dispatch or take-back. Reject conflicting reuse. Persist enough information through history compaction. Older clients without IDs retain server-generated IDs.
2. **Choose eligible work.** Resolve the current lead, required context and holds first. Preserve order among immediate user inputs. An explicit next-turn item retains its position among next-turn items while a later immediate correction may steer now. Automatic continuation never overtakes human input. Permission, archive, succession, account change and uncertain earlier submissions retain their existing protections.
3. **Reserve before I/O.** Persist message ID, submit ID, intent, exact rendered input or immutable reference, style version, machine, session instance, launch generation and expected turn. Serialize dispatch decisions per session. Do not hold a thread or session lock across remote waits or model execution. A prompt awaiting completion must leave the control channel available for steering, permission replies and cancellation.
4. **Apply evidence.** Reload the reservation under lock. Match its identity before updating queue, history or turn ownership. Keep one acceptance per submit ID and one completion owner per turn, even with multiple messages. Merge later transcript rows using native identity or proven coordinates. Never deduplicate by text alone. Persist early completions until their matching acceptance is known.
5. **Retry deliberately.** An explicit refusal before effect permits a new attempt. A steering race that conclusively missed the target can become ordinary next-turn delivery. A timeout, disconnect or missing transcript does not establish refusal. Query the original runner and native history. If ambiguity remains, stop automatic retries, explain the evidence and offer explicit recovery with duplicate risk disclosed. Unrelated sessions continue.

## Runtime design

The following implementation choices are proposed defaults. Change them if a phase test exposes a better way to meet the same requirement. Keep the decisions above intact.

| Owner | Responsibilities and first places to inspect |
|---|---|
| Hub | [Routes](../../../viewer/app/routes.js), [sessions](../../../viewer/app/sessions.js) and [lead input](../../../viewer/app/lead-input.js) retain queue policy, receipt reconciliation, sent history, active turns, restart and succession. Reuse ordinary split dispatch for steering with equivalent identity checks. |
| Machine service | [service.js](../../../machine/service.js) keeps authenticated routes, worktrees, git, tool setup, session tokens, launch and stop authority. Locate runners and relay durable events. Separate high-frequency session changes from the global registry. |
| Session runner | A proposed small process per agent owns the native CLI pipes, request correlation, cancellation, permission requests, output limits and a per-session journal. It remains reachable across machine-service restarts. It never chooses the next thread message. |
| Connector | Extend the [connector contract](../../../connectors/contract.js) with native capabilities and provider-specific implementations. Keep CLI names and wire formats inside [connectors](../../../connectors/README.md). Preserve existing provider IDs and hub transcript readers. |

### Minimal interface and persistence

- Add a versioned native runtime capability to machine discovery. Store transport and protocol version per launch. Use the existing machine API authority and durable event spool. Run the runner behind a private local connection restricted to the machine service. No new public listener.
- Implement start, resume, inspect, submit, steer, interrupt, answer permission, read receipt, replay events and stop. Unsupported actions return explicit refusals. Bind controls to the intended instance, generation and turn or permission request. Reject stale commands even if the session name has been reused.
- Before any possible CLI write, record its submit ID and immutable payload digest. Repeated calls with the same ID and digest return the known outcome or uncertainty without another write. Reject conflicting payloads. Store provider conversation, request and turn IDs when available. Use local sequence numbers where the provider has no matching identifier.
- Separate process state (running, stopped, unknown), input outcome (pending, accepted, refused, uncertain), and work state (idle, active, blocked, cancelling, settled). Record success, failure or interruption independently of whether the requested task was accomplished. Never infer idle solely from a quiet stream or a single request ending.
- Number durable events per instance and generation. Acknowledge after durable receipt, replay gaps, deduplicate repeats, and compact only after acknowledgement and recovery needs are satisfied. Keep unresolved attempts across rotation. Bound output buffers, coalesce display updates and apply backpressure. On disk failure, stop admitting new work and surface the reason. Never discard a permission request or completion to save space.
- Keep transcripts for chat, tools, reports and recovery. Read incrementally with file identity, offset and incomplete-record handling. Keep Stop hooks only for independent features that still need them. A missing hook cannot veto a confirmed native completion. Suppress duplicate legacy events for native launches.

### Lifecycle and access

**Service restart.** Persist the runner location and verified launch identity. The runner retains the CLI streams while the machine restarts. Reconnect, replay from the acknowledged sequence and settle open attempts before dispatch. A PID alone proves neither identity nor ownership. Support Linux and macOS service lifecycles. If the runner itself dies, verify the old process tree is gone before resuming the same provider conversation. Never grant a token to an unverified recovered process.

**Stop and archive.** Replace assumptions based on `liveTmux()` with an exact-instance liveness check. An unreachable runner is unknown. Fence new launches and writes before stopping, include in-flight launches, confirm process exit and preserve unsettled evidence before releasing worktrees. Apply this to [archive](../../../machine/lib/archive-confirmed.js), handoff, comparison workers, verifier recovery, invisible screens, Windows bridge and temporary cleanup. During migration check both transports.

**Permissions and tools.** Preserve account selection, role prompts, project trust, sandboxing, tool allowlists, MCP, Windows integration and the current [agent command channel](../../../viewer/app/wc.js). Pass the scoped session token only to the correct agent. Never expose the machine secret. Bind each permission reply to one live request. Preserve pending prompts across reconnect or report them as unresolved. Never broaden permissions to make a provider pass.

**Inspection and takeover.** Show the current provider, version, last meaningful event, waiting reason, outstanding messages and redacted activity independently of chat rendering. Pause automated input before handing control to a supported native client. Confirm exclusive ownership before rejoining, reconcile manual changes and resume queueing. Where simultaneous access is unavailable, offer a controlled stop and native resume only when tested. Otherwise explain the limitation. Codex displayed the recovered conversation in its TUI. Antigravity reached a trust prompt. Neither establishes universal live attachment.

**Large context.** Start with a proposed 16 KiB threshold for rendered restart and succession context, including style trailers and both initialization and queued delivery. Write the full context atomically on the agent's machine in a private, per-attempt file accessible under the existing sandbox. Send a short header, reference, length and digest. Verify access and require evidence of context consumption before freeing held user messages. For the first implementation, have the replacement lead acknowledge a handoff ID and a random marker stored only at the end of the file through its authenticated agent channel. Bind the acknowledgement to the expected instance and attempt. This tests access to the tail. Validate semantic continuity separately with a task that depends on earlier content. If the acknowledgement is missing, fail visibly and preserve the queue. Retain the file through recovery, then clean it up. Keep internal payloads out of chat and avoid duplicate prompt bodies in hooks, receipts and spool events. Preserve user-authored attachments and text.

A 202 KB inline Antigravity test lost the last marker despite normal completion. A 210 KB file test recovered three markers with a permitted targeted read. That proves access to those markers only. The build must separately verify the actual handoff, including information near the end.

**Resource limits.** Give each runner a bounded queue for events awaiting disk, a bounded parser and a limit on retained diagnostics. Choose the limits against the phase 1 fixtures, document them in the machine API, and test both sides of each limit. Keep control messages responsive during output floods. Wake on evidence changes and use capped backoff for transient failures. Keep at most one reconciliation pass per session active.

## Build order and exit criteria

Work in order. Keep each phase independently testable. Mark it complete only with a commit, checks and observed results. If an exit check fails, fix that phase or keep its rollout disabled. Do not use unrelated refactors to unblock a later phase.

### 1. Stabilize and measure

- [ ] Extend the [durable delivery fixture](../../../viewer/test/app-durable-lead-delivery.test.js) using its held-submit helper. Hold ordinary and mid-turn submission separately for one second, issue a second message and time a same-thread lock acquisition. Capture time to save, return the receipt, enter provider dispatch, accept, act on a correction and settle. Record lock waits, event-loop delay, child launches, registry writes, queue age and per-process memory. Keep prompt contents out of metrics.
- [x] Reuse any already-landed fixes from the separate `agy-machine-stopgaps` effort. Check repeated archive teardown, zombie non-leads, overlapping timer passes, unchanged idle counters, full transcript reads and duplicate Stop payloads. Limit fixes to reproduced cases. Stop rechecking unchanged terminal records. Never treat a failed listing as proof of death.
- [x] **Exit:** A pending receipt with unchanged evidence produces no repeated registry rewrite. A dead non-lead stops generating idle events. A completed screen cleanup stays complete. A stuck fixture leaves an unrelated session responsive. Preserve the baseline for comparison.

### 2. Make sending independent of delivery

- [x] Implement stable IDs, durable 202 responses, prompt composer release and background dispatch. Cover thread chat, assistant and project lead, including attachments, failed startup and held restart queues. Extend the existing Send now path to release locks around admission and dispatch before making it automatic for capable native leads.
- [x] Track background jobs through shutdown and resume saved queues after a crash between save and wake. Keep existing TUI delivery behavior for old sessions. Test old clients and a dropped HTTP response.
- [x] **Exit:** With submission held behind a test barrier, two saves, both HTTP responses and a same-thread event finish before release. After release, verify one dispatch per intended message in order. Reload, retry and take-back do not create duplicates. The composer remains usable during a stalled chat refresh.

### 3. Introduce the session runner and prove recovery

- [x] Define the common connector surface, transport discovery, identity, liveness and event schema. Implement a deterministic fake CLI and runner before using paid calls. Retain the existing terminal implementation only for old launches during migration. Exclude native sessions from terminal polling and lost-pane recovery from day one.
- [x] Exercise service restart with live pipes, runner crash before and after write, duplicate and reordered events, version mismatch, malformed or oversized output, disk exhaustion, delayed shutdown, permission prompts and archive racing launch.
- [x] **Exit:** One verified owner can write per session. No injected failure silently loses an acknowledged message or causes an automatic duplicate. A stale generation cannot affect a replacement. Unknown liveness blocks destructive cleanup. Both transports can coexist on one machine without interfering with login.

### 4. Prove a complete Codex thread

- [x] Enable native execution only for a new opt-in Codex lead on a scratch project. Keep existing workers during this test. Use the real hub, machine, agent commands and browser. Exercise two rapid thoughts, a correction during a tool call, explicit Queue, Stop, Stop and send, late acceptance and a permission decision.
- [x] Have the lead launch a worker, receive its report, ask another thread a question, accept a card answer and survive machine restart. Verify chat history after reload, manual takeover and return, context handoff, account limit handling and archive.
- [x] **Exit:** The real thread completes with matching receipts, visible history and no agent pane for the native lead. Compare against the delayed-machine baseline. No direct injection into the hub's saved state counts as an end-to-end pass.

### 5. Cover every provider and role

- [x] Add Claude and Pi steering, Kimi busy handling, then Antigravity request tracking and file-based handoff. Share ACP framing where useful. Keep each provider's completion and permission rules independent. Run the same tests on every provider, including Codex.
- [ ] Extend through the supported role combinations for leads, assistant, project lead, sub-leads, workers, reviewers, verifiers and helpers. Inventory asides, consultations, comparison runs, recovery and one-shot commands. Preserve already-native one-shot paths where they meet the contract. Record unsupported combinations explicitly.
- [ ] **Exit:** Each supported provider passes consecutive input, repeated identical text, active follow-up, cancellation, fresh-process recall, disconnect, permission, context, tool access, reporter identity, model selection and archive tests. Verify actual card and cross-thread delivery, remote machine paths and role restrictions. Unsupported steering queues visibly. No missing capability silently weakens access controls.

### 6. Roll out, drain and remove

- [ ] Upgrade compatible machines before enabling new native launches. Persist the selected transport. Expand from the scratch cohort to new sessions by provider and role. Keep older live sessions pinned until normal exit or deliberate handoff. Report counts by transport, incompatible machines, unresolved attempts and remaining dependencies.
- [ ] Run the load and failure checks below. Before removal, confirm zero agent sessions still need the terminal path on upgraded machines, account for disconnected machines, and preserve old history and receipt readers. Require a compatible machine version for new native launches after cutover.
- [ ] Delete agent-only pane scraping, paste and Enter handling, terminal typing, idle heuristics, readiness loops, overlay dismissal, agent tmux launch and legacy dispatch. Remove temporary rollout flags and obsolete fixtures. Audit each remaining tmux call for login or an unrelated existing use. Keep the login terminal and its tests unchanged.
- [ ] **Exit:** A clean installation runs the supported agent matrix with no agent tmux session. Existing login, sign-in recovery and account controls work normally. The same checks pass after upgrading an installation with historical TUI threads. Update affected routers, API docs, connector documentation, user guide and index with the behavior changes.

### Rollback and stop conditions

During rollout, stop expanding on duplicate or missing input, unverified launch ownership, lost approvals, broken agent permissions, failed archive, login regressions or sustained latency growth. Disable native launches for the affected cohort. Leave running sessions on their recorded transport. Preserve journals and receipts, reconcile ambiguous attempts and drain before replacing a session. Never replay an entire queue into a different provider.

Before legacy removal, exercise a rollback with both transports present. After removal, restore only a known compatible release that can read the stored state, or fix forward with affected launches paused. Keep migration readers until the last unresolved record can be recovered. Do not downgrade across incompatible state or resurrect terminal driving as a permanent fallback.

## Verification and completion record

Use isolated fixtures by default. Keep live quota-consuming tests separate, with synthetic data, scoped permissions, a fixed turn budget and disposable projects. Record CLI versions, OS, role matrix, failures and measurements for each rollout cohort. The external experiments are evidence, not build dependencies. Land reproducible fixtures in the repository.

| Failure or workload | Required observation |
|---|---|
| Ten concurrent agents, one hung, a large transcript and a 200 KB restart | Healthy agents continue. Report median and p95 save, dispatch and acceptance times separately. No global queue stall, runaway timer overlap or repeated full-history scan. |
| One-second machine barrier across 100 ordinary and mid-turn sends | As an initial local target, p95 saved receipt under 250 ms excluding upload time. No receipt depends on releasing the barrier. Measure browser guard release separately. |
| Thirty-minute mixed load followed by ten minutes idle | Track runner and service RSS separately from filesystem cache. Report growth, event-loop delay and writes per idle minute. No accumulating retry backlog, zombie processes, orphaned contexts or writes for unchanged observations. |
| Crash at every transition from save through completion | One visible message per ID, no unsafe retry, and eventual settlement or an actionable uncertainty state. Dropped, repeated and stale events cannot start another turn. |
| Login open while agents start, stop, restart and archive | Login terminal remains usable and keeps its original account and session identity. No agent runner takes ownership of it. |

The timings and workload sizes are proposed engineering targets. Establish a reproducible baseline before tuning. If a target changes, record why and keep the original results for comparison.

Start with these existing checks from the repository root. Add new runtime and browser cases to the relevant suites and test picker as each phase lands. Keep the supervised wrappers and isolated server fixtures. Update focused commands when obsolete tests are retired.

```bash
bash machine/test/run.sh machine/test/lead-delivery-integration.test.js machine/test/connectors-contract.test.js
npm --prefix viewer test -- test/app-durable-lead-delivery.test.js
npm --prefix viewer test -- test/app-live-restart.test.js
npm --prefix viewer test -- test/app-archive-confirmed.test.js
npm --prefix viewer run test:browser -- test/app-send-now.spec.js
bash install/test/run.sh
```

Use the repository's [verification instructions](../../../AGENTS.md#verification) for full coverage and platform checks. Confirm Linux, macOS and relevant Windows bridge behavior before retiring the original paths. Keep the evidence for each phase alongside this plan or link its test report here.

| Phase | Commit or change | Evidence and remaining limits |
|---|---|---|
| 1 · Baseline and stabilization | `5c7230760`, `87c6e8561`, `00c17b841`, `a687f7faf` | [Initial measurements](#initial-measurements) · local exit reproduced, measurement coverage partial |
| 2 · Responsive send | `3288282f3`, `19fc69119` | [Save latency](#save-latency) and browser recovery checks |
| 3 · Runner and recovery | `6c952071e`, `19fc69119`, `249c18505` | [Runner evidence](#runner-evidence) on Linux |
| 4 · Codex thread | `1ee4b9be2`, `001205362`, `a5ae40426`, `01a296a98` | [Scratch thread](#scratch-thread) and [live Codex test](#live-codex-test), [takeover](#manual-control) and [handoff](#large-handoff-on-linux). Linux scratch exit met across separate checks. See [limits](#linux-regression-checks). |
| 5 · Provider and role coverage | `b520979b0`, `c5044bbe9`, `76e62632b`, `53a818052`, `4808d4ee6` | [Provider and role matrix](#provider-and-role-matrix) · partial |
| 6 · Cutover and removal | `a5ae40426` | [Drain report](#drain-report) · blocked |

**Done means** all six exits are met, the supported agent matrix runs without tmux, the user can follow up promptly and recover uncertain work, and account login still works through its original interactive terminal.

### Initial measurements

In the isolated viewer fixture, the fake machine held submission for one second. Times below are elapsed milliseconds from the first send in one run. The same-thread lock probe and second message ran after dispatch began.

| Path | Dispatch observed | First HTTP response | Lock acquired | Second message returned |
|---|---:|---:|---:|---:|
| Ordinary | 26 | 1031 | 27 | 30 |
| Send now | 25 | 1029 | 1029 | 1031 |

Both first responses waited for the machine. Send now also blocked the thread lock and the second message. The maximum event-loop delay was 10–11 ms. The fixture process reported 134 MiB RSS in both cases. Repeat the same barrier test after changing admission and dispatch.

The [machine fixture](../../../machine/test/runtime-stability.test.js) reproduced 40 redundant registry writes over 20 unchanged deferred Stop retries. The same retries now produce zero writes. Coverage includes failed persistence, changed turns, archive retries, stale launch evidence, transcript tails and overlapping timer passes. The idle backstop fixture checks that a lost worker stops producing events while a live peer continues.

These tests use fake providers. Separate save timing, queue age, child launch counts, per-service resource measurements under load and live provider acceptance, correction and settlement timing remain open. The viewer delivery suite passed 51 tests. A separate tool-name guard flagged two existing Gemini ordering checks in `viewer/pages/settings.js` at base `f78ec313b`.

### Save latency

The [delayed submission fixture](../../../viewer/test/app-durable-lead-delivery.test.js) now sends an event and 50 additional keyed messages on each path. Both runs held the machine for one second. Every additional save returned before release, with distinct IDs retained in order.

| Path | First response | Lock acquired | Second message | Median of 50 saves | p95 of 50 saves |
|---|---:|---:|---:|---:|---:|
| Ordinary, keyed | 3 ms | 27 ms | 30 ms | 2.4 ms | 5.4 ms |
| Send now, background | 1 ms | 26 ms | 29 ms | 2.9 ms | 5.3 ms |

These are local request-handler timings. The first background response acknowledges priority. Provider acceptance, network latency and upload time are outside these measurements. Unkeyed sends retain compatibility behavior. The existing explicit Send now button still waits for acceptance. The [browser fixture](../../../viewer/test/app-send-now.spec.js) checks a stalled refresh, lost response, reload and deliberate repeats.

### Runner evidence

On Linux the [runner fixture](../../../machine/test/native-runner.test.js) covers reconnect, replay after a failed save, late evidence, death before and after dispatch, conflicting IDs, failed journal writes, delayed shutdown and archive races. Damaged ownership fences name reuse. Unknown exit keeps the checkout and [temporary files](../../../machine/test/tmp-cleanup.test.js).

A separate read-only run with the installed Codex CLI 0.178.0 and gpt-6.1-sol used a disposable working directory. A replacement machine owner reconnected to the same App Server, steered the active turn and observed both accepted receipts, the expected corrected answer digest, one completion and confirmed exit. This exercised the runner alone. The permission fixture uses a simulated adapter. The pilot refuses unsupported provider requests.

### Scratch thread

The [integration test](../../../viewer/test/app-native-pilot.test.js) opts one temporary project into the pilot via the machine constructor. It uses the real hub, machine, authenticated agent commands and a simulated Codex executable. It creates a thread through the API without seeding hub state. It checks role delivery before user input, transcript recovery after machine restart, same-turn correction, explicit next turn, stale cancellation, Stop and send, Stop, a question from another thread and archive with confirmed exit. No agent pane is created for the native lead. A separate browser fixture verifies the controls against a simulated machine.

Focused runs passed 305 machine, 593 viewer Node, 257 Chromium and Firefox, and 115 test-support checks. Subsequent overlapping checks covered the archive and temporary directory fixes, the 100 additional saves and both stop buttons. Full repository and platform runs remain open.

### Launch latency and simultaneous sessions

The machine waited for the hub to accept readiness while the hub was still waiting for the launch. The initial callback timed out at about five seconds. Ordinary launches now persist readiness in the event spool before replying and drain it asynchronously. Idle, succession and switch readiness retain their prior ordering. The [machine regression](../../../machine/test/service.test.js) holds the callback until the HTTP launch response arrives.

In consecutive Linux fixture runs, isolated Codex lead setup fell from 5.82 s to 0.90 s. Missed-turn recovery case 1 fell from 6.28 s to 1.43 s. With the [mixed transport fixture](../../../viewer/test/app-native-pilot.test.js), each terminal child took about 1.6 s to start. The simulated CLI also needed to answer the hook discovery probe. Its previous eight-second timeout was a fixture limitation.

The [concurrent runner test](../../../machine/test/native-runner.test.js) left one CLI silent and ran nine peers through submission, steering and interruption. One peer received a synthetic 200,000-byte input. All nine settled once and the silent CLI retained its uncertain reservation. One local run measured median/p95 acceptance of 5/35 ms for submission and 4/9 ms for steering. Maximum event-loop delay was 10 ms and service test process RSS was 79 MiB. With nine samples per operation p95 is the slowest observation. The large input tests transport capacity only. It does not establish restart context consumption, steady-state memory or throughput under sustained load.

### Live Codex test

Run `node test-support/smoke/native-thread-live.js --live` explicitly from the build checkout. It uses the installed CLI and spends two turns. The [smoke script](../../../test-support/smoke/native-thread-live.js) uses a disposable Git repository, temporary hub and machine, synthetic role prompt, native login status check, read-only sandbox and read-only agent tools.

Codex 0.178.0 on Linux requested session history exactly once through the authenticated agent endpoint. A real shell command started, a correction was accepted on that same turn, and the command finished. Repeating the keyed HTTP send produced the original receipt. The corrected answer appeared in chat and shutdown confirmed process exit.

The earlier shell-only history probe never reached the machine. Keep shell network restrictions in place. The pinned connector registers the four scoped operations through App Server dynamic tools. The runner supplies the session token and machine address. A tool call cannot choose the destination or inject executable arguments. The runner journals effect identifiers and hashes and deduplicates repeated effectful call IDs within the running launch.

### Remaining phase 4 checks

The mixed fixture now uses native tool calls for history, a sub-lead start and a cross-thread question. The sub-lead starts a worker through the existing CLI. The test checks one report paste to the sub-lead, delivery of the builder report to the native lead, an answered question card and archive. It also verifies that a pending command review survives machine restart and that a stale decision cannot act on another request. The one-time Allow and Decline paths use simulated requests. Actual execution outside the sandbox was never approved in the live test.

An explicit provider limit on a failed turn holds later input. Resume queue releases only the matching hold. It leaves the failed input consumed, with no automatic account switch or guessed reset time. The fixtures cover both immediate and delayed failure evidence. Live quota exhaustion was not induced.

The broad machine rerun passed 314 tests. The focused viewer run passed 201 Node tests. Overlapping reruns covered 18 launch and recovery cases, 19 browser cases, 35 machine tests and 57 viewer cases. These are separate runs with overlapping coverage. Full repository and platform verification remain open.

Keep the pilot restricted to scratch projects. See the later checks below for new evidence and limits. Existing sessions, other roles and account login retain their terminal paths.

### Five-provider Linux runner check

Commit `b520979b0` adds the four other factories and the [opt-in live fixture](../../../test-support/smoke/native-providers-live.js). All five installed versions in the provider table passed two identical inputs with separate IDs, a retry of each ID, and fresh-process recall under the same provider conversation. Each input produced one accepted receipt and the expected reply digest. The tests use disposable directories and synthetic text. These are runner checks. The four additional connectors still reject a full lead tool profile.

| Provider | First acceptance | Repeat acceptance | Resume acceptance | Resume settlement |
|---|---:|---:|---:|---:|
| Codex | 4 ms | 7 ms | 3 ms | 3808 ms |
| Claude Code | 630 ms | 591 ms | 620 ms | 774 ms |
| Pi | 3 ms | 2 ms | 4 ms | 619 ms |
| Kimi Code | 1697 ms | 1960 ms | 1675 ms | 2681 ms |
| Antigravity | 2623 ms | 2273 ms | 2197 ms | 2320 ms |

### Large handoff on Linux

Running `node test-support/smoke/native-thread-live.js --live --handoff` against the isolated hub and machine passed with a 200 KB initialization. Codex returned the random project code near the beginning, acknowledged the unique final marker via its native tool and released the queue. The file was removed. The next message used history and accepted an in-command correction. The machine fixture checks a wrong marker, a stale turn, a missing acknowledgment, repeated acknowledgments and queue fencing. Full live succession remains separate.

### Manual control

Linux commits `a5ae40426` and `01a296a98` add local takeover, explicit return and a queued-send fixture. The [operator instructions](../../guide/threads.md#can-i-take-control-of-a-native-agent) cover this flow. The real Codex UI showed a synthetic marker. Input and a second takeover were refused while it owned the terminal. After clean exit the provider still reported an active writer for about a minute. Return now retries only that explicit refusal within a bounded window. History tools worked before and after manual control. A separate disposable Git checkout reached the native trust prompt. The test did not accept it. The integrated hub and machine test uses a simulated CLI for terminal takeover, a saved message while paused and exactly one delivery after return.

### Provider and role matrix

These are Linux checks on the CLI versions in the provider table. All five live runners refused a second ordinary input while busy, interrupted an active turn and accepted another input. The busy check exercises the runner. The integrated hub queue test is separate.

| CLI | Live follow-up | Tool access | 200 KB synthetic handoff |
|---|---|---|---|
| Codex | Active correction during a command and a separate correction after cancellation | Authenticated hub history and dynamic tools | Project code and tail confirmed in the isolated hub |
| Claude Code | Active correction accepted on the following turn, plus a separate correction after cancellation | Two fresh history results using scoped MCP | Seven pages, tail and code confirmed in about 8 s |
| Pi via OpenRouter | Active correction after cancellation | Two fresh reads and restart recall passed with default thinking and twice with low. Explicit off sometimes returned stale content | Seven pages, tail and code confirmed in about 7 s |
| Kimi Code | Next input after cancellation | Two fresh history results with one-time permission | Seven pages, tail and final code confirmed in 29.6 s after separating progress from the final answer |
| Antigravity | Next input after cancellation | Two fresh history results with one-time permission | Initial handoff missed confirmation. With an explicit page count, per-page evidence and tool dispatch after one-time consent, seven pages, tail and code passed in about 44 s |

The Kimi and Antigravity lead tests exercise the hub queue with scripted ACP processes. Each role reads and acknowledges its handoff. Two identical follow-ups remain visible during a held request and run once each with distinct request IDs, even if the earlier completion arrives twice. Antigravity now resolves the selected effort to an exact ACP model ID. A live Antigravity 1.5.32 probe requested Gemini 4 Neon with low effort and passed initial, repeat and fresh-process recall. The installed CLI did not list the older Gemini 3.8 Flash default. No user pins were changed. Unsupported combinations fail instead of changing models.

The original Kimi digest failure combined progress before a tool call with the correct final answer. ACP now records each step separately. The history test checks each authenticated request and the last answer digest. To reproduce the Pi variation on qwen/qwen3.5-9b, set `WHEELCHAIR_TEST_PI_EFFORT=off` or `low` alongside `WHEELCHAIR_TEST_TOOLS=1`. An omitted effort leaves the CLI default intact. These few trials cannot guarantee consistent tool use.

The paged fixture uses a project code near the start and 200,000 padding bytes. It tests access and recall. It cannot establish that a real task with dense history carries over correctly. For reproducible paid checks, run the [provider script](../../../test-support/smoke/native-providers-live.js) with `--live` followed by one or more CLI names. The default checks distinct IDs, duplicate retries and fresh-process recall. Set one environment variable per run. `WHEELCHAIR_TEST_CONTROLS=1` exercises cancellation and follow-up. `WHEELCHAIR_TEST_TOOLS=1` requires fresh tool output. `WHEELCHAIR_TEST_HANDOFF=1` requires pages, acknowledgment and the expected answer. `WHEELCHAIR_TEST_TAKEOVER=1` exercises the Linux Codex terminal. The tests use synthetic conversations and existing provider profiles. Each selected CLI receives at most three user inputs per run. Tool calls can consume additional quota.

| Scope | Verified path | Rollout constraint |
|---|---|---|
| Ordinary lead | Codex scratch thread, history, steering, queue, single command decisions, cancellation, limits, machine restart, archive and cross-thread question. Kimi, Antigravity and Pi each exchanged a question and reply with [a live Codex peer](#cross-thread-recovery-after-a-hub-crash). A [live Claude lead](#live-claude-code-after-sign-in) exercised the same hub and machine | Scripted approval and builder replacement passed. Live project workflows, account switching and live succession still require evidence |
| Sub-lead and worker | [Isolated hub and machine](../../../viewer/test/app-native-pilot.test.js) with simulated Codex processes. The lead launches its sub-lead. The sub-lead starts its worker. Both reports use authenticated native cards with scoped identity. The mixed-transport case remains covered | The isolated write test committed a named file. Approved comparison builds also exercise exact-revision merges. Small [live comparisons](#four-role-live-builds) passed. Release operations remain open |
| Assistant, project lead and project helpers | Isolated Codex and Claude runs cover each tool profile, cross-thread messages, mid-turn correction, consultation, a researcher report and read-only follow delivery | [Eight live role and provider combinations](#assistant-and-project-lead-delivery) passed thread messaging and file cards. Live project leads on all four delegated to a read-only Codex researcher. Claude passed assistant messaging, both file cards and delegation after sign-in |
| Mapper and designer | [Pi, Kimi and Antigravity](#source-inspection-for-mappers-and-designers) each read pinned source, committed a document and returned a typed result. Scripted Claude covered both repository layouts | The scripted single-repository test commits MAP.md and a new mockup, reports an ordered manifest and publishes it through the lead. Live designers on Claude, Pi, Kimi and Antigravity passed gallery publication and explicit approval with a Codex lead. Revision review still needs verification |
| Reviewer, verifier and researcher | Simulated Codex helpers launched by the lead. Each final answer reached the lead once through the hub. Progress and unrelated turns were ignored. | Live reviewers and researchers read committed markers. [Live verifiers](#live-verification-and-coordinator-delivery) ran a pinned test. Broader task coverage remains open |
| Planning | Scripted Codex lead with Codex and Claude drafters, pinned input, duplicate request, lookup, closure and retirement after restart. Pi, Kimi and Antigravity read a pinned marker and returned it privately. Two-repository draft checked both detached commits and private retrieval. | The remote route uses one machine registered under a second name. Restart retained both dirty checkouts. Physical remote machines remain unverified |
| Comparison assignments | Scripted Codex build, task progress, isolated worker commit and report accepted through real comparison custody | Scripted Codex verified pinned snapshots, replacement, inherited image grants, single and multi-repository builds and merge refusal for an unaccepted commit. [Live builds](#four-role-live-builds) exercised workers, reports and merges. The full combination matrix remains open |
| Consultations and asides | Scripted Codex and Claude consultations. Existing one-shot aside commands on four providers | Native Codex and Pi passed [live aside fork and resume](#live-aside-fork-and-resume). Kimi has no aside support. Antigravity requires full access. Claude passed read-only fork and resume. Antigravity passed [seeded context and resume](#live-antigravity-side-conversation) in a sandbox |

### Native admission after restart

A native-only lead retains its requirement across machine restarts. Its builder and worker inherit the requirement even after enrollment is disabled. Mixed projects still support the earlier pilot behavior. A retry that specifies the native protocol must match the existing launch identity, including during a concurrent start. The focused Linux run passed 106 machine and 138 viewer tests. Live Codex, Pi, Kimi and Antigravity restart checks each retained both dirty worktrees, answered a new message and archived.

### Drain report

`node machine/native-inventory.js` reported six local legacy agent sessions while the installed services were down. Three Antigravity leads, one Codex lead, one Claude sub-lead and one Antigravity verifier remained. After the owner authorized shutdown, a private recovery snapshot preserved the six agents, four thread histories, checkouts, transcripts and pending state. All 24,907 files passed checksum verification. The previously unbound verifier transcript contained its verdict. Session IDs, PIDs, pane contents and transcripts matched immediately before shutdown. All six processes exited and a second inventory returned zero legacy agents and no local blockers. There were no installed native launches. Login sessions are excluded. The report is local only. A failed listing, unreadable ownership, an unconfirmed tool effect or an unresolved native input blocks clearance.

Keep the existing launch path for users outside the scratch cohort. An installed upgrade, live account sign-in continuity, remote ownership, macOS and the Windows bridge still need verification. No service installation or credential change is part of this check. The owner-directed emergency repair proposal remains separate.

### Final focused Linux checks

The wider runs passed 364 machine tests, 167 viewer Node tests, 19 Chromium tests, 115 test-support checks and installer fixtures reporting 219 and 49 passes. Later focused changes overlap those runs. The latest runner and connector checks passed 51 cases and all three native hub scenarios passed after the shutdown change. During concurrent runs a test terminal split its device name and newline across reads. The fixture now reads complete lines and passed the rerun. The separate name guard still reports the two baseline Settings dispatches listed under initial measurements. No whole-repository or platform pass is claimed.

`01a296a98` adds a slow role acknowledgment fixture. A normal ACP acknowledgment can arrive past three seconds. Startup now waits within a 20-second window and backs off queries without repeating the input. `9ef703946` bounds the recovery cache and tests file replacement. `aa2a4737a` handles a tool host that lingers briefly after its parent exits. The runner still reports unknown exit if it cannot verify the whole process group.

### Sustained Linux load

To reproduce the long test, run from the repository root on Linux.

```sh
WHEELCHAIR_NATIVE_SOAK=1 node --test --test-name-pattern='ten concurrent' machine/test/native-runner.test.js
```

This run started before the later provider, handoff and parser changes. It exercises the runner and a machine service instance inside the test process with simulated Codex executables. One CLI stays silent while nine peers handle 360 rounds of concurrent submission, alternating corrections and interruption. Each minute includes one 200,000-byte input. The idle section continues to check for replayable events. RSS includes shared pages and the machine figure includes the Node test harness. Journal size measures appended evidence only. These figures do not measure total disk writes, viewer memory or paid provider performance.

The 40-minute run passed. The healthy sessions completed 3,240 additional turns during load. The silent reservation remained uncertain. Peak measured event-loop delay was 21.2 ms. The journal grew by zero bytes across ten idle minutes. All test runners confirmed exit.

| Minute | Ten runners, combined RSS | Machine test RSS | Journal bytes |
|---|---:|---:|---:|
| 0 | 580.1 MiB | 70.9 MiB | 21,848 |
| 30 | 606.1 MiB | 83.8 MiB | 5,690,786 |
| 40 | 606.4 MiB | 83.8 MiB | 5,690,786 |

### Additional Linux recovery checks

The [runner fixtures](../../../machine/test/native-runner.test.js) inject ENOSPC both before dispatch and while recording acceptance. The first case writes nothing to the CLI. The second retains the uncertain reservation and blocks a second write. In a private tmux server a synthetic login kept the same session ID and pane PID through launch, machine recovery and archive and still accepted input afterward. No real account was involved. This completes the phase 3 fixture checks on Linux. Platform and upgrade checks remain open in phase 6.

The focused rerun passed 115 machine and 60 viewer Node cases, including both mixed and native child sessions. The mapper and designer use the hub’s configured provider order. The native start tool cannot override this policy.

The Kimi and Antigravity scratch launchers now supply the composed role and brief through the same private handoff as other large inputs. The restricted profile previously asked the CLI to open a local prompt path. Two simulated ACP executables read all three pages of a 70 KB role through the scoped tool and acknowledged the final marker. Missing role instructions fail before launch. The broader Linux rerun passed 137 machine and 150 viewer Node checks. Live role-specific tool coverage remains open.

### Native final reports

Set `WHEELCHAIR_TEST_REPORT=1` with the provider smoke script for one synthetic marker input per CLI. The runner saves a private report file and logs a digest bound to the launch and turn. The machine validates that binding before delivering the final answer. Files remain with the private launch data for receipt replay. Missing verified answers fail the assignment. Progress, failed output and cancelled turns cannot become reports.

The Linux probe passed on Codex 0.178.0, Pi 1.10.0, Kimi 2.10.1 and Antigravity 1.5.32. Claude Code 2.1.348 returned authentication_failed using its existing profile. The account was left unchanged. Earlier successful Claude runs predate this failure. The focused fixture runs passed 72 machine and 69 viewer Node tests.

### Special roles and follow updates

The [machine startup options](../../../machine/API.md#local-startup-for-the-native-pilot) require a scratch project. The separate `nativePilotSpecial` flag enables assistant and project lead tests on Codex and explicitly selected additional CLIs. The assistant has no project binding. Project leads and their researchers still require the selected scratch checkout. No flag is accepted over HTTP. These tools use the existing agent endpoints and session identity. Follow permissions are tied to the accepted submit ID. Uncertain ownership prevents mutations. Ordinary notifications cannot send messages, and the hub checks the target of delegated work.

The [isolated test](../../../viewer/test/app-native-special.test.js) starts the assistant, a project lead and an ordinary thread. Duplicate tool calls deliver once. A consultation receives its correlated reply. A project researcher sends a final report. A needs card produces a private update, the machine refuses a write from that turn and normal chat resumes afterward. Both scripted Codex and Claude passed this sequence. The Pi and ACP checks cover launch configuration and role binding only. Related runs passed 78 machine cases and 218 viewer Node cases. The later researcher and follow integration assertions passed in a separate rerun.

A typed Claude authentication failure now holds later input on the affected lead until explicit resume. No authentication change or automatic account switch occurs. A focused run passed 20 Chromium cases including the usage and authentication holds.

### Cross-messaging

The opt-in messaging profile supports the current handoff, history, session list and messages. The runner retains the machine session token. MCP and Pi processes receive a separate tool capability. Retrying a JSON-RPC request on one connection uses the original call identity.

With `WHEELCHAIR_TEST_MESSAGE=1` the installed Codex, Pi, Kimi and Antigravity CLIs each sent a synthetic card to the local test receiver and returned its exact random receipt ID. The receiver accepted no other recipient or content. The Claude fixture used a real isolated machine and hub. Two simultaneous identical tool calls posted one cross-thread question. Live Claude authentication remains unresolved.

### Sandboxed worker edits

The current Codex App Server confirmed the requested scratch checkout, workspace write policy, disabled network, excluded temporary roots, empty extra roots and no approval escalation before any input. A synthetic worker in the isolated hub test wrote two files and committed one through the machine Git endpoint. The other file remained untracked and the main checkout had neither edit. This test used a simulated model and real Git. The new capability is limited to a new sandboxed worker checkout with the opt-in flag. It does not change the policy of existing agents.

### Native lead replacement

The ordinary Codex scratch cohort supports restart in the existing checkout. The [isolated hub test](../../../viewer/test/app-native-pilot.test.js) starts an idle replacement, aborts it and releases the original lead. It then uses the user restart endpoint, waits for the new lead to receive restart context, sends another message exactly once and archives the thread. This test uses simulated provider processes.

The runner fences manual takeover and input together. An idle successor needs activation and a role-bearing initialization. Retirement requires matching launch evidence and a confirmed exit. [Machine tests](../../../machine/test/native-runner.test.js) disconnect the socket and lose the session registry after spawn. A running or unverified process cannot become a confirmed stop because its pane is absent.

### User questions

The ordinary native lead can ask a question through the typed card endpoint. The isolated Codex thread posts the card from a provider tool call, accepts a free-text answer and interrupts the resulting turn. Invalid option lists and another role requesting this tool are rejected. Duplicate calls with the same identity produce one card. This covers ordinary questions only. Cards granting consent or approval still use their existing validation paths.

### Truncated Antigravity initialization

The offline investigation found a 268,494-byte initialization in a saved lead. The transcript preserved 191,985 matching bytes before a truncation notice. Its last planner response completed. The old exact-text matcher could never correlate the shortened input, so the lead still had both a pending receipt and a staged completion. This explains one observed queue stall. The prefix does not prove which instructions reached the provider. Do not convert this receipt to accepted or retry it based on the prefix.

A separate read-only inspection with `node machine/native-inventory.js --registry --evidence` found a queued Stop with the full 268,494-byte input. It matched the original launch, account, generation, conversation and transcript boundary. The transcript contains one shortened user entry followed by a completed planner response. The second pending input belongs to an archived thread and has no matching queued Stop. This diagnostic does not certify how much context the model consumed. Both receipts remain pending and all events remain in place.

The native fixture exercises this size with multibyte text. An idle successor refuses a changed prompt, then reads nine pages and confirms the final marker on the correct turn. The installed Antigravity 1.5.32 CLI accepted an equally large synthetic handoff in 3.6 seconds and settled in 45 seconds. It read all nine pages, returned the first-page code and confirmed the last marker. The temporary file was removed. To repeat with synthetic data and one paid turn, run the following from this checkout.

```sh
WHEELCHAIR_TEST_HANDOFF=1 WHEELCHAIR_TEST_HANDOFF_BYTES=268494 node test-support/smoke/native-providers-live.js --live agy
```

### Rollback and inventory

The [mixed rollback test](../../../machine/test/native-runner.test.js) reopens a registry with one legacy terminal and a running native turn with new native starts disabled. Retrying the accepted ID returns its receipt. The provider sees one start. Closing the native runner leaves the original terminal PID unchanged.

`node machine/native-inventory.js --registry` found one registered machine matching this host. All six old processes were gone. Two legacy receipts remained pending, the active initialization above and a result in an archived thread. The tool excludes a third historical receipt already transferred to the terminal ledger. It reports one session with a staged completion. The process check is clear and the delivery check exits 2. This read-only check does not modify history or retry work. Keep the legacy receipt readers.

### Provider roles and restart admission

Machine-owned project settings select the tool profile. An isolated Claude lead used the scoped tool connection to launch a simulated researcher and received its final report once. The provider tests check all eight ordinary role profiles for Claude, Pi, Kimi and Antigravity. Writable workspaces, mismatched parents and unapproved special profiles are rejected. Role selection tests alone do not prove live behavior. A live Kimi and Antigravity loopback probe passed with permission requests bound to the original tool argument fingerprint.

The hub checks the advertised restart protocol and the exact eligible session instance before stopping a native lead. It carries the protocol requirement into the saved launch attempt. An incompatible replacement cannot silently become a terminal launch.

### Codex end-to-end check

The installed Codex lead ran against the real isolated hub and machine. The [smoke test](../../../test-support/smoke/native-thread-live.js) uses one synthetic project and [scripted provider peers](../../../test-support/smoke/native-scripted-peer.js). The child and peer sessions exercise the normal machine, tool, queue and event paths without additional model accounts. Run it explicitly with `node test-support/smoke/native-thread-live.js --live --roundtrip --handoff`. This spends model turns.

The lead confirmed the private context marker and first-page code, read authenticated history, accepted an in-command correction once despite a repeated HTTP request and posted a question to another thread. A sub-lead started a worker and relayed its random result. The real lead returned that exact value. The internal answer matched the provider event digest and stayed out of public chat as required by the existing visibility rules. The lead then asked the user a question. After machine restart the answer reached the same runner, a fresh random value appeared in public chat and archive confirmed exit. There was no lead terminal. The child models still need a separate live check.

An initial scripted child launch reproduced a race. The sub-lead requested its worker before the hub had stored the sub-lead's instance. The hub rejected it with a caller-changed error. The machine now supplies a verified instance with the request, and the hub checks it after acquiring the thread lock. The [integration test](../../../viewer/test/app-native-pilot.test.js) requests a worker immediately. An overlapping request from a different launch cannot share the pending response.

### Linux suite results

The full run at `26d21216a` passed the browser tests (3,541 passed and 57 skipped), test support, sensitivity, Codex, installer and both protected helper suites. Its machine and viewer Node runs failed. After fixes the complete machine rerun had 1,893 passes and two skips. The complete viewer Node rerun had 3,337 passes. The latest focused checks included 66 machine tests, 28 viewer integration cases, two immediate-launch tests and 22 picker cases. These runs cover successive revisions. There is no single green full run on the final commit.

### Delayed live correction and restart

The live Codex check with `--live --delay-steer --handoff --roundtrip` saved a correction in 8 ms. Dispatch reached the machine runner boundary in 14 ms. After the test held it for 1,000 ms the provider accepted it in 3 ms. The earlier simulated Send now p95 was 5.3 ms. This live result is one sample. Both saves completed independently of the barrier. The worker receipt, question, card answer, earlier chat history after restart and archive checks passed together. Adding `--takeover` reached the disposable checkout's trust prompt. It was left unanswered. Manual takeover remains separately verified.

A machine restart between saving the event cursor and acknowledging it could strand a paused runner with no new events. The machine now synchronizes the cursor directory and acknowledges a recovered cursor even on an empty batch. A regression test reproduced the missing acknowledgment before the fix and verified no duplicate delivery or repeated idle acknowledgment afterward. The focused native machine suite passed 58 cases.

### Planning, replacement workers and asides

A [scripted lead and drafter](../../../test-support/native-planning.js) use the existing machine and hub routes. The [remote route test](../../../viewer/test/app-planning-remote-single.test.js) starts with a user message. The lead requests a draft, receives a notice, reads the private result and sets it aside. Repeating the start request retrieves that same assignment. The [machine test](../../../machine/test/planning-sub-lead.test.js) restarts with the draft open, refuses an unrelated cancellation and preserves the checkout during runner disconnection. It removes the checkout after confirmed exit. The pilot flag is off by default.

A replacement worker previously used a terminal listing to check whether its checkout was in use. The machine now persists the native worker's resolved checkout with its launch identity. A missing session record, an unreachable runner or a symlink alias cannot authorize reuse while the worker might still be running.

[Aside turns](../../../machine/lib/aside-turns.js) already spawn CLI processes with pipes and persist their outcomes. Codex uses exec, Claude uses print mode, Pi uses JSON print mode with its configured provider and Antigravity uses JSON print mode with the existing full-access requirement. Kimi advertises no aside capability. Preserve these paths. The machine aside and comparison suites passed 73 cases. Comparison still requires a guarded start receipt, evidence tied to the exact reporter and recovery gate decisions. Ordinary child startup cannot supply those proofs.

### Historical state and delayed events

Run `bash test-support/smoke/native-upgrade.sh` on Linux with the release commits available locally. Both v0.4.0 and v0.5.0 wrote a recovered worker record and a prepared event in a temporary home. The current machine loaded each registry twice, preserved the original worker pane, assigned a stable session instance and sent the event with its original delivery ID once to a loopback receiver. A separate synthetic login kept its pane identity. This tests the machine upgrade path. It does not exercise a real installation, hub history conversion or provider sign-in.

The inventory now also counts offline hook files, staged clears, undelivered cards, historic write attempts and retained follow updates. The stopped installation had 27 queued event files including two raw turn-end events matching the saved Antigravity lead and verifier instances. A queued event can overlap with a pending receipt. Preserve both until the normal evidence checks resolve them. No production history was edited or replayed.

One pass over 27 synthetic 256 KiB events and one new arrival read 459 payloads in 240 ms before the change and 56 in 47 ms after it. This test isolates local scheduling and file reads, with no network or model latency. The two workers now share a per-pass index of session, thread and preparation state. The dispatcher reads the original file again and refuses to send under a different thread's reservation. The test checks order and read counts. Elapsed time varies with the machine.

### Live role tool checks

Set `WHEELCHAIR_TEST_ROLE` to `worker`, `assistant` or `project-lead` with the provider smoke script. Each invocation sends one synthetic prompt per CLI and verifies an authenticated request to an isolated loopback receiver. Only a correctly formed request receives a fresh reply code. A passing turn returns the code and exactly one acceptance receipt. The receiver has no connection to installed threads.

| CLI | Worker result | Assistant consultation | Project reply |
|---|---:|---:|---:|
| Codex 0.178.0 | 7.3 s | 5.7 s | 5.1 s |
| Pi 1.10.0 | 4.6 s | 5.0 s | 3.9 s |
| Kimi 2.10.1 | 8.9 s | 8.4 s | 8.8 s |
| Antigravity 1.5.32 | 11.9 s | 7.6 s | 9.2 s |

Times include provider settlement and represent one sample per cell. The probes exposed a separate hub gap. ACP helpers could wait for approval while the app checked only the lead. A scripted Kimi researcher now requests a decision through the real machine and hub. The browser shows the helper and tool. The integration test declines the request and verifies rejection for the wrong session, wrong key and repeated decision. The live probes do not cover an entire delegated build.

### Approved build launches

The opt-in single-repository path now tests a real hub and machine with a scripted Codex sub-lead. The approval, launch attempt, checkout and both session identities are bound to the runner. The machine reads the current Git head only with a responding runner. Lost contact and a replaced identity both fail the authority check. The focused tests passed 129 machine and 13 viewer cases. This covers admission and receipts. The replacement checks below extend this fixture.

The scripted builder publishes progress and starts a sandboxed worker. The worker commits a report in an isolated Git checkout and calls the typed result tool. The test verifies one receipt bound to the reporter, task acceptance, path and Git revision. A reconnected owner can verify the worker and later prove exit. An unconfirmed exit or mismatched session cannot authorize deleting the checkout. These checks passed 129 machine cases and seven viewer cases. Worker checkout setup uses the fixture's local origin after the no-origin approval.

A scripted verifier checked out the pinned Git revision. A missing final answer triggered source reservation, confirmed exit and a replacement. The test delivers the replacement verdict before the launch response and checks that the machine retains it, then registers it once and keeps report text out of public sent history. Other checks cover a wrong turn, a mismatched report and both orders of retirement and admission. These checks use loopback and scripted CLIs.

The largest outstanding checks are live child and special-role parity, a Claude account that can complete a native turn, capture grants and multi-repository builds, an installed upgrade with historical data, remote ownership, macOS and the Windows bridge. Keep the installed services off during this work as requested. This branch has not been installed or pushed. Keep login terminals and the old receipt readers intact.


### Linux verification on 16 December

Phase 4 covers the Linux scratch thread. The real lead completed the delayed correction, handoff, cross-thread question, worker receipt, card answer, restart and archive through normal APIs. The provider peers were scripted. The correction saved in 8 ms during a one-second hold, compared with the earlier 1,028 ms Send now response. These are individual observations. The [manual control check](#manual-control) ran separately. The integrated takeover test and account limit tests used simulated provider events. The live Git checkout still requested workspace trust. No prompt was accepted and no account was deliberately exhausted. Live child parity belongs to phase 5.

The full run on `4c89abcff` passed eight of nine suites. Machine passed 1,902 cases and skipped two. Browser passed 3,542 and skipped 57. Test support, sensitivity, Codex, install and both protected helpers passed. The only failure was the viewer Node test for a private credential outcome during lead replacement. The fixture assigned a temporary turn ID before the simulated machine issued a different one. Commit `76956bd4d` removed that extra ID in three test files. The affected case passed 25 successive runs, all 101 succession tests passed and the complete viewer Node rerun passed 3,342 tests. There is no single successful full-run record for the final revision.

A late ready event can no longer overwrite the status of a stopped worker. The guarded start path waits for acceptance of the role before it authorizes the first tool. The recovery test restores the pre-acknowledgment state and verifies the original turn and one report. A lost stop response keeps cancellation pending until exit is confirmed.

The final read-only inventory still showed zero legacy processes, two unresolved receipts and 27 saved event files. No historical input was replayed. Phase 6 remains blocked. The native build path is opt-in, and login terminals remain unchanged.

### Live provider threads on 16 December

The installed Kimi 2.10.1 and Antigravity 1.5.32 CLIs each completed a disposable thread through the isolated viewer and machine. A private handoff required one-time approval for its read and acknowledgment. Two identical prompts with different IDs reached separate turns. Both replies appeared in chat and archive confirmed process exit. These tests used synthetic roles, read-only tools and temporary hub settings. Repeat with `node test-support/smoke/native-provider-thread-live.js --live kimi` or `--live agy`. Each run uses up to three paid inputs.

The live Pi 1.10.0 test used the existing OpenRouter profile, Qwen 3.5 9B at low effort and the explicit next-turn option. In the first attempt Pi repeatedly requested the expired handoff. The disposable runner was stopped. The Pi extension now removes the two handoff tools on ordinary turns. The rerun completed both identical messages, displayed both replies and confirmed archive. The model still called the history tool repeatedly on one turn, which increased latency. All 20 focused provider tests passed.

Kimi returns a model selector in ACP configuration options. The connector now checks the selected value before launch. Both providers completed turns without binding chat in earlier attempts. Antigravity now finds the transcript through its conversation UUID. Kimi binds its wire log by ACP session ID even when the initial role is paged. Native Kimi sessions skip the legacy turn poller. The scripted tests check two identical inputs queued during a held request, a duplicate completion, hidden role content and chat after archive. The focused machine suite passed 140 cases.

The Linux run at `655d69642` passed seven suites. It found a Chromium gallery timeout and an intermittent handoff fixture race. The second hub in the test could overwrite the server’s delivery updates. Commit `8544ee787` moved delivery to the server and waited for both durable queue changes. The case passed 48 concurrent repetitions in groups of four. This fixture is separate from the earlier succession ID issue.


### Late role receipts and delivery to another thread

A slow initial role could leave a runner registered before its receipt arrived. A repeated start could then report success too early. If the role finished before admission, the hub could discard the completion as stale. Commits `961bffc94` and `35ddf2a14` keep the original start open, bind the admitted role turn and hold the early completion for identity checks. A native provider can have an active role turn even when its terminal counterpart would start idle. The [machine contract](../../../machine/API.md#native-role-admission) describes the retry response.

The [machine test](../../../machine/test/native-runner.test.js) joins two starts, delays evidence and recovers the original receipt. The [hub test](../../../viewer/test/app-hub.test.js) holds a completion through two pending answers. It verifies one launch request, a single applied turn end and a duplicate acknowledgment. Commit `b6652b742` adds a separate count of pending roles to the inventory, including the crash window before a journal entry exists.

Run `node test-support/smoke/native-provider-thread-live.js --live kimi --message` for the optional cross-thread check in `b839acb7e`. Substitute `agy` or `pi` for the other CLIs. Each run sends two synthetic inputs to one installed CLI and uses a scripted local recipient. The real hub, machine, runner, tool connection and card delivery are involved. The sender has no project write access. Each of the three live providers produced one confirmed tool effect, one question card and one delivery at the recipient. Both threads archived in each run. This does not exercise a remote machine, two live models or a real project assignment.

The installed services remain stopped. The local read-only inventory found one registered machine, no running agent terminals, no installed native owners, two pending historical receipts and 27 queued events. Two are turn ends. One pending input has shortened transcript evidence and the other lacks a matching stop. Neither was replayed or marked delivered. These records still block cutover. The login terminal remains separate.

### Linux regression checks

All nine suites passed on `3a06fd8ad`. The viewer passed 3,346 Node tests and 3,542 browser cases with 57 skips. The machine passed 1,908 cases with two skips. Test support, sensitivity, Codex, install and both protected helper suites passed. This run preceded the final Pi and launch receipt changes.

During the later changes, 68 native machine checks, 257 hub and integration checks and 73 delivery and planning checks passed. The focused runs overlap. The early-completion test also passed separately after extending it to cover replay. The scripted Codex process now answers the usage probe so that an unrelated 30-second timeout does not hold open the test process.

A fresh full run at `288612c6b` covered all of the above changes in an isolated Linux checkout. All nine suites passed. Viewer Node passed 3,347 cases. Chromium and Firefox passed 3,542 cases with 57 skips. Machine passed 1,910 cases with two skips. The test-support, sensitivity, Codex, install, sudo-helper and secret-helper suites all exited successfully. This verifies the Linux build with the native pilot available. It does not certify the remaining live provider and platform combinations or resolve historical inputs.


### Scoped writes, delivery and launch refusal

These changes are confined to the [local pilot](../../../machine/API.md#local-startup-for-the-native-pilot). The installed services stay stopped. The pilot flags are machine startup options and carry no authority in a thread request.

The [remote-path tests](../../../viewer/test/app-planning-remote-single.test.js) run the real hub and machine on one Linux host with scripted Codex processes. A lead requests approval on a committed plan. The user action reaches that same lead, which starts a builder. In the two-repository case, a worker commits a named file in one isolated checkout and supplies the complete revision map. The builder merges the exact accepted commit. An extra commit made after the report stays out of the build, and cleanup refuses to discard the newer work. The single-repository test exercises confirmed worker stop and cleanup. Failed merges leave the checkout available for inspection.

The same suite verifies that a restarted lead keeps local edits in both repositories, a missing group member prevents replacement, and a replacement builder can use its predecessor’s registered image. An ordinary lead now stops a helper through the existing hub authorization path. The optional strict mode refuses an unsupported drafter without starting an agent terminal. The asynchronous start receipt alone does not mean the launch succeeded.

The [native thread test](../../../viewer/test/app-native-pilot.test.js) covers a mapper committing a map, a designer adding a new screen and the lead publishing the resulting gallery. The document tool requires an explicitly selected slug, the current revision, an allowed file and a clean target. It supports one document at a time. The two-repository Codex test checks the lead and builder commits in the primary checkout and refuses a substituted secondary checkout. It cannot replace an existing mockup. Multi-file atomic commits, full-size mockups and live designer feedback remain outside this pilot.

The focused Linux checks passed 161 machine cases, a separate build progress test and 146 viewer cases. An earlier focused run covering comparison and restart passed 141 machine and 179 viewer cases. The counts overlap and the last full regression run predates these changes.

The installed Codex 0.178.0 CLI passed `node test-support/smoke/native-thread-live.js --live --documents`. In a disposable repository it read authenticated history, accepted an active correction and its retry, created one exact IDEA.md commit, posted a question and retained the answer through a machine restart. Archive confirmed runner exit. The first run reached the answer but still expected only the question tool receipt. The corrected check requires both the document and question receipts.

The installed Pi 1.10.0, Kimi 2.10.1 and Antigravity 1.5.32 CLIs each committed one exact IDEA.md through the isolated hub and machine, then archived. Run `node test-support/smoke/native-provider-thread-live.js --live pi --documents` or substitute `kimi` or `agy`. These probes used synthetic assignments and supplied the initial commit ID. The CLI received no workspace write permission. The machine authenticated and checked the document request. The Claude profile passed the simulated permission checks only.

A second probe now requires the provider to read the document and obtain the base before committing. It checks the exact operation list and rejects extra agent requests. Antigravity and Kimi passed. One earlier Kimi run requested an additional permission and stopped at the limit. Pi attempted extra messages with the normal lead role file still loaded alongside its synthetic request. Another attempt repeated the edit. The smoke test now supplies the same synthetic assignment in both places and passed on Pi. This is evidence for scoped operations only. Full lead behavior still needs verification. The runner refuses invalid agent recipients and coalesces duplicate edits for the same turn and base even when the CLI changes its call ID. A different edit requires a fresh revision. The focused rerun passed 73 machine and 21 viewer cases.


### Lead replacement and planning permissions

Commit `c965e48aa` preserves the required native protocol during automatic succession and gated restarts. The hub checks the eligible predecessor instance before stopping a live lead and verifies the candidate at admission and again before promotion. A simulated terminal successor was refused. The focused succession, restart and native integration run passed 233 cases.

The installed Pi, Kimi and Antigravity CLIs each completed a disposable planning assignment with a scripted lead. Run `node test-support/smoke/native-provider-thread-live.js --live kimi --draft`, substituting `pi` or `agy` as needed. The helper reads a random marker from the committed MAP.md, returns a private draft and stops. The thread archives. This checks delivery and evidence for the assignment. It does not grade the quality of a plan.

The first Kimi and Antigravity attempts waited on permission because the hub saved the planning launch without the active turn binding. The hub now adopts the admitted role turn before presenting the decision. Pi first reported a directory listing when the tool directions suggested listing the root. The revised instructions direct drafters to the paths in their assignment. All three returned the exact marker on the final run. Simulated Claude drafters checked the committed documents in both a single checkout and a repository group. No real Claude login was changed.

### Native build coordination and live comparison

Commit `a21366c7c` gives an approved builder access to the worker's accepted report and revision through `wheelchair_worker_report`. It reads the committed blob in pages, checks the build, worker, checkout and receipt, and accepts no path or revision from the caller. The test coordinator receives the worker name on launch and learns the merge revision only from the report. A subsequent commit stays out of the merge.

Commit `c3bca81c9` admits explicitly enrolled stream and ACP comparison coordinators with scoped documents and merge tools. The [remote build fixture](../../../viewer/test/app-planning-remote-single.test.js) completed a single-repository and a two-repository comparison with a scripted Claude coordinator and scripted Codex workers and verifiers. Each provider adapter rejected missing document or build bindings, invalid aliases and a writable coordinator sandbox. The 76 focused native machine checks passed.

The [live build check](../../../test-support/smoke/native-build-live.js) runs with `node test-support/smoke/native-build-live.js --live`. It spends Codex turns. In a disposable local repository the harness posted and pressed the approval and started the coordinator. Four installed Codex 0.178.0 sessions ran natively. The coordinator posted progress and started a sandboxed worker. The worker wrote a random marker, committed it and submitted its report. The coordinator read the accepted report, merged its revision, opened verification and started the verifier. The verifier independently read the marker at the pinned commit. The hub accepted the same report ID as the machine and archived the thread. All roles used short synthetic prompts. This check does not establish project-scale role behavior, verification quality, remote-machine parity or release readiness.

Two earlier runs reached merge and then the fixture selected a simulated Claude verifier. The Codex-only test refused that launch. Its first retry encountered the detached checkout left by the test refusal. The disposable hub now selects GPT for verification and the test checks the CLI before setup. Strict machine launches also reject known unsupported build and planning combinations before creating checkouts. The regression checks two refused verifier attempts and verifies zero checkout creation.

The full run at `6d7eb7566` passed seven suites. The provider-name guard and a Chromium lessons test passed on focused reruns. The next full run at `e78a8e7ba` passed that lessons case and exposed a consent test whose second hub could overwrite or lose the damaged receipt during server saves. The original case passed 12 isolated runs. Commit `f4d24c152` tests each damaged copy of the delivered receipt in memory. All 12 scope cases passed together.

### Mixed-provider live builds and visible waits

The same disposable build passed with `--live --pi`. Pi 1.10.0 coordinated through its own OpenRouter profile. Codex handled the lead, worker and pinned verifier. The accepted commit, marker, independent verification and archive checks all passed. The separate `--kimi` and `--agy` variants check the requesting helper, checkout, tool and order before granting a one-time decision. The CLI profile wrapper is shared with the live provider thread checks.

Kimi completed progress, worker launch, report read, merge and verification requests. Antigravity completed progress and requested a worker. The Kimi verifier and Antigravity worker both remained in the hub's waiting state. The isolated hub's GPT reading reached 90 percent weekly use with a 10 percent reserve. Neither run qualifies as an end-to-end pass. No reserve, login or account settings changed. The harness now fails promptly on a waiting launch. The native session list and start receipts include the public waiting reason, provider and retry time only while waiting. Pending requests and tokens remain private.

### Live Kimi and Antigravity reruns

After the owner authorized continuing through the scratch hub's reserve, both providers passed the complete four-role build. Reproduce with `WHEELCHAIR_SMOKE_ZERO_RESERVE=1 node test-support/smoke/native-build-live.js --live --kimi` or replace `--kimi` with `--agy`. This option sets the test hub's reserve to zero through its settings route. It does not change installed settings or handle provider-enforced limits.

Kimi passed all six permission decisions, the committed worker report, merge, independent verification and archive. Antigravity first requested another read of the report and the test refused it. The check now permits two additional reads of that same accepted report and still checks each mutation in order. The successful Antigravity run used six decisions. A worker start request timed out after six seconds and recovered with one worker, one approved revision and a matching verifier result. Both used Codex for the other three sessions. Neither establishes that a different CLI can safely perform the sandboxed worker or pinned verifier role. The separate live Claude report check failed again. CLI status showed no signed-in profile on this machine among those checked. No login action or account switch was performed.


### December 16 regression and load results

The combined run at `e78a8e7ba` passed eight of nine suites. All 3,542 active browser tests passed. The consent fixture was the only failing case. At `92250d3b2`, all 3,359 viewer Node tests passed. Machine cancellation and Chromium gallery navigation each failed once. Commit `cf9fddf56` waits for the child process to exit and checks the actual URL in the new tab. All 42 command cases and 32 repetitions of the gallery case passed. The historical upgrade fixture preserved the agent registry, login identity and queued event through restart from both v0.4.0 and v0.5.0.

The combined run at `cf9fddf56` passed seven of nine suites. Both earlier failures passed. One legacy concurrent enrollment test received HTTP 503 and one Firefox project-tools editor test timed out. The simulated tmux implementation used one draft and one buffer for two concurrent leads. Commit `567b959bc` gives each pane and named buffer independent state and checks the exact message entered into each. All 24 repetitions, all 38 missed-turn tests and the complete machine rerun passed with 1,916 passes and two skips in that suite. The editor case and its paired switch test passed 20 repetitions. The entire project-tools file passed with 240 passes and four skips across Chromium and Firefox. That Firefox timeout remains unexplained. These reruns do not constitute a clean combined run at the latest revision.

The [40-minute stress check](#sustained-linux-load) passed again at `cf9fddf56` while regression suites ran. One simulated CLI stayed silent and nine continued through 3,240 additional turns. In the opening nine-session sample the machine accepted initial inputs in 33 ms median and 36 ms p95, including a 200 KB input. In-turn corrections took 20 ms median and 54 ms p95. These are machine acceptance times, excluding the browser, hub and model response. Peak sampled event-loop delay was 39.4 ms. Combined runner RSS measured 581.3 MiB initially, 611.7 MiB at minute 30 and 612.1 MiB at minute 40. The test machine process measured 72.0, 83.5 and 83.7 MiB respectively. Journals stayed at 5,690,786 bytes throughout the ten idle minutes.

### Committed evidence for reviewers and researchers

The planning pilot now supports read-only source inspection for ordinary reviewers and researchers using an enrolled stream or ACP provider. The launcher checks the parent session, project, branch and checkout and pins the current Git revision of each enrolled member. The snapshot tool reads the committed object and refuses a changed revision. These roles have handoff and snapshot tools only. Their final answer goes to their lead.

For the live check, run `node test-support/smoke/native-provider-thread-live.js --live pi --reviewer`. Substitute `--researcher` or use `kimi` or `agy`. All six Linux combinations returned the random committed marker to a scripted lead and archived. The prompt did not include the marker. An uncommitted decoy stayed untouched. Antigravity's researcher failed startup with the temporary hub's light-tier default of gemini-3.8-flash. The successful fixture explicitly requested gemini-4-neon in that tier. The installed model preferences were unchanged. Scripted Claude review covered one repository and a two-repository group through the remote machine API. These probes establish source access and report delivery. They do not assess review quality.

### Model refusal evidence

With `WHEELCHAIR_SMOKE_DEFAULT_MODEL=1 node test-support/smoke/native-provider-thread-live.js --live agy --researcher`, the installed CLI could not confirm the requested light-tier model. Before this change the hub returned HTTP 503 and invited an identical retry. Now the hub returns HTTP 422 with a model settings explanation. The machine requires a stopped journal, a typed model refusal and no admission or input. A launch tool can report a confirmed refusal without disclosing CLI diagnostics. Unconfirmed delivery and missing sockets remain ambiguous. The explicit model succeeded in the preceding live test. The focused checks passed 90 machine and connector tests and 27 viewer integration tests.

### Source inspection for mappers and designers

In the planning and document pilot, an enrolled helper can read committed source before writing its assigned document. The machine verifies the same lead instance, workspace, branch and repository group as for reviewers. Each commit still needs the current base. A changed HEAD ends access to the launch snapshot. The helper can continue reading current plan files through the scoped document tool.

Run `node test-support/smoke/native-provider-thread-live.js --live pi --mapper` and repeat with `--designer`, substituting `kimi` or `agy` for Pi. All six Linux runs passed. Each installed CLI read a random value from committed source despite an uncommitted decoy, made one commit changing only MAP.md or the new mockup, delivered the value once to a scripted lead and archived. These were synthetic assignments using disposable hub settings. Scripted Claude covered the same typed results through remote routing on one host with one and two repositories. A live design review and a physically separate remote host remain untested.

### Live verification and coordinator delivery

The [live comparison check](../../../test-support/smoke/native-build-live.js) now commits a Node test before approval. The only worker change is the report. The verifier executes the test, which checks the report and prints a digest derived from its content and the checked-out commit. The harness checks command start and finish, the revision, the registered report and the coordinator’s matching reply before archive. This catches a result that reaches the hub but stays queued at the coordinator.

With `WHEELCHAIR_SMOKE_ZERO_RESERVE=1` in disposable hubs, Codex, Pi, Kimi and Antigravity each completed this path as coordinator with a Codex worker and verifier. One early archive request returned HTTP 409. The check now waits for the lead and coordinator to settle. Pi polled while its report waited in the queue. Kimi requested worker shutdown outside the fixture’s allowed sequence. The revised brief assigns cleanup to the harness and tells the coordinator to end the turn after launch. Worker and verifier start responses also explain when results arrive. This guidance cannot guarantee that every model yields.

The installed Codex Linux read-only sandbox returned `spawnSync git EPERM` inside Node. The hub delivered the failure report. The passing fixture uses the shell to supply the Git revision and runs `node:test` in process. This proves a small read-only check. It leaves multi-process suites, tests requiring writes or network access, and other providers’ worker and verifier execution open.

After adding the launch reminder, the Pi live build passed again. All 90 focused machine and connector tests and 31 viewer integration tests passed, including the six routed source checks.

### Isolated Linux verifier execution

Pi, Kimi and Antigravity each served as the verifier for a live four-session build. Each ran the test in a fresh Bubblewrap environment and returned the revision-dependent digest to its Codex coordinator. Kimi and Antigravity each used one reviewed tool request. A launch timeout recovered under the same attempt without duplicating the verifier. Antigravity passed again after binding cancellation to the active turn. The harness used a temporary copy of the Debian Bubblewrap executable. No installed service or provider login changed.

To reproduce, set `WHEELCHAIR_SMOKE_SANDBOX=/usr/bin/bwrap` for `node test-support/smoke/native-build-live.js --live --pi`, substituting `--kimi` or `--agy` as needed. Use `WHEELCHAIR_TEST_BWRAP` for the namespace tests in `machine/test/native-runner.test.js`. The tests cover isolation from prior commits and uncommitted files, separate network and PID namespaces, clean environment, exit status, truncated output, stale checkout rejection, duplicate calls and cancellation. All 91 focused machine and connector tests passed. The same sandbox exported commit `04bded459` and ran 35 Wheelchair provider, name guard and connector tests in 3.86 seconds including export.

This pilot supports one repository and one shallow revision at a time. Networked verification, installed dependencies outside Git, multi-repository execution, macOS and live Claude checks remain open. See [machine options](../../../machine/API.md#local-startup-for-the-native-pilot) for prerequisites.

### Isolated Linux worker edits

The Linux sandbox pilot now admits a locally enrolled worker in an approved single-repository comparison when native worker writes are enabled. The runner supplies the starting commit. Each `wheelchair_edit` names a single relative text file, full Git base, action, content and commit message. The machine validates the active worker and builder, project, branch, clean checkout and lack of an accepted report. A successful edit advances the base available to `wheelchair_check`. The comparison result still needs a committed report on the worker’s branch. Checks can use subprocesses and temporary files. Their filesystem changes disappear when the check ends.

To reproduce, run `WHEELCHAIR_SMOKE_SANDBOX=/usr/bin/bwrap WHEELCHAIR_SMOKE_WORKER=1 node test-support/smoke/native-build-live.js --live --pi`. Repeat with `--kimi` and `--agy`. All three installed CLIs fixed a JavaScript function, committed a separate report, ran the test and reported the second commit. The Codex coordinator merged the exact revision. An independent Codex verifier ran the test and returned the expected digest to the coordinator. Each disposable thread archived. The disposable hubs used zero reserve. Two runs spanning a change to the project binding refused edits. Both passed after relaunching the disposable harness with a consistent version.

The 92 focused machine and connector tests passed. Tests include edit rejection for links, ignored files, a dirty or stale base, wrong project, replaced parent, disabled writes and accepted reports. The Linux pilot still requires a trusted local Bubblewrap binary. It covers a synthetic task with one worker. Multi-repository sandbox workers, large project dependencies, long or networked tests, live Claude execution and other operating systems remain open.

### Login terminal alongside a live agent

`node test-support/smoke/native-thread-live.js --live --login-fixture --delay-steer` ran a live Codex lead with the machine's tmux calls routed to a private test server. A synthetic login terminal running cat echoed separate challenges before launch, during an active command, after machine restart and after agent archive. Its session, pane and process IDs stayed the same. The machine never enrolled it and no agent terminal appeared at the checkpoints. The correction saved in 39 ms and reached dispatch in 71 ms. Acceptance followed the one-second barrier by 3 ms. This tests terminal continuity without opening a real account sign-in.

### Grouped sandbox checks

The Linux sandbox also accepts an enrolled repository group. Each alias has its own shallow checkout, and each edit names a member and its expected commit. The worker reports the complete revision map. The isolated machine test read both pinned revisions despite uncommitted changes and rejected a second check after one checkout changed branches.

With `WHEELCHAIR_TEST_BWRAP` set to the temporary Debian Bubblewrap executable, both remote-route fixtures passed through the local hub and a separate machine service. Scripted Claude processes coordinated an approved build, edited files and verified the result using real Git and Bubblewrap on one repository and on two. This exercises the remote protocol on one Linux host. It leaves physical network interruptions and a live Claude account unverified.

### Four-role live builds

Pi, Kimi and Antigravity each ran a lead, coordinator, worker and verifier through an isolated hub and machine. The harness supplied synthetic role instructions and pressed the approval card. The worker fixed a doubling function, committed the assigned marker separately and ran a check. The coordinator merged the exact worker revision. The verifier returned the SHA-256 proof derived from that revision and marker, and the coordinator received it. All three runs archived with exactly four native sessions. Some slow launches required another lookup of the same attempt. The first Pi attempt hit the smoke test's request limit before verification. The four-role variant now allows 24 total agent requests and still checks the exact committed files, command evidence and delivery.

Run `WHEELCHAIR_SMOKE_ALL_ROLES=1 WHEELCHAIR_SMOKE_SANDBOX=/usr/bin/bwrap node test-support/smoke/native-build-live.js --live --pi` and substitute `--kimi` or `--agy`. The runs used `WHEELCHAIR_SMOKE_ZERO_RESERVE=1` in the disposable hub. They test the small fixture with the installed providers. They leave large repository builds and production role prompts unproven.

### Assistant and project lead delivery

The installed Codex, Pi, Kimi and Antigravity CLIs each ran as the personal assistant and as the project lead in separate temporary hubs. In eight relay checks each listed threads and sent a random marker to the only ordinary lead. The scripted recipient received the correct role prefix and one copy of the marker. In eight separate checks the same roles each posted a file card. Its stored contents matched the random fixture bytes. Kimi and Antigravity requested one-time tool approval. Project lead initialization can itself produce multiple turns. Two early probes timed out after reading an earlier completion. The test waits for an empty queue and the tool receipt before checking the destination.

Use `node test-support/smoke/native-provider-thread-live.js --live codex --assistant` or `--project-lead`, substituting `pi`, `kimi` or `agy` as needed. Set `WHEELCHAIR_SMOKE_FILE=1` for the file case. The tests use synthetic prompts, isolated projects and a local recipient. They do not exercise a production account change or host screen capture.

Set `WHEELCHAIR_SMOKE_DELEGATE=1` with `--project-lead` to run a real project lead and a real read-only Codex researcher. Codex, Pi, Kimi and Antigravity leads each launched one researcher, received one result card and repeated a unique ID supplied only to the researcher. The project helper provider filter refused Pi as a researcher. This check retains that restriction.

The Codex probe exposed duplicate human rows when chat displayed both the durable input and its transcript echo. New native Codex receipts retain the turn ID. Chat matches plain text once per occurrence within the same session instance and turn. Older entries without a turn ID remain unchanged. The focused chat suite passed 118 tests, including 10,000 identical inputs in order in about 62 ms for the synthetic merge test. This timing excludes provider and network latency.

### Repeated messages in stream transcripts

The live Pi, Kimi and Antigravity tests each reproduced four human rows for two submissions and two replies. Their private native sessions have no manual input, and their runner turn IDs differ from transcript IDs. Chat now pairs plain user echoes within the same provider, session instance and attribution, once per occurrence. This display rule cannot confirm a receipt, settle a turn or trigger a retry. It leaves unmatched rows visible. All three live reruns showed two distinct submission IDs, two replies and clean archive. The focused viewer run passed 127 tests.

Claude stream receipts now carry the exact UUID and conversation echoed for each submitted message. The scripted assistant and project lead each saved distinct transcript coordinates for a message and an inline correction. All 83 machine and 16 viewer checks passed. The live Claude profile remains signed out.

### Cross-thread recovery after a hub crash

Previously a crash after saving the sender's card could leave the recipient queue empty. Repeating the request returned a duplicate acknowledgment. The sender now saves a pending destination with the card. The recipient saves a per-sender sequence with its queue. The queue retry sweep can resume either side after restart. Archive and handoff guard pending sends, and the inventory includes their count. A native recipient waits for the CLI outside both thread locks.

[Fault tests](../../../viewer/test/app-lead-messages.test.js) restart before queueing, after queueing and after consumption. They cover concurrent retries, revoked project access, ordered delivery and both thread locks while a native submit is stalled. The Linux runs passed 61 machine tests, 283 hub and viewer tests and 295 archive, handoff and queue tests with overlap. The offline drain rehearsal again recovered two receipts and 27 events with three queued inputs preserved.

Set `WHEELCHAIR_SMOKE_LIVE_PEER=1` for `node test-support/smoke/native-provider-thread-live.js --live pi --message`, substituting `kimi` or `agy` as needed. Each installed lead asked a live Codex lead a question and received a single answer with a unique marker. Both threads archived in all three runs. The first Pi probe reached archive while the reply was settling. The test now waits for the answering turn and retries the specific settling refusal. This covers a same-machine exchange with synthetic instructions.

### Live aside fork and resume

Run `node test-support/smoke/native-provider-thread-live.js --live codex --aside` or substitute `pi`. Both read-only Linux runs opened an aside from an answer on a native parent. The highlighted answer contained only ANCHOR. In a distinct CLI conversation the aside recalled a random code from an earlier user turn, resumed under the same new conversation ID and repeated the code. Closing the aside left the parent at two turns, with no aside answer in main chat. Both threads archived. The first Pi run failed in the smoke wrapper, which only recognized RPC invocation. The wrapper now admits the OpenRouter JSON print command for this aside test. No login or access settings changed.

### Local diagnosis during a stall

The [inspect command](../../guide/threads.md#can-i-take-control-of-a-native-agent) requests a redacted summary directly from the runner. It retains the latest event type and time in memory after journal acknowledgement and distinguishes input waiting for a provider receipt from events awaiting machine acknowledgement. It also reports pending approvals, context, manual control, tool activity, input backpressure and takeover support. The default polling response stays unchanged. All 59 runner tests passed with the Linux sandbox enabled, including a deliberately silent provider. After the machine acknowledged every event, inspection still showed the outstanding provider receipt without revealing the input, request ID or conversation.

### December 16 final Linux test rerun

The isolated combined run at `c13732435` passed eight of nine suites. All 3,542 active Chromium and Firefox cases passed. The machine suite passed 1,921 with two skips. Test support, sensitivity, Codex, installation and both helper suites passed. Viewer Node passed 3,364 of 3,365. The failed consent fixture had a second writer racing a live hub. Commit `0464b4c07` checks damaged evidence on an isolated copy.

The viewer Node rerun at `dfb15e973` passed 3,365 of 3,367. The legacy retry test could switch its proxy before the preceding submit was recorded, and a changed PR fixture could lose an out-of-band write. Both cases passed 12 consecutive paired repetitions after synchronization. During a focused run one launch also reported mismatched checkout versions and a multi-repository test timed out waiting for delivery. The multi-repository fixture now waits for a saved receipt before seeding historical data. With the revision held at `664e4ce6d`, all 43 tests in the three affected files passed, followed by **3,367 of 3,367 viewer Node tests** with the optional Linux sandbox enabled. These are separate runs. A combined run on the release candidate is still due before push.

The read-only inventory still shows one local machine, zero legacy agent processes, two pending historical receipts and 27 retained events. The truncated initialization and unmatched receipt remain unresolved. No receipt was replayed or marked delivered. Live Claude role checks require an authenticated native CLI. The default Claude profile reported signed out. Platform checks, fleet compatibility and safe migration still gate removal of agent tmux support. Neither installed service was restarted.


### Historical Antigravity receipts

A literal closing request tag in a user message caused the old parser to stop at 2,538 characters out of 4,341. The parser in `24ebdcf8c` uses the outer boundaries for receipt matching and chat display. Partial inputs, unrelated prefixes and incomplete provider wrappers remain untrusted. The focused runs passed 28 receipt tests and 155 viewer tests.

For the other receipt, the transcript retained only 191,985 bytes of a 268,494-byte initialization. The pending Stop contained the entire original input. The startup reconciliation in `d3a39b349` requires confirmed process exit and matching launch, account, paste, transcript and completion evidence. It preserves the prepared delivery ID on duplicate raw events. A separate path can settle an archived result against its exact final assignment when no completion is owed. Neither path resubmits a message. All 30 targeted recovery tests passed, including repeated startup, stale evidence, missing process evidence and failed saves.

A read-only rehearsal against the installed records used in-memory persistence. Both receipts became accepted and ended in the copy. Repeating the operations reused the prepared Stop and left the archived result alone. The installed session file was byte-for-byte unchanged. The actual inventory still blocks cutover with two unresolved receipts and 27 saved events, including two turn ends. The Stop-only audit sees a shortened input and no matching Stop for the archived result. It cannot clear those records. No installed event was replayed.

### Restart and follow-through

`596e19c65` admits explicitly selected native providers for grouped planning leads. The machine checks group membership, source paths, checkout paths, primary and branch. All 22 provider tests and 24 remote planning tests passed. A first planning run crossed a commit while comparing machine versions and passed on a fresh run with a stable revision.

Run `node test-support/smoke/native-provider-thread-live.js --live pi --multi-restart` and replace `pi` with `codex`, `kimi` or `agy`. All four replacements retained uncommitted markers in both repositories and answered a new message in chat. The fixture waits for delivery to settle and removes its own markers before archiving. Earlier attempts reached the reply but received HTTP 409 on archive. All four now archive successfully.

The hub asked ordinary leads to record a disposition, but their native tools could not submit it. This left requests open for automatic recovery. `358e558d3` exposes a synchronous lead-only tool through the existing hub checks. Run the same command with `--disposition` in place of `--multi-restart`. All four CLIs returned exactly one public answer and the hub settled the correct request without a recovery turn. Neither chat nor the runner journal exposed the private proof. The first Codex probe lacked its usual CLI home in the isolated child process. Passing the existing CODEX_HOME fixed that fixture without changing login.

`550c505a2` adds plan and fix consent mapping to native questions. Planning questions and approval requests can carry the user's decision receipt. A scripted Claude lead received a real hub choice, started its authorized plan and linked the resulting question to the decision. The public cards omitted both receipts. Scoped follow-up offers are still unsupported by this tool. The focused runs passed 81 machine tests with Bubblewrap, 69 viewer tests for native history and follow-through, and all six native history tests after consent support. All four live disposition tests passed again after the schema change.

### Two-repository live builds

The Linux fixture ran Pi, Kimi and Antigravity separately in all four roles. In each successful run the worker fixed a function in `other` and committed the task report in `main`. The coordinator merged both accepted commits. A sandboxed verifier tested the pair and returned a proof derived from both commit IDs and the assignment marker. The coordinator received that exact proof before archive.

One Pi attempt merged only the report and opened verification without the code change. The fixture detected the missing commit. Grouped merges now report which accepted revisions remain outside the build. The coordinator orders simultaneous merges for the same worker and rejects new verification attempts while a merge is running or the last confirmed result reports outstanding work. The guard belongs to the live runner. A replacement still needs to inspect the checkout. This does not make a pair of Git merges atomic.

The original fixture assumed a single permission for both merges, included an extra user task at launch and allowed just 15 seconds for the coordinator request. The revised probe uses separate permissions, a synthetic role prompt, a local author in the disposable second checkout and a 65-second HTTP deadline. It never approves arbitrary commands or additional agent launches.

Run the following with a trusted Bubblewrap binary. Substitute `--kimi` or `--agy` for `--pi`. The zero reserve applies only to the disposable hub.

```bash
WHEELCHAIR_SMOKE_MULTI=1 WHEELCHAIR_SMOKE_ALL_ROLES=1 WHEELCHAIR_SMOKE_ZERO_RESERVE=1 \
  WHEELCHAIR_SMOKE_SANDBOX=/usr/bin/bwrap node test-support/smoke/native-build-live.js --live --pi
```

### December 16 combined verification

All nine suites passed in a clean isolated checkout of `d3a39b349`. The viewer passed 3,368 Node tests and 3,542 browser tests with 57 browser skips. The machine passed 1,926 with two skips. Test support, sensitivity, Codex, installer, sudo helper and secret helper all passed. That run includes both historical receipt fixes. Grouped lead admission, native disposition and consent tools, and the merge guard landed later and have separate focused coverage.

The final focused runs at the code in `9ad31e479` passed 82 machine cases and 95 viewer cases, including the grouped planning, sandbox, merge, consent and follow-through fixtures. With the runner guard enabled, Pi, Kimi and Antigravity each completed both merges, one verifier check, proof delivery and archive. These were synthetic tasks with installed CLIs and temporary repositories. On two earlier reruns Pi included the label before the correct digest or made three verifier tool requests. Removing the label from the fixture output kept the exact digest assertion. The single-call assertion also stayed in place. A passing rerun does not establish that the model will always use a single read-only check.

Claude reported signed out. Login was left alone. The installed machine and viewer remained inactive. Linux pilot success does not clear the drain, establish macOS and Windows bridge parity, or remove the agent terminal code.

### Linux cutover rehearsal

All nine suites passed again at `b76d9c425`, including the merge guard. The viewer passed 3,369 Node tests and 3,542 browser cases with 57 browser skips. The machine passed 1,927 tests with two skips.

After that run, `bf18c3f94` added hub checks to `node machine/native-inventory.js --registry`. An empty machine spool can follow a successful acknowledgment while the hub still holds a deferred completion. The inventory now counts those separately. It distinguishes live processes from records that the hub still considers live. This change also excludes native Antigravity sessions from terminal compaction at both ends. The focused runs passed 107 machine tests and 164 viewer tests.

On the stopped Linux hub, run `WHEELCHAIR_TEST_BWRAP=/usr/bin/bwrap node test-support/smoke/native-drain.js --snapshot` from a checkout outside /tmp. The [snapshot rehearsal](../../../test-support/smoke/native-drain.js) requires a successful terminal listing with no agent panes, local legacy sessions with matching launch identities, and pending events. It uses read-only host mounts, private temporary storage, isolated networking, a synthetic machine endpoint and a fresh hub for each startup. It exercises the selected sessions and their threads. It disables agent delivery, automatic project recovery and background polling.

The December 16 snapshot passed. Both receipts became accepted and ended. After the hub stored the first completion the test deliberately dropped the acknowledgment. The next startup retried that same delivery ID, and only one deferred completion remained. The hub retrieved the matching receipt and cleared the hold. All 27 distinct events were acknowledged. Of four prior queue entries the accepted initialization left the queue and all three session messages remained unchanged. All six original sessions were marked ended in the copy, including one requiring an exact stopped restart inspection. The third startup left the resulting queue unchanged. The harness refused a late request for legacy compaction without touching a terminal.

The installed machine and viewer are still stopped. The installed registry still reports zero agent panes, six hub sessions marked live, one gated lead, one receipt hold, two pending machine receipts and 27 saved events. The 60 deferred completions in archived history are retained separately. The rehearsal does not authorize replay or establish a successful installed upgrade.

### Per-thread document assignment and clipped input

The optional `--nativePilotDocuments @thread` setting lets two new threads in the enrolled project choose different slugs. The machine pins the assignment before the lead writes a new IDEA.md. A restarted lead can reuse it on the same branch and checkout. The mapper and designer inherit it. The tests covered simultaneous competing assignments, existing directories, stale revisions, helper access, branch changes and a machine restart. The focused runs passed 83 machine tests and 87 viewer tests. The existing literal slug option still supports existing plans.

Use `WHEELCHAIR_SMOKE_THREAD_PLAN=1 node test-support/smoke/native-provider-thread-live.js --live agy --documents` with the selected native CLI. Each run uses a disposable project. The lead reads a missing idea, commits exactly one file against the returned base, records a disposition, answers and archives.

The first Antigravity run committed the right document and answered, but the transcript dropped 83 bytes from the middle of the receipt. The hub sent a needless recovery prompt. The connector now puts the policy before a short final receipt containing its digest. A clipped transcript must still carry the exact registered receipt. The saved input supplies the chat row. For historical clipped trailers, the renderer can redact an exact match against the retained sent payload without treating it as new delivery evidence.

The live rerun lost 266 bytes and still settled with a single public answer. The independent disposition probe passed too. A focused viewer run passed all 61 tests covering publication, input reconciliation and native child launches. The machine version and connector dispatch checks passed all 42 cases after correcting the missing session table guard and moving provider selection into connector capabilities. Chromium and Firefox each passed three repetitions of the project discovery retry test after it began waiting for the failed response before advancing the clock.

Codex, Pi, Kimi and Antigravity then passed the stricter live check concurrently. In each thread the public request and answer appeared once, the proof and policy markers were absent, exactly one file was committed, no recovery turn occurred and the runner stopped after archive.

### Follow-through and slow transcript reads

A follow-through check could hold the thread lock through the machine's three-second transcript timeout. It now releases the lock for transcript I/O and discards the result if the thread changed. An overlapping timer joins no work. The native recovery queue uses the ordinary delivery wake after the lock is released.

In the held-read fixture, a second input reached the scripted machine before release. A concurrent check issued no additional read and the stale answer could not settle the first claim. All 256 follow-through, delivery and thread work tests passed. The first run timed out in the enrolled-stop fixture while contacting the host user service manager. That fixture creates no screens and now stubs screen control. The real hub and machine restart and archive checks still run.

### Slow machine status checks

An additional live Antigravity launch waited for a machine reported as unreachable. Setting the disposable hub reserve to zero reproduced the wait. The installed model listing took 5.3 seconds in a separate read-only measurement. The machine called that command synchronously while answering status requests. A controlled HTTP test blocked the sessions endpoint for 6.5 seconds across two overlapping polls.

The machine now shares an in-flight status poll, runs CLI status and version probes asynchronously and rejects a poll if its account inventory or sign-in evidence changes. Split quota usage and admission also await read-only probes. The existing login terminal, login commands and parsers are unchanged. The held-listing test took 217 ms on its first passing run and answered the sessions request before release. A separate process that ignored SIGTERM returned an unknown observation in 10,019 ms. No user account, reserve or installed service setting changed.

The focused machine run passed 111 tests. Antigravity passed the live document test again and exited after archive with `WHEELCHAIR_SMOKE_ZERO_RESERVE=1 WHEELCHAIR_SMOKE_THREAD_PLAN=1`. The isolated restart fixture now supplies a machine status response for its fake lead. The repeat approval fixture rotates its test proof while its writing server is stopped. All 67 delivery and repeat checks passed. Those two cases and the held model listing passed together six times.

### December 16 regression after the status polling fix

All nine Linux suites passed at `daad9d599`. The viewer passed 3,384 Node tests and 3,542 browser cases with 57 skips. The machine passed 1,931 tests. It skipped the missing-Openbox case because Openbox was installed and the live Windows relay because this host is outside WSL. Test support, sensitivity, Codex, installation and both helper suites passed.

The read-only snapshot rehearsal at the same revision again handled the six hub records, two outstanding receipts and 27 events. It retried one dropped acknowledgment and retained three queued messages. The installed state was left untouched. This verifies recovery in the copy only. A live Claude run, platform coverage and the installed rollout remain open.

### Separate projects on a native machine

The local project setting accepts one path or a JSON list of absolute paths. A native launch records its project so enrollment of a second checkout cannot move a child, plan assignment or replacement lead across projects. The integration test starts with one project, restarts the machine with two enrolled projects, reuses the first plan assignment, starts a second lead and restarts it within its original checkout. The test uses a space in a parent folder. The existing thread naming rules still reject a space in the project basename.

The first cross-project question was refused because the two threads were unlinked. Ordinary leads now have discovery and reach tools. The hub limits what a lead learns about other projects and requires a user's decision before linking. The scripted integration checks that no message arrives before approval. A refusal, a link removal and a lost acknowledgment have separate tests.

Run `WHEELCHAIR_SMOKE_ZERO_RESERVE=1 WHEELCHAIR_SMOKE_CROSS_PROJECT=1 WHEELCHAIR_SMOKE_LIVE_PEER=1 node test-support/smoke/native-provider-thread-live.js --live agy --message` and substitute `pi` or `kimi`. Each pair runs in two new checkouts with a live Codex peer and approves only the fixture's exact thread and reason. Earlier probes omitted the waiting disposition. One Kimi attempt requested another disposition and the fixture rejected it. An Antigravity reply reached the CLI but the receiving log missed it. A dropped-response test reproduced this when receipt lookup settled an accepted message. Both settlement routes now write the received entry with the durable sent record.

The final three live exchanges each recorded one question and one matching reply, left no pending peer delivery and archived both threads. The machine run passed 86 tests. The enrollment, planning and helper runs passed 122 viewer tests. After receipt reconciliation changed, 278 viewer checks passed, with overlap between the runs.

### Runner socket length and macOS checks

A temporary path containing 55 accented characters reproduced an unreachable socket with a still-running fixture CLI. The launcher now measures the encoded path, including the random suffix and socket filename. If it would reach Darwin's 104-byte limit it creates a private directory under /tmp. The regression reopens the saved owner and checks the original conversation identity.

On Linux, the two native test files passed 84 cases with one skip under Node 20.20.2 and all 85 with Bubblewrap under Node 22. The macOS job now runs both files with a short physical temporary path for the isolated tmux fixtures. An actual macOS run is still required.

### Live gallery approval

Run `WHEELCHAIR_SMOKE_ZERO_RESERVE=1 WHEELCHAIR_SMOKE_LIVE_PEER=1 node test-support/smoke/native-provider-thread-live.js --live pi --designer` or substitute `kimi` or `agy`. Each installed designer read a committed marker instead of an uncommitted change, committed one HTML file and sent the result to a live Codex lead. The fixture started the designer through the lead's session endpoint. Codex received no result ID from the fixture. It published the screen on request and asked for approval of the exact version. The fixture checked the selected screens, pressed Approve through the user route, checked the agreement after another chat read and archived the thread.

All three providers passed publication, then passed again with approval enabled. All 85 native machine tests and 48 viewer pilot and gallery tests passed. The agent tool test also passed after requiring distinct option labels. Native agreement requires an actual approval press. Typed assent, mixing screens from earlier versions and revision review are outside this check.

### Windows copy ownership

The WSL fixture reproduced a sync into a running native lead's checkout after the last legacy pane exited. Windows copy sweeps and archive checks now hold the copy while a matching runner is active or its exit is unverified. A runner in the same thread with no published session also holds the copy. The test preserves a pending Windows edit through disconnect, registry loss and a stale generation, then observes exactly that edit after the matching owner exits.

The Linux bridge and archive run passed 151 tests. The real Windows relay skipped outside WSL. This covers mixed ownership during the transition. It does not enable Windows tools for native roles.

### Live Claude Code after sign-in

The user signed in with the existing personal profile. The live fixture permits the installed Claude Code 2.1.348 CLI to use that profile for the test and locates the synthetic session transcript by ID. No sign-in code or account registry changed.

The project-lead test initially saw the right result card and zero assistant replies. Claude Code saved stream inputs with SDK metadata instead of a terminal origin field. The hub now recognizes these local string inputs only for the matching native conversation. Transcript evidence also needs that binding. Before this second fix an answered request triggered an extra recovery turn. The repeated test verified a single visible answer and a settled private receipt. The viewer tests covered matching and mismatched conversations, duplicate text with distinct UUIDs, private initialization, tool results, sidechains and receipt visibility. The focused run passed 299 viewer tests and 11 connector tests.

Run `WHEELCHAIR_SMOKE_ZERO_RESERVE=1 node test-support/smoke/native-provider-thread-live.js --live claude --steer`. The first test incorrectly assumed Claude must echo a correction before finishing its previous response. A repeated run saved the correction in 6 ms and reserved dispatch after 13 ms while the first request was active. Claude confirmed it after 5,136 ms in the next turn. Retrying the same client ID produced one dispatch, one correction in history, a visible final marker and an empty queue before archive. These timings describe one run. Native steering does not guarantee immediate interruption.

Other live checks passed for two identical rapid inputs, recall in a fresh process, cancellation, history tools, a 200 KB handoff, a worker result, a private report, project restart with two dirty checkouts, two-way cross-project messaging with Codex, assistant messaging, assistant and project lead file cards, project lead delegation to Codex, and a read-only aside fork and resume. Claude also passed mapping, private drafting, review, research and the designer exchange with a live Codex lead through gallery approval.

The four-role Claude build used `WHEELCHAIR_SMOKE_SANDBOX` pointing at Bubblewrap with `WHEELCHAIR_SMOKE_ALL_ROLES=1 WHEELCHAIR_SMOKE_MULTI=1 WHEELCHAIR_SMOKE_ZERO_RESERVE=1 node test-support/smoke/native-build-live.js --live --claude`. The committed worker report, both merges, separate verifier proof and archive passed. All paid runs used disposable projects.

### Linux verification after gallery and Windows copy changes

All nine suites passed at `e3936f5fd` and again at `eb0267d9d`. The latter run passed 3,385 viewer Node cases, 3,542 browser cases with 57 skips, and 1,934 machine cases with two skips. Test support, sensitivity, Codex, installation and both helper suites passed. The live Claude findings landed separately at `58466321d`. That revision passed 382 focused viewer checks covering chat, native sessions, durable delivery, follow-through and transcript coordinates.

The snapshot rehearsal at `58466321d` handled the six stale hub records, two receipts and 27 events in isolation. It retried one dropped acknowledgment and retained three queued messages. The installed services remain stopped. Installed reconciliation, platform checks and fleet cutover still gate legacy removal.

### Installed enrollment and launch compatibility

Commit `88cce8238` adds [machine-local enrollment](../../../machine/API.md#installed-native-enrollment) for services started without command-line options. The new machine reads exact project paths and optional role permissions from machine.json. The hub can require protocol 1 on an entire machine through its machines.json entry. Once required, starts use a separate authenticated route. A legacy endpoint that ignores unknown request fields never receives those starts. The hub checks the returned transport, protocol and launch identity before adopting a response.

Both historical HTTP handlers in `bash test-support/smoke/native-upgrade.sh` refused a pinned launch without calling their terminal launcher. Both upgrades preserved the existing worker and login panes and forwarded the old event once across two starts. The live Claude two-repository build passed with the machine policy alone, then with the hub pin also enabled. All four requests carried the protocol requirement. The 86 machine and 207 viewer tests passed after the test server learned the separate launch route. These checks use temporary installations. No operator settings were written on the stopped machine.

### Live fleet inventory

The hub can check each registered endpoint with `node machine/native-inventory.js --fleet`. The authenticated check runs the local scan outside the delivery loop and returns counts. The tests cover two machines, an incompatible protocol, missing and invalid counts, authentication failure, an absent pin, work in flight and pending delivery. Neither a cached last-seen date nor a failed terminal listing clears the gate.

The upgrade fixture checked that an unauthenticated call fails. Authenticated inventory blocked removal while each historical worker was active, cleared after the fixture stopped that worker and kept the original login terminal alive. The native machine run passed 87 tests. The installed registry has one stopped machine, no agent panes, six stale hub records, one gated lead and one hub receipt hold. The live report correctly refused clearance.

### Linux upgrade and reinstall verification

All nine suites passed at `3dfce311e`. The viewer passed 3,388 Node tests and 3,542 browser cases with 57 browser skips. The machine passed 1,936 tests with two skips. The snapshot rehearsal again recovered six stale session records, two receipts and 27 events. It retried one lost acknowledgment and retained all three pending messages.

The additional fixtures at `c8386a821` passed separately. Run `bash install/test/run.sh` and `bash test-support/smoke/native-upgrade.sh`. Reinstallation preserved both the project enrollment and the hub protocol requirement byte for byte. On upgrades from 0.4.0 and 0.5.0 the authenticated hub client started and stopped a native lead using a scripted Codex App Server. Only the historical worker and login terminal appeared in tmux. Both retained their original identities. The worker then drained and the login terminal survived. These fixtures used temporary homes and private tmux servers.

The remaining release checks include actual macOS and Windows bridge execution, remote hosts, unsupported role combinations and installed recovery. Successful Linux fixtures alone cannot clear the fleet gate.

### Live Antigravity side conversation

Run `WHEELCHAIR_SMOKE_SANDBOX=/absolute/path/to/bwrap WHEELCHAIR_SMOKE_ZERO_RESERVE=1 node test-support/smoke/native-provider-thread-live.js --live agy --aside` on Linux with Bubblewrap overlay support. Antigravity 1.5.32 rejected the first request through the hub's default read-only policy. The temporary hub then enabled Full access for side conversations. The print commands ran with a read-only host filesystem, temporary profile overlay and private temporary directory.

The lead replied ANCHOR without repeating a random code. The side conversation recovered that code from the text excerpt and repeated it after resume with the same ID. The parent still had two turns, the code stayed out of its answers and archive succeeded. This checks the seeded excerpt and separate conversation. Antigravity has no full parent fork in this path. The installed hub's access settings were unchanged.

### Windows copy recovery after a registry loss

A Linux fixture reproduced an early Windows edit reaching a checkout when a worker's owner file survived under another thread but the session registry lost its row. The bridge now checks the worker or verifier checkout in the owner file before synchronization and deletion. Unreadable owner files hold cleanup until ownership can be verified. The same test holds an edit across an attempted merge cleanup and applies it after confirmed exit.

The focused Windows bridge, native runner and provider run with Bubblewrap passed 238 tests. Only the live Windows relay skipped because this host runs Linux outside WSL.

### Completion collection during cutover

The fleet report previously flattened both native ownership and legacy receipt uncertainty into one field. A Linux test showed that zero unknown legacy receipts hid an orphaned native session. Three regression cases now require separate counts, reject incomplete reports and keep a settled turn pending until the machine advances its durable cursor. A cursor beyond the end of the journal blocks clearance.

Both historical upgrades passed after requiring the hub to receive the native completion for the exact session instance before declaring success. The fixture previously checked clearance immediately after process exit, while the completion could still be waiting in the journal. All 65 native runner tests passed with Bubblewrap enabled.
