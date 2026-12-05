# Verification 3 remediation

Checked commit: `46293bc473cc60afaf179f0592307fc457813157`

## Reported gap

GAP: S2 nonworking retention — Archiving a package stops its coordinator without applying the 30-child retention cap. An authenticated replay started with 30 finished children and one working child. After archive, Agents returned 30 Finished and one No status reported. The reproduction exited 1. [Archive code](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0ce570ef60dd-verifier-3/viewer/app/threads.js:454) · [Reproduction log](/tmp/wc-1000/7a5a09ee38d2/wc-scratch-Af6BDF/archive-retention.log)

The verifier confirmed every scenario from the two previous rounds. This reproduction uses package archive as a distinct route into inactive state.

## Task

Apply the existing child retention rules to inactive hub sessions at the state persistence boundary. Own `viewer/app/state.js`, `viewer/app/internal-agents.js` and `viewer/test/app-internal-agents.test.js`. The GPT sub-lead validates using the authenticated archive route, the persisted session record and the targeted hub and state tests.
