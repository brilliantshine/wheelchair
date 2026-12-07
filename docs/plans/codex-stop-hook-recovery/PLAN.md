---
slug: codex-stop-hook-recovery
status: verifying
created: 2026-12-06
---

# Move Codex to structured Stop hooks

**Idea:** [IDEA.md](IDEA.md)

## Open Questions

## Watch List

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan in Thorough mode. | Cover both completion paths and their compatibility and recovery cases together. | user |
| 2 | Confirm the scope in IDEA.md. | Fix the hook and scanner together and settle each completed turn once. | user |
| 3 | Overlap with 270b86cb6061: Keep the hook migration and the reported scanner repair here. Durable lead message delivery was changing the shared rollout evidence and machine recovery path. Check the fix against those changes. (overlap card d76e4ae4-8684-4c2d-bd5f-01e5338ddafa) | This thread owns verifying the exact reported stall. | user |
| 4 | Trust only Wheelchair’s exact Stop hook. Preserve legacy intake and use legacy launch when the installed CLI cannot safely enable the structured hook. | Keep existing sessions and older installations usable while preserving Codex’s hook trust controls. | defaulted |
| 5 | Recover an outstanding turn even with an empty queue, and match the user record in the reported rollout. | A queued follow-up is independent of whether the active turn finished. | defaulted |
| 6 | Skip mockups. | The existing spinner clears through its existing state update. | defaulted |
| 7 | Use only launch-scoped structured registration and respect managed-hooks-only policy on the legacy path. | Shared account files serve several panes and legacy registration follows a separate Codex code path. | review-round-1 |
| 8 | Keep an early Stop observation through restart and replay old unmatched cursors once. | The hook can arrive before Codex flushes terminal evidence, and existing cursors may have skipped the input. | review-round-1 |
| 9 | Bound usage and report pickup to the originating turn. | A newer turn may already have written output by the time older evidence arrives. | review-round-1 |
| 10 | Use terminal answer text, fence active session effects, and replay prepared completions before rescanning. | An older or provisional event must not take over a later turn’s state or report. | review-round-2 |

| 11 | Make startup binding possible from rollout evidence and keep saved completions separate from live turn state. | A missing first hook otherwise prevents later recovery, and a newer hook can arrive before an earlier completion is replayed. | review-round-3 |
| 12 | Match receipts to provider turns and preserve the original observation time for account limits. | Replayed evidence cannot claim a newer receipt or overwrite a newer shared-account reading. | review-round-3 |

| 13 | Split recovery for a fresh pane that never sends its first hook into a follow-up. | The reported stall happened after the rollout was already bound. This PR still binds fresh panes from their first Stop and fixes recovery for already-bound turns. | idea-change |

| 14 | Relay prepared completions independently of active scans and retain the next-submit guard separately. | The hub may lose the recovery response or accept a new message well after acknowledging it. | review-round-4 |
| 15 | Use the originating outcome for reports and the original observation for limit expiry. | A newer turn’s hold and delayed delivery cannot rewrite the older outcome. | review-round-4 |

| 16 | Write structured Stop intake to the local spool before any request and save relay intent with recovery preparation. | A busy service or restart cannot strand the only record of a completed turn. | review-round-5 |
| 17 | Carry recovered origin through relay and fence machine-side submit evidence to the originating turn. | Delivery order must not change guard or account behavior, and an old completion cannot confirm a new paste. | review-round-5 |

| 18 | Share one durable completion save for verified Stop and rollout recovery, and promote old saved completions on upgrade. | A restart between state updates and delivery must retain one original completion. | review-round-6 |

| 19 | Ship the scanner fix first. Move structured Stop registration, clean hook exits and the hook-specific durable delivery design to their own follow-up. | The already-bound scanner can recover from a missing legacy notification independently of changing the hook. | idea-change |

| 20 | Use initial-input evidence and fail closed on conflicting representations without an explicit link. | A second message sent during the turn must never claim an unrelated managed submission. | review-round-7 |

| 21 | Resolve ordinary managed input once, at its first eligible complete user row. Use that evidence for receipt settlement as well as recovery and hook correlation. | A later steering row cannot reverse the decision or settle the original submission through another path. | review-round-8 |

| 22 | Require the legacy hook’s actual provider turn to own a receipt or the active generation. Use the same initial-input verdict in every ordinary managed receipt check, including same-ID retry. | A delayed hook and a retried request must not bypass the scanner’s attribution. | review-round-9 |

| 23 | Fix the hooks here. Move the scanner repair to its own follow-up. Supersede the earlier hook migration stub. | Collin wants this thread to deliver the original hook fix. | idea-change |

| 24 | Let raw Stop admission proceed independently of outbound relay. Bound legacy HTTP delivery and preserve original limit and report evidence. | An offline hub, stalled local POST or delayed Stop must not lose evidence or hold up another pane. | review-round-10 |

| 25 | Use local spool intake for both Codex hook transports. | Keeping a direct POST and a timeout fallback gives the same legacy notification two delivery paths. | review-round-11 |

| 26 | Keep admission local for both transports and use the verified terminal outcome for holds, continuation and reports. | A hub outage or delayed event cannot change which turn owns these effects. | review-round-12 |

| 27 | Prove launch-scoped Stop registration and continuation against the installed CLI before continuing review. | Collin chose concrete CLI evidence first. The isolated interactive and exec runs passed. | user |

| 28 | Use the same terminal outcome for Stop and existing recovery, and save both hook transports through one durable preparation path. | Recovery can win the race with Stop, and a restart can interrupt either notification transport. | review-round-13 |

| 29 | Allow the existing recovery endpoint to settle verified failure and limit outcomes with recovered semantics. | It can see terminal evidence before Stop, and the hub must be able to apply that result. | review-round-14 |

| 30 | Guard the next send after every recovered outcome and keep newer failure cards open when older results arrive. | A recovered turn must not overwrite an unsent draft or answer a failure belonging to another turn. | review-round-15 |

| 31 | Leave scanner settlement of failures, limits and interruptions to the scanner follow-up. | Collin chose to ship verified Stop handling here and leave missed-notification recovery to that thread. | user |

| 32 | Deduplicate Stop observations by originating provider turn and preserve scanner evidence while Stop owns non-success outcomes. | Continuation can produce two independent Stop calls for one turn. A scanner that sees an abort or usage limit first must not take away Stop’s matching evidence. | review-round-16 |

| 33 | Share quota selection for Stop and structured-pane arbitration. | A reserve reading is not evidence of an ordinary usage limit. | review-round-17 |

| 34 | Reserve exhaustion cannot create an ordinary hold, and receipt acceptance cannot settle a non-success Stop outcome. | The quota bucket and terminal evidence govern the effects, even when a reply is lost. | review-round-18 |

| 35 | Focus on structured Stop. Keep the existing legacy notify delivery and intake for panes using it. | Collin chose the smaller change after the installed CLI proved the new hook. | idea-change |

| 36 | Preserve the existing recovered ordinary-limit path and carry model evidence through Stop. | Codex can finish a quota-limited turn without running Stop, and model downgrade recovery relies on the original turn’s evidence. | review-round-19 |

| 37 | Preserve acceptance separately from quota settlement and apply model reassessment only for the active owner. | A delayed completion or retry cannot place a newer turn’s queue on hold. | review-round-20 |

| 38 | Let a scanner-won ordinary limit own the reset and keep the last retried submission recoverable. | The queue can become empty after acceptance, and a competing reassessment must not prevent the guarded Continue. | review-round-21 |

| 39 | Continue with the structured Stop plan. | Collin chose to keep going with the existing scope. | user |

| 40 | Keep the exact retried generation eligible before quota evidence exists, and standardize exhaustion and placement evidence on structured panes. | The queue can empty while the turn is still running, and unknown quota buckets must not affect account placement. | review-round-22 |

| 41 | Preserve successful reports at quota exhaustion, and use the reset for the windows that establish the ordinary limit. | Quota for later work cannot turn an already successful report into a failure or release the queue prematurely. | review-round-23 |

| 42 | Resume work automatically only when the ordinary limit interrupted the turn. | A successful turn should leave the next queued message first in line. | review-round-24 |

| 43 | Continue the structured Stop fix and check implementation details during build verification. | Collin chose to proceed with the agreed scope. | user |

## Spec

```mermaid
flowchart TD
  A["Codex sends a Stop notice"] --> B["Wheelchair saves the notice locally"]
  B --> C["Wait for proof that the same turn finished"]
  C --> D["Deliver one final completion and clear the spinner"]
```

### S1. Configure and run Wheelchair’s Stop hook

Use one structured Stop registration for supported interactive Codex starts and account-switch resumes, including the installed `codex-cli 0.172.0`. Register and approve only Wheelchair’s exact hook through launch-scoped configuration. On 0.172.0 use the version-proven inline `hooks.Stop` declaration and a `hooks.state` table containing only its exact source key and trust hash. Keep unrelated hook approvals under Codex control. Handle only the exact Codex hook review overlay during start and resume, before readiness or first input. Use the tested Esc action to continue without granting unrelated trust. Preserve user and account files, other hooks and their trust, project trust and administrator policy. Keep the legacy Wheelchair launch for a CLI without support where policy permits that command. If policy excludes the Wheelchair hook, do not use legacy notify to circumvent it. Keep existing legacy intake for live panes and use only one Wheelchair registration on new launches. [Codex hooks](https://developers.openai.com/codex/hooks), [0.172.0 hook discovery](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/hooks/src/engine/discovery.rs), [0.172.0 hook state](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/hooks/src/config_rules.rs).

Use a distinct Stop invocation that reads JSON from stdin, writes the notification to the local private spool, and exits 0 with neutral output even if the bridge fails. It performs no network wait. Keep sanitized errors available for diagnostics. Existing legacy and other connector invocations retain their current transport, output, delivery, and behavior. Preserve the existing executable path, call signatures and Bash 3.2 support where shared code is involved.

### S2. Finish the correct Codex turn

Normalize session and turn IDs. Bind an unbound pane from its first Stop using the corresponding account rollout and verified startup role message. Never read a claimed transcript path before validating it against the account and pane binding. A nullable message or absent path can still describe a completed turn when the bound rollout supplies the evidence.

Admit structured Stop intake independently of outbound relay, even while the hub is unreachable. Save each Stop as a pending observation under its original pane, account, rollout and provider turn identity. Retire raw intake only after pending state or its verified completion is durable. Check pending observations in bounded passes across machine restart. A Stop waiting for evidence cannot hold up other panes. Stop may run before a continuation or before the rollout records completion.

A matching `task_complete` supplies the final answer. A matching `turn_aborted` without an error settles as interrupted. A terminal error on either record takes precedence and routes through existing failure or usage-limit handling.

On structured panes, scanner arbitration and Stop use the same quota selection over the verified turn: the latest ordinary reading, or the latest unclassified reading only if there is no ordinary reading. Ignore reserve buckets for ordinary quota selection. Use one ordinary-exhaustion predicate for both completion paths. Recognize only the serialized `rate_limit_reached` value as the explicit account-level reached marker. Workspace owner/member credit-depletion and usage-limit markers are workspace failures and do not establish an ordinary timed hold. For an ordinary reading, also accept a supported window at least 100% with a reset after the observation. The compatible bucketless case requires the exact `rate_limit_reached` marker. If one or more windows prove exhaustion at 100%, use the latest reset among those exhausted windows. For an explicit marker without an exhausted window, retain the existing reset inference anchored to the reading time. This evidence can establish a limit even when `task_complete` has no error. Preserve the existing bucketless rollout fallback only when the turn has no named quota buckets and the selected record has no bucket ID and explicitly says reached. An unfamiliar named bucket is not a bucketless record. A named reserve or other named bucket disqualifies the bucketless fallback, while a verified ordinary reading remains authoritative.

A generic quota error alone does not establish ordinary exhaustion and cannot start an ordinary hold or switch. On this structured completion path, send only verified ordinary or explicitly compatible bucketless evidence to shared ordinary usage and account placement. Preserve other meter readings separately if needed for diagnostics. A terminal error produces no successful report.

Use only the original turn’s verified answer, usage, receipt, model and effort evidence. For structured panes, prepare verified model and effort evidence with either winning completion under the same pane and account ownership checks. Pass that evidence to protected-lead reassessment once, and check originating-turn ownership before the downgrade handler can change active placement or holds. Separate reassessment from quota effects: remember and recheck a downgrade regardless of its quota evidence. For a structured completion, require the same verified ordinary exhaustion before recording a source limit, installing a usage hold or switching on that outcome, including in the downgrade handler. When a scanner-won ordinary limit carries downgrade evidence, retain its model and effort but let the recovered limit control queue and reset behavior. Do not activate a downgrade hold or account switch from that completion. At reset the recovered limit owns release. Later completions can trigger reassessment using their own evidence.

Use the verified terminal outcome for report pickup independently of any hold on later work. Publish a verified successful final report once even if it reaches quota and holds the next turn. Keep empty answers, provisional answers and terminal failures out of successful report pickup.

Compute usage expiry at the original observation and keep that timestamp for shared-account ordering. Only the active owner may install a session hold. Only the owning limit may clear it. A successful turn that exhausts quota can pause later work. Release that queue in order at reset or after an independent account switch. Do not add a resume prompt or use the completed turn to start an automatic switch. Queue one guarded `Continue.` ahead of waiting work only when the original ordinary limit prevented the turn from finishing, including the existing no-answer completion with an explicit ordinary reached marker. Apply the same distinction if the original completion first reaches the hub after reset, even if no hold was installed.

For structured Stop, persist the prepared outbound event and its local state effects together with its raw intake identity. Also deduplicate separate observations by the originating pane, account rollout and provider turn. Repeated Stop calls for that turn join one pending observation or reuse its already-prepared completion and stable delivery ID, including after a restart or a late second raw item. A delayed event may settle its own report or receipt. It cannot change a successor’s active turn, submit evidence, queue, holds, account switch or failure card.

Preserve the existing scanner settlement for successful turns and verified ordinary usage limits, including a quota-limited turn that ends before any Stop runs. Either path can settle that matched turn once. A recovered ordinary limit still holds the queue until reset and uses the same completed-versus-interrupted release rule, without a recovery-driven live switch. A structured Stop preserves an already-prepared recovery and its guard.

For other terminal errors or interruptions in a structured-hook pane, leave settlement to Stop. The scanner preserves its verified provider-turn match and managed generation. Receipt lookup and same-ID submit retry retain acceptance and that attribution. For both an ordinary usage limit and other non-success outcomes on structured panes, neither marks the turn ended or releases queued work before the hub applies its matching completion, including while Stop or recovered delivery is pending. If a same-ID retry acknowledges the last queued submission for a structured pane and no matching completion has applied, retain recovery eligibility for that exact generation until it settles or is superseded. Do this even when acceptance arrives before the quota and terminal records. The exception stays attached to the retried generation through restart. Other empty-queue polling remains separate. The scanner follow-up owns settling those other outcomes if no Stop arrives. Legacy recovery, scanner scheduling and input matching remain separate.

### S3. Update the hook contract

Update the connector and API documentation to describe the new Stop transport, scoped trust, spool intake and deferred terminal verification, alongside existing legacy behavior. Update manifest exports and routers as needed. Update the Codex recovery entry in `docs/guide/threads.md` and its link in `docs/guide/README.md` to explain that existing ordinary limit recovery remains available and other terminal failures on structured panes use Stop. Keep affected source references accurate.

### Installed CLI proof

On hearth, the installed `codex-cli 0.172.0` ran against a loopback mock Responses endpoint using a temporary Codex home with no real account data. Codex’s `hooks/list` reported the session-flag declaration, source key and `currentHash`. Approving only the expected entries in one inline `hooks.state` table worked. A dotted override whose key contained the synthetic source filename did not apply approval. The unrelated user hook stayed untrusted and its command never ran. Headless exec and interactive start and resume all ran the trusted hook. In the interactive test with the unrelated review prompt, Esc continued without changing trust, and the trusted hook still ran.

The continuation test produced two stdin Stop payloads with the same turn ID and different answers. The first had `stop_hook_active: false`, the second `true`. Neither could see its matching `task_complete` while running. The rollout recorded exactly one matching terminal event with the final answer afterward. This verifies Codex behavior. The Wheelchair bridge, packaging and service integration still need implementation and verification.

### Validation

- Run `node --test machine/test/char-hook.test.js machine/test/char-hook-suppression.test.js machine/test/hook-timing-lookup.test.js machine/test/service.test.js machine/test/adapters-loaded.test.js machine/test/connectors-contract.test.js machine/test/name-guard.test.js` and `node connectors/export.js --check`. Cover fresh and resumed launch, older CLI compatibility, managed-hooks-only policy, an unrelated untrusted hook remaining untrusted, and concurrent panes sharing an account. Exercise unattended interactive start and resume with the Codex hook review overlay visible.
- Prove registration, trust, Stop stdin and clean exit on Codex 0.172.0 in a temporary home using an isolated or mocked endpoint and harmless payloads. With a stalled local endpoint, prove structured Stop exits zero, writes one replayable event and issues no forwarding POST. Test local Stop intake, binding and receipt updates while the hub is offline. Separately test independent progress while another pane is waiting for terminal evidence. Exercise first-turn binding, a continuation with different final text, a failed continuation that retains earlier text, and interruption after an admitted Stop. For structured Stop, restart after saving the pending observation and retiring the raw item, then append the matching terminal row without a second hook. Separately, restart after durable Stop completion preparation but before raw-hook retirement, then verify the originally prepared usage and outcome reach the hub. Verify the legacy invocation and forwarding path still work for running panes.
- Run `node --test machine/test/codex-missed-turn-end.test.js machine/test/codex-lead-recovery.test.js viewer/test/app-codex-missed-turn-end.test.js viewer/test/app-switch.test.js`. Check delayed and duplicate Stop delivery, including a second raw Stop for the same turn after the first has settled and a restart. Verify once-only continuation when the limit already reset. Check a successor’s usage hold and failure card, one Continue for a still-current limit delivered after reset, and no report from an adjacent turn when the verified answer is empty. Exercise both arrival orders for successful recovery and verify an already-prepared completion and guard survive a later Stop. With a structured-hook pane, test both arrival orders for a terminal row with an exhausted ordinary reading among mixed quota buckets. Omit Stop and verify existing hold, reset and guarded Continue behavior with both ordinary and explicitly reached bucketless readings. Exercise an ordinary window at 100% with no reached marker on Stop and no-Stop scanner paths. With five-hour usage at 97% and weekly usage at 100%, wait for the weekly reset. Use a workspace credit or usage marker attached to a Codex reading with ordinary windows below 100%. Verify it cannot start an ordinary hold, switch accounts, or schedule Continue. Verify a successful review report still arrives once when its ordinary quota reaches 100%. At reset and after an independent account switch, verify the queue stays in order, with no automatic Continue or carry-on prompt for a completed turn. Test delivery of that successful completion both before and after reset. Reject an unfamiliar named bucket as bucketless and verify it cannot exclude the account from ordinary placement. Check that a named reserve record disqualifies otherwise bucketless evidence. Lose the submit reply with no second message queued. Recover acceptance while the turn is still running, then append ordinary quota and terminal evidence with no Stop. Verify the matching generation remains eligible on an empty queue through restart, settles once and sends a guarded Continue at reset. Exercise protected-lead downgrade evidence with each winning path, preserving once-only reassessment and no recovered live switch. In a scanner-won completion carrying both downgrade and ordinary exhaustion, assert exactly one guarded Continue at reset with no competing downgrade hold. Test generic quota errors on a downgraded lead with reserve-only and missing snapshots and verify neither installs an ordinary hold or starts a quota-driven switch. Deliver an older downgrade Stop while a newer submission in the same pane remains active. Verify that the newer hold, account and failure card stay intact. Put a newer healthy reserve or unclassified row after the exhausted ordinary row, and verify an exhausted reserve with a generic quota error still cannot impose an ordinary hold or switch. Exercise a generic quota error without a usable reading. Lose the ordinary managed submit reply and leave its saved receipt unaccepted. Retry the same ID after a matching non-success row while Stop relay is paused after durable preparation. Verify acceptance and provider-turn attribution recover without another paste, and that only applying the Stop allows the hub to release queued work. Delay processing of a Stop that fired before interruption, let recovery see the abort first, and verify that the earlier Stop settles the exact managed submission once. If Durable lead message delivery lands on the base, rerun applicable receipt and delivery tests.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

| 1 | Deliver two verified Stops whose provider turn IDs sort opposite their completion order. Both apply once and the provider ID stays distinct from the hub ordering field. | review-round-10 |
| 2 | On one account, record another pane’s usage between early Stop and the continued turn’s terminal usage reading. Replay both Stops after restart. The selected rollout reading’s timestamp controls expiry and account ordering, and the turn settles once. | review-round-17 |
| 3 | Set both ordinary windows to 100% with staggered reset times and verify the hold survives the earlier reset. | review-round-24 |
| 4 | Pause structured Stop relay after preparation. Exercise both protected submission-status lookup and same-ID retry. Confirm acceptance and turn attribution without releasing the next message. | review-round-24 |
| 5 | Feed both completion paths a verified ordinary snapshot with the exact reached marker and no supported windows. Confirm the marker survives extraction and expiry is inferred from original observation time. | review-round-24 |
| 6 | Restart the hub while a successful structured turn has paused two queued messages until reset. Exercise both queue retry and the alternating expiry sweep. The original first message sends once and stays first. No automatic Continue or duplicate report appears. | review-round-25 |
| 7 | For a scanner-eligible lead, verify recovery-first completion stays bounded to its original turn even after a later answer. For a report-writing role, replay the verified Stop that exhausts ordinary quota after a later answer appears and verify its original report arrives exactly once. | review-round-25 |

## Review Rounds

### Round 1 — 2026-12-06

**Lanes:** Intent, Gemini / gemini-4-neon. Mechanics, GPT / gpt-6.2-sol. Cross-family: yes.

**Changed since the previous round:** First round, whole Spec.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Blocking | Legacy fallback could bypass managed-hooks-only policy. | upheld | S1 uses legacy only where policy permits the command, and preserves eligible rollout recovery when a hook is disallowed. |
| Mechanics | Major | A pane-specific hook in a shared account file can run for a different pane and spool against the wrong session. | upheld | S1 requires launch-scoped registration and a shared-account concurrency check. |
| Mechanics | Major | A short Stop retry window could lose a slow first-turn report after continuation or compaction. | upheld | S1 persists early Stop observations and continues bounded observation through restart. |
| Mechanics | Major | Existing scan cursors can be past skipped user evidence. | upheld | S2 replays unfinished old scan state once and preserves prepared completions. |
| Mechanics | Major | Older completion could consume newer usage or report text. | upheld | S3 bounds both reads and tests delayed first delivery. |
| Mechanics | Minor | Machine launch coverage omitted. | upheld | Add the service tests to S1. |
| Intent | Major | The Threads guide still documents recovery as requiring queued work. | upheld | S4 updates the guide, index and affected source references. |
| Intent | Minor | Shared account file changes are unnecessary with session flag registration. | upheld | Same launch-scoped S1 change. |

### Round 2 — 2026-12-06

**Lanes:** Intent, Gemini / gemini-4-neon. Mechanics, GPT / gpt-6.2-sol. Cross-family: yes.

**Changed since the previous round:** Launch-scoped hook trust and policy-respecting compatibility, persistence for early Stop and original-turn read bounds, one-time replay of old scanner cursors, and the Threads guide.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | A continued turn can have a provisional hook payload and a different terminal answer. | upheld | S1 uses the verified final answer and tests changed text after continuation. |
| Mechanics | Major | A delayed old limit reading could switch accounts or remove a newer managed generation. | upheld | S3 applies session holds, switching and queue effects only with active ownership. |
| Mechanics | Major | A new scan can discard an already prepared completion on replay. | upheld | S2 replays the saved identity before rescanning. |

### Round 3 — 2026-12-06

**Lanes:** Intent, Gemini / gemini-4-neon. Mechanics, GPT / gpt-6.2-sol. Cross-family: yes.

**Changed since the previous round:** Verified terminal report text, ownership for late limit and queue effects, and replay of prepared completions before a new scan.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

| Mechanics | Major | A successor genuine hook can erase a prepared completion before retry. | upheld | Keep pending completions by generation independent of the active scan. |
| Mechanics | Major | An old completion can take credit for a newer turn’s receipt. | upheld | Bind receipt settlement to the verified provider turn before evaluating active ownership. |
| Mechanics | Major | Receipt time could allow a delayed limit to overwrite a newer reading from another pane. | upheld | Preserve original observation time for account-wide limit effects. |
| Mechanics | Major | A missed startup hook can prevent rollout binding and block later enrollment. | upheld | The user split hookless startup recovery into a follow-up. IDEA.md and S1/S2 now limit fallback to already-bound turns. |

### Round 4 — 2026-12-06

**Lanes:** Intent, Gemini / gemini-4-neon. Mechanics, GPT / gpt-6.2-sol. Cross-family: yes.

**Changed since the previous round:** Scope startup binding to panes that receive a first Stop. Move hookless startup recovery to a follow-up at the user’s choice. Preserve prepared completions across newer hooks, correlate receipts by provider turn, and order shared-account limits by their original observation time.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

| Mechanics | Major | Changing the active generation could strand a prepared completion after a lost response. | upheld | Stage the same delivery ID for independent durable relay. |
| Mechanics | Major | Dropping the acknowledged payload could also drop the next-submit guard. | upheld | Keep guard evidence independently until consumed or superseded. |
| Mechanics | Major | A delayed limit can start a new hold after its original reset. | upheld | Calculate expiry from the original observation and compare it against delivery time. |
| Mechanics | Major | A successor’s usage hold could suppress an earlier successful report. | upheld | Use the original turn’s outcome for report admission. |

### Round 5 — 2026-12-06

**Lanes:** Intent, Gemini / gemini-4-neon. Mechanics, GPT / gpt-6.2-sol. Cross-family: yes.

**Changed since the previous round:** Independent relay with the same durable completion identity, retained guarded-submit evidence, original-time limit expiry and report admission based on the originating turn.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

| Mechanics | Major | Relay could lose recovered origin and change the first applied guard or limit behavior. | upheld | Both delivery paths carry origin and use the same rules. |
| Mechanics | Major | A crash between preparation and relay staging could strand completion. | upheld | Save the relay intent with the completion and suppression, and drain it after restart. |
| Mechanics | Major | An older Stop can advance evidence used to accept a newer submit. | upheld | Fence machine-local active state and submit confirmation by original turn ownership. |
| Mechanics | Major | A stalled local POST can outlast the Stop hook deadline. | upheld | Persist structured Stop intake before network activity and test the stall. |
| Mechanics | Minor | The API still describes queue-required recovery and response-only delivery. | upheld | S4 updates the affected API contracts. |

### Round 6 — 2026-12-06

**Lanes:** Intent, Gemini / gemini-4-neon. Mechanics, GPT / gpt-6.2-sol. Cross-family: yes.

**Changed since the previous round:** Spool-first Stop intake, one durable completion-and-relay save, equivalent relay and response semantics, machine-local submit ownership, and API documentation.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

| Mechanics | Major | A crash can preserve Stop’s state effects while losing the outbound event. | upheld | Use one durable completion save for the verified payload and its state changes. |
| Mechanics | Major | Existing prepared completions lack the relay marker and can be lost after upgrade. | upheld | Promote them by saved delivery ID before processing hooks or scans. |
| Mechanics | Major | A delayed Stop can invalidate a successor scan or guard. | upheld | Prevent those mutations unless the event owns the state. |
| Mechanics | Minor | A draft in the relay-first test could prevent preparation itself. | upheld | Place it after preparation and before relay. |
| Mechanics | Minor | The machine’s Codex hook documentation would be stale. | upheld | Add its spool, verification and usage behavior to S4. |

### Round 7 — 2026-12-06

**Lanes:** Intent, Gemini / gemini-4-neon. Mechanics, GPT / gpt-6.2-sol. Cross-family: yes.

**Changed since the previous round:** The user chose the scanner first. Review the reduced Spec as a whole. The two scanner changes and documentation remain. The structured hook and new delivery design move to a follow-up.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

| Mechanics | Major | Conflicting rows can either discard a valid match or let later steering claim the original turn. | upheld | Match only initial input, collapse proven duplicates and decline unresolved conflicts. |
| Mechanics | Minor | The case 3 gated fixture can block its own queued report now that recovery polls an empty queue. | upheld | Arm the test gate after the report is staged. |
| Mechanics | Minor | An unchanged empty-queue poll can rewrite the registry. | upheld | Persist when scan or completion state changes. |
| Mechanics | Minor | The machine recovery contract names only the old input row form. | upheld | Update the machine API contract. |

### Round 8 — 2026-12-06

**Lanes:** Intent, Gemini / gemini-4-neon. Mechanics, GPT / gpt-6.2-sol. Cross-family: yes.

**Changed since the previous round:** Initial-input matching with explicit duplicate and conflict rules, deterministic empty-queue test gating, changed-state persistence, and the machine recovery contract.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

| Mechanics | Major | The initial input decision can vary by scan boundary or hook path. | upheld | The first complete eligible user row fixes the verdict, which both paths use. |
| Mechanics | Major | A matching steer can independently settle an ordinary managed receipt. | upheld | Apply the same initial input attribution in managed receipt settlement and lookup. |
| Mechanics | Minor | The targeted name guard is absent. | upheld | Add the test to validation. |
| Mechanics | Minor | The guide can advise restarting an already-enrolled turn that can recover after upgrading. | upheld | Document replay on upgrade for enrolled turns. |

### Round 9 — 2026-12-06

**Lanes:** Intent, Gemini / gemini-4-neon. Mechanics, GPT / gpt-6.2-sol. Cross-family: yes.

**Changed since the previous round:** Finalize input attribution at the first eligible complete row and apply it to ordinary managed receipts. Cover both orderings across scan boundaries and preserve explicit mid-turn receipts.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

| Mechanics | Major | An older legacy hook can claim a successor’s receipt or invalidate its scan. | upheld | Match the hook’s verified provider turn before attaching a receipt or mutating active state. |
| Mechanics | Major | The machine checks receipt evidence again during a same-ID retry. | upheld | Apply initial-input attribution to the retry check and cover false acknowledgment by later steering. |

### Round 10 — 2026-12-06

**Lanes:** Intent, Gemini / gemini-4-neon. Mechanics, GPT / gpt-6.2-sol. Cross-family: yes.

**Changed since the previous round:** Collin chose the structured Stop migration and clean hook exits for this thread. The scanner repair moves to a follow-up. Review the new Spec as a whole and use earlier hook findings to check which issues are already addressed.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

| Mechanics | Major | A structured Stop could erase an earlier prepared recovery while suppressing its own completion. | upheld | Preserve existing prepared recovery, guard and retry identity. Independent lost-reply relay redesign for the scanner remains follow-up work. |
| Mechanics | Major | Delayed Stop can revive an expired limit or allow a successor to suppress a report. | upheld | Use original observation and outcome. |
| Mechanics | Major | Pending local verification could get stuck behind an outbound failure or delay other panes. | upheld | Admit pending Stop independently and retire raw intake after durable save. |
| Mechanics | Major | A legacy hook can wait indefinitely for the local HTTP reply. | upheld | Bound its wait and spool for retry, with a clean-exit test. |
| Mechanics | Minor | Check provider turn ID versus the hub ordering field. | check-once-built | Check Once Built row 1. |

### Round 11 — 2026-12-06

**Lanes:** Intent, Gemini / gemini-4-neon. Mechanics, GPT / gpt-6.2-sol. Cross-family: yes.

**Changed since the previous round:** Durable pending intake independently of outbound relay, legacy hook timeout, original usage and report outcome, and preserving existing prepared scanner completions while introducing Stop.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

| Mechanics | Major | Timeout after machine acceptance could replay legacy state effects from the fallback spool. | upheld | S1 uses one direct-to-spool intake for both Codex transports, eliminating POST-after-acceptance ambiguity in the bridge. |
| Mechanics | Major | An expired older limit can remove a successor hold. | upheld | S2 fences hold removal and Continue to the original limit. |
| Mechanics | Major | A verified turn without text can publish another turn’s answer. | upheld | S2 carries explicit no-report evidence. |
| Mechanics | Minor | Outbound outage and a waiting Stop exercise separate gates. | upheld | Validation requires both cases. |

### Round 12 — 2026-12-06

**Lanes:** Intent, Gemini / gemini-4-neon. Mechanics, GPT / gpt-6.2-sol. Cross-family: yes.

**Changed since the previous round:** One private spool intake for both Codex transports, originating-limit ownership for cleanup, and explicit no-answer handling.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

| Mechanics | Major | Spool-only legacy local work could wait behind outbound hub failure. | upheld | Independent local intake covers both Codex transports. |
| Mechanics | Major | A delayed live limit can replace a successor hold. | upheld | Installing or replacing the session hold requires active ownership. |
| Mechanics | Major | A still-current limited turn first delivered after reset may never continue. | upheld | Queue one Continue ahead of waiting work even without a prior hold. |
| Mechanics | Major | A failed continuation can retain provisional text that would be mistaken for a successful report. | upheld | Verified terminal error controls failure handling and report eligibility. |

### Round 13 — 2026-12-06

**Lanes:** Intent, Gemini / gemini-4-neon. Mechanics, GPT / gpt-6.2-sol. Cross-family: yes.

**Changed since the previous round:** Exact installed-CLI proof, safe interactive handling of the unrelated hook review screen, both transports admitting local evidence during a hub outage, and explicit ownership for active holds, expired-limit continuation and terminal errors.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

| Mechanics | Major | Recovery can win after a failed continuation and publish success. | upheld | S2 shares the terminal outcome check and validates recovery first. |
| Mechanics | Major | Legacy spool preparation can lose usage evidence on restart before it replaces raw intake. | upheld | Use shared durable preparation and replay for both transports. |
| Mechanics | Major | An interrupted continuation can end with only a matching abort row. | upheld | Settle interruption without reporting provisional text. |
| Mechanics | Minor | Record the tested Esc action as behavior before readiness. | upheld | S1 specifies exact-overlay handling for launch and resume. |

### Round 14 — 2026-12-06

**Lanes:** Intent, Gemini / gemini-4-neon. Mechanics, GPT / gpt-6.2-sol. Cross-family: yes.

**Changed since the previous round:** Use consistent terminal outcome for Stop and existing scanner arbitration, settle matching interruptions, save legacy completion preparation durably, and handle the exact hook review overlay before readiness.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

| Mechanics | Major | A failure prepared by recovery can be rejected by the hub after the matching Stop is suppressed. | upheld | Permit verified recovered failure and limit events under the same generation rules. |
| Mechanics | Minor | Abort with an error could map to either interruption or failure. | upheld | Prioritize a terminal error and test both abort forms. |
| Mechanics | Minor | Prepared completion restart testing omitted a restart while Stop remains pending. | upheld | Test both restart points and require completion without a second hook. |

### Round 15 — 2026-12-06

**Lanes:** Intent, Gemini / gemini-4-neon. Mechanics, GPT / gpt-6.2-sol. Cross-family: yes.

**Changed since the previous round:** Recovery-first failure and limit settlement at the hub, terminal abort classification, and restart testing before and after final preparation.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

| Mechanics | Major | The recovered failure or limit can skip the next-send guard, and a matching abort can invalidate it. | upheld | Install and check the guard for every recovered outcome and recognize the matching abort boundary. |
| Mechanics | Major | Admitting an older report can close a newer turn’s failure card. | upheld | Require owning turn identity for card resolution. |

### Round 16 — 2026-12-06

**Lanes:** Intent, Gemini / gemini-4-neon. Mechanics, GPT / gpt-6.2-sol. Cross-family: yes.

**Changed since the previous round:** Keep structured Stop authoritative for failures and interruptions. Preserve existing successful recovery and defer recovery alone settling failure outcomes to the scanner follow-up by user choice.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

| Mechanics | Major | Recovery can claim an exhausted usage reading when the terminal row has no error. | upheld | Stop owns the structured pane’s limit regardless of error text. |
| Mechanics | Major | An abort can preserve a generation but lose the match required to settle its managed submission. | upheld | Preserve the verified provider-turn attribution as well as the generation. |
| Mechanics | Major | Separate Stop calls can pass per-intake deduplication and settle one turn twice. | upheld | Share durable pending and completed identity by original pane, rollout and turn. |
| Mechanics | Minor | The user guide omits the difference in failure recovery between structured and legacy panes. | upheld | Update the Threads guide and index. |

### Round 17 — 2026-12-06

**Lanes:** Intent, Gemini / gemini-4-neon. Mechanics, GPT / gpt-6.2-sol. Cross-family: yes.

**Changed since the previous round:** Cross-invocation Stop deduplication, preserving provider-turn attribution on scanner-first abort, and Stop ownership of limit evidence with or without error text.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

| Mechanics | Major | Mixed quota buckets can make Stop and recovery disagree about an ordinary usage limit. | upheld | Share existing ordinary-first selection within the originating turn. |
| Mechanics | Minor | Scanner-first interruption test could invent a new Stop after abort. | upheld | Delay processing the actual pre-interruption Stop. |
| Mechanics | Minor | Check continued Stop replay and same-account observation ordering. | check-once-built | Check Once Built row 2. |

### Round 18 — 2026-12-06

**Lanes:** Intent, Gemini / gemini-4-neon. Mechanics, GPT / gpt-6.2-sol. Cross-family: yes.

**Changed since the previous round:** Share ordinary quota selection, test scanner-first interruption with an earlier Stop, and check timestamp ordering after continued Stop replay once built.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

| Mechanics | Major | A generic terminal quota error can incorrectly map reserve exhaustion to an ordinary hold. | upheld | Require ordinary limit evidence for ordinary holds even when the error is generic. |
| Mechanics | Major | The same-ID retry can settle a structured terminal failure before Stop. | upheld | Preserve receipt acceptance and attribution and wait for Stop before releasing queued work. |
| Mechanics | Minor | A mixed quota fixture can hide last-row selection. | upheld | Place a healthy reserve or unclassified record after exhausted ordinary evidence. |

### Round 19 — 2026-12-06

**Lanes:** Intent, GPT / gpt-6.2-sol. Mechanics, GPT / gpt-6.2-sol. Cross-family: no.

**Changed since the previous round:** Collin narrowed this PR to the structured Stop path. Preserve legacy delivery. Check that terminal error handling distinguishes reserve exhaustion and that a same-ID retry can preserve acceptance without settling a structured non-success turn before Stop.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

| Mechanics | Major | A prepared Stop can race a retry response ahead of hub settlement. | upheld | Require application at the hub before queued effects and exercise paused relay. |
| Mechanics | Major | A quota error with no usable snapshot can synthesize a hold. | upheld | Require verified ordinary exhaustion for every generic quota error. |
| Mechanics | Minor | A lost-reply fixture could exercise cached acceptance alone. | upheld | Start with a persisted unaccepted receipt and prove it recovers without repaste. |
| Intent | Major | A genuine ordinary quota-limited turn can end without a Stop. | upheld | Preserve the existing ordinary-limit scanner settlement for structured panes. |
| Intent | Major | Verified Stop could omit the model and effort evidence needed for downgrade recovery. | upheld | Carry originating model and effort through existing reassessment. |
| Intent | Major | A generic quota error can lack evidence of its bucket. | upheld | Share the mechanics fix and test for that outcome. |

### Round 20 — 2026-12-06

**Lanes:** Intent, GPT / gpt-6.2-sol. Mechanics, GPT / gpt-6.2-sol. Cross-family: no.

**Changed since the previous round:** Keep baseline ordinary-limit recovery on structured panes, carry the originating model and effort through Stop, and test generic quota errors and retries before hub Stop application.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

| Mechanics | Major | Lost submit reply can let an ordinary limit bypass completion ownership. | upheld | Apply the receipt fence to ordinary limit recovery and test it without Stop. |
| Mechanics | Major | Downgrade handler could infer quota effects from no ordinary evidence. | upheld | Reassess model evidence without manufacturing a source hold or switch. |
| Mechanics | Major | Scanner-first recovery can suppress the only model and effort evidence. | upheld | Either winning path carries original downgrade evidence. Recovered events retain their no-switch behavior. |
| Mechanics | Major | The bucketless compatibility case needs a rule distinct from generic error handling. | upheld | Preserve explicitly reached bucketless evidence when there is no contrary bucket evidence. |
| Intent | Major | Same-ID retry can settle an ordinary limit early. | upheld | Same receipt fence as the mechanics finding. |
| Intent | Major | Protected-lead recovery can create an unsupported ordinary hold. | upheld | Same verified quota requirement as the mechanics finding. |
| Intent | Major | Scanner-first success can drop downgrade evidence. | upheld | Carry verified evidence through either winning completion. |
| Intent | Major | An old downgrade Stop can start recovery for a successor in the same pane. | upheld | Gate downgrade state changes on originating-turn ownership before reassessment. |

### Round 21 — 2026-12-06

**Lanes:** Intent, GPT / gpt-6.2-sol. Mechanics, GPT / gpt-6.2-sol. Cross-family: no.

**Changed since the previous round:** Receipt acceptance stays independent of ordinary limit settlement, explicitly reached bucketless readings retain legacy limit recovery, and both winning paths carry verified downgrade evidence with active-owner and quota guards.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

| Intent | Major | A retry can empty the queue before an ordinary limit settles. | upheld | Keep the exact retried generation eligible for the existing limit recovery. |
| Intent | Major | Downgrade reassessment could block a recovered limit’s reset. | upheld | The recovered limit owns reset and guarded Continue, with no competing downgrade hold or switch. |
| Intent | Major | An unfamiliar named quota bucket could be treated as bucketless. | upheld | Allow only genuinely bucketless evidence with no named buckets in that turn. |
| Mechanics | Major | Recovered limit plus downgrade evidence needs one owner for reset. | upheld | Same reset handling and combined test as the intent finding. |
| Mechanics | Major | A named reserve reading can conflict with the bucketless fallback. | upheld | Same bucket rule and mixed-bucket validation as the intent finding. |
| Mechanics | Minor | Existing hub switch tests should cover legacy regression. | upheld | Add app-switch.test.js to validation. |

### Round 22 — 2026-12-06

**Lanes:** Intent, GPT / gpt-6.2-sol. Mechanics, GPT / gpt-6.2-sol. Cross-family: no.

**Changed since the previous round:** Preserve recovery for a retry that empties its queue, define genuinely bucketless quota evidence and let an existing scanner-won usage limit own reset and guarded Continue. Add the legacy switch regression suite.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

| Intent | Major | The queue can empty on retry while the turn is still running. | upheld | Keep that exact generation eligible regardless of whether terminal quota evidence is visible yet. |
| Mechanics | Major | An ordinary window at 100% may have no reached marker. | upheld | Both paths share a verified exhaustion predicate and test the markerless case. |
| Mechanics | Major | The shared usage store could use unfamiliar meter evidence for placement. | upheld | Forward only ordinary and compatible bucketless evidence for ordinary placement. |

### Round 23 — 2026-12-06

**Lanes:** Intent, GPT / gpt-6.2-sol. Mechanics, GPT / gpt-6.2-sol. Cross-family: no.

**Changed since the previous round:** Keep a retried generation eligible while still running, share the ordinary exhaustion predicate, and restrict shared placement evidence to ordinary quota and its supported compatibility case.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

| Intent | Major | A confirmed successful report can be suppressed when the turn uses the last quota. | upheld | Separate report success from holds on later work. |
| Intent | Major | An earlier non-exhausted reset can release a true exhausted hold. | upheld | Use the latest reset among the windows proving exhaustion. |
| Intent | Major | Workspace billing and spend markers can be misread as ordinary exhaustion. | upheld | Recognize only the exact account-level marker for that purpose. |
| Mechanics | Major | Staggered quota resets need the exact exhausted windows. | upheld | Same expiry selection and fixture as the intent finding. |
| Mechanics | Major | A workspace marker can appear on a Codex bucket with ordinary windows left. | upheld | Same exact marker rule and a fixture with both ordinary windows below 100%. |

### Round 24 — 2026-12-06

**Lanes:** Intent, GPT / gpt-6.2-sol. Mechanics, GPT / gpt-6.2-sol. Cross-family: no.

**Changed since the previous round:** Separate successful report pickup from later-work holds, recognize the exact account-level quota marker, and compute expiry from the exhausted windows.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

| Intent | Major | A report that already succeeded could trigger Continue at reset. | upheld | Only interrupted work gets automatic resumption. |
| Intent | Minor | Verify expiry when both windows are exhausted. | check-once-built | Check Once Built row 3. |
| Intent | Minor | Verify the separate protected submission lookup while relay is paused. | check-once-built | Check Once Built row 4. |
| Mechanics | Major | A successful turn could enqueue an unrequested reset or switch prompt. | upheld | Release the existing queue in order and reserve automatic resumption for interrupted work. |
| Mechanics | Minor | Verify transport of an exact reached marker on a windowless snapshot. | check-once-built | Check Once Built row 5. |

### Round 25 — 2026-12-07

**Lanes:** Intent, GPT / gpt-6.2-sol. Mechanics, GPT / gpt-6.2-sol. Cross-family: no.

**Changed since the previous round:** Release the existing queue without a resume prompt after a successful turn. Resume only interrupted work. Added build checks for staggered exhausted windows, protected receipt lookup and windowless reached evidence.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

| Intent | Minor | Check successful quota hold and queue order across hub restart. | check-once-built | Check Once Built row 6. |
| Intent | Minor | Check recovery-first successful report pickup after a later answer is present. | check-once-built | Check Once Built row 7. |

| Mechanics | Minor | Exercise both reset processing paths after a hub restart. | check-once-built | Included in Check Once Built row 6. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|
| T1 | S1 launch-scoped trust, clean Stop bridge, and installed interactive CLI proof (tricky) | Codex launch and hook registration, shared hook entrypoint, manifest, bridge and launch tests | Standard / gpt-6.1-terra (xhigh retry) | wc-40d1cab81cf2-worker-11 | Hook and launch suites, installed CLI loopback fixture | done |
| T2 | S2 Codex identity, rollout evidence, terminal outcome and quota rules (tricky) | Codex rollout verifier and tests, machine connector verification exports and contract | Standard / gpt-6.1-terra (high retry) | wc-40d1cab81cf2-worker-6 | Structured rollout tests and connector contract | done |
| T3 | S2 hub ownership, validation, reports, ordinary quota, and reset behavior (tricky) | Viewer app completion and protected lead recovery, hub tests | Standard / gpt-6.1-terra (xhigh retry) | wc-40d1cab81cf2-worker-10 | Hub recovery, switch, thread index and structured Stop tests | done |
| T4 | S3 contract documentation and final integration checks | Connector, machine, hub and user documentation | Sub-lead / gpt-6.2-sol | wc-40d1cab81cf2-sub-lead | Registry export check, guide source references and integrated acceptance | done |
| T5 | S2 private Stop intake, per-turn preparation, recovery relay and pane provenance (tricky) | Sub-lead implements machine integration, worker owns service tests | Sub-lead / gpt-6.2-sol and Standard / gpt-6.1-terra (high retry) | wc-40d1cab81cf2-worker-9 | Structured intake, restart and receipt tests | done |
| T6 | S2 scanner and receipt compatibility for structured panes (tricky) | Managed-turn scanner and recovery helpers and scanner tests | Standard / gpt-6.1-terra | wc-40d1cab81cf2-worker-8 | Codex managed-turn recovery tests | done |
| T7 | Verification 1 receipt replay, independent switch expiry and startup guard | Hub lifecycle, receipt and queue tests | Sub-lead / gpt-6.2-sol | wc-40d1cab81cf2-sub-lead | Focused machine and hub regressions | done |
| T8 | Verification 2 pending binding, receipt acknowledgement and API documentation | Machine spool, Codex verifier and status API | Sub-lead / gpt-6.2-sol | wc-40d1cab81cf2-sub-lead | Two verifier reproductions and 59 machine tests | done |
| T9 | Verification 3 launch regression coverage | Codex project MCP fixture | Sub-lead / gpt-6.2-sol | wc-40d1cab81cf2-sub-lead | Project-tools, launch and connector contract tests | done |
| T10 | Verification 4 legacy completion card settlement | Restore legacy stale turn card closure inside the existing structured ownership gate | Sub-lead / gpt-6.2-sol | wc-40d1cab81cf2-sub-lead | Hub and structured Stop tests, 185 passed | done |
| T11 | Verification 4 project key fixture version probe | Machine project keys fixture | Sub-lead / gpt-6.2-sol | wc-40d1cab81cf2-sub-lead | Project keys, MCP and structured launch tests, 35 passed | done |

## Log

- 2026-12-07. Ready check: hearth’s machine and viewer services are active and started together from the canonical checkout. Session listing reached both services. Codex 0.172.0 is installed and its preflight passed for this account. The app rechecks readiness on Start building.

- 2026-12-07. Merged main at acd6f30b1. The durable lead message delivery branch is not on this base. Main’s new queue index must include the exact structured retry generation when it empties the queue.
- 2026-12-07. T1, T2 and T3 first attempts reported incomplete. T1 produced passing installed launch and resume smoke proof with remaining policy and integration checks. T2 removed its out-of-scope scanner-matching change and had no in-scope code. T3 left partial hub fences. No first-attempt branch was accepted. Split T2 into rollout evidence, machine persistence, and scanner compatibility, and rewrote the retries around explicit boundaries.
- 2026-12-07. T5 initial attempt reported only launch metadata. Sub-lead took machine integration and assigned the restart and receipt fixtures to a fresh worker.
- 2026-12-07. T6 foundations integrated after 35 targeted tests passed (band: self). Full evidence and replay cases will be checked across the integrated machine before T6 is marked done.
- 2026-12-07. Choice: T6, scanner verification uses a private cursor in the enrolled scan and defers when the structured interface is unavailable. The lane used stubbed verifier/preparer arbitration plus a service-backed abort and duplicate test.
- 2026-12-07. T2, T5 and T6 machine checks accepted (band: self). The integrated evidence, scanner, receipt and restart suites passed 58 tests. Both winning paths exercise a successful turn and an ordinary limit using real rollout records. An installed real-service startup check found that Codex renders its composer under the initial splash before the signed hook review overlay is visible, which the T1 retry must address.
- 2026-12-07. Choice: T2, verification reads rollout chunks of 256 KiB, caps an individual row at 4 MiB, and binds transcript evidence to the original account and pane. The integrated selector uses the rollout reading time when present, with admission time as fallback. A completed empty turn with window-only evidence holds the queue without a resume prompt. Discovery uses repeatable bounded passes.
- 2026-12-07. Choice: T5, keep pending and prepared events on the private session record. Stage durable completions into the existing event spool and expose non-success receipt settlement only after relay application. Preserve the same preparation when the scanner wins.
- 2026-12-07. T1 and T3 second attempts were incomplete. The T1 retry owns policy and installed startup validation. The T3 retry owns protected reassessment and verified successful reporting at quota. Both moved to GPT Standard xhigh after their high-effort attempts.
- 2026-12-07. T1 accepted (band: self). Independently repeated the required 204-test lane and installed shared-account fixture. Integrated the real-service splash readiness correction and verified normal interactive start, continuation and account-switch resume on Codex 0.172.0.
- 2026-12-07. Choice: T1, read effective launch policy through Codex and fail closed when policy is unavailable. Use the same project-trust context for discovery and launch. Confirm the loaded composer before typing initial input.
- 2026-12-07. T3 accepted (band: self). Independently repeated 55 lane checks and ran 64 integrated hub tests. Integrated relay-first recovered guard parity, live interrupted-limit guard, expired/switch release and stale-pane report handling.
- 2026-12-07. Choice: T3, persist owner-matched model and effort comparison independently of quota. Continue to use the original account quota timestamp and the recovered-limit reset path.
- 2026-12-07. T4 accepted. Updated API and guide contracts and remapped affected citations. Installed CLI and isolated machine/hub integration and all seven build checks are documented in COMPLETION.md.
- 2026-12-07. Verification 1 found five gaps on 52d3f8ed. The sub-lead also reproduced late first binding losing immutable pane identity. All six are addressed by REMEDIATION-1.md. The same-family worker entered the queue until 20:00 UTC. The GPT sub-lead implemented the hub fixes and rechecked receipt replay, independent switch expiry and guarded startup resume.
- 2026-12-07. Verification 2 passed 327 prescribed and focused tests and reproduced new pending-binding and receipt-acknowledgement races. The sub-lead fixed both and the route descriptions. Both verifier reproducers and the 59 targeted machine tests passed. No accepted risks were added.
- 2026-12-07. Verification 3 passed both ownership fixes and found nine project-tools assertions expecting unconditional legacy notify. The sub-lead updated only fixtures and verified explicit approved legacy and structured argv order. The focused suite passed 32 tests.

- 2026-12-07. Verification 4 independently passed S1–S3 and all seven Check Once Built rows. Its full run found a stale legacy failure-card regression, a version probe counted as an interactive launch by a machine fixture, and a Chromium all-diagram timeout that passed on the target and comparison in isolation. Fixed the first two and recorded full-run retry commands in REMEDIATION-4.md.
