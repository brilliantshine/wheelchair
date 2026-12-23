---
slug: ci-linux-split
status: ready-for-review   # planning | ready-for-review | approved | implementing | verifying | done
created: 2026-12-23
---

# Fast Linux checks alongside the Mac CI job

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first.

## Evidence so far

- Every failed `macOS` workflow run on 2026-12-23 (runs 51355779194, 51338470272,
  51294022643, 51290808744, 51257556347, 51206158473) is the single `macos` job cancelled
  after exactly 15 minutes with zero steps. The job annotation reads "The job was not
  acquired by Runner of type hosted even after multiple attempts", with a notice "Due to
  capacity constraints, jobs targeting macOS arm64 runners may experience longer queue
  times."
- `main` branch protection has no required status checks; GitHub never blocks a merge on
  CI here. Wheelchair's own readiness is the gate.
- Wheelchair readiness (`viewer/app/pr-wait.py:82-87,128-141`, `viewer/app/pr-gate.js:17-38`,
  `viewer/app/auto-merge.js:65-78`) judges every returned check by state only, with no
  expected names or counts. A cancelled check is a failure; a skipped one passes; a queued
  one is pending. So today a runner-acquisition cancel looks like a test failure, and a
  queued Mac check keeps a PR not-ready regardless of a passing Linux check.

## Open Questions

None.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | `AGENTS.md:28-29` and `CONTRIBUTING.md:71-73` name the Mac CI job | update wording once the job layout is settled | no | folded into Spec item 4 |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Mode: thorough | Collin's pick | user |
| D2 | The portable suites keep running on the Mac job under bash 3.2 and BSD tools, and also run on Linux | IDEA.md constraint: macOS portability coverage must not be lost; Linux is the extra fast signal | defaulted |
| D3 | Pull requests run Linux + Intel Mac; Apple Silicon runs on pushes to `main` (and on manual runs), not on pull requests. No change to Wheelchair readiness code | Collin's pick on card e8c9b837 (option A over "both Macs on PRs with a readiness change" and "Apple Silicon only with auto-retry"): ends the stall without changing readiness rules; Apple Silicon-only breakage shows after merge | user |
| D4 | Intel label `macos-15-intel` | The Intel label known to exist and accepted by GitHub today; `macos-26-intel` appears in docs but is unconfirmed. The build's own PR run proves the label acquires a runner | defaulted |
| D5 | Add `workflow_dispatch` so anyone can run the full workflow (including Apple Silicon) on any branch by hand | Gives a way to check Apple Silicon before merge when it matters, at no cost to PRs | defaulted |
| D6 | No automatic rerun when Apple Silicon gets no runner on `main`; the cancel stays visible on `main` and can be rerun by hand | Auto-rerun needs extra permissions and loop guards for a post-merge signal; not worth it now | defaulted |
| D7 | Rename the workflow file to `.github/workflows/ci.yml`, workflow name `CI` | It no longer holds only Mac jobs | defaulted |

## Spec

Owners: none (no new rules or saved state in Wheelchair code; the workflow file owns which
jobs run where).

### 1. Workflow file

Replace `.github/workflows/macos.yml` with `.github/workflows/ci.yml` (delete the old file
via the rename; no other workflow files exist). Top level:

- `name: CI`
- `on:` `pull_request`, `push` to `main`, and `workflow_dispatch` (no inputs).
- `permissions: contents: read`.

It has exactly three jobs, `linux`, `macos-intel` and `macos-arm`, none depending on another
(no `needs:`), so a queued Mac job never delays the Linux result.

### 2. `linux` job (every event)

- `runs-on: ubuntu-latest`, `timeout-minutes: 20`.
- Steps: `actions/checkout@v7`; `actions/setup-node@v7` with `node-version: 20`; then one
  step named `Run portable suites` running exactly the five commands from today's
  "Run portable suites" step, in the same order:
  `bash sensitivity/test/run.sh`, `bash codex/test/run.sh`, `bash install/test/run.sh`,
  `node --test machine/test/aside-turns.test.js`, and the `supervised-run.js` command for
  `test-support/test/supervised-run.test.js test-support/test/run-dir.test.js`.
- No macOS shims, no Homebrew, no tmux install unless a suite fails without tmux on the
  runner (then add `sudo apt-get install -y tmux` before the suites and say so in the Log).

### 3. Mac jobs

Both Mac jobs run the **same steps as today's `macos` job, unchanged and in the same
order** (checkout, setup-node 20, `brew install tmux`, the bash 3.2 / BSD sed shim step
with its assertions, the portable suites, the native provider/runner tests with
`TMPDIR: /private/tmp`, fake CLIs, `./install.sh --serve` with
`PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: '1'`, `test-support/macos/check.sh`, and the
failure-only log print), `timeout-minutes: 30`. Write the steps out in full in both jobs,
identical apart from `runs-on` and `if:` (no matrix or YAML anchors, so each job reads on
its own).

- `macos-intel`: `runs-on: macos-15-intel`, runs on every event.
- `macos-arm`: `runs-on: macos-latest`,
  `if: github.event_name != 'pull_request'` — runs on pushes to `main` and manual runs, and
  shows as skipped on pull requests.

Expected pull-request check list: `linux`, `macos-intel`, and `macos-arm` as skipped.
Wheelchair readiness (`viewer/app/pr-wait.py`, `viewer/app/pr-gate.js`,
`viewer/app/auto-merge.js`) already treats skipped as passing and queued as pending; no
code change there.

### 4. Docs

- `AGENTS.md` root router: the row `.github/workflows/macos.yml | — | Mac CI job` becomes
  `.github/workflows/ci.yml | — | CI: Linux portable suites on every run; Intel Mac on every
  run; Apple Silicon Mac on main pushes and manual runs`. The `test-support/` row's "Mac CI
  checks" wording stays.
- `CONTRIBUTING.md:71-73`: say the CI workflow is `.github/workflows/ci.yml`, list the three
  jobs as above in one or two sentences, note Apple Silicon runs only after merge (or via
  "Run workflow" on the Actions tab), and keep the sentence about
  `test-support/macos/check.sh` and its fakes.

### Non-goals

- No change to Wheelchair readiness, auto-merge or the PR checks wait setting.
- No new test suites, and no change to what any suite checks.
- No self-hosted or paid runners; no automatic reruns.

### Validation

- `python3 -c "import yaml,sys; d=yaml.safe_load(open('.github/workflows/ci.yml')); j=d['jobs']; assert set(j)=={'linux','macos-intel','macos-arm'}; assert all('needs' not in v for v in j.values()); print('ok')"`
  (PyYAML; if absent, `node -e` with the repo's YAML dependency if one exists, else inspect
  by hand and say so).
- `test ! -e .github/workflows/macos.yml`.
- Diff the step lists of `macos-intel` and `macos-arm` against the old `macos` job
  (`git show <merge-base>:.github/workflows/macos.yml`): identical steps.
- The portable suites pass on Linux:
  `bash sensitivity/test/run.sh && bash codex/test/run.sh && bash install/test/run.sh && node --test machine/test/aside-turns.test.js && node test-support/supervised-run.js --timeout-ms 600000 --label test-support -- node --test test-support/test/supervised-run.test.js test-support/test/run-dir.test.js`.
- `grep -rn 'macos.yml' AGENTS.md CONTRIBUTING.md` prints nothing.
- On the pull request itself (checked by the lead during PR readiness, not by a verifier):
  `linux` and `macos-intel` complete successfully and `macos-arm` shows as skipped.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Review Rounds

### Round 1 — 2026-12-23

**Lanes:** intent: claude; mechanics: other family; cross-family: yes (pending start).

**Input:** Spec as committed in the reservation commit. **State:** reserved.

**Changed since Round 0:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- 2026-12-23: mapper sessions lacked a session token and could not post results; MAP.md
  commits 5d4e99ca2 and 2aec9b308 were adopted as is.
