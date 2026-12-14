---
slug: agent-messages-stuck
status: ready-for-review
created: 2026-12-13
---

# Get agent messages past Enter

**Idea:** [IDEA.md](IDEA.md). The delivery paths and their evidence limits are in [MAP.md](MAP.md).

## Open Questions

None.

## Watch List

Empty.

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Use Thorough mode. | Cover the affected send paths and their retry and recovery cases in one fix. | user |
| 2 | Confirm the scope in IDEA.md. | Investigate the symptom across agent types and fix the send paths that reproduce it. | user |
| 3 | Build on the Codex wrapping fix merged in #384. | Preserve the fresh-paste match and lower warning-row handling already on main. Test the remaining cases against that baseline. | adopted |
| 4 | Classify incidents by connector and submission path as well as agent role. | Roles share the same terminal checks. Local alert metadata confirms several roles but only one provider family, and the linked records do not establish why each Enter was blocked. | defaulted |
| 5 | Keep the existing evidence and retry rules. | A terminal rendering problem can be fixed at the connector without making it easier to submit a stale or unrelated draft. | defaulted |

## Spec

### S1. Reproduce and classify the missed submissions

- Use a base containing the #384 merge at `125331f96`. The map predates this merge. Use that patch as regression coverage for Codex messages wrapping above a warning, including the restriction to fresh paste.
- The local hub's last three days of retained alert cards contained 16 watched-delivery alerts for GPT sessions, across six designers, three workers and seven sub-leads. Five retained linked attempts were blocked. The joined records available at planning time lacked the machine-side reason and Enter intent. Counts describe this local sample, with no estimate of incident rate or evidence that another provider failed.
- Exercise the normal watched send route with synthetic traffic through the Codex, Claude, Antigravity and Kimi connector observations. Include short single-line, wrapped single-line, multiline containing authored whitespace, and the connector's collapsed-paste or truncation display where applicable. Use screen samples tied to the relevant provider layout, from existing faithful fixtures or isolated sessions with synthetic text. Include both a short and a narrow pane where wrapping is in question.
- For each tested provider and path, record in the implementation report the baseline revision, rendered shape, whether paste and Enter were actually emitted, resulting attempt state, and whether the provider starts on the text or exposes matching transcript proof. Mark unclear cases as such. For a real incident, use only available read-only metadata such as role, provider, revision, attempt state, whether Enter was intended and whether a start could be confirmed. Record unavailable incident details as unknown. Keep raw user messages, pane captures of active agents and private identifiers out of repository artifacts.
- The watched path is the confirmed source of the alert. Check lead receipts, unsupported legacy submits and startup separately against existing fixtures or specific incident evidence. Exercise a focused reproducer for those paths if evidence points to them. Leave their behavior alone when no failure is reproduced. Never use a live working agent to trigger a test.

### S2. Finish verified fresh pastes

- For each reproduced draft-read failure, make the owning connector distinguish the focused composer from its surrounding status and warning rows. A connector can return an additional fresh-paste match only when a rendered layout supports that interpretation and the alternative matches the original payload under the existing comparison. Preserve authored newlines and whitespace. For example, handling a layout's soft-wrap indent can verify a single-line payload, but flattening arbitrary displayed lines cannot verify a multiline payload. Preserve the exact comparison used for retained drafts. Keep typed text out of diagnostics.
- Use this evidence through the ordinary message-start route. The machine must still see a positively empty and focused composer before paste, and recheck focus, session, pane and gates immediately before Enter under the existing input ownership and durable intent rules. The current paste's connector-specific rendering evidence is valid only during the invocation that pasted the payload into that verified empty composer. A retained draft, partial view, ambiguous layout, stale pane, prompt or terminal takeover cannot authorize Enter through that alternative.
- Verify one paste and one Enter for each reproduced clear-screen failure, the same submitted payload, and one confirmed history row once provider evidence arrives. Include negative fixtures for similar-looking input on a prompt, unrelated text, a retained draft that only looks equal after unwrapping, an incomplete draft, and a pane or ownership change after paste. Assert no Enter for an unsafe or ambiguous view. Preserve the existing bounded retry behavior and exact-match requirement for a retained editable draft. Where evidence is unavailable, keep the message with the existing alert and queue hold.
- If the baseline already passes a case, retain that coverage and report it as already fixed. Connector code changes require a failing reproducer against the #384 baseline or an evidence-backed, independently testable defect identified during review. No production behavior should be broadened merely to make unchecked providers share a code path.

### S3. Reconcile real delivery once

- Preserve same-attempt and same-chain replay behavior across delays, service restarts and the user's manual Enter. For a confirmed provider with a reproduced post-paste block followed by a manual start that leaves an unresolvable warning, extend the connector's positive-only recovery opt-in only if its bound post-paste transcript evidence can prove the exact message was admitted and started. Use the existing original session, pane, live and ready checks for that recovery. A failed or unavailable read, generic activity or provider-queued record supplies no new authority to press Enter or resend. Preserve Codex recovery.
- Check late/manual proof before any retry and settle the original message once, clearing its own warning and allowing later messages in original order subject to any independent holds. Check both proof before dismissal and proof arriving after a retry was authorized but before it types. Preserve stopped, rebound, held and ambiguous outcomes, mixed-version behavior, and privacy of on-disk attempt details.
- If recovery behavior user can act on changes, update the missed-message section of the thread guide and its index. Keep the existing card and controls. Update any source pointers or routers affected by changed ownership.

### Focused validation

- `bash machine/test/run.sh machine/test/message-start-core.test.js machine/test/message-start-evidence.test.js machine/test/message-start.test.js machine/test/connectors-contract.test.js`
- `npm --prefix viewer test -- test/app-message-start-core.test.js test/app-message-start.test.js test/app-durable-delivery-admission.test.js`
- `npm --prefix viewer run test:browser -- test/app-message-start.spec.js`
- If lead, startup or legacy code changes, run its focused reproducer from S1 and the corresponding existing coverage. For lead input run `bash machine/test/run.sh machine/test/lead-input.test.js machine/test/lead-terminal.test.js`. For legacy or startup run `bash machine/test/run.sh machine/test/service.test.js machine/test/agy-submit-recovery.test.js`. Use the repo test picker for any further touched paths.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-13

**Lanes:** intent gpt / gpt-6.2-sol, mechanics gemini / gemini-4-neon. Cross-family review.

**Input:** `b5dad0441`. **State:** reserved.

**Changed since prior review:** n/a (initial whole-Spec review).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

| Spec item | State | Evidence | Confidence |
|-----------|-------|----------|------------|
| S2, Codex fresh wrapped message above a warning | pre-existing | #384, `bba71f692` in `125331f96`. Verify the existing case as part of the provider matrix. | high |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- Planning scope confirmed after mapping. The local alert sample establishes spread across roles. The cause and provider scope are still subject to the baseline matrix in S1.
