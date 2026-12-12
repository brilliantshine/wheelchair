---
slug: lead-message-recovery
status: confirmed
mode: thorough
created: 2026-12-11
---

# Recover a lead message a prompt ate

## What we're building

When a lead goes quiet after the app tries to send it a message, the app checks whether the lead picked it up. If a prompt may have swallowed it, the app shows a recovery card. Dismissing the card checks again and allows one retry when the message never started and the lead is ready to receive it.

## Why — the problem

One message appeared in the Claude lead’s transcript but stayed pending in the app. Claude had written the message’s tabs as spaces, so the app missed the match and held up worker results, messages, and a card press for more than four hours. A prompt can also swallow a message before the lead starts, leaving its queue stuck with no recovery action.

## What good looks like

- The reported Claude case settles when the transcript shows the same message with tabs written as spaces. The app moves on without resending it or matching an unrelated message.
- Other agents in the thread keep getting messages while the lead’s delivery is unresolved.
- When recovery is needed, the card tells the user what to do. Dismissing it retries only when the message never started and it is safe to send. A late confirmation or repeated request causes no duplicate delivery. Once Archive begins, recovery cannot send the message.

## Not doing

Automatic answers to CLI prompts, delivery confirmation and retries for non-lead agents, or the separate timeout for relayed session commands.

## Constraints

Build on the merged idle backstop and reuse the existing checks for Claude messages delivered during a turn. Preserve the safeguards that prevent messages from reaching two leads during a handoff or being sent after Archive begins.
