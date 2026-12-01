---
slug: project-tools-list
status: planning
created: 2026-12-01
---

# Project tools list in settings

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

### Q1: How should Project Settings organize built-in wheelchair tools and project-made tools?
- **Context:** Today Project Settings has a "Folder tools" section (project and shared `.wheelchair/tools/`), a separate "Tools" section (`.mcp.json` servers), and a dedicated "Add MCP for Unity" button with always-visible Unity setup instructions. Replacing the Unity button with a general list of wheelchair-shipped tools and project-made tools sets the main layout of the page.
- **Options:**
  1. **Unified active tools list + browseable built-in catalog** — One main list of tools active for this project (project-made folder tools, `.mcp.json` servers, shared tools, and added wheelchair tools), each badged with its source (`This project`, `Shared`, `Wheelchair`), plus a collapsible/expandable "Add from wheelchair" (or built-in tools) catalog where you can browse and add wheelchair-shipped tools like MCP for Unity.
  2. **Two separate sections ("From wheelchair" and "Project tools")** — One section always listing the tools that ship with wheelchair (showing whether each is added, with Add/setup details) and a separate section listing the project's own tools (and shared tools).
  3. **One list with filter tabs ("All", "Wheelchair", "Project", "Shared")** — A single tools list with filter pills at the top to switch between built-in wheelchair tools and project-made tools.
- **Recommendation:** Option 1 (unified active list + browseable built-in catalog), or Option 2 if Collin wants built-in tools always visible at a glance. Lean Option 2 or Option 1 — let's recommend Option 1 so Project Settings stays focused on what a project actually uses while still making built-in tools one tap away.

### Q2: How should a wheelchair-shipped tool (starting with MCP for Unity) be enabled for a project?
- **Context:** Today, clicking "Add MCP for Unity" runs `/project-tools/unity-prep` (finding Windows `uvx.exe` and fetching the server on WSL) and adds a `unity` server entry to the project's `.mcp.json` (saved via a PR). Future wheelchair tools might be `.mcp.json` server presets or built-in folder tools.
- **Options:**
  1. **Built-in catalog of ready-made presets that add to the project's `.mcp.json` (saved via PR, with optional prep/setup hooks)** — Works identically to today's Unity flow under the hood, keeps existing Unity projects 100% compatible, and commits the tool config to the repo so collaborators and other machines get it too.
  2. **Built-in tools shipped inside wheelchair and enabled per project without editing `.mcp.json`** — Turning a built-in tool on stores a toggle (in project config or machine state) and wheelchair injects it at session start, keeping `.mcp.json` untouched and letting wheelchair update the tool definition automatically.
- **Recommendation:** Option 1 for compatibility and repo-level sharing, or Option 2 if Collin wants wheelchair-shipped tools to be first-class built-ins decoupled from `.mcp.json`.

### Q3: How should project-made tools (`.wheelchair/tools/` folder tools vs `.mcp.json` servers) appear together?
- **Context:** Projects can have folder tools (`.wheelchair/tools/<name>/`, edited via threads) and `.mcp.json` server tools (edited via Project Settings form and saved as a PR).
- **Options:**
  1. **Show both in the project tools list, clearly labeled by type** (e.g. `folder tool` / `MCP server`), keeping edit/remove controls on `.mcp.json` tools and "edit in a thread" hint on folder tools.
  2. **Keep folder tools and `.mcp.json` tools in separate subsections** under Project tools.
- **Recommendation:** Option 1 so users see all project-made tools in one place without having to know the difference between `.wheelchair/tools/` and `.mcp.json` up front.

### Q4: Agree the mockups
- **Context:** Project Settings UI changes visibly on both desktop and phone. Once layout and grouping are settled, a designer will produce mockups for Collin to review and agree.

## Watch List

Things noticed that need looking into — not yet decisions for the user. Written down the
moment they're spotted so they can't be forgotten, surfaced to the user one line at a
time as they appear, and emptied before Stage 1 exits.

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| 1 | `machine/lib/win-prompt.js` detects Unity by checking `args.includes('mcp-for-unity')` or `entry.unity === true` | Ensure built-in Unity tool continues to trigger the Windows Unity launch prompt without regression | no | pending |
| 2 | `docs/guide/projects-and-tools.md` and `protocol/tools.md` | Check whether user guide and protocol docs need updates when Project Settings changes | no | pending |

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|

## Spec

To be filled as decisions land.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- 2026-12-01: IDEA.md confirmed (mode: thorough). MAP.md completed against `3a10d276493a66dbb81f0eee7b4492fb48aaf7f3`.
