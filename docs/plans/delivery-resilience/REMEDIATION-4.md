# Verification 4 remediation

Both providers checked `dc48fee805980310d88a189f2501e2ef1047d21e`. Claude's report receipt is `9acc251d-6399-4e17-b378-6928cf0b6d50` and GPT's is `6d0217ed-8985-473e-999b-ccb261845130`. Both reported FAIL. The reports were enrolled together in `delivery-resilience-verify4-checkpoint`. Both passed all 330 focused browser cases and the exact two-thread checks. Comparison commit `90c8beafbaec339d408874c2dde23b67ce53844a`.

## Findings

### Claude Opus 5.5

GAP: Focused command `npm --prefix viewer test -- --test-name-pattern='^case (1|2|5|7):' test/app-codex-missed-turn-end.test.js` (Spec 2, Codex missed turn end) — The first run of this command exited 1 with `# pass 3 # cancelled 1`. `case 1: bound regular lead recovers missed rollout end, empty Enter preserves enrollment, and reports serialize one at a time` (`viewer/test/app-codex-missed-turn-end.test.js:687`) failed with `test timed out after 30000ms`. In that run the machine logged `launch hop=machine-start action=start attempt=att-2 elapsed_ms=33743 outcome=success`. That is the second reviewer start inside case 1. In every passing run the same start took about 4,025 ms, so one start stalled for an extra ~30 s and used up the test's 30 s budget. — It is intermittent. On this branch it failed 1 of 22 runs: 3 more runs of the four-case command, 9 runs of case 1 alone, and 9 runs of case 1 three at a time. At the comparison commit 90c8beafb it failed 0 of 19 runs (4 four-case runs, 6 alone, 9 three at a time). The whole file also passed once in the picker run. I could not find where in `MachineService.start` (`machine/service.js:1848`) the ~30 s wait comes from. It may be a timing flake rather than a product stall, but by the comparison rule it is this branch's failure. Logs: `/tmp/wc-1000/6e205898521f/wc-scratch-3trtZb/b3.log`, plus `c1-br-*.log`, `b3-main-*.log`, `c1-main-*.log` and `load-*.log` in the same folder.

### GPT-6.2 Sol

GAP: Spec 2 / Remediation 3, initialized Claude recovery — After a dropped ready notice, an offline Stop stamped for pane 2 advanced the machine’s turn-end sequence while pane 1 was current. The genuine pane 1 Stop then carried the correct launch identity with sequence 2. The hub returned HTTP 202, the machine removed the event from its spool, and the hub recorded no completion and left the exact first input queued with zero pastes. Reproduced twice through the isolated machine and hub. — [Machine sequence update](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-9d4d035212ac-verifier-8/machine/service.js:4767), [hub startup gate](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-9d4d035212ac-verifier-8/viewer/app/sessions.js:2616), [persisted-state probe](/tmp/wc-1000/dc315d19c9cc/wc-scratch-ZyYQ6r/wrong-pane-persisted.log)

## Repairs

| Task | Required change | Validation |
|---|---|---|
| R1 | Give the multi-launch Codex fixture a 60-second outer budget. Its original 30-second test budget was shorter than the observed successful 33.743-second isolated worker launch. | A controlled 27-second hold inside the second reviewer start passed the scenario in 42.3 seconds, including both actual starts, ordered reports, empty Enter enrollment and exact replay. Product admission and retry deadlines stay covered by their original launch tests. |
| R2 | Preserve the authenticated launch stamp independently of the claimed pane. Reject an invalid current or future pane origin before it advances the completion sequence. Existing unstamped and historical-pane paths retain their report behavior. | The real bridge fixture spools a wrong-pane Stop and asserts zero sequence movement and zero emitted completion. The next current-pane completion retains sequence 1, records its durable receipt, and releases exactly one first input. The direct and offline startup checks, three legacy spool controls, and 279 focused machine and 133 focused viewer checks passed. |

Both fixes are at `308311b4517a92f5782a8db280b13a5e5a4f0d27`. The underlying cause of the single slow fixture launch is undetermined. The comparison reruns reproduced the existing provider-name guard finding, and the exact two launch waits and Mockups controls passed on the branch.
