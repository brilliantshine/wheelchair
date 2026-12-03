# Stubs and follow-ups

A stub is a saved starting point for another thread. It waits until you open it.

### When does a follow-up become a stub?

A follow-up becomes a stub when it needs its own thread, such as a new idea during a build, a split-off feature or a later problem. Its summary carries the request, what the original thread learned, and links to relevant plans and pull requests, proposals to merge changes. No agent session starts just because the stub was created.

Source: `protocol/app/lead.md:1043`, `protocol/app/lead.md:1046`, `protocol/app/lead.md:1050`, `viewer/app/threads.js:105`

### How do I start a thread about something left out?

Press **Start a thread about it** on an item in the done card, the box reporting finished work, then open the resulting stub when you want to start. A follow-up needing its parent thread's unmerged work can wait for the parent, or you can choose to start it now.

Source: `protocol/app/lead.md:576`, `protocol/app/lead.md:1048`, `viewer/app/threads.js:240`, `viewer/pages/thread.js:133`

### Can I save an idea without starting work?

Yes. Save it from the New thread screen with a message or attachment. It has no parent thread and no lead, the agent that runs a thread and talks to you, until you open it; the saved text becomes the lead's starting context.

Source: `viewer/pages/new.js:881`, `viewer/pages/new.js:883`, `viewer/app/threads.js:70`, `viewer/app/threads.js:93`, `viewer/app/threads.js:105`, `viewer/app/threads.js:249`, `viewer/app/threads.js:250`

## Can I edit a saved stub before starting it?

Yes. On an unopened stub page, press **Edit** to change its title and text. Already-attached files stay untouched. Started, archived or handed-off threads and package parts cannot be edited this way.

Source: `viewer/pages/thread.js:939`, `viewer/pages/thread.js:959-960`, `viewer/pages/thread.js:965`, `viewer/pages/thread.js:1049`, `viewer/app/threads.js:199-201`, `viewer/app/threads.js:216-221`

### Does deferred work get a follow-up automatically?

Partly. A two-part plan with deferred items creates a follow-up stub after done. A proof of concept lists deferred items on the done card but creates no automatic follow-up; use **Start a thread about it** if you want one. See [plan modes](plan-modes.md).

Source: `protocol/app/lead.md:581`, `protocol/app/lead.md:587`
