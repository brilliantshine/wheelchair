---
slug: edit-thread-stub
status: confirmed
mode: thorough
created: 2026-12-02
---

# Edit a thread stub

## What we're building

A way to edit a thread stub before it is started, so you can refine its title, description, or other details directly in the app. Instead of deleting and recreating a stub—or waiting until a lead opens it to correct what it says—you can update it in place.

## Why — the problem

Today, once a thread stub is saved (from the New thread screen or created by another thread), its text and details are fixed until you open it and start a conversation. If you spot a typo, want to add more context, or realize the idea changed before you're ready to start it, there is no way to update the stub itself.

## What good looks like

- You can open an unopened thread stub in the app, edit it, and save your changes.
- The updated details show up everywhere the stub appears (the stub page, the Threads list, and the project board).
- When you later start the stub, the lead starts with the updated details rather than the original ones.
- Once a stub has been started (or archived), editing it as a stub is no longer offered.

## Not doing

- Editing a thread after it has already been started (at that point it's an active conversation, not a stub).
- Turning a stub into a different kind of object (like a package) as part of editing.
- Changing how agents create or add to stubs automatically.

## Constraints

- Changes must persist cleanly in hub state and follow the app's existing server-side validation and authentication boundaries.
- Works cleanly on both phone and desktop screens.
