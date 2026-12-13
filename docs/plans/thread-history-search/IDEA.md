---
slug: thread-history-search
status: confirmed
mode: thorough
created: 2026-12-12
---

# Search inside a thread

## What we're building

Give a thread its own search box. Search the visible conversation, including older messages that haven't been loaded, and open the selected match in the conversation.

## Why — the problem

Browser find can only see messages already on the page. In a long thread, finding an old reply can mean loading and searching page after page.

## What good looks like

- On a phone or desktop, enter a phrase and see enough text to recognize the right result.
- Open a result and see its message in context, even if it was far back in the conversation.
- Keep browser find available for messages already on the page.

## Not doing

Project-wide search, changes to how older pages load, and changes to historical message links are outside this feature.

## Constraints

Use the earlier phone and desktop search mockups as a starting point and work with the thread history API in place when this follow-up started. Keep search within the conversation available to the reader, including the current import boundary. Use the engineering pilot and save the result with the plan.
