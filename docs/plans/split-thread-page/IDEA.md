---
slug: split-thread-page
status: confirmed
mode: two-part
created: 2026-12-29
---

# Split the thread page script into smaller files

## What we're building

The script behind every thread page is one file of about 7,700 lines, written as essentially one giant function. We are splitting it into focused files that each look after one part of the page, such as drafts, cards or scrolling.

## Why — the problem

More than 130 changing values are shared across the whole file, so a change to one part of the page can quietly break another. The file is slow for agents to read, and two threads that touch the page easily collide in it.

## What good looks like

- A thread page looks and works exactly as before on phone and desktop: chat updates, scrolling, drafts, cards and popups.
- Every resulting file is under 1,000 lines, and most are under 500. The very long function that draws cards is broken up.
- Each changing value has one file that owns it, and that is written down where agents will find it.
- The viewer's guide for agents and the list that picks which tests to run match the new files.

## Not doing

- No visible changes, new features or redesign.
- No fixing of unrelated bugs found along the way; they are reported instead.
- No splitting of other large files, the page's styles or old tests.

## Constraints

- No build step and no new runtime dependency.
- The project's size and lint rules apply (CONTRIBUTING.md). They compare against main; there is no list of recorded sizes to update.
- Work starts from main with "Mockups side by side" merged (pull request 454).

## Log

Build accepted: approval 0fd49507-68dd-e353-af50-d6be24e3dadb
