---
slug: codex-stop-hook-recovery
status: ready-for-review
created: 2026-12-06
---

# Fix the stalled Codex rollout scanner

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

## Spec

### S1. Run recovery even when the queue is empty

For an eligible regular Codex lead that is live and ready, has an active managed generation and has `turn_ended: false`, let the existing hub recovery tick call the machine with an empty queue. Keep its existing hold and frozen-thread checks, ownership checks and active-generation validation. Deliver queued work through the normal queue path. Keep the machine’s input serialization, bounded scans and idle grace. Persist scan and completion changes, and skip registry writes on an idle poll that changed neither. The existing completion path clears the spinner, preserves the recovered generation and delivery ID as the next-submit guard, and applies existing recovered limit behavior. A later ordinary message must still pass the guard after recovery has cleared the spinner and the queue stayed empty in the meantime.

### S2. Match the user record in the reported rollout

Match exact normalized submitted text from a Codex `response_item` user message, alongside existing `item_completed` UserMessage evidence and equivalent `event_msg:user_message` evidence when it can establish the same input. Bind rows without a turn ID only to the single active candidate established by `task_started` after the recorded byte boundary. Exclude environment and instruction records and assistant or tool rows. For a candidate started after the boundary, the first complete eligible user-message row in rollout order fixes the input verdict. Match its normalized text exactly against the managed submission. A mismatch stays unmatched even if a later row repeats the submitted text. An exact first match stays matched when later rows repeat it or add steering text. Apply the same saved verdict in recovery and genuine-hook correlation, regardless of read boundaries. Use that initial-input attribution for all ordinary managed receipt checks, including hook-based settlement, receipt lookup and the same-ID submit retry before paste. Attach a receipt to a legacy hook only when its verified provider turn equals the hook’s provider turn. An older or unverified hook cannot invalidate, end or otherwise mutate a successor’s active scan or guard. Independent bound rollout evidence may still establish supersession under the existing rules. Preserve the existing behavior for explicit mid-turn submissions. Preserve wrong-text, wrong-turn, abort, superseding-turn, replaced-file and ambiguous-sequence protections. Require matching `task_complete` and existing idle evidence before recovery. Keep reads incremental and bounded, including partial-line handling.

Persist a scanner revision. For an unfinished old scan whose cursor may have skipped the newly recognized row, replay the parser once from the recorded boundary, retaining the generation, rollout identity and digest. Preserve prepared completions and genuine-end state. The added user-row forms must work for existing genuine-hook correlation as well as recovery. Keep existing completion identities, suppression, usage and receipt semantics. A genuine and recovered end for the same turn must still settle once and cannot clear a newer turn. Reconcile applicable Durable lead message delivery changes if they land on the base, including owned drafts and retained-turn recovery.

### S3. Update the documented recovery conditions

Update the Codex recovery entry and index link in `docs/guide/threads.md` and `docs/guide/README.md`, update affected guide source references and correct the managed-turn eligibility in `viewer/app/API.md` and describe the accepted input rows and their ownership checks in `machine/API.md`. Explain that eligible enrolled turns in an already-bound session recover even if the queue is empty, including old scans that replay on upgrade. Keep the distinction for turns that never enrolled.

### Validation

- Run `node --test machine/test/codex-missed-turn-end.test.js machine/test/codex-lead-recovery.test.js machine/test/name-guard.test.js viewer/test/app-codex-missed-turn-end.test.js`. Reproduce the reported start → response-item user → completion with scan offset initially at the starting boundary, an empty queue, no hook and no `user_message` event. Check scan progress, one completion, spinner state and a later guarded ordinary send. Repeat with an old persisted cursor already past the skipped user row. Cover genuine-first and recovered-first completion, a delayed duplicate after a newer turn starts, duplicate representations in either order, an initial mismatch followed by a matching steer, an initial match followed by different steering, and existing hold and limit behavior. Put the later row across a read boundary and verify the same verdict in recovery, genuine-hook correlation and managed receipt lookup. Cover genuine receipt delivery with a successor already enrolled and its terminal row present, and an older hook arriving before successor recovery. Verify neither can settle or invalidate the successor. Retry the same original submit ID after a matching steer and verify that the steer cannot acknowledge it. Preserve intentional mid-turn receipt behavior. Only gate the existing case 3 recovery test after its queued report is staged, so empty-queue polls cannot deadlock the fixture. Run applicable receipt and retained-turn tests from Durable lead message delivery if those changes are on the base.
- Verify the guide link and affected source references, and match the API documentation to the updated tests and code.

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

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

## Log
