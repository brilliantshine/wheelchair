---
slug: your-copy-hardening
status: confirmed
mode: thorough
created: 2026-12-03
---

# Make "Your copy" solid

## What we're building

A hardening follow-up to the **Your copy** panel on the thread page. It adds automatic backup-and-clear so **Switch back** works from your phone even when an engine or tool rewrote files during a trial, automatic recovery when a first **Try** stops partway through, and a **Finish** action that automatically completes or undoes an interrupted switch. It also fixes the normal-use bugs left over from the first build.

## Why — the problem

Today, if an app, build tool, or game engine modifies files while you are trying a thread, **Switch back** refuses and leaves you to clean up the folder at your computer. If a first **Try** stops partway through (for example, a failed large-file download) or a switch is interrupted by a service restart or crash, the panel only tells you what happened and asks you to sort it out by hand. On top of that, the first build left behind a set of smaller bugs in the panel and machine service—such as stale confirmations, old refresh responses hiding progress, lingering "press Done" text, and slow git lookups causing misleading errors.

## What good looks like

- When files are modified or created while trying a thread, **Switch back** saves a safe backup commit of those leftovers, clears them, and returns your project folder to your original branch right from your phone.
- If a first **Try** fails partway through, the panel can recover your folder automatically without losing anything.
- If a switch is interrupted (for example, the machine service restarts mid-switch), the panel offers a **Finish** action that checks where the folder landed and either completes or undoes the switch automatically.
- Normal-use bugs from the first build's deferred list are fixed so the panel's status, progress, confirmations, and error messages stay accurate.
- Rare edge cases that don't happen in normal use are explicitly triaged during planning instead of bloating the change.

## Not doing

- Redesigning the overall **Your copy** workflow or adding new switching modes beyond Try, Update, Switch back, Finish, Forget, and Dismiss.
- Supporting multi-repo threads in **Your copy** (stays single-repo as built).
- Chasing rare, contrived failure paths (such as mid-trial folder re-cloning or invalid UTF-8 file names) unless a fix is trivial or explicitly chosen during planning.

## Constraints

- Never silently lose Collin's own work in his project folder; any files cleared during Switch back or recovery must be safely backed up first.
- Must work cleanly on top of the current **Your copy** implementation on `main` and keep all existing **Your copy** actions compatible.
- Follow the project's `CONTRIBUTING.md`, including updating `docs/guide/` if user-visible behavior changes.
