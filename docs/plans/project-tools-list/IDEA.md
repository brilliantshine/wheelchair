---
slug: project-tools-list
status: confirmed
mode: thorough
created: 2026-12-01
---

# Project tools list in settings

## What we're building

Replace the one-off "Add MCP for Unity" button in Project Settings with a general tools list that shows tools that come with wheelchair alongside tools a project has made for itself. When wheelchair ships more built-in tools in the future, they appear in this list instead of needing new dedicated buttons.

## Why — the problem

Right now Project Settings has a dedicated button and setup hint hardcoded just for MCP for Unity. That does not scale once wheelchair includes more built-in tools, and there is no single clear place to browse what wheelchair provides versus what a project defined on its own.

## What good looks like

- Project Settings no longer has a standalone "Add MCP for Unity" button.
- Project Settings lists the tools that come with wheelchair (starting with MCP for Unity) so you can see what is available and add or use them in a project.
- Project Settings also lists the tools a project made for itself, with a clear distinction between wheelchair's built-in tools and project-made tools.
- Adding future built-in tools to wheelchair adds them to the list without building another one-off button in Project Settings.
- Existing projects that already use MCP for Unity or custom project tools keep working as before.

## Not doing

- Building brand-new built-in tools beyond MCP for Unity in this thread.
- Rewriting how agents connect to or run tools at session start.
- Redesigning global Settings outside what is needed for Project Settings.

## Constraints

- Existing project tool setups (including already-added MCP for Unity entries) must stay compatible.
- Project Settings must stay clean and readable on both phone and desktop screens.
