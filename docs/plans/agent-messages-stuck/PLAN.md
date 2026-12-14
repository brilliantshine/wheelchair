---
slug: agent-messages-stuck
status: done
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
| 5 | Keep the existing attempt budget and terminal ownership checks. | A rendering problem can be fixed without making it easier to submit a stale or unrelated draft. | defaulted |
| 6 | Reconcile any possible paste against its bound evidence before retrying, including when Enter was blocked or interrupted. | The user can press Enter after the paste regardless of the screen verdict, and the later retry must account for that. | review-round-1 |

## Spec

```mermaid
flowchart TD
  Gate{"Terminal ready and empty?"}
  Gate -->|Yes| Paste["Paste the message"]
  Gate -->|No| Hold["Keep the message waiting"]
  Paste --> Safe{"Safe to press Enter?"}
  Safe -->|Yes| Enter["Press Enter"]
  Safe -->|No| Hold
  Enter --> Proof{"Did the agent start?"}
  Hold -->|If the message may have been pasted| Proof
  Proof -->|Confirmed| Done["Record one delivery"]
  Proof -->|Pending or unclear| Wait["Keep the message and its warning"]
  Proof -->|No start and retry is safe| Retry["Retry within the existing limit"]
```

### S1. Reproduce and classify the missed submissions

- Use a base containing the #384 merge at `125331f96`. The map predates this merge. Use that patch as regression coverage for Codex messages wrapping above a warning, including the restriction to fresh paste.
- The local hub's last three days of retained alert cards contained 16 watched-delivery alerts for GPT sessions, across six designers, three workers and seven sub-leads. Five retained linked attempts were blocked. The joined records available at planning time lacked the machine-side reason and Enter intent. Counts describe this local sample, with no estimate of incident rate or evidence that another provider failed.
- Exercise the normal watched send route with synthetic traffic through the Codex, Claude, Antigravity and Kimi connector observations. Include short single-line, wrapped single-line, multiline containing authored whitespace, and the connector's collapsed-paste or truncation display where applicable. Use screen samples tied to the relevant provider layout, from existing faithful fixtures or isolated sessions with synthetic text. Include both a short and a narrow pane where wrapping is in question.
- For each tested provider and path, record in the implementation report the baseline revision, rendered shape, whether paste and Enter were actually emitted, resulting attempt state, and whether the provider starts on the text or exposes matching transcript proof. Mark unclear cases as such. For a real incident, use only available read-only metadata such as role, provider, revision, attempt state, whether Enter was intended and whether a start could be confirmed. Record unavailable incident details as unknown. Keep raw user messages, pane captures of active agents and private identifiers out of repository artifacts.
- The watched path is the confirmed source of the missed-message alert. Check lead receipts, unsupported legacy submits and startup separately. In this thread a completed review report stayed queued on an idle Codex lead with a screen hold after its warning had been dismissed. The report was recoverable from the saved queue. This establishes a queue admission block in `viewer/app/sessions.js:1493`, separate from a post-paste failure. Reproduce a queued lead result under a dismissed screen warning. Drive a synthetic blocked-to-ready Codex screen transition through the machine sampler, then verify its fresh ready verdict clears the hub hold and delivers the saved result once. A real prompt or an unreadable screen must still block delivery. Determine whether the production incident lacked a ready verdict or had a different cause. Record the cause as unknown if verdict history is unavailable. Fix the proven behavior if the normal path fails this check. Leave other paths unchanged when no failure is reproduced. Never use a live working agent to trigger a test.

### S2. Finish verified fresh pastes

- For each reproduced draft-read failure, make the owning connector distinguish the focused composer from its surrounding status and warning rows. A connector can return an additional fresh-paste match only when a rendered layout supports that interpretation and the alternative matches the original payload under the existing comparison. Preserve authored newlines and whitespace. For example, handling a layout's soft-wrap indent can verify a single-line payload, but flattening arbitrary displayed lines cannot verify a multiline payload. Preserve the exact comparison used for retained drafts. Keep typed text out of diagnostics.
- Use this evidence through the ordinary message-start route. The machine must still see a positively empty and focused composer before paste, and recheck focus, session, pane and gates immediately before Enter under the existing input ownership and durable intent rules. The current paste's connector-specific rendering evidence is valid only during the invocation that pasted the payload into that verified empty composer. A retained draft, partial view, ambiguous layout, stale pane, prompt or terminal takeover cannot authorize Enter through that alternative.
- Fix the reproduced Codex case where a draft contains ordinary prompt wording such as “Press enter to confirm”. Distinguish the draft using a positively identified composer region and its footer. Preserve refusal for a real prompt with the same wording, including one drawn below an old composer. Add both cases to the watched-route fixture.
- Verify one paste and one Enter for each reproduced clear-screen failure, the same submitted payload, and one confirmed history row once provider evidence arrives. Include negative fixtures for similar-looking input on a prompt, unrelated text, a retained draft that only looks equal after unwrapping, an incomplete draft, and a pane or ownership change after paste. Assert no Enter for an unsafe or ambiguous view. Preserve the existing bounded retry behavior and exact-match requirement for a retained editable draft. Where evidence is unavailable, keep the message with the existing alert and queue hold.
- If the baseline already passes a case, retain that coverage and report it as already fixed. Connector code changes require a failing reproducer against the #384 baseline or an evidence-backed, independently testable defect identified during review. No production behavior should be broadened merely to make unchecked providers share a code path.

### S3. Reconcile real delivery once

- Preserve same-attempt and same-chain replay across delays and service restarts. A persisted attempt that may have pasted, including `no_keys:false` before Enter, can produce a manual start even with `may_enter:false`. Reconcile potentially pasted attempts with a bound transcript using the connector's exact message-start evidence, regardless of the recorded post-paste reason. In particular, cover `draft_mismatch`, `screen_unsafe` and `interrupted_before_enter`. Use the existing original session, pane, live and ready safeguards for pre-Enter recovery. Keep a connector opt-in for this recovery. Enable it for Codex and any other connector only when S1 reproduces the failure and proves that the connector can tie an actual start to the saved input. A freshly reserved or definitively untouched attempt must not acquire proof through this path.
- Before emitting any retry keys, look for positive start proof from previous possible pastes, including when a retry has already been authorized. Positive proof settles the original message once. If a previous potentially typed attempt cannot be checked reliably or the provider recorded it as queued, retain it and withhold retry. A complete bound scan without a match permits only the retry already allowed by the existing budget, holds and composer checks. A late start must not be mistaken for proof that a replacement pane or another queue entry started. Cover this flow with a manual Enter followed by exact transcript evidence after each of the blocked or interrupted reasons above, and assert one recorded delivery and no retry keys. Include a restart with persisted pre-Enter paste intent, an untouched attempt, a replaced pane and unreadable transcript.
- A confirmed start clears its own warning and allows later messages in order subject to any independent holds. Preserve stopped, held and ambiguous outcomes and keep on-disk attempt details private. With an older v1 machine the behavior stays at that machine’s existing evidence rules. The expanded retry protection takes effect when the machine is updated. The protocol remains v1.
- If recovery behavior user can act on changes, update the relevant missed-message or quiet-screen sections of the thread guide and their index entries. Keep the existing card and controls. Update affected guide source references whenever edits move their cited code, and update routers when ownership changes.

### Focused validation

- `bash machine/test/run.sh machine/test/message-start-core.test.js machine/test/message-start-evidence.test.js machine/test/message-start.test.js machine/test/connectors-contract.test.js`
- `npm --prefix viewer test -- test/app-message-start-core.test.js test/app-message-start.test.js test/app-durable-delivery-admission.test.js`
- `npm --prefix viewer run test:browser -- test/app-message-start.spec.js`
- For the lead result hold case, run `bash machine/test/run.sh machine/test/idle-backstop.test.js` and `npm --prefix viewer test -- test/app-idle-backstop.test.js`.
- If lead, startup or legacy code changes, run its focused reproducer from S1 and the corresponding existing coverage. For lead input run `bash machine/test/run.sh machine/test/lead-input.test.js machine/test/lead-terminal.test.js`. For legacy or startup run `bash machine/test/run.sh machine/test/service.test.js machine/test/agy-submit-recovery.test.js`. Use `node test-support/pick-tests.js --base <implementation base> --head <candidate> --json` over the implementation delta. Run the focused selections. The pre-push full run covers whole-suite selections in full verification.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| 1 | On authorized retry, a retained Codex draft that begins with the payload and continues with an authored box-drawing divider and more text receives zero Enter keys and stays intact. | 1 |
| 2 | After a verified fresh paste containing prompt wording, replace the focused composer with a true or clipped confirmation prompt below the old composer. The watched send emits zero Enter keys on that screen. | 2 |

## Review Rounds

### Round 1 — 2026-12-13

**Lanes:** intent gpt / gpt-6.2-sol, mechanics gemini / gemini-4-neon. Cross-family review.

**Input:** `b5dad0441`. **Outcome:** unclean.

**Changed since prior review:** n/a (initial whole-Spec review).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Post-paste reasons other than `draft_mismatch` hide exact manual-start evidence from retry scans. | upheld | S3 reconciles any possible paste using bound evidence and adds pre-retry and restart coverage. At the baseline, `machine/lib/message-start.js:45` skips these attempts and `:202` records the interruption. |
| intent | major | Ordinary draft wording can look like a permission prompt to the Codex classifier. | upheld | Reproduced with the baseline classifier. S2 adds paired ready-composer and genuine-prompt cases. |
| intent | minor | A divider can hide a retained draft suffix from exact-match verification. | check-once-built | Baseline parser returned only the prefix. S2 already forbids partial-match retries. Added concrete fixture to Check Once Built. |
| intent | minor | Ambiguous picker language may leave changed shared code without its required focused checks. | upheld | Require focused selection and checks for all touched paths. |
| mechanics | minor | Guide source references may move without an ownership change. | upheld | S3 now follows the source-reference rule in CONTRIBUTING.md whenever edited code moves a citation. |

### Round 2 — 2026-12-13

**Lanes:** intent gemini / gemini-4-neon, mechanics gpt / gpt-6.2-sol. Cross-family review.

**Input:** `90f6f9731`. **Outcome:** clean.

**Changed since Round 1:** S1 adds a lead queued-result screen-hold reproduction. S2 adds prompt wording inside Codex drafts and a genuine prompt control. S3 adds pre-retry evidence checks for any possible paste and corrects guide reference upkeep. Focused validation applies the picker to every touched path.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| mechanics | minor | The lead hold fixture could inject an idle event and miss machine classification failure. | upheld | S1 exercises the machine sampler and hub settlement. |
| mechanics | minor | A true prompt arriving after paste needs a negative fixture. | check-once-built | S2 already requires a fresh guard. Added an explicit post-paste prompt replacement check. |
| mechanics | minor | The guarantee is ambiguous before a v1 machine upgrades. | upheld | S3 states that the machine version controls the guarantee and v1 behavior remains compatible. |
| mechanics | minor | A lead hold change could leave the quiet-screen guide stale. | upheld | S3 covers the quiet-screen guide and index too. |
| mechanics | minor | Picker whole-suite output may be confused with focused checks. | upheld | Named the picker invocation and full-verification coverage. |

| intent | minor | Whole-suite picker rules can hide individual file selections. | upheld | Named the lead hold's targeted checks and made the pre-push full run cover whole-suite selections. |
| intent | minor | Pre-Enter recovery scope should keep the connector opt-in. | upheld | S3 states the Codex default and the failure and evidence needed to opt in another connector. |

## Prior Work

| Spec item | State | Evidence | Confidence |
|-----------|-------|----------|------------|
| S2, Codex fresh wrapped message above a warning | pre-existing | #384, `bba71f692` in `125331f96`. Verify the existing case as part of the provider matrix. | high |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Reproduce and classify S1 provider matrix against #384, fix Codex prompt-wording and divider-suffix composer parsing (Check Once Built #1, #2) and any reproduced connector fresh-paste draft-read failures (`tricky`) | `connectors/codex/managed-turn.js`, `connectors/codex/machine.js`, `connectors/claude/machine.js`, `connectors/agy/machine.js`, `connectors/kimi/machine.js`, `machine/test/message-start.test.js`, `machine/test/connectors-contract.test.js` | standard / gemini / gemini-4-hydrogen | `wc-8ae18f967d08-worker` | `bash machine/test/run.sh machine/test/message-start.test.js machine/test/connectors-contract.test.js` | done |
| T2 | Expand S3 pre-Enter manual-start reconciliation and pre-retry proof scan for any potentially pasted attempt (`draft_mismatch`, `screen_unsafe`, `interrupted_before_enter`, restart, negative controls) | `machine/lib/message-start.js`, `machine/service.js`, `machine/test/message-start-core.test.js`, `machine/test/message-start-evidence.test.js` | standard / gemini / gemini-4-hydrogen | `wc-8ae18f967d08-worker-2` | `bash machine/test/run.sh machine/test/message-start-core.test.js machine/test/message-start-evidence.test.js` | done |
| T3 | Reproduce and fix S1/S3 lead queued-result screen-hold clearing from machine sampler to hub settlement | `viewer/app/delivery-checks.js`, `viewer/app/sessions.js`, `machine/test/idle-backstop.test.js`, `viewer/test/app-idle-backstop.test.js`, `viewer/test/app-message-start-core.test.js`, `viewer/test/app-message-start.test.js`, `viewer/test/app-durable-delivery-admission.test.js` | standard / gemini / gemini-4-hydrogen | `wc-8ae18f967d08-worker-3` | `bash machine/test/run.sh machine/test/idle-backstop.test.js`, `npm --prefix viewer test -- test/app-idle-backstop.test.js test/app-message-start-core.test.js test/app-message-start.test.js test/app-durable-delivery-admission.test.js` | done |
| T4 | Update missed-message/quiet-screen guide prose if behavior changed and remap shifted `Source:` line numbers from merge-base `125331f96` | `docs/guide/` | sub-lead-2 | `wc-8ae18f967d08-sub-lead-2` | Script-driven difflib line-map verification of every `Source:` reference in `docs/guide/` | done |
| T5 | Remediation 1 (Check Once Built #1): preserve authored footer-like lines and dividers followed by more draft text in Codex composer parsing (`tricky`) | `connectors/codex/managed-turn.js`, `machine/test/message-start.test.js` | standard / gpt / gpt-6.1-terra | `wc-8ae18f967d08-worker-6` | `bash machine/test/run.sh machine/test/message-start.test.js machine/test/connectors-contract.test.js machine/test/codex-lead-recovery.test.js` | done |
| T6 | Remediation 1 (S3): withhold retry when an earlier potentially pasted attempt cannot be checked reliably (e.g. replacement pane) (`tricky`) | `machine/lib/message-start.js`, `machine/service.js`, `machine/test/message-start-core.test.js`, `machine/test/message-start-evidence.test.js` | standard / gpt / gpt-6.1-terra | `wc-8ae18f967d08-worker-7` | `bash machine/test/run.sh machine/test/message-start-core.test.js machine/test/message-start-evidence.test.js` | done |
| T7 | Remediation 2 (Check Once Built #1 attempt 2, S2 attempt 1): strictly anchor Codex footer chrome and stop stripping authored footer-like sentences, dividers, and warning rows inside the composer (`tricky`) | `connectors/codex/managed-turn.js`, `machine/test/message-start.test.js` | standard / gpt / gpt-6.1-terra (high) | `wc-8ae18f967d08-worker-8` | `bash machine/test/run.sh machine/test/message-start.test.js machine/test/connectors-contract.test.js machine/test/codex-lead-recovery.test.js` | done |
| T8 | Remediation 2 (repo law CONTRIBUTING.md:43): document uncheckable earlier-pane delivery hold in missed-message guide and index | `docs/guide/threads.md`, `docs/guide/README.md` | light / gpt / gpt-6-luna | `wc-8ae18f967d08-worker-9` | `git diff --check` | done |

## Log

- 2026-12-14 — Verification of `75ab00930` passed the Remediation 2 footer and warning cases but found two distinct Codex composer-row issues, a reproducible Claude earlier-pane duplicate risk and a guide that overstated the connector coverage. The build lead's result queue was blocked. After confirming that lead was idle and stopping it, the thread lead addressed these findings directly at `31adee9a2` under Collin's instruction to work around the app and finish the build. The same-scope checks and full verification remain required.

- Planning scope confirmed after mapping. The local alert sample establishes spread across roles. The cause and provider scope are still subject to the baseline matrix in S1.
- 2026-12-13 — Merged `origin/main` (`125331f96`, containing #384 `bba71f692`) at `a725bea71` as the comparison/build base before measuring defects or implementing.
- 2026-12-13 — Decomposed S1–S3 and Check Once Built #1–#2 into T1–T4 (T1–T3 disjoint and parallel; T4 after T1–T3 merge).
- 2026-12-13 — Choice: T2, `machine/lib/message-start.js`: Extracted shared `canRecoverAttempt` helper with strict `attempt.no_keys === false` and left `machine/service.js` unchanged since `canRecoverDraft` already enforces connector opt-in, `pane_generation`, live, and ready checks.
- 2026-12-13 — T2 accepted (band: bigger-scout): Merged `wc-8ae18f967d08-w2` (`0cf3823fa`); 27/27 tests pass in `message-start-core.test.js` and `message-start-evidence.test.js`.
- 2026-12-13 — Resumed build as `wc-8ae18f967d08-sub-lead-2` at `b47580bb5`: reconciled Implementation Tasks against live sessions (`wc-8ae18f967d08-worker` on `wc-8ae18f967d08-w1` at `0dd0ebac9` and `wc-8ae18f967d08-worker-3` on `wc-8ae18f967d08-w3` at `f1408427e`, both with committed reports); T2 already merged and accepted.
- 2026-12-13 — Choice: T1, `connectors/codex/managed-turn.js`, `connectors/agy/machine.js`, `connectors/kimi/machine.js`: returned `wrapped_paste_text` with 2-space TUI margin stripped when continuation lines contain a blank line or >=3-space indent (preserving authored newlines/whitespace for fresh multiline pastes while keeping single-line soft-wrap unwrapping separate and never applying `wrapped_paste_text` to retained drafts).
- 2026-12-13 — T1 accepted (band: self): Merged `wc-8ae18f967d08-w1` (`0dd0ebac9`); 35/35 tests pass in `message-start.test.js`, `connectors-contract.test.js`, and `codex-lead-recovery.test.js`, including S1 4-provider matrix and Check Once Built #1 and #2.
- 2026-12-13 — Choice: T3, `viewer/app/delivery-checks.js`, `viewer/app/sessions.js`: Kept `deliver` as an optional callback on `verdict()` for unit-test compatibility, kept the post-`prompt_hold` wake role-agnostic (delegating queue-head and watch gating to `deliver()`/`canDeliver()`), and mirrored `turn-ended`'s `deferDelivery` (`setImmediate(() => wakeOrdinary(...))`) pattern.
- 2026-12-13 — T3 accepted (band: bigger-scout): Merged `wc-8ae18f967d08-w3` (`f1408427e`); 23/23 machine (`idle-backstop.test.js`) and 66/66 viewer (`app-idle-backstop`, `app-message-start-core`, `app-message-start`, `app-durable-delivery-admission`) tests pass.
- 2026-12-13 — T4 completed by `wc-8ae18f967d08-sub-lead-2`: Checked `docs/guide/threads.md` and `docs/guide/README.md` (existing quiet-screen and missed-message prose already matches the fixed behavior) and remapped all 15 shifted `Source:` line references across `docs/guide/agents-and-models.md`, `docs/guide/assistant-and-project-lead.md`, `docs/guide/projects-and-tools.md`, and `docs/guide/threads.md` via difflib from merge-base `125331f96` with 100% line-text match.
- 2026-12-13 — Resumed as `wc-8ae18f967d08-sub-lead-3` after verification attempt 1 returned `VERDICT: FAIL` on `d0af38918` (2 must-fix gaps: Check Once Built #1 footer-like line in retained Codex draft; S3 retry on replacement pane skipping earlier possible paste). Preserved historical verifier custody (`675c341e-20b6-485e-9a26-d83474b3041e` / `9b4321b4-8a12-409b-b7b2-efc068bd7e9c`) and stopped `wc-8ae18f967d08-verifier`. Added Remediation 1 tasks T5 and T6 (`REMEDIATION-1.md`).
- 2026-12-14 — Resumed as `wc-8ae18f967d08-sub-lead-4` at `48182febe`. Verified `wc-8ae18f967d08-worker-4` (`agent-messages-stuck-T5-1`) and `wc-8ae18f967d08-worker-5` (`agent-messages-stuck-T6-1`) never launched (`status: stopped`, `live: false`, `ready: false`, no worktree or branch, `session stop` returned `unknown managed session`). Per Collin's authorization to finish this approved build without waiting on Gemini quota, overriding same-provider remediation routing to re-dispatch T5 and T6 on `standard / gpt / gpt-6.1-terra`.
- 2026-12-14 — Resumed as `wc-8ae18f967d08-sub-lead-5` at `13e8fbd0e` to integrate completed Remediation 1 workers T5 (`bc024975c`) and T6 (`e07664652`).
- 2026-12-14 — Choice: T5, `connectors/codex/managed-turn.js`: Treat a standalone `Press enter to confirm` confirmation following any footer-like row inside the composer span as an overlay, since it is indistinguishable from a clipped prompt.
- 2026-12-14 — T5 accepted (band: self): Merged `wc-8ae18f967d08-w4` (`bc024975c`); 35/35 tests pass in `message-start.test.js`, `connectors-contract.test.js`, and `codex-lead-recovery.test.js`.
- 2026-12-14 — Choice: T6, `machine/lib/message-start.js`: Use `draftRecoveryEligible` with a `canRecoverDraft` fallback for isolated callers that omit the new dependency.
- 2026-12-14 — Choice: T6, `machine/test/message-start-evidence.test.js`: Exercise the real `MachineService` message-start controller directly with a simulated tmux pane and a real Codex transcript rather than a separate HTTP fixture.
- 2026-12-14 — Choice: T6, `machine/test/message-start-core.test.js`: Run the non-opt-in retry regression on a replacement pane, covering both connector exclusion and pane change together.
- 2026-12-14 — T6 accepted (band: self): Merged `wc-8ae18f967d08-w5` (`e07664652`); 31/31 tests pass in `message-start-core.test.js` and `message-start-evidence.test.js`.
- 2026-12-14 — Resumed as `wc-8ae18f967d08-sub-lead-6` at `2001c4a29`. Reconciled and preserved custody for both historical verification round 2 slots (`293a16f1-fc96-498a-bdc9-826087647306`, slots 1 and 2) and confirmed stop of `wc-8ae18f967d08-verifier-2` and `wc-8ae18f967d08-verifier-3`. Verification attempt 2 failed with 3 must-fix gaps (Check Once Built #1 2nd remediation attempt, S2 warning row above model status, repo law `CONTRIBUTING.md:43` guide/index omission). Recorded `REMEDIATION-2.md` and queued T7 (GPT standard, effort high) and T8 (GPT light) per authorized Gemini-quota workaround.
- 2026-12-14 — Resumed as `wc-8ae18f967d08-sub-lead-7` at `36fd8021f` to verify and integrate completed Remediation 2 workers T7 (`2459d02db` on `wc-8ae18f967d08-w6`) and T8 (`5be49b3e3` on `wc-8ae18f967d08-w7`).
- 2026-12-14 — Choice: T7, `connectors/codex/managed-turn.js`, `machine/test/message-start.test.js`: Allowed optional parenthetical suffix on anchored `context: N%` and `Working/Thinking/Running` footer lines, and extracted `checkRetainedCodexRows` test helper for the four authorized-retry regression cases.
- 2026-12-14 — T7 accepted (band: self): Merged `wc-8ae18f967d08-w6` (`2459d02db`); 39/39 tests pass in `message-start.test.js`, `connectors-contract.test.js`, and `codex-lead-recovery.test.js`.
- 2026-12-14 — T8 accepted (band: scout): Merged `wc-8ae18f967d08-w7` (`5be49b3e3`); scout confirmed guide prose in `docs/guide/threads.md:102`, index entry in `docs/guide/README.md:17`, and `Source:` ref `machine/lib/message-start.js:90-111` match the brief and Spec S3 with `git diff --check` clean and no unrequested choices.

- 2026-12-14 — Independent check and full repository run completed on `b72b8a870491f89dd656e228ae3865524c7df93d`. The only failing check was reproduced with the same error on the comparison commit. See COMPLETION.md for the full summary.
