---
slug: multi-project-sidebar
status: ready-for-review
created: 2027-01-01
---

# Navigation across active projects

**Idea:** `IDEA.md`

## Open Questions

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Confirm the multi-project sidebar idea and plan it in Thorough mode. | Review how the sidebar changes work together before building. | user |

| D2 | Approve the grouped sidebar mockups with a fixed project index and compact package rows. | Keep both projects reachable as the thread list scrolls. | user |

| D3 | Default to alphabetical project order, with the existing sort applied within projects. | Both projects stay in a predictable place during activity updates. | defaulted |
| D4 | Keep active work visible and put waiting and completed package items behind a disclosure. | The active threads stay easy to scan and all package items remain reachable. | defaulted |

Question `93fc2344-0952-42f7-8aec-de9c722068cb`, approval group `ga-7076cc2d-8132-461d-9f24-11fe64aedf33`. The approved screens are recorded in order.

| Card | File | Screen | Size |
|---|---|---|---|
| 687c8e66-ad19-4464-8d23-9ee3fe690305 | `docs/plans/multi-project-sidebar/artifacts/mockup-desktop-project-index-v2.html` | Desktop · Fixed project index + grouped threads | 340 × 900 |
| 68507eaf-caa9-40a6-bff9-0866c1901362 | `docs/plans/multi-project-sidebar/artifacts/mockup-mobile-project-index-v2.html` | Mobile · Threads with fixed project index | 390 × 844 |
| 3f2c41e7-689c-427d-b0eb-0d998d5f4837 | `docs/plans/multi-project-sidebar/artifacts/mockup-mobile-package-expanded.html` | Mobile · Package waiting and done disclosed | 390 × 844 |

## Spec

### Mockups

| File | Screen | CSS pixels |
|---|---|---|
| `docs/plans/multi-project-sidebar/artifacts/mockup-desktop-project-index-v2.html` | Desktop · Fixed project index + grouped threads | 340 × 900 |
| `docs/plans/multi-project-sidebar/artifacts/mockup-mobile-project-index-v2.html` | Mobile · Threads with fixed project index | 390 × 844 |
| `docs/plans/multi-project-sidebar/artifacts/mockup-mobile-package-expanded.html` | Mobile · Package waiting and done disclosed | 390 × 844 |

### Project index

- In the normal active list, show the index above the scrolling threads on Threads and in the open desktop thread sidebar whenever at least two eligible groups exist. Keep the existing narrow thread-detail navigation through Threads. The index uses the same groups as the list, including its board visibility and project-lead rules. The Personal assistant remains a global row outside project groups.
- Order the index and the active groups by the existing disambiguated project label, case-insensitively, with the canonical machine/project key as the tie-breaker. Activity and row sort never affect project order. Keep existing row sorting, including working-first in Last user turn mode. Keep the existing saved values. Label the three active-list sort choices “Working first”, “Creation date”, and “Last user turn”, mapping to the existing `user`, `created`, and `project` values respectively. The last choice orders by last user turn without working-first promotion. In Search and Archive use the existing sort labels and behavior. Search and Archive keep their existing scope and temporary fold behavior, with the index hidden in those views.
- Use the existing identity, label and collision handling. The accessible project name includes its distinguishing path or machine when the visual label is truncated. Fit two index entries without index scrolling at the narrow and desktop mockup sizes, with independent vertical overflow for a longer index. The list scrolls independently of the index. Opening any package leaves both project controls reachable.
- Activate a project control to open its section if collapsed and scroll directly to the project heading in one action, including when the heading is near the end of the list. Activation never opens a lead or thread. Keep the user's selection and scroll position across polling, subject to the list's boundaries if groups disappear. Use the current thread's displayed group as the initial selection on thread pages, including the coordinator's group when the thread appears inside a package. The index controls work with keyboard and touch and retain focus across polling. Announce a visible selection and provide an accessible name and state for the control.
- Show distinct Needs you and active-work signals. Count visible, non-archived ordinary threads and package members only once, use the existing working and Needs you statuses, and include the eligible lead in Needs you. Include the coordinator if it needs attention. A project still indicates attention when one of its sections is folded. The package's active count measures its open actionable members, independent of the number of leads running a turn.

### Package list

- On an expanded package in the normal active list, show local open members that are neither unopened stubs nor blocked, plus any member with current work after a merge, a live Needs you state, or the current thread. Preserve roadmap order within each displayed section. Share the existing reopened-merge status check with the compact classification, so a merged receipt with newer work displays once as active and does not count as done. Keep the backend item states, roadmap and navigation as the source of truth.
- Keep the whole-package toggle and its existing stored preference. An explicitly collapsed package shows its title and counts. When open it starts with the compact view. One button reveals the remaining items under Waiting, Done / archived, or Other according to actual state. Waiting includes blocked stubs and items with dependency status. Other includes stopped, not started or away items where applicable. Preserve existing names, state labels, dependency number, and link behavior. Show a labeled item count so the sum of shown and disclosed items matches the package total. Omit empty groups and omit the disclosure when there are no hidden items.
- Keep disclosure state by package ID during use and polling, with its keyboard focus restored after any list render. Preserve existing search results across every package member, even those folded in the normal active view, and leave Archive's package details available as they are today. Entering/exiting either view leaves the normal active-list fold preferences intact.

### Owners

- `viewer/pages/threads.js` owns client group ordering, index jump and selection state, counts, package row classification and disclosure. It serves `threads.html` and `thread.html`. 
- `viewer/pages/threads.html` and `viewer/pages/thread.html` each own the shared list's mount points on their respective page. `viewer/pages/app.css` owns shared responsive list and index layout. `viewer/pages/views.css` owns package row and disclosure presentation.

- `docs/guide/threads.md` and its index `docs/guide/README.md` describe the index, fixed project order, row sort, and package disclosure.

### Validation

- Run `node test-support/code-checks.js`.
- Update existing sort and working-first checks in `viewer/test/app-threads.spec.js`, and cover two active groups and working/recency changes, row sort retained within a group, index jump from a scrolled package to a collapsed group, keyboard focus during polling, duplicate names, Needs you, search/Archive, and the existing narrow Threads entry. This spec is over the repo size limit, so add net-new scenarios in a behavior-named sibling spec if they cannot fit without removing coverage. Exercise the new responsive and scrolling cases in Chromium and Firefox using the repo's test tags.
- Extend `viewer/test/app-packages.spec.js` for the six-item example on desktop and narrow screens, disclosure without loss of access to the other project, persisted package collapse, a matching hidden member in search, and reopened merged or selected members in the active view. Run `npm --prefix viewer run test:browser -- app-threads.spec.js app-packages.spec.js` and include any new sibling spec in the same command. Register only dependencies the test picker cannot infer.

## Accepted Risks

## Check Once Built

## Review Rounds

### Round 1 · 2027-01-01

**Lanes:** Intent and mechanics, separate families preferred.

**Input:** `a5f0e5965ef69c890596ad51075b66515225cfb7`. **State:** reserved.

**Changed since:** Initial review of the full Spec.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|

## Prior Work

## Implementation Tasks

## Log
