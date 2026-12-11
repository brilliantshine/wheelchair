# Stubs and follow-ups

A stub is a saved starting point for another thread. It waits until you open it.

### When does a follow-up become a stub?

A follow-up becomes a stub when it needs its own thread, such as a new idea during a build, a split-off feature or a later problem. Its summary carries the request, what the original thread learned, and links to relevant plans and pull requests, proposals to merge changes. The stub's own lead does not start just because the stub was created. When a lead creates a stub in a project with groups, it can place the stub in a fitting group right away. If it is left ungrouped, its own lead tries to place it when opened.

Source: `protocol/app/lead.md:1489`, `protocol/app/lead.md:265`, `protocol/app/lead.md:1465-1468`, `protocol/app/lead.md:1472`, `viewer/app/threads.js:136-138`

### How do I start a thread about something left out?

Press **Start a thread about it** on an item in the done card, the box reporting finished work. The press approves a stub for that item. Open the stub when you want to start. A follow-up needing its parent thread's unmerged work can wait for the parent, or you can choose to start it now.

Source: `protocol/app/lead.md:882`, `protocol/app/lead.md:1470`, `viewer/app/threads.js:313`, `viewer/pages/thread.js:691`, `viewer/pages/thread.js:1876`

### Can I save an idea without starting work?

Yes. Save it from the New thread screen with a message or attachment. It has no parent thread and no lead, the agent that runs a thread and talks to you, until you open it; the saved text becomes the lead's starting context. You can choose a group, leave it on **Auto** for automatic placement, or pick **Ungrouped** to keep it ungrouped.

With Project leads on and existing board groups, **Auto** asks the project lead to place the stub in a fitting existing group in the background after any files finish uploading. It starts the project lead or silently wakes it if stopped, unless it is waiting on your decision. The request and reply stay hidden from chat. It never creates a group or overrides your choice; if no group fits or the stub is not placed, its own lead can still place it when you open it.

Unopened stubs saved in Backlog by default are hidden from the Threads list until opened or until you check Backlog on the Projects Board. Find and open them from that board.

Source: `viewer/app/project-lead.js:288-312`, `viewer/app/project-lead.js:323-347`, `viewer/app/routes.js:1382-1405`, `protocol/app/project-lead.md:47`, `viewer/app/boards.js:15-17`, `viewer/app/boards.js:22-23`, `viewer/app/boards.js:96-99`, `viewer/pages/threads.js:231-233`, `viewer/pages/project-board.js:195-200`, `viewer/pages/project-board.js:213-214`, `viewer/pages/new.js:363`, `viewer/pages/new.js:372`, `protocol/app/lead.md:265`, `viewer/pages/new.js:969`, `viewer/pages/new.js:972`, `viewer/app/threads.js:93`, `viewer/app/threads.js:123`, `viewer/app/threads.js:136-138`, `viewer/app/threads.js:328`, `viewer/app/threads.js:329`

## Can I edit a saved stub before starting it?

Yes. On an unopened stub page, press **Edit** to change its title and text. Already-attached files stay untouched. Started, archived or handed-off threads and package parts cannot be edited this way.

Source: `viewer/pages/thread.js:1755`, `viewer/pages/thread.js:1775-1776`, `viewer/pages/thread.js:1803`, `viewer/pages/thread.js:1889`, `viewer/app/threads.js:271-273`, `viewer/app/threads.js:288-293`

### Does deferred work get a follow-up automatically?

Partly. A two-part plan with deferred items creates a follow-up stub after done. A proof of concept lists deferred items on the done card but creates no automatic follow-up; use **Start a thread about it** if you want one. See [plan modes](plan-modes.md).

Source: `protocol/app/lead.md:924`, `protocol/app/lead.md:931`
