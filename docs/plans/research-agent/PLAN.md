---
slug: research-agent
status: verifying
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
| 11 | Supersedes Decision 2 (Agents abbreviation is `RS`, not `Res`) and Decision 5 (lesson savers for `researcher` are both `lead` and `sub-lead`). Enforce read-only boundaries on machine endpoints (`git`, `screen`, `win`) and Codex project-tool sandboxing (`readOnly` wrapper even under unrestricted `codex_mode`), and stop live researchers on lead/sub-lead restart. | Removes contradictions from earlier rows and closes machine-level write/launch bypasses identified in Round 1. | review-round-1 |
| 12 | Supersedes the Codex project-tool `readOnly` wrapper and forced `sandboxed` override from Decision 11. Project tools (`.mcp.json`, folder tools, keyed scripts) run under the same execution policy for `researcher` as for other tool-enabled roles (`verifier`, `lead`, `sub-lead`, `worker`), while Codex's terminal remains `-s read-only -a never` and machine `git`, `screen`, and `win` endpoints return HTTP 403. | Keeps project tools uniform across all connectors (including Windows folder tools on WSL), avoids plumbing a partial wrapper across `tool-launch.js`/`tool-run.js`/`connectors/README.md`, and matches how wheelchair trusts user-configured project tools for read-only roles like `verifier`. | review-round-2 |

## Spec

```mermaid
flowchart TD
  A[Lead or sub-lead starts a research agent] --> B[Hub picks Light tier and Worker provider order]
  B --> C[Machine starts read-only session in thread worktree with project tools]
  C --> D{Agent tries git write, screen, or Windows bridge?}
  D -- yes --> E[Machine refuses with 403]
  D -- no --> F[Agent finishes turn with structured report]
  F --> G[Hub saves result card and delivers report to starter or live replacement]
  G --> H[Starter stops research agent]
```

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
  - In `deliverReport` (`viewer/app/sessions.js`), include `'researcher'` alongside `'reviewer'` and `'verifier'` (`['reviewer', 'verifier', 'researcher']`). A researcher never posts `card.js` cards; when its turn ends, its last assistant message is extracted via the existing hook/transcript path, recorded as a `result` card (`task: 'researcher'`, `outcome: 'done'`, `summary: text`), and delivered as `[wc:from <name>] result: <text>`. For `target.role === 'researcher'` only (leaving `reviewer` and `verifier` unchanged), if `target.started_by` names a `lead` or `sub-lead` session that is no longer live, route the enqueued delivery to the current live session of that starter's role if one exists (otherwise keep `target.started_by`), so a report landing after a starter restart is not stranded on a dead queue.
  - In `viewer/app/quiet.js`, add `'researcher'` to both `roles` and `reportRole` (`['reviewer', 'verifier', 'researcher']`) so quiet reminders apply if a researcher ends a turn without a report or goes silent.
- **Card permissions:**
  - `researcher` cannot post cards (same as `reviewer` and `verifier`).
  - In `viewer/app/card.js`, add `'researcher'` to the allowed `lesson.for` role list so leads and sub-leads can save lessons targeting researchers.

### 2. Settings, defaults, migration, lessons, and hub API (`viewer/app/settings.js`, `viewer/app/balancer.js`, `viewer/app/API.md`)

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
  - Because `researcher` is not in `['lead', 'sub-lead']`, `held_back.researcher` is enforced by `balancer.js` independently of `save_for_leads` whenever capacity falls below the lead reserve margin (matching `worker`, `reviewer`, `verifier`, `mapper`, and `designer`).
- **Lessons:**
  - In `lessonBlocks` (`viewer/app/settings.js`), add `'researcher'` to `keeps` for both `'lead'` (`['reviewer', 'verifier', 'mapper', 'designer', 'researcher']`) and `'sub-lead'` (`['worker', 'researcher']`).
  - In `applyLesson` (`viewer/app/settings.js`), add `'researcher'` to `allowed.lead` and `allowed['sub-lead']`.
- **Hub API contract (`viewer/app/API.md`):**
  - Update `viewer/app/API.md` to include `researcher` in the `other_agents` tier list, the `provider_orders` standalone role count/list (nine roles), the `held_back` keys list, session-start rules (lead and sub-lead may start `researcher`, without `--provider`/`--not-provider`), and transcript-based report delivery (including live-replacement routing on starter restart).

### 3. Machine startup, project tools, read-only enforcement, and API contract (`machine/service.js`, `machine/lib/project-mcp.js`, `machine/lib/screen.js`, `machine/lib/win.js`, `connectors/codex/machine.js`, `machine/API.md`)

- **Prompt assembly (`machine/service.js`):**
  - Add `researcher: []` to `ROLE_CARDS`.
  - Leave `'researcher'` out of `ROLE_REALISM` and `ROLE_REPO_LAW`.
  - Startup reads `protocol/app/researcher.md` automatically via `protocol/app/<role>.md`.
- **Machine endpoint read-only guards:**
  - **Git endpoint (`machine/service.js` `git()`):** Reject requests where `session.role === 'researcher'` with HTTP 403 (`researchers cannot run git write operations`) before running any git or `gh` operation, protecting the shared worktree and remote independently of the terminal sandbox.
  - **Screen endpoint (`machine/lib/screen.js` `handle()`):** Reject `session.role === 'researcher'` with HTTP 403 (`researchers cannot use screens`), keeping the existing `'reviewers cannot use screens'` message for reviewers.
  - **Windows bridge (`machine/lib/win.js` `handle()`):** Reject `session.role === 'researcher'` with HTTP 403 (`researchers cannot use the Windows bridge`) in the existing role guard, preserving existing check precedence (multi-repo `422` at `/v1/agent/win` and non-WSL `422` in `win.handle()` run before the role `403`, matching `reviewer` and `mapper`).
- **Project tools (`machine/lib/project-mcp.js`, `machine/service.js`):**
  - Add `'researcher'` to `TOOL_ROLES` in `machine/lib/project-mcp.js` (`['lead', 'sub-lead', 'worker', 'verifier', 'researcher']`) so project MCP servers, folder/shared tools, and key injection work for `researcher` sessions (Decision 7).
- **Connector sandboxing (`connectors/codex/machine.js`):**
  - **Codex terminal:** Force Codex `researcher` sessions into the read-only sandbox (`['reviewer', 'researcher'].includes(input.role)` → `['-s', 'read-only', '-a', 'never']`), while still passing configured project MCP overrides (`context?.tools`). Note: Codex's `-s read-only` sandbox blocks direct shell network access, so Codex researchers reach external docs through Codex's built-in web search or configured project MCP/folder tools.
  - **Project-tool execution (all connectors):** Do not add a researcher-only `readOnly` `sandboxWrapTool` override or force `researcher` into `sandboxed` on Codex; project tools (`.mcp.json` servers, folder tools, and keyed scripts via `/v1/agent/tools/run`) run under the same policy as other tool-enabled roles (including `verifier`), so WSL Windows folder tools follow the user's Codex mode setting normally. Read-only behavior for tool calls and non-Codex terminals is governed by `protocol/app/researcher.md` plus the machine `git`, `screen`, and `win` 403 guards (Decision 12; see Accepted Risks).
  - **Other connectors (Claude, Pi, Antigravity, Kimi):** Do not restrict Pi's `--tools` to `read,grep,find,ls` for `researcher`, so researchers on non-Codex connectors retain access to configured project tools and web/CLI research.
- **Machine API contract (`machine/API.md`):**
  - Update the `POST /v1/sessions` tool-enabled roles list and Codex read-only description, plus the `/v1/agent/git`, `/v1/agent/win`, and `/v1/agent/screen` route rows, to include `researcher` and its HTTP 403 responses.

### 4. UI: Settings, Agents, and Thread (`viewer/pages/settings.js`, `viewer/pages/agents.js`, `viewer/pages/thread.js`)

- **Settings → Models (`viewer/pages/settings.js`):**
  - Add `['researcher', 'Research', ...]` to the role rows in the Models section (defaulting to **Light** and **Worker order**).
- **Settings → Usage and balancing (`viewer/pages/settings.js`):**
  - Add a **Researchers** checkbox (plural, matching Workers, Reviewers, Verifiers, Mappers, and Designers) bound to `held_back.researcher`.
- **Settings → Agent behavior & Lessons (`viewer/pages/settings.js`):**
  - Add `researcher` to the behavior template role list, the lessons role list, and `LESSON_PLURAL` (`researcher: 'researchers'`) so "Open in Settings" links from thread lesson notices route directly to the researcher lessons section.
- **Agents screen (`viewer/pages/agents.js`):**
  - Add `researcher: 'RS'` to `roleShort`.
- **Thread lesson notices (`viewer/pages/thread.js`):**
  - Add `researcher: 'researchers'` to `LESSON_ROLE_PLURAL`.

### 5. Protocol and user guide (`protocol/app/`, `docs/guide/`)

- **New role file `protocol/app/researcher.md`:**
  - Concise instructions tailored for lighter models:
    - Direct-file fallback line (`If you opened \`protocol/app/researcher.md\` itself by its path ...` with `/protocol/app/researcher.md` dropped, omitting `cards.md`, `cards-lead.md`, `realism.md`, and `repo-law.md`).
    - Purpose: investigate broader questions (codebase exploration, external docs, comparisons, logs/tests, project tools) assigned in the brief.
    - Read-only rule: never edit project files, never run git write commands (`git commit`, `git push`, `wc.js git`, etc.), never use screen or Windows commands, never start or stop sessions, and never run `card.js`. Note that on Codex, external web/doc lookups go through built-in web search or configured project tools rather than raw shell network calls.
    - Obstacles and background work: report obstacles clearly in the report instead of stopping silently, and wait for any background work in the foreground before finishing.
    - Reporting rule: end the turn with one clear, structured report containing conclusions, concrete `file:line` or URL/command evidence, open gaps or unknowns, and no raw file dumps. The last assistant message is automatically delivered to the starter.
- **Update `protocol/app/lead.md`:**
  - Allow starting and stopping `researcher` sessions (`--role researcher --tier top --brief-file <path> --attempt <id> --title "<title>"`, never pass `--provider`, `--not-provider`, or `--round`).
  - Add `researcher` to: the `--tier top` configured-tier role list, the "stop once its `result` arrives" list, and the read-only thread-worktree sentence.
  - Clarify when to use `researcher` vs Scout: use Scout for quick same-provider codebase lookups; use `researcher` for heavier or broader research (cross-area digging, web/docs/project-tool research, comparing approaches) that benefits from its own lighter/faster configured provider and terminal.
  - Include `researcher` in Lessons (`lead` may save lessons for `researcher`).
  - Include `researcher` in Restarting what died: a dead researcher is started fresh with a new `--attempt`; on lead restart (`[wc:context restart]`), run `session list`, let any still-live `researcher` finish (its report routes to the replacement lead) and stop it once its `result` arrives, and start a fresh `researcher` with a new `--attempt` only if it died or its report is missing.
- **Update `protocol/app/sub-lead.md`:**
  - Allow starting and stopping `researcher` sessions when a build hits a broader research question (same CLI flags, stop once `result` arrives, start fresh on death; on sub-lead restart, run `session list`, let any still-live `researcher` finish so its report routes to the replacement sub-lead and stop it once its `result` arrives, and start a fresh one with a new `--attempt` only if it died or its report is missing), and include `researcher` in Lessons (`sub-lead` may save lessons for `researcher`).
- **Update `protocol/app/cards.md`:**
  - Note that `researcher` (alongside `reviewer` and `verifier`) never runs `card.js` and delivers its report via its last assistant message; update `lesson.for` to list `researcher` for `lead` and `sub-lead`, and `message` exclusions to include `researcher`.
- **Update `protocol/app/AGENTS.md`:**
  - Add `researcher.md` to the `protocol/app/` file table.
- **Update `docs/guide/`:**
  - `docs/guide/agents-and-models.md`: add the researcher (shown as **Research** in Settings) to the existing role list under "What do the different agents do?" (line 7) and update `Source:` line references.
  - `docs/guide/settings.md`: add researchers to "Can I save capacity for leads?" and update `Source:` line references.
  - `docs/guide/projects-and-tools.md`: include the research agent under "Which agents get project tools?" and update `Source:` line references.
  - `docs/guide/README.md`: verify index entries and links remain accurate (update if any question heading changes).

### 6. Non-goals and edge cases

- **Non-goals:** Does not replace Scout (`other_agents.scout` / `scout-heavy`), does not replace Code mapping (`mapper`), does not allow `researcher` to edit files or run `wc.js git`, `screen`, or `win`, and does not let personal assistant or project lead sessions start `researcher`.
- **Saved settings upgrade:** Existing `settings.json` files without `other_agents.researcher`, `provider_orders.researcher`, `held_back.researcher`, or `lessons.researcher` must load cleanly with defaults (`light`, `worker`, `true`, `[]`) without resetting existing `held_back` checkboxes.
- **Empty report / quiet researcher:** If a researcher ends a turn with no assistant text or goes quiet, existing `quiet.js` reminder rules for report roles apply.
- **Blocked or failed start:** If the configured provider/tier for `researcher` has no available account, `balancer.js` queues it as `waiting` just like `mapper` and `designer`.

### 7. Validation commands

Targeted checks covering every modified area (the pre-push full run covers the whole test suite):

```bash
node --test viewer/test/app-settings.test.js viewer/test/app-usage.test.js viewer/test/app-balancer.test.js viewer/test/app-lessons.test.js viewer/test/protocol-rules.test.js viewer/test/app-hub.test.js viewer/test/app-quiet.test.js
node --test machine/test/project-mcp.test.js machine/test/char-lib-argv.test.js machine/test/project-mcp-codex.test.js machine/test/screen.test.js machine/test/win.test.js machine/test/service.test.js machine/test/name-guard.test.js
npm --prefix viewer run test:browser -- test/app-settings.spec.js test/app-agents-decks.spec.js
```

Required test updates and additions:
- **Existing exact fixtures/assertions:** Update exact role-list, lesson-matrix, and `held_back` fixtures/assertions in `viewer/test/app-settings.test.js`, `viewer/test/app-usage.test.js` (including the balancing PUT fixture), `viewer/test/app-lessons.test.js` (update the saver/target `pairs` matrix so `lead` and `sub-lead` include `'researcher'`), `viewer/test/protocol-rules.test.js` (add `'researcher'` to the report-role obstacle and foreground-wait tests, and allow `researcher` to omit `repo-law.md` and `cards.md` in the direct-pointer fallback test), `viewer/test/app-settings.spec.js` (update `.m-agent` count from 10 to 11, add `'Research'` to the role-order list, and add `['researcher', 'Research']` to the tier-save loop), and `machine/test/project-mcp.test.js`.
- **Hub lifecycle & quiet (`viewer/test/app-hub.test.js`, `viewer/test/app-quiet.test.js`):** Test `researcher` start/stop authorization (`lead` and `sub-lead` allowed; `worker` refused), shared worktree + `shared_tools` dispatch, transcript-based `deliverReport` delivery (including routing to a live replacement `lead`/`sub-lead` for `researcher` only when `started_by` is no longer live), and quiet tracking as a report role.
- **Settings & lessons (`viewer/test/app-settings.test.js`, `viewer/test/app-usage.test.js`, `viewer/test/app-lessons.test.js`):** Test `other_agents.researcher === 'light'`, `provider_orders.researcher === 'worker'`, `held_back.researcher === true`, `held_back` migration from pre-researcher and pre-designer saved settings, and `applyLesson` allowing `lead` and `sub-lead` to save lessons for `researcher`.
- **Machine & Codex (`machine/test/project-mcp.test.js`, `machine/test/char-lib-argv.test.js`, `machine/test/project-mcp-codex.test.js`, `machine/test/screen.test.js`, `machine/test/win.test.js`, `machine/test/service.test.js`):** Test `researcher` in `TOOL_ROLES`, Codex `-s read-only -a never` launch args, a combined machine-start test in `machine/test/service.test.js` checking that a Codex `researcher` gets both `-s read-only -a never` and project-tool MCP overrides under both `sandboxed` and `unrestricted` `codex_mode`, and HTTP 403 rejection on `git`, `screen`, and `win` (WSL single-repo, preserving multi-repo/non-WSL `422` precedence).
- **Browser (`viewer/test/app-settings.spec.js`, `viewer/test/app-agents-decks.spec.js`):** Test **Research** in Settings → Models, **Researchers** in hold-back, lesson navigation via `#behavior/lessons/researcher`, and `RS` badge rendering on Agents.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| Project tools invoked by a researcher (`.mcp.json` servers, folder tools, or keyed scripts via `/v1/agent/tools/run`) are not OS-sandboxed read-only. | Decision 7 explicitly grants researchers project tools, which are user-configured and run under the same trust model as other tool-enabled roles (including `verifier`) across all connectors. Read-only behavior is governed by `protocol/app/researcher.md`, Codex `-s read-only -a never` for the terminal, and machine HTTP 403 guards on `git`, `screen`, and `win`. | 2 |
| Rare path: Codex `sandboxWrapTool` `/tmp` write grant could overlap a worktree if the machine state-directory override places worktrees under `/tmp`. | Moot for `researcher` after dropping the researcher-only `readOnly` wrapper (Decision 12); pre-existing Codex sandbox behavior for non-default state directories. | 2 |
| Rare path: a researcher finishes in the window after its `sub-lead` dies and before the replacement `sub-lead` starts, leaving its report queued on the dead sub-lead. | Requires two independent timing events (sub-lead death during an active research query and completion before replacement starts); the `result` card is still persisted on `thread.cards`, and the worst outcome is re-running a cheap light-tier read-only query with no user decision or code lost. | 3 |
| Rare path: an empty Codex researcher turn after an earlier interrupted turn can publish the earlier turn's commentary as the report and suppress the quiet reminder (`connectors/codex/hub.js:47`). | Requires two independent failures together (an interrupted turn with partial commentary followed by a completely empty turn) in pre-existing shared Codex transcript parsing used identically by all report roles; Spec §1/§6 explicitly reuse the existing transcript/quiet path. | verification-1 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-01

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Codex `-s read-only` has no shell network access while IDEA.md lists checking external docs and Pi is left unrestricted. | upheld | Clarified in Spec §3 and §5 that Codex `-s read-only` blocks direct shell network access, so Codex researchers use built-in web search or network-enabled read-only project MCP/folder tools. |
| intent | major | Validation command names nonexistent `viewer/test/app-sessions.test.js`. | upheld | Replaced with existing `viewer/test/app-hub.test.js` and `viewer/test/app-quiet.test.js` and named where each new test lands in Spec §7. |
| intent | minor | Validation commands omit Codex connector tests (`char-lib-argv.test.js`, `project-mcp-codex.test.js`). | upheld | Added both files plus `folder-tools-codex-sandbox.test.js` to Spec §7. |
| intent | minor | Decision Log contradicts itself (`Res` vs `RS`; `lead`-only vs `lead`+`sub-lead` lesson savers). | upheld | Appended Decision 11 explicitly superseding Decisions 2 and 5. |
| intent | minor | `lead.md` update omits `--tier top` configured-tier role list. | upheld | Added to Spec §5 `lead.md` updates. |
| intent | minor | `lead.md` update omits "stop once its `result` arrives" and read-only worktree lines. | upheld | Added both to Spec §5 `lead.md` updates. |
| intent | minor | `docs/guide/agents-and-models.md` already has a one-sentence role list; hold-back checkbox label left ambiguous. | upheld | Specified updating the existing list at line 7 and fixed checkbox label to **Researchers** in Spec §4. |
| mechanics | blocking | `machine/service.js` `git()` endpoint does not reject `researcher`. | upheld | Added HTTP 403 guard for `researcher` in `machine/service.js` `git()` in Spec §3 and test in Spec §7. |
| mechanics | blocking | Codex project-tool wrapper grants worktree writes (and unrestricted skips wrapper). | upheld | Treated `researcher` as always sandboxed on Codex with `readOnly: true` in `sandboxWrapTool` (`"/"="read","/tmp"="write"`, network enabled) in Spec §3 and test in Spec §7. |
| mechanics | blocking | `machine/lib/screen.js` and `machine/lib/win.js` allow `researcher`. | upheld | Added HTTP 403 guards for `researcher` in both handlers in Spec §3 and tests in Spec §7. |
| mechanics | blocking | Nonexistent `viewer/test/app-sessions.test.js` in validation command. | upheld | Fixed in Spec §7 (same fix as intent major #2). |
| mechanics | major | Restart instructions omit live researcher attached to a dead lead or sub-lead. | upheld | Added restart stop-and-rebrief rules for both lead and sub-lead in Spec §5. |
| mechanics | minor | `LESSON_PLURAL` in `viewer/pages/settings.js` missing. | upheld | Added `researcher: 'researchers'` to `LESSON_PLURAL` in Spec §4. |
| mechanics | minor | `held_back.researcher` applies independently of `save_for_leads`. | upheld | Corrected Balancer wording in Spec §2. |
| mechanics | minor | Existing exact assertions/fixtures invalidated by new role. | upheld | Named exact fixture updates in Spec §7. |
| mechanics | minor | Validation omits additive `machine/test/name-guard.test.js` and targeted browser tests. | upheld | Added `name-guard.test.js` and targeted Playwright command (`app-settings.spec.js`, `app-agents-decks.spec.js`) to Spec §7. |
| mechanics | minor | Wrong router (`protocol/AGENTS.md` vs `protocol/app/AGENTS.md`) and missing `docs/guide/README.md`. | upheld | Fixed to `protocol/app/AGENTS.md` and added `docs/guide/README.md` check in Spec §5. |
| mechanics | minor | `machine/API.md` contract not updated. | upheld | Added `machine/API.md` update to Spec §3. |
| mechanics | minor | Decision Log contradiction on badge and lesson savers. | upheld | Resolved via Decision 11 (same fix as intent minor #4). |

### Round 2 — 2026-12-01

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 1:**
- Appended Decision 11 superseding Decision 2 (`RS`) and Decision 5 (both `lead` and `sub-lead` save lessons).
- Spec §2: Clarified `held_back.researcher` applies independently of `save_for_leads`.
- Spec §3: Added HTTP 403 guards for `researcher` on `machine/service.js` `git()`, `machine/lib/screen.js`, and `machine/lib/win.js`; made Codex treat `researcher` as always sandboxed with a `readOnly` `sandboxWrapTool` wrapper (no worktree writes, network enabled); clarified Codex `-s read-only` shell network behavior; added `machine/API.md` update.
- Spec §4: Fixed hold-back checkbox label to **Researchers** and added `LESSON_PLURAL` in `viewer/pages/settings.js`.
- Spec §5: Updated `lead.md` (`--tier top`, stop-on-result, read-only worktree, restart cleanup of live researchers), `sub-lead.md` (restart cleanup), `protocol/app/AGENTS.md`, `docs/guide/agents-and-models.md` line 7 list, and `docs/guide/README.md`.
- Spec §7: Replaced nonexistent `app-sessions.test.js` with `app-hub.test.js` and `app-quiet.test.js`; added Codex connector, folder-tools sandbox, screen, win, service, `name-guard.test.js`, targeted Playwright specs, and existing fixture updates.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Codex `readOnly` tool-wrapper hardening costs more than it gains, misses `.mcp.json`, and omits plumbing files (`tool-launch.js`, `tool-run.js`, `connectors/README.md`). | upheld | Logged Decision 12 dropping the researcher-only `readOnly` `sandboxWrapTool` override and forced `sandboxed` on Codex; project tools follow the uniform tool-role policy. |
| intent | minor | Forcing `researcher` into `sandboxed` on Codex breaks WSL Windows folder tools with a misleading skip message. | upheld | Resolved by Decision 12 dropping the forced `sandboxed` override on Codex. |
| mechanics | blocking | Codex `readOnly` wrapper covers folder tools only; `.mcp.json` stdio servers launch directly. | accepted-risk | Moved to Accepted Risks and logged Decision 12: project tools are user-configured and run under the same trust model as `verifier`; read-only behavior is governed by `researcher.md`, Codex `-s read-only` terminal, and machine `git`/`screen`/`win` 403 guards. |
| mechanics | blocking | Pi/Kimi keyed scripts via `/v1/agent/tools/run` run without a filesystem sandbox. | accepted-risk | Moved to Accepted Risks and logged Decision 12 (same uniform project-tool trust model across connectors). |
| mechanics | major | Restart cleanup can strand a late researcher report on a dead starter's queue; sub-lead restart skips recovery. | upheld | Updated Spec §1 `deliverReport` to route reports for a non-live `lead`/`sub-lead` starter to the current live session of that role, updated Spec §5 restart notes, and added a test in `viewer/test/app-hub.test.js`. |
| mechanics | blocking | Validation omits `viewer/test/app-lessons.test.js`, whose role matrix will fail for `researcher`. | upheld | Added `viewer/test/app-lessons.test.js` and its `pairs` matrix update to Spec §7. |
| mechanics | blocking | Rare path: `/tmp` write grant in `sandboxWrapTool` overlaps worktrees when state-dir is under `/tmp`. | accepted-risk | Rare path (and moot after Decision 12 drops the researcher-only `readOnly` wrapper); recorded in Accepted Risks. |
| mechanics | minor | `win.handle()` guard runs after multi-repo 422 and non-WSL 422; clarify precedence. | upheld | Clarified in Spec §3 and §7 that `win.handle()` preserves existing multi-repo/non-WSL 422 precedence before role 403, matching `reviewer` and `mapper`. |
| mechanics | minor | Browser criterion names `#lessons-researchers` instead of `#behavior/lessons/researcher`. | upheld | Fixed Spec §7 to `#behavior/lessons/researcher`. |
| mechanics | minor | `viewer/app/API.md` and `machine/API.md` route rows omit new role/403 responses. | upheld | Added `viewer/app/API.md` to Spec §2 and expanded `machine/API.md` update in Spec §3 to cover `/v1/agent/git`, `/v1/agent/win`, and `/v1/agent/screen`. |
| mechanics | minor | Forced Codex sandbox produces wrong thread-wide Windows folder-tool skip warning. | upheld | Resolved by Decision 12 dropping the forced `sandboxed` override on Codex. |

### Round 3 — 2026-12-01

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 2:**
- Appended Decision 12 dropping the Codex `readOnly` `sandboxWrapTool` override and forced `sandboxed` on Codex, keeping project-tool execution uniform with other tool-enabled roles (`verifier`) and recording the project-tool trust boundary in Accepted Risks.
- Spec §1 & §5: Added live-replacement routing in `deliverReport` when `target.started_by` is a dead `lead`/`sub-lead`, and updated `lead.md` and `sub-lead.md` restart instructions.
- Spec §2 & §3: Added `viewer/app/API.md` updates, expanded `machine/API.md` updates to cover `/v1/agent/git`, `/v1/agent/win`, and `/v1/agent/screen` 403 responses, and clarified `win.handle()` 422-before-403 precedence.
- Spec §7: Added `viewer/test/app-lessons.test.js` and its `pairs` matrix update, removed `folder-tools-codex-sandbox.test.js`, added `deliverReport` replacement-routing test, and corrected browser hash to `#behavior/lessons/researcher`.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Restart rules tell replacement lead/sub-lead to stop a still-live researcher while `deliverReport` routes its report to them. | upheld | Simplified Spec §5 restart rules: let a still-live researcher finish so its routed report arrives, stop it on `result`, and start a fresh one only if it died or its report is missing. |
| intent | minor | Scope of `deliverReport` replacement routing is ambiguous (researcher-only vs all report roles). | upheld | Scoped explicitly to `target.role === 'researcher'` in Spec §1 and §7. |
| mechanics | major | A researcher report landing after its sub-lead dies and before the replacement starts stays on the dead sub-lead's queue. | accepted-risk | Rare path (two independent timing events; `result` card is still persisted and worst case is re-running a cheap light-tier query); recorded in Accepted Risks. |
| mechanics | minor | Scope replacement routing explicitly to researcher reports so late reviewer/verifier reports aren't forwarded. | upheld | Scoped explicitly to `target.role === 'researcher'` (same fix as intent minor #2). |
| mechanics | minor | Name exact Settings browser fixture updates in `viewer/test/app-settings.spec.js:1501,1512,1522`. | upheld | Named `.m-agent` count 10 → 11, `'Research'` in role-order list, and `['researcher', 'Research']` in tier loop in Spec §7. |
| mechanics | minor | Specify researcher exception in `viewer/test/protocol-rules.test.js` (`repo-law.md`/`cards.md` omission, obstacle + foreground-wait rules). | upheld | Added fallback, obstacle, and foreground-wait requirements to Spec §5 (`researcher.md`) and §7 (`protocol-rules.test.js`). |
| mechanics | minor | Extend `viewer/app/API.md` update to cover researcher start authorization and report delivery across starter restart. | upheld | Expanded `viewer/app/API.md` bullet in Spec §2. |
| mechanics | minor | Require a combined machine-start test checking Codex `-s read-only -a never` and project-tool MCP overrides under both Codex modes. | upheld | Added combined `machine/test/service.test.js` test requirement to Spec §7. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Hub role lifecycle, settings, lessons, quiet tracking, API & tests | `viewer/app/sessions.js`, `viewer/app/quiet.js`, `viewer/app/card.js`, `viewer/app/settings.js`, `viewer/app/API.md`, `viewer/test/app-{settings,usage,balancer,lessons,hub,quiet}.test.js` | standard / gpt-6.1-terra | `wc-323c2cc553d6-worker` | `node --test viewer/test/app-settings.test.js viewer/test/app-usage.test.js viewer/test/app-balancer.test.js viewer/test/app-lessons.test.js viewer/test/app-hub.test.js viewer/test/app-quiet.test.js` | done |
| T2 | Machine runtime, project tools, 403 guards, Codex sandbox, API & tests | `machine/service.js`, `machine/lib/{project-mcp,screen,win}.js`, `connectors/codex/machine.js`, `machine/API.md`, `machine/test/{project-mcp,char-lib-argv,project-mcp-codex,screen,win,service,name-guard}.test.js` | standard / gpt-6.1-terra | `wc-323c2cc553d6-worker-2` | `node --test machine/test/project-mcp.test.js machine/test/char-lib-argv.test.js machine/test/project-mcp-codex.test.js machine/test/screen.test.js machine/test/win.test.js machine/test/service.test.js machine/test/name-guard.test.js` | done |
| T3 | Protocol docs (`researcher.md`, `lead.md`, `sub-lead.md`, `cards.md`, `AGENTS.md`) & rules tests | `protocol/app/{researcher,lead,sub-lead,cards,AGENTS}.md`, `viewer/test/protocol-rules.test.js` | standard / gpt-6.1-terra | `wc-323c2cc553d6-worker-3` | `node --test viewer/test/protocol-rules.test.js` | done |
| T4 | Frontend UI (Settings, Agents, Thread) & Playwright browser tests | `viewer/pages/{settings,agents,thread}.js`, `viewer/test/app-settings.spec.js`, `viewer/test/app-agents-decks.spec.js` | standard / claude-sonnet-5-5 | `wc-323c2cc553d6-worker-4` | `npm --prefix viewer run test:browser -- test/app-settings.spec.js test/app-agents-decks.spec.js` | done |
| T5 | User guide updates & `Source:` line references | `docs/guide/{agents-and-models,settings,projects-and-tools,README}.md` | standard / gpt-6.1-terra | `wc-323c2cc553d6-worker-5` | verify `Source:` file:line citations against merged tree | done |

## Log

- 2026-12-01: Created PLAN.md after IDEA.md confirmation and MAP.md completion.
- 2026-12-01: Settled Q1–Q3, wrote full Spec, set `status: ready-for-review`.
- 2026-12-01: Triaged Round 1 (19 findings, all upheld) and revised Spec for Round 2.
- 2026-12-01: Triaged Round 2 (11 findings: 8 upheld, 3 accepted-risk including 1 rare path) and revised Spec for Round 3.
- 2026-12-01: Triaged Round 3 clean (7 minor findings upheld and resolved, 1 rare path moved to Accepted Risks); added Spec Mermaid diagram and set `status: approved`.
- 2026-12-01 — Choice: T3, `viewer/test/protocol-rules.test.js`: added an explicit literal `cards.md` absence assertion for researcher alongside the `read cards.md` check.
- 2026-12-01 — Choice: T3, `protocol/app/cards.md`: included researcher in the empty-report `[wc:from app]` reminder description.
- 2026-12-01 — Choice: T3, `protocol/app/lead.md`: contrasted `"Scout lookups"` against `researcher` and exempted live researchers from lead-restart stop cleanup.
- 2026-12-01 — Choice: T3, `protocol/app/researcher.md`: split obstacle reporting and foreground wait into single-sentence paragraphs to match `protocol-rules.test.js`.
- 2026-12-01 — T3 accepted (band: scout): merged `wc-323c2cc553d6-w3`, polished 3 minor wording lines in `sub-lead.md` and `AGENTS.md`, all 56 `protocol-rules.test.js` checks pass.
- 2026-12-01 — Choice: T2, `machine/test/service.test.js`: used `role_prompt` override in parallel worktree because `protocol/app/researcher.md` was owned by T3 (will verify real `researcher.md` prompt assembly now that T2+T3 are merged).
- 2026-12-01 — T2 accepted (band: scout): merged `wc-323c2cc553d6-w2`, targeted machine suite passed (236 pass, 0 fail, 1 host skip); removed `role_prompt` override from combined Codex test so it exercises real `protocol/app/researcher.md`.
- 2026-12-01 — Choice: T1, `viewer/app/sessions.js`: picks the newest live session of the dead starter's role (`[...thread.sessions].reverse().find(...)`) when rerouting a researcher report, leaving `started_by` unchanged if none is live or the starter is not a `lead`/`sub-lead`.
- 2026-12-01 — Choice: T1, `viewer/app/settings.js`: fills missing `['designer', 'researcher']` keys into a shallow copy of saved `held_back` before calling `validBalancing('held_back', migrated)`.
- 2026-12-01 — Choice: T1, `viewer/app/API.md`: documented stop authorization for researchers and included `researcher` in the `turn-failed` partial-report exclusion note.
- 2026-12-01 — T1 accepted (band: scout): merged `wc-323c2cc553d6-w1`, all 277 targeted hub/settings/balancer/lessons/quiet tests pass.
- 2026-12-01 — Choice: T4, `viewer/pages/settings.js`: placed `['researcher', 'Research']` after Mockups and before Scout in `AGENT_ROLES`, used capitalized singular `'Researcher'` in `ROLES`, and placed `['researcher', 'Researchers']` at the end of `held_back`.
- 2026-12-01 — Choice: T4, `viewer/test/app-settings.spec.js` and `viewer/test/app-agents-decks.spec.js`: added standalone tests for Models, hold-back, lesson deep-link, and `RS` badge, and added `afterEach` `unrouteAll` at the `describe(label)` scope in `app-agents-decks.spec.js`.
- 2026-12-01 — T4 accepted (band: scout): posted 6 UI screenshots, merged `wc-323c2cc553d6-w4`, all 316 Playwright browser tests pass (8 skipped).
- 2026-12-01 — Choice: T5, `docs/guide/{agents-and-models,settings,projects-and-tools}.md`: pruned redundant scaffolding citations while keeping direct-evidence `file:line` references; phrased Research inline alongside Scout and Code mapping and researchers inline under project tools.
- 2026-12-01 — T5 accepted (band: scout): merged `wc-323c2cc553d6-w5`, restored 4 over-pruned direct-evidence citations (`viewer/app/sessions.js:156,190,217,884`, `viewer/app/theme.js:28`, `viewer/pages/settings.js:2715`, `viewer/app/balancer.js:73`) flagged by diff scout, verified all cited lines and guide index links.
- 2026-12-01 — R1-1 accepted (band: scout): merged `wc-323c2cc553d6-w6`, scoped researcher restart instructions in `protocol/app/lead.md:1106` and `protocol/app/sub-lead.md:172` by starter role with 0 line shift; all 56 `protocol-rules.test.js` checks pass.
- 2026-12-01 — R1-2 accepted (band: scout): first attempt (`wc-323c2cc553d6-worker-7`) stopped on pre-existing stale citations; sharpened brief for attempt 2 (`wc-323c2cc553d6-worker-8`), merged `wc-323c2cc553d6-w8` updating all branch-shifted `Source:` line numbers across 12 `docs/guide/*.md` files with 0 out-of-bounds citations, 0 remaining branch shifts, and 0 broken index links.
