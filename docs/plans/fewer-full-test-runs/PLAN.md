---
slug: fewer-full-test-runs
status: planning
created: 2026-11-28
---

# Fewer full test runs during verification

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

### Q3: What should the default verification level be for routine threads?
- **Context:** Today (`viewer/app/settings.js:57-67`), `full` is the implicit default for every project unless changed on the Projects page (where per-project defaults of `full`, `quick`, or `skip` already exist).
- **Options:**
  - A. **Keep `full` as the default:** Projects stay on `full` unless opted into `quick` on the Projects page or per thread.
  - B. **Default projects to `quick`:** Change the global fallback from `full` to `quick`; projects/threads opt into `full`.
  - C. **Full for plans, quick for small fixes:** Planned features stay `full` by default; small fixes (no plan) default to `quick` unless overridden.
- **Recommendation:** A — now that full runs only execute once after verifiers pass and per-project `quick` already exists, keeping `full` as the fallback preserves pre-push safety.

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

## Spec

### 1. Post-verifier full-run gate (sub-lead — planned builds)
- In `protocol/app/sub-lead.md`, during `full` verification in an opted-in project (root `AGENTS.md` has `Test picker and full run`):
  - **Step 3 (verification attempt):** Do NOT start the full run alongside the verifier(s). Start only the verifier(s) with the comparison commit, picker base, and `Full run: by the starter`.
  - **Remediation rounds:** If verifiers find gaps that require remediation (after realism judgment and any lighter-mode deferral), run remediation and start the next verification attempt's verifier(s) without ever having started a full run for the failed attempt.
  - **Step 4 (after verifiers pass):** Once the merged gap list is empty after rare-path judgment (or in a lighter mode, once "Defer them and finish" is chosen on a commit not yet covered), start the full run (`test-support/full-run.sh <log-dir>`) on that verified commit in the foreground (or wait for it before finishing), unless that commit is already covered.
  - **If the full run fails:** Confirm whether each failure is already on main (same test, same error at the comparison commit). Any failure confirmed on main is recorded in `COMPLETION.md` and does not fail the gate. Any remaining failure is treated as a gap (same realism judgment, remediation, and two-attempt budget); the resulting fix commit goes through the verifier first (with the failed command named) and then a new full run once the verifier passes.
  - **On pass:** Paste `summary.txt` (and any failures confirmed on main) into `COMPLETION.md`, commit it (remains covered), post `phase: clean`, and send the build `result`.

### 2. Post-verifier full-run gate (lead — small fixes, after-done fixes, PR repairs)
- In `protocol/app/lead.md`, during `full` verification in an opted-in project:
  - Do NOT start `full-run.sh` alongside the verifier on small fixes, after-done fixes, PR conflict/behind merges, or PR check repairs.
  - Run the verifier first. Only after the verifier passes (including after dropping rare-path gaps) and before pushing, run `full-run.sh` on that exact commit—unless the commit is already covered.
  - If `full-run.sh` fails (with failures not confirmed already on main), treat it as a failed check under the governing budget (small/after-done fix: two attempts then push-as-is/drop question; PR repair: two attempts then `needs` card). Fix locally, commit, re-verify with a verifier (naming the failed command), and run `full-run.sh` again only after the verifier passes.

### 3. Verifier phrasing update
- In `protocol/app/verifier.md`, update the `Picker and full run` note so it accurately reflects that the starter runs the full run on the same commit after verifiers pass (rather than implying it is already running concurrently), while preserving the exact behavior: verifiers run every Spec validation command as written plus individual picked test files, and skip whole suites selected by the picker.

### 4. Default verification level
- *(Pending Q3.)*

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log
