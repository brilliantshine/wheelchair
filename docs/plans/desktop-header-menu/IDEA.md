---
slug: desktop-header-menu
status: confirmed
mode: thorough
created: 2026-12-08
---

# Less crowded thread header on wide screens

## What we're building

On wide screens (desktop and tablet browsers), the thread page's top bar gets tidier: the less-used thread actions move into a menu, so the bar keeps to one line with the thread's title and the controls used most. The Mockups button stays in plain view whenever a thread has mockups.

## Why — the problem

On a wide screen, the thread's top bar shows the title and status next to a row of separate buttons: Group, Open in terminal, Verification, Agents, Export and Archive. It already feels packed. Now that threads with mockups also get a Mockups button, the bar may wrap onto two lines. That pushes the conversation down and makes the title and the buttons that matter harder to find. Phones already got a menu for these actions in an earlier change, but wide screens were deliberately left as they were.

## What good looks like

- On a typical desktop window, the thread's top bar fits on one line, even when the Mockups button is showing.
- The title, the thread's status and the controls used most stay visible without opening anything.
- When a thread has mockups, the Mockups button is easy to spot in the bar.
- Everything that moved into the menu is still easy to reach and works as before, including the Archive confirmation and the Verification setting.
- A Verification level that isn't the default stays noticeable even when it sits inside the menu.
- The bar still looks tidy when the window is narrowed toward phone width.

## Not doing

- Changing the phone header, which already has its own menu.
- Changing what any action does, or adding new thread actions.
- Redesigning the app's main navigation bar, the message box, or other pages.

## Constraints

- Every action the header offers today stays reachable, with its confirmation steps and live updates.
- Works in Chromium and Firefox, with a mouse, keyboard and touch.
