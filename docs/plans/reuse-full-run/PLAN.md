---
slug: reuse-full-run
status: ready-for-review
created: 2026-12-08
---

# Reuse passing tests after docs and prompt edits

**Idea:** [IDEA.md](IDEA.md)  
**Map:** [MAP.md](MAP.md)

## Open Questions

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Use Thorough mode | The same rule needs to work when finishing a build and when repairing a pull request. | user |
| 2 | Keep focused verification separate from full-run coverage | A test that reads a prompt should run on the new version without invalidating the rest of the passing run. | defaulted |
| 3 | Classify by the files that changed since the actual full run | An intermediate prose fix must not hide code changes since the tested version. | defaulted |

## Spec

### 1. Determine which edits can carry forward a passing run

Add an explicit reuse query to Wheelchair's test picker, documented under the root `AGENTS.md` heading **Test picker and full run**. Given the commit of a passing full run and the candidate commit, the query returns an unambiguous eligible/ineligible result and, when eligible, the focused commands for the delta. Command errors are distinct from eligibility and cannot grant reuse. The code can share changed-path collection and command formatting with the ordinary picker. Keep the existing ordinary CLI output and `--full` behavior compatible.

The candidate must equal or descend from the tested commit. Evaluate both endpoints of renamed files and use the committed tree, with a stable result independent of checkout or staged changes. A mixed change is eligible only when every changed path qualifies. Mode changes, symlinks and submodules cannot use the prose exemption. A failure to resolve or compare commits cannot grant reuse.

For Wheelchair, eligible files include README and guide prose, plan prose, repository routers and contribution instructions, and Markdown prompts and templates under `protocol/`. Cover the named documentation areas even when a broad test map currently selects whole suites for them. Eligibility is a positive classification for documentation and prompts. Other paths that previously selected no tests retain the old behavior only where doing so cannot give code, tests, test data, or runtime configuration a prose exemption. In particular, test files and test data under `docs/`, graph or mockup artifacts, and docs known to supply executable code such as `machine/API.md` must keep full-run requirements. Keep these exclusions explicit and test the boundaries. The normal picker remains available for a first pass on an uncovered commit.

### 2. Recheck the changed content

Keep the fresh verifier on the candidate commit when existing rules require one. In reuse cases the starter supplies the focused commands for the complete delta from the passing full run, including changes that predate the previous verifier attempt. The verifier runs them alongside the existing Spec, retry and targeted repo-law checks, with duplicate commands run once. A focused command may run the suite that directly reads the changed file when there is no smaller supported command, such as the sensitivity script for `protocol/sensitivity.md`. A missed or failing focused check cannot make the candidate covered. Existing baseline comparison, retry and escalation rules govern failures.

Map role prompts and templates with known readers to their focused tests, including the viewer protocol rules and the machine prompt assembly tests where they read the changed file. Map root `AGENTS.md` and `CONTRIBUTING.md` to the protocol rules test, and plans used as data to their actual reader. Preserve or add normal-picker coverage for the runnable Markdown and fixtures excluded from reuse. Keep the map narrow enough that a guide or README with no known reader selects no focused tests. Name both the tested commit and the candidate in the evidence when reusing a run.

### 3. Carry evidence through completion, repair and restart

Use the same decision in the lead and sub-lead flows for small fixes, planned builds, after-Done fixes, and pull request repair or merge commits. Keep steps-only verification and the conditions for a verified Done card governed by their existing verifier rules. Apply the reuse rule per repository that opts in. Projects without the reuse query retain their existing full-run coverage rule. Quick and Skip keep their existing rules.

Reuse requires a runner summary for an actual passing full run with the exact tested SHA and all expected suite results. A suite failure counts as passing evidence only with the existing recorded confirmation that the failure also occurred on the comparison commit. Reuse always traces back to the actual full run, including across repeated prose repairs. A verifier pass or a Done badge alone cannot stand in for a full-run summary. When evidence is absent, untrusted, or out of scope for this thread and repository, follow the normal full-run path.

Save the summary and any baseline evidence at a documented machine-local path scoped to the thread and repository under `WHEELCHAIR_STATE_DIR`, outside the checkout and per-session scratch storage. Use the same location from lead and sub-lead, and separate attempts by their tested commit or unique run directory so a failed retry cannot overwrite a known pass. A replacement lead or sub-lead on that machine can recover a valid earlier run from the location. Keep planned completion evidence in `COMPLETION.md` with a clear distinction between the full run's commit and focused checks on a later commit. The same distinction applies to any test summary the user sees. A setup error or interrupted write must leave no usable receipt for that attempt.

Update the shared role guidance and the root test instructions where they describe a full run on each push. Keep the rule for the coverage decision authoritative and have individual workflow steps point to it. Update the guide with the user-visible behavior.

### 4. Validate the change

- Run `node test-support/supervised-run.js --timeout-ms 600000 --label full-run-reuse -- node --test test-support/test/pick-tests.test.js test-support/test/full-run.test.js viewer/test/protocol-rules.test.js`.
- Exercise the reuse query in real-tree picker fixtures with a README or guide edit, a prompt edit with focused readers, a sensitivity edit, a documented test fixture, a rename across the eligible boundary, a mixed prompt and code delta, and an unrelated commit. Check that the candidate's selected commands are observable and that ordinary picker and full mode remain compatible.
- Exercise verification handoff using a passing summary at one commit, a later prompt correction, and a replacement lead or sub-lead on the same machine. Check what each role reads and records, including an incomplete or failed summary, and confirm that an additional code change calls for the normal full run. Validate via focused regression tests for any executable receipt or coverage logic and source-backed role checks for the handoff.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-08

**Lanes:** Claude Opus 5.5 (intent), GPT-6.2 Sol (mechanics). Cross-family: yes.
**Input:** `49cf8a44f1bb43a67816ea4b5dbcfcaacd6cfad5`. **State:** reserved.

**Changed since Round 0:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

| Spec item | State | Evidence | Confidence |
|-----------|-------|----------|------------|
| 1 | partial | The existing picker skips unmapped prose and collects both rename endpoints. See MAP.md. | high |
| 3 | partial | Lead and sub-lead already reuse a passing full run when the picker selects nothing. See MAP.md. | high |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

## Log
