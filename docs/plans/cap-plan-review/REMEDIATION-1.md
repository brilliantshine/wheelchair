# Remediation 1 — cap-plan-review

Checked commit `47ed996fcf1abec5c2e86f3add13e1fcbb0865bd`.

## Verifier findings

```text
GAP: S1 — Restart after three saved unclean outcomes can bypass the soft check-in or split offer. The restart fallback directs the lead to start the next round whenever the hard cap still has room, even when the user’s decision is outstanding. — `protocol/app/lead.md:523–550`, `protocol/app/lead.md:1415–1419`  
GAP: S1 — An unfinished legacy round below eight has no same-round restart route. An unchanged Round 5 with recorded reviewer launches and no outcome counts as started, but the restart branch handles only explicit reservations and at-cap legacy rounds. — `protocol/app/lead.md:398–407`, `protocol/app/lead.md:1395–1405`  
GAP: S3 — A Skip build can finish with unassigned Spec work after a restart. The sub-lead commits `implementing` before decomposing the Spec, then the new zero-task shortcut can send it directly to finishing when it restarts with an empty task table. The shortcut gives no instruction to establish that decomposition is complete or that the work is pre-existing. — `protocol/app/sub-lead.md:57–70`, `protocol/app/sub-lead.md:91–104`, `protocol/app/sub-lead.md:286–290`  
GAP: S4 — A valid queued Start building press can be discarded on restart. The isolated hub put the answered approval in restart context and delivered the press afterward. The documented fallback posts a fresh approval first, so the queued press then fails the latest-card check despite unchanged scope. — `viewer/app/threads.js:318–342`, `viewer/app/threads.js:483–505`, `protocol/app/lead.md:638–643`, `protocol/app/lead.md:1376–1384`  
GAP: S4 — Restart with an unanswered cap question can leave two actionable **Move to build** cards. Receipt recovery identifies the first card, but the unpaused restart sends the lead back through the cap path, which tells it to post a question. The isolated hub kept both questions open. Only the latest can advance the plan. — `protocol/app/lead.md:574–591`, `protocol/app/lead.md:1350–1355`, `protocol/app/lead.md:1415–1419`, `viewer/app/cards.js:17`
```

## Tasks

| Gap | Task | Objective and ownership | Validation |
|-----|------|-------------------------|------------|
| S1 soft check-in | T4 | Preserve split and soft check-in on restart below the cap in `protocol/app/lead.md`. | Protocol tests and controlled restart trace. |
| S1 unfinished legacy | T4 | Recover an unchanged unfinished legacy round below eight at its existing number and fixed input in `protocol/app/lead.md`. | Protocol tests and legacy round 5 trace. |
| S3 Skip before decomposition | T5 | Prove decomposition covers remaining Spec before following the zero-task route in `protocol/app/sub-lead.md`. | Protocol tests and Skip restart traces. |
| S4 queued approval | T4 | Preserve the current candidate and approval when the hub marks it answered before message replay in `protocol/app/lead.md`. | Protocol tests and isolated app queue walkthrough. |
| S4 current open question | T4 | Reuse a current question after restart and retire unanswered stale questions in `protocol/app/lead.md`. | Protocol tests and isolated app question walkthrough. |

The four lead-rule gaps share the same restart routing and one worker ownership boundary. They are checked separately.
