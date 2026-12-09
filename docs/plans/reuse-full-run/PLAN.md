---
slug: reuse-full-run
status: verifying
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
| 4 | Use existing full-run evidence | The running thread already has its summary, and planned work records it in COMPLETION.md. | review-round-1 |

## Spec

```mermaid
flowchart TD
  tip[Check the final commit] --> reuse{Passing full run still applies?}
  reuse -- Yes --> focused[Check the later edits]
  reuse -- No --> full[Verify and run the full suite]
  focused -- Checks pass --> push[Push the checked commit]
  full -- Checks pass --> push
  focused -- Branch failure --> hold[Hold the push for a fix]
  full -- Branch failure --> hold
```

### 1. Determine which edits can carry forward a passing run

Add an explicit reuse query to Wheelchair's test picker, documented under the root `AGENTS.md` heading **Test picker and full run**. Given the commit of a passing full run and the candidate commit, the query returns an unambiguous eligible/ineligible result and, when eligible, the focused commands for the delta. Command errors are distinct from eligibility and cannot grant reuse. The code can share changed-path collection and command formatting with the ordinary picker. Keep the existing ordinary CLI output and `--full` behavior compatible.

The candidate must equal or descend from the tested commit. Evaluate both endpoints of renamed files and use the committed tree, with a stable result independent of checkout or staged changes. A mixed change is eligible only when every changed path qualifies. Mode changes, symlinks and submodules cannot use the prose exemption. A failure to resolve or compare commits cannot grant reuse.

For Wheelchair, eligible files include README and guide prose, plan prose, repository routers and contribution instructions, and Markdown prompts and templates under `protocol/`. Cover the named documentation areas even when a broad test map currently selects whole suites for them. Eligibility is a positive classification for documentation and prompts. Other paths that previously selected no tests retain the old behavior only where doing so cannot give code, tests, test data, or runtime configuration a prose exemption. In particular, test files and test data under `docs/`, graph or mockup artifacts, and docs known to supply executable code such as `machine/API.md` must keep full-run requirements. Keep these exclusions explicit and test the boundaries. The normal picker remains available for a first pass on an uncovered commit.

### 2. Recheck the changed content

Keep the fresh verifier on the candidate commit when existing rules require one. In reuse cases the starter supplies the focused commands for the complete delta from the passing full run, including changes that predate the previous verifier attempt. The verifier runs them alongside the existing Spec, retry and targeted repo-law checks, with duplicate commands run once. A focused command may run the suite that directly reads the changed file when there is no smaller supported command, such as the sensitivity script for `protocol/sensitivity.md`. Every focused command must have an acceptable result on the candidate. A failure confirmed by the existing same-test, same-error comparison with main satisfies that command and is recorded with the reuse evidence. An omitted command or a surviving branch failure leaves the verification gate open and uses the existing retry and escalation rules.

Map role prompts and templates with known readers to their focused tests, including the viewer protocol rules and the machine prompt assembly tests where they read the changed file. Map root `AGENTS.md` and `CONTRIBUTING.md` to the protocol rules test, and plans used as data to their actual reader. Preserve or add normal-picker coverage for the runnable Markdown and fixtures excluded from reuse. Keep the map narrow enough that a guide or README with no known reader selects no focused tests. Name both the tested commit and the candidate in the evidence when reusing a run.

### 3. Apply coverage to the commit being pushed

Use the same decision in the lead and sub-lead flows for small fixes, planned builds, after-Done fixes, and pull request repair or merge commits. Keep steps-only verification and the conditions for a verified Done card governed by their existing verifier rules. Apply the reuse rule per repository that opts in. Projects without the reuse query retain their existing full-run coverage rule. Quick and Skip keep their existing rules.

Define coverage once in the shared role guidance. Apply the query from the actual full-run commit to the commit about to be pushed, and require acceptable focused results for the covered delta. Replace blanket statements that plan-file commits stay covered. For a planned build, the same rule applies after completion evidence and the lead's `status: done` commit. If those final edits add focused checks, verify them on the final tip. If they make the tip ineligible, verify the affected edits and use the normal full-run path on that tip. Hold the push on failure under the existing verification and repair budget. For a planned multi-repo build, apply the final-tip gate in every changed repository before its first push in any repository. Recheck a tip that changes before publication. In a multi-repo build, if a tip changes after any member has been pushed, use existing partial-set recovery before pushing another member. An existing decision to ship a surviving gap still governs the authorized build and its ordinary completion bookkeeping. Preserve its existing push and reporting behavior. Any additional code or fixture change still follows the applicable verification rules.

Use first-publication recovery only for the active planned build before its accepted Done card. On restart, a lead with that build’s saved result and committed `status: done` checks local tips, remote branches and associated PRs. Later fixes use their own approval and verification, including when a fix first touches a previously untouched member. For a planned multi-repo build, resume the final-tip gate across all changed members if no member’s thread branch has reached its remote and no associated PR exists. If any member has been pushed or has a PR, and the PR set is incomplete, use the existing partial-set recovery rule in Making the pull request mergeable. For a single-repo build without a PR, resume the gate if the tip is still unpublished. If the authorized tip is already on the remote branch, continue with PR creation. Use the ordinary readiness path for a complete PR set. Recover the existing ship-as-is decision with the saved build result. Use the saved build result and decision records as authorization throughout.

Reuse requires a runner summary for an actual passing full run naming the exact tested commit. Check that the summary is complete for the runner at the tested commit, with one finished result per suite. Then apply the existing pass rule: the suite exits are all zero or every failure is confirmed on the comparison commit by the same test and error. A truncated summary is missing evidence. Reuse always traces back to the actual full run, including across repeated prose repairs. A verifier pass or a Done badge alone cannot stand in for a full-run summary. When evidence is absent, untrusted, or out of scope for this thread and repository, follow the normal full-run path.

Use the summary and baseline evidence for this thread and repository from the existing run logs or the planned build's `COMPLETION.md`. Preserve the summary and its actual tested commit when updating planned completion evidence. In completion evidence and user-visible test summaries, distinguish the full run from focused checks on a later commit. After a restart, use the same existing evidence if available and follow the normal full-run path when it cannot be recovered.

Update the shared role guidance and the root test instructions where they describe a full run on each push. Keep the rule for the coverage decision authoritative and have individual workflow steps point to it. Update the guide and its index with the user-visible behavior, and repair affected `Source:` line references.

### 4. Validate the change

- Run `node test-support/supervised-run.js --timeout-ms 600000 --label full-run-reuse -- node --test test-support/test/pick-tests.test.js test-support/test/full-run.test.js viewer/test/protocol-rules.test.js`.
- Exercise the reuse query in real-tree picker fixtures with a README or guide edit, a prompt edit with focused readers, a sensitivity edit, a documented test fixture, a rename across the eligible boundary, a mixed prompt and code delta, and an unrelated commit. Check that the candidate's selected commands are observable and that ordinary picker and full mode remain compatible.
- Exercise verification handoff using a passing summary at one commit and a later prompt correction. Check reuse from the running thread's summary and from `COMPLETION.md`. Confirm that missing, incomplete or failed evidence, or an additional code change, calls for the normal full run. Check that a baseline-confirmed focused failure can carry forward the passing run and that a final edit to a Markdown fixture such as `docs/plans/mockup-gallery/PLAN.md` prevents a push on the earlier result alone.

- Exercise the final-tip gate after an accepted ship-as-is decision and after a lead stops with the done-status commit saved, both before the first push and after the first push but before PR creation. Also exercise a multi-repo restart while a member still needs checks and before any push. Confirm that all final tips pass their gates before publication begins. An already-partial multi-repo publication still takes the existing recovery path.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| Stale remote tracking ref after a successful push, branch deletion and restart before the PR exists | Requires branch deletion in the push-to-PR window and an interrupted lead. No ordinary first-publication path loses that branch. | verification-1 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| 1 | Restart after the first PR exists and before Done. When every changed member has a PR at its published tip, the lead resumes readiness without pushing or creating another PR. | review-round-3 |
| 2 | Restart during partial publication with one member’s PR closed. Surface the closed PR and leave the unpublished member pending under the existing partial-set recovery rule. | review-round-4 |
| 3 | Restart after Done during an approved fix that adds a previously untouched member, before the fix passes verification. Resume the fix’s verification and leave the new member unpublished until its own gate permits a push. | review-round-4 |

## Review Rounds

### Round 1 — 2026-12-08

**Lanes:** Claude Opus 5.5 (intent), GPT-6.2 Sol (mechanics). Cross-family: yes.
**Input:** `49cf8a44f1bb43a67816ea4b5dbcfcaacd6cfad5`. **Outcome:** unclean.

**Changed since Round 0:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | A new evidence store is beyond what the confirmed idea needs. | Upheld. Existing logs and COMPLETION.md can supply a passing run now. | Reuse the existing evidence. |
| Intent | minor | Expected suite results could introduce a new pass criterion. | Upheld. The idea keeps the current definition of a passing full run. | State the existing commit, exit and baseline rules. |

| Mechanics | blocking | The proposed receipt path is outside some roles’ writable roots. | Declined for the revised plan. Section 3 already removed the store and uses existing evidence. | No new receipt path. |
| Mechanics | blocking | Planned-build metadata can affect a fixture after verification. | Upheld. The lead writes the done status after the sub-lead's verification. | Gate the actual push tip, with rechecking when final edits require it. |
| Mechanics | minor | The focused-check gate is ambiguous for baseline failures. | Upheld. The existing verifier can pass a matching failure on main. | State how that result counts and what gets recorded. |
| Mechanics | minor | Another receipt attempt could replace a passing receipt. | Declined for the revised plan. The new receipt mechanism was removed. | Existing evidence only. |
| Mechanics | minor | The documentation task omitted the index and moved line references. | Upheld. CONTRIBUTING.md requires both. | Add both to the documentation task. |

### Round 2 — 2026-12-08

**Lanes:** Claude Opus 5.5 (intent), GPT-6.2 Sol (mechanics). Cross-family: yes.
**Input:** `720e8cdd18ff462d888d46817b074f4475181273`. **Outcome:** unclean.

**Changed since Round 1:** Existing run evidence replaces the new store. Section 2 settles focused baseline failures, section 3 gates the actual push tip and names the guide upkeep, and section 4 covers the revised handoff.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | A separate lead procedure could leave the blanket plan-file exemption in place. | Upheld. Lead and sub-lead both describe that exemption today. | Define coverage once and remove the blanket wording. |
| Intent | minor | No real PLAN.md serves as a test fixture. | Declined. The agreed-mockups test loads six tracked PLAN.md files. | Name mockup-gallery/PLAN.md in the scenario. |
| Intent | minor | The heading could imply a new restart-recovery mechanism. | Upheld. Section 3 now relies on existing evidence. | Rename the section and state the restart fallback. |
| Mechanics | major | The final-tip gate can override a choice to ship a surviving gap. | Upheld. Sub-lead already delivers that decision without requiring a passing run. | Preserve the authorization and its reporting for the authorized build. |
| Mechanics | major | The new check can leave a done-status commit before the first PR. | Upheld. The existing PR-readiness restart step assumes an open PR. | Resume the final-tip gate before the first push or PR creation. |
| Mechanics | minor | A summary missing a suite row could be mistaken for a pass. | Upheld. The runner writes individual rows after the header. | Require completed evidence while keeping the existing passing conditions. |

### Round 3 — 2026-12-08

**Lanes:** Claude Opus 5.5 (intent), GPT-6.2 Sol (mechanics). Cross-family: yes.
**Input:** `61eef0da688e4342cb5b0f09c1c949ca86f64885`. **Outcome:** unclean.

**Changed since Round 2:** Section 3 defines coverage once and records the existing ship-as-is exception and first-push restart path. Sections 3 and 4 clarify complete evidence and name a tracked Markdown fixture.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | A restart between member PRs needs to recover unpublished repositories. | Upheld. The existing multi-repo readiness path expects a complete set. | Resume each pending member's publication before starting readiness. |
| Mechanics | minor | Verify restart after the PR exists but before Done. | Check once built. The outcome depends on the integration of the new gate and existing readiness. | Added scenario 1. |

### Round 4 — 2026-12-08

**Lanes:** Claude Opus 5.5 (intent), GPT-6.2 Sol (mechanics). Cross-family: yes.
**Input:** `7ce68acb0080363d8a94792e4f3c5b1d77c82a89`. **Outcome:** unclean.

**Changed since Round 3:** Clarify per-repository publication recovery and verification when only part of the PR set exists.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | Per-member gating could introduce partial publication while another member is still checking. | Upheld. Existing multi-repo readiness expects the complete set. | Gate every planned-build member before publication begins. |
| Intent | minor | Automatic recovery of a partial PR set widens the change and leaves small-fix recovery ambiguous. | Upheld. Existing partial-set recovery applies to both workflows. | Limit the new multi-repo restart path to before first publication. |
| Mechanics | major | A later fix can be mistaken for first publication. | Upheld. Later fixes can touch a new member and require their own verifier. | Limit recovery to the active build before accepted Done. |
| Mechanics | minor | Exercise restart when a member in a partial set has closed. | Check once built. Existing partial-set recovery must still apply. | Added scenario 2. |

### Round 5 — 2026-12-08

**Lanes:** Claude Opus 5.5 (intent), GPT-6.2 Sol (mechanics). Cross-family: yes.
**Input:** `87cfa6208697a7f9ac68ee0f7cc6fb32d71792d7`. **Outcome:** clean.

**Changed since Round 4:** Finish all planned-build gates before the first push. Keep existing recovery for partial multi-repo publication. Bind the new restart path to the active pre-Done build.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | A changed tip during multi-repo publication can bypass the partial-set recovery boundary. | Upheld as a clarification. The all-members gate needs the same boundary in both paragraphs. | Use existing partial-set recovery after the first push. |
| Intent | minor | Publication could be read as starting only once a PR exists. | Upheld. A push can complete before PR creation. | Define the boundary using the remote branch or associated PR. |

| Mechanics | minor | A push can succeed before the first PR exists. | Duplicate of the intent finding about the start of publication. | The remote branch already triggers existing partial-set recovery. |

## Prior Work

| Spec item | State | Evidence | Confidence |
|-----------|-------|----------|------------|
| 1 | partial | The existing picker skips unmapped prose and collects both rename endpoints. See MAP.md. | high |
| 3 | partial | Lead and sub-lead already reuse a passing full run when the picker selects nothing. See MAP.md. | high |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

| T1 | Implement and test the committed-tree reuse query and focused reader map (tricky) | Picker, map, and picker tests under test-support/ | Standard Claude Sonnet 5.5 | wc-eb389bd51e6a-worker | Picker and runner tests | done |
| T2 | Apply shared coverage, completion, publication, and restart rules (tricky) | Root AGENTS.md, scoped role files, router and completion template, viewer protocol test | Standard Claude Sonnet 5.5 | wc-eb389bd51e6a-worker-3 | Protocol tests and all three Check Once Built scenarios | done |
| T3 | Update verification guide, index, and affected Source references (tricky) | docs/guide/ | Standard Claude Sonnet 5.5 | wc-eb389bd51e6a-worker-4 | Remap against the comparison commit and confirm citations | done |
| T4 | Preserve Quick and Skip readiness dispatch on restart (tricky) | Restart dispatcher, protocol test | Standard Claude Sonnet 5.5 | wc-eb389bd51e6a-worker-5 | Protocol rules test and guide citation alignment | done |
| T5 | Align the multi-repo readiness entry with the saved build result guard (tricky) | Readiness entry guard and protocol test | Standard Claude Sonnet 5.5 | wc-eb389bd51e6a-worker-6 | Protocol rules test and guide citation alignment | done |
| T6 | Require committed done status in restart dispatcher (tricky) | Restart dispatcher and protocol test | Standard Claude Sonnet 5.5 | wc-eb389bd51e6a-worker-7 | Protocol rules test and guide citation alignment | done |

## Log

- Ready check: hub and machine service reachable, both running from the installed checkout. Codex preflight passed and Claude is signed in. The app rechecks on Start building.
- T2 attempt 1 returned 69 passing protocol checks. Acceptance found a grouped-command case that could carry stale focused evidence across the final tip. Sent for correction before merge.
- 2026-12-08 — Choice: T2, `repo-law.md`: the shared section says it is a wheelchair rule that applies even with no law file.
- 2026-12-08 — Choice: T2, `repo-law.md`: "plan-file commits stay covered" survives only for projects without a reuse query; the summary-completeness and evidence-source rules apply only to reuse.
- 2026-12-08 — Choice: T2, `repo-law.md`, `verifier.md`: a focused command the verifier cannot run gives `BLOCKED`.
- 2026-12-08 — Choice: T2, `lead.md` Final-tip gate: "verify" added checks means a fresh verifier, not the lead running them.
- 2026-12-08 — Choice: T2, `lead.md` Final-tip gate: two attempts, then ask: push as is or leave unpublished.
- 2026-12-08 — Choice: T2, `lead.md` restart: first-publication recovery is limited to `full` threads (Quick and Skip keep their rules) and applies there with or without the picker heading.
- 2026-12-08 — Choice: T2, `lead.md` restart: a single-repo remote holding commits the local branch lacks is asked about.
- 2026-12-08 — Choice: T2, `lead.md` partial-set recovery: its question now names unpublished members and closed PRs.
- 2026-12-08 — Choice: T2, `lead.md` partial-set recovery: the pointer to step 8 is limited to `full` restarts, matching step 8's own scope.
- 2026-12-08 — Choice: T2, `lead.md` push-rejection bullet: dropped its "step 8" pointer to partial-set recovery.
- 2026-12-08 — T2 accepted (band: self): 70 protocol checks passed on the corrected branch. Confirmed all three required scenarios in the report and replayed the rules against isolated Git publication states.
- 2026-12-08 — Choice: T3, `review-and-verification.md`: made the reuse behaviour its own question after the verification-levels answer, instead of lengthening that answer.
- 2026-12-08 — Choice: T3, `review-and-verification.md`: included one sentence on restarts (reuse needs the saved results) because it changes the new answer; left out publication recovery after a restart.
- 2026-12-08 — Choice: T3, `review-and-verification.md`: mentioned the multi-repo order and the push-or-leave-unpublished choice there only, without editing `multi-repo.md` or `pull-requests.md` prose.
- 2026-12-08 — T3 accepted (band: self): independently compared 133 pre-existing citations for changed files. 130 resolve to identical text and three cite reworded passages that still support their claims. Checked the new index link and wording.
- 2026-12-08 — Choice: T1, `pick-tests.js`: a non-descendant candidate is an ineligible result, not a command error.
- 2026-12-08 — Choice: T1, `pick-tests.js`: `--reuse` requires `--head` and `--json`, so an empty plain listing can never read as eligible.
- 2026-12-08 — Choice: T1, `pick-tests.js`: only mode `100644` (or absent) qualifies, so an executable Markdown file is refused even if its mode did not change.
- 2026-12-08 — Choice: T1, `pick-tests.js`: all other Markdown under `docs/` (maps, proposals, known issues, other plan notes) counts as prose.
- 2026-12-08 — Choice: T1, `pick-tests.js`: `viewer/app/API.md` and Markdown outside the named areas are ineligible.
- 2026-12-08 — Choice: T1, `test-map.json`: a `reader` flag separates focused readers from the broad whole-suite globs.
- 2026-12-08 — Choice: T1, `test-map.json`: `secret-helper/README.md` names the whole secret-helper suite, which has no smaller map target.
- 2026-12-08 — Choice: T1, `test-map.json`: added `project-lead.test.js` and `pi-guard.test.js` as readers beyond those MAP.md lists.
- 2026-12-08 — T1 accepted (band: self): 37 picker and runner checks passed independently. The new completion template reader from T2 is wired on the integrated branch.
- 2026-12-08 — Choice: T4, `protocol/app/lead.md` dispatcher: "ordinary readiness" points to **Making the pull request mergeable**, whose step 9 already holds the Quick, Skip and Full restart rules.
- 2026-12-08 — Choice: T4, `protocol/app/lead.md` dispatcher: shortened the after-Done sentence to "resumes there" to keep three lines.
- 2026-12-08 — T4 accepted (band: self): 71 protocol tests passed independently. The three-line edit preserves later guide citations and leaves the build-selection paths untouched.
- 2026-12-08 — Choice: T5, `viewer/test/protocol-rules.test.js`: renamed the dispatcher test, since it now covers both entry points.
- 2026-12-08 — T5 accepted (band: self): 71 protocol tests passed independently. Both restart entry points now require the saved active build result for first publication.
- 2026-12-08 — Choice: T6, `protocol/app/lead.md`: worded the check as "committed `status: done` (read PLAN.md from `HEAD`, not the working file)", adding no separate sentence about a working-copy-only `done`.
- 2026-12-08 — Choice: T6, `protocol/app/lead.md`: let the first of the three lines run longer rather than rewrapping the unchanged two.
- 2026-12-08 — T6 accepted (band: self): 71 protocol tests passed on the worker branch. The dispatcher reads the committed PLAN.md status from HEAD.
- 2026-12-08 — Merged main at 0c03a01cf. Reconciled desktop header and verification guide changes with both sets of Source references. No overlap in role handoff behavior.
