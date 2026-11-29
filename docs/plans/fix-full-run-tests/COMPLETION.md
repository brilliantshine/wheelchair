---
slug: fix-full-run-tests
date: 2026-11-29
implemented-by: standard / gpt-6.1-terra (T1, T2, T3)
verified-by:
  - round: 1
    lane: claude / claude-opus-5-5
    checks: standard / gpt-6.1-terra (T1, T2, T3)
---

# Completion Report — Fix failing and flaky unit and server tests blocking full runs

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| 1. `sudo-helper`: deterministic `0755` directory permissions under `umask 0002` and canonical-clone-safe guard test | this run | `sudo-helper/install.sh:3,38`; `sudo-helper/test/install-test.sh:25,74-77` | `bash sudo-helper/test/install-test.sh`; `(umask 0002 && bash sudo-helper/test/install-test.sh)` |
| 2. `machine/test/aside-turns.test.js`: in-place `process.env` restoration | this run | `machine/test/aside-turns.test.js:17-20,23,27,58,92,98,130,157,174,198` | `node --test machine/test/aside-turns.test.js` |
| 3. `machine/test/harness-install.test.js`: pin Node version probe with a fixture-local `node` shim and isolate `kimi` lookup | this run | `machine/test/harness-install.test.js:21,23` | `node --test machine/test/harness-install.test.js` |
| 4. `machine/test/kimi.test.js`: provide fake `kimi` executable in login test | this run | `machine/test/kimi.test.js:166-170` | `node --test machine/test/kimi.test.js` |
| 5. `viewer/test/app-slug.test.js`: force explicit fixture branch (`main` by default, non-`main` for no-track test) | this run | `viewer/test/app-slug.test.js:17,21-23,80` | `node --test viewer/test/app-slug.test.js`; `GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=init.defaultBranch GIT_CONFIG_VALUE_0=master node --test viewer/test/app-slug.test.js` |
| 6. `viewer/test/server.test.js`: reapply the losing write on `409` retry | this run | `viewer/test/server.test.js:595,597-599` | `node --test viewer/test/server.test.js` |

## Deviations from plan

None.

## Routers

None — this change moved no ownership and no router named a file it touched.

## Validation evidence

All task validation commands were re-run directly by the sub-lead against each worker's branch before merging:

### Spec 1 (`sudo-helper`)

```text
$ bash sudo-helper/test/install-test.sh
PASS helper installer, idempotence, uninstall and refusals
(exit 0)

$ (umask 0002 && bash sudo-helper/test/install-test.sh)
PASS helper installer, idempotence, uninstall and refusals
(exit 0)
```

### Spec 2, 3, 4 (`machine/test/`)

```text
$ node --test machine/test/aside-turns.test.js
ℹ tests 8
ℹ suites 0
ℹ pass 8
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 3177.014142
(exit 0)

$ node --test machine/test/harness-install.test.js
ℹ tests 9
ℹ suites 0
ℹ pass 9
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 25640.172319
(exit 0)

$ node --test machine/test/kimi.test.js
ℹ tests 35
ℹ suites 0
ℹ pass 35
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 4499.6528
(exit 0)
```

### Spec 5, 6 (`viewer/test/`)

```text
$ node --test viewer/test/app-slug.test.js
ℹ tests 10
ℹ suites 0
ℹ pass 10
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 669.384346
(exit 0)

$ GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=init.defaultBranch GIT_CONFIG_VALUE_0=master node --test viewer/test/app-slug.test.js
ℹ tests 10
ℹ suites 0
ℹ pass 10
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 670.247236
(exit 0)

$ node --test viewer/test/server.test.js
ℹ tests 50
ℹ suites 0
ℹ pass 50
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 16932.138336
(exit 0)
```

## Known gaps / residual risks

- Browser settings test flakes in `viewer/test/app-settings.spec.js` were split into a separate follow-up thread per D14 and are out of scope for this build.

### Pre-push full run (`bash test-support/full-run.sh`)

Run against verified commit `dec08d5a66681c7f6ec93c1b80b533b9216628c1` (`summary.txt`):

```text
commit dec08d5a66681c7f6ec93c1b80b533b9216628c1
suite viewer-browser exit 1 seconds 475
suite viewer-node exit 0 seconds 113
suite machine exit 0 seconds 170
suite test-support exit 0 seconds 40
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 18
suite install exit 0 seconds 55
suite sudo-helper exit 0 seconds 9
```

All covered suites (`sudo-helper`, `machine`, `viewer-node`, `test-support`, `sensitivity`, `codex`, `install`) exited `0`.

**Baseline failure confirmed already on `main` (`fca9c01d935a1fc986273730f990c23e46f1d59d`):**
- `viewer-browser`: 1957 passed, 43 skipped, 1 failed — `[chromium] › test/app-handoff.spec.js:21:1 › export reason, confirmation and filename` (`viewer/test/app-handoff.spec.js:42:29`, `expect(desktopLayout.gap).toBeLessThanOrEqual(1)`: `Expected: <= 1`, `Received: 12.875`).
- Reproduced identically against a clean archive of the comparison commit `fca9c01d935a1fc986273730f990c23e46f1d59d`:
  `npx playwright test test/app-handoff.spec.js --project=chromium -g "export reason, confirmation and filename"` → failed at `viewer/test/app-handoff.spec.js:42:29` with `Expected: <= 1`, `Received: 12.875`.

## Remediation rounds

*(None yet.)*
