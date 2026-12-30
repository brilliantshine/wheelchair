# Stubs and follow-ups

A stub is a saved starting point for another thread. It waits until you open it.

### When does a follow-up become a stub?

A follow-up becomes a stub when it needs its own thread, such as a new idea during a build, a split-off feature or a later problem. Its summary carries the request, what the original thread learned, and links to relevant plans and pull requests, proposals to merge changes. The stub's own lead does not start just because the stub was created. When a lead creates a stub in a project with groups, it can place the stub in a fitting group right away. If it is left ungrouped, its own lead tries to place it when opened.

Source: `protocol/app/lead.md:1650`, `protocol/app/lead.md:354`, `protocol/app/lead.md:1631-1638`, `protocol/app/lead.md:1633`, `viewer/app/threads.js:330-332`

### What am I approving on a follow-up card?

Open the scope details before choosing to read the full title, summary, dependency,
commits and board group. For an addition, the details show the destination and the
exact text to add. You can open and close the details before submitting a choice and
read them again after answering. Older cards may still show their brief inline.

Use the offered button or answer in the card's text box with an unconditional yes
to its exact scope. A change to the scope needs a new offer. Plan and fix choices use
their usual approval rules. When the app confirms the same proposal again, your
new approval can reuse the follow-up in its current location. The lead checks any
uncertain earlier result before offering it again.

A group rename keeps the approved destination. If the group disappears before the
follow-up is available, the lead needs a new approval for another destination.
An already published follow-up stays available for reuse. An addition can go only
to the named unopened thread while it is still eligible.

If a usage limit interrupts a typed answer before the lead classifies it, the
replacement can receive that answer privately. It handles any later stop or correction
first. If the app cannot confirm the original delivery, the lead asks for a new decision.

Source: `protocol/app/cards-lead.md:97-120`, `protocol/app/lead.md:139-169`, `viewer/app/API.md:147-169`, `viewer/pages/thread/cards-plan.js:40`, `viewer/pages/assistant-popup.js:1039`, `viewer/app/follow-through-consent.js:386`, `viewer/app/follow-through-consent.js:461-479`, `viewer/app/follow-through-consent.js:501-518`, `viewer/app/follow-through.js:301-306`

### How do I start a thread about something left out?

Press **Start a thread about it** on an item in the done card, the box reporting finished work. The press approves a stub for that item. Open the stub when you want to start. A follow-up needing its parent thread's unmerged work can wait for the parent, or you can choose to start it now.

Source: `protocol/app/lead.md:1044-1045`, `protocol/app/lead.md:1631-1643`, `viewer/app/threads.js:529`, `viewer/pages/thread/cards-finish.js:20`, `viewer/pages/thread/stub.js:233`

### Can I save an idea without starting work?

Yes. Save it from the New thread screen with a message or attachment. It has no parent thread and no lead, the agent that runs a thread and talks to you, until you open it; the saved text becomes the lead's starting context. You can choose a group, leave it on **Auto** for automatic placement, or pick **Ungrouped** to keep it ungrouped.

With Project leads on and existing board groups, **Auto** asks the project lead to place the stub in a fitting existing group in the background after any files finish uploading. It starts the project lead or silently wakes it if stopped, unless it is waiting on your decision. The request and reply stay hidden from chat. It never creates a group or overrides your choice; if no group fits or the stub is not placed, its own lead can still place it when you open it.

Unopened stubs saved in Backlog by default are hidden from the Threads list until opened or until you check Backlog on the Projects Board. Find and open them from that board.

Source: `viewer/app/project-lead.js:381-439`, `viewer/app/project-lead.js:450-460`, `viewer/app/routes.js:1696-1742`, `protocol/app/project-lead.md:109`, `viewer/app/boards.js:15-17`, `viewer/app/boards.js:22-23`, `viewer/app/boards.js:96-99`, `viewer/pages/threads.js:238-240`, `viewer/pages/project-board.js:195-200`, `viewer/pages/project-board.js:213-214`, `viewer/pages/new.js:363`, `viewer/pages/new.js:372`, `protocol/app/lead.md:354`, `viewer/pages/new.js:1012`, `viewer/pages/new.js:1016`, `viewer/app/threads.js:280`, `viewer/app/threads.js:311`, `viewer/app/threads.js:330-332`, `viewer/app/threads.js:545`, `viewer/app/threads.js:546`

## Can I edit a saved stub before starting it?

Yes. On an unopened stub page, press **Edit** to change its title and text, or to [pick its starting branch](threads.md#which-branch-do-saved-ideas-and-follow-ups-use). Already-attached files stay untouched. Started, archived or handed-off threads and package parts cannot be edited this way.

Source: `viewer/pages/thread/stub.js:16`, `viewer/pages/thread/stub.js:119-120`, `viewer/pages/thread/stub.js:155`, `viewer/pages/thread/stub.js:246`, `viewer/app/threads.js:485-487`, `viewer/app/threads.js:503-508`, `viewer/app/threads.js:517`

### Does deferred work get a follow-up automatically?

Outside packages, a two-part plan saves its deferred list for you to start next, move to a new thread, or leave. Package members create a follow-up stub after done. A proof of concept lists deferred items on the done card but creates no automatic follow-up; use **Start a thread about it** if you want one. See [plan modes](plan-modes.md).

Source: `protocol/app/cards-lead.md:55-62`, `protocol/app/lead.md:1095-1096`
