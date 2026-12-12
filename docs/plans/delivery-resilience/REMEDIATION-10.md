# Verification 10 remediation

Claude and GPT independently passed `d4c7a06a63fc819ded56e782efe2a7ceb8a71fdf`. Reports `aafad8a2-4569-481c-a55e-07cb5782f719` and `3b899de0-863e-4084-bbfd-33af1205ced2` were enrolled at `delivery-resilience-verify10-checkpoint`. Each passed 279 machine, 133 viewer, 330 browser Spec and 209 hub picker cases. Both real-service delivery scenarios passed.

## Full-run failure

GAP: `viewer/test/app-idle-backstop.test.js:141`, “idle reads a reviewer transcript, the lead receives the report, and a late end repeats nothing” — `0 !== 1` at `:154`. After observing the machine paste the report, the fixture directly seeded the finished reviewer's queue while the original idle event's ordinary delivery pass was still pending. The lead's successful submit had not settled. The original idle event's reviewer wake then took the queued item. An instrumented probe observed that paste before sending the late completion. The first report still arrived once, and its saved result remained singular.

An isolated 200 ms hold of the successful lead report reply reproduced the exact assertion in all six runs at the checked commit. All six held-reply runs passed at the comparison commit `90c8beafbaec339d408874c2dde23b67ce53844a` and on the repaired fixture. All six ordinary runs passed on each tree. The held reply and the trace were used only in scratch. The repaired test waits for the exact report paste and for the lead's saved queue to settle before it seeds the reviewer's queue. It still verifies the original result, turn-end time, preserved reviewer queue and absence of a duplicate paste after a late completion.

The two previous full-run failures passed in this run. The separate machine provider-name guard continued to match the comparison with the same test, exact assertion and Gemini source lines.

```text
commit d4c7a06a63fc819ded56e782efe2a7ceb8a71fdf
suite viewer-browser exit 0 seconds 1388
suite viewer-node exit 1 seconds 455
suite machine exit 1 seconds 813
suite test-support exit 0 seconds 79
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 18
suite install exit 0 seconds 81
suite sudo-helper exit 0 seconds 10
suite secret-helper exit 0 seconds 33
```

## Repair

The fixture-only fix is `2e26130493b5296742e4e4b972978d7e95d18b0a`. Its full idle-backstop file passed 18 cases with the unchanged machine helper. The entire viewer Node suite in that isolated checkout passed all 3,000 cases, including the repaired scenario. The GPT sub-lead applied the scoped repair with the plan still verifying, as in [Remediation 8](REMEDIATION-8.md).
