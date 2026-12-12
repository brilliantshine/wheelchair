---
slug: lead-message-recovery
date: 2026-12-11
implemented-by: Claude Sonnet 5.5 workers (Standard), GPT-6.2 Sol sub-lead (integration)
verified-by:
  - round: 1
    lane: Claude Opus 5.5
    checks: Claude and GPT implementation
  - round: 1
    lane: GPT-6.2 Sol
    checks: Claude and GPT implementation
  - round: 2
    lane: Claude Opus 5.5
    checks: Claude and GPT implementation and remediation
  - round: 2
    lane: GPT-6.2 Sol
    checks: Claude and GPT implementation and remediation

---

# Completion Report — Prevent lead messages from stalling

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| §1. Claude transcript receipt matching | this run | `connectors/claude/machine.js:110` matches exact or four-space-expanded text and retains the digest-only fallback. `:736`, `:753` and `:768` gate new candidates, with the existing claimed offsets and linked-consumption rules. | `machine/test/lead-input.test.js` exercises normalization, provenance, competing candidates, linked steer and inline receipt proof. Its enrolled HTTP replay verifies the receipt settles without new pane input. |
| §2. Non-lead queue independence | this run | `viewer/app/sessions.js:1358` restricts the other-lead hold to lead targets. The per-target foreign head is still enforced at `:1331` and `:1359`. | `viewer/test/app-durable-delivery-admission.test.js:590` checks a worker can advance while the lead receipt is pinned. The Spec's viewer tests exercise restart and succession fences, prompt holds, and Archive. |
| §3. Picker recognition and live input checks | this run | `connectors/codex/machine.js:51` recognizes the bounded picker. `machine/lib/activity.js:50` classifies it for idle monitoring. `machine/lib/lead-input.js:840`, `:887` and `:1022` guard the three live checkpoints. `connectors/codex/machine.js:657` enables evidence-only Enter handling and `machine/lib/lead-input.js:1035` preserves the submitted receipt after an uncertain Enter. | The Spec's machine checks use upstream-derived captures and fake tmux to cover ordinary and Send now admission, the three picker checkpoints, positive receipt replay without resending, stale generations, long pastes, and Archive. |
| §3. Scoped Back in Agents | this run | `machine/lib/lead-terminal.js:249` publishes the visible Back identity, `:837` validates it, and `:1014` recaptures before Escape. `machine/service.js:5943` supplies the rendered row with scrollback. Picker opens and clears are excluded from permission relays. `viewer/pages/term-view.js:99` and `:281` expose and dispatch Back through the same scoped terminal path. | `machine/test/lead-terminal.test.js:1562` and subsequent picker tests exercise zero keys on stale, offscreen, mismatched, unscoped and Archive paths, plus ordinary permission lifecycle. The browser spec checks the visible Back control and recorded request scope in Chromium and Firefox. |
| §4. Guidance and contracts | this run | `viewer/app/delivery-checks.js:18` uses receipt-aware inspection and evidence guidance. `docs/guide/threads.md:72`, `docs/guide/agents-and-models.md:72` and the guide index explain the picker and queue. `machine/API.md:28`, `:37` and `viewer/app/API.md:55` describe the terminal contract. | Checked the guide against the integrated code and remapped affected source citations from the comparison tree. The viewer idle tests exercise the guidance and existing prompt holds. |

## Deviations from plan

None. The integrated fixture for ordinary buffered retry now proves Enter was withheld before retrying. The fixtures that make an Enter call fail exercise evidence-only settlement separately.

## Routers

The connector router documents the picker observation and the optional evidence-only Enter capability. File ownership did not move.

## Validation evidence

Check Once Built had no rows. The acceptance checks and integrated runs used checked-in synthetic transcripts, terminal captures, isolated services, and fake tmux.

Machine command on `392a390ca`:

```text
$ bash machine/test/run.sh machine/test/codex-lead-recovery.test.js machine/test/lead-input.test.js machine/test/lead-terminal.test.js machine/test/lead-delivery-integration.test.js machine/test/lead-send-now-evidence.test.js machine/test/idle-backstop.test.js machine/test/name-guard.test.js
# tests 122
# pass 121
# fail 1
```

Exit 1 came from `tool names do not dispatch outside connectors`. The exact same assertion at the comparison commit `5f5ef6a524c7c559560e5d37ced7a71830df3384` reports the same two existing Gemini checks at `viewer/pages/settings.js:2801` and `:2803`. The isolated baseline rerun of `machine/test/name-guard.test.js` exited 1 with one pass and that one failure.

Viewer checks on the integrated viewer code at `6bdbaffa4`:

```text
$ npm --prefix viewer test -- test/app-durable-lead-delivery.test.js test/app-durable-delivery-admission.test.js test/app-lead-receipt-limits.test.js test/app-idle-backstop.test.js test/app-lead-succession.test.js test/app-lead-succession-routing.test.js test/app-archive-confirmed.test.js
# tests 186
# pass 186
# fail 0

$ npm --prefix viewer run test:browser -- test/app-terminal-controls.spec.js
18 passed (59.9s)
```

Both viewer commands exited 0. The browser command ran in Chromium and Firefox.

### Full run and later checks

Both independent verifiers passed `2c4148c0c00f8cea344c241cc25988481d1e6b38` on attempt 2. Each reran the seven-file machine Spec command (122 pass, the one baseline name-guard failure), the seven-file viewer Node command (186 pass), the terminal browser command (18 pass in Chromium and Firefox), and the connector contract test (10 pass). The five prior gaps did not recur.

The full runner exited 1 on the verified commit. Its complete summary follows.

```text
commit 2c4148c0c00f8cea344c241cc25988481d1e6b38
suite viewer-browser exit 1 seconds 1719
suite viewer-node exit 0 seconds 614
suite machine exit 1 seconds 931
suite test-support exit 0 seconds 85
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 18
suite install exit 0 seconds 85
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 36
```

The machine suite reproduced the baseline `machine/test/name-guard.test.js` failure **tool names do not dispatch outside connectors** on `5f5ef6a524c7c559560e5d37ced7a71830df3384`. The isolated comparison invocation `bash machine/test/run.sh machine/test/name-guard.test.js` exited 1 with the same `ERR_ASSERTION` and the same `viewer/pages/settings.js:2801` and `:2803` findings. Both independent verifiers reproduced it as well.

The full browser suite reported eight waiting-line failures in `test/app-accounts.spec.js` and one Chromium timeout in the committed-graph arrow check in `test/browser.spec.js:2158`. Running `npm --prefix viewer run test:browser -- test/app-accounts.spec.js test/browser.spec.js --workers 6` on comparison commit `5f5ef6a524c7c559560e5d37ced7a71830df3384` exited 1 with 259 passing and the same nine failures. In both browsers the waiting-line assertion expected a time starting with a digit and received a day-prefixed time after midnight. The graph assertion reported the same 60,000 ms timeout on the comparison commit. The candidate graph check also passed in a separate focused run in Chromium and Firefox.

The complete run covers the exact verified commit under the repository's baseline failure rule.

Focused checks on later commits: none.

## Known gaps / residual risks

An unresolved Codex Enter keeps the lead queue waiting for evidence. The existing composer and terminal can be inspected and the picker can be closed. The dependent follow-up covers additional receipt recovery.

## Remediation rounds

### Remediation 1

On `8d4750dbee9d1be52dc78009a5e65fb15aafc1ac`, Claude Opus 5.5 reported PASS and GPT-6.2 Sol reported FAIL. The five confirmed gaps are recorded in [REMEDIATION-1.md](REMEDIATION-1.md).

- The displayed Back row is mapped onto the history frame only when the live pane matches its suffix. The request retains the live pane row. A changed selection or moved action row advances the picker epoch. A partial redraw removes Back and invalidates the earlier identity. The fake machine HTTP replay confirms that the unchanged picker accepts scoped Escape with scrollback and refuses stale or mismatched frames with zero extra keys.
- A fresh blocked verdict refreshes the existing stuck-screen card when a receipt becomes unresolved. The same card now gives inspection and evidence-waiting guidance.
- The connector contract accepts an omitted or boolean `leadInputEnterEvidenceOnly` and rejects other types.
- The concurrent machine run hit a test fixture port collision. The affected fixture now binds port zero and reads the bound address. The same machine command reran on `5f32f7e4d`.

```text
Machine Spec command: exit 1, 123 tests, 122 pass, 1 fail
Viewer Node Spec command: exit 0, 186 tests, 186 pass, 0 fail
Terminal browser Spec command: exit 0, 18 passed (1.4m)
bash machine/test/run.sh machine/test/connectors-contract.test.js: exit 0, 10 tests, 10 pass, 0 fail
```

The machine rerun's sole failure was the exact same baseline name-guard assertion on `viewer/pages/settings.js:2801` and `:2803`. Both verifier lanes used the approved tests and configured comparison commit. The remediation ran directly in the feature worktree because the comparison launch expects the active build task list while the thread has verification progress.
