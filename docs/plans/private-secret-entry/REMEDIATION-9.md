# Verification remediation 9

Checked commit `3326b5f8402797a31d7f054e7fb5851045842806`. Both verifiers confirmed the full-run branch failures were fixed in the picked test files. Gemini passed. GPT found a new missing-bridge condition when valid project overrides nearly fill the Codex launch budget.

## Finding

- GAP: Spec §2, independent Linux MCP bridge — A valid `.mcp.json` near Codex’s launch-size limit can crowd out `wheelchair-private-tools`. The isolated launch retained the project server, omitted the machine bridge, and put `wheelchair-private-tools: left out on Codex: over Codex's launch size limit` in the project-tool report. [Launch probe](/tmp/wc-1000/b3c72973afa9/wc-scratch-eNaKIc/launch-probe.log) · [Codex launch budget](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-a4102d8f545b-verifier-17/connectors/codex/machine.js:219) · [Project-tool report](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-a4102d8f545b-verifier-17/machine/service.js:945)

## Work

| Gap | Task | Objective |
|---|---|---|
| 1 | T20 | Always retain the machine-owned Linux MCP bridge when Codex’s ordinary project or folder entries reach their launch budget. Preserve existing project warning semantics. |
