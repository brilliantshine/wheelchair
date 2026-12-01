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

### Q2: How should a wheelchair-shipped tool (starting with MCP for Unity) be enabled for a project?
- **Context:** Today, clicking "Add MCP for Unity" runs `/project-tools/unity-prep` (finding Windows `uvx.exe` and fetching the server on WSL) and adds a `unity` server entry to the project's `.mcp.json` (saved via a PR). Future wheelchair tools might follow the same preset model or be shipped directly inside wheelchair.
- **Options:**
  1. **Add to the project's `.mcp.json` via PR (same as today)** — Built-in catalog items are ready-made tool presets with optional machine prep and setup notes; adding one puts it in `.mcp.json` (saved via PR). Existing Unity setups stay 100% compatible and travel with the repo.
  2. **Enable in wheelchair without editing `.mcp.json`** — Wheelchair keeps the tool definition itself and stores a per-project on/off toggle, injecting enabled built-in tools at session start and updating them automatically when wheelchair updates.
- **Recommendation:** Option 1 (`mcp-preset`) for full compatibility with existing `.mcp.json` Unity setups, repo-level sharing, and minimal moving parts.

### Q3: Agree the mockups
- **Context:** Project Settings UI changes visibly on both desktop and phone. Designer session is creating desktop and phone mockups for the unified active tools list + browseable built-in catalog.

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
| 1 | Use a unified active tools list (badged by source: Wheelchair, This project, Shared) plus a browseable built-in catalog to add tools that come with wheelchair. | Keeps Project Settings focused on what the project actually uses while keeping built-in tools one tap away without dedicated per-tool buttons. | user |
| 2 | Show project-made folder tools (`.wheelchair/tools/`) and `.mcp.json` servers together in the active list, clearly labeled by type and keeping each kind's existing edit flow (inline form + Save PR for `.mcp.json`; "edit in a thread" for folder tools). | Avoids splitting a project's own tools across two separate sections while preserving existing editing boundaries. | defaulted |
| 3 | Show built-in tool setup notes (such as Unity Editor instructions and Windows prep status) only inside that tool's catalog item and its active card when added, removing the always-visible Unity paragraph from Project Settings. | Prevents non-Unity projects from seeing Unity-specific setup instructions. | defaulted |

## Spec

### Layout and navigation (Project Settings — Tools tab)
- Replace the separate "Folder tools" and "Tools" sections and remove the dedicated **Add MCP for Unity** button and its always-visible hint paragraph.
- Show one unified **Tools** list of all tools active for the selected project:
  - Project-made folder tools (`.wheelchair/tools/<name>/`) badged `This project` + kind (`script` / `server`), with their existing status/key lines and "To add or change a folder tool, ask in a thread" guidance.
  - Shared folder tools badged `Shared` + kind (`script` / `server`).
  - Project `.mcp.json` servers badged `This project` (or `Wheelchair` when recognized as a built-in wheelchair tool, such as MCP for Unity), keeping Edit / Remove / Runs on Windows / Save PR controls.
- Provide a browseable **Tools from wheelchair** (built-in catalog) control/panel where users can see all tools that ship with wheelchair (starting with MCP for Unity), read each tool's short description and setup instructions, and add it to the project.
- Keep the **Add custom tool** button (formerly "Add a tool") for manually adding a `.mcp.json` server.
- Keep the **Keys** section and waiting-PRs banner intact.

*(Remaining architecture, catalog registry, storage/prep behavior, mockups, and validation commands to be filled as Q2 and mockups settle.)*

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
- 2026-12-01: Q1 answered (`Active list + built-in catalog`). Starting designer for desktop and phone mockups.
