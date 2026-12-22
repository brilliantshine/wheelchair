# Router

## Purpose
Wheelchair: an app that drives a coding feature from first idea through planning, review, building and verification, using AI agent sessions on one or more machines. Rules live in `protocol/`, per-feature state in `docs/plans/`, and running code in the directories below.

## Directories
- viewer/ — the hub app: Node server, thread/card/session logic, browser pages, agent CLIs (`card.js`, `wc.js`) and their tests
- machine/ — per-machine service that runs agent sessions in tmux, worktrees, hooks, tools, Windows bridge and native runners
- protocol/ — canonical rules every agent role follows: role files, card formats, plan templates, diagram and tool guides
- connectors/ — one connector per AI CLI (Claude, Codex, Antigravity, Kimi, Pi/OpenRouter): launch, login, transcript parsing and native runners
- docs/ — user guide, plan state per feature, code maps, design proposals and known issues
- test-support/ — test runners, test picker, full-run script, temp-folder handling, smoke and Mac CI checks
- install/ — one-command bootstrap, canonical-clone guard, old hook removal and installer fixtures
- codex/ — Codex login preflight and GPT model pins, with fixtures
- sensitivity/ — writer of the diagram-sensitivity block in each harness's global instruction file
- sudo-helper/ — root-owned helper that lets the user approve and run sudo commands from a private page
- secret-helper/ — Linux private credential broker, owner page, administrator setup and tests
- .github/ — Mac CI workflow

## Important Files
- install.sh — idempotent installer: harness wrappers, viewer dependencies, browsers, user services and the dial block
- AGENTS.md — agent entry point: layout, where to go, verification commands, test picker and full run
- CONTRIBUTING.md — conventions, sources of truth, editing rules and validation
- README.md — what wheelchair does and how to use it
- .gitignore — ignored dependencies, graphs, test output and scratch files
