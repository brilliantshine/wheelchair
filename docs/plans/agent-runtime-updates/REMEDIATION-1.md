# Remediation 1

Verification attempt 1 (verifier wc-41e2110e3239-verifier, gemini-4-neon) passed with no gaps. The pre-push full run on the verified commit then failed.

Failed commit: `fdfae59f7d3cc4642e9fb7805c7cbd5db85e9e7f`. Full run `summary.txt`:

```
commit fdfae59f7d3cc4642e9fb7805c7cbd5db85e9e7f
suite viewer-browser exit 1 seconds 661
suite viewer-node exit 0 seconds 283
suite machine exit 1 seconds 207
suite test-support exit 0 seconds 70
suite sensitivity exit 0 seconds 0
suite codex exit 0 seconds 26
suite install exit 0 seconds 56
suite sudo-helper exit 0 seconds 1
suite secret-helper exit 0 seconds 0
```

Retry commands for the next attempt (picker base: the failed commit):
- `npm --prefix viewer run test:browser -- test/app-settings.spec.js`
- `node --test machine/test/folder-tools-run.test.js`

## Gaps (verbatim)

- **G1** (viewer-browser): `[chromium] › test/app-settings.spec.js:1266:3 › one place for sign-in, usage and each draft › after an account sign-in, Harnesses and the account card show the new status` — `expect(locator('.h-row[data-provider="gpt"]').locator('.h-state')).toHaveText("Installed 1")` received `"Installed · 1"` (app-settings.spec.js:1285). The same test also asserts exact `'Signed in'` / `'Installed 1'` at :1295, :1312, :1314, :1319.
- **G2** (machine): `machine/test/folder-tools-run.test.js` exited 1 (31 pass, 1 fail) inside the full run; the log kept no failure detail. Not reproduced: passed alone twice (32/32) and in a whole `bash machine/test/run.sh` rerun (exit 0) on the same commit. No task; it is a retry command for the next attempt and becomes a task if it fails again.

## T6 — update app-settings.spec.js to the new harness state label (G1)

Plan slug agent-runtime-updates, task T6. Lead session wc-41e2110e3239-lead.

Objective: Spec A4 made each installed program row always show its version; T3 (viewer/pages/settings.js:3283) renders the state label as `<Signed in|Installed|Not installed>` followed by ` · <version>` when installed with a version. viewer/test/app-settings.spec.js still asserts the old label. Write the cause note first, then update every assertion in that file that checks the `.h-state` label (at least :1285, :1295, :1312, :1314, :1319) to the label the page now renders for the fixture's state (for a signed-in installed row with version 1 this is `Signed in · 1`). Do not change viewer/pages/settings.js. Search the rest of viewer/test/*.spec.js for other exact assertions on the old label and include any you find.

Ownership boundary: viewer/test/app-settings.spec.js (and any other viewer/test/*.spec.js with an exact old-label assertion, named in the report).

Validation (paste output):
- `npm --prefix viewer run test:browser -- test/app-settings.spec.js`
- `npm --prefix viewer run test:browser -- test/app-harnesses.spec.js`
