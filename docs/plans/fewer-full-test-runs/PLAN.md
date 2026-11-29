---
slug: fewer-full-test-runs
status: verifying
created: 2026-11-28
---

# Fewer full test runs during verification

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

*(None.)*

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Skip UI mockups unless Q3 introduces a non-trivial visible UI change. | This feature primarily changes workflow protocol rules; any verification-level default tweak in existing settings is trivial. | defaulted |
| 2 | Start `full-run.sh` only after verifiers pass, everywhere (planned builds, small fixes, after-done fixes, and PR repairs/merges). | Eliminates wasted full runs on failed verification/remediation passes and removes concurrent overlap between verifiers and `full-run.sh` on the same commit with one consistent rule. | user |
| 3 | Keep verifiers running targeted Spec commands and individual picked test files while skipping picked whole suites. | Because `full-run.sh` still runs on the same commit right after verifiers pass (before push), skipping picked whole suites keeps verifiers fast while targeted tests give quick feedback before any full run starts. | defaulted |
| 4 | When `full-run.sh` fails after verifiers pass (not already failing on main), fix the failure, re-verify the fix commit with a verifier (naming the failed full-run command), and then run `full-run.sh` once the verifier passes; counts toward the existing two-attempt budget. | Preserves the two-phase gate and the two-attempt escalation rule without allowing an unverified fix commit to be pushed. | defaulted |
| 5 | PR conflict merges and clean default-branch merges follow the same two-phase gate: verify first (picker base = merged default-branch tip), then run `full-run.sh` only after the verifier passes (unless the commit is already covered). | Keeps all full-verification pushes under one uniform rule. | defaulted |
| 6 | Keep `full` as the default verification level for routine threads; make no changes to app verification-level defaults or settings UI. | With full runs now deferred until after verifiers pass—and per-project `quick` already available on the Projects page—keeping `full` as the fallback preserves pre-push safety without unnecessary code churn. | user |
| 7 | On retry after a full-run failure, the starter names the failing test file(s)—or the failing suite command when the failure cannot be narrowed to a file—in the verifier brief, and `verifier.md` explicitly authorizes running those brief-named retry commands. | Covers both individual test files and suite-level/whole-only failures (e.g. `machine/test/run.sh` hooks-state check) without re-running whole suites when a single test file failed. | review-round-1 |
| 8 | A non-baseline full-run failure is always `must-fix` (never judged a rare path and never deferrable as hardening in a lighter mode), including if a retry verifier reports it still failing; if it survives two fix attempts, it escalates to the user through the existing surviving-gap question. | Prevents a dead-end where no gap is remediated yet the full-run gate can never pass, and preserves IDEA.md's pre-push coverage constraint. | review-round-1 |

## Spec

```mermaid
flowchart TD
  C["Commit ready (build, fix, or PR repair)"] --> V["Run verifier(s) with targeted Spec + picked tests"]
  V -->|"Gaps found"| F["Fix / remediate (no full run started)"]
  F --> V
  V -->|"Passed"| Cov{"Commit already covered?"}
  Cov -->|"Yes"| Done["Mark clean and finish / push"]
  Cov -->|"No"| Full["Start full-run.sh in background and wait"]
  Full -->|"Passed (or main baseline only)"| Done
  Full -->|"No summary (setup/dirty tree)"| FixSetup["Fix setup and re-run (no attempt charged)"]
  FixSetup --> Full
  Full -->|"Non-baseline failure (must-fix)"| Retry["Fix and re-verify with failing files/suite named"]
  Retry --> V
```

### 1. Sub-lead: defer the full run until after verifiers pass (`protocol/app/sub-lead.md`)

In `protocol/app/sub-lead.md`, under **Finishing and verifying** (applies only to `full` verification in an opted-in project whose root `AGENTS.md` has a `Test picker and full run` heading):

1. **Step 3 (starting verifiers):**
   - Remove the instruction to start the full run in the background alongside the verifier(s) (`Start the full run ... on the same commit now, in the background ... stop a full run whose commit a fix replaced, and repeat it on the new commit.`).
   - State explicitly that in an opted-in project, the sub-lead does **not** start the full run while verifiers are running or during intermediate remediation rounds; the full run starts only in step 4 after verifiers pass. The verifier brief still names the **comparison commit**, the **picker base**, and `Full run: by the starter`.
   - Keep `progress` posting unchanged: post `stage: verify`, `pass: N`, `phase: checking` when attempt N's verifier(s) start; `phase: clean` is posted only in step 4 after both verifiers and the full run have passed.

2. **Step 4 (running the full run after verifiers pass):**
   - Once the merged gap list is empty after rare-path judgment, in an opted-in project, if the verified commit is not already covered (covered = a commit with a passing full run, or any descendant `Y` of a covered commit `X` where the picker selects nothing for `X..Y`), start the full-run command named in root `AGENTS.md` on that verified commit now in the background (with logs in a scratch directory outside the repository) and wait for it to finish (as `sub-lead.md` already requires: never end a turn while waiting on background work).
   - **Pass condition:** unchanged — `summary.txt` names that commit and every suite exit is 0, or every failure is confirmed already on main by the verifier's method (same test, same error at the comparison commit).
   - **Setup exit (no `summary.txt`):** if the full-run runner exits before writing `summary.txt` (for example, a dirty tracked checkout or runner setup error), fix the setup issue and re-run the full run on that commit without charging a fix attempt.
   - **On pass:** paste `summary.txt` (and any failures confirmed on main) into `COMPLETION.md`, commit it (that PLAN.md/COMPLETION.md-only commit stays covered), post `phase: clean`, and send the build `result` (`task: build`, `outcome: done`, `report: COMPLETION.md`, `commit: <verified commit>`).
   - **On failure** (any failure not confirmed already on main): a non-baseline full-run failure is always `must-fix` — it is **never** judged a rare path and **never** deferrable as hardening in a lighter mode (including if a retry verifier reports it still failing). It enters step 5 remediation for the current verification attempt, recording the failed commit and the failing test file(s) (or failing suite command when the failure cannot be narrowed to a file) in `REMEDIATION-N.md` so a restarted sub-lead recovers them, and counts toward the existing two-attempt budget (if it survives two fix attempts, escalate to the user via step 6's surviving-gap `question` card; if the user chooses to ship a surviving gap as it is, no full run is required and `lead.md` omits `done.verified` and notes that the full test suite was not run). After remediation commits a fix, the next attempt starts in step 3 with verifier(s) first, naming those failing test file(s) or suite command in the brief so the verifier re-runs them, with picker base = the commit whose full run failed. Step 4 runs the full run again only after those verifier(s) pass.

3. **Step 4a (lighter modes — "Defer them and finish") & Step 1 / 1a (restart):**
   - In step 4a, when "Defer them and finish" is chosen, record the target commit in the Log line: `Deferred and finished at the user's choice (<commit>)`. In an opted-in project, if that commit is not yet covered, run the full run on it before sending the build `result`; any non-baseline failure is `must-fix` and triggers remediation as in step 4.
   - On **any** restart while `status: verifying` (both `thorough` in step 1 and lighter modes in step 1a), recover any pending full-run failure's failed commit and retry commands from `REMEDIATION-N.md` (including across later remediation files if a retry verifier also failed) so the replacement sub-lead keeps the required picker base and retry commands in its verifier brief.
   - In step 1a (lighter-mode restart), `Deferred and finished at the user's choice (<commit>)` (or legacy forms without a hash, anchored to the commit that added that Log line) short-circuits to finishing (running the full run if not yet covered) **only** when `HEAD` is that target commit or a `docs/plans/`-only descendant of it (no code commits since `<commit>`). If remediation has already committed code past `<commit>`, leave `verifying` in place and start a fresh verification attempt on `HEAD` (verifiers first, then full run once they pass).

### 2. Lead: defer the full run until after verifiers pass (`protocol/app/lead.md`)

In `protocol/app/lead.md` (applies only to `full` verification in a project whose root `AGENTS.md` has a `Test picker and full run` heading):

1. **Picker and full run (lines 120–141):**
   - Replace `"started in the background alongside the verifier; stop a full run whose commit a fix replaced"` with: run the full run on the exact commit **only after the verifier passes** (including after dropping rare-path gaps) and before pushing, unless the commit is already covered. Never start a full run alongside a verifier or during an unverified intermediate fix. If the full-run runner exits before writing `summary.txt` (setup error or dirty tracked tree), resolve the setup issue and re-run without charging a fix attempt.
   - Keep the pass condition (`summary.txt` names that commit with all exit 0, or every failure confirmed already on main and written to `baseline.txt` beside `summary.txt` and repeated in `done.note`), the **Covered** definition, and the verifier brief fields (comparison commit, picker base, `Full run: by the starter`).
   - Clarify retry after a full-run failure: a non-baseline full-run failure is never dropped as a rare path (including if a retry verifier reports it still failing) and counts as a failed check under the governing rule (small/after-done fix: two attempts then push-as-is/drop question; PR repair in step 7: two attempts then `needs` card). When the user chooses to push a surviving gap as it is, no full run is required and `done.note` notes that the fix failed its check and the full test suite was not run. When retrying after a full-run failure, fix locally, commit, re-verify with a verifier first (picker base = the commit whose full run failed, naming the failing test file(s) or the failing suite command when the failure cannot be narrowed to a file), and run the full run again only after the verifier passes.

2. **Step 1 (small fix, lines 201–206):**
   - Update `(in a project with a Test picker and full run heading, add the bases and start the full run as above)` so the verifier brief includes the bases and `Full run: by the starter`, and the full run starts only **after** the verifier passes (unless the commit is already covered or the user chose to push it as it is).
   - Post `phase: clean` only once both the verifier and (when required) the full run have passed.

3. **Step 9 (after-done fix, lines 579–594):**
   - Remove `; start the full run alongside it` from verifier launch; state that the full run runs only after the verifier passes (unless covered or pushed as it is). Keep the same post-verifier full-run rule when merging extra commits from `origin/wc/<thread-id>`.

4. **Making the pull request mergeable — step 6 (head changed while open) and step 7 (repair / conflict or behind merge):**
   - **Step 6 (lines 775–781, also used by rejected-push recovery):** Keep step 6's existing budget exemption and immediate escalation: after merging non-fast-forward commits from `origin/wc/<thread-id>`, verify first (picker base = this branch's last pushed commit) and run the full run only after the verifier passes (unless covered). This still does not count toward step 7's repair budget; if **either the verifier or the post-verifier full run** fails, post the `needs` card in 8 without auto-retrying.
   - **Step 7 (lines 787–795):** Remove `and, with that heading, start the full run alongside it unless the commit is covered` from verifier launch; state that the verifier runs first, and only after the verifier passes does the lead run the full run on that commit (unless covered) before pushing. On a full-run failure, count one failed attempt, fix locally, re-verify with a verifier (naming the failing test file(s) or failing suite command when not narrowable to a file), and run the full run again once the verifier passes.

### 3. Verifier: align full-run wording and authorize brief-named retry commands (`protocol/app/verifier.md`)

In `protocol/app/verifier.md`, under **How to check → Picker and full run** and **Comparing a failure with main** (lines 44–66):
- Explicitly allow running any failing test file(s) or suite command the starter's brief explicitly names from a prior failed check, in addition to every Spec validation command as written and individual test files the picker prints.
- Still forbid running the full-run command itself or any whole suite selected only by the picker (not named by a Spec command or a retry brief).
- Update the explanation for skipping picked whole suites from `"because the starter's full run covers it on the same commit"` to `"because the starter runs the full run on the same commit after verifiers pass"`, so verifiers do not assume a full run is already executing concurrently. (Note: sequencing verifiers before the full run is how IDEA.md's goal of eliminating concurrent overlap on the same commit is achieved while keeping targeted verifier checks fast.)
- In **Comparing a failure with main** (line 58), align the unit wording with D7: `"When a failure cannot be narrowed to a file (such as a whole-only suite or a suite-level check), the suite command is the unit"`.

### 4. Protocol rules test (`viewer/test/protocol-rules.test.js`)

Add a test in `viewer/test/protocol-rules.test.js` verifying the post-verifier full-run contract across `lead.md`, `sub-lead.md`, and `verifier.md`:
- `lead.md` does not contain `alongside the verifier` or `start the full run alongside it`.
- `sub-lead.md` does not contain `same commit now, in the background` (step 3 does not launch the full run while verifiers run, and step 4 runs the full run after verifiers pass).
- `lead.md`, `sub-lead.md`, and `verifier.md` each state that the full run runs after verifiers pass, and `verifier.md` authorizes running brief-named failing test files or suite commands from a prior failed check.

### 5. Non-goals and boundaries

- Do **not** modify `viewer/app/settings.js`, `viewer/app/state.js`, `viewer/pages/`, or any verification-level default/UI code (`full` stays the implicit project default).
- Do **not** modify `test-support/full-run.sh`, `test-support/pick-tests.js`, or `test-support/test-map.json`.
- Do **not** change `quick` or `skip` verification behavior, or `protocol/app/repo-law.md` / `AGENTS.md` / `CONTRIBUTING.md`.
- Preserve all existing assertions in `viewer/test/protocol-rules.test.js` (including direct pointer fallbacks, `Quick verification` / `Verification skipped` phrases, and `full-run scope is consistent with repo law`).

### Validation commands

- `node --test viewer/test/protocol-rules.test.js`
- Protocol stage-handoff walkthrough (per `CONTRIBUTING.md`): read the edited sections of `protocol/app/sub-lead.md`, `protocol/app/lead.md`, and `protocol/app/verifier.md` together and verify end-to-end consistency across: (a) sub-lead step 3 verifier brief → verifier execution (including retry-named failing files/suite commands) → step 4 post-pass full run → `COMPLETION.md` + build `result` → lead push & `done.verified`; (b) lighter-mode "Defer them and finish" + step 1/1a restart; (c) lead small-fix, after-done, step 6 merge, and step 7 repair flows.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| If a sub-lead dies mid-full-run in `full` mode, restart re-runs verifiers before the full run instead of skipping straight to step 4 | Adding a new Log marker for normal `full`-mode verifier completion adds restart-state complexity for an uncommon crash window; re-running targeted verifiers on restart is safe and matches existing `sub-lead.md:35-39` | review-round-2 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-11-29

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round N-1:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Spec 1.2/2.1 tell starter to name failing full-run command for verifier to re-run, contradicting Spec 3 / `verifier.md:50-53` ban on unpicked whole suites | upheld | Spec 1.2, 2.1, 2.4, and 3 updated: starter names failing test file(s) or whole-only suite command, and `verifier.md` explicitly authorizes running brief-named retry commands (D7) |
| intent | major | Spec 1.2 sends non-baseline full-run failures through lighter-mode deferral, allowing deferral without a passing full run or causing an infinite loop on "Defer them and finish" | upheld | Spec 1.2 & 2.1 updated: non-baseline full-run failures are always `must-fix` (never rare or deferrable) and escalate via surviving-gap question after two attempts (D8) |
| intent | minor | Spec does not explicitly state that IDEA.md's non-overlap goal is met by sequencing verifiers before the full run rather than skipping targeted tests | upheld | Added explicit note in Spec 3 so implementers and verifiers see how sequencing satisfies IDEA.md |
| mechanics | blocking | Full-run retry brief names failed command while `verifier.md:44-60` forbids unpicked whole-only suites like `bash machine/test/run.sh` | upheld | Fixed with intent #1: defined retry unit (failing test files or whole-only suite command) and authorized it in `verifier.md` (D7) |
| mechanics | blocking | Non-baseline full-run failure could be judged rare or deferred, leaving no gaps to remediate and no passing full run | upheld | Fixed with intent #2: non-baseline full-run failures are always `must-fix` (never rare or deferrable), escalating via surviving-gap question after two attempts (D8) |
| mechanics | major | After "Defer them and finish", if post-pass full run fails and triggers remediation, restart step 1a could still short-circuit on the finish marker and skip re-verifying the fix | upheld | Spec 1.3 updated: record `(<commit>)` in the Log line; step 1a short-circuits only if `HEAD` is that commit or a `docs/plans/`-only descendant |
| mechanics | major | Step 6 (PR branch merge / rejected-push recovery) exempts failures from step 7's repair budget, creating two conflicting rules for a post-verifier full-run failure reached through step 6 | upheld | Spec 2.4 updated: step 6 keeps its budget exemption and sends either a verifier failure or a post-verifier full-run failure directly to the `needs` card in 8 |
| mechanics | minor | Spec 4 negative assertions missed `sub-lead.md:282` phrase `"same commit now, in the background"` | upheld | Spec 4 updated to assert absence of `"same commit now, in the background"` in `sub-lead.md` and check step 3/4 placement |
| mechanics | minor | Validation section listed only the Node test and omitted `CONTRIBUTING.md:94-97` protocol stage-handoff review | upheld | Added concrete stage-handoff walkthrough item to Spec Validation commands |

### Round 2 — 2026-11-29

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 1:**
- Spec 1.2, 2.1, 2.4, 3: Defined retry test unit after a full-run failure (failing test file(s), or whole-only suite command when the suite cannot be narrowed to files) and explicitly authorized `verifier.md` to run brief-named retry commands (D7).
- Spec 1.2, 2.1: Classified non-baseline full-run failures as always `must-fix` (never rare-path Accepted Risk, never deferrable hardening), escalating via the surviving-gap question after two attempts (D8).
- Spec 1.3: Scoped `Deferred and finished at the user's choice (<commit>)` to the recorded commit (or `docs/plans/`-only descendants) so restart step 1a does not skip re-verifying remediation commits.
- Spec 2.4: Clarified `lead.md` step 6 (head changed while open / rejected-push recovery) so a post-verifier full-run failure follows step 6's existing rule (no repair budget, direct `needs` card in 8).
- Spec 3: Noted that sequencing verifiers before the full run satisfies IDEA.md's non-overlap goal.
- Spec 4 & Validation: Added `sub-lead.md` `"same commit now, in the background"` negative assertion and `CONTRIBUTING.md` protocol stage-handoff walkthrough.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Spec 1.2 says run full-run "in the foreground", which times out on long runs or `flock` queueing | upheld | Spec 1.2 updated: start full-run in the background after verifiers pass and wait for it to finish (matching `sub-lead.md` and `AGENTS.md:82`) |
| intent | minor | Restarting sub-lead mid-full-run in `full` mode re-runs verifiers because no verifier-passed marker is logged | accepted-risk | Recorded in Accepted Risks: re-running targeted verifiers on an uncommon mid-full-run crash is safe and avoids adding a new Log state marker |
| mechanics | blocking | Retry rule only allowed whole-only suites when not narrowable, leaving no valid command for suite-level failures in runners that also support files (e.g. `machine/test/run.sh` hooks check) | upheld | Spec 1.2, 2.1, 2.4, 3 & D7 simplified: name failing test file(s), or the failing suite command whenever the failure cannot be narrowed to a file |
| mechanics | blocking | Retry verifier rediscovering a prior non-baseline full-run failure could be dropped as rare or deferred under existing triage | upheld | Spec 1.2, 2.1 & D8 updated: a prior non-baseline full-run failure keeps `must-fix` status even if a retry verifier reports it still failing |
| mechanics | major | Restart after remediation commit could lose failed commit and retry commands needed for picker base and verifier brief | upheld | Spec 1.2 & 1.3 updated: record failed commit and retry commands in `REMEDIATION-N.md`, and recover them on step 1a/verifying restart |
| mechanics | major | Legacy `Deferred and finished at the user's choice` marker without hash had no specified target commit | upheld | Spec 1.3 updated: anchor legacy forms without a hash to the commit that added that Log line |

### Round 3 — 2026-11-29

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 2:**
- Spec 1.2: Changed full-run launch from "in the foreground" back to starting in the background after verifiers pass and waiting for it to finish (avoiding shell timeouts under `flock`).
- Spec 1.2, 2.1, 2.4, 3 & D7: Simplified retry command rule to "failing test file(s), or the failing suite command when the failure cannot be narrowed to a file" (covering suite-level checks in file-capable runners too).
- Spec 1.2, 2.1 & D8: Stated explicitly that a prior non-baseline full-run failure keeps `must-fix` status if a retry verifier reports it still failing.
- Spec 1.2 & 1.3: Recorded failed commit and retry commands in `REMEDIATION-N.md` for restart recovery, and anchored legacy finish markers without a hash to the commit that added the Log line.
- Accepted Risks: Added `review-round-2` entry for mid-full-run sub-lead restart re-running targeted verifiers.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Push-as-is after two failed verifier attempts skips the full run, and `done.note` should explicitly mention that the full test suite was not run | upheld | Spec 1.2 & 2.1 updated: note in `done.note` that the full test suite was not run when pushing a surviving gap as it is |
| mechanics | major | Spec 1.3 put `REMEDIATION-N.md` retry-metadata recovery under lighter-mode step 1a rather than every `status: verifying` restart | downgraded | Minor: worst outcome on an uncommon restart is one redundant full-run retry, not lost work, and Spec 1.2 already stated restart recovery; fixed by moving the recovery rule to general `status: verifying` restart in Spec 1.3 |
| mechanics | major | `verifier.md:58` baseline comparison still said "suite that only runs whole" instead of matching D7's "cannot be narrowed to a file" | downgraded | Minor: pre-existing wording in `verifier.md:58` not regressed by this plan; fixed with a one-phrase alignment in Spec 3 |
| mechanics | major | Spec did not explicitly state how to recover if `full-run.sh` exits before writing `summary.txt` (e.g. dirty tracked tree) | downgraded | Minor: pre-existing `full-run.sh` behavior not worsened by deferring the run; fixed with one sentence in Spec 1.2 & 2.1 treating a no-summary exit as a setup block (fix and re-run without charging an attempt) |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Defer full run until after verifiers pass in sub-lead protocol (Spec §1) | `protocol/app/sub-lead.md` | standard / gpt-6.1-terra | `wc-47bfd97de4e4-worker` | `node --test viewer/test/protocol-rules.test.js` | done |
| T2 | Defer full run until after verifiers pass in lead protocol (Spec §2) | `protocol/app/lead.md` | standard / gpt-6.1-terra | `wc-47bfd97de4e4-worker-2` | `node --test viewer/test/protocol-rules.test.js` | done |
| T3 | Align verifier full-run wording and authorize brief-named retry commands (Spec §3) | `protocol/app/verifier.md` | standard / gpt-6.1-terra | `wc-47bfd97de4e4-worker-3` | `node --test viewer/test/protocol-rules.test.js` | done |
| T4 | Add post-verifier full-run contract test (Spec §4, after T1–T3 merge) | `viewer/test/protocol-rules.test.js` | standard / gpt-6.1-terra | `wc-47bfd97de4e4-worker-4` | `node --test viewer/test/protocol-rules.test.js` | done |

## Log

- 2026-11-29: Ready check passed — `wc.js session list` answered with hub and machine service reachable (`review_families: "both"`, `verification: "full"`, `project_tools.problems: []`); `codex/preflight.sh` passed (`token fresh, 239h remaining`).
- 2026-11-29 — T3 accepted (band: scout): updated `protocol/app/verifier.md` per Spec §3; validation passed (50/50 tests); no undocumented choices.
- 2026-11-29 — Choice: T1, `protocol/app/sub-lead.md`: The deferral marker names the current commit before the Log commit, avoiding a self-referential commit hash.
- 2026-11-29 — T1 accepted (band: scout): updated `protocol/app/sub-lead.md` per Spec §1; validation passed (50/50 tests).
- 2026-11-29 — T2 accepted (band: scout): updated `protocol/app/lead.md` per Spec §2; validation passed (50/50 tests); no undocumented choices.
- 2026-11-29 — T4 accepted (band: scout): added post-verifier full-run contract test in `viewer/test/protocol-rules.test.js` per Spec §4; validation passed (51/51 tests); no undocumented choices.
