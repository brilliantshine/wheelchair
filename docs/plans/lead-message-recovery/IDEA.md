---
slug: lead-message-recovery
status: confirmed
mode: thorough
created: 2026-12-11
---

# Recover a lead message a prompt ate

## What we're building

Wheelchair recognizes the Codex model picker and keeps queued lead messages away from it. When delivery to a quiet lead is unresolved, a card lets the user ask the app to check again. The app tries once more when it knows it withheld Enter and can safely continue.

## Why — the problem

One message appeared in the Claude lead’s transcript but stayed pending in the app. Claude had written the message’s tabs as spaces, so the app missed the match and held up worker results, messages, and a card press for more than four hours. A prompt can also swallow a message before the lead starts, leaving its queue stuck with no recovery action.

## What good looks like

- The reported Claude case settles when the transcript shows the same message with tabs written as spaces. The app moves on without resending it or matching an unrelated message.
- Other agents in the thread keep getting messages while the lead’s delivery is unresolved.
- When delivery is unresolved, dismissing the card checks again. If Enter may already have gone through and delivery stays unclear, the receipt stays pending. If Wheelchair held Enter and can safely submit the draft it owns, it does so once. Archive stops new retry dispatches.

## Not doing

Automatic answers to CLI prompts, delivery confirmation and retries for non-lead agents, or the separate timeout for relayed session commands.

## Constraints

Build on the merged idle backstop and reuse the existing checks for Claude messages delivered during a turn. Preserve the safeguards that prevent messages from reaching two leads during a handoff or being sent after Archive begins.
