# Map: feature packages

The current hooks and their file:line evidence are in [thread coordination and package hooks](../../maps/feature-package-hooks.md), checked against origin/main and this worktree. The older sidebar and Agents maps changed since their checks; use the focused current flow for overlapping claims.

```text
coordinator lead -> stub card -> child record -> open -> member lead
       |                                           |
       -> project list and lead messages <----------
       -> separate per-thread Agents trees
```

- A stub captures one parent and an optional merge dependency; `adds_to` only adds context to an unopened stub. Neither is an ordered, durable membership registry. Archive keeps the record, but the sidebar separates archives and the Agents API excludes them (`viewer/app/threads.js:123`, `viewer/app/cards.js:288`, `viewer/pages/threads.js:136`, `viewer/app/agents.js:69`).
- Project grouping and the project lead already collect threads by project, not by package. Project-lead actions provide a precedent for user-directed cross-thread operations, but that lead is a special conversation with different permissions from an ordinary feature lead (`viewer/pages/threads.js:175`, `viewer/app/project-lead-actions.js:20`, `viewer/app/sessions.js:866`).
- The Agents tree assumes one root and one thread's sessions; its node click selects within that tree, with no existing double-click navigation to another lead. A package tree requires cross-thread nodes and navigation (`viewer/app/agents.js:69`, `viewer/pages/agents.js:198`). The thread header and shared thread sidebar are existing presentation hooks (`viewer/pages/thread.js:306`, `viewer/pages/threads.js:175`).
- Lead messaging is limited to reachable threads on the same machine, with a reach link for other projects, and can be held for a later lead. A coordinator using it inherits these constraints (`viewer/app/cards.js:261`, `viewer/app/hub.js:283`).

Not checked: future package migration, import/export, detailed UI accessibility, and deployed versions on other machines.
