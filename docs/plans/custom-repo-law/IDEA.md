---
slug: custom-repo-law
status: confirmed
mode: thorough
created: 2026-12-02
---

# Custom repo law file per project

## What we're building

Let a user point a project at a specific file in its repository to serve as that project's repo law document (for example, `AGENTS.md` or another rules file), instead of only checking `CONTRIBUTING.md`. When no custom file is set, wheelchair keeps its existing `CONTRIBUTING.md` lookup unchanged.

## Why — the problem

Today, wheelchair agents only look for `CONTRIBUTING.md`, `.github/CONTRIBUTING.md`, or `docs/CONTRIBUTING.md` as the repo law. Private repositories and projects that already keep their repo rules in another file—such as `AGENTS.md`—get no repo law enforcement unless the owner creates or duplicates a `CONTRIBUTING.md`.

## What good looks like

- In a project's Settings tab, you can set a custom repo law file path for that project, change it, or clear it back to the default `CONTRIBUTING.md` lookup.
- Agents started in that project read and follow the configured file as the repo law when planning, reviewing, building, and verifying work.
- Projects without a custom path behave exactly as they do today.
- Multi-repo projects handle custom repo law settings cleanly and predictably.

## Not doing

- Adding a freeform project-instructions text box in wheelchair's UI (this feature points to a file inside the repository; per-role instructions remain in Settings → Agent behavior).
- Loading repo law files from outside the repository checkout.
- Changing which agent roles receive the repo law rules (researchers, the personal assistant, and project leads stay excluded, and steps-only checks still skip repo law).

## Constraints

- Existing projects with no custom repo law configured must continue using the default `CONTRIBUTING.md` lookup with no migration step required.
- Repo law semantics stay the same: agents read the file from their own checkout at the merge-base (with any planned amendments), and there are no waivers.
