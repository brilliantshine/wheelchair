# Verification 9 · project-lead attachments

Checked commit `a42bdc735a63f1f37b2ca3743a4092c10e7d0a91`. GPT returned FAIL and Gemini returned PASS. Both reports are below as received.

## Disposition

- **File path in tool steps:** outside the plan. The lead answered question `41b31e1d-743e-4227-976d-b6083cc71295`: the Pi rule covers Wheelchair's delivery projection, meaning the queued and sent message, structured file links, reply and notices. The path in the expanded details of the agent's own Read call is existing shared tool-step behavior. `toolDetail` and `makeTool` in `connectors/hub-common.js` are unchanged from the comparison commit `16bca475165285b189c210b9c828c1637c15b5fe`.
- **Hidden message text in the full response's sent list:** a rare path, recorded in PLAN.md Accepted Risks. Attached files are sent as `chat` or `input`, so the app never writes the state the probe created by editing the saved record. The recorded publication rules are unchanged.

With both settled, no gap remains and attempt 9 passes.

## GPT report

COMMIT: a42bdc735a63f1f37b2ca3743a4092c10e7d0a91  
VERDICT: FAIL

GAP: Pi attachment delivery — With **Tool steps → Show**, a normal Pi `read` of an attachment exposes its machine-local upload path in both full and compact chat. Authenticated probes using the installed Pi 1.5.2 editor reproduced this on all four reads for both direct Send and attributed handoff. The original message, file links, and reply stayed intact. [Tool-call projection](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-e2825bec7f77-verifier-17/connectors/pi/hub.js:142) · [Direct Send log, exit 1](/tmp/wc-1000/55c4c2384055/wc-scratch-TP06fU/pi-attachment-read.log) · [Handoff log, exit 1](/tmp/wc-1000/55c4c2384055/wc-scratch-TP06fU/pi-handoff-read.log)

GAP: Pi publication visibility — For a receipt recorded as `replies` or `private`, full chat still exposes the hidden input in `thread.sent`. The probe extended the checked-in publication fixture to inspect the entire response. Both settings suppressed the input in the timeline and exposed it in the full response metadata. [Full chat projection](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-e2825bec7f77-verifier-17/viewer/app/chat.js:609) · [Probe log, exit 1](/tmp/wc-1000/55c4c2384055/wc-scratch-TP06fU/pi-publication-read.log)

The attempt 8 whitespace regression passed with the installed Pi editor. Direct Send and handoff preserved exact text, ordered file links, attribution, and replies through receipt settlement. Handoff replay after a hub restart reused the receipt without a second submission. C1 passed. Opening the popup first preserved the safe edit in full chat and kept Send disabled until the pause was resolved. HTTP checks used isolated test servers.

| Check | Exit | Result |
|---|---:|---:|
| Spec browser command, including C1 | 0 | [62 passed](/tmp/wc-1000/55c4c2384055/wc-scratch-TP06fU/browser.log) |
| Spec hub command | 0 | [202 passed](/tmp/wc-1000/55c4c2384055/wc-scratch-TP06fU/hub.log) |
| Spec machine command | 0 | [31 passed](/tmp/wc-1000/55c4c2384055/wc-scratch-TP06fU/machine.log) |
| `test/app-assistant-popup.spec.js` retry | 0 | [86 passed](/tmp/wc-1000/55c4c2384055/wc-scratch-TP06fU/popup.log) |
| `test/app-project-lead.spec.js` retry | 0 | [44 passed](/tmp/wc-1000/55c4c2384055/wc-scratch-TP06fU/lead.log) |
| Installed Pi editor and transcript tests | 0 | [18 passed](/tmp/wc-1000/55c4c2384055/wc-scratch-TP06fU/pi.log) |
| Connector, Codex transcript, chat, and publication checks | 0 | [109 passed](/tmp/wc-1000/55c4c2384055/wc-scratch-TP06fU/provider.log) |
| Handoff, lookup, and CLI checks | 0 | [22 passed](/tmp/wc-1000/55c4c2384055/wc-scratch-TP06fU/extended.log) |
| Draft and archive browser checks | 0 | [9 passed](/tmp/wc-1000/55c4c2384055/wc-scratch-TP06fU/draft-archive.log) |

The comparison commit was `16bca475165285b189c210b9c828c1637c15b5fe`. The name guard exited 1 with only the two comparison-confirmed findings at `viewer/pages/settings.js:2801` and `:2803`. The legacy gallery case was outside this rerun. [Name-guard log](/tmp/wc-1000/55c4c2384055/wc-scratch-TP06fU/name.log)

The picker base was `288b4e858912ba86fd3a00949447e098195921f0`. It selected whole suites only for viewer Node, viewer browser, machine, test support, sensitivity, Codex, install, and the sudo-helper and secret-helper unit and installer checks. The full run remains with the starter. The worktree was clean at the end of verification.

## Gemini report

COMMIT: a42bdc735a63f1f37b2ca3743a4092c10e7d0a91
VERDICT: PASS

Verified `docs/plans/project-lead-attachments/PLAN.md` against `docs/plans/project-lead-attachments/COMPLETION.md` (attempt 9). The worktree is clean (`git status --short` empty).

### Picker and full run
- **Picker base:** `288b4e858912ba86fd3a00949447e098195921f0`
- **Comparison commit:** `16bca475165285b189c210b9c828c1637c15b5fe`
- **Picked commands (`node test-support/pick-tests.js --base 288b4e858912ba86fd3a00949447e098195921f0 --head a42bdc735a63f1f37b2ca3743a4092c10e7d0a91`):** selected only whole suites (`viewer-node`, `test:browser`, `machine/test/run.sh`, `test-support`, `sensitivity/test/run.sh`, `codex/test/run.sh`, `install/test/run.sh`, `sudo-helper/test`, `sudo-helper/test/install-test.sh`, `secret-helper/test`, `secret-helper/test/install-test.sh`). Those whole suites were skipped per `Full run: by the starter`; every Spec validation command, retry-brief command, C1, and targeted Pi/Codex/handoff/draft/connector check was run directly.

### Key checks & code audit
- **Pi attachment delivery (T24, attempt-8 gap):** Audited `connectors/pi/hub.js`, `connectors/contract.js`, `viewer/app/chat.js`, `viewer/app/chat-sent.js`, `viewer/app/sessions.js`, and `viewer/test/helpers/pi-editor.js` against the installed `pi` 1.5.2 (`/home/collin/.local/bin/pi`) `@earendil-works/pi-tui/dist/components/editor.js` (`handlePaste` / `submitValue`) and `interactive-mode.js` (`setupEditorSubmitHandler`). `viewer/test/helpers/pi-editor.js` imports the installed Pi 1.5.2 `Editor`, verifies `piVersionStatus`, and fails as blocked if missing or unsupported; `machine/service.js:4177` uses `tmux paste-buffer -p -d`. `normalizeFileInput` matches tmux + Pi's paste/submit normalization, binds native rows only when the private per-delivery `wc-pi-<48 hex>` token and thread/machine/session/instance checks uniquely match, redacts known references across the full public chat response (`viewer/app/chat.js:150-181,650`), honors saved publication hashes, keeps old receipts readable without identity, and keeps all Pi-specific logic behind the connector contract (`machine/test/name-guard.test.js` reports only the two comparison-confirmed `viewer/pages/settings.js:2801` and `:2803` lines).
- **Check Once Built (C1):** Verified in `viewer/test/app-project-lead.spec.js:1408` and passed both in the full Spec browser run and standalone (`1 passed`).
- **Ownership & Repo Law (`CONTRIBUTING.md` at `16bca475165285b189c210b9c828c1637c15b5fe`..`HEAD`):** Confirmed single-owner placement (`viewer/app/project-lead-attachments.js`, `viewer/app/project-lead-handoffs.js`, `viewer/app/project-lead-attachment-history.js`, `viewer/pages/project-lead-draft.js`, `connectors/pi/hub.js`), synchronized routers (`machine/AGENTS.md`, `viewer/AGENTS.md`, `connectors/README.md`), API docs (`machine/API.md`, `viewer/app/API.md`), guide/index (`docs/guide/assistant-and-project-lead.md`, `docs/guide/README.md`) with verified `Source:` line citations, no unauthorized `CONTRIBUTING.md` edits, and no forbidden committed paths.

### Commands run
1. **Spec machine command:** `bash machine/test/run.sh machine/test/upload-source-integration.test.js machine/test/upload-source.test.js machine/test/project-lead.test.js`
   ```text
   exit 0
   1..31
   # tests 31
   # pass 31
   # fail 0
   ```
2. **Spec hub command:** `npm --prefix viewer test -- test/project-lead.test.js test/project-lead-known-paths.test.js test/app-uploads-archive.test.js test/protocol-rules.test.js`
   ```text
   exit 0
   1..202
   # tests 202
   # pass 202
   # fail 0
   ```
3. **Spec browser command (also covers retry-brief `test/app-project-lead.spec.js` and C1):** `npm --prefix viewer run test:browser -- test/app-project-lead.spec.js test/app-diagrams-uploads.spec.js test/app-take-back.spec.js`
   ```text
   exit 0
   62 passed (2.9m)
   ```
4. **Retry-brief assistant popup command:** `npm --prefix viewer run test:browser -- test/app-assistant-popup.spec.js`
   ```text
   exit 0
   86 passed (6.1m)
   ```
5. **Pi attachment delivery & coordinates (installed Pi 1.5.2 editor):** `npm --prefix viewer test -- test/pi-project-lead-delivery.test.js test/pi-chat-coordinates.test.js`
   ```text
   exit 0
   1..18
   # tests 18
   # pass 18
   # fail 0
   ```
6. **Focused Pi, Codex, chat, handoff, lookup & CLI tests:** `npm --prefix viewer test -- test/pi-project-lead-delivery.test.js test/pi-chat-coordinates.test.js test/connectors-chat-coords.test.js test/app-chat.test.js test/app-chat-sent.test.js test/app-chat-codex-tail.test.js test/project-lead-handoffs.test.js test/project-lead-attachment-history.test.js test/project-lead-cli-attachments.test.js`
   ```text
   exit 0
   1..149
   # tests 149
   # pass 149
   # fail 0
   ```
7. **Draft store & archive handoff browser tests:** `npm --prefix viewer run test:browser -- test/project-lead-draft.spec.js test/app-archive-handoff.spec.js`
   ```text
   exit 0
   9 passed (5.4s)
   ```
8. **Dedicated C1 check:** `npm --prefix viewer run test:browser -- test/app-project-lead.spec.js --grep 'C1: legacy paused draft'`
   ```text
   exit 0
   1 passed (10.5s)
   ```
9. **Machine Pi & connector contract tests:** `bash machine/test/run.sh machine/test/connectors-contract.test.js machine/test/pi*.test.js`
   ```text
   exit 0
   1..52
   # tests 80
   # pass 80
   # fail 0
   ```
10. **Connector name-guard check:** `bash machine/test/run.sh machine/test/name-guard.test.js`
    ```text
    exit 1
    not ok 2 - tool names do not dispatch outside connectors
    + [
    +   "viewer/pages/settings.js:2801: if (thirdPartyIndex !== -1 && providers.some(([p]) => p === 'gemini')) {",
    +   "viewer/pages/settings.js:2803: const geminiIndex = providers.findIndex(([p]) => p === 'gemini');"
    + ]
    ```
    Matches the exact comparison-commit baseline (`16bca475165285b189c210b9c828c1637c15b5fe`); zero new violations.
