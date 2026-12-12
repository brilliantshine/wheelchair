# Verification 5 remediation

Both providers checked `cf75e06cda50055c9dd297de9d1685130d35236d` and reported FAIL. Their comparison is `90c8beafbaec339d408874c2dde23b67ce53844a`. The authoritative checkpoint `delivery-resilience-verify5-checkpoint` enrolled Claude receipt `0b09cf26-bde2-480b-a2bf-27901788f739` and GPT receipt `32d15164-df46-451c-9fda-c0137c622c9d`. Both browser suites passed their 330 checks.

## Findings

### Claude Opus 5.5

GAP: repo law CONTRIBUTING.md:43 — The branch added two lines to `viewer/app/API.md` but left three guide `Source:` references pointing at the old line numbers. Each now lands one line off. — The change is in commit `5f2b1b3be` ("Document queue retry and private quota ownership"), which inserted `viewer/app/API.md:33` (the `POST /threads/:id/retry-delivery` row) and two lines near `:294`. Two references were missed:
- `docs/guide/agents-and-models.md:21` cites `viewer/app/API.md:43` and `viewer/app/API.md:247`. At the comparison commit those were the `POST /threads/:id/restart` row and the `GET /wheelchair/api/agents` paragraph. At HEAD, line 43 is the `GET /threads/:id/handoff-file` row and line 247 is blank. The cited content is now at `:44` and `:248`.
- `docs/guide/stubs.md:33` cites `viewer/app/API.md:128-150`. Line 128 is now blank, and the "Scoped follow-up offers" section is now `:129-151`.

### GPT-6.2 Sol

GAP: Spec 2 / Remediation 4, live Claude wrong-pane fence — After a dropped ready notice and successful roster recovery, a wrong-pane Stop sent through the real `/v1/agent/hooks` endpoint advanced the machine sequence from 0 to 1. The genuine current-pane Stop then reached the hub with sequences 2 and 3. The hub durably recorded neither completion, and the exact first input stayed queued with zero pastes. I reproduced this twice. The pane guard applies to raw-spool replay, and the hub requires sequence 1 for startup completion. [Machine guard](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-9d4d035212ac-verifier-10/machine/service.js:4721) · [Hub gate](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-9d4d035212ac-verifier-10/viewer/app/sessions.js:2615) · [Probe and passing control](/tmp/wc-1000/ff4cf831865c/wc-scratch-qL6Qf4/direct-probe.log) · [Reproduction](/tmp/wc-1000/ff4cf831865c/wc-scratch-qL6Qf4/direct-repeat.log)

## Repairs

| Task | Required change | Validation |
|---|---|---|
| R1 | Update the three API references in the two identified guide files, following the original source text through the API document changes. | The referenced endpoints and scoped follow-up section compare identically with their original exact text. The new guide targets are API lines 44, 248 and 129–151. |
| R2 | Apply one originating-pane check to live and staged raw terminal hooks before either changes the completion sequence. Keep the established preceding-pane route and unstamped raw handling. | The real authenticated bridge and its offline staging path both reject the wrong-pane Stop without an event or sequence advance, then record the genuine sequence-1 completion and deliver the first exact input once. The focused suites passed 279 machine and 133 viewer checks. The final persistent live and offline integration cases also passed separately. |

The live hook repair is `e805f1eb89ffecbe9b593d5559d49b0a286aeaac`. The earlier remediation fixed offline ingestion. This round checks the shared sequence fence on both paths and counts as the second repair for the wrong-pane sequence gap.
