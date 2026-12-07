---
slug: codex-stop-hook-recovery
status: ready-for-review
created: 2026-12-06
---

# Fix missing Codex turn endings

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

## Spec

### S1. Use Codex’s structured Stop hook

For managed interactive Codex starts and account-switch resumes, use one Wheelchair structured `Stop` hook where supported, including the installed `codex-cli 0.172.0`. Treat support as the ability of the actual launch binary to discover and run Wheelchair’s exact hook under the existing policy. Configure it using the supported hooks schema and per-hook trust. The release source supports `hooks.state` in session overrides. Register the Wheelchair declaration and exact trust through launch-scoped overrides for the originating pane. Preserve user and account files, other hooks and their trust, project trust and administrator policy. Use legacy launch on older CLIs that lack structured support only when the effective policy permits Wheelchair’s notification command. Where administrator policy excludes that command, launch without a Wheelchair hook and keep ordinary eligible rollout recovery available for already-bound sessions. Keep Wheelchair’s structured and legacy launch choices mutually exclusive. Preserve account and launch behavior across fresh sessions, resume and service upgrade. [Codex hooks](https://developers.openai.com/codex/hooks), [0.172.0 hook discovery](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/hooks/src/engine/discovery.rs), [0.172.0 hook state](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/hooks/src/config_rules.rs).

Keep the existing legacy last-argument transport for already-running sessions and the fallback. Accept structured Stop JSON on stdin via a distinct, explicit invocation that never causes a legacy invocation to read stdin. Preserve the existing hook path and Bash 3.2 compatibility. For either Codex transport, exit 0 on normal return and on bridge, parsing, send or spool errors. Keep the structured hook response neutral and the execution bounded. Write structured Stop intake to the existing private spool before any network wait. Let the service drain it, so a stalled local POST cannot hold the Stop command open or lose the only evidence. Preserve legacy delivery and sanitized diagnostics for failures. Leave other connectors’ transports and results intact. Update the connector contract, registry and routers if their documented ownership or fields change.

Normalize structured Stop evidence using the Codex session and turn IDs. Use the standard account rollout binding and validate any claimed path against that binding before reading it. A fresh session must bind and forward its first completed role turn even though Stop has no input-messages field. Verify the startup message from the corresponding account rollout when binding, preserving the existing protection against adopting another session’s rollout. An absent path or nullable final message can still describe a finished turn. Do not treat Stop invocation alone as terminal when another supported Stop hook continues the turn. Persist a Stop observation that arrives before matching terminal evidence as pending, separate from ignored or delivered events. Recheck it in bounded passes after the hook returns and after service restart, including for the first role turn without a managed generation. Keep it until proven terminal or invalidated by existing pane, account, rollout or turn ownership checks. Preserve the pending observation before acknowledging or deleting its source. Process matching terminal evidence through the ordinary end path for managed and other interactive Codex sessions. Use the verified final answer from that completed turn for report pickup, including when earlier Stop observations for the same turn carried provisional answers. Keep hook payloads, user text and tokens out of diagnostics.

### S2. Read the outstanding rollout without requiring a queued message

Run the existing hub recovery path for an eligible live, ready lead with a valid active managed generation and `turn_ended: false` even with an empty queue. Keep existing hold, ownership and frozen-thread checks, machine input serialization, bounded read and idle-grace rules. Delivery still depends on the normal queue rules. Preserve the managed generation through polling and accept a recovered completion only for the matching active turn. The hub’s existing completion path clears the spinner.

In the bound scan after the submission’s byte boundary, use exact normalized text evidence from the Codex `response_item` user message in the reported sequence, alongside existing `item_completed` UserMessage evidence. Cover the equivalent `event_msg:user_message` form where it can identify the same submission. A record without a turn ID can match only the single active candidate established by `task_started` in the bounded scan. Ignore environment/instruction records, assistant and tool rows, and evidence outside the candidate. Process multiple representations of the same input idempotently. Preserve wrong-text, wrong-turn, abort, superseding-turn, replaced-rollout and ambiguous-sequence protections. Require matching `task_complete` and the existing idle evidence for rollout recovery. Keep bounded incremental progress for partial lines. Give the updated scanner a persisted revision. For an unfinished old scan that may have skipped the newly recognized user evidence, restart its parser cursor and derived matches once at the original byte boundary. Preserve the generation, file identity and submission digest. Promote existing durable prepared completions to relay on startup under their saved delivery IDs before accepting hooks or rescanning. Use one durable completion preparation for verified Stop and recovered rollout events. Save the outbound payload, relay intent and applicable receipt, usage cursor, sequence, guard and suppression changes in the same commit of machine state. A replay of raw Stop evidence must reuse the saved result before it can be acknowledged or discarded. The existing machine-to-hub event relay drains that saved intent across restart without consulting the active scan. Relay and recovery response carry the same delivery ID, generation and recovered origin. Both paths use the same hub handler and apply the same recovery guard and limit rules regardless of which arrives first. The relay retries until the hub acknowledges a durable result or duplicate, including after a successor replaces the active generation. Acknowledging relay can retire the pending payload. Retain the recovered generation and delivery ID as guarded-submit evidence until the guard is consumed or superseded, so a later message still checks the pane before sending. The hub applies active state and queue effects only when the saved completion still owns them.

### S3. Settle each originating turn once

Retain turn, session and rollout evidence through existing completion preparation. Attach a receipt only when its verified provider turn matches the completion, before deciding whether it owns active session state. Exercise both races between genuine and recovered completion, including a delayed duplicate after a newer turn starts. Apply completion, usage and report pickup once to the originating turn. Bound usage and report reads to that turn’s verified rollout window, including when the hook text is absent and a later turn has already written output. Keep the saved usage cursor monotonic. Compute limit expiry using the original observation time, then check expiry against delivery time. Apply account-wide limits in observation-time order so a late event cannot start a new hold or replace a newer observation from another pane sharing the account. Decide report eligibility from the originating turn’s outcome, independent of a successor’s current hold. An older completion can record its own result and usage reading, but only the active owner can change session holds, clear the managed generation, start account switching, or release queued delivery. On the machine, only a completion for the currently active turn can clear its working state or advance the evidence used to confirm submission acceptance. A delayed older Stop cannot invalidate a successor’s active scan or guarded submit. An older completion still has a stable delivery identity and can settle its own receipt and report. Reconcile the fix with Durable lead message delivery if its T4 and T8 changes are present on the base before push. Preserve receipt-owned drafts, same-turn Send now, retained-turn recovery with an empty queue, and existing receipt and usage holds in that version.

### S4. Update the Threads guide

Update the Codex recovery entry in `docs/guide/threads.md` and its link in `docs/guide/README.md`. Describe when a finished lead turn clears the spinner with or without queued work. Distinguish the startup Stop path from rollout recovery for enrolled turns, and update affected `Source:` references in the guide. Update the managed-turn contract in `viewer/app/API.md` and its matching machine route documentation to cover empty-queue recovery, relay and recovered origin. Update the Codex hook section in `machine/API.md` for spool-first Stop, deferred terminal verification and the bounded usage read.

### Validation

- S1: Run `node --test machine/test/char-hook.test.js machine/test/char-hook-suppression.test.js machine/test/hook-timing-lookup.test.js machine/test/service.test.js machine/test/adapters-loaded.test.js machine/test/connectors-contract.test.js machine/test/name-guard.test.js` and `node connectors/export.js --check`. Add coverage for supported fresh and resumed launch, old CLI fallback, launch under managed-hooks-only policy, exact hook trust with an unrelated untrusted hook, two concurrent panes sharing an account, a neutral zero exit when forwarding fails, a stalled local POST with durable Stop intake, replay after a crash between verified Stop preparation and outbound delivery, unchanged legacy delivery, and first-turn binding after continuation with changed final answer, deferred completion and machine restart. Reject an unrelated rollout when binding from a fresh pane’s first Stop. Prove the exact registration and trust on Codex 0.172.0 in an isolated home with an isolated or mocked model endpoint and harmless payloads. Record what the actual CLI did. Keep this check off real account homes and the live service.
- S2 and S3: Run `node --test machine/test/codex-missed-turn-end.test.js machine/test/codex-lead-recovery.test.js viewer/test/app-codex-missed-turn-end.test.js`. Reproduce the reported start → response-item user → completion with the scan initially at the boundary, no legacy hook, no user_message event and no queued message. Assert that the scan advances and the normal thread state settles once. Repeat from a persisted old scan already past the skipped user record. Replay a prepared completion after a lost reply and a restart at the save-to-relay boundary, including when a newer genuine hook has reached the hub. Repeat with a durable completion saved before the upgrade. Exercise both arrival orders. For relay-first, place the draft after preparation and before delivery to the hub. Verify it is preserved, recovery does not initiate a switch, and the queued message is sent when the composer clears. Deliver an older Stop while a newer submit is awaiting acceptance and verify it cannot settle that submission or invalidate the successor scan or submit guard. After relay acknowledgment with an empty queue, send the next ordinary message and verify the guarded submit succeeds. Cover delayed first delivery with a limit reading after a newer turn writes usage and a report, late duplicate completion, an older completion when a successor terminal row exists and its receipt is still active, two panes sharing an account with time-ordered limit readings, a completion arriving after the original usage reset, and a successful report arriving while its successor is held for usage. Check the changed-row negatives and compatibility cases above. If Durable lead message delivery lands, also rerun its applicable receipt and retained-turn tests from the merged base.
- S4: Check the guide index link and reconcile source references against the built code.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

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

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

## Log
