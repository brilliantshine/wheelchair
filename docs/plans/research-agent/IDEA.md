---
slug: research-agent
status: confirmed
mode: thorough
created: 2026-12-01
---

# Dedicated research agent

## What we're building

A dedicated research agent role in wheelchair that can be set to its own lighter, faster model and AI provider. It handles broader, heavier research—such as digging across a codebase, checking external docs, or comparing approaches—so the lead does not spend its slower, more expensive capacity doing that legwork itself.

## Why — the problem

Today, quick code lookups go to Scout, which is locked to the same AI provider as the lead and is hidden from the Agents screen. Code mapping can use another provider, but it only runs once at the start of a feature to write map files. There is no on-demand research agent that can run on a separate, faster provider for broader investigations without bloating the lead's conversation.

## What good looks like

- In **Settings → Models**, you can set a model tier and provider order for the research agent, defaulting to a lighter, faster tier.
- On-demand research can be handed off to the research agent, which returns clear, grounded findings instead of raw file dumps.
- The research agent appears on the **Agents** screen with its own terminal and follows wheelchair's usage balancing and capacity limits.
- Existing Scout lookups and Code mapping continue to work as they do today.

## Not doing

- Replacing Scout for quick, same-provider code lookups.
- Replacing Code mapping for generating and maintaining `docs/maps/` and `MAP.md`.
- Letting the research agent edit project code, make commits, or open pull requests.

## Constraints

- Must fit wheelchair's existing model-tier, provider-order, and usage-balancing settings.
- Must update `docs/guide/` so the user guide reflects the new role.
