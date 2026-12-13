# Resume the Mockups worker launches

The owning Mockups build can retry the already authorized T2 and T3 launches with their saved briefs and attempt IDs. The original verifier's report and comparison evidence remain with that build.

## Saved launch evidence

T2 ran from 07:12:55 to 07:14:28 UTC on December 12, 2026. After 93 seconds the CLI returned `wc: hub unavailable`. The next authorized roster check took two seconds and finished at 07:14:42 UTC. Neither remediation worker was listed, and the owners saw no new worktree. The timing is consistent with exhausting the old relay retry window. The journals contain no matching launch-hop record, so the failing hop is unknown.

Other threads on the same machine had delayed turn-end application that day. That is evidence of event delivery delay. The incident record contains no matching worker-start timeout for those threads and no second registered machine for comparison. See [the saved investigation](MAP.md).

The verifier's two saved FAIL reports predate comparison intake. Its registry row lacked both `codex_thread_id` and `source_transcript`, and comparison intake had no selected verifier report. Keep the verifier, saved reports, captures and comparison roster available for the [missing verifier report follow-up](IDEA.md). The launch and report incidents have no confirmed shared cause.

## Isolated launch checks

The real hub and machine fixture injects a 1.25-second hold before hub admission on one attempt and a separate 1.25-second delay inside machine start on another. The admission hold appears under `hub-admission`. The downstream delay appears under both `hub-machine-start` and `machine-start`, whose elapsed times also include ordinary launch work. Keep all three lines when diagnosing a future timeout. [Launch integration fixture](../../../viewer/test/app-comparison-launch-integration.test.js)

An `outcome=queued-deadline` line records that a caller reached the hub and ran out of time while waiting for admission. Check the exact attempt's roster and receipt afterward, since another caller for that attempt may still have received admission.

The fixture drops one successful reply after the hub saves admission, stops the original worker, and retries the same request. The replay returns that stopped worker and its worktree. An altered brief with the same ID is refused. The historical 93-second failure predates these diagnostics, so its failing hop remains unknown.

## Retry the authorized attempt

1. From the owning Mockups sub-lead session, run the authorized `wc.js session list`. Look for exact attempt IDs `mockups-popup-remediation1-T2` and `mockups-popup-remediation1-T3`, including ended sessions. Save the elapsed time and sanitized receipt or error. An empty roster for those IDs leaves an unanswered launch possible.
2. Use the saved T2 brief at `/tmp/mockups-popup-verification.o01WEi/T2-brief.md` and the original task, provider, tier and title from the owning session's saved invocation. Reissue its exact attempt ID. Let this launch settle before issuing T3 with `/tmp/mockups-popup-verification.o01WEi/T3-brief.md`, the original T3 options and its own saved attempt ID.
3. Match the receipt and roster by exact attempt ID, session name, branch and worktree. A pending or missing receipt calls for another roster check and an exact retry. A replay for an ended worker is that attempt's outcome. If a replacement is needed, use the owning build's authorized replacement workflow after resolving the prior attempt. Treat a refusal for a changed or ambiguous historical binding as unresolved.
4. On a persistent failure, record the attempt, UTC start and end, CLI outcome, roster outcome and available launch diagnostics. Preserve the roster, worktree and comparison evidence for the owners' next decision. Keep the build in verification until its remediation and coverage gates are met.

For the missing verifier report and owner handoff, follow the [verifier recovery runbook](../verifier-report-recovery/MOCKUPS-RECOVERY.md).
