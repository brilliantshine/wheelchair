---
slug: thread-rounds
status: confirmed
mode: thorough
created: 2026-12-24
---

# Keep going in the same thread after its work is done

## What we're building

When a thread's pull request has merged, the user can keep going in that same thread
instead of being sent to a new one. The next piece of work is a new round: same chat and
same lead, with a fresh branch, its own plan when it needs one, and its own pull request.

## Why — the problem

Today a merged pull request ends a thread's useful life. Even a one-line follow-up has to
open a new thread, whose lead starts from a written summary instead of the conversation.
Follow-up work is often very close to what was just built, so this is annoying and loses
context.

## What good looks like

- After a merge, asking for more work offers "Keep going here" beside opening a new thread.
- The lead recommends keeping going for closely related work, and recommends a new thread,
  saying why, when the request has nothing to do with this one. The user can pick either.
- A small follow-up goes straight to a fix and a new pull request in the same thread.
- A bigger follow-up goes through the full workflow again in the same thread.
- Earlier rounds stay readable in the chat, with their plans and pull requests.
- The thread list shows where the current round stands, not that the thread is merged.

## Not doing

- Removing separate follow-up threads. They stay for unrelated or parallel work.
- Working on two rounds at once in one thread.

## Constraints

- Nothing starts without the user's approval, as today.
- Existing threads and their finished work keep working.
