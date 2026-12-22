# Router

## Purpose
Per-CLI connectors: a manifest, a machine half and a hub half for each AI tool, with a registry that lists them.

## Directories
- claude/ — Claude Code connector: manifest, machine and hub halves, native runner checks
- codex/ — Codex connector, including managed and original turns, Stop evidence and step parsing
- agy/ — Antigravity connector, transcript input parser and model/quota selection
- kimi/ — Kimi Code connector
- pi/ — Pi/OpenRouter connector, its extension and tool-call guard

## Important Files
- index.js — the registry: list, find and load manifests and halves
- contract.js — required members, capability names and manifest validation
- common.js — helpers shared by machine halves: login folders, status, output scrub
- hub-common.js — transcript-parsing helpers shared by hub halves
- export.js — writes or checks `registry.json`
- registry.json — generated manifest registry for non-JavaScript callers
- native-stream.js — runner-only stream checks for native providers
- native-acp.js — runner-only ACP protocol checks for native providers
- message-start-evidence.js — shared evidence that a sent message started a turn
- README.md — connector contract and how the app calls each half
