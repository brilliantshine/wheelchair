# Verification 3 remediation

Checked commit `25cc2fa7e007102debf4700d95760b75e958d964`. The production ownership and receipt regressions and installed-CLI acceptance passed. One launch fixture issue remained.

```text
GAP: S1 Codex launch regression coverage — Nine existing project-tools tests still expect unconditional legacy `notify` arguments after hook selection became launch-scoped. The machine suite will fail on those assertions. — `connectors/codex/machine.js:498`, `machine/test/project-mcp-codex.test.js:10`. The targeted file exited 1 with 11 passed and 9 failed. At comparison commit `acd6f30b12e0d5fb4db7ca917f8f9e48e46e40ec`, it exited 0 with all 20 passed. [Target log](/tmp/wc-1000/35c122b53f50/wc-scratch-7iwAnm/project-mcp.log) · [Comparison log](/tmp/wc-1000/35c122b53f50/wc-scratch-7iwAnm/comparison-project-mcp.log)
```

| Task | Fix | Owner | Validation |
|---|---|---|---|
| T9 launch fixture coverage | Exercise the tool-only argv baseline and explicitly select each approved hook configuration to verify flag order and project redactions. | Sub-lead / GPT | 32 passed in the project-tools, structured launch, and connector contract suites. |

No production code changed in this remediation.
