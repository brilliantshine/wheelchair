# Map: terminal-free tools (incomplete)

Checked against `6e8bc8e52962489a2d3cfd5d64a0f07e22f0fef2`. This is not a planning-ready map. The partial source trace is in [terminal tool preparation](../../maps/terminal-free-tool-preparation.md); the earlier round's [map](../terminal-free-gaps/MAP.md) is historical and its line references require rechecking.

```text
start -> native selection -> native runner
                 | terminal -> tool preparation -> provider
```

The native branch returns before the terminal tool-preparation path, so native does not receive that path's project-server or Windows setup (`machine/service.js:2741-2756`). The partial area map records the terminal preparation order and current adapter entry points.

## Not checked

The mapping brief is not complete. Provider-specific terminal arguments, key propagation and sinks, approval and collisions, provider protocol support and lifecycle, shared execution, WSL cleanup and live checks, full launch-failure routing and presentation, CLI installation and updating, Kimi's installed steering capability, and test overlap require further tracing. The area map identifies the source already checked.
