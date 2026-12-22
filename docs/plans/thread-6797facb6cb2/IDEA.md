---
slug: thread-6797facb6cb2
status: confirmed
mode: thorough
created: 2026-12-18
---

# Recover messages when a helper stops

## What we're building

Reject new sends to confirmed ended helpers. When a helper ends with messages already waiting, preserve them for the agent managing the work and ask the person for help only when there is a decision or recovery action they can take.

## Why — the problem

In Restart project leads and assistants, the lead replied to a worker nearly three hours after it stopped. Wheelchair queued the reply and later posted a warning with only Dismiss. Other helpers ended with messages already waiting. Of 23 saved ended-agent queue warnings, 22 were dismissed.

## What good looks like

- The sender receives an immediate, clear refusal when a helper is confirmed stopped or ended.
- The agent managing the work can tell which messages were left behind and decide what still needs doing.
- A helper exit only asks for the person's attention when the person can take action.

## Not doing

- Change how leads run tests, wait for pull requests, or respond in chat.
- Redesign the lead composer, its delivery labels, or the lead restart flow.
- Automatically resend a recovered message or assign work to a replacement.

## Constraints

Keep existing delivery evidence, result cards and queued messages. Confirm a helper's exit before retiring its queue or clearing its active state. Recover messages without repeating effects.
