# Wheelchair guide: map

Checked against `6388cdf1e9bcff6ff04d22aa256328ea439405a7` (origin/main and HEAD). Scope: instruction delivery, existing documentation, capability entry points and finish hooks. The older maps linked below have changed covered files since their recorded commits; their historical claims must not be used without rechecking.

```text
user asks -> lead or assistant receives role instructions -> reads guide on demand
  -> answers or starts work -> plan or small fix -> verify -> push and PR -> done -> check
```

## Delivery and audience

The hub selects settings layers and sends the machine a role, optional special `prompt_role`, and brief (`viewer/app/sessions.js:396`, `viewer/app/sessions.js:447`). The machine reads the role file and concatenates role-specific realism, repo law, card rules and layers; a normal `role_prompt` override bypasses that assembly (`machine/service.js:217`, `machine/service.js:220`). Lead, assistant and project lead all have actual role `lead`; the special two substitute their own role text, omit realism and repo law, and still receive both lead card files (`machine/service.js:223`). Other card-posters get shared cards; reviewer and verifier get none, and only lead/sub-lead/reviewer/verifier get realism. Project lead also receives project and read-only clone paths (`machine/service.js:217`, `machine/service.js:227`).

Composition writes the prompt before worktree creation (`machine/service.js:940`); Claude and OpenRouter pass the file to their CLI (`connectors/claude/machine.js:89`, `connectors/pi/machine.js:142`), whereas GPT, Antigravity and Kimi receive a first message instructing them to read it (`connectors/codex/machine.js:193`, `connectors/agy/machine.js:171`, `connectors/kimi/machine.js:317`). The brief is separately included in that first message for these connectors. Aside turns use a separate route and prompt (`machine/lib/aside-turns.js:97`). Settings layers include role-scoped templates, lessons, style and scout instructions subject to their conditions (`viewer/app/settings.js:244`). A project lead excludes templates and lessons (`viewer/app/settings.js:245`).

A pointer in each of `protocol/app/lead.md`, `project-lead.md`, and `assistant.md` would target exactly those three role texts; they can read a guide from the wheelchair `<root>` on demand, including the personal assistant whose working folder is not a project (`protocol/app/assistant.md:3`, `machine/service.js:226`). Alternatively, condition composition on the ordinary lead or either special prompt role and inline a repo-owned file; test the override and all transports explicitly. These are design options inferred from the cited paths, not existing delivery of a guide. Conditional reads elsewhere already exist: lead reads tool guidance for tool requests and artifact schema for drawings (`protocol/app/lead.md:17`, `protocol/app/lead.md:1148`); templates are read during planning (`protocol/app/lead.md:273`). Project lead is restricted to project-scoped actions and reads its refreshed copy; personal assistant is cross-project and can inspect or change permitted settings, but neither edits projects (`protocol/app/project-lead.md:5`, `protocol/app/project-lead.md:14`, `protocol/app/assistant.md:3`, `protocol/app/assistant.md:31`).

Historical detail: [instruction delivery](../../maps/project-instruction-delivery.md), [assistant runtime](../../maps/personal-assistant-runtime.md), [assistant and project flow](../../maps/project-assistant-flow.md); the warnings in those maps identify current rechecks and remaining stale material.

## Documentation and capability inventory

README is an onboarding and user workflow overview, including installation, handoff, navigation, plan artifacts and tools (`README.md:22`, `README.md:97`, `README.md:126`, `README.md:144`, `README.md:160`, `README.md:175`). It says the user merges every PR (`README.md:121`), but current lead rules explicitly allow app auto-merge (`protocol/app/lead.md:550`); this is a concrete stale claim. `CONTRIBUTING.md:10` establishes protocol as canonical rules, plans as feature state, and AGENTS files as routers; its editing rules require one home per rule and source-grounded prose (`CONTRIBUTING.md:35`). Root and directory AGENTS route readers to owners (`AGENTS.md:18`, `protocol/AGENTS.md:10`, `viewer/AGENTS.md:9`, `machine/AGENTS.md:6`). `docs/known-issues.md:1` records specific known test failures; `docs/maps/` and `docs/plans/` are evidence and historical feature state, not general rules (`protocol/app/mapper.md:31`, `CONTRIBUTING.md:13`). `protocol/tools.md:1`, `protocol/diagrams.md:1`, and `protocol/artifacts.md:1` cover folder tools, diagram decisions and graph format respectively; role files provide the workflow's agent-facing detail (`protocol/app/AGENTS.md:11`).

| Capability and scope | Authoritative entry points |
|---|---|
| Thread creation, worktrees, small fixes and planned feature lifecycle | `viewer/app/threads.js:64`; `protocol/app/lead.md:186`; `protocol/app/lead.md:258`; `protocol/app/lead.md:497` |
| Cards, user decisions, agent messages and results | `protocol/app/cards.md:1`; `protocol/app/cards-lead.md:1`; `viewer/app/cards.js:119`; `viewer/app/card.js:29` |
| Plan modes thorough, two-part and proof-of-concept | `protocol/app/lead.md:311`; `protocol/app/lead.md:560` |
| Full, quick and skip verification, with different gates | `protocol/app/lead.md:152`; `protocol/app/verifier.md:1` |
| Sessions, roles, provider/account placement and settings | `viewer/app/sessions.js:338`; `viewer/app/balancer.js:1`; `viewer/app/settings.js:73`; `connectors/README.md:1` |
| Project and folder tools, keys and provider limits | `README.md:175`; `protocol/tools.md:1`; `machine/lib/folder-tools.js:1`; `machine/lib/project-mcp.js:1` |
| Multi-repo projects and PRs | `viewer/app/multi-repo.js:1`; `machine/lib/multi-repo.js:1`; `protocol/app/lead.md:734` |
| Stubs and follow-ups | `protocol/app/lead.md:983`; `viewer/app/threads.js:123`; `protocol/app/lead.md:560` |
| Export/import handoffs and recovery | `README.md:126`; `viewer/app/handoff.js:1`; `viewer/app/handoff-import.js:1` |
| Auto-merge after check, subject to gates | `viewer/app/cards.js:358`; `viewer/app/auto-merge.js:22` |
| Personal assistant and project lead | `protocol/app/assistant.md:1`; `protocol/app/project-lead.md:1`; `viewer/app/assistant-actions.js:8`; `viewer/app/project-lead-actions.js:20` |
| Asides, diagrams, mockups and pictures | `README.md:149`; `protocol/app/aside.md:1`; `protocol/app/lead.md:1014`; `protocol/artifacts.md:1` |
| Root commands through sudo cards and separate helper | `protocol/app/lead.md:969`; `machine/lib/sudo.js:1`; `sudo-helper/AGENTS.md:1` |
| Windows bridge and project tools | `README.md:61`; `README.md:87`; `machine/AGENTS.md:25` |
| Settings, appearance, assistant and project lead toggles | `viewer/app/settings.js:73`; `viewer/app/assistant.js:31`; `viewer/app/project-lead.js:135`; `viewer/app/theme.js:1` |

## Finish and update placement

A small fix is committed and checked before push and PR (`protocol/app/lead.md:199`, `protocol/app/lead.md:212`). A planned build commits `status: done` after the sub-lead stops, then pushes and opens a PR, waits for readiness, posts `done` and follows Check it yourself (`protocol/app/lead.md:544`). Multi-repo pushes and opens PRs only for changed members (`protocol/app/lead.md:734`). After `done`, later fixes have their own path (`protocol/app/lead.md:570`). The card handler stores `done`, but starts auto-merge only after a `check` card (`viewer/app/cards.js:314`, `viewer/app/cards.js:358`); the auto-merge path requires enabled setting, matching head, eligible verification and additional checks (`viewer/app/auto-merge.js:22`).

A guide upkeep instruction in the lead's pre-verification work or planned Spec could make updates part of the verified PR; placing it only after `done` is too late for the initial PR, and changing files after verification can affect head coverage (`protocol/app/lead.md:178`, `protocol/app/lead.md:548`). Small fixes, planned work, later repairs and multi-repo would need explicit coverage if the desired rule applies to all. This is an inference from these paths; no general finish hook that updates documentation was found in the inspected lead and card paths.

Not checked: complete behavior of every capability or its tests, live provider-native instruction discovery, all finish paths and external GitHub hooks, every documentation file, or exact effects of a proposed implementation.
