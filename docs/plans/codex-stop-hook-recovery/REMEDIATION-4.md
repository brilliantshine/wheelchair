# Verification 4 remediation

The independent verifier passed `e0e8f011607fcbf1de91cf033aaa5b5afa6a5117`, including all seven Check Once Built rows. The full repository run on that commit found a legacy turn-end regression and a launch fixture that also counted the new version probe.

```text
GAP: S2 preserves legacy forwarding — The viewer-node suite failed “stale turn end preserves updates and holds queued work until a newer end” at viewer/test/app-hub.test.js:2728. A legacy turn end left an existing failure card unanswered (false !== true). The same test passed at comparison commit acd6f30b12e0d5fb4db7ca917f8f9e48e46e40ec.
GAP: S1 project keys launch fixture — machine/test/project-keys.test.js:64 counted the new version probe as an interactive launch (5 !== 4). The entire file passed on the comparison commit.
```

| Task | Fix | Owner | Validation |
|---|---|---|---|
| T10 legacy completion card settlement | Rely on the enclosing structured ownership check for stale structured turn ends. Legacy stale events can clear the existing failure card and still wait for a newer turn end to release the queue. | Sub-lead / GPT | Re-run the failed hub file and the structured Stop tests, including the stale structured event that preserves the successor's failure card. All 185 tests passed. |
| T11 version probe fixture | Record the version probe separately and verify its environment lacks the selected, held-back, and unused fixture keys. Preserve the four interactive launch assertions. | Sub-lead / GPT | All 35 project-key, project-MCP and structured launch tests passed. |

[Failed full suite log](/tmp/wc-stop-build.wjI4G9/full/viewer-node.log) · [Comparison case](/tmp/wc-stop-build.wjI4G9/full-legacy-baseline.log) · [Focused fix and structured fence](/tmp/wc-stop-build.wjI4G9/full-legacy-scratch-fixed.log)

```bash
node --test viewer/test/app-hub.test.js viewer/test/app-codex-stop.test.js
node --test machine/test/project-keys.test.js machine/test/project-mcp-codex.test.js machine/test/codex-stop-launch.test.js
npm --prefix viewer run test:browser -- test/browser.spec.js --project chromium --grep 'no drawn arrow' --workers=1
```

The Chromium check of all committed diagram arrows timed out at 30 seconds during the full run. It passed under single-worker reruns at the comparison commit in 22.4 seconds and at the failed target in 22.0 seconds. Include the named check in the next verifier's retry. [Comparison](/tmp/wc-stop-build.wjI4G9/browser-baseline.log) · [Target](/tmp/wc-stop-build.wjI4G9/browser-target.log)

### First full run

```text
commit e0e8f011607fcbf1de91cf033aaa5b5afa6a5117
suite viewer-browser exit 1 seconds 989
suite viewer-node exit 1 seconds 247
suite machine exit 1 seconds 684
suite test-support exit 0 seconds 78
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 15
suite install exit 0 seconds 35
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 34
```
