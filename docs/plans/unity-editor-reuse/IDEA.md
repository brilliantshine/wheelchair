---
slug: unity-editor-reuse
status: confirmed
mode: thorough
created: 2026-12-24
---

# Reuse the open Unity editor

## What we're building

Agents working on the same project copy should reuse its open Unity editor. If Unity is still starting, agents should wait for it to connect.

## Why — the problem

Repeated launches can cost Collin five minutes each. Unity can already be running while the agent sees zero connected editors.

## What good looks like

An agent can check a scene, do other work and check again without reopening Unity. Another agent working on that same copy can use the editor if it is still open. The plan explains when ending a session can close the editor and where evidence of earlier closures is missing.

## Not doing

Changing how unrelated apps close or sharing one editor between different project copies.

## Constraints

Agents must verify the exact project copy before acting and respect requests to close Unity.
