# Map: responsive terminal typing

The detailed flow, references, provider boundaries, focused seams and measurement path are in [terminal-typing-runtime](../../maps/terminal-typing-runtime.md), checked against this worktree's `be7313e9af5ef0649586d4ce241dfaecade05e64`.

```text
Typing -> ordered per-key POST -> hub lock -> machine locks and live-pane guard -> tmux
                                                                            -> CLI echo
View only / Typing <- xterm snapshot <- 1 s pane poll <- tmux capture <-------
```

Both Agents and the standalone terminal use the same TermView. It waits for each key request before sending the next; the hub holds a thread lock over the machine call, and enrolled leads capture and classify the pane under machine locks per key (`viewer/pages/term-view.js:247`; `viewer/app/routes.js:1537`; `machine/service.js:3839`; `machine/lib/lead-terminal.js:968`). These are concrete serialization points, not measurements of the reported five seconds. The output is polled, not locally echoed, so its 1 s interval and lock contention may add perceived latency (`viewer/pages/term-view.js:302`, `:385`; `machine/service.js:6482`).

Current behavior conflicts with the idea's Enter goal: enrolled leads refuse nonempty browser composer submission even without a queue, and protect receipt-owned drafts; a warning is guidance rather than a blanket lock (`machine/lib/lead-terminal.js:1143`; `viewer/pages/term-view.js:102`). Scoped permission responses and picker Back require displayed and freshly checked identity; archive fencing, initialization/succession and pane generation must remain meaningful when changing delivery (`viewer/app/routes.js:1547`, `:1598`; `machine/lib/lead-terminal.js:976`, `:1011`; `machine/service.js:1291`). Queued input and receipts need explicit accounting if a user takes control; direct Enter alone does not settle an uncertain receipt (`viewer/app/lead-input.js:1017`). Non-leads and Pi's non-enrolled lead path differ (`viewer/app/lead-input.js:49`, `:283`).

Scope is the last-resort Typing interaction, with ordered keys and accountable queued messages; preserve the shared View only output experience. Account sign-in uses this component but separate endpoints and needs an explicit scope decision (`viewer/pages/terminal.js:7`). The isolated delayed-response and lock-contention reproduction in the detailed map can distinguish transport, guard and output delays. No real timing was measured; no product code was changed.

## What I did not look at

I did not measure a real session, audit every provider prompt or receipt recovery state, or inspect all archive and authentication internals.
