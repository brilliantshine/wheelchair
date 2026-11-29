---
slug: project-setup-clone
status: confirmed
mode: thorough
created: 2026-11-29
---

# Easier project setup and cloning

## What we're building

Make starting a new project or continuing an existing one on a machine straightforward from the app. You can either pick a folder for a brand-new project and have wheelchair handle the initial git setup, or provide an accessible GitHub URL to clone it into a chosen folder (defaulting to the repo name if left unspecified). When an existing copy of that repo or project already lives inside folders wheelchair can access, wheelchair detects it and routes you there instead of creating a duplicate.

## Why — the problem

Starting or continuing a project on a new machine is currently tedious. You have to drop to a terminal to initialize a new git repo and make an initial commit, or manually clone a GitHub repo into the right directory, and remember whether you already have a copy of it somewhere on that machine.

## What good looks like

- Picking a folder for a new project handles the git setup (creating a new repo, initial commit, and related basics) so the project is ready to work in without manual terminal steps.
- Providing a valid GitHub URL accessible to the user's GitHub account clones it into the specified folder, or into a folder named after the repo when no folder is specified.
- Invalid or inaccessible GitHub URLs fail clearly without leaving a broken setup behind.
- When a duplicate repo or project already exists within folders wheelchair can access, wheelchair detects it and routes you to the existing one rather than creating a second copy.
- Duplicate detection only looks inside folders wheelchair can access.

## Not doing

- Scanning or touching folders outside what wheelchair can access.
- Supporting non-GitHub git hosts.
- Setting up GitHub authentication or credentials from scratch (relies on the machine's existing GitHub access).

## Constraints

- Duplicate detection is limited to folders wheelchair can access.
- Cloned URLs must be valid GitHub URLs accessible to the user's GitHub account on that machine.
