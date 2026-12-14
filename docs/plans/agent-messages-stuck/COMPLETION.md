---
slug: agent-messages-stuck
date: 2026-12-13
implemented-by: standard / gemini / gemini-4-hydrogen (T1–T3), sub-lead-2 / gemini / gemini-4-neon (T4), standard / gpt / gpt-6.1-terra (T5–T7), light / gpt / gpt-6-luna (T8)
verified-by: []
---

# Completion Report — Get agent messages past Enter

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| S1: Baseline #384 regression coverage (Codex fresh wrapped message above a warning, restricted to fresh paste) | pre-existing | `connectors/codex/managed-turn.js:52-97`, `connectors/codex/managed-turn.js:238-253` | `machine/test/message-start.test.js` (`ok 13` in T1 / integrated `ok 63`) |
| S1: Synthetic watched-route provider matrix (Codex, Claude, Antigravity, Kimi across short, wrapped standard/narrow, multiline with authored whitespace, collapsed-paste, truncation) | this run | `machine/test/message-start.test.js:475-543`, `docs/plans/agent-messages-stuck/reports/T1.md:18-45` | `bash machine/test/run.sh machine/test/message-start.test.js` (`ok 71`) |
| S1: Lead queued-result screen-hold reproduction (synthetic blocked-to-ready Codex transition through machine sampler to hub settlement; production incident cause recorded as unknown since verdict history is unavailable) | this run | `viewer/app/delivery-checks.js:28-57`, `viewer/app/sessions.js:3044-3065`, `machine/test/idle-backstop.test.js:535-580`, `viewer/test/app-idle-backstop.test.js:321-475` | `bash machine/test/run.sh machine/test/idle-backstop.test.js` (`23/23`), `npm --prefix viewer test -- test/app-idle-backstop.test.js` (`ok 48-49`) |
| S2: Fresh-paste composer parsing & `wrapped_paste_text` for reproduced draft-read failures (Codex narrow-pane/shortcuts/multiline, Claude soft-wrap/bottom-rule, Antigravity soft-wrap/multiline, Kimi soft-wrap/multiline; exact comparison preserved for retained drafts) | this run | `connectors/codex/managed-turn.js:52-97,115-156`, `connectors/claude/machine.js:225-256,450-474`, `connectors/agy/machine.js:16-37,501-524`, `connectors/kimi/machine.js:173-208,664-670` | `bash machine/test/run.sh machine/test/message-start.test.js machine/test/connectors-contract.test.js` (`71/71` integrated machine run) |
| S2: Codex prompt wording inside positively identified focused composer vs genuine/post-paste prompt refusal | this run | `connectors/codex/managed-turn.js:43-113` (`findCodexComposerRegion`, `hasCodexOverlay`), `machine/test/message-start.test.js:324-370` | `bash machine/test/run.sh machine/test/message-start.test.js` (`ok 68`), `codex-lead-recovery.test.js` (`14/14`) |
| S2: Codex authored box-drawing divider + suffix retained in draft parsing and negative controls (prompt, unrelated, ellipsis, multiline not flattened, pane generation change, retained wrap) | this run | `connectors/codex/managed-turn.js:68-86`, `machine/test/message-start.test.js:372-473` | `bash machine/test/run.sh machine/test/message-start.test.js` (`ok 69-70`) |
| S3: Pre-Enter manual-start reconciliation (`no_keys: false, may_enter: false` across `draft_mismatch`, `screen_unsafe`, `interrupted_before_enter`, `paste_uncertain`, restart) and pre-retry proof scan before emitting retry keys (Codex opt-in preserved; negative controls for untouched, replaced pane, unreadable transcript, `provider_queued`, non-opt-in) | this run | `machine/lib/message-start.js:35-49,95-102`, `machine/test/message-start-core.test.js` (10 S3 tests) | `bash machine/test/run.sh machine/test/message-start-core.test.js machine/test/message-start-evidence.test.js` (`27/27` in `71/71` integrated run) |
| S3: Clear warning on confirmed start / clear `prompt_hold` on ready verdict subject to independent holds; v1 protocol preserved | this run | `viewer/app/delivery-checks.js:39-54`, `viewer/app/sessions.js:3044-3065` | `npm --prefix viewer test -- test/app-message-start-core.test.js test/app-message-start.test.js test/app-durable-delivery-admission.test.js test/app-idle-backstop.test.js` (`66/66`), `npm --prefix viewer run test:browser -- test/app-message-start.spec.js` (`1/1`) |
| S3: Guide prose check and script-driven `Source:` line-number remap from merge-base `125331f96` | this run | `docs/guide/threads.md:66,96,106`, `docs/guide/agents-and-models.md:37,45,64,97`, `docs/guide/assistant-and-project-lead.md:113`, `docs/guide/projects-and-tools.md:61` | Python `difflib` line-map verification (15 shifted refs remapped, 100% old/new line-text match) |

### Check Once Built evidence

| # | Check | Owner | Result | Evidence |
|---|-------|-------|--------|----------|
| 1 | On authorized retry, a retained Codex draft that begins with the payload and continues with an authored box-drawing divider and more text receives zero Enter keys and stays intact. | T1 (confirmed on integrated build `729635235`) | Passed | `machine/test/message-start.test.js:372-396` (`ok 69 - Check Once Built #1: Codex retained draft with authored box-drawing divider and suffix emits zero Enters on retry`): tests `───`, `━━━`, `═══` dividers with `extra user text` suffix; all return `state: 'blocked'`, `reason: 'draft_mismatch'`, `0` Enter keys. |
| 2 | After a verified fresh paste containing prompt wording, replace the focused composer with a true or clipped confirmation prompt below the old composer. The watched send emits zero Enter keys on that screen. | T1 (confirmed on integrated build `729635235`) | Passed | `machine/test/message-start.test.js:354-368` (`ok 68 - Codex submits fresh paste with prompt wording inside focused composer and refuses genuine or post-paste prompts`): post-paste replacement with clipped confirmation prompt below old composer returns `state: 'blocked'`, `reason: 'screen_unsafe'`, `0` Enter keys. |

## Deviations from plan

None.

- Note on S1 production incident cause (`PLAN.md:53`): Verdict history for the earlier production lead-hold incident was unavailable at planning and build time, so its exact production cause is recorded as `unknown` per S1. The synthetic reproduction through the machine sampler and hub settlement exposed and fixed the real hub gap where `viewer/app/delivery-checks.js:verdict()` cleared `target.prompt_hold` on an already-ended turn without waking `deliver()`.

## Routers

None — this change moved no ownership and no router (`AGENTS.md`, `machine/AGENTS.md`, `viewer/AGENTS.md`, `connectors/README.md`) named a file or responsibility that became false.

## Validation evidence

Integrated build commit: `729635235` (merge-base `125331f96`).

### 1. Integrated machine focused validation
```text
$ bash machine/test/run.sh machine/test/message-start-core.test.js machine/test/message-start-evidence.test.js machine/test/message-start.test.js machine/test/connectors-contract.test.js machine/test/idle-backstop.test.js
exit 0
# tests 71
# suites 0
# pass 71
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 5865.99788
```

### 2. Codex lead recovery regression check
```text
$ bash machine/test/run.sh machine/test/codex-lead-recovery.test.js
exit 0
# tests 14
# suites 0
# pass 14
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 106.583707
```

### 3. Integrated viewer Node focused validation
```text
$ npm --prefix viewer test -- test/app-message-start-core.test.js test/app-message-start.test.js test/app-durable-delivery-admission.test.js test/app-idle-backstop.test.js
exit 0
# tests 66
# suites 0
# pass 66
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 15079.280432
```

### 4. Integrated viewer Playwright browser validation
```text
$ npm --prefix viewer run test:browser -- test/app-message-start.spec.js
exit 0
Running 1 test using 1 worker
  ✓  1 [chromium] › test/app-message-start.spec.js:14:1 › failed ordinary delivery offers the agent terminal and hands dismissal to recovery (5.8s)
  1 passed (6.9s)
```

### 5. Test picker over `125331f96..HEAD`
`node test-support/pick-tests.js --base 125331f96 --head HEAD --json` selected whole-suite runs (`viewer-node`, `viewer-browser`, `machine`, `test-support`, `sensitivity`, `codex`, `install`, `sudo-helper`, `secret-helper`), which are covered by `bash test-support/full-run.sh` in step 4 after independent verification passes.

### Full run and later checks

Pending independent verification (step 4).

## Known gaps / residual risks

- Production verdict history for the earlier lead-hold incident was unavailable (`unknown` per S1); synthetic reproduction and fix are covered end-to-end from machine sampler to hub settlement.
- Existing `T1`, `T3`, `T5`, `T6`, `T7`, and `T8` worker worktree cleanup via `wc.js git worktree-remove` returned `comparison cleanup identity unavailable` after sub-lead handoff; all six workers are stopped and their exact branches (`wc-8ae18f967d08-w1`, `wc-8ae18f967d08-w3`, `wc-8ae18f967d08-w4`, `wc-8ae18f967d08-w5`, `wc-8ae18f967d08-w6`, `wc-8ae18f967d08-w7`) are merged and preserved.

## Remediation rounds

### Remediation 1 (2026-12-14)

Verification attempt 1 on `d0af389183c30f3e728603a828a385eeaa204f4d` returned `VERDICT: FAIL` with 2 gaps (`REMEDIATION-1.md`):

1. **T5 (Check Once Built #1 — authored footer-like lines in retained Codex drafts):** Updated `findCodexComposerRegion` (`connectors/codex/managed-turn.js:69-76`) to strip only a contiguous trailing footer/warning/blank block so earlier authored footer-like lines (`context: 80%`, `? for shortcuts`, dividers) followed by more draft text remain part of the draft. Updated `hasCodexOverlay` (`connectors/codex/managed-turn.js:96-98`) to refuse a standalone `Press enter to confirm` confirmation following any footer-like row so clipped confirmations below old footers stay blocked (`screen_unsafe`, 0 Enter keys). Added numbered regression tests in `machine/test/message-start.test.js:287-349`.
2. **T6 (S3 — replacement-pane retry after earlier possible paste):** Added `draftRecoveryEligible` (`machine/lib/message-start.js:37-38`, wired in `machine/service.js:3691`) and updated the retry gate (`machine/lib/message-start.js:101-105`) so an opt-in connector's earlier potentially pasted attempt (`!attempt.may_enter && attempt.no_keys === false`) withholds retry (`unavailable` / `evidence_unavailable`, 0 paste and 0 Enter keys) whenever its boundary is missing or `canRecoverAttempt` cannot safely inspect it (such as on a replaced pane), while preserving background/status old-pane refusal, untouched-attempt retries (`no_keys === true`), non-opt-in connector retries, and `no_match` retries on the original pane. Added unit and real-service regression tests in `machine/test/message-start-core.test.js:394-432` and `machine/test/message-start-evidence.test.js:74-112`.
3. **Guide `Source:` upkeep:** Remapped the 3 shifted `Source:` references caused by T6 (`docs/guide/handoffs.md:53`, `docs/guide/projects-and-tools.md:9`, `docs/guide/threads.md:106`) against merge-base `125331f96`.

#### Integrated Remediation 1 validation (commit `9aba726ea`)

```text
$ bash machine/test/run.sh machine/test/message-start-core.test.js machine/test/message-start-evidence.test.js machine/test/message-start.test.js machine/test/connectors-contract.test.js machine/test/idle-backstop.test.js machine/test/codex-lead-recovery.test.js
exit 0
# tests 89
# pass 89
# fail 0
# duration_ms 7324.211318
```

```text
$ npm --prefix viewer test -- test/app-message-start-core.test.js test/app-message-start.test.js test/app-durable-delivery-admission.test.js test/app-idle-backstop.test.js
exit 0
# tests 66
# pass 66
# fail 0
# duration_ms 14394.049886
```

```text
$ npm --prefix viewer run test:browser -- test/app-message-start.spec.js
exit 0
Running 1 test using 1 worker
  ✓  1 [chromium] › test/app-message-start.spec.js:14:1 › failed ordinary delivery offers the agent terminal and hands dismissal to recovery (5.6s)
  1 passed (6.5s)
```

### Remediation 2 (2026-12-14)

Verification attempt 2 on `2001c4a293b00f6239dd65e6745447debafe8316` returned `VERDICT: FAIL` from the GPT verifier with 3 gaps (`REMEDIATION-2.md`):

1. **T7 (Check Once Built #1 attempt 2 & S2 attempt 1 — strict Codex footer anchoring and composer-interior preservation):** End-anchored `CODEX_DIVIDER_RE`, `CODEX_IDLE_FOOTER_RE`, and `isCodexFooterLine` (`connectors/codex/managed-turn.js:38-48`) so arbitrary user sentences starting with footer phrases (`? for shortcuts in the editor, see the documentation.`, `context: 80% of users`, etc.) are never matched as chrome. Updated `findCodexComposerRegion` (`connectors/codex/managed-turn.js:67-78`) so model-status layouts only trim trailing blank lines above `composerEnd` (never stripping authored warning rows, dividers, or footer-like lines inside the composer), and legacy layouts without model status strip only unambiguous trailing footer lines (`allowDivider: false`, never warnings or dividers). Preserved `hasCodexOverlay` clipped-confirmation detection (`connectors/codex/managed-turn.js:93-94`). Added 4 watched-route authorized-retry regression tests (`machine/test/message-start.test.js:357-395`).
2. **T8 (repo law `CONTRIBUTING.md:43` — missed-message guide and index):** Updated `docs/guide/threads.md:102` and `docs/guide/README.md:17` to document that after a possible paste, if the earlier terminal pane or its log cannot be checked reliably (for example, because the pane was replaced), Wheelchair keeps delivery held to avoid a duplicate even when the replacement pane looks ready. Confirmed `Source:` line `docs/guide/threads.md:106` still accurately cites `machine/lib/message-start.js:90-111`, and verified all 57 `Source:` references touching changed files are in range (`git diff --check 125331f96..HEAD` clean).

#### Integrated Remediation 2 validation (commit `d005c3c26`)

```text
$ bash machine/test/run.sh machine/test/message-start-core.test.js machine/test/message-start-evidence.test.js machine/test/message-start.test.js machine/test/connectors-contract.test.js machine/test/idle-backstop.test.js machine/test/codex-lead-recovery.test.js
exit 0
# tests 93
# pass 93
# fail 0
```

```text
$ npm --prefix viewer test -- test/app-message-start-core.test.js test/app-message-start.test.js test/app-durable-delivery-admission.test.js test/app-idle-backstop.test.js
exit 0
# tests 66
# pass 66
# fail 0
# duration_ms 56312.445793
```

```text
$ npm --prefix viewer run test:browser -- test/app-message-start.spec.js
exit 0
Running 1 test using 1 worker
  ✓  1 [chromium] › test/app-message-start.spec.js:14:1 › failed ordinary delivery offers the agent terminal and hands dismissal to recovery (6.2s)
  1 passed (9.0s)
```

### Composer-row and Claude follow-up on verification attempt 3

The GPT report on `75ab00930` independently confirmed the previous footer, warning and context regressions now pass. It also reproduced an indented prompt glyph being selected as a new composer, a blank first row hiding occupied input, and a Claude retry after manual start on a replaced pane. The saved Gemini report passed that revision. These distinct gaps and the overbroad guide claim were handled at `31adee9a2`, with the guide source pointer updated in the evidence commit.

- The machine HTTP route tests now cover both Codex composer-row cases and confirm zero unauthorized keys.
- The Claude test uses a bound provider transcript containing the manual start. It confirms positive reconciliation on the original pane and zero retry keys when the pane was replaced.
- Guide coverage names Codex and Claude. The connector reference describes the existing opt-in after a possible paste, and the implementation preserves pane identity checks.
- `bash machine/test/run.sh machine/test/message-start.test.js machine/test/message-start-core.test.js machine/test/message-start-evidence.test.js machine/test/connectors-contract.test.js machine/test/codex-lead-recovery.test.js` passed 73/73 on the follow-up code.
- Independent verification and full suite coverage of the follow-up are pending.

- An independent check of `ae688c6cb` confirmed the three new regressions were fixed, then found the idle sampler's legacy Codex placeholder and clock fixture regressed. Keep the explicit empty placeholder as positive evidence. Require empty continuation rows when the first row is actually blank. The combined targeted machine command now includes `machine/test/idle-backstop.test.js` and passed 96/96, including the unchanged ticking-clock fixture and the new occupied-composer checks.

### Verification after merging current main

The independent check of `03008fcea` against `d9cde24c8` passed the focused delivery checks. The full run on that revision was stopped after the machine suite exposed two lead-initialization regressions in `machine/test/lead-delivery-integration.test.js`. Both use an older Codex layout that displays the explicit placeholder below a blank prompt line. That exact two-row placeholder is now accepted when it has no authored text below it. The regression fixture checks both the legitimate empty screen and a screen with additional text below the placeholder. The targeted machine run including lead delivery integration, idle backstop, message-start route, core and evidence, connector contract, and Codex lead recovery passed 116/116. A fresh independent check and full run cover the final revision.


### Release candidate verification

Independent verification passed at `03008fcea` after integrating current main and again at `b72b8a870491f89dd656e228ae3865524c7df93d` after the two-row Codex placeholder correction. It confirmed the two previously failing lead integration cases, the fresh and retained draft guards, and the Claude manual-start and replacement-pane behavior.

The full run tested `b72b8a870491f89dd656e228ae3865524c7df93d`:

```text
commit b72b8a870491f89dd656e228ae3865524c7df93d
suite viewer-browser exit 0 seconds 1707
suite viewer-node exit 0 seconds 574
suite machine exit 1 seconds 962
suite test-support exit 0 seconds 85
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 19
suite install exit 0 seconds 87
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 34
```

The only failure was `machine/test/name-guard.test.js`, “tool names do not dispatch outside connectors.” The exact same assertion lists the Gemini provider checks at `viewer/pages/settings.js:2801` and `:2803` when run on unchanged comparison commit `d9cde24c89578f8395c4fee4fe29d673a27c2e06` with `bash machine/test/run.sh machine/test/name-guard.test.js`. The candidate’s browser suite passed 3,418 tests with 57 skips. The Node suite passed 3,093 tests. The full-run summary and baseline evidence are saved under `/tmp/wc-agent-messages-stuck-release-JDr3tt`.

The build resumed from saved commits and verifier reports when delivery holds blocked the handoffs. The lead verified the final repairs directly after the guarded build launch was refused. The precise causes of the original production stalls and the later unrecognized Antigravity terminal remain unconfirmed.
