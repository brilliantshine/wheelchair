# Machine service churn

Checked against `6f25a05755ea52d8dfaad79ad7d024495d552aef`; `machine/service.js`. This is an approximate positional hunk count from non-merge commits dated 2026-10-29 through 2026-12-28 inclusive. Each historical hunk is attributed to the current inventory group containing its new-side starting line; line shifts over time can misclassify it, especially earlier changes. A commit touching several groups counts once in each; numbers are not exclusive or a measure of changed lines.

| Current group | Approximate commits |
|---|---:|
| Module helpers | 212 |
| Core state and uploads | 183 |
| Startup and recovery | 115 |
| Tmux and worktrees | 85 |
| Launch preparation | 109 |
| Launch and switch | 99 |
| Readiness and activity | 59 |
| Message and submit | 66 |
| Stop and archive | 24 |
| Transcripts and spool | 8 |
| Hooks and verifier reports | 37 |
| Git, status and handoff | 33 |
| Update and HTTP | 25 |
| Listen | 0 |

Open [PR #437](https://github.com/brilliantshine/wheelchair/pull/437), checked 2026-12-28, adds a `sweepHandoffs` cleanup called from `sweepTmp`, and a `/v1/agent/handoff` POST route which validates lead identity and receipt, checks the handoff file and persists confirmation; it adds that route to the project-lead allowlist. The net PR diff reports 62 additions and 2 deletions in the service. Its base differs from this snapshot, so PR hunk line numbers are not current source references; relevant current anchors are `machine/service.js:1389` and `machine/service.js:8413`.
