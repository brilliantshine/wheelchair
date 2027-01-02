---
slug: multi-project-sidebar
status: verifying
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

| D5 | Keep project order and sort names consistent across active, search and archive views. | The labels and project positions stay familiar when the view changes. | review-round-1 |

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
- Order all project groups and the index by the existing disambiguated label, case-insensitively, breaking ties by the canonical machine/project key. Activity and row sort never affect project order. Keep saved values `user`, `created` and `project`, labeled “Working first”, “Creation date” and “Last user turn” across views. The default select shows “Working first” where the mockups show “Last user turn”. Apply the chosen sort within each project. Only “Working first” in the normal active list ranks working rows first. Otherwise `user` and `project` rank by last user turn. Preserve existing secondary row order and filter scope. Hide the index in Search and Archive.
- Use the existing identity, label and collision handling. The accessible project name includes its distinguishing path or machine when the visual label is truncated. Fit two index entries without index scrolling at the narrow and desktop mockup sizes, with independent vertical overflow for a longer index. The list scrolls independently of the index. On narrow Threads only the project index sticks within the thread list. New thread, search and sort scroll away. Opening any package leaves both project controls reachable.
- Activate a project control to open its section if collapsed and scroll directly to the project heading in one action, including when the heading is near the end of the list. Activation never opens a lead or thread. The highlight marks the last index jump. Before a jump, highlight the first eligible group on Threads, or the current thread's displayed group in the sidebar, including its coordinator's group for a package member. Manual scrolling leaves the highlight in place. Keep this selection and scroll position across polling, subject to list boundaries. When the selected group disappears, use the initial fallback. The index controls work with keyboard and touch and retain focus across polling. Announce a visible selection and provide an accessible name and state for the control.
- Show Needs you when that count is nonzero. Otherwise show the active count when it is nonzero. Keep the working dot separate, with Needs you taking precedence for the dot as well. Active counts started, open ordinary threads and active package members. Archived, done and merged ordinary threads do not count, except that a non-archived thread whose current status shows newer work after a Done receipt counts while that work is open. Exclude coordinators, project leads and the Personal assistant from the active count. Use the existing working status for the pulsing dot and Needs you for attention. Count each visible, non-archived thread once for attention, including eligible leads, coordinators and listed package members. Folded sections still contribute to the project signals.

### Package list

- On an expanded package in the normal active list, count local open members that are neither unopened stubs nor blocked, and members with current work after a merge, as active. Always show active members. Also show members with a live Needs you state and the current thread, counting those members as active only if they meet the same criteria. Preserve roadmap order within each displayed section. Share the existing reopened-merge status check with the compact classification, so a merged receipt with newer work displays once as active and does not count as done. Keep the backend item states, roadmap and navigation as the source of truth.
- Keep the whole-package toggle and its existing stored preference. An explicitly collapsed package shows its title and counts. When open it starts with the compact view. One button reveals the remaining items under Waiting, Done / archived, or Other according to actual state. Waiting includes blocked stubs and items with dependency status. Other contains all remaining items, including unopened ready stubs, stopped items and items on another machine. Preserve existing names, state labels, dependency number, and link behavior. Show a labeled item count so the sum of shown and disclosed items matches the package total. Omit empty groups and omit the disclosure when there are no hidden items.
- Keep disclosure state by package ID during use and polling, with its keyboard focus restored after any list render. Preserve existing search results across every package member, even those folded in the normal active view, and leave Archive's package details available as they are today. Entering/exiting either view leaves the normal active-list fold preferences intact.

### Owners

- `viewer/pages/threads.js` owns index jump and selection state plus package disclosure. Load `viewer/pages/thread-list-rules.js` from both list pages. That module owns pure group ordering, counts, and package classification, called by `threads.js`. It serves `threads.html` and `thread.html`. Expose the pure module to both browser scripts and Node tests using the repo's existing dual-environment pattern. Record module ownership in `viewer/AGENTS.md`.
- `viewer/pages/threads.html` and `viewer/pages/thread.html` each own the shared list's mount points on their respective page. `viewer/pages/app.css` owns shared responsive list and index layout. `viewer/pages/views.css` owns package row and disclosure presentation.

- `docs/guide/threads.md` and its index `docs/guide/README.md` describe the index, fixed project order, row sort, and package disclosure. Explain that “Working first” prioritizes working rows only in the normal active list.

### How the sidebar is built

```mermaid
flowchart TD
  A[Load threads and projects] --> B[Apply the list filters]
  B --> C[Group and order projects by name]
  C --> D{Normal active list with two or more projects?}
  D -->|Yes| E[Show the fixed project index]
  E --> F[Open and jump to the chosen project]
  D -->|No| G[Show the grouped list without an index]
  C --> H[Show compact package rows in the normal active list]
  H --> I[Reveal remaining items on request]
```

### Validation

- Run `node test-support/code-checks.js`.
- Put the pure project-order, count and package classification rules in `viewer/pages/thread-list-rules.js` and cover them in `viewer/test/thread-list-rules.test.js` with `npm --prefix viewer test -- thread-list-rules.test.js`. Update the existing order and working-first browser expectations in `viewer/test/app-threads.spec.js`. Cover index jump from a scrolled package into a collapsed group, keyboard focus through polling, and normal, search and Archive view transitions at the browser layer. Add net-new scenarios in a behavior-named sibling spec if the existing file cannot take them within the size limit.
- Update existing `viewer/test/app-packages.spec.js` assertions to check the new summary and open the disclosure before checking folded items. Extend the spec for the six-item example, disclosure without loss of access to the other project, persisted package collapse, a matching hidden member in search, and reopened or selected members. Use desktop and narrow coverage only for geometry and project access, and tag the responsive and scrolling cases for Firefox. Run `npm --prefix viewer run test:browser -- app-threads.spec.js app-packages.spec.js`, adding any new sibling spec. Register only dependencies the test picker cannot infer.

## Accepted Risks

## Check Once Built

## Review Rounds

### Round 1 · 2027-01-01

**Lanes:** Intent · Claude Opus. Mechanics · Gemini 4 Neon. Cross-family: yes.

**Input:** `a5f0e5965ef69c890596ad51075b66515225cfb7`. **Outcome:** clean.

**Changed since:** Initial review of the full Spec.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Intent | minor | Default sort named inconsistently | upheld | Define one mapping and document the mockup label difference. |
| Intent | minor | Sort labels and project order shift between views | upheld | Use stable labels and order. |
| Intent | minor | Active refers to two different signals | upheld | Count open work and use the dot for working status. |
| Intent | minor | Index highlight has no clear default or scroll meaning | upheld | Mark the last jump and define initial selection. |
| Intent | minor | Sticky scope on narrow screens is unclear | upheld | Pin only the project index within the list. |
| Intent | minor | An unopened ready stub has no section | upheld | Make Other the fallback section. |
| Intent | minor | Browser coverage repeats viewports and tests pure rules | upheld | Move pure rules to Node and reserve the viewport pair for layout. |
| Mechanics | minor | Default sort named inconsistently | upheld | Use the same fix as the intent finding. |
| Mechanics | minor | Index attention count display is ambiguous | upheld | Show Needs you before active count, as in the mockups. |
| Mechanics | minor | Existing package tests assume full expansion | upheld | Update summary and disclosure assertions. |

### Round 2 · 2027-01-01

**Lanes:** Intent · Claude Opus. Mechanics · Gemini 4 Neon. Cross-family: yes.

**Input:** `0b6615c938043222b3c232f73620d33aa931f06a`. **Outcome:** clean.

**Changed since Round 1:** Project order and sort labels across views, index highlight and narrow sticky behavior, project count display, hidden package classification and validation.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Intent | minor | Selecting a finished thread can inflate its project's active count | upheld | Separate compact visibility from activity classification. |
| Intent | minor | Finished standalone threads can inflate active count | upheld | Exclude finished work unless a current round is underway. |
| Intent | minor | Sort rationale overstates the shared labels | upheld | State where working-first applies and correct the rationale. |
| Intent | minor | Node validation has no named file or command | upheld | Assign the pure rules and their targeted Node check. |
| Mechanics | minor | Pure rules need an importable owner and targeted Node command | upheld | Use the shared rules module and document its browser and Node entry points. |

## Prior Work

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | tricky: Build project navigation and compact package disclosure across both list entry points, including coverage and guide | `viewer/pages/{thread-list-rules.js,threads.js,threads.html,thread.html,app.css,views.css}`, `viewer/AGENTS.md`, focused list and package specs and fixtures, `test-support/test-map.json` if needed, guide and affected source links | standard / GPT gpt-6.2-sol | wc-ce10b428aeca-worker-2 | `node test-support/code-checks.js`, `npm --prefix viewer test -- thread-list-rules.test.js`, `npm --prefix viewer run test:browser -- app-threads.spec.js app-packages.spec.js` and any behavior-named sibling added | done |
| T2 | Keep local package members awaiting merge visible and active, preserving the backend done count | `viewer/pages/thread-list-rules.js`, `viewer/test/thread-list-rules.test.js`, `viewer/test/app-project-index.spec.js` and its fixture if needed | standard / GPT gpt-6.2-sol | wc-ce10b428aeca-worker-3 | code checks, focused Node and browser specs, real open/Done payload | done |
| T3 | Stop the hidden narrow detail sidebar from writing the chat document scroll | `viewer/pages/threads.js`, `viewer/test/app-screenshot-view.spec.js` | standard / GPT gpt-6.2-sol | wc-ce10b428aeca-worker-4 | code checks, screenshot, chat-stability and sidebar browser specs, same-test control | done |

## Log

2027-01-01 · Ready check before approval. The hub answered the session listing, the local hub and machine units are active, and Codex preflight passed. No planning sub-lead is live or starting. Wheelchair rechecks service version and the thread CLI when Start building is pressed.

- 2027-01-01 — Gemini launch queued for quota recovery. Dispatched T1 on GPT.

- 2027-01-01 — Choice: T1, thread-list-rules.js uses case-insensitive collation with accents distinguished, a canonical key tie break, serialized sessions for started work, and canonical item stage for package completion.
- 2027-01-01 — Choice: T1, threads.js adds only the trailing scroll room needed for a jump and retains the index offset and focus through polling.
- 2027-01-01 — Choice: T1, threads.js restores the fallback index control when a focused project disappears. Search and Archive start at the top and Archive keeps visit-local fold copies.
- 2027-01-01 — Choice: T1, threads.js keeps disclosure across whole-package toggles during a visit. Reload restores the saved whole-package fold and starts compact.
- 2027-01-01 — Choice: T1, app.css uses a desktop list scroller and narrow document scrolling. The selected project is echoed beside its heading.
- 2027-01-01 — Choice: T1, app-project-index.spec.js uses the resettable hub and poll callback. Its current member uses a different project path to exercise coordinator-based selection.
- 2027-01-01 — Choice: T1, app-packages.spec.js runs the non-layout navigation once. The shared index spec covers geometry at both entry points.
- 2027-01-01 — Choice: T1, The worker committed the implementation before the report to let the code checker see the new tracked files.
- 2027-01-01 — T1 accepted (band: self): inspected the diff and all report pages, independently passed code checks, 4 Node tests and 184 browser tests, and checkpointed the three approved comparisons and supplementary desktop disclosure.

- 2027-01-01 — Verification attempt 1 confirmed the approved layouts and found the package classification gap. See REMEDIATION-1.md.

- 2027-01-01 — Choice: T2, the pure owner no longer accepts a package stage in its ordinary completion predicate.
- 2027-01-01 — Choice: T2, the Node test uses distinct standalone and package member IDs with the same Done status.
- 2027-01-01 — Choice: T2, the browser case adds one receipt to the existing Vivarium fixture and opens the coordinator to compare counts on one page.
- 2027-01-01 — Choice: T2, the screenshot reuses the existing optional 340 × 900 capture helper.
- 2027-01-01 — T2 accepted (band: scout): no deviations, original capture checkpointed, code checks and independent reruns passed (4 Node, 185 browser).

- 2027-01-01 — Full run on 4a4bd463b found the narrow detail scroll regression. See REMEDIATION-2.md for the timed-out suite retry, branch/main results and deterministic reproduction.

- 2027-01-01 — Choice: T3, identify the narrow Threads scroller with the shell’s existing on-index class and clear jump spacing before returning without a scroll surface.
- 2027-01-01 — Choice: T3, use the existing jump and cached redraw in one browser task, checking row replacement and observing both native scroll accessors.
- 2027-01-01 — Choice: T3, match the pre-fix browser reproduction with eight Chromium repeats.
- 2027-01-01 — Choice: T3, use the existing project index layout tests for the unchanged approved screens.
- 2027-01-01 — T3 accepted (band: scout): reviewed the two-file change and regression proof. Independently passed code checks, 78 browser tests and eight exact Chromium repeats. The no-evidence checkpoint is recorded.
