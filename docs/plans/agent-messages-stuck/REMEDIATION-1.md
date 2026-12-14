# Remediation 1 — agent-messages-stuck

Verification attempt 1 on `d0af389183c30f3e728603a828a385eeaa204f4d` returned `VERDICT: FAIL` (comparison commit `125331f96fca27b6ef3c4dc772ac910fd0c23086`).

## Gaps (verbatim)

- GAP: Check once built #1 — An authorized retry sent one Enter to a retained Codex draft containing the payload, a box-drawing divider, an authored `context: 80%` line, and more text. The footer-like line caused the parser to discard the suffix and accept the prefix as an exact match. — `connectors/codex/managed-turn.js:71-86`, `machine/lib/message-start.js:65`
- GAP: S3 — An authorized retry sent both paste and Enter to a replacement Codex pane after a possible paste in the original pane. The original-pane guard correctly refused to use the old start record, but the retry scan treated that attempt as safe to skip. The fixture recorded an exact manual start in the original pane, so the retry could deliver the message twice. — `machine/service.js:3691-3696`, `machine/lib/message-start.js:43-55`, `machine/lib/message-start.js:96-103`

## Tasks

### T5 — Preserve authored footer-like lines inside Codex drafts (Check Once Built #1)

- **Plan slug / task id:** `agent-messages-stuck` / `T5`
- **Lead session:** `wc-8ae18f967d08-lead`
- **Lane:** `standard` / `gemini` / `gemini-4-hydrogen`
- **Ownership boundary:** `connectors/codex/managed-turn.js`, `machine/test/message-start.test.js`
- **Objective:** Fix `findCodexComposerRegion` (and any affected overlay/composer helpers in `connectors/codex/managed-turn.js`) so an authored footer-like line (such as `context: 80%`, `80% context left`, `? for shortcuts`, `esc to interrupt`, or a box-drawing divider) inside a Codex draft is never treated as the end of the draft when non-footer draft text follows it before `composerEnd`. Preserve Check Once Built #2 (a genuine or clipped confirmation prompt drawn below an old composer must still be refused with zero Enter keys) and preserve real Codex footer stripping when only footer/warning/divider lines remain at the bottom of the composer. Add regression tests in `machine/test/message-start.test.js` covering: (1) an authorized retry against a retained Codex draft containing the payload, a box-drawing divider, an authored `context: 80%` (and `? for shortcuts`) line, and trailing draft text emits zero Enter keys and blocks with `draft_mismatch`; (2) authored footer-like line without a divider followed by more draft text also emits zero Enter keys; (3) existing Check Once Built #2 genuine and post-paste clipped confirmation prompt cases continue to emit zero Enter keys (`screen_unsafe`).
- **Deliverable:** Code fix in `connectors/codex/managed-turn.js`, regression tests in `machine/test/message-start.test.js`, and worker report at `docs/plans/agent-messages-stuck/reports/T5.md` with pasted command output and closing choices section.
- **Validation commands:**
  - `bash machine/test/run.sh machine/test/message-start.test.js machine/test/connectors-contract.test.js machine/test/codex-lead-recovery.test.js`

### T6 — Withhold retry when an earlier potentially pasted attempt cannot be checked reliably on a replacement pane (S3)

- **Plan slug / task id:** `agent-messages-stuck` / `T6`
- **Lead session:** `wc-8ae18f967d08-lead`
- **Lane:** `standard` / `gemini` / `gemini-4-hydrogen`
- **Ownership boundary:** `machine/lib/message-start.js`, `machine/service.js`, `machine/test/message-start-core.test.js`, `machine/test/message-start-evidence.test.js`
- **Objective:** Fix pre-retry proof scanning in `machine/lib/message-start.js` and its wiring in `machine/service.js` so that when an authorized or automatic retry (`kind !== 'initial'`) runs after an earlier potentially pasted attempt (`no_keys === false`, `!may_enter`), the retry never treats that attempt as safe to skip when it cannot be checked reliably — in particular when the pane has been replaced (`attempt.pane_generation !== pane`) or when an opted-in connector's original-pane/readiness recovery guard (`canRecoverDraft`) refuses to inspect the old attempt. Instead, withhold the retry (`state: 'unavailable'`, `reason: 'evidence_unavailable'`) with zero paste and zero Enter keys. Preserve all existing S3 invariants: (1) background/status recovery on a replaced pane still refuses to acquire pre-Enter proof from the old pane (a late start in the old pane is never mistaken for proof that the replacement pane or another queue entry started); (2) definitively untouched attempts (`no_keys === true`) do not block retry on a replaced pane; (3) non-opt-in connectors (e.g. Claude where `messageStartRecoverDraftMismatch !== true`) on the same pane keep their existing authorized-retry behavior; (4) complete bound scan with `no_match` on the original pane still permits retry. Add both unit coverage in `machine/test/message-start-core.test.js` and service/watched-route integration coverage (via `machine/service.js` wiring in `machine/test/message-start-core.test.js` or `machine/test/message-start-evidence.test.js`) for an authorized retry on a replacement Codex pane after a possible paste (and manual start) in the original pane, asserting zero paste/Enter keys and `unavailable` / `evidence_unavailable`.
- **Deliverable:** Code fix in `machine/lib/message-start.js` and `machine/service.js`, regression tests in `machine/test/message-start-core.test.js` (and `machine/test/message-start-evidence.test.js` if applicable), and worker report at `docs/plans/agent-messages-stuck/reports/T6.md` with pasted command output and closing choices section.
- **Validation commands:**
  - `bash machine/test/run.sh machine/test/message-start-core.test.js machine/test/message-start-evidence.test.js`
