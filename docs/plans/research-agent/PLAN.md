---
slug: research-agent
status: ready-for-review
created: 2026-12-01
---

# Dedicated research agent

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

None.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Skip mockups (no designer session). | UI changes are single rows/checkboxes/options added to existing Settings lists and Agents badges, with no new screens or layouts. | defaulted |
| 2 | Role identifier is `researcher`; UI label in Settings → Models is **Research**; Agents abbreviation is `Res`; thread lesson plural is `researchers`. | Matches existing noun pattern (`reviewer`, `verifier`, `mapper`, `designer`, `worker`) and short Settings labels (**Code mapping**, **Mockups**, **Checker**). | defaulted |
| 3 | Research agent reports via its final assistant message (transcript-based delivery, like reviewer and verifier) rather than `card.js result`. | Lighter models are more reliable when their final response is the report itself, without needing to format JSON and invoke `card.js`; also keeps the role strictly read-only. | defaulted |
| 4 | Research agent runs in the thread's worktree as read-only (no code edits, no git writes, Codex sandbox forced to `read-only` like reviewer), and multiple researchers may run in parallel per thread. | Matches IDEA.md's non-goal against code edits/commits while letting a starter fan out independent research questions. | defaulted |
| 5 | Include `researcher` in `ROLES` (behavior templates, lessons with `lead` as saver), `held_back` (default `true`, with saved-settings migration like `designer`), and quiet tracking. | Keeps the new role consistent with every other configured role in Settings and usage balancing. | defaulted |
| 6 | Both thread leads and build sub-leads can start and stop `researcher` sessions. | Both roles run into broader research questions during planning, triage, and builds. | user |
| 7 | Give `researcher` access to project tools (`shared_tools_repo` and project MCP/tools). | Broader research benefits from project-configured web, doc, or API lookup tools. | user |
| 8 | Default model tier is `light` and default provider order is `worker` in Settings → Models. | Matches the goal of a lighter, faster model while saving lead capacity. | user |
| 9 | Agents abbreviation in `viewer/pages/agents.js` is `RS` (matching the 1–2 letter style where `R` is already `reviewer`), and both `lead` and `sub-lead` can keep/save lessons for `researcher`. | `roleShort` uses 1–2 letter codes (`L`, `SL`, `W`, `M`, `D`, `V`, `R`); both callers that start `researcher` can save lessons for it. | defaulted |
| 10 | Omit `researcher` from `ROLE_REALISM` and `ROLE_REPO_LAW` in `viewer/app/settings.js` and `machine/service.js`. | Researchers do not edit code or judge specs/PRs, and omitting extra rule files keeps prompts leaner for light models. | defaulted |

## Spec

### 1. Role definition, session lifecycle, and reporting (`viewer/app/sessions.js`, `viewer/app/quiet.js`, `viewer/app/card.js`)

- **Role registration:** Add `'researcher'` to `SESSION_ROLES` in `viewer/app/sessions.js`.
- **Who can start and stop:**
  - Add `'researcher'` to `ALLOWED_START.lead` and `ALLOWED_START['sub-lead']` in `viewer/app/sessions.js`.
  - Both `lead` and `sub-lead` start it with `wc.js session start --role researcher --tier top --brief-file <path> --attempt <id> --title "<title>"`.
  - Multiple `researcher` sessions may run in parallel in one thread (each gets a unique session name `wc-<thread>-researcher`, `wc-<thread>-researcher-2`, etc., via existing naming logic).
  - `--round` remains reviewer-only; `--effort` remains sub-lead worker-only; `--provider` / `--not-provider` remain restricted to `worker`, `reviewer`, and `verifier` (per `viewer/app/balancer.js`).
  - Existing `stopSession` rules in `viewer/app/sessions.js` already allow the starter, a replacement lead/sub-lead of the same role, or the lead to stop any started non-lead session; no special-case stop bypass is needed.
- **Workspace & tools dispatch:**
  - In `sessionRequest` (`viewer/app/sessions.js`), include `'researcher'` in the shared-worktree role list (`['mapper', 'designer', 'reviewer', 'sub-lead', 'researcher']`) so it runs in `thread.worktree` on `thread.branch` (multi-repo threads pass the same workspace root as `reviewer`/`mapper`).
  - In `startSession` (`viewer/app/sessions.js`), include `'researcher'` in the `shared_tools` allowlist (`['lead', 'sub-lead', 'worker', 'verifier', 'researcher']`).
- **Transcript-based result delivery:**
  - In `deliverReport` (`viewer/app/sessions.js`), include `'researcher'` alongside `'reviewer'` and `'verifier'` (`['reviewer', 'verifier', 'researcher']`). A researcher never posts `card.js` cards; when its turn ends, its last assistant message is extracted via the existing hook/transcript path, recorded as a `result` card (`task: 'researcher'`, `outcome: 'done'`, `summary: text`), and delivered to `target.started_by` as `[wc:from <name>] result: <text>`.
  - In `viewer/app/quiet.js`, add `'researcher'` to both `roles` and `reportRole` (`['reviewer', 'verifier', 'researcher']`) so quiet reminders apply if a researcher ends a turn without a report or goes silent.
- **Card permissions:**
  - `researcher` cannot post cards (same as `reviewer` and `verifier`).
  - In `viewer/app/card.js`, add `'researcher'` to the allowed `lesson.for` role list so leads and sub-leads can save lessons targeting researchers.

### 2. Settings, defaults, migration, and lessons (`viewer/app/settings.js`, `viewer/app/balancer.js`)

- **Role constants:**
  - Add `'researcher'` to `ROLES` in `viewer/app/settings.js`.
  - Add `researcher: []` to `ROLE_CARD_FILES` in `viewer/app/settings.js` (no card docs appended).
  - Leave `'researcher'` out of `ROLE_REALISM` and `ROLE_REPO_LAW`.
- **Defaults:**
  - `other_agents.researcher`: `'light'`.
  - `provider_orders.researcher`: `'worker'`.
  - `held_back.researcher`: `true`.
- **Validation & migration:**
  - In `validBalancing` (`viewer/app/settings.js`), add `'researcher'` to the `held_back` exact-key list (`['worker', 'reviewer', 'verifier', 'mapper', 'designer', 'researcher']`).
  - In `normalize` (`viewer/app/settings.js`), migrate existing saved `held_back` objects that lack `'designer'` and/or `'researcher'` by filling missing keys from `base.held_back` before validating, so upgrading existing settings preserves the user's saved choices for all other roles.
  - `other_agents` and `provider_orders` normalization already fills missing keys from `base`, and `viewer/app/routes.js` validates against `value.other_agents` and `value.provider_orders`, so adding the defaults enables saving them via the Settings API.
- **Balancer:**
  - `slotFor` in `viewer/app/balancer.js` automatically uses `settings.other_agents.researcher` and `settings.provider_orders.researcher` once present.
  - Because `researcher` is not in `['lead', 'sub-lead']`, `held_back.researcher` is enforced when `save_for_leads` is on.
- **Lessons:**
  - In `lessonBlocks` (`viewer/app/settings.js`), add `'researcher'` to `keeps` for both `'lead'` (`['reviewer', 'verifier', 'mapper', 'designer', 'researcher']`) and `'sub-lead'` (`['worker', 'researcher']`).
  - In `applyLesson` (`viewer/app/settings.js`), add `'researcher'` to `allowed.lead` and `allowed['sub-lead']`.

### 3. Machine startup, project tools, and connector sandbox (`machine/service.js`, `machine/lib/project-mcp.js`, `connectors/codex/machine.js`)

- **Prompt assembly (`machine/service.js`):**
  - Add `researcher: []` to `ROLE_CARDS`.
  - Leave `'researcher'` out of `ROLE_REALISM` and `ROLE_REPO_LAW`.
  - Startup reads `protocol/app/researcher.md` automatically via `protocol/app/<role>.md`.
- **Project tools (`machine/lib/project-mcp.js`):**
  - Add `'researcher'` to `TOOL_ROLES` (`['lead', 'sub-lead', 'worker', 'verifier', 'researcher']`) so project MCP servers, project tools, and key injection work for `researcher` sessions (matching Decision 7).
- **Read-only enforcement (`connectors/codex/machine.js`):**
  - Force Codex `researcher` sessions into the read-only sandbox (`['reviewer', 'researcher'].includes(input.role)` → `['-s', 'read-only', '-a', 'never']`), while still passing configured project MCP overrides (which already run from `context?.tools`).
  - Do not restrict Pi's `--tools` to `read,grep,find,ls` for `researcher`, so Pi researchers retain access to configured project tools and web/CLI research; read-only behavior on non-Codex connectors is governed by `protocol/app/researcher.md`.

### 4. UI: Settings, Agents, and Thread (`viewer/pages/settings.js`, `viewer/pages/agents.js`, `viewer/pages/thread.js`)

- **Settings → Models (`viewer/pages/settings.js`):**
  - Add `['researcher', 'Research', ...]` to the role rows in the Models section (so users can configure both model tier and provider order, defaulting to **Light** and **Worker order**).
- **Settings → Usage and balancing (`viewer/pages/settings.js`):**
  - Add a **Research** (or **Researchers**) checkbox bound to `held_back.researcher` alongside Workers, Reviewers, Verifiers, Mappers, and Designers.
- **Settings → Agent behavior (`viewer/pages/settings.js`):**
  - Add `researcher` to the behavior template role list and lessons role list so users can view/edit templates and lessons for researchers.
- **Agents screen (`viewer/pages/agents.js`):**
  - Add `researcher: 'RS'` to `roleShort`.
- **Thread lesson notices (`viewer/pages/thread.js`):**
  - Add `researcher: 'researchers'` to `LESSON_ROLE_PLURAL`.

### 5. Protocol and user guide (`protocol/app/`, `protocol/AGENTS.md`, `docs/guide/`)

- **New role file `protocol/app/researcher.md`:**
  - Concise instructions tailored for lighter models:
    - Purpose: investigate broader questions (codebase exploration, external docs, comparisons, logs/tests, project tools) assigned in the brief.
    - Read-only rule: never edit project files, never run git write commands (`git commit`, `git push`, `wc.js git`, etc.), never start or stop sessions, and never run `card.js`.
    - Reporting rule: end the turn with one clear, structured report containing conclusions, concrete `file:line` or URL/command evidence, open gaps or unknowns, and no raw file dumps. The last assistant message is automatically delivered to the starter.
- **Update `protocol/app/lead.md`:**
  - Allow starting and stopping `researcher` sessions (`--role researcher --tier top --brief-file <path> --attempt <id> --title "<title>"`, stop once its `result` arrives, never pass `--provider` or `--not-provider` or `--round`).
  - Clarify when to use `researcher` vs Scout: use Scout for quick same-provider codebase lookups; use `researcher` for heavier or broader research (cross-area digging, web/docs/project-tool research, comparing approaches) that benefits from its own lighter/faster configured provider and terminal.
  - Include `researcher` in Lessons (`lead` may save lessons for `researcher`) and Restarting what died (a dead researcher is started fresh with a new `--attempt`).
- **Update `protocol/app/sub-lead.md`:**
  - Allow starting and stopping `researcher` sessions when a build hits a broader research question (same CLI flags, stop once `result` arrives, start fresh on death), and include `researcher` in Lessons (`sub-lead` may save lessons for `researcher`).
- **Update `protocol/app/cards.md`:**
  - Note that `researcher` (alongside `reviewer` and `verifier`) never runs `card.js` and delivers its report via its last assistant message; update `lesson.for` to list `researcher` for `lead` and `sub-lead`, and `message` exclusions to include `researcher`.
- **Update `protocol/AGENTS.md`:**
  - Add `researcher.md` to the `protocol/app/` file table.
- **Update `docs/guide/`:**
  - `docs/guide/agents-and-models.md`: describe the researcher (**Research** in Settings) under "What do the different agents do?" and update `Source:` line references.
  - `docs/guide/settings.md`: add researchers to "Can I save capacity for leads?" and update `Source:` line references.
  - `docs/guide/projects-and-tools.md`: include the research agent under "Which agents get project tools?" and update `Source:` line references.

### 6. Non-goals and edge cases

- **Non-goals:** Does not replace Scout (`other_agents.scout` / `scout-heavy`), does not replace Code mapping (`mapper`), does not allow `researcher` to edit files or run `wc.js git`, and does not let personal assistant or project lead sessions start `researcher`.
- **Saved settings upgrade:** Existing `settings.json` files without `other_agents.researcher`, `provider_orders.researcher`, `held_back.researcher`, or `lessons.researcher` must load cleanly with defaults (`light`, `worker`, `true`, `[]`) without resetting existing `held_back` checkboxes.
- **Empty report / quiet researcher:** If a researcher ends a turn with no assistant text or goes quiet, existing `quiet.js` reminder rules for report roles apply.
- **Blocked or failed start:** If the configured provider/tier for `researcher` has no available account, `balancer.js` queues it as `waiting` just like `mapper` and `designer`.

### 7. Validation commands

Targeted checks covering every modified area (the pre-push full run covers the whole test suite):

```bash
node --test viewer/test/app-settings.test.js viewer/test/app-usage.test.js viewer/test/app-balancer.test.js viewer/test/protocol-rules.test.js viewer/test/app-sessions.test.js
node --test machine/test/project-mcp.test.js
```

Add targeted unit tests covering:
- `researcher` start/stop authorization (`lead` and `sub-lead` allowed; `worker` refused), shared worktree + `shared_tools` dispatch, and transcript-based `deliverReport` delivery.
- `settings.js` defaults (`other_agents.researcher === 'light'`, `provider_orders.researcher === 'worker'`, `held_back.researcher === true`), `held_back` migration from pre-researcher and pre-designer saved settings, and `applyLesson` allowing `lead` and `sub-lead` to save lessons for `researcher`.
- `machine/lib/project-mcp.js` allowing `researcher` in `TOOL_ROLES`, and `connectors/codex/machine.js` using `-s read-only -a never` for `researcher`.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-01

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- 2026-12-01: Created PLAN.md after IDEA.md confirmation and MAP.md completion.
- 2026-12-01: Settled Q1–Q3, wrote full Spec, set `status: ready-for-review`.
