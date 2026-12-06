---
slug: durable-lead-message-delivery
status: confirmed
mode: thorough
created: 2026-12-06
---

# Durable lead message delivery

## What we're building

Give each queued message, card answer, and saved reviewer report a receipt the app can check after a lost reply or a service restart. The receipt tells the app whether the original lead got the input and, if it did, whether the turn is still active or has ended. Pending terminal Enter presses get the same protection when they could affect which turn is current.

## Why — the problem

The app can lose the reply that says a lead accepted input. If a service restarts or the lead is replaced before the app learns what happened, retrying can repeat an action, and waiting messages can arrive out of order. A late reply can also make an idle lead look busy again.

## What good looks like

- If the original lead got the input, it appears once in the visible history and leaves the queue. An ended turn stays idle. An active turn keeps the next ordinary delivery waiting.
- If the app confirms that input never reached the original lead, delivery can resume in order. A late request cannot type after the app has closed it out as unsent.
- If the app still cannot tell what happened, it keeps the input tied to the original session and holds later delivery even after a lead replacement. Receipt checks continue after either service restarts.
- A draft left in the terminal keeps the exact text and writing style prepared for that submission. A pending Enter is settled on its original session before a waiting turn end or another send can release the queue.
- Saved reviewer reports still arrive one per ordinary turn. The receipt also covers the input that started the turn, even if its acknowledgment was lost.

## Not doing

Account selection, machine preparation, succession fencing, and the Agents display belong to Switch lead accounts. Detection of a missing Codex completion belongs to Recover missed Codex turn endings. Archive recovery, Pi/OpenRouter receipt enrollment, and fuller recovery of interrupted account switches are follow-ups. An account switch can wait for the original pane’s receipt to settle. Until then, Archive can ask the user to wait while delivery or its turn is unsettled, and Pi uses its existing delivery path.

## Constraints

- The shared receipt contract ships independently so both parent fixes can rely on it.
- Preserve queue order and keep visible history consistent when acknowledgment is lost or both services restart before delivery is resolved.
