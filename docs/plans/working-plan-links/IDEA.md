---
slug: working-plan-links
status: confirmed
mode: thorough
created: 2026-12-18
---

# Open plan links from chat

## What we're building

When an agent links to a plan or another thread document that Wheelchair already displays, tapping the link should open that document in the app. This should work for recognizable links in existing messages as well as new replies.

## Why — the problem

Agents sometimes send links to files in their worktree. In the reported example, tapping “draft plan” opened a browser error even though the plan was saved and could be opened through the thread's document page.

## What good looks like

- Tapping the draft plan link from the reported example opens the plan for the correct thread.
- Supported thread document links work when agents send them in new replies.
- A link whose document cannot be found or opened gives the reader a clear outcome without sending them to an unrelated document.
- Ordinary web links still work.

## Not doing

Browsing arbitrary files on the agent's machine or making unavailable documents public.

## Constraints

Keep the existing rules for who can open a thread document. The reader should not need access to the agent's checkout.
