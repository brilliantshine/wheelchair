---
slug: lead-message-recovery
status: confirmed
mode: thorough
created: 2026-12-11
---

# Prevent lead messages from stalling

## What we're building

Wheelchair recognizes the Codex model picker and keeps queued lead messages away from it while it is visible. It recognizes the Claude message that already landed, and one unresolved lead message no longer holds up other agents.

## Why — the problem

One message appeared in the Claude lead’s transcript but stayed pending in the app. Claude had written the message’s tabs as spaces, so the app missed the match and held up worker results, messages, and a card press for more than four hours. Codex’s model picker can also intercept paste and Enter if Wheelchair mistakes it for the message box.

## What good looks like

- The reported Claude case settles when the transcript shows the same message with tabs written as spaces. The app moves on without resending it or matching an unrelated message.
- Other agents in the thread keep getting messages while the lead’s delivery is unresolved.
- With the Codex model picker visible, automated delivery keeps its place in the queue and sends no paste or Enter to the picker. The user can close the picker from Agents. If Enter may already have been sent and delivery stays unclear, Wheelchair keeps checking for evidence.

## Not doing

Receipt recovery cards, safe continuation of held drafts, restart-based recovery and older ambiguous receipts move to the dependent follow-up **Recover a held lead draft safely**. Automatic prompt answers, delivery confirmation and retries for non-lead agents, and the session relay timeout are outside this thread.

## Constraints

Build on the merged idle backstop and reuse the existing checks for Claude messages delivered during a turn. Preserve the safeguards that prevent messages from reaching two leads during a handoff or being sent after Archive begins.
