---
slug: keep-lead-model
status: verifying
created: 2026-12-05
---

# Keep GPT leads on their assigned model

**Idea:** `IDEA.md`

## Open Questions

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Use Thorough planning. | Trace the cutoff and verify both switching and waiting. | user |
| 2 | Preserve the lead's assigned GPT model and reasoning setting through usage limits. | Collin confirmed the behavior in IDEA.md. | user |
| 3 | Overlap with 0c86c36989b9: Keep model protection at the usage limit in this plan. The other thread plans to start a successor before the limit and also needs to preserve the model at that handoff. (overlap card 5b0b0c6a-09f3-4f60-8380-8fe962c1e853) | A lead can still reach the limit when there is no successor account available. | user |
| 4 | Prevent the first Luna turn. Pursue a Codex opt-out before implementing the Wheelchair integration. | Collin chose prevention when offered after-the-fact recovery. | user |
| 5 | Detect and recover using the existing Codex release. Supersedes decision 4 and withdraws the proposed public comment. | Collin chose to ship the workaround now, accepting that Codex may already have run a Luna turn. | idea-change |
| 6 | Use Codex rollout evidence and the existing account switch and usage-limit hold. Apply the saved model and effort on every protected recovery. | This keeps the thread and its queue in place and uses the same reset rule as an ordinary account pause. | defaulted |
| 7 | Persist the protected switch request and source account before dispatch. Replay the same request until a matching outcome can be reconciled. | A transport failure or hub restart must preserve work and leave a path back to the pinned model. | review-round-1 |
| 8 | Hold new submissions immediately and let an already accepted newer turn finish before respawning the pane. | A delayed completion may arrive after Send Now has submitted a message. Respawning in that window can interrupt the user's work. | review-round-1 |
| 9 | Calculate the recovery deadline from ordinary account data. | The reserve bucket can report a different reset and would hide the ordinary account's real limit. | review-round-1 |
| 10 | Apply the same recovery rule to all GPT lead sessions with an assigned model, including project leads and the personal assistant. | These sessions already use the same Codex live-switch path. | review-round-1 |
| 11 | Use per-turn rollout context lookup and current ordinary quota evidence for protected recovery. | Offline hook replay and reserve readings can move independently of the matching turn and account reset. | review-round-2 |
| 12 | Reconcile switch requests on both machine and hub restart, and recheck eligibility immediately before initial acceptance. | A persisted running request needs a terminal outcome, and an old destination choice can become invalid. | review-round-2 |
| 13 | Use Codex's ordinary-usage permission, a matched abort as a terminal boundary, and the originating account and pane on delayed model evidence. | An expired reset is not permission. A completed old pane or an interrupted newer turn must not put the wrong account or message at risk. | review-round-3 |
| 14 | Restore the lead's original effective effort from trusted pre-downgrade context when the configured pin has no effort override. | A different account's Codex defaults can change the reasoning setting even when the model pin is preserved. | review-round-4 |
| 15 | Bind the protected busy state to a durable submission boundary and require explicit ordinary recovery when Codex provides that permission. | A delayed hook and a reserve quota reading cannot prove a newer turn or an ordinary account limit is over. | review-round-4 |
| 16 | Resume on the assigned model when no original effort can be established. Use Codex's default and disclose it in the continuation. | A blank effort pin and a first-turn downgrade must not stall model recovery. | review-round-5 |
| 17 | Resolve protected submissions from the turn that consumed them, and preserve their acknowledgement across recovery. | Send Now can steer a running turn and a lost response must not queue a second copy of accepted work. | review-round-5 |
| 18 | Read recovery quota from existing probes even while a GPT lead is live, and reconcile evidence for the immediately preceding completed switch. | A paused live lead and delayed fallback evidence both need a way to recover without corrupting current account state. | review-round-5 |

## Spec

1. **Detect the downgrade on the completed Codex turn.** Extend the Codex connector's existing incremental rollout scan at `agent-turn-complete` to identify the completed turn's model from its trusted `turn_context` record. Accept the Codex reserve slug `gpt-reserve` and Luna-family model names, including versioned slugs, when the hub's saved assignment is a known non-Luna model. Apply recovery to GPT sessions playing the lead role, including project leads and the personal assistant. Preserve their existing session and thread admission gates. Use the matching Codex thread and turn identity when present. Look up each completion’s context by turn ID independently of the usage cursor, including when multiple raw hooks are replayed after an outage. A later turn remains discoverable after an earlier hook is processed. Use only complete, valid records. For older hooks without a turn ID, apply the downgrade only when the newly read context identifies one unambiguous completed turn. Keep the model in the hub's session record as the assigned model. Carry the effective model as optional evidence from the Codex connector to the machine event and hub. Bind evidence to the emitting account and the machine's pane generation. Persist both with raw spooled evidence, or use the matching account rollout and pane start boundary to prove the origin during offline replay. Use evidence for the active pane to start a hold. When an ordinary switch from that pane is already in flight, attribute any limit to the source and wait for that operation's outcome. A switch that completes on the pinned model and effort satisfies the hold. If it fails, recover the same source; if it succeeds with unconfirmed launch settings, confirm or restore the pin on the destination before releasing the hold. Record the source generation and launch assignment on GPT lead switches so delayed evidence can also match the immediately preceding completed switch. When its destination is already running the confirmed assignment, close out the old evidence. When the destination's assignment is unconfirmed, establish a hold on the current pane and confirm its model and effort from trusted current evidence or relaunch it with the source pin after it is idle and eligible. This reassessment cannot mark the healthy destination capped from the old pane's quota data. Missing or unproven evidence uses the existing behavior.
2. **Hold messages before recovery.** Persist the downgrade hold before accepting another queued turn. A delayed completion can establish the hold without marking a newer turn ended. If Wheelchair already accepted a newer submission, let that turn finish before requesting respawn. For protected Codex leads, capture the bound rollout identity, pane generation and last complete record position immediately before Enter on managed submissions, including Send Now. Persist that submission boundary under the machine's submission guard and return its identity to the hub. Before the first completion binds the rollout, keep an unbound boundary for the current pane with the submission ID, its input evidence and time. Bind it only when the existing startup hook validates the first conversation, then search that rollout from offset zero for input after the submission boundary. This covers Send Now steering the first turn as well as a turn queued immediately after it. On completion or abort, correlate the submission's actual consumption to the matching turn using its input evidence after that boundary. Send Now can steer an already-running Codex turn. Accept the same turn ID when that turn contains the submitted input after the boundary, as well as a new turn containing it. A turn that ends without consuming the submitted input cannot settle that submission. A hook's arrival sequence cannot substitute for the position of the turn it reports. Until a matching terminal boundary is known, both sides keep the newer submission busy. Require an idle pane and no pending submit when the machine accepts protected recovery. A busy response leaves the hold pending. While protected recovery is held for a newer turn, use its actual Codex `turn_aborted` rollout record as a terminal boundary if its normal hook never arrives. Match it to the current pane, latest accepted submission baseline and turn sequence. Recheck machine idleness before launch. Pressing Escape or seeing an older abort alone cannot release the busy state. Persist accepted managed submit IDs for protected GPT leads across a machine restart. Before releasing recovery, reconcile any still-queued ID the machine already accepted, including after a lost response. Mark that entry sent once using its existing ID, with its actual turn outcome, and preserve unsent messages in order. Suppress auto-compaction while held.
3. **Use the ordinary account limit.** Distinguish the Codex regular usage bucket from reserve using the rollout rate-limit ID and name before selecting the latest reading. The fallback may include `base_model_inference` / `gpt-reserve` readings. Those readings cannot overwrite ordinary account data, clear the downgrade hold, or set a reset time for it. Persist ordinary quota provenance with the reset used for protected recovery. A legacy reading or limit already on disk with no provenance can remain in general usage reporting, but cannot establish a protected reset. A newly parsed bucketless Codex record has unknown provenance for protected recovery. Prefer a fresh ordinary reading from the rollout or an ordinary account usage probe, then use the existing fallback wait if ordinary reset evidence is absent. A fresh ordinary reading replaces a legacy limit carried over from an unknown bucket for this recovery. Mark the source temporarily limited for the existing same-provider account ranking and preflight. Classify probe buckets too. Use the named ordinary `codex` bucket when present, or a single-bucket view with confirmed ordinary identity. The first bucket in a multi-bucket response does not carry ordinary provenance by default. Preserve Codex's ordinary-usage permission independently of reset windows. Keep recovery-only probe evidence separately when a live GPT session suppresses publication of the current usage reading. Use the existing account probe schedule and cadence for that evidence. The retry loop can consume a fresh result for an account held in recovery, including its only eligible signed-in account. Do not replace the live account reading or its history with this separate result. The downgrade itself marks its source as needing positive evidence of ordinary recovery. A current explicit denial blocks eligibility until displaced by a current affirmative result. A response with an explicit null never establishes recovery for the downgraded source, even without a previously recorded denial. For legacy probe responses omitting the field, use fresh, classified ordinary quota availability for that source and keep waiting if it is absent.
4. **Restore the saved model and reasoning setting.** Start on the eligible alternate GPT account when one has room. If none is eligible, keep the queue held until retry or ordinary reset. At dispatch or retry, recheck current eligibility and all known ordinary quota windows for the chosen account. An elapsed timer only triggers a recheck. If the source account is now eligible, use the switch operation to relaunch the conversation on it. If none is eligible, update the hold from current reset evidence or the existing fallback wait. Send the saved model explicitly in Codex's resume argv, with an explicit effort when the original value is known. Use the hub's configured effort when present, then the machine's recorded launch override, then the original model's latest trusted pre-downgrade `turn_context` effort from the source conversation. This covers pins whose configured effort is blank. Persist discovered source effort with the protected request and carry it across subsequent recoveries. Never use the Luna turn or the destination account's defaults as evidence of the original effort. If the configured effort was blank and no trusted source evidence records a value, resume explicitly on the assigned model and let Codex resolve its default effort. This covers a downgrade on the first turn. The continuation explains that the saved model was restored and that Codex chose the default effort because a source value was unavailable. Keep effort optional on the wire for older, unprotected switch callers.
5. **Make protected recovery durable.** Under the thread lock, persist the protected request with its unique switch ID, original and destination accounts, pinned launch data, and retry time before dispatch. The periodic retry loop must replay that request with the same ID after a hub restart or ambiguous response. The machine should treat the same ID as one operation and report its running, done, or failed state. Before changing an unknown attempt's destination or resubmitting after an ambiguous response, query the machine for that ID without starting a switch. Reconcile an already accepted attempt even if account eligibility changed. Recheck eligibility before starting an unaccepted attempt. Keep the hold while running. The machine persists the protected request and its source snapshot before it starts copying or relaunching. On machine startup, resume an interrupted pre-ready operation with the same ID, continue an already launched pane through readiness, or record the terminal result from that ID's durably ready pane. Persist the ready outcome with its ID before sending the event. Reconcile done from that outcome whether delivered as the event or returned by lookup or replay. Apply that outcome once under the thread lock, record only actual account changes in account history, and queue one continuation with wording that matches the handoff or same-account relaunch. Failed recovery restores the request's recorded source account, independent of older history, and preserves the hold for any still-live downgraded session. Use the existing queue retry interval between transport probes. Retire a terminal failed or definitively unaccepted request and select again with a new ID only after the recovery retry or reset time. A terminal refusal leaving the old pane live adds one system needs card explaining the error and that messages remain paused while Wheelchair retries. Update the same card on repeat failures and resolve it on recovery or when the lead stops. A dead lead follows existing stopped-session recovery. Keep these replay changes scoped to protected GPT lead recovery.
6. **Verify observable recovery.** Extend `machine/test/service.test.js` to cover completed rollout detection, two queued offline hooks, completion and abort relative to a durable Send Now boundary for a new turn, a steered turn, and an unbound first turn, and ordinary-versus-reserve readings and probes. Extend `machine/test/switch-http.test.js` to cover explicit model and effort on resume with a configured override, with a value recovered from the last pinned turn, and with no known value after a first-turn downgrade. Also cover older request bodies, the idle guard, same-ID replay, and machine restart both before pane launch and after persisted readiness. Extend `viewer/test/app-switch.test.js` to cover a second account, the ordinary reset timer, a newer turn already accepted, matching readiness, restart after an ambiguous response, legacy quota provenance, false or null ordinary permission after a reset, a live sole-account recovery probe, late evidence after a completed switch with unconfirmed effort, accepted submit reconciliation after a lost response, rechecking a delayed destination, and failure after an earlier successful account switch. Verify compatibility for ordinary non-Luna cases and exercise the existing assistant and project lead switch fixtures. Check resume precedence against a saved Luna rollout with an isolated Codex home and local fixture or equivalent upstream-test evidence. Update the usage-limit answer and index in `docs/guide/`.
   - `node --test viewer/test/app-switch.test.js viewer/test/app-usage.test.js`
   - `node --test machine/test/service.test.js machine/test/switch.test.js machine/test/switch-http.test.js machine/test/name-guard.test.js`
   - `node --test viewer/test/assistant.test.js viewer/test/project-lead.test.js machine/test/assistant.test.js machine/test/project-lead.test.js`

```mermaid
flowchart TD
    A[Detect Luna in the finished turn] --> B[Hold new messages for the lead]
    B --> C{Can another GPT account take over?}
    C -- Yes --> D[Move to the other GPT account]
    C -- No --> E[Wait for usage to reset]
    D --> F[Resume on the assigned model and release messages]
    E --> F
```

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| Codex can run a Luna turn before Wheelchair receives the turn-complete evidence. | Collin chose recovery on supported Codex releases so the fix can ship now. | user |
| Recovery may remain paused if the machine process stops between persisting a submission intent and pressing Enter. | The failure requires a stop within the short submission window. The unaccepted entry stays queued. | verification-1 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| 1 | Restart the machine just after tmux accepts the protected respawn and before the subsequent session state write. Verify the same ID recognizes the new pane, reaches readiness, and produces a single respawn and continuation. | 3 |

## Review Rounds

### Round 1 — 2026-12-05

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since the last round:** First review covers the complete recovery Spec.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | blocking | The persisted switch ID cannot replay a request lost across hub restart. `viewer/app/sessions.js:794–810,985–994` | Upheld | Persist the protected request and replay once per ID until its terminal outcome is reconciled. |
| Mechanics | major | A delayed completion can interrupt a newer turn already submitted through Send Now. `viewer/app/sessions.js:699–725,766–786` | Upheld | Hold the queue, wait for the newer turn to end, and require an idle pane at dispatch. |
| Mechanics | major | Reserve readings can replace the ordinary account reset. `connectors/codex/machine.js:193–198,238` | Upheld | Select ordinary account data before computing the limit and recording readings. |
| Mechanics | major | The failure path infers the wrong source from an older account switch entry. `viewer/app/sessions.js:911–916` | Upheld | Roll back to the protected request's recorded source. |
| Mechanics | minor | The targeted commands omit the incremental rollout fixture. `machine/test/service.test.js:1296–1333` | Upheld | Include the service suite in targeted validation. |
| Intent | major | The ordinary-thread restriction excludes project leads and the personal assistant even though the existing switch operation handles them. `machine/service.js:1073–1075`, `viewer/app/sessions.js:801,875–884` | Upheld | Protect the lead role consistently and retain the special thread gates. |

### Round 2 — 2026-12-05

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since the last round:** Protected request replay and rollback, safe handling of a newer accepted turn, ordinary quota evidence, scope for all GPT leads, and targeted verification. Check the complete Spec for coherence.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | A machine restart can strand an accepted request as running. `machine/service.js:529–550,1078–1089,1501–1505` | Upheld | Recover a protected operation or reconcile a durably ready result by ID at startup. |
| Mechanics | major | An offline hook can advance the usage cursor past a later turn's context. `connectors/codex/machine.js:191–198`, `machine/service.js:1595–1606` | Upheld | Look up per-turn model evidence independently of the usage cursor and cover two spooled hooks. |
| Mechanics | major | An old unclassified limit can survive as the protected reset. `viewer/app/usage.js:236–244` | Upheld | Persist provenance and require ordinary evidence for the protected reset. |
| Mechanics | major | A queued destination can lose eligibility and a terminal failed ID cannot succeed on replay. `viewer/app/balancer.js:114–127`, `machine/service.js:1070–1089` | Upheld | Lookup accepted state before redispatch, recheck unaccepted destinations, and retire terminal failures. |
| Mechanics | minor | A held live pane can have no explanation after failure. `viewer/app/sessions.js:794–810,911–917` | Upheld | Show and resolve one system needs card for the recovery failure. |
| Mechanics | minor | Targeted validation omits the name guard required by the picker mapping. `test-support/test-map.json:136–148` | Upheld | Run the mapped name-guard test. |

### Round 3 — 2026-12-05

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since the last round:** Per-turn evidence for offline hooks, ordinary quota provenance, machine restart reconciliation, dispatch eligibility, and visible failure handling. Check the complete Spec for coherence.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | A reset can expire while Codex still denies ordinary usage. `viewer/app/usage.js:37–49`, `connectors/codex/machine.js:10–21` | Upheld | Give the current ordinary-usage decision precedence and require fresh evidence for legacy capped accounts. |
| Mechanics | major | A newer turn can be interrupted without a completion hook. `machine/service.js:1520–1534`, `connectors/codex/machine.js:237` | Upheld | Recognize a matching abort record while holding the idle guard. |
| Mechanics | major | Late offline evidence can be misapplied to the new account after an ordinary switch. `machine/service.js:1595–1605,2192–2197`, `viewer/app/sessions.js:794–810,918–926` | Upheld | Bind evidence to account and pane generation, and reconcile the existing switch before opening another. |
| Mechanics | minor | Verify a restart in the gap between respawn and the state write. `machine/service.js:1112–1125` | Check once built | Check the single-launch invariant with the built recovery path. |
| Mechanics | minor | The targeted commands omit usage-store migration and expiry coverage. `viewer/test/app-usage.test.js:568–616` | Upheld | Add the usage-store test. |

### Round 4 — 2026-12-05

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since the last round:** Ordinary quota permission, completion of a newer aborted turn, and the account and pane that produced delayed evidence. Check the complete Spec for coherence.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | Explicit unknown ordinary permission can be mistaken for recovery without a prior explicit denial. `viewer/app/usage.js:37–49`, Codex account protocol. | Upheld | Require affirmative recovery evidence for the downgraded source and keep the hold on explicit null. |
| Mechanics | major | A probe's single-bucket view may contain reserve usage. `connectors/codex/machine.js:10–21`, Codex account processor. | Upheld | Classify the probe bucket before accepting reset evidence. |
| Mechanics | major | Hook processing sequence can mark a newer Send Now turn finished. `machine/service.js:1595–1605,1740–1747,2180–2201` | Upheld | Persist a submission boundary and match actual rollout turn positions. |
| Mechanics | major | Unset effort on a default pin can inherit a different setting after a switch. `connectors/codex/manifest.js:121–123`, `viewer/app/sessions.js:489–491` | Upheld | Capture the assigned model's effective effort from the pre-downgrade conversation when an override is absent. |

### Round 5 — 2026-12-05

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since the last round:** Account probe bucket and permission rules, durable Codex submission boundaries, and the original model's effective effort with a default pin. Check the complete Spec for coherence.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | Default effort may be missing when the first turn uses Luna, and the plan then holds indefinitely. `connectors/codex/manifest.js:121–123`, `viewer/app/sessions.js:490` | Upheld | Restore the assigned model with the default effort when no source value exists and say so in the continuation. |
| Mechanics | major | Send Now can feed an older active turn. `viewer/app/sessions.js:763`, Codex turn-steer implementation. | Upheld | Match the submitted input to the consuming turn, including steering. |
| Mechanics | major | A lost submit acknowledgement can leave an already accepted message queued. `viewer/app/sessions.js:694–717`, `machine/service.js:1700–1720` | Upheld | Persist its submit ID and reconcile the queue before resuming recovery. |
| Mechanics | major | A live account's probe reading may not reach the recovery decision. `viewer/app/usage-poll.js:31–53`, `viewer/app/usage.js:267–292` | Upheld | Store current ordinary permission separately for protected recovery. |
| Mechanics | major | Delayed evidence after readiness can miss a switch with unconfirmed effort. `viewer/app/sessions.js:882,918–926`, `connectors/codex/machine.js:205` | Upheld | Reconcile the latest completed switch by source pane and verify or restore the destination assignment. |

### Round 6 — 2026-12-05

**Lanes:** gemini / gemini-4-neon (intent and mechanics, separate sessions). Cross-family: no.

**Changed since the last round:** Original effort can be unknown on turn one, Send Now steering and durable acknowledgements, live account probe results for recovery, and delayed evidence across completed switches. Check the complete Spec for coherence.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | The first Send Now submission can precede Codex rollout binding. `connectors/codex/machine.js:181–190`, `machine/service.js:1497–1505` | Downgraded to minor | The existing startup hook binds the original conversation before interpreting any recovery evidence. Record an unbound submission boundary for that pane and attach it during that binding. Add first-turn coverage. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|
| T1 | Codex rollout evidence, quota parsing, and resume precedence | connectors/codex, connectors/README.md, machine/test/codex-lead-recovery.test.js | standard gemini-4-hydrogen | wc-8bab39972da9-worker | service, switch | done |
| T2 | tricky: Machine submission boundaries and durable protected respawn | machine | standard gemini-4-hydrogen | wc-8bab39972da9-worker-2 | service, switch, switch-http, name-guard, assistant, project-lead | done |
| T3 | tricky: Hub hold, queue reconciliation and switch replay | viewer/app/sessions.js, viewer/app/lead-recovery.js, viewer/AGENTS.md, viewer/app/API.md, viewer/test/app-switch.test.js | standard gemini-4-hydrogen | wc-8bab39972da9-worker-3 | app-switch, assistant, project-lead | done |
| T4 | Ordinary quota storage, probe, placement, and user guide | viewer/app/usage.js, viewer/app/usage-poll.js, viewer/app/balancer.js, viewer/test/app-usage.test.js, docs/guide | GPT gpt-6.2-sol | sub-lead | app-usage | done |

## Log

- 2026-12-06 — T2 accepted (band: self). Validated service, switch, switch HTTP, name guard, assistant and project-lead coverage against the connector and hub changes. The integrated Check Once Built fixture kept one respawn and one continuation under the same switch ID.
- 2026-12-06 — Choice: T2, respawn recovery. Persist the pre-respawn pane PID and source snapshot before launch. After restart, only a different, proven PID recovers the launched operation. An unavailable PID leaves the operation pending.
- 2026-12-06 — Choice: T2, evidence origin. Track the rollout byte offset and pane start time independently. Keep a snapshot of the preceding pane so delayed evidence reads that account’s rollout and cursor.
- 2026-12-06 — Choice: T2, submission lookup. An unproven intent is pending. Acknowledged or consumed input becomes running, done or aborted. Persist per-ID boundaries so overlapping Send Now input can settle independently.
- 2026-12-06 — Choice: integration, legacy effort and connector routing. Recover a missing assignment from the saved Codex launch arguments. Define the fallback model pattern in the connector manifest so shared code dispatches through connector data.


- 2026-12-06 — T3 accepted (band: self). Switch, assistant and project-lead tests passed 161 checks. The switch and usage suites passed 70 after adding a regression fixture for a stale completion and ready callback on a replacement pane.
- 2026-12-06 — Choice: T3, recovery retry. Look up each persisted switch before replay, retain an eligible unaccepted request ID, and update account history on readiness. Use a one-hour fallback wait with early retry on fresh affirmative ordinary evidence.
- 2026-12-06 — Choice: T3, submit reconciliation. Store the original submit ID and require a machine acknowledgement or consumption proof before removing its pending queue entry. Classify older pane events independently of the replacement pane’s turn state.


- 2026-12-06 — T1 accepted (band: bigger-scout). The connector and mapped checks passed 28 tests, and the service and switch suites passed 160. Rechecked exact submitted input, a same-millisecond unbound record, and terminal proof on legacy hooks after review.
- 2026-12-06 — Choice: T1, input boundary. Retain an unbound marker when the startup hook attaches the rollout, and accept an exact normalized message only with a later timestamp and a matching terminal record.
- 2026-12-06 — Choice: T1, pane boundary. Accept a rollout byte offset qualified by pane generation, and select the proved turn independently of the usage cursor.
- 2026-12-06 — Choice: T1, quota parser. Preserve permission on a classified ordinary response with no windows. Reserve windows are excluded.


- 2026-12-05 — T4 accepted. The usage suite passed 46 tests. A live recovery probe updates protected eligibility without replacing current usage or forecast history.
- 2026-12-05 — Choice: T4, quota evidence. Persist ordinary windows, the latest permission observation and the last affirmative or negative decision independently. Explicit denial survives omitted or null permission until an ordinary probe affirms it.
- 2026-12-05 — Choice: T4, dispatch eligibility. Reuse account ranking and preflight. Recheck the candidate’s signed-in state, current settings and the quota snapshot before returning a destination for retry.


### Codex behavior checked during planning

Codex CLI 0.174.0 can [replace the model and effort in the same process](https://github.com/openai/codex/blob/rust-v0.174.0/codex-rs/tui/src/app/backend_banner_fallback.rs#L46-L112). Codex 0.172.0 [keeps explicit model and reasoning overrides when merging persisted resume metadata](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/app-server/src/request_processors/thread_processor.rs#L306-L337). A regression check will cover Wheelchair's launch arguments and a resumed conversation with a saved Luna model.

The [upstream opt-out request](https://github.com/openai/codex/issues/41277) remains relevant if Codex adds this control.

Collin chose to continue reviewing the revised detect-and-recover plan.

Ready check passed. The machine and hub services started from canonical commit `2c7f972bc`, the app reached the machine, and the GPT lead is ready. Codex CLI 0.172.0 is signed in and preflight reported a fresh token.
