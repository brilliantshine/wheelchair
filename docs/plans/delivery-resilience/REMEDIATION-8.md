# Verification 8 remediation

Both independent reports passed `d8242bf5ae182c4cf191f723dbfba5dd8c5897c0`. Claude reported under `2842440c-11be-43c9-b802-231e3bcbb2ff` and GPT under `e7d3a99a-b096-4fff-8c04-f943713f01bd`. The authoritative checkpoint `delivery-resilience-verify8-checkpoint` enrolled both, including the GPT phone queue evidence. Both passed 279 focused machine, 133 focused viewer, 330 Chromium and Firefox, and 79 picker tests. Their focused coverage includes Check Once Built row 1, the independent relay and replay case, and both previously repaired fixture waits.

## Full-run failure

GAP: `viewer/test/browser.spec.js:2158`, Chromium, “no drawn arrow's line passes through either box it connects, over every committed graph” — `Test timeout of 60000ms exceeded.` The test launches an isolated server for each graph in sequence. Chromium timed out while processing the weekly forecast graph. Firefox passed the same case in 22.2 seconds. The exact candidate Chromium rerun passed in 50.3 seconds. The comparison commit `90c8beafbaec339d408874c2dde23b67ce53844a` passed one targeted run, six parallel targeted repeats, and the case in a six-worker full Chromium suite alongside 265 passing machine tests. The broad comparison run completed this case in 47.8 seconds. There is no comparison match for the 60-second failure. The test and graph renderer themselves are unchanged from the comparison commit. This build adds one approved plan diagram to the 76 existing eligible graphs.

The machine suite's other failure is confirmed on the comparison commit. `machine/test/name-guard.test.js:143` reported the same assertion about the provider names on `viewer/pages/settings.js:2801` and `viewer/pages/settings.js:2803`.

```text
commit d8242bf5ae182c4cf191f723dbfba5dd8c5897c0
suite viewer-browser exit 1 seconds 1340
suite viewer-node exit 0 seconds 453
suite machine exit 1 seconds 734
suite test-support exit 0 seconds 78
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 18
suite install exit 0 seconds 92
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 35
```

## Repair

| Task | Change | Validation |
|---|---|---|
| R8-1 | Give the sequential server starts in the all-graphs fixture an outer budget of 120 seconds. Preserve the graph enumeration, per-server startup guard and every geometry assertion. | Run the exact case in Chromium and Firefox. Run six isolated Chromium repeats under six workers. Fresh independent verification and a new full run are required. |

The fixture repair is at `4b6b62a0147661ff38d948b3c209b08d287d44a9`. The direct Chromium and Firefox check passed in 42.8 and 20.9 seconds. All six concurrent Chromium repeats passed in 26.6 to 45.3 seconds. The scope preserves every graph, assertion and cleanup. The comparison-enabled worker launch required an active build task. With the plan already verifying, the GPT sub-lead made the scoped edit and retained the verification stage.
