# Verification 9 remediation

Both independent verifiers passed `d28af235881ddce8b290bd43d99a94d2177e0fd5`. Claude's report was `43d6cb68-3e40-459a-a598-a0c89701d4c4` and GPT's report was `55dd71b7-7c91-4295-a76e-3cfb7a3d015c`. Both were enrolled at `delivery-resilience-verify9-checkpoint`. They passed 279 focused machine, 133 focused viewer, 330 browser Spec, 122 picker and both exact graph retry cases. Each rechecked both real-service delivery scenarios.

## Full-run failure

GAP: `viewer/test/app-hub.test.js:1400`, “a failed event submit records its delivery id and leaves its queue for a later retry” — `1 !== 0` at `:1417`. The fixture observed the machine's successful paste and immediately read the still-unsettled queue. With a 200 ms delay after the machine recorded the paste and before it sent back the response, three of six repetitions at the checked commit produced the exact failure, while six at the comparison commit `90c8beafbaec339d408874c2dde23b67ce53844a` passed. Six ordinary repeats passed on each tree. The repaired fixture passed six repeats under the same injected delay and six with normal replies. The injected delay was used only in a scratch copy.

The repaired fixture waits for the first failed submit to be saved before enabling successful replies. After retry, it waits for durable queue settlement and still requires exactly one machine paste, one saved delivery ID and an empty queue. It uses the existing hub fixture wait and makes no runtime change.

The prior Chromium graph failure passed in the replacement full run in 54.6 seconds. The machine provider-name guard continued to match the comparison failure at the same test, assertion, and two Gemini source lines.

```text
commit d28af235881ddce8b290bd43d99a94d2177e0fd5
suite viewer-browser exit 0 seconds 1361
suite viewer-node exit 1 seconds 458
suite machine exit 1 seconds 748
suite test-support exit 0 seconds 78
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 18
suite install exit 0 seconds 88
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 35
```

## Repair

The test-only fix at `0b22d5f26fcfcfef081b5ea693e48ff6e1cb85a0` uses the existing bounded fixture wait for the durable failure and settlement. The full hub test file passed 209 tests in an isolated checkout with the repaired test and the unchanged machine helper. A fresh independent check and full run cover the updated branch. The build remained in verification, and the GPT sub-lead applied this scoped repair using the same approach recorded in [Remediation 8](REMEDIATION-8.md).
