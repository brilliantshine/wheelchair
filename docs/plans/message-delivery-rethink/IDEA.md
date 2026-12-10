---
slug: message-delivery-rethink
status: confirmed   # draft | confirmed
mode: thorough   # thorough | two-part | proof-of-concept
created: 2026-12-10
---

# Messages to agents never stall on a wrong "still working"

## What we're building

A change to how wheelchair holds and hands over messages to agents (results from workers,
messages between agents, the user's own messages to a lead) so that the app wrongly
believing an agent is busy can only delay a message briefly, never strand it. Today every
message waits for a "turn ended" signal from the agent's CLI; when that signal is missed or
wrong, messages pile up with no way out. The rethink stops treating that signal as the only
gate.

## Why — the problem

On 2026-12-10 a GPT sub-lead finished its work and sat idle, but the app believed it was
still working. 163 messages queued behind it for 11 hours, including a worker's finished
result, so a whole build stalled until someone noticed and replaced the sub-lead. The
trigger that time was a message typed in that the CLI never acted on, but the deeper problem
is general: turn-end signals from CLIs (especially Codex's stop hooks) have been fixed over
and over and will always miss sometimes. A designer agent has stalled the same way. Every
agent role and every CLI is exposed.

## What good looks like

- An agent that is really idle gets its waiting messages within a few minutes, even if the
  app never received its "turn ended" signal.
- No message, worker result or user message reaches an agent twice, including when it is
  handed over again or after the app or machine service restarts.
- A worker's finished result reaches its sub-lead without someone having to nudge it.
- This holds for every agent role and every CLI wheelchair runs, not only leads or Codex.

## Not doing

- Recovering a message to a lead that a prompt on its screen ate; that lead stays held as
  today. Split to its own thread, "Recover a lead message a prompt ate" (split offer card
  43ccf928).
- Noticing and re-sending a message a non-lead agent never started on. Split to its own
  thread, "Confirm agents start on delivered messages" (split offer card d23a248d; stub card a98ecfd5).
- Another round of fixes to make each CLI's stop hook more reliable. Hooks stay as a fast
  path; the design must not depend on them being right.
- Changing what agents say to each other or the card rules; only how and when messages are
  handed over.
- Rebuilding the follow-through (making leads finish what they promised) feature; it may
  only need to follow the new delivery rules.

## Constraints

- Messages from the user to a lead keep their current guarantees (nothing lost, take-back
  still works, no double send).
- Works with the CLIs wheelchair supports today: Claude Code, Codex, Antigravity (Gemini),
  Kimi and Pi.
