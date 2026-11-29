# Map: Settings browser flakes

Checked against `fca9c01d935a1fc986273730f990c23e46f1d59d` (origin/main and worktree HEAD). The current, reusable flow and evidence are in [Settings browser timing](../../maps/settings-browser-timing.md). The earlier [Settings page map](../../maps/settings-page.md) is historical; the covered files of its current follow-up and historical snapshot changed since their checked commits. [Load-sensitive tests](../../maps/load-sensitive-tests.md) also has changed covered files since its checked commit; only the rechecked points in the new map are used here.

```text
isolated server -> open Settings -> startup reads -> render
                                      -> poll / follow-up read -> hold old response
user save -> write settles -> release old response -> page processes or rejects snapshot
```

The upload assertion can pass on the upload's intermediate `custom` before the later queued `nato` and corrective `custom` writes finish; the subsequent 300 ms is not a completion signal (`viewer/test/app-settings.spec.js:561-582`, `viewer/pages/settings.js:834-863`). The phone test waits for five rendered tabs after two navigations and startup's two reads; its timeout includes substantial setup (`viewer/test/app-settings.spec.js:1474-1482,1730-1743`, `viewer/pages/settings.js:3526-3538`). The four rollback cases hold the next matching read without identifying its initiator, and fulfillment plus 400 ms does not prove the consuming page has processed it (`viewer/test/app-settings.spec.js:1790-1807,2024-2065,2188-2202`).

The checked code has explicit generation and revision guards for stale reads; this source inspection does not establish a production rollback bug or prove that the observed failures are exclusively test timing issues (`viewer/pages/settings.js:122-135,162-165,187-212`). See the reusable map for the distinct read paths and asynchronous settlement.

Unchecked: failure logs, a parallel-load reproduction, browser scheduler internals, server persistence internals, and unrelated Settings behavior.
