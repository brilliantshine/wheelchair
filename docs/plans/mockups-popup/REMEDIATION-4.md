# Verification 4 fixture correction

Checked commit `a5ad3f86197a198dcddffd75e4e96c949a61faef`. Comparison commit `5f5ef6a524c7c559560e5d37ced7a71830df3384`.

| Finding | Task | Validation |
| --- | --- | --- |
| Chromium and Firefox failed the scroll-anchor regression before its assertion because the fixture queried the obsolete fragment ID of a gallery preview. The same test passed on the comparison commit. | T10. Resolve that preview through its existing `data-card` and keep the scroll setup, poll and assertions. | Run the Chat Stability browser spec in Chromium and Firefox. Re-run the six-spec focused command in Full verification. |
| Chromium intermittently caught a delayed 200 response from the previous comparison fixture phase while waiting for a 404. The exact test is absent from the comparison commit. | T11. Filter response events by the status for the current fixture phase. Retain the exact route, timer interval and observable draft checks. | Run picture zoom and screenshot specs in Chromium and Firefox. The verifier’s scoped probe passed eight repeats. |
| The thread navigation guide incorrectly describes the Files mockup opener as a separate picture page. | T11. Document the popup for mockups and the picture page for ordinary pictures. Update the matching index and source lines. | Check the Files and card opener in `thread.js` against the guide. |

The original check recorded 486 passed, two skipped and two failures. It independently checked the repaired draft behavior and held-load focus regression. The verifier reproduced the fixture failure in isolation and recorded two passes with a scratch selector probe. The sub-lead reproduced those two passes independently.

Round `dc19f1b8-81e6-4ae8-a547-8e04bb3402f9`, slot 1, original attempt `mockups-popup-verifier-4` has an unresolved exact completion binding. The saved report and all six capture files are under `/tmp/mockups-popup-verification.o01WEi`. Custody reported zero missing sources and the exact stop is confirmed. The first same-slot attempt also remained unresolved after its report was saved. Its four captures are preserved and its exact stop was confirmed. The second same-slot attempt `mockups-popup-verifier-4-recovery-2` returned the exact accepted FAIL result `83319b33-b1be-4c87-b8b3-1a80e9e43a6c`. The desktop and phone captures were checkpointed and published in the original round.
