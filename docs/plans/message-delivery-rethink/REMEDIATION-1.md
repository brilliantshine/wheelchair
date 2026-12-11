# Verification 1 remediation

Checked revision: `405c1db095bb69ff8e90ef59d9b94d2c97e3ad67`. Claude Opus 5.5 passed and raised the freshness ordering as a timing note. GPT-6.2 Sol failed on the real Antigravity completion path.

## Findings

GAP: Check once built #3 — S1.5 leaves an enrolled Antigravity lead’s accepted receipt open when its transcript has no terminal record. The backstop supplies the conversation ID inside `source_evidence`, but Antigravity’s Stop handler requires a top-level `conversation_id` and rejects the event before receipt completion runs. The isolated machine probe emitted only `idle` and left the receipt active. Adding the bound `conversation_id` to the same hook produced the expected completion. [Backstop call](machine/service.js:2924) · [Hook ordering](machine/service.js:4456) · [Antigravity binding check](connectors/agy/machine.js:195) · [Probe log](/tmp/wc-1000/c41c0ee7e3f2/wc-scratch-riL5Zf/implicit.log)

The sub-lead reproduced the freshness note as a required fix. When input updated the tracker at +100 ms and the hub started the turn after its submit reply at +300 ms, real tracker verdicts at +300100 ms and +600100 ms were dropped for both an empty composer and a blocked prompt. The lead recorded Decision 18.

## Repairs and validation

1. Stamp the actual sample time in both event types and use it for hub freshness. Retain `idle_since` as the quiet-window start and as a fallback for already-spooled events. The two real app-submit regressions demonstrate the empty and blocked outcomes and include an earlier sampled control.
2. Forward the bound Antigravity conversation identity from the implicit completion source evidence to the hook's top-level event. The regression invokes the real hook and checks that a subsequent idle sample does not complete the same receipt again.

The lead authorized the sub-lead to implement and test both repairs directly. In comparison mode, the current hub requires a pinned build-task record for a worker start, and verification progress has replaced that record. The verification status and roster were preserved.

Focused commands passed:

- `bash machine/test/run.sh machine/test/idle-backstop.test.js` — 19 passed.
- `npm --prefix viewer test -- test/app-idle-backstop.test.js` — 15 passed.
- The verifier's scratch probe against the repaired branch produced completion and idle events for all four enrolled adapters.
