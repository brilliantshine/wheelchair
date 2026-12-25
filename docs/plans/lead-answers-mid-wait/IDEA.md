---
slug: lead-answers-mid-wait
status: confirmed   # draft | confirmed
mode: thorough   # thorough | two-part | proof-of-concept
created: 2026-12-23
---

# Leads answer you while they wait

## What we're building

When you message a thread lead or project lead while it is busy waiting on a long command
(such as waiting for a pull request's checks), the lead notices your message and answers
it within about a minute, then carries on with what it was doing.

## Why — the problem

Leads sometimes ghost you. A lead in the middle of a long wait does not answer until the
whole wait is over, which can be many minutes. Messages like "is it done?" or "hello?"
pile up with no reply, and the only way to get through today is Stop and send, which
cancels what the lead was waiting on.

## What good looks like

- You message a lead that is in a long wait; a reply appears in the thread within about a
  minute, without pressing Stop.
- The lead then picks its wait back up; the work it was doing is not lost or restarted.
- This works for both thread leads and project leads.

## Not doing

- Changing how Stop or Stop and send behave.
- Making terminal (non-native) leads answer mid-wait.
- Showing GPT leads' mid-wait answers when the turn started privately: split to its own thread ("Show GPT leads' answers while they wait").

## Constraints

- Leads running natively on any supported AI (Claude, GPT, Gemini) should behave the same
  from the user's point of view, as far as each AI allows.
