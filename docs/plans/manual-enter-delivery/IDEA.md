---
slug: manual-enter-delivery
status: confirmed   # draft | confirmed
mode: thorough   # thorough | two-part | proof-of-concept
created: 2026-12-14
---

# Stop agents waiting on manual Enter

## What we're building

One complete fix so that every message Wheelchair sends into an agent's terminal (Collin's chat, app notices, results and messages between agents, startup messages) is actually submitted and starts the agent's turn, without anyone pressing Enter by hand. It covers every provider and role, and takes in the findings of the related recovery threads.

## Why — the problem

Messages get pasted into an agent's input box and then sit there. On hearth on 2026-12-14, after PR #386's Enter fix was installed, a worker result stayed in an idle Codex sub-lead's box (the machine logged a draft mismatch and held back Enter) until Collin pressed Enter, and five more results reached that sub-lead only after long delays. A Claude sub-lead hit the same mismatch, and an Antigravity worker raised message-start alerts. Collin reports pressing Enter by hand across providers and roles. Work stalls silently until a person notices.

## What good looks like

- In routine work on hearth, no message to any agent needs a manual Enter.
- Each message starts exactly one turn, in the order it was queued; nothing is sent twice.
- Collin's own drafts in a terminal, and his approvals, are never lost or sent by accident.
- When something genuinely stops delivery, the app says which case it is: the message is stuck, the agent is still busy, or the session ended. An idle agent with an empty box is not flagged.
- A live end-to-end check on hearth shows this across the providers and roles in use, and any path that could not be exercised is written down.

## Not doing

- Unrelated restart and recovery work that does not involve getting a message submitted (for example account switches, archive, or handoff exports).
- Changing how agents decide what to do once their turn starts.

## Constraints

- Earlier fixes stay: PR #386's Enter handling and the durable delivery already shipped must not regress.
- Related threads are folded in or closed only with Collin's agreement.
- This thread's own agents cannot rely on the app delivering messages to them (Collin, 2026-12-14). The lead and sub-lead watch agents' terminals and files directly, submit a stuck message by hand when needed, and agents leave their results in committed files as well as result cards.
