# Remediation 5 — Restart a live lead

Verified commit: d2b77d46a4a244217c4f48a568a06dac99c0f268

GAP: Agents attempt recovery — When a second tab starts another restart after the first attempt completes, the first tab can stay on “Restarting lead…” indefinitely. In the isolated browser run, three real Agents polls returned the newer attempt, the first tab issued zero same-ID retries, and replaying the original request returned `succeeded`. [Agents polling](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-bdae4b20b824-verifier-5/viewer/pages/agents.js:597) · [Reproduction log](/tmp/wc-1000/84e256feddbb/wc-scratch-dUHXZW/link-supersede.log:6)
GAP: Exact replacement retirement — Rare path: While retirement waits for its marker to persist, a start with the same session name and a different attempt ID can enter the machine. Retirement then cancels it by name without rechecking the attempt ID. The isolated machine returned `200 starting` for retirement and `400 session start was cancelled` for the newer launch. [Machine retirement](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-bdae4b20b824-verifier-5/machine/service.js:2053) · [Reproduction log](/tmp/wc-1000/84e256feddbb/wc-scratch-dUHXZW/link-retirefence.log:6)

## Tasks

| ID | Objective | Ownership | Validation |
|---|---|---|---|
| R17 | Recover the initiating tab’s outcome after a later attempt supersedes its projection | Agents projection, page, API contract and focused tests | Agents and restart lifecycle, Chromium and Firefox |
| R18 | Preserve exact retirement identity across marker persistence | machine service and focused test | machine service/name guard plus first full-run regression files |

All prescribed validation, picked tests and the first full-run retry commands passed. The retirement probe crosses the approved exact identity gate, which requires preserving a different incarnation even on this timing path.
