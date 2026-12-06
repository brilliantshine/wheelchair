---
slug: keep-lead-model
status: ready-for-review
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

## Spec

1. **Detect the downgrade on the completed Codex turn.** Extend the Codex connector's existing incremental rollout scan at `agent-turn-complete` to identify the completed turn's model from its trusted `turn_context` record. Accept the Codex reserve slug `gpt-reserve` and Luna-family model names, including versioned slugs, when the hub's saved assignment is a known non-Luna model. Apply recovery to GPT sessions playing the lead role, including project leads and the personal assistant. Preserve their existing session and thread admission gates. Use the matching Codex thread and turn identity when present, with the existing rollout offset and delivered event id guarding against old, duplicate, unrelated, or partial records. Keep the model in the hub's session record as the assigned model. Carry the effective model as optional evidence from the Codex connector to the machine event and the hub; old events and missing evidence use the existing behavior.
2. **Hold messages before recovery.** Persist the downgrade hold before accepting another queued turn. A delayed completion can establish the hold without marking a newer turn ended. If Wheelchair already accepted a newer submission, let that turn finish before requesting respawn. Apply the existing turn-sequence and busy state to this decision and require an idle pane when the machine accepts a protected recovery request. A busy response leaves the hold pending. Preserve unsent messages in order and suppress auto-compaction while held.
3. **Use the ordinary account limit.** Distinguish the Codex regular usage bucket from reserve using the rollout rate-limit ID and name before selecting the latest reading. The fallback may include `base_model_inference` / `gpt-reserve` readings. Those readings cannot overwrite ordinary account data, clear the downgrade hold, or set a reset time for it. Preserve compatible ordinary readings when older Codex emits no bucket ID. Use a valid ordinary limit already recorded for the account, then its latest ordinary reset evidence and the existing reset calculation, including the fallback wait when no reliable reset is available. Mark the source temporarily limited for the existing same-provider account ranking and preflight.
4. **Restore the saved model and reasoning setting.** Start on the eligible alternate GPT account when one has room. If none is eligible, keep the queue held until the ordinary reset timer expires, then use the switch operation to relaunch the same Codex conversation on its current account. Send the hub's saved effort with the saved model. Codex's resume argv must use both explicitly. The parameter is optional for older callers. A legacy session without saved effort retains the machine's saved effort if available.
5. **Make protected recovery durable.** Under the thread lock, persist the protected request with its unique switch ID, original and destination accounts, pinned launch data, and retry time before dispatch. The periodic retry loop must replay that request with the same ID after a hub restart or ambiguous response. The machine should treat the same ID as one operation and report its running, done, or failed state. An accepted running response keeps the hold in place. Reconcile done using the machine's terminal ready outcome for that ID, whether delivered as the event or returned by replay. Apply that outcome once under the thread lock, record only actual account changes in account history, and queue one continuation with wording that matches the handoff or same-account relaunch. Failed recovery restores the request's recorded source account, independent of older history, and preserves the hold for any still-live downgraded session. Use a bounded backoff between dispatch attempts. A refused or failed launch surfaces through existing switch or stopped-session reporting and waits for an eligible retry. A dead lead follows existing stopped-session recovery. Keep these replay changes scoped to protected GPT lead recovery.
6. **Verify observable recovery.** Extend `machine/test/service.test.js` to cover completed rollout detection and ordinary-versus-reserve readings. Extend `machine/test/switch-http.test.js` to cover explicit model and effort on resume, older request bodies, the idle guard, and same-ID outcome replay. Extend `viewer/test/app-switch.test.js` to cover a second account, the ordinary reset timer, a newer turn already accepted, matching readiness, restart after an ambiguous response, and failure after an earlier successful account switch. Verify compatibility for ordinary non-Luna cases and exercise the existing assistant and project lead switch fixtures. Check resume precedence against a saved Luna rollout with an isolated Codex home and local fixture or equivalent upstream-test evidence. Update the usage-limit answer and index in `docs/guide/`.
   - `node --test viewer/test/app-switch.test.js`
   - `node --test machine/test/service.test.js machine/test/switch.test.js machine/test/switch-http.test.js`
   - `node --test viewer/test/assistant.test.js viewer/test/project-lead.test.js machine/test/assistant.test.js machine/test/project-lead.test.js`

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| Codex can run a Luna turn before Wheelchair receives the turn-complete evidence. | Collin chose recovery on supported Codex releases so the fix can ship now. | user |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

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

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

## Log

### Codex behavior checked during planning

Codex CLI 0.174.0 can [replace the model and effort in the same process](https://github.com/openai/codex/blob/rust-v0.174.0/codex-rs/tui/src/app/backend_banner_fallback.rs#L46-L112). Codex 0.172.0 [keeps explicit model and reasoning overrides when merging persisted resume metadata](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/app-server/src/request_processors/thread_processor.rs#L306-L337). A regression check will cover Wheelchair's launch arguments and a resumed conversation with a saved Luna model.

The [upstream opt-out request](https://github.com/openai/codex/issues/41277) remains relevant if Codex adds this control.
