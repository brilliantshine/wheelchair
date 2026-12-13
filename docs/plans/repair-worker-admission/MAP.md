# Map: Full verification repair admission

The current comparison worker gate reads task status only from the pinned progress card. Full verification replaces that card with a verify card that cannot contain tasks, so an authorized pending repair fails before machine dispatch. The detailed flow, exact ownership, retry identity, report provenance and isolated regression entry point are in [repair worker admission map](../../maps/repair-worker-admission.md).

```text
build task table -> build progress -> verification progress -> pending repair launch
                                            |                          |
                                        no task rows              admission 409
```

The normal path commits Implementation Tasks and records task status; verify dispatch preserves verify progress, while FAIL records gaps and task briefs in REMEDIATION and routes to the original provider (`protocol/app/sub-lead.md:180`, `:440`). These are persisted workflow evidence, but the current admission adapter does not read the plan or remediation file; its `activeTask` is synthesized from the request and caller (`viewer/app/sessions.js:862`). A solution needs a trustworthy association with the exact current build and eligible task, preserving rejection of stale, done, blocked or unrelated IDs and the existing attempt and report identity checks (`viewer/app/comparison-workflow.js:25`, `viewer/app/comparison-results.js:20`).

For Mockups, the branch `wc/4d7c0ee02ff3` contains `docs/plans/mockups-popup/PLAN.md:3,148-149`: status `verifying`, T2 and T3 pending. Its `REMEDIATION-1.md:20-22,69-77` records the saved briefs and attempt IDs `mockups-popup-remediation1-T2` and `mockups-popup-remediation1-T3`, and the latest explicit T2 refusal after deployment on `3d1468b56`, without a machine start, worker or worktree. The replacement sub-lead used its own starter identity; earlier uncertain calls and roster evidence are recorded at `REMEDIATION-1.md:47-67`. After deployment, the supported owner should reconcile the roster and persisted plan, retain `verifying`, and resume the saved task briefs and exact attempts subject to the normal exact-request retry and replacement rules (`protocol/app/sub-lead.md:42`, `:180`, `viewer/app/sessions.js:3416`). A terminal refusal is not a launch receipt. The separate missing verifier report and transcript association remain unresolved (`wc/4d7c0ee02ff3:docs/plans/mockups-popup/REMEDIATION-1.md:33-45`).

The same refusal occurred for Archive T12 in `docs/plans/archive-queued-messages/REMEDIATION-2.md:72`; that thread later received separate direct-integration approval (`:76`). This child does not depend on the Mockups branch.

Best isolated regression: `npm --prefix viewer test -- test/app-comparison-launch-integration.test.js`, extending its real approval-to-sub-lead-to-task fixture through verify progress and repair launch, including exact retries, replacement and stale or unrelated task rejection (`viewer/test/app-comparison-launch-integration.test.js:27`, `:53`).

Not checked: live thread state, scratch launch logs or briefs, deployment state, and the separate verifier report recovery implementation.
