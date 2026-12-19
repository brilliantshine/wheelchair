---
slug: thread-6797facb6cb2
status: confirmed
mode: thorough
created: 2026-12-18
---

# Keep the lead responsive while work runs

## What we're building

Keep the thread lead responsive to the person's messages while the lead waits on tests, a helper, or recovery work. When the lead cannot respond, show what happened and provide a way to regain control.

## Why — the problem

In Restart project leads and assistants, the running lead accepted two status questions and kept polling the full test suite. The first reply took about four minutes. Nearby warnings concerned a sub-lead's queue and an ended worker, while the chat simply said the lead was working. Other threads recorded idle leads with messages waiting on a delivery hold. A worker or sub-lead failure is something the lead can handle only if the person can still reach the lead.

## What good looks like

- A direct status question gets a prompt reply while tests run or the lead handles a failed helper.
- Chat shows whether the person's message is waiting, has reached the running lead, or is blocked. The last confirmed activity explains the delay when there is evidence.
- If the lead itself cannot reply, the person sees the problem and can regain control without losing their message or unknowingly repeating an action.

## Not doing

- Restore tmux as a prerequisite.
- Fix every worker, sub-lead, or provider failure that can occur during a thread.

## Constraints

Recovery must preserve queued messages and existing decisions. Any diagnosis shown in chat must reflect what Wheelchair can confirm.
