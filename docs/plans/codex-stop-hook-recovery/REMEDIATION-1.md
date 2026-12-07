# Verification 1 remediation

Checked commit `52d3f8ed67a6cabef558df9d50bf12496f95e2ba`. All prescribed tests and the installed CLI proof passed. Five verifier gaps and one additional first-binding regression required fixes.

## Verifier findings

```text
GAP: S2 successor submit ownership — Rare path: a delayed Stop marked `owns_turn: false` still increments the sequence used by submit acceptance. When it arrived during the successor’s receipt save, the successor’s Enter succeeded but the machine left `turn_active` false. — `machine/lib/structured-turns.js:98`, `machine/service.js:2343`
GAP: S2 protected receipt ownership — When Stop applied before a same-ID retry, the retry restored `active_submit_id` from the already settled receipt. The next direct Stop was then treated as older, and the applied sequence stayed at 1 instead of advancing to 2. — `viewer/app/sessions.js:888`, `viewer/app/sessions.js:947`, `viewer/app/sessions.js:1227`
GAP: S2 successful quota release — When quota reset during an independent account switch, the expiry sweep removed `limit_resume: false` before switch readiness. Readiness then put a carry-on prompt ahead of the original first message. — `viewer/app/sessions.js:759`, `viewer/app/sessions.js:1332`, `viewer/app/sessions.js:1370`
GAP: S2 guarded Continue — An interrupted startup turn with verified ordinary exhaustion sent `Continue.` without a guard. With an unsent draft in the composer, the machine issued both `paste-buffer` and Enter. — `machine/lib/structured-turns.js:111`, `viewer/app/sessions.js:1307`, `viewer/app/sessions.js:1477`, `machine/lib/managed-turns.js:161`
GAP: S3 recovery API contract — The route table says recovery requires `task_complete` and excludes `turn_aborted`. The structured scanner can recover a matching abort with verified ordinary exhaustion, as the scanner-first test demonstrates. — `machine/API.md:28`, `connectors/codex/managed-turn.js:289`, `machine/test/codex-missed-turn-end.test.js:867`
```

The submit sequence race also reproduced while the new paste was waiting on its normal receipt save. Treat it as a must-fix because local Stop relay and normal submission can overlap. No rare-path exceptions were accepted.

## Tasks

| Task | Fix | Owner | Validation |
|---|---|---|---|
| Late first binding | Bind the verified startup rollout independently of whether its completion owns the active turn. | Sub-lead / GPT | First Stop followed by a newer provider turn, preserved activity. |
| Successor submit ownership | Serialize verification and preparation with the submit that captures the next boundary. | Sub-lead / GPT | Late Stop during in-flight paste, owner remains active. |
| T7 protected receipt ownership | Preserve applied receipt and generation across completion-first same-ID retry. | Sub-lead / GPT | Regression followed by a direct Stop and the prescribed hub suites. |
| T7 successful quota release | Preserve successful hold identity through expiry during an independent switch. | Sub-lead / GPT | Expiry sweep, ready event and original queue order. |
| Guarded Continue | Prepare a source-bound guard even for a startup interruption. T7 applies it in the hub. | Sub-lead / GPT | Draft and later-turn refusal before any paste, plus valid guard and hub retry. |
| S3 route description | Describe legacy completion eligibility and the structured ordinary-limit exception accurately. | Sub-lead / GPT | Contract, citation and committed range whitespace checks. |

The GPT worker request entered the queue until 20:00 UTC. The GPT sub-lead completed the hub remediation in the feature worktree. The local probes passed before restarting independent verification.
