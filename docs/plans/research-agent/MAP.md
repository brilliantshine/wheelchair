# Research agent: current code map

Checked against: `7b9a01e818d46163fe7336e9ae1d6c5e9fbdd426` (origin/main and worktree HEAD). Role-related paths are rechecked in [dedicated agent role runtime](../../maps/research-agent-runtime.md); older overlapping maps changed since their checked commits and their unrelated claims were not revalidated.

```text
lead or sub-lead -> session start -> role policy -> configured tier and provider
                 -> prompt, workspace and tools -> agent report -> starter and Agents
```

- Scouts are CLI built-in helpers on the caller's provider, configured through `other_agents.scout` and `scout-heavy`; they are not independently placed wheelchair sessions (`viewer/app/sessions.js:395`, `viewer/app/settings.js:259`). A dedicated research role needs an explicit start policy, its own protocol and a decision about who can start it (`viewer/app/sessions.js:138`, `viewer/app/sessions.js:148`, `machine/service.js:221`; `protocol/app/lead.md:74`, `protocol/app/sub-lead.md:131`).
- Independent tier and provider order follow from matching keys in `other_agents` and `provider_orders`; defaults, normalization, preferences and Settings rows all enumerate them. Reserve controls have an exact-key validator and existing-settings migration, so adding a hold-back key also requires migration (`viewer/app/settings.js:73`, `viewer/app/settings.js:304`, `viewer/app/settings.js:369`, `viewer/app/settings.js:448`; `viewer/app/routes.js:695`; `viewer/pages/settings.js:1030`, `viewer/pages/settings.js:2717`; `viewer/app/balancer.js:15`).
- Choose report semantics deliberately: card reporters require the `card.js` permission and machine card instructions; reviewer/verifier reporting is special-cased to transcript extraction. Include quiet tracking and, if desired, role-specific lessons and templates (`viewer/app/card.js:59`, `machine/service.js:217`, `viewer/app/sessions.js:515`, `viewer/app/quiet.js:3`, `viewer/app/settings.js:14`, `viewer/app/settings.js:214`). Agents generally displays role and result automatically, but abbreviation and thread lesson plurals are enumerated (`viewer/app/agents.js:122`, `viewer/pages/agents.js:58`, `viewer/pages/thread.js:3`).
- Workspace, sandbox and tools are independent choices: existing shared-worktree roles are enumerated by the hub, Codex only forces reviewer read-only, and shared tools and project MCP/tool access have separate allowlists (`viewer/app/sessions.js:913`, `connectors/codex/machine.js:162`, `viewer/app/sessions.js:466`, `machine/lib/project-mcp.js:9`, `machine/service.js:1089`). Update role and card protocol and the user guide alongside any behavior change (`protocol/app/cards.md:194`, `docs/guide/agents-and-models.md:7`, `docs/guide/settings.md:25`).

Not checked: all connector-specific sandbox and network behavior, every display path, and full regression-test coverage. See the linked map for the checked files and detailed flow.
