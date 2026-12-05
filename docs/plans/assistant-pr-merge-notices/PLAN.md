---
slug: assistant-pr-merge-notices
status: ready-for-review
created: 2026-12-05
---

# Pull request merge updates from the personal assistant

**Idea** [IDEA.md](IDEA.md)

## Open Questions

None.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Use Thorough planning. | Review the normal merge path, reopened work and compatibility together. | user |
| 2 | Cover merge updates for each thread's completion. | The separate package follow-up owns package-wide announcements and coordinator rules. | user |

| 3 | Use one merge identity per accepted completion. | A PR link can outlive a Done card, and the same primary PR can be reused with a different set of member PRs. | defaulted |
| 4 | Show only the merge update when GitHub confirms all PRs are merged at Done. | The work has already landed, so a second update that it is ready would be redundant. | defaulted |
| 5 | Preserve PR-level bookkeeping used by packages. | Thread completion evidence can be stricter without changing coordinator rules. | defaulted |

## Spec

### 1. Accept and recognize completion evidence

- Identify the completion by its current Done card ID, or by the import boundary (import time and PR URL) when there is no current Done card. A snapshot includes that identity and the full PR set with URLs, optional repo aliases and accepted heads. Use each member entry's head. The composite multi-repo head identifies the set for existing consumers and cannot stand in for a member's GitHub head.
- Return the validated PR URL, observed head and state from each successful hub PR gate and record them with the accepted Done in the same serialized write. Keep existing branch/base/head, CI, changed-repo, deadline, replay and authorization checks. Accept only gate evidence from this submission. In particular, replace the URL-only carry-forward in `cards.js` so an old member state cannot be relabeled as evidence for a new Done.
- For current completion effects, all PRs must be observed merged at their expected heads. When a head is known, a missing observed head leaves the check pending, and a different observed head is stored as conflicting evidence for this completion. When the saved completion has no expected head, the matching URL is enough. Partial results do not mark the set merged. The per-PR display can still report raw GitHub state, while `isMerged` uses completion evidence.
- Read pre-change merged cards and markers for older saved completions. Scope card and dated marker fallbacks by the Done/import cutoff and URLs. A legacy multi-repo merged card with its full PR set, or legacy per-PR states with a matching composite head, can establish the full set. A primary URL alone cannot establish the full set for a reopened multi-repo completion. A legacy undated single URL marker is usable for a headless boundary when it is unambiguous, including older records with no timestamps. Never attribute a marker created for an earlier completion or newer URL-only bookkeeping to a different completion. When current scoped evidence exists, including an explicit mismatch, it governs over legacy fallbacks. Do not rewrite historical cards or synthesize notices from fallback evidence already present before the save.
- Validate through `node --test viewer/test/app-done-gate.test.js viewer/test/multi-repo-projects.test.js viewer/test/app-status.test.js`. Exercise accepted and rejected Done events, replay, one and several PRs, legacy URL-only and import boundaries, matching historical records, reused URLs across distinct completions and conflicting evidence.

### 2. Apply the existing merge sweep to the current completion

- Poll the current completion's full PR set for state and GitHub head until the completion's sweep effects have been recorded. Separate the sweep's completion identity from both the gate's merge verdict and the PR-level marker. A reused primary URL cannot skip a new completion, even if the first sweep already reported that URL. Preserve the existing eligibility boundaries and GitHub/check-observation handling, including headless imported or legacy PRs eligible today.
- Fetch outside the thread lock. Under the lock, reload the thread and check eligibility, completion identity and the full PR set with heads against the snapshot before applying results. Discard stale results if anything in that snapshot changed, including when a new Done uses the same URL and head. Use the same head-matching result for current completion status, the assistant notice and the system merged card. Save the merged card at most once for this completion, including concurrent sweeps. Resolve only the unanswered auto-merge need for this completion's head. Where old records lack a need head, resolve only a need that can be attributed to that same legacy completion rather than a newer attempt.
- Retain raw PR-level bookkeeping separately from completion evidence. When all PRs in the still-current snapshot are reported merged, retain the existing primary URL marker and package callback behavior for a PR-level merge, even if observed heads cannot establish the accepted completion. Mark that PR-level handling separately so a retry or reuse of that already reported primary URL cannot repeat the old callback. For an already-merged Done, let the sweep handle the merged card, auto-merge need and existing package callback only if that completion remains current. Preserve the existing coordinator, dependency, archive, handoff and away-member paths.
- Validate through `node --test viewer/test/app-merged.test.js viewer/test/multi-repo-projects.test.js viewer/test/app-auto-merge.test.js viewer/test/app-packages.test.js`. Check stale same-URL responses, overlapping polls, multi-repo reuse, a mismatched PR head, later acceptance of the merged head and package callback compatibility.

### 3. Show the update and preserve newer work

- Reuse the assistant notice derivation in `State.save` and `State.updateThread`. A newly accepted Done emits one work-ready notice unless its validated PR set is already merged, in which case it emits one merge notice instead. An existing completion that first becomes merged emits one merge notice for that completion. Two successive already-merged Done cards each get their own merge notice. An immediate merge notice stays in history if newer work supersedes its Done before the sweep. Sweep side effects and replays do not add another notice.
- Use the existing stable notice IDs with the source thread and completion identity, and the same notice history, visibility, opt-out, authenticated response and public-payload stripping rules. First import is a baseline. If a subsequent sweep observes a new merge for that imported completion, it may emit one notice. Package members can get a thread notice. Archive, handoff, plan metadata, progress and post-check updates alone do not produce merge notices. Continue to link the notice to the source thread.
- Use short wording such as “Pull request merged” or “Pull requests merged”. If a newer progress entry exists at merge time, identify the merge as earlier work and include the newer work's actual stage, including Verified. Keep that progress pin visible through merge recording and chat pin selection. In thread status, show the newer active stage while retaining the older completion's merge evidence for existing consumers. A new Done closes its work, and retracting newer progress reveals the underlying completion as usual. Update the assistant guide answer and index plus the progress card rule to describe the resulting behavior.
- Validate through `node --test viewer/test/assistant.test.js viewer/test/app-chat.test.js viewer/test/app-status.test.js viewer/test/app-thread-list.test.js viewer/test/app-done-gate.test.js viewer/test/app-merged.test.js viewer/test/protocol-rules.test.js`. Check exactly-once and ordering for ready then merged, first and consecutive already-merged completions, imports, assistant disabled and re-enabled, current package members, both write paths, restart, and newer progress in Verifying and Verified. Check that saved notices appear through authenticated assistant chat and internal persisted notice fields stay out of public thread payloads.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-05

**Lanes** GPT gpt-6.2-sol (intent), GPT gpt-6.2-sol (mechanics). Cross-family: no.

**Changed since prior round** First round, whole Spec.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- Earlier proposal and review history are in `docs/plans/assistant-updates/PLAN.md` at `69d7e41a9`. This plan starts from the confirmed follow-up scope and current source.
