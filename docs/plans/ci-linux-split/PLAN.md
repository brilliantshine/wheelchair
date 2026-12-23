---
slug: ci-linux-split
status: done   # planning | ready-for-review | approved | implementing | verifying | done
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
| W1 | `AGENTS.md:28-29` and `CONTRIBUTING.md:71-73` name the Mac CI job | update wording once the job layout is settled | no | folded into Spec §5 |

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
| D8 | One Mac job (runner list chosen by event) and one portable-suite script, instead of copies per job | Round 1: copies would break CONTRIBUTING's "Keep rules in one place" and let runners drift | review-round-1 |
| D9 | On the Intel Mac, install tmux from MacPorts (pinned MacPorts 2.12.7 Sequoia package); Apple Silicon keeps Homebrew | PR #417's Intel job timed out: Homebrew dropped Intel support in September 2026 and built tmux and its dependencies from source. Collin's pick on card 47487d99 over "no Mac on PRs" and "Apple Silicon on PRs again" | user |

## Spec

Owners:
- Which jobs run on which event (Linux always; Intel Mac always; Apple Silicon only on
  `main` pushes and manual runs): `.github/workflows/ci.yml`. Callers: GitHub Actions.
- The list of portable suite commands: `test-support/portable-suites.sh` (new). Callers: the
  `linux` job and the `macos` job in `ci.yml`.
- The Mac step list: the single `macos` job in `ci.yml`, shared by both Mac runners through
  its matrix.

```mermaid
flowchart LR
  E{Event} -->|pull request| PR[linux + macos: Intel]
  E -->|push to main / manual run| M[linux + macos: Intel and Apple Silicon]
  PR --> S[test-support/portable-suites.sh]
  M --> S
  PR --> R[Wheelchair readiness: every check by state]
```

### 1. Workflow file

Replace `.github/workflows/macos.yml` with `.github/workflows/ci.yml` (a rename; no other
workflow files exist). Top level:

- `name: CI`
- `on:` `pull_request`, `push` to `main`, and `workflow_dispatch` (no inputs).
- `permissions: contents: read`.

It has exactly two jobs, `linux` and `macos`, with no `needs:` between them, so a queued Mac
run never delays the Linux result.

### 2. Portable suite script

New executable `test-support/portable-suites.sh` (`#!/bin/bash`, `set -euo pipefail`) runs
exactly the five commands from today's "Run portable suites" step, in the same order:
`bash sensitivity/test/run.sh`, `bash codex/test/run.sh`, `bash install/test/run.sh`,
`node --test machine/test/aside-turns.test.js`, and
`node test-support/supervised-run.js --timeout-ms 600000 --label test-support -- node --test test-support/test/supervised-run.test.js test-support/test/run-dir.test.js`.
It `cd`s to the repository root (the directory above its own) first, and must run under
macOS bash 3.2 and BSD tools as well as Linux. This is the only place the list lives.

### 3. `linux` job (every event)

- `runs-on: ubuntu-latest`, `timeout-minutes: 20`.
- Steps: `actions/checkout@v7`; `actions/setup-node@v7` with `node-version: 20`; a step named
  `Run portable suites` running `bash test-support/portable-suites.sh`.
- No macOS shims and no Homebrew. If a suite fails on the runner only because tmux is
  missing, add `sudo apt-get install -y tmux` before the suites and say so in the Log.

### 4. `macos` job

One job, `timeout-minutes: 30`, `runs-on: ${{ matrix.os }}`, and this strategy, written in
block style (the inline `{ ... }` form with this expression is invalid YAML):

```yaml
strategy:
  fail-fast: false
  matrix:
    os: ${{ fromJSON(github.event_name == 'pull_request' && '["macos-15-intel"]' || '["macos-15-intel","macos-latest"]') }}
```

So pull requests run only the Intel Mac; `main` pushes and manual runs run Intel and Apple
Silicon side by side, and one failing does not cancel the other.

Its steps are today's `macos` job steps, unchanged and in the same order (checkout,
setup-node 20, tmux install (Homebrew on Apple Silicon; on `macos-15-intel`, MacPorts from
its pinned 2.12.7 Sequoia package, per D9), the bash 3.2 / BSD sed shim step with its assertions,
the portable suites, the native provider/runner tests with `TMPDIR: /private/tmp`, fake
CLIs, `./install.sh --serve` with `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: '1'`,
`test-support/macos/check.sh`, and the failure-only log print), except the "Run portable
suites" step now runs `bash test-support/portable-suites.sh`, which runs under the shimmed
bash 3.2 on `PATH`.

Expected pull-request checks: `linux` and `macos (macos-15-intel)`. Wheelchair readiness
(`viewer/app/pr-wait.py`, `viewer/app/pr-gate.js`, `viewer/app/auto-merge.js`) judges checks
by state only, treating queued as pending; no code change there.

### 5. Docs and maps

- `AGENTS.md` root router: the row `.github/workflows/macos.yml | — | Mac CI job` becomes
  `.github/workflows/ci.yml | — | CI: portable suites on Linux; Mac checks on Intel for every
  run and on Apple Silicon for main pushes and manual runs`. Add `portable-suites.sh` (the
  portable suite list shared by Linux and Mac CI) to the `test-support/` row.
- `CONTRIBUTING.md:71-73`: name `.github/workflows/ci.yml` and its two jobs as above in one
  or two sentences, and say Apple Silicon runs only after merge, or by hand from the Actions
  tab's "Run workflow" (this works once `ci.yml` is on `main`, for someone with write
  access). Keep the sentence about `test-support/macos/check.sh` and its fakes.
- No `test-support/test-map.json` change: its existing `test-support/**` entry already
  selects every suite the script runs, and CI runs the script itself on every PR.

### Non-goals

- No change to Wheelchair readiness, auto-merge or the PR checks wait setting.
- No new test suites, and no change to what any suite checks.
- No self-hosted or paid runners; no automatic reruns.

### Validation

- `python3 -c "import yaml; d=yaml.safe_load(open('.github/workflows/ci.yml')); j=d['jobs']; assert set(j)=={'linux','macos'}; assert all('needs' not in v for v in j.values()); print('ok')"`
  (if PyYAML is absent, inspect by hand and say so). Also run
  `actionlint .github/workflows/ci.yml` if `actionlint` is installed.
- `test ! -e .github/workflows/macos.yml`.
- Compare the `macos` job's steps with the old job
  (`git show <merge-base>:.github/workflows/macos.yml`): identical apart from the portable
  suites step calling the script.
- `bash test-support/portable-suites.sh` passes on Linux.
- `grep -rn 'macos.yml' AGENTS.md CONTRIBUTING.md` prints nothing.
- `npm --prefix viewer test -- test/protocol-rules.test.js` passes.
- On the pull request itself (checked by the lead during PR readiness, not by a verifier):
  `linux` and `macos (macos-15-intel)` complete successfully.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| GitHub is retiring its Intel Mac runners (`macos-15-intel` is expected to be the last, around August 2027, unconfirmed). When it goes, PR Mac checks lose their runner and this setup needs revisiting | Collin chose Intel on PRs (D3) knowing it has a limited life; the fix then is a one-line runner change | review-round-1 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| C1 | The `macos` runner list is only `macos-15-intel` for `pull_request`, and `macos-15-intel` plus `macos-latest` for `push` and `workflow_dispatch`. The PR run shows the first; after merge, the first `main` push run shows both Mac entries scheduled | review-round-1 |

## Review Rounds

### Round 1 — 2026-12-23

**Lanes:** intent: claude; mechanics: other family; cross-family: yes (claude-opus-5-5; gpt-6.2-sol).

**Input:** `6fbc607ff`.

**Changed since Round 0:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent + mechanics | minor / blocking | Mac steps and portable commands written out twice; can drift; breaks "Keep rules in one place" | upheld (major: repo law) | D8; Spec §2, §4 |
| intent | minor | Intel runner retirement not recorded | accepted-risk | Accepted Risks row |
| mechanics | minor | Owners said none | upheld | Owners list |
| mechanics | minor | Manual run needs `ci.yml` on `main` and write access | upheld | Spec §5 |
| mechanics | minor | protocol-rules test missing from validation | upheld | Validation |
| mechanics | minor | `main` push / manual run triggers unproven by the PR run | check-once-built | C1 |

**Outcome:** unclean. 5 counted findings, all resolved in the Spec.

### Round 2 — 2026-12-23

**Lanes:** intent: claude-opus-5-5; mechanics: gpt-6.2-sol; cross-family: yes.

**Input:** `852fd1c15`.

**Changed since Round 1:** (diff `6fbc607ff..852fd1c15` of PLAN.md)
- Owners list added.
- §1: two jobs (`linux`, `macos`) instead of three.
- §2 new: `test-support/portable-suites.sh` holds the one portable suite list.
- §3: `linux` job calls the script.
- §4: one `macos` job whose runner list depends on the event (Intel only on PRs; Intel and
  Apple Silicon on `main` pushes and manual runs), `fail-fast: false`; portable step calls
  the script.
- §5: AGENTS.md/CONTRIBUTING wording updated; manual-run prerequisites; possible
  `test-map.json` entry.
- Validation: two-job check, step comparison, script run, protocol-rules test.
- D8, Accepted Risk (Intel retirement), Check Once Built C1.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Conditional `test-map.json` bullet can never fire and invites a duplicate entry | upheld | §5 bullet replaced: no map change |
| mechanics | minor | Inline `strategy` mapping with the matrix expression is invalid YAML | upheld | §4 gives block-style YAML |
| mechanics | minor | Picker never runs the wrapper script itself | declined | CI runs the script on every PR in both jobs, so a broken wrapper fails the PR; the picker already selects every suite it wraps |

**Outcome:** clean. 2 counted findings, both resolved.

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- 2026-12-23: PR #417 run 51452479047: `linux` passed in 83 s; `macos (macos-15-intel)` got a runner at once but was cancelled at the 30-minute limit inside `brew install tmux` (Homebrew built 7 formulae from source on Intel). Repaired per D9.

- 2026-12-23: Independent verifier (gpt-6.2-sol) passed commit 84b4b9311: every Spec item, local validation, C1 by inspection. Full run on the final tip follows before push.

- 2026-12-23: Start building accepted (approval 0ae55932). The sub-lead start was refused
  ("required native launch unavailable"; native trial lead). Collin said to work around it:
  the lead implemented the Spec directly (one small change) and hands it to an independent
  verifier. Collin will open a separate thread for the launch problem.
- 2026-12-23: C1 checked by reading: the `macos` matrix expression gives `["macos-15-intel"]`
  for `pull_request`, otherwise both runners; `actionlint` passes. Local:
  `bash test-support/portable-suites.sh` exit 0 (Linux), protocol-rules test passes.

- 2026-12-23: Ready check: hub and machine answer (session list ok); Codex preflight passes (token fresh); claude and gpt sessions start on this machine.

- 2026-12-23: mapper sessions lacked a session token and could not post results; MAP.md
  commits 5d4e99ca2 and 2aec9b308 were adopted as is.
