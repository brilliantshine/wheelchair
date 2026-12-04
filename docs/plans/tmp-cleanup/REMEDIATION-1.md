# Remediation 1

Failed full-run commit `8968488a6894a898440f504a14f0daa30409507d`. Comparison commit `e556cd1e6a54a5677f4a64b2bfb1658e5627e387`.

## Gap

`machine/test/kimi.test.js` failed two cases:

- `launch rechecks the executable after worktree creation and uses that path`
- `service launch and login include absolute home and executable`

Both failed in `MachineService.prepareLaunch` with `Cannot read properties of undefined (reading 'ensureSessionDir')`. They run against prototype-only service fixtures that bypass constructor initialization. The same file passed all 35 tests at the comparison commit.

## Task T5

Give the two Kimi launch fixtures a real cleanup instance rooted in each test's isolated directory. Preserve the executable selection and login checks and verify that the session launch carries its fixture's `TMPDIR`.

Ownership covers `machine/test/kimi.test.js` and `docs/plans/tmp-cleanup/reports/T5.md`. The lane is Standard, on the original GPT builder family.

Rerun `bash machine/test/run.sh machine/test/kimi.test.js` and `bash machine/test/run.sh machine/test/name-guard.test.js machine/test/connectors-contract.test.js`, then check `git diff --check`. The required verifier retry command is `bash machine/test/run.sh machine/test/kimi.test.js`.
