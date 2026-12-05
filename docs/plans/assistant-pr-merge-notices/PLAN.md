---
slug: assistant-pr-merge-notices
status: verifying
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
| 6 | Require observed merge heads for older completions that already have saved heads. | The previous sweep copied the accepted heads without observing the actual merged heads. | review-round-1 |
| 7 | Keep legacy sweep lookups attached to their source records. | An older PR found as a fallback must never be treated as proof that a newer Done merged. | review-round-1 |
| 8 | Use evidence from a replacement Done to report a just-confirmed earlier merge. | A new multi-repo Done can retain the entire earlier PR set and add an open PR before the sweep sees the earlier merge. | review-round-2 |
| 9 | Keep unresolved replaced completions eligible for an assistant update. | Earlier PRs can merge while the replacement gate runs or after a replacement Done is accepted. | review-round-3 |
| 10 | Keep watching earlier PR sets after a newer Done. | Report the earlier merge even when a PR added by the newer Done is still open. | user |

## Spec

### 1. Accept and recognize completion evidence

- Identify the completion by its current Done card ID, or by the import boundary (import time and PR URL) when there is no current Done card. For any old Done with no card ID, identify the saved record by its position in the persisted card list, its recorded time where available and its PR set. Use this identity whether that record is current or a watcher fallback. A snapshot includes that identity and the full PR set with URLs, optional repo aliases and accepted heads. Use each member entry's head. The composite multi-repo head identifies the set for existing consumers and cannot stand in for a member's GitHub head.
- Return the validated PR URL, observed head and state from each successful hub PR gate and record them with the accepted Done in the same serialized write. Keep existing branch/base/head, CI, changed-repo, deadline, replay and authorization checks. Accept only gate evidence from this submission. In particular, replace the URL-only carry-forward in `cards.js` so an old member state cannot be relabeled as evidence for a new Done.
- For current completion effects, all PRs must be observed merged at their expected heads. When a head is known, a missing observed head leaves the check pending, and a different observed head is stored as conflicting evidence for this completion. When the saved completion has no expected head, the matching URL is enough. Partial results do not mark the set merged. The per-PR display can still report raw GitHub state, while `isMerged` uses completion evidence.
- A completion with any saved head needs confirmed GitHub merge evidence for every PR whose head is known. The old sweep's merged card, URL marker and composite-stamped PR states did not observe the merged heads. Keep those records in history and recheck the current completion on upgrade. Once this recheck confirms a match, a historical merged card attributable to that same completion satisfies the system-card effect and suppresses a duplicate assistant merge notice for that historical event. An old URL marker alone suppresses neither a verified merge notice for a different completion nor a missing system card.
- For headless legacy completions, accept historical cards or markers when their URL and the Done/import cutoff tie them to that completion. Legacy multi-repo evidence must cover the full PR set. An undated single URL marker is usable only when the same headless PR has no competing completion in the record. Current scoped evidence takes precedence over historical fallbacks. Never rewrite historical cards. For an old card with no explicit completion identity, attribute it only if the newest eligible Done/import boundary at or before that card matches the PR set. An undated record can count only with a single unambiguous matching boundary.
- Validate through `node --test viewer/test/app-done-gate.test.js viewer/test/multi-repo-projects.test.js viewer/test/app-status.test.js`. Exercise accepted and rejected Done events, replay, one and several PRs, legacy URL-only and import boundaries, matching historical records, reused URLs across distinct completions and conflicting evidence.

### 2. Apply the existing merge sweep to the current completion

- Poll the current completion's full PR set for state and GitHub head. Stop when that snapshot's sweep effects are recorded or when every PR has definitively merged and the complete set of observations proves a conflicting head. Record PR-level effects before treating a conflict as terminal. Retry unavailable or missing required observations. A new Done gets a new check. Separate the sweep's completion identity from the gate verdict and the PR-level marker. Preserve existing eligibility, including archived package members, and GitHub/check-observation handling.
- Preserve both legacy lookups in the watcher. A saved imported PR without a stage and with no newer usable Done owns a headless import snapshot identified by its import time and URL. When no canonical completion exists, retain its legacy system merged card and PR-level effects. An older Done with a usable PR set can still be polled when the current Done has an unusable URL or set. Attach that fallback snapshot to the older Done record using the same identity rule. For either legacy lookup outside the canonical boundary, preserve the system card and PR-level effects when eligible, with head matching for a source with known heads. These fallback results cannot mark the canonical completion merged, resolve its need, unpin its progress or create a current-completion assistant notice. Recheck both the fallback source and the canonical boundary under the lock before saving. A proper Done-stage import is a canonical headless completion and uses the normal notice path.
- Fetch outside the thread lock. Under the lock, reload the thread and check eligibility, completion identity and the full PR set with heads against the snapshot before applying results. Discard stale results for current-completion effects if anything in that snapshot changed, including when a new Done uses the same URL and head. The notice-only path below can still use an exact match for an earlier completion that is now pending. Use the same head-matching result for current completion status, the assistant notice and the system merged card. Save the merged card at most once for this completion, including concurrent sweeps. Resolve only the unanswered auto-merge need for this completion's head. In the auto-merge writer, use the same completion evidence under the thread lock to avoid creating a new attempt or a failure/held need for an already merged completion, including a Check arriving after sweep completion. Preserve all existing auto-merge eligibility and safety checks for unmerged work. Where old records lack a need head, resolve only a need that can be attributed to that same legacy completion rather than a newer attempt.
- Retain raw PR-level bookkeeping separately from completion evidence. When all PRs in the still-current snapshot are reported merged, retain the existing primary URL marker and package callback behavior for a PR-level merge, even if observed heads cannot establish the accepted completion. Mark that PR-level handling separately so a retry or reuse of that already reported primary URL cannot repeat the old callback. For an already-merged Done, let the sweep handle the merged card, auto-merge need and existing package callback only if that completion remains current. Preserve the existing coordinator, dependency, archive, handoff and away-member paths.
- Validate through `node --test viewer/test/app-merged.test.js viewer/test/multi-repo-projects.test.js viewer/test/app-auto-merge.test.js viewer/test/app-packages.test.js`. Check stale same-URL responses, overlapping polls, multi-repo reuse, a terminal mismatched PR head, retry when observations are missing, a Check after the multi-repo merge sweep, later acceptance of the merged head, package callback compatibility and both legacy watcher lookups. Return observed matching heads in the successful partial and standalone multi-repo sweeps and the single-repo need-resolution fixture. Include the earlier matching heads in the stale multi-repo response so the test still exercises completion identity. In the two auto-merge fixtures that use a bare historical merged card to represent a confirmed merge, seed confirmed evidence instead. The late Check makes no attempt. The in-flight attempt still records its outcome without adding a failure need. Assert independently that an all-merged response with missing required heads leaves the completion pending. Also run `node --test viewer/test/app-handoff-restart.test.js viewer/test/app-pr-ci-wait.test.js machine/test/name-guard.test.js`.

### 3. Show the update and preserve newer work

- Reuse the assistant notice derivation in `State.save` and `State.updateThread`. A newly accepted Done emits one work-ready notice unless its validated PR set is already merged, in which case it emits one merge notice instead. An existing completion that first becomes merged emits one merge notice for that completion. Two successive already-merged Done cards each get their own merge notice. An immediate merge notice stays in history if newer work supersedes its Done before the sweep. Sweep side effects and replays do not add another notice.
- When accepting a replacement Done, handle the immediately prior canonical completion in the same serialized write. Skip one already known merged or definitively incompatible. For an unresolved completion with a usable PR set, persist its identity and set as pending for an assistant notice. Reuse the accepted gate observations when they prove a full match for that earlier set or show that any member PR merged at a known different head. Otherwise keep it pending across subsequent Done cards and hub restarts. Keep the existing timestamp and stable-ID ordering for notices.
- In the existing sweep, check pending earlier completions independently of the current completion. Reuse observations from the current sweep or an in-flight poll when they cover the pending PR set with the appropriate heads. Otherwise look up the outstanding set. Under the thread lock, check that the earlier completion identity and set are still pending and that the thread is eligible before applying evidence. A complete matching merge retires the pending record and derives one assistant notice in the same write. Retire a pending set without a notice as soon as any member is confirmed merged at a known different head, even if another member is still open. If a full match from either the replacement gate or a sweep confirms an attributable historical merged card, retire the pending record without a duplicate notice under the historical-card rule in section 1. Retry missing observations. Keep the completed/terminal result distinct from notice history so an observed merge during assistant opt-out does not backfill. Only records queued when replaced qualify for this new path. Do not begin scanning historical Done cards on upgrade.
- This earlier path has only the notice effect. A newer completion's status, pins, merged card, auto-merge need and package callback remain governed by its own evidence. Include the earlier PR references and use the latest thread stage at the save, including Done if the newer work has already reached it.
- Use the existing stable notice IDs with the source thread and completion identity, and the same notice history, visibility, opt-out, authenticated response and public-payload stripping rules. First import is a baseline. If a subsequent sweep observes a new merge for that imported completion, it may emit one notice. Package members can get a thread notice. Archive, handoff, plan metadata, progress and post-check updates alone do not produce merge notices. Continue to link the notice to the source thread. In an earlier-work update include short PR references derived only from that completion’s validated GitHub URLs, such as `owner/repo#42`, as plain text.
- Use short wording such as “Pull request merged” or “Pull requests merged”. If a newer progress entry exists at merge time, identify the merge as earlier work and derive the newer work's stage using the same precedence as thread status, including a running post-verification over a clean progress card and Verified when no newer check is running. Keep that progress pin visible through merge recording and chat pin selection. In thread status, show the newer active stage while retaining the older completion's merge evidence for existing consumers. On the Threads page, an active local package member row also shows that newer canonical stage ahead of the package's prior merged marker. Keep the marker available for package rules and keep away and archive behavior. A new Done closes its work, and retracting newer progress reveals the underlying completion as usual. Update the Assistant, Cards and Pull requests guide answers and their index entries. Refresh the Pull requests source references for the Check and held-need behavior. Update both the canonical progress and merged card rules to describe pin preservation, completion matching and legacy support.
- Validate through `node --test viewer/test/assistant.test.js viewer/test/app-chat.test.js viewer/test/app-status.test.js viewer/test/app-thread-list.test.js viewer/test/app-done-gate.test.js viewer/test/app-merged.test.js viewer/test/protocol-rules.test.js`. Check exactly-once and ordering for ready then merged, first and consecutive already-merged completions, imports, assistant disabled and re-enabled, current package members, both write paths, restart, and newer progress in Verifying and Verified, including a clean progress card with a running post-verification. Cover a replacement Done whose gate proves the complete earlier set merged while a newly added PR remains open. Also cover a gate reading OPEN before an earlier merge, a sweep result arriving after the replacement, and earlier PRs merging after the replacement save and a hub restart. The earlier notice includes its PR references, current completion effects stay pending, and retries add no duplicate. Check that a definitive wrong head retires a pending set even with another PR still open, and that a verified historical merged card suppresses a pending notice. Check that saved notices appear through authenticated assistant chat and internal persisted notice fields stay out of public thread payloads. Run `npm --prefix viewer run test:browser -- app-packages.spec.js` with an active local member row in Verifying and Verified despite a retained package merge marker.

```mermaid
flowchart TD
  A[Lead posts Done] --> B{Have all its pull requests merged at the marked commits?}
  B -- Yes --> F[Show one merge update for that work]
  B -- Still waiting --> C[Show a work-ready update]
  C --> D[Check GitHub again for that set]
  C --> E[If a newer Done arrives, check the evidence for the earlier set]
  E -- Already confirms the earlier merge --> F
  E -- Earlier PRs still pending --> D
  D -- All matching PRs merged --> F
  F --> G[Keep any newer work visible]
```

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| A Done-stage import can lose its watcher fallback when followed by an old malformed Done with a blank URL and no usable newer PR record. | Accepted Done cards now require a valid URL. This needs both an older import and a malformed historical Done to survive in the same record. Canonical imports and normal legacy lookups remain covered. | review-round-2 |
| A usable legacy multi-repo Done hidden by a malformed newer Done needs one complete sweep to record the fallback effects. | This combines malformed pre-upgrade history with different GitHub lookups remaining unavailable on successive sweeps. A complete poll records the source-specific effects. | verification-2 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-05

**Lanes** GPT gpt-6.2-sol (intent), GPT gpt-6.2-sol (mechanics). Cross-family: no.

**Changed since prior round** First round, whole Spec.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | Historical multi-repo records can copy an accepted head without observing what merged. | upheld | Require fresh GitHub evidence for saved heads. Keep historical cards and suppress duplicate effects only for the same attributable merge. |
| Intent | minor | A definitively conflicting merged head would keep polling forever. | upheld | Stop after complete, terminal evidence and PR-level effects. Retry missing observations. |
| Intent | minor | The Cards guide would still say every merge unpins progress. | upheld | Update the Cards guide and index. |
| Mechanics | blocking | Legacy watcher fallbacks lack a source identity. | upheld | Keep both legacy lookups and bind each to its source before saving. Keep fallback effects out of the canonical completion. |
| Mechanics | minor | A historical merged card can be duplicated on upgrade. | upheld | Treat the attributable historical card as satisfying the once-per-completion effect once current merge evidence qualifies. |
| Mechanics | minor | A crash between the member save and coordinator callback can lose the coordinator update. | declined | This is an existing package recovery gap. IDEA.md assigns coordinator rules to the Package completion notices follow-up. Preserve the current callback and avoid introducing a new recovery mechanism here. |
| Mechanics | minor | A running post-verification can outrank a clean progress card. | upheld | Use the canonical stage precedence and test the overlap. |
| Mechanics | minor | The canonical merged card rule also needs the new behavior. | upheld | Update both affected card rules. |
| Mechanics | minor | Targeted validation omitted handoff restart, CI observation and name guard. | upheld | Add the three commands to the sweep validation. |

### Round 2 — 2026-12-05

**Lanes** GPT gpt-6.2-sol (intent), GPT gpt-6.2-sol (mechanics). Cross-family: no.

**Changed since Round 1** Required observed heads for legacy Done records with saved heads, scoped legacy lookup and duplicate suppression, terminal conflicts, current stage wording, guide and protocol updates, targeted validation.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | blocking | Current legacy Done without a card ID has no snapshot identity. | upheld | Apply the persisted position, time and PR set identity rule to all legacy Done records. |
| Mechanics | minor | A late Check can create a held need for a multi-repo completion already merged. | upheld | Have auto-merge use the current completion evidence under the lock. |
| Mechanics | minor | The existing partial manual merge fixture omits heads even for its final success. | upheld | Give its successful response matching heads and check the missing-head case separately. |
| Intent | major | A replacement Done can prove the earlier set merged before the sweep sees it, but no notice would be recorded. | upheld | Use the validated replacement gate results for an earlier notice when the entire earlier set qualifies. |
| Intent | minor | Rare path where a malformed legacy Done hides an otherwise usable import. | accepted-risk | Record the combination in Accepted Risks. |
| Intent | minor | A thread link alone makes an earlier merge hard to identify. | upheld | Include the earlier completion's PR references as plain text. |

### Round 3 — 2026-12-05

**Lanes** GPT gpt-6.2-sol (intent), GPT gpt-6.2-sol (mechanics). Cross-family: no.

**Changed since Round 2** Legacy Done identity without a card ID, late auto-merge Checks, explicit missing-head regression coverage, replacement Done evidence for earlier notices, and short earlier PR references.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | Earlier PRs can merge after a replacement Done while an added PR stays open. | upheld | Persist an unresolved earlier snapshot and keep it eligible for the notice alone. |
| Mechanics | major | An in-flight merge result can be discarded when the replacement Done commits before the sweep save. | upheld | Apply evidence to the pending earlier snapshot for the notice alone, or retry the snapshot in the next sweep. |
| Mechanics | minor | Additional fixtures need observed heads to exercise their intended successful and stale paths. | upheld | Update successful single- and multi-repo fixtures and the stale response. |
| Mechanics | minor | The Pull requests guide also describes the Check and held-need behavior. | upheld | Update both guide answers, their source references and the index. |


### Round 4 — 2026-12-05

**Lanes** GPT gpt-6.2-sol (intent), GPT gpt-6.2-sol (mechanics). Cross-family: no.

**Changed since Round 3** Pending earlier completions survive replacement and restart for notice-only checks. Existing current completion effects retain their boundary. Expanded targeted fixtures and guide coverage. Collin chose to keep watching earlier sets after a newer Done.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | An earlier set is impossible once one member merges at a conflicting head, even if another remains open. | upheld | Retire pending records on the definitive mismatch from either gate or sweep. |
| Intent | minor | An attributable historical merged card can be announced again through the pending path. | upheld | Verify matching heads and retire the historical record without another notice. |
| Mechanics | minor | Replacement gate and later sweep both need the same historical suppression. | upheld | Apply the shared suppression to both evidence sources. |
| Mechanics | minor | Legacy bare merged cards in two auto-merge fixtures no longer represent confirmed evidence. | upheld | Seed confirmed evidence, check the silent late Check and preserve the in-flight outcome. |
| Mechanics | minor | The Threads package row can still put the old package marker ahead of newer verification. | upheld | Prefer the active local member's newer canonical stage in the row and test both verification stages. |



## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | tricky — Accept and persist completion evidence, attribute historical merges and derive assistant updates | Completion helper, status, Done card/gate, assistant notice derivation and corresponding Node tests and public filters | Standard GPT (gpt-6.1-terra) | wc-b614c16d6c5f-worker-4 | Done gate, status and assistant tests | done |
| T2 | tricky — Poll current and earlier completions and preserve PR-level callbacks | Merge sweep module and merged/multi-repo/package Node tests, except auto-merge integration fixtures | Standard GPT (gpt-6.1-terra) | wc-b614c16d6c5f-worker-8 | Sweep, package, handoff, CI and name-guard tests | done |
| T3 | Show newer work in chat and Threads, and document merge behavior | Chat pins, Threads view/row, router and guide/protocol updates, chat/list tests and package browser spec | Standard GPT (gpt-6.1-terra) | wc-b614c16d6c5f-worker-5 | Chat, Threads list, protocol and package browser tests | done |
| T4 | tricky — Use current completion evidence in auto-merge | Auto-merge module and tests, including its integration fixtures in the multi-repo suite after T2 | Standard GPT (gpt-6.1-terra) | wc-b614c16d6c5f-worker-6 | Auto-merge tests | done |
| R1 | tricky — Preserve merged observations and legacy raw callback history | Completion helper, watcher and associated Node fixtures | Standard GPT (gpt-6.1-terra) | wc-b614c16d6c5f-worker-9 | Sweep, status, gate, package and CI tests | done |
| R2 | Preserve merged package search without newer Done progress | Threads row and browser assertions | Standard GPT (gpt-6.1-terra) | wc-b614c16d6c5f-worker-10 | Package, Threads search and list tests | done |
| R3 | tricky — Scope in-flight automatic merge notices to the attempt's completion | Auto-merge writer and Node regression | Standard GPT (gpt-6.1-terra) | wc-b614c16d6c5f-worker-11 | Auto-merge and multi-repo tests | done |
| R4 | Preserve carried remote merge state in Threads rows | Threads row and package browser regression | Standard GPT (gpt-6.1-terra) | wc-b614c16d6c5f-worker-12 | Package and Threads search browser tests | done |
| R5 | Correct existing progress fixture for newer work | Hub progress fixture | Sub-lead integration | — | Focused hub progress test | done |
| R6 | Seed matching merge evidence in the Features browser fixture | Shared Features browser fixture | Light GPT (gpt-6-luna) | wc-b614c16d6c5f-worker-13 | Grouped-status test in Chromium and Firefox | done |
| R7 | Wait for the Windows copy test to observe completed bytes | Windows sync fixture | Light GPT (gpt-6-luna) | wc-b614c16d6c5f-worker-14 | Windows bridge test file | done |

## Log

- Earlier proposal and review history are in `docs/plans/assistant-updates/PLAN.md` at `69d7e41a9`. This plan starts from the confirmed follow-up scope and current source.
- The Package finish notices thread (882f95dd5cf9) also needs completion evidence and newer progress. This plan supplies those while preserving existing package bookkeeping and archived-member polling. Package-wide admission, status and callback recovery remain in the separate follow-up.
- Review is paused at the planning review limit. The open choice is whether to review the revised handling of earlier completions or discuss narrowing that behavior.
- Collin chose Keep watching. The review budget resets with that decision.
- Ready check on 2026-12-05. The lead is live and ready, the machine successfully started reviewer sessions through the hub, and Codex preflight passed. The app rechecks readiness on Start building.
- T1, T3 and T4's initial Kimi sessions each hit the provider's five-hour quota before editing. Requested continuation through the hub, then replaced the unavailable sessions on their existing branches, excluding Kimi for retries.
- 2026-12-05 — Choice: T4, fixtures: Used actual sweep responses with observed heads for late and in-flight Checks, with a separate reused-URL held-need regression.
- 2026-12-05 — T4 accepted (band: self): Re-ran auto-merge and multi-repo tests on the worker tip, 57 passed. The final guard keeps the existing held notice for a partially merged attempt when a newer Done has a different head; the integrated sweep fixtures still require a re-run.
- 2026-12-05 — Choice: T3, Threads: Building and Review have the same precedence as newer Verifying and Verified. Those are the four progress stages canonical status can return after a Done, and archive and away status retain precedence.
- 2026-12-05 — Choice: T3, browser fixture: Used two member rows and isolated row rendering from T1 before integration while asserting the retained merge count.
- 2026-12-05 — Choice: T3, chat fixture: Checked retraction to show the old completion again.
- 2026-12-05 — T3 accepted (band: scout): Re-ran 113 Node and 11 Chromium checks on the worker tip. Screenshot posted. Follow-up integration will exercise the browser rows with persisted matching evidence, update new private field filters, and remap guide source references.
- 2026-12-05 — Choice: T1, persistence: Used identity-keyed evidence and pending snapshots, retained confirmed merge evidence, and omitted unobserved heads from the stored observation.
- 2026-12-05 — Choice: T1, historical attribution: Use persisted card order for equal-time events. Status tests use GitHub fixture URLs.
- 2026-12-05 — Choice: T1, notices: Derive an earlier merge before the replacement Done notice from the same state write.
- 2026-12-05 — T1 accepted (band: self): Re-ran 55 targeted tests after checking exact observation persistence, ambiguous dated and undated history, and head conflicts with other observations missing. Cross-task sweep and multi-repo acceptance remain covered by T2.
- 2026-12-05 — T2 returned a partial build with passing original suites and identified missing scenario coverage. Kept its branch, restarted at High effort with a narrower brief for legacy/source checks, and assigned remaining multi-repo cases to integration.
- 2026-12-05 — Integration uses canonical status for the stage named in assistant updates, a shared list of private completion fields, and real persisted matching evidence in the package browser fixture.
- 2026-12-05 — Choice: T2, sweep: Use saved terminal observations during GitHub outages, require complete URL coverage before refreshing raw multi-repo display state, and attribute legacy needs by persisted card order or a date strictly after import.
- 2026-12-05 — Choice: T2, fixtures: Used a single-member multi-repo fixture for saved-proof display and card shape. Integration added the earlier gate, restart, wrong-head and historical cases, a late multi-repo Check, and primary URL reuse with an open added PR.
- 2026-12-05 — T2 accepted (band: self): Independently reran all 97 sweep and package tests and 28 handoff, CI and name guard tests on the worker tip. After integration all five approved targeted commands passed.
- 2026-12-05 — Integration kept the package's original Merged display for archived members with a retained marker and used the newer canonical stage only for active member rows. The Chromium test checks both cases with persisted completion evidence.
- 2026-12-05 — R2 accepted (band: scout): Scoped the newer package-row stage to an accepted Done boundary. The original package search passed in Chromium and Firefox, all 12 package browser tests passed, and Threads list tests passed. Screenshot posted. No choices outside the brief.
- 2026-12-05 — Choice: R1, observed facts: Retain a known terminal merged head for the same snapshot across unavailable or contradictory observations. Integration limits the new malformed-Done fallback to imports without a stage, keeping the approved Done-stage risk separate.
- 2026-12-05 — R1 accepted (band: self): Independently reran 128 sweep, status, gate and package tests and 28 handoff, CI and name guard tests on the worker tip. The new regressions exercise preserved conflicts, the no-stage import fallback and historical primary callback deduplication.
- 2026-12-05 — R5 accepted: Corrected the old progress fixture to show a genuinely stale pin first and a newer pin after Done. The focused hub test passed.
- 2026-12-05 — Choice: R3, attempt proof: Verify persisted observations and the exact PR set before suppressing a need. New attempts carry the completion identity. The reconciliation test covers identity-bound and legacy attempts, wrong heads, and mismatched sets, including a member alias mismatch added in integration.
- 2026-12-05 — R3 accepted (band: self): Reran both Node files on the worker tip and on the integrated tip with the alias check. All 65 passed.
- 2026-12-05 — R4 accepted (band: scout): The active stage override now checks item ownership. Reran 12 package browser tests and the original package search in Chromium and Firefox. Screenshot posted. No choices outside the brief.
- 2026-12-05 — R6 accepted (band: scout): The headed merged fixture records matching observations through the shared recorder. Reran the original Features grouping test in all four Chromium and Firefox viewport variants. No choices outside the brief.
- 2026-12-05 — R7 accepted (band: scout): The test waits for the expected copied bytes within the existing bound. Reran the Windows bridge file, all 21 passed. No choices outside the brief.
- 2026-12-05 — Attempt 4 passed on `4f2815d4aedc9c715c48eaf9741330a33f93e373`. The full-run summary covered that exact commit and all nine failures matched the comparison commit. The lead receives the build for PR readiness and the requested exact push-head check.
