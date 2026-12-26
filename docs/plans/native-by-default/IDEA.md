---
slug: native-by-default
status: confirmed
mode: thorough
created: 2026-12-25
---

# Agents without terminals, everywhere

## What we're building

Wheelchair starts every agent without a terminal, for every project on every install.
Existing installs and projects move over on their own, with no config file to edit. When an
agent never starts on a message it was sent, the thread's lead is prompted to deal with it.

## Why — the problem

Terminals were only removed for projects listed by hand in a machine's config file. Every
other project, and every new install, still gets terminal agents without being told.
Collin believed terminals were gone. On another install, all 32 agents in one thread ran
in terminals; one message never started its agent, and the thread sat silent for about 45
minutes until Collin asked what was going on.

## What good looks like

- On a new install, adding a project and starting a thread gives agents with no terminal.
- After updating an existing install, new threads in every project do the same, with no
  file to edit.
- Agents that were already running in terminals during the update can finish or move over
  without losing work or messages.
- When an agent does not start on a message, its thread's lead acts on it without Collin
  having to notice first.
- If something on a computer prevents terminal-free agents, the app says what and how to
  fix it.

## Not doing

- Removing the terminals used to sign in to AI accounts.
- Giving agents more access than terminal agents have today. By default those already edit
  code, run tests and use Git as the user without asking, and terminal-free agents keep
  that same access in every project.

## Constraints

- Wheelchair runs on Linux, Macs and Windows through WSL.
- Updating must not strand running agents or leave a project unable to start any.
