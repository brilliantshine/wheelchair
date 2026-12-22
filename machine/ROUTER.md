# Router

## Purpose
The per-machine session service (`wheelchair-machine`): starts and drives agent CLIs in tmux, owns worktrees and git writes, receives hooks, runs tools, and talks to the hub.

## Directories
- lib/ — service libraries: input delivery, Archive, tools and keys, comparisons, Windows bridge, screens, planning and native runners
- templates/ — script and server folder-tool templates
- test/ — isolated fakes and service tests; never touches live tmux or service state

## Important Files
- service.js — the HTTP service: session registry, tmux and git boundary, worktrees, routes
- AGENTS.md — authoritative map of machine files, ownership and tests
- API.md — hub-to-machine and agent-to-machine route contract
- hook.sh — CLI hook entry point that hands payloads to `lib/hook-in.js`
- statusline.sh — Claude status line and throttled usage delivery
- update-runner.js — detached self-update runner with git safety checks
- native-control.js — local inspection and Codex terminal takeover for native sessions
- native-inventory.js — read-only checks of native process drain, holds and deliveries
