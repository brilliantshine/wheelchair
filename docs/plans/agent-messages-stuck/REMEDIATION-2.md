# Remediation 2 — agent-messages-stuck

Verification attempt 2 on `2001c4a293b00f6239dd65e6745447debafe8316` returned `VERDICT: FAIL` from the GPT verifier (comparison commit `125331f96fca27b6ef3c4dc772ac910fd0c23086`; Gemini returned PASS, build does not pass on one PASS).

## Gaps (verbatim)

- GAP: Check once built #1 — An authorized retry submitted a retained Codex draft containing `hello`, an authored divider, and the sentence `? for shortcuts in the editor, see the documentation.` The footer matcher discarded the suffix. The watched route returned `watching` and emitted one Enter with zero pastes. The same failure reproduced at the comparison commit and remains in scope for Remediation 1. — `connectors/codex/managed-turn.js:43–49,69–76`, `machine/lib/message-start.js:67`
- GAP: S2 — The new footer scan strips an authored `⚠ 1 warning · f2 to view` row inside the composer above the real model status. The authorized retry emitted one Enter. The same fixture at the comparison commit returned `draft_mismatch` with zero keys. — `connectors/codex/managed-turn.js:57–76`
- GAP: repo law CONTRIBUTING.md:43 — The replacement-pane guard changes what dismissal can accomplish after a possible paste. The missed-message guide and its index omit that a ready replacement pane can still leave delivery held when the original attempt cannot be checked. — `machine/lib/message-start.js:98–105`, `docs/guide/threads.md:98–106`, `docs/guide/README.md:17`

## Tasks

### T7 — Fix Codex composer chrome stripping for authored footer-like sentences, dividers, and warning rows (Check Once Built #1 attempt 2, S2 attempt 1)

- **Plan slug / task id:** `agent-messages-stuck` / `T7`
- **Lead session:** `wc-8ae18f967d08-lead`
- **Lane:** `standard` / `gpt` / `gpt-6.1-terra` (effort: `high`; Gemini worker quota exhausted until Dec 17, authorized workaround)
- **Ownership boundary:** `connectors/codex/managed-turn.js`, `machine/test/message-start.test.js`
- **Objective:** Fix `isCodexFooterLine`, `CODEX_IDLE_FOOTER_RE`, `CODEX_DIVIDER_RE`, and `findCodexComposerRegion` (and verify `hasCodexOverlay`) in `connectors/codex/managed-turn.js` so that:
  1. Footer regexes strictly match real standalone Codex chrome lines (end-anchored), never arbitrary user sentences starting with a footer phrase (such as `? for shortcuts in the editor, see the documentation.`, `context: 80% of users`, `80% context left in file`, `esc to interrupt the loop`, or `─── heading`).
  2. When `hasModelStatus` is true, the real Codex footer (the `GPT-... · <path>` status line, optional wrapped path continuation, and optional `⚠ N warning(s) · f2 to view` *below* the status line) is already excluded at `composerEnd`. Do NOT strip `CODEX_WARNING_RE`, dividers, or `isCodexFooterLine` rows from inside the composer (`promptLine + 1 .. composerEnd - 1`) above the true model status; only trim trailing blank lines.
  3. When `hasModelStatus` is false, never strip `CODEX_WARNING_RE` and never strip dividers (`allowDivider: false` in trailing footer stripping) or non-exact sentences. Strip only contiguous trailing blank lines and exact standalone Codex idle/working footer lines (`isCodexFooterLine(line, { allowDivider: false })`), so ambiguous authored rows (dividers, warning rows, footer-like sentences) are never treated as chrome merely because they appear last.
  4. Preserve all existing supported behaviors:
     - Fresh supported pastes across all 4 providers (including #384 wrapped message above a warning below model status, narrow wrapped, multiline with authored whitespace, collapsed paste, and prompt wording inside positively identified focused composer).
     - Legacy Codex idle footer fixtures (`codex-lead-recovery.test.js`: `› exact single line draft\n  ? for shortcuts\n`, `› line one\nline two\n100% context left\n`, `› Ask Codex to do anything\n  ? for shortcuts   100% context left\n`).
     - Terminal safety / Check Once Built #2: genuine prompts and post-paste clipped confirmation prompts (`Press enter to confirm` drawn below an old footer, with or without `hasModelStatus`) still return `screen_unsafe` with 0 Enter keys.
  5. Add numbered watched-route regression tests in `machine/test/message-start.test.js` proving:
     - (1) Authorized retry against a retained Codex draft containing `hello`, an authored divider (`───`), and the sentence `? for shortcuts in the editor, see the documentation.` (both with and without model status footer) blocks with `draft_mismatch` and emits 0 paste and 0 Enter keys.
     - (2) Authorized retry against a retained Codex draft containing `hello` and an authored `⚠ 1 warning · f2 to view` row inside the composer *above* the true model status (`GPT-... · ~/...`) blocks with `draft_mismatch` and emits 0 paste and 0 Enter keys.
     - (3) Authorized retry against a retained Codex draft containing `hello` and an authored trailing `context: 80%` or `───` + `? for shortcuts` row above the true model status blocks with `draft_mismatch` and emits 0 paste and 0 Enter keys.
     - (4) Authorized retry against a retained Codex draft containing `hello` and a bare trailing divider `───` (no model status) blocks with `draft_mismatch` and emits 0 paste and 0 Enter keys.
     - (5) Existing #384 wrapped-above-warning (below model status), fresh paste matrix, and Check Once Built #2 overlay/clipped-prompt controls still pass.
- **Deliverable:** Code fix in `connectors/codex/managed-turn.js`, watched-route regression tests in `machine/test/message-start.test.js`, and worker report at `docs/plans/agent-messages-stuck/reports/T7.md` with pasted command output and closing choices section.
- **Validation commands:**
  - `bash machine/test/run.sh machine/test/message-start.test.js machine/test/connectors-contract.test.js machine/test/codex-lead-recovery.test.js`

### T8 — Document earlier-pane uncheckable delivery hold in missed-message guide and index (repo law CONTRIBUTING.md:43)

- **Plan slug / task id:** `agent-messages-stuck` / `T8`
- **Lead session:** `wc-8ae18f967d08-lead`
- **Lane:** `light` / `gpt` / `gpt-6-luna` (Gemini worker quota exhausted until Dec 17, authorized workaround)
- **Ownership boundary:** `docs/guide/threads.md`, `docs/guide/README.md`
- **Objective:** Update the missed-message section (`### What if an agent may have missed a message?`) in `docs/guide/threads.md` (around lines 98–106) and its matching index entry in `docs/guide/README.md` (line 17) so both accurately reflect the replacement-pane guard (`machine/lib/message-start.js:98–105`): after a possible paste, dismissing the alert still checks for an earlier start, and if the original attempt cannot be checked reliably (for example, because the terminal pane was replaced or its log/boundary is unavailable), Wheelchair keeps delivery held rather than sending a duplicate—even when the replacement pane looks ready. Confirm the `Source:` line in `docs/guide/threads.md:106` still points accurately to the cited code lines (including `machine/lib/message-start.js:90-111`).
- **Deliverable:** Updated `docs/guide/threads.md` and `docs/guide/README.md`, and worker report at `docs/plans/agent-messages-stuck/reports/T8.md` with pasted `git diff` / verification output and closing choices section.
- **Validation commands:**
  - `git diff --check`
