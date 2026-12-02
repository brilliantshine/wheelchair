---
slug: reliable-thread-status
status: planning
created: 2026-12-02
---

# Reliable thread status across the app

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

### Overlap with e082234c5c05 (better threads sidebar. collapsible projects, search bar…):
- **Context:** Thread `e082234c5c05` is an active opened thread working on the threads sidebar (`viewer/pages/threads.js`, `threads.html`, CSS), status filtering, and sorting (possibly reading/adding timestamps in `viewer/app/views.js`). Its lead replied that it has not started planning or mapping yet (waiting on Collin's planning offer) and has made no design or edits yet.
- **Options:** Keep this plan as it is (we unify the server-side status and wire `threads.js` to read it, which gives `e082234c5c05` a cleaner single status field to filter on), or leave `viewer/pages/threads.js` changes out of this plan for a follow-up.
- **Recommendation:** Keep the plan as it is — `e082234c5c05` hasn't started yet, and shipping a single canonical status field first makes its status-filter work simpler.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Compute a single canonical thread status on the server and return it from `/threads?view=list`, `/features`, `/agents`, `/chat`, and package views. | Eliminates divergent status logic across server endpoints and client pages, and removes the sidebar's dependency on a second `/features` fetch for stage labels. | defaulted |
| 2 | Add a monotonic poll-sequence guard in `viewer/pages/threads.js` and stop wiping cached stage/waiting state on a failed secondary request. | Prevents out-of-order responses or transient errors from blanking out thread statuses in the sidebar. | defaulted |
| 3 | Use `currentDone(thread)` (excluding `retracted_at`, `replaced`, and pre-import cutoff) everywhere done state is checked (`routes.js`, `packages.js`, `auto-merge.js`, and the canonical status resolver). | Prevents retracted or pre-import done cards from falsely marking a thread Done or blocking auto-merge. | defaulted |
| 4 | Include waiting/running `sudo` cards in `addNeeds` and add missing card-kind labels (`reach`, `permit`, `command`, `sudo`, `merged`) in `viewer/pages/projects.js`. | Waiting root commands should surface in Needs you, and Projects should never show raw lowercase kind keys. | defaulted |
| 5 | Do not read remote thread `worktree` paths via local `fs.readFile` (`views.js`, `chat.js`); use `last_status` and trigger `remote-plan.refresh()` from `/features` as well. | Fixes remote-machine status lag and avoids spurious local `ENOENT` reads. | defaulted |
| 6 | Bring `Agents`, `Package` roadmap, and archived threads onto the same canonical status (giving `Review` and `Verified` accent tone in the roadmap, and preserving archived threads' last status). | Fixes cross-page drift where small fixes showed `Idea` on Agents and archived planned threads lost their stage. | defaulted |
| 7 | Refresh merge state immediately after `auto-merge.js` merges a PR and preserve already-merged sibling PR states on multi-repo after-done `done` cards. | Avoids up to 60s lag after auto-merge and avoids already-merged sibling PRs reverting to `Ready`. | defaulted |
| 8 | Treat any live active session in a thread (lead, sub-lead, worker, verifier, reviewer, mapper, designer with active turn) as working for the sidebar pulsing indicator. | Prevents threads from looking idle while sub-leads, verifiers, reviewers, or mappers are actively running. | defaulted |
| 9 | Skip designer mockups for this feature. | Visible changes are status labels, existing dot/badge styles, and clearing stale progress bars—no new screen layouts. | defaulted |
| 10 | Switch to `Done` only when a current `done` card is accepted; show `Verified` once verification passes (for both planned builds and small fixes) and keep showing `Verified` while the PR is pushed and checked (`skip` mode stays `Building` until `done`). | Prevents planned threads from turning green `Done` before PR checks pass, and gives planned builds parity with small fixes for `Verified`. `PLAN.md` still commits `status: done` before push for the PR and state-machine contract. | user |
| 11 | Show `Merged` everywhere (sidebar, thread header, Projects, Agents, package roadmap) once a thread's PR(s) merge, and do not count unanswered `merged` cards in "Needs you". | Merged work is finished, not blocked on a decision; the "Pull request merged" card remains in the thread with Archive / Keep it without turning the thread amber. | user |
| 12 | Unpin the progress bar when a `done` card is accepted (and on merge), add a status badge to the thread header, and let after-done fixes show active `Building`/`Verifying`/`Verified` status until the new `done` card lands. | Removes stale banners after completion, keeps the thread page consistent with the sidebar, and makes after-done fixes visibly active instead of stuck on `Done`. | user |

## Spec

### Status lifecycle (partial — overlap with `e082234c5c05` pending)
- `Done` requires a current (non-replaced, non-retracted, post-import-cutoff) `done` card via `currentDone(thread)`. A planned thread whose `PLAN.md` has `status: done` but no current `done` card yet is **not** `Done`:
  - If verification passed (`progress` card at `stage: 'verify', phase: 'clean'`), its status is `Verified`.
  - If verification was skipped (`skip` verification level, or no verify progress card), its status stays `Building` until the `done` card is accepted.
- Both planned builds and small fixes show `Verified` as soon as verification passes (`progress` `stage: 'verify', phase: 'clean'`) and remain `Verified` through push, PR creation, and PR readiness/repair until the `done` card is accepted.
- Once a thread's PR(s) merge (`merge_noticed_url` / current `merged` card, or all PRs in `currentDone(thread).prs` merged), its canonical status is `Merged` (green) across the sidebar, thread header, Projects, Agents, and package roadmap. Unanswered `merged` cards are excluded from `addNeeds` so merged threads do not turn amber or appear in "Needs you".
- Accepting a `done` card clears `thread.pinned.progress` (and `merged` also ensures it is cleared), so stale `Verified`/`Building` progress bars do not remain pinned.
- The thread page header displays a status badge matching the canonical status.
- During an after-done fix on an open PR, posting a new `progress` card (`build` or `verify`) after the latest `done` card moves the canonical status to `Building` / `Verifying` / `Verified` until the next `done` card is accepted (and `lead.md` step 9 instructs the lead to post `progress` for after-done fixes, matching small fixes).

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

- 2026-12-02: Created PLAN.md after mapper completed (`4cbf50372`). Messaged `wc-e082234c5c05-lead` about sidebar/status overlap.
