---
slug: durable-lead-message-delivery
status: confirmed
mode: thorough
created: 2026-12-06
---

# Durable lead message delivery

## What we're building

Give each queued message, card answer, and saved reviewer report a receipt the app can check after a lost reply or a service restart. The receipt tells the app whether the original lead got the input and, if it did, whether the turn is still active or has ended.

## Why — the problem

The app can lose the reply that says a lead accepted input. If a service restarts or the lead is replaced before the app learns what happened, retrying can repeat an action, and waiting messages can arrive out of order. A late reply can also make an idle lead look busy again.

## What good looks like

- If the original lead got the input, it appears once in the visible history and leaves the queue. An ended turn stays idle. An active turn keeps the next ordinary delivery waiting.
- If the app confirms that input never reached the original lead, delivery can resume in order. A late request cannot type after the app has closed it out as unsent.
- If the app still cannot tell what happened, it keeps the input tied to the original session and holds later delivery even after a lead replacement. Receipt checks continue after either service restarts.
- A draft left by a queued send keeps the text and writing style prepared for that submission. If the app retries Enter, it checks that the original draft is still there.
- Saved reviewer reports still arrive one per ordinary turn. The receipt also covers the input that started the turn, even if its acknowledgment was lost. Send now and terminal interruption remain available on the leads that already support them.

## Not doing

Account selection, machine preparation, succession fencing, and the Agents display belong to Switch lead accounts. Detection of a missing Codex completion belongs to Recover missed Codex turn endings. Archive recovery, Pi/OpenRouter receipt enrollment, fuller recovery of interrupted account switches, browser-terminal draft submission recovery, and migration of permission prompts already open at upgrade are follow-ups. The permission exclusion includes older-Hub holds whose current Needs card has no verifiable link to its opening prompt. The hold stays in place until positive settlement or confirmed stop and replacement, even if a receipt-capable machine sends a delayed clear. The replacement keeps the waiting queue. Compaction and private consultations keep their existing restart and lost-reply behavior. On enrolled leads, submit prompts through chat while confirmed terminal permission responses remain available. An account switch can wait for the original pane’s receipt to settle. Until then, Archive can ask the user to wait while delivery or its turn is unsettled, and Pi uses its existing delivery path.

## Constraints

- The shared receipt contract ships independently so both parent fixes can rely on it.
- Preserve queue order and keep visible history consistent when acknowledgment is lost or both services restart before delivery is resolved.
