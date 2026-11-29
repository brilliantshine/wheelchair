---
slug: fewer-full-test-runs
status: ready-for-review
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

## Spec

### 1. Sub-lead: defer the full run until after verifiers pass (`protocol/app/sub-lead.md`)

In `protocol/app/sub-lead.md`, under **Finishing and verifying** (applies only to `full` verification in an opted-in project whose root `AGENTS.md` has a `Test picker and full run` heading):

1. **Step 3 (starting verifiers):**
   - Remove the instruction to start the full run in the background alongside the verifier(s) (`Start the full run ... on the same commit now, in the background ... stop a full run whose commit a fix replaced, and repeat it on the new commit.`).
   - State explicitly that in an opted-in project, the sub-lead does **not** start the full run while verifiers are running or during intermediate remediation rounds. The verifier brief still names the **comparison commit**, the **picker base**, and `Full run: by the starter`.
   - Keep `progress` posting unchanged: post `stage: verify`, `pass: N`, `phase: checking` when attempt N's verifier(s) start; `phase: clean` is posted only in step 4 after both verifiers and the full run have passed.

2. **Step 4 (running the full run after verifiers pass):**
   - Once the merged gap list is empty after rare-path judgment, in an opted-in project, if the verified commit is not already covered (covered = a commit with a passing full run, or any descendant `Y` of a covered commit `X` where the picker selects nothing for `X..Y`), run the full-run command named in root `AGENTS.md` on that verified commit now (with logs in a scratch directory outside the repository) and wait for it to finish.
   - **Pass condition:** unchanged — `summary.txt` names that commit and every suite exit is 0, or every failure is confirmed already on main by the verifier's method (same test, same error at the comparison commit).
   - **On pass:** paste `summary.txt` (and any failures confirmed on main) into `COMPLETION.md`, commit it (that PLAN.md/COMPLETION.md-only commit stays covered), post `phase: clean`, and send the build `result` (`task: build`, `outcome: done`, `report: COMPLETION.md`, `commit: <verified commit>`).
   - **On failure** (any failure not confirmed already on main): treat it as a gap of the current verification attempt (same realism judgment, lighter-mode deferral rules, remediation, and two-attempt budget). After remediation commits a fix, the next attempt starts in step 3 with verifier(s) first (picker base = the commit whose full run failed, with the failing full-run command(s) named in the brief so the verifier re-runs them), and step 4 runs the full run again only after those verifier(s) pass.

3. **Step 4a (lighter modes — "Defer them and finish") & Step 1a (restart):**
   - Keep the existing rule in step 4a and step 1a: if "Defer them and finish" is chosen on a commit in an opted-in project that has not yet passed the full run (and is not covered), run the full run on that commit before sending the build `result`, and treat any non-baseline failure as in step 4.

### 2. Lead: defer the full run until after verifiers pass (`protocol/app/lead.md`)

In `protocol/app/lead.md` (applies only to `full` verification in a project whose root `AGENTS.md` has a `Test picker and full run` heading):

1. **Picker and full run (lines 120–141):**
   - Replace `"started in the background alongside the verifier; stop a full run whose commit a fix replaced"` with: run the full run on the exact commit **only after the verifier passes** (including after dropping rare-path gaps) and before pushing, unless the commit is already covered. Never start a full run alongside a verifier or during an unverified intermediate fix.
   - Keep the pass condition (`summary.txt` names that commit with all exit 0, or every failure confirmed already on main and written to `baseline.txt` beside `summary.txt` and repeated in `done.note`), the **Covered** definition, and the verifier brief fields (comparison commit, picker base, `Full run: by the starter`).
   - Clarify retry after a full-run failure: a failed full run counts as a failed check under the governing rule (small/after-done fix: two attempts then push-as-is/drop question; PR repair: two attempts then `needs` card). When retrying after a full-run failure, fix locally, commit, re-verify with a verifier first (picker base = the commit whose full run failed, naming the failing command(s)), and run the full run again only after the verifier passes.

2. **Step 1 (small fix, lines 201–206):**
   - Update `(in a project with a Test picker and full run heading, add the bases and start the full run as above)` so the verifier brief includes the bases and `Full run: by the starter`, and the full run starts only **after** the verifier passes (unless the commit is already covered or the user chose to push it as it is).
   - Post `phase: clean` only once both the verifier and (when required) the full run have passed.

3. **Step 9 (after-done fix, lines 579–594):**
   - Remove `; start the full run alongside it` from verifier launch; state that the full run runs only after the verifier passes (unless covered or pushed as it is). Keep the same post-verifier full-run rule when merging extra commits from `origin/wc/<thread-id>`.

4. **Making the pull request mergeable, step 7 (repair / conflict or behind merge, lines 787–795):**
   - Remove `and, with that heading, start the full run alongside it unless the commit is covered` from verifier launch; state that the verifier runs first, and only after the verifier passes does the lead run the full run on that commit (unless covered) before pushing. On a full-run failure, count one failed attempt, fix locally, re-verify with a verifier (naming the failing command(s)), and run the full run again once the verifier passes.

### 3. Verifier: align full-run wording (`protocol/app/verifier.md`)

In `protocol/app/verifier.md`, under **How to check → Picker and full run** (lines 44–54):
- Keep the exact verifier test-execution behavior unchanged: run every Spec validation command as written plus individual test files the picker prints; never run the full-run command or a whole suite selected by the picker.
- Update the explanation for skipping picked whole suites from `"because the starter's full run covers it on the same commit"` to `"because the starter runs the full run on the same commit after verifiers pass"`, so verifiers do not assume a full run is already executing concurrently.

### 4. Protocol rules test (`viewer/test/protocol-rules.test.js`)

Add a test in `viewer/test/protocol-rules.test.js` verifying the post-verifier full-run contract across `lead.md`, `sub-lead.md`, and `verifier.md`:
- `lead.md` and `sub-lead.md` do not instruct starting the full run alongside verifiers (no `alongside the verifier` or `start the full run alongside it`).
- `lead.md`, `sub-lead.md`, and `verifier.md` agree that the full run starts only after verifiers pass (matching the key phrasing in each file).

### 5. Non-goals and boundaries

- Do **not** modify `viewer/app/settings.js`, `viewer/app/state.js`, `viewer/pages/`, or any verification-level default/UI code (`full` stays the implicit project default).
- Do **not** modify `test-support/full-run.sh`, `test-support/pick-tests.js`, or `test-support/test-map.json`.
- Do **not** change `quick` or `skip` verification behavior, or `protocol/app/repo-law.md` / `AGENTS.md` / `CONTRIBUTING.md`.
- Preserve all existing assertions in `viewer/test/protocol-rules.test.js` (including direct pointer fallbacks, `Quick verification` / `Verification skipped` phrases, and `full-run scope is consistent with repo law`).

### Validation commands

- `node --test viewer/test/protocol-rules.test.js`

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-11-29

**Lanes:** *(pending)*

**Changed since Round N-1:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log
