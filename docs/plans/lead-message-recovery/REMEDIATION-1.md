# Remediation 1 — lead message recovery

Both verifiers checked `8d4750dbee9d1be52dc78009a5e65fb15aafc1ac`. Claude Opus 5.5 reported PASS. GPT-6.2 Sol reported FAIL and reproduced five gaps below. All are in normal use or required by the repository.

## Gap list (verbatim)

```text
GAP: §3 scoped Back with scrollback — Agents requests 2,000 history lines, so the displayed action row is relative to the capture with history. Key validation compares it with the row from a capture without history. With two history lines and an unchanged picker, the displayed row was 12, the live row was 10, and Escape returned `409 selected_action_row_mismatch` with zero keys sent — `viewer/pages/agents.js:88`, `machine/service.js:611`, `machine/service.js:5923`, `machine/lib/lead-terminal.js:840`. [Replay](</tmp/wc-1000/a2703076e5b3/wc-scratch-QxsNjq/back-frame-replay.log>)
GAP: §3 exact live picker content — The content digest strips the selected-row marker. A Back request captured with choice 1 selected still dispatched Escape after the pane changed to choice 2, using the same ID, epoch and action row — `connectors/codex/machine.js:68`, `connectors/codex/machine.js:82`, `machine/lib/lead-terminal.js:843`. [Replay](</tmp/wc-1000/a2703076e5b3/wc-scratch-QxsNjq/back-live-replay.log>)
GAP: §3 partial picker snapshot — When a recognized picker loses its footer, the snapshot retains the prior `Back` action with `action_visible: true`. The live guard refuses Escape, but the snapshot still offers the stale action — `machine/lib/lead-terminal.js:241`, `machine/lib/lead-terminal.js:582`, `viewer/pages/term-view.js:103`. [Replay](</tmp/wc-1000/a2703076e5b3/wc-scratch-QxsNjq/back-frame-replay.log>)
GAP: §4 unresolved receipt guidance — An already-open draft card keeps advising **clear or send it** after a receipt becomes unresolved and a fresh blocked verdict arrives. This can follow **Send now**, which can bypass the existing stuck-screen hold — `viewer/app/delivery-checks.js:15`, `viewer/app/delivery-checks.js:18`, `viewer/app/sessions.js:1341`. [Replay](</tmp/wc-1000/a2703076e5b3/wc-scratch-QxsNjq/draft-card-replay.log>)
GAP: repo law CONTRIBUTING.md:5 — The connector router requires new optional members to be listed in `contract.js`. `leadInputEnterEvidenceOnly` is exported and documented, but the contract omits it and accepts a string in place of the boolean — `connectors/README.md:383`, `connectors/codex/machine.js:657`, `connectors/contract.js:24`.
```

## Tasks

- T5 (tricky, Standard Claude) addresses the three Back failures as one terminal change. Use canonical live row coordinates, project the display row into scrollback, include current selection in identity, and retire stale actions on partial or changed frames. Own Codex observation, machine terminal and pane route, both API contracts and machine fixtures. Run the Spec terminal and browser checks.
- T6 (tricky, Standard Claude) refreshes a previously opened stuck-screen card when new evidence changes safe draft guidance. Own hub idle verdicts and its focused viewer test. Run the Spec viewer command.
- T7 (tricky, Light GPT) validates the optional connector capability type in the connector contract and tests rejection of an invalid type. Own the connector contract and its machine test. Run the connector contract test.

The starter independently reproduced the failed configured-history Back call and partial redraw before any changes. It sends zero tmux keys and returns 409 for the unchanged live picker, then shows Back for the partial frame.
