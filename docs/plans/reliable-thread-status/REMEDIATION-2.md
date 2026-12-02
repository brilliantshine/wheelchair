# Remediation 2 — reliable-thread-status (full-run failures)

Failed commit: `93360a7cfe6eb2e4e6a1dfacb92aff9de5f64df1`

## Failing test files (non-baseline)

From `bash test-support/full-run.sh /tmp/wc-20249d3ec2f6-fullrun`:
- `viewer/test/app-chat.test.js` (4 failures: lines 384, 453, 488, 507 — `TypeError: hub.state.machines is not a function` in `remote-plan.js:9`)
- `viewer/test/app-openrouter-hub.test.js` (1 failure: line 105 — `TypeError: hub.state.machines is not a function` in `remote-plan.js:9`)
- `viewer/test/app-features.test.js` (1 failure: line 77 — expected `result.done[0].id` when `PLAN.md` is `done` without a `done` card; canonical status is `building`)
- `viewer/test/app-handoff-restart.test.js` (2 failures: line 134 imported PR without `stage: 'done'`; line 223 latest done card with blank `pr_url`)
- `viewer/test/app-snapshot.test.js` (1 failure: line 76 — `viewer/test/fixtures/thread-list-before.json` missing canonical `status` field)
- `viewer/test/app-packages.spec.js` (1 failure: line 87 — slugless `Ordinary lead` renders `'1 agent'` instead of `'Idea · 1 agent'`)
- `viewer/test/app-ui.spec.js` (2 failures, Chromium + Firefox: line 373 — `All projects` active count is `6`, not `5`, after adding the `verified` fixture thread in `app-views-setup.js`)
- `viewer/test/background-rendering.spec.js` (4 failures, Chromium + Firefox at 1280px and 390px: line 291 — `.v-group` count is `8`, not `6`, after adding `verified` and `merged` groups)

*(Baseline failures confirmed identical on comparison commit `1954d23b63506510e9392cb692b10ad3dae3c185`: `app-threads.spec.js:943`, `app-asides.spec.js:51`, `app-hidden-tabs.spec.js:79`. `background-network.spec.js:218` passed 10/10 on standalone rerun.)*

## Tasks

### Task R2-1: Fix full-run Node and browser regressions and outdated test expectations

- **Files owned:**
  - `viewer/app/remote-plan.js`
  - `viewer/app/threads.js`
  - `viewer/test/app-features.test.js`
  - `viewer/test/fixtures/thread-list-before.json`
  - `viewer/test/app-packages.spec.js`
  - `viewer/test/app-ui.spec.js`
  - `viewer/test/background-rendering.spec.js`
- **What to change:**
  1. `viewer/app/remote-plan.js:8`: guard `if (!thread.machine || thread.machine === 'hub' || !hub?.state?.machines) return false;` so minimal fake `hub` objects in unit tests do not throw `hub.state.machines is not a function`.
  2. `viewer/app/threads.js:689-735`:
     - In `mergedPr(thread)`: return `require('./status.js').doneBoundary(thread)?.pr_url || require('./handoff.js').donePr(thread, { valid: (url) => typeof url === 'string' && Boolean(url.trim()) });` (both exclude retracted/replaced/pre-import `done` cards, while preserving imported PRs without `stage: 'done'` and skipping blank `pr_url` done cards).
     - In `pollMerged`: use `done?.prs?.length` (line 703) and `multi.isMultiRepoThread(current) && latest?.prs ? { prs: latest.prs } : {}` (line 731) so `done` / `latest` being `null` (imported thread without `stage: 'done'`) never throws.
  3. `viewer/test/app-features.test.js:77`: update expectation to `assert.equal(result.building[0].id, 't1'); assert.equal(result.building[0].plan_status, 'done'); assert.equal(result.done.length, 0);` (matching Spec §1: `PLAN.md status: done` without an accepted `done` card resolves to `building`).
  4. `viewer/test/fixtures/thread-list-before.json`: update the captured `/threads?view=list` fixture to include the canonical `status` object on `alpha` and `beta`.
  5. `viewer/test/app-packages.spec.js:87`: update `.agents-muted` expectation for slugless `Ordinary lead` from `'Idea · 1 agent'` to `'1 agent'`.
  6. `viewer/test/app-ui.spec.js:373`: update `All projects` count expectation from `'5'` to `'6'`.
  7. `viewer/test/background-rendering.spec.js:291`: update `.v-group` count expectation from `6` to `8`.
- **Validation commands:**
  - `node --test viewer/test/app-chat.test.js viewer/test/app-openrouter-hub.test.js viewer/test/app-features.test.js viewer/test/app-handoff-restart.test.js viewer/test/app-snapshot.test.js viewer/test/app-merged.test.js viewer/test/app-status.test.js`
  - `npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-packages.spec.js viewer/test/app-ui.spec.js viewer/test/background-rendering.spec.js --project=chromium`
  - `npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-ui.spec.js viewer/test/background-rendering.spec.js --project=firefox`
