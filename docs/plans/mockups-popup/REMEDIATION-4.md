# Verification 4 fixture correction

Checked commit `a5ad3f86197a198dcddffd75e4e96c949a61faef`. Comparison commit `5f5ef6a524c7c559560e5d37ced7a71830df3384`.

| Finding | Task | Validation |
| --- | --- | --- |
| Chromium and Firefox failed the scroll-anchor regression before its assertion because the fixture queried the obsolete fragment ID of a gallery preview. The same test passed on the comparison commit. | T10. Resolve that preview through its existing `data-card` and keep the scroll setup, poll and assertions. | Run the Chat Stability browser spec in Chromium and Firefox. Re-run the six-spec focused command in Full verification. |

The original check recorded 486 passed, two skipped and two failures. It independently checked the repaired draft behavior and held-load focus regression. The verifier reproduced the fixture failure in isolation and recorded two passes with a scratch selector probe. The sub-lead reproduced those two passes independently.

Round `dc19f1b8-81e6-4ae8-a547-8e04bb3402f9`, slot 1, attempt `mockups-popup-verifier-4` has an unresolved exact completion binding. The saved report and all six capture files are under `/tmp/mockups-popup-verification.o01WEi`. Custody reported zero missing sources and the exact stop is confirmed. A same-slot recovery on the frozen commit is pending.
