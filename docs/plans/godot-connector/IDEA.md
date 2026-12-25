---
slug: godot-connector
status: confirmed
mode: thorough
created: 2026-12-25
---

# Optional Godot connector

## What we're building

A Godot game engine connector for wheelchair, offered the same way as the Unity one: an
optional tool you add to a project. Once added, agents can work with that project's game in
Godot.

## Why — the problem

Wheelchair has a ready-made way to connect agents to Unity and nothing for Godot. Someone
making a Godot game has to find and wire up a tool by hand, and nothing keeps two agents
from ending up in each other's Godot.

## What good looks like

- Godot appears next to Unity under Browse wheelchair tools, with setup steps.
- After adding it to a Godot project, an agent can open its own copy of the game, run it,
  see it and read its errors.
- Two agents working on the same game at once each stay in their own copy.
- Finishing or merging an agent's work never loses unsaved work in Godot, and never closes
  a Godot the user opened.
- Projects that don't add it behave exactly as before.

## Not doing

- Exporting or publishing games.
- Setting up C# for Godot.
- Installing Godot for the user.
- Changing how the Unity connector behaves.

## Constraints

- Optional: added per project, never on by default.
- Must work with Godot on Windows while wheelchair runs in WSL, which is the setup available
  for live testing (Godot 4.8).
