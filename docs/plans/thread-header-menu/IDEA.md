---
slug: thread-header-menu
status: confirmed
mode: thorough
created: 2026-12-01
---

# Less cramped thread header

## What we're building

A more compact top header for thread pages that tucks thread action controls into a menu instead of showing them all as separate buttons across multiple rows. This leaves more vertical room for reading messages and acting on cards, especially on a phone.

## Why — the problem

Today, the sticky thread header holds the title, machine badge, branch/agent details, and several action buttons (`Open in terminal`, `Verification`, `Agents`, `Export`, `Archive`). On a phone, those buttons wrap onto two extra rows and stay pinned while scrolling, taking up roughly a third of the screen along with the top app bar and pinned strip and making the chat area feel cramped.

## What good looks like

- Opening a thread on a phone leaves noticeably more vertical space for the conversation and cards.
- The thread's actions (terminal, verification level, agents, export, archive, etc.) are still easy to reach through a header menu without cluttering the top bar.
- Important state (such as a non-default verification level or archive confirmation) remains clear and safe to use.
- Existing thread actions keep working reliably across phones and desktop browsers.

## Not doing

- Redesigning the top app navigation bar (`Projects` / `Threads` / `Agents`) or the bottom message composer.
- Changing how individual actions work on the server or adding new thread actions.
- Changing the thread list, Agents page, or other top-level pages.

## Constraints

- Every action currently reachable from the thread header must remain reachable, including confirmation steps (such as archiving) and live state updates.
- Works cleanly in both Chromium and Firefox, on narrow phone screens and wider desktop screens, with keyboard and touch access.
