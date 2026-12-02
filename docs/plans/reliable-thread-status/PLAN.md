---
slug: reliable-thread-status
status: ready-for-review
created: 2026-12-02
---

# Reliable thread status across the app

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Compute a single canonical thread status on the server and return it from `/threads?view=list`, `/features`, `/agents`, `/chat`, and package views. | Eliminates divergent status logic across server endpoints and client pages, and removes the sidebar's dependency on a second `/features` fetch for stage labels. | defaulted |
| 2 | Add a monotonic poll-sequence guard in `viewer/pages/threads.js` and stop wiping cached stage/waiting state on a failed secondary request. | Prevents out-of-order responses or transient errors from blanking out thread statuses in the sidebar. | defaulted |
| 3 | Use `currentDone(thread)` (excluding `retracted_at`, `replaced`, and pre-import cutoff) everywhere done state is checked (`routes.js`, `packages.js`, `auto-merge.js`, and the canonical status resolver). | Prevents retracted or pre-import done cards from falsely marking a thread Done or blocking auto-merge. | defaulted |
| 4 | Include waiting `sudo` cards in `collectNeeds` and add missing card-kind labels (`reach`, `permit`, `command`, `sudo`, `merged`) in `viewer/pages/projects.js`. | Waiting root commands should surface in Needs you, and Projects should never show raw lowercase kind keys. | defaulted |
| 5 | Do not read remote thread `worktree` paths via local `fs.readFile` (`views.js`, `chat.js`, `routes.js`); use `last_status` and trigger `remote-plan.refresh()` from `/features` as well. | Fixes remote-machine status lag and avoids spurious local `ENOENT` reads. | defaulted |
| 6 | Bring `Agents`, `Package` roadmap, and archived threads onto the same canonical status (giving `Review` and `Verified` accent tone in the roadmap, and preserving archived threads' last status). | Fixes cross-page drift where small fixes showed `Idea` on Agents and archived planned threads lost their stage. | defaulted |
| 7 | Refresh merge state immediately after `auto-merge.js` merges a PR (through a tracked hub helper) and preserve already-merged sibling PR states on multi-repo after-done `done` cards. | Avoids up to 60s lag after auto-merge and avoids already-merged sibling PRs reverting to `Ready`. | defaulted |
| 8 | Treat any live active session in a thread (lead, sub-lead, worker, verifier, reviewer, mapper, designer, researcher with active turn) as working for the sidebar pulsing indicator. | Prevents threads from looking idle while sub-leads, verifiers, reviewers, or mappers are actively running. | defaulted |
| 9 | Skip designer mockups for this feature. | Visible changes are status labels, existing dot/badge styles, and clearing stale progress bars—no new screen layouts. | defaulted |
| 10 | Switch to `Done` only when a current `done` card is accepted; show `Verified` once verification passes (for both planned builds and small fixes) and keep showing `Verified` while the PR is pushed and checked (`skip` mode stays `Building` until `done`). | Prevents planned threads from turning green `Done` before PR checks pass, and gives planned builds parity with small fixes for `Verified`. `PLAN.md` still commits `status: done` before push for the PR and state-machine contract. | user |
| 11 | Show `Merged` everywhere (sidebar, thread header, Projects, Agents, package roadmap) once a thread's PR(s) merge, and do not count unanswered `merged` cards in "Needs you". | Merged work is finished, not blocked on a decision; the "Pull request merged" card remains in the thread with Archive / Keep it without turning the thread amber. | user |
| 12 | Unpin the progress bar when a `done` card is accepted (and on merge), add a status badge to the thread header, and let after-done fixes show active `Building`/`Verifying`/`Verified` status until the new `done` card lands. | Removes stale banners after completion, keeps the thread page consistent with the sidebar, and makes after-done fixes visibly active instead of stuck on `Done`. | user |
| 13 | Overlap with e082234c5c05: keep the threads sidebar status updates in this plan; e082234c5c05 was not yet planning or editing the threads sidebar when answered (overlap card 020cec48-8e4c-45e0-bd8c-f9d7eee005cf) | Unifying server-computed status and wiring `viewer/pages/threads.js` to read it first gives `e082234c5c05` a single canonical status field to filter on when it starts planning. | user |
| 14 | Allow leads to `retract` an open `progress` card (`viewer/app/card.js`, `protocol/app/cards-lead.md`) so after-done fixes that drop/revert or end without a new `done` card cleanly return to `Done`. | Gives after-done progress a clean exit path without inventing a new card kind. | review-round-1 |

## Spec

### 1. Canonical status resolver (`viewer/app/status.js`)

Create `viewer/app/status.js` as the single source of truth for thread status across all hub APIs and pages. Update `viewer/AGENTS.md` to list `app/status.js`.

Export:
- `collectNeeds(thread)`:
  - Scans `thread.cards || []` and returns `{ thread_id, card_id, kind, title }` for each open card needing user action:
    - `question`, `needs`, `approval`, `reach`, `permit`: `!card.replaced && !card.answered && !card.retracted_at`.
    - `command`: `['waiting', 'starting'].includes(card.state) && !card.answered && !card.replaced && !card.retracted_at`.
    - `sudo`: `card.state === 'waiting' && !card.answered && !card.replaced && !card.retracted_at`.
  - **Excludes `merged` cards**: an unanswered `merged` card never enters `needs` and never turns a thread amber.
  - Title formatting: `command` → `'Run a command?'`, `sudo` → `'Run as root?'`, `permit` → `'Push to #' + card.pr_number + '?'`, `reach` → `card.title || 'Allow cross-project message?'`, else `card.title || card.question || 'Approval'`.
- `isWorking(thread)`:
  - Returns `false` if `thread.archived` or `thread.handed_off`.
  - Returns `true` if any session in `thread.sessions || []` has `s.live && s.ready && s.turn_ended === false` (not restricted to `role === 'lead'`).
- `doneBoundary(thread)`:
  - Returns the thread's active finished boundary, or `null` if not finished:
    1. If `doneCard = currentDone(thread)` exists (post-import, non-retracted, non-replaced `done` card): returns `{ card: doneCard, at: Date.parse(doneCard.created_at || doneCard.at) || 0, pr_url: require('./handoff.js').donePr(thread, { valid: (u) => typeof u === 'string' && Boolean(u.trim()) }) || doneCard.pr_url || null, prs: Array.isArray(doneCard.prs) ? doneCard.prs : null, head: doneCard.head || null, imported: false }`.
    2. Else if `thread.imported?.stage === 'done'`: returns `{ card: null, at: Date.parse(thread.imported.at) || 0, pr_url: thread.imported.pr_url || null, prs: null, head: null, imported: true }`.
    3. Else `null`.
- `isMerged(thread, boundary = doneBoundary(thread))`:
  - Returns `false` if `!boundary`.
  - Computes `importAt = thread.imported?.at ? Date.parse(thread.imported.at) : 0`, `cutoff = Math.max(boundary.at, importAt)`.
  - Checks for a post-boundary non-retracted `merged` card: `(thread.cards || []).some((c) => c.kind === 'merged' && !c.retracted_at && !c.replaced && (Date.parse(c.created_at || c.at) || 0) >= cutoff)`.
  - For multi-repo (`boundary.prs && boundary.prs.length > 0`):
    - Returns `true` if that `merged` card exists, OR if `(boundary.pr_url && thread.merge_noticed_url === boundary.pr_url && (Date.parse(thread.merge_noticed_at) || 0) >= boundary.at)`, OR if `(boundary.head && thread.pr_states_head === boundary.head && boundary.prs.every((pr) => thread.pr_states?.[pr.pr_url] === 'MERGED'))`.
  - For single-repo (including imported `done` threads):
    - Returns `true` if that `merged` card exists, OR if `(boundary.pr_url && thread.merge_noticed_url === boundary.pr_url)`.
- `activeProgress(thread, boundary = doneBoundary(thread))`:
  - Finds the latest non-replaced, non-retracted `progress` card (`thread.pinned?.progress` if present and `!replaced && !retracted_at`, otherwise last matching card in `thread.cards`).
  - If `!progress`, returns `null`.
  - If `!boundary`, returns `progress`.
  - If `boundary` exists (either a `done` card or `imported.stage === 'done'`): returns `progress` **only if** `(Date.parse(progress.created_at || progress.at) || 0) > boundary.at` (an active after-done fix). Otherwise returns `null`.
- `progressStage(progress)`:
  - Returns `null` if `!progress`.
  - `progress.stage === 'verify'`: `progress.phase === 'clean'` → `{ key: 'verified', label: 'Verified' }`, else `{ key: 'verifying', label: 'Verifying' }`.
  - `!progress.stage || progress.stage === 'build'` → `{ key: 'building', label: 'Building' }`.
  - `progress.stage === 'review'` → `{ key: 'review', label: 'Review' }`.
  - Otherwise `null`.
- `resolveThreadStatus(thread, planStatus)`:
  - Computes `needs = collectNeeds(thread)`, `needs_you = needs.length > 0`, `working = isWorking(thread)`.
  - For `special(thread)` (assistant / project lead), package coordinator (`Boolean(thread.package)`), or unopened stub (`thread.stub && !(thread.sessions || []).length`): returns `{ key: null, label: null, group: null, tone: needs_you ? 'amber' : '', needs_you, working, merged: false, done: false, plan_status: null }`.
  - Otherwise computes `boundary = doneBoundary(thread)`, `merged = isMerged(thread, boundary)`, `prog = activeProgress(thread, boundary)`, `pStage = progressStage(prog)`.
  - Stage precedence:
    1. If `merged`: `{ key: 'merged', label: 'Merged', group: 'merged' }`.
    2. Else if `boundary && pStage` (after-done fix in progress on an open PR): `{ key: pStage.key, label: pStage.label, group: pStage.key }`.
    3. Else if `boundary`: `{ key: 'done', label: 'Done', group: 'done' }`.
    4. Else (no `done` boundary yet — both planned builds and small fixes):
       - If `pStage?.key === 'verified'`: `{ key: 'verified', label: 'Verified', group: 'verified' }` (applies even when `planStatus` is `'verifying'` or `'done'`).
       - Else if `planStatus === 'done'`:
         - If `pStage?.key === 'verifying'`: `{ key: 'verifying', label: 'Verifying', group: 'verifying' }`.
         - Else (e.g. `skip` verification mode before `done` card lands, or no verify progress yet): `{ key: 'building', label: 'Building', group: 'building' }`.
       - Else if `planStatus === 'verifying' || pStage?.key === 'verifying'`: `{ key: 'verifying', label: 'Verifying', group: 'verifying' }`.
       - Else if `planStatus === 'implementing' || pStage?.key === 'building'`: `{ key: 'building', label: 'Building', group: 'building' }`.
       - Else if `planStatus === 'approved' || planStatus === 'ready-for-review' || pStage?.key === 'review'`: `{ key: 'review', label: 'Review', group: 'review' }`.
       - Else if `planStatus === 'planning'`: `{ key: 'planning', label: 'Planning', group: 'planning' }`.
       - Else if `thread.slug`: `{ key: 'idea', label: 'Idea', group: 'idea' }`.
       - Else: `{ key: null, label: null, group: null }` (small fix before work begins).
  - Tone:
    - `'amber'` if `needs_you`
    - `'green'` if `key === 'done' || key === 'merged'`
    - `'blue'` if `key` is non-null
    - `''` otherwise.
  - Returns `{ key, label, group, tone, needs_you, working, merged, done: Boolean(boundary), plan_status: planStatus || null }`.

### 2. Cards, unpinning, retracting `progress`, `currentDone`, and tracked merge refresh (`viewer/app/card.js`, `viewer/app/cards.js`, `viewer/app/hub.js`, `viewer/app/threads.js`, `viewer/app/auto-merge.js`)

- **`viewer/app/card.js`**:
  - Add `'progress'` to the `RETRACTABLE` card kinds (and update the refusal message to include `progress`) so a lead can retract an open `progress` card (e.g. when dropping/reverting an after-done fix or switching to a stub).
- **`viewer/app/cards.js`**:
  - `currentDone(thread)`: also filter `!card.replaced` alongside `!card.retracted_at` and the `imported.at` cutoff.
  - When `addCard` records a `done` card:
    - Delete `thread.pinned.progress` so the stale `Verified`/`Building` progress bar unpins immediately.
    - For multi-repo threads (`Array.isArray(card.prs)`): if `thread.pr_states` already records `'MERGED'` for any `pr_url` still present in `card.prs`, preserve those `'MERGED'` entries in `thread.pr_states` (dropping URLs not in `card.prs`) and set `thread.pr_states_head = card.head` so already-merged sibling PRs do not revert to `Ready` while waiting for the next `pollMerged`.
  - When `addCard` records a `merged` card: delete `thread.pinned.progress`.
- **`viewer/app/hub.js` & `viewer/app/auto-merge.js`**:
  - Add a tracked `hub.triggerMergePoll()` helper in `viewer/app/hub.js` that shares the hub's merge-poll guard and shutdown tracking (`inFlight`): if no merge poll is currently running, it starts one tracked in the hub's pending work; if one is already running, it sets a `rerun` flag so exactly one follow-up sweep runs right after the in-flight sweep completes (preventing overlapping sweeps and ensuring a merge that finished mid-sweep is not missed).
  - After `auto-merge.js` records `outcome: 'merged'` (single-repo or multi-repo), call `hub.triggerMergePoll()` so the `merged` card, `merge_noticed_url`, and package member event update promptly without waiting up to 60 seconds.
  - In `auto-merge.js`'s check for unverified done cards (`thread.cards.some(c => c.kind === 'done' && ...)`), filter `!c.retracted_at && !c.replaced` and respect `thread.imported?.at`.
- **`viewer/app/threads.js`**:
  - In `pollMerged`:
    - Return `true` from the `hub.withThread` callback **only** when all PRs merged and the `merged` card was committed (return `false` on partial multi-repo merge or no-op), and call `memberEvent(hub, thread.id, 'merged')` only when that callback returned `true`.
    - When marking a thread merged, also `delete current.pinned.progress`.

### 3. Server endpoints and remote-safe plan reads (`viewer/app/views.js`, `viewer/app/routes.js`, `viewer/app/chat.js`, `viewer/app/agents.js`, `viewer/app/packages.js`, `viewer/app/API.md`)

- **Lock-safe & remote-safe `PLAN.md` reads (`viewer/app/views.js`, `viewer/app/chat.js`, `viewer/app/routes.js`)**:
  - Update `readStatus(thread, { isRemote = false } = {})` in `viewer/app/views.js` to return `thread.last_status` immediately when `isRemote` is true (never calling local `fs.readFile` on a remote thread's `worktree` path).
  - Add `readStatusLocked(hub, thread)` in `viewer/app/views.js` for callers that **already hold `hub.withThread`** (`Hub.chat`, `listThreads`, `PUT /threads/:id/verification`): checks `isRemote(hub, thread)`, calls `readStatus(thread, { isRemote })`, and if local status changed from `thread.last_status`, updates `thread.last_status` in-place (and persists when appropriate) **without** re-entering `hub.withThread` (avoiding deadlock).
  - Keep `currentStatus(hub, snapshot)` for lock-free snapshot callers (`views.features`, `agents.js`, `packages.js`), checking `isRemote(hub, snapshot)` first so remote threads never hit local `fs.readFile`.
  - `views.features(hub)` also calls `require('./remote-plan.js').refresh(hub, thread)` for remote threads (matching `listThreads`).
  - Both `chat.js` (`verification_locked`) and `routes.js` (`PUT /threads/:id/verification`) use the same remote-safe `readStatus` check so picker and server never disagree on remote threads.
- **Keep `views.addNeeds` as a delegating wrapper**:
  - Update `views.addNeeds(needs, thread)` to delegate to `status.collectNeeds(thread)` so `viewer/app/assistant-actions.js` (and any other caller) keeps its import and gets the unified needs rules (`merged` excluded, waiting `sudo` included).
- **`GET /wheelchair/api/features` (`viewer/app/views.js`)**:
  - Uses `collectNeeds(thread)` from `viewer/app/status.js` (covers all non-archived threads, including small fixes).
  - Output adds `verified: []` and `merged: []` alongside `idea`, `planning`, `review`, `building`, `verifying`, `done`, `needs`.
  - Stage columns remain planned features (`thread.slug`, non-archived, non-special, non-unopened-stub): computes `planStatus = await currentStatus(hub, thread)` and `resolved = resolveThreadStatus(thread, planStatus)`, and places `{ id: thread.id, project: thread.project, slug: thread.slug, status: resolved.key || 'idea', label: resolved.label || 'Idea', plan_status: planStatus || null }` into `output[resolved.group || 'idea']`.
- **`GET /wheelchair/api/threads?view=list` (`viewer/app/routes.js`)**:
  - Keep `listThreads`'s existing locking structure; inside each thread's existing `withThread` block, compute `planStatus = current.slug ? await readStatusLocked(hub, current) : null`.
  - Compute `status = resolveThreadStatus(thread, planStatus)` and include `status` on every returned thread summary.
  - Keep `done_card: status.done` (backed by `doneBoundary` / `currentDone`) and keep legacy `progress_stage` as the small-fix-only string (`!summary.slug ? (pStage && ['building','verifying','verified'].includes(pStage.key) ? pStage.key : null) : null`) for backwards compatibility with existing callers/tests.
- **`GET /wheelchair/api/threads/:id/chat` (`viewer/app/chat.js`)**:
  - Use `readStatusLocked` (no re-entrant `withThread`) to get `planStatus`, and include `status: resolveThreadStatus(thread, planStatus)` on the response's `thread` object.
  - In `shownPins(thread)`, omit `pinned.progress` whenever `!activeProgress(thread, doneBoundary(thread))` or `isMerged(thread, doneBoundary(thread))`. This immediately hides stale pinned progress bars on already-finished threads after upgrade with no data migration.
- **`GET /wheelchair/api/agents` (`viewer/app/agents.js`)**:
  - Compute `stages[thread.id]` using `resolveThreadStatus(thread, planStatus).key || 'idea'` (using remote-safe `currentStatus` when `thread.slug` is set).
  - Use `collectNeeds(thread)` for `'needs-you'` session state so unanswered `merged` cards no longer mark a live lead `'needs-you'`.
- **`viewer/app/packages.js`**:
  - Use `doneBoundary(t)` / `currentDone(t)` (not raw `!c.replaced`) and `resolveThreadStatus` when computing package member status so retracted/pre-import done cards do not mark members Done and `Verified`/`Merged` match the rest of the app.
- **`viewer/app/API.md`**:
  - Document the canonical `status` object on `/threads?view=list` and `/threads/:id/chat`, and the `verified` and `merged` arrays on `/features`.

### 4. Client pages (`viewer/pages/threads.js`, `viewer/pages/thread.js`, `viewer/pages/projects.js`, `viewer/pages/agents.js`)

- **Thread sidebar (`viewer/pages/threads.js`)**:
  - Read stage label, dot tone, `needs_you`, and `working` directly from `t.status` returned by `/threads?view=list` (with graceful fallback to existing `stages`/`waiting` fields if a cached payload lacks `t.status`).
  - Remove the `/features` fetch from `threads.js` `poll()` so sidebar stage/needs state comes atomically from `/threads?view=list` (eliminating split-request inconsistency and `/features`-failure blank-outs).
  - Add a monotonic poll sequence counter (`pollSeq`) so out-of-order responses are ignored.
  - Archived threads render their `t.status.label` and tone normally instead of going blank.
  - Package member rows use `member.status.label` (preserving `On another machine` / `Archived` / `Merged` overrides from `item.state`).
  - Working pulse (`dotmark ... working`) uses `t.status.working` (pulsing when any live session in the thread is active).
- **Thread page (`viewer/pages/thread.js`)**:
  - Add a compact status badge in `renderHead()` (inside `.thread-title-line`, for non-special, non-package-coordinator threads when `t.status?.label` is non-null): `<span class="badge status-badge ...">`, styled with `good` for `done`/`merged`, `warn` when `t.status.needs_you`, or default/accent for active stages (`Idea`, `Planning`, `Review`, `Building`, `Verifying`, `Verified`). Include `t.status` in `headSignature()` so header updates re-render immediately when status changes.
  - Package Roadmap (`renderPinned`): use the canonical member status (`member?.status?.label`) with consistent precedence, and apply accent tone to `'Review'` and `'Verified'` as well as `'Planning'`, `'Building'`, `'Verifying'` (and green/`good` for `'Done'` and `'Merged'`).
- **Projects page (`viewer/pages/projects.js`)**:
  - Add `['verified', 'Verified']` (between `Verifying` and `Done`) and `['merged', 'Merged']` (after `Done`) to `STAGES`. Apply the `DONE_SHOWN` collapse toggle to both `done` and `merged` groups (independently toggleable).
  - Exclude both `'done'` and `'merged'` from the active-count loop (`projects.js:175-182`) so merged threads do not inflate active project counts.
  - Update `KIND` to `{ question: 'Question', needs: 'Needs you', approval: 'Plan approved', reach: 'Cross-project', permit: 'Pull request', command: 'Run command', sudo: 'Run as root', merged: 'Merged' }`.
  - Display human-readable `item.label || item.status` on feature cards (falling back to `Waiting on you` when in `features.needs`).
- **Agents page (`viewer/pages/agents.js`)**:
  - Support `verified` (`Verified`) and `merged` (`Merged`) in stage labels so Agents matches the sidebar and Projects.

### 5. Protocol & guide updates (`protocol/app/lead.md`, `protocol/app/cards.md`, `protocol/app/cards-lead.md`, `docs/guide/`)

- **`protocol/app/cards-lead.md`** (`retract` section):
  - Add `progress` to the list of retractable card kinds (`only a question, offer, approval, needs, sudo, command, deferred, reach, permit or progress card can be retracted`).
- **`protocol/app/cards.md`** (`progress` section):
  - Note that the pinned progress card is unpinned automatically when a `done` or `merged` card is accepted (and can be retracted by a lead when abandoning an after-done fix).
- **`protocol/app/lead.md`**:
  - Step 9 (`After done`, `OPEN` fix path): instruct the lead to post `progress` cards (`stage: build`, `done: 0`, `total: 1` when starting; `stage: verify`, `pass: <attempt>`, `phase: checking` when its verifier starts; `phase: clean` once verified) and to **retract** the active `progress` card if the fix is dropped/reverted, handed off to a stub, or ends without a new `done` card. Update the line "The step-1 small-fix verifier and step-9 after-done verifier post no progress line (for a small fix the lead posts it, step 1)" to include step-9 after-done fixes.
  - "Making the pull request mergeable" steps 6 and 7: when starting a repair or non-fast-forward merge re-verification, instruct the lead to post `progress` (`stage: 'verify', pass: <attempt>, phase: 'checking'`) when starting the repair verifier and `phase: 'clean'` once it passes (and retract it if step 4's missed-merge stub ends the wait without `done`).
- **`docs/guide/`** (required by `CONTRIBUTING.md`):
  - `docs/guide/cards.md`: update the pinned-cards description (around line 37) to state that `progress` unpins automatically when `Done` or `Merged` lands.
  - `docs/guide/threads.md`: update the "Needs you" section (around line 25) to remove merged pull request notices from Needs you and include waiting root (`sudo`) commands.
  - `docs/guide/README.md`: update any affected index text or `Source:` line references if shifted.

### 6. Non-goals

- Redesigning the visual layout of the sidebar, thread page, Projects page, or Agents page beyond the header status badge and consistent labels/tones.
- Adding slugless small fixes to the Projects page's feature stage columns (Projects Work remains planned features with a `slug`, while Needs you covers all threads).
- Background-polling GitHub for archived standalone (non-package) threads whose PRs merge after archive (`pollMerged` keeps its `!thread.archived || thread.package_of` boundary to avoid unbounded GitHub polling).
- Changing `PLAN.md`'s `status:` state-machine values or verification level behavior (`full`, `quick`, `skip`).
- Changing `threads.js` search/sort/collapsible project features (owned by `e082234c5c05`).

### 7. Validation commands

Targeted tests per area (whole-suite / full run is run by the pusher before push):
- `node --test viewer/test/app-status.test.js`
- `node --test viewer/test/app-thread-list.test.js`
- `node --test viewer/test/app-hub.test.js`
- `node --test viewer/test/app-done-gate.test.js`
- `node --test viewer/test/app-auto-merge.test.js`
- `node --test viewer/test/app-packages.test.js`
- `node --test viewer/test/app-agents.test.js`
- `node --test viewer/test/assistant.test.js`
- `npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-threads.spec.js viewer/test/app-views.spec.js --project=chromium`

Test coverage assignments:
1. **`viewer/test/app-status.test.js`** (new unit test file for `viewer/app/status.js`):
   - Planned build with `PLAN.md` `status: done` + `progress` `verify/clean`, no `done` card → `Verified` (not `Done`).
   - Planned build in `skip` mode with `PLAN.md` `status: done` + `progress` `build`, no `done` card → `Building` (not `Done`).
   - Accepted `done` card → `Done` (`green`); retracted, replaced, or pre-import `done` card → ignored.
   - Imported handoff with `imported.stage === 'done'` and `imported.pr_url` → `Done`, then `Merged` on `merge_noticed_url` or post-import `merged` card, and active after-done progress overrides to `Building`/`Verifying`/`Verified`.
   - Merged single-repo and multi-repo (using primary-repo PR selection) → `Merged` (`green`), `needs_you: false` even with unanswered `merged` card.
   - Waiting `sudo` card → `needs_you: true` (`amber`).
   - After-done fix posting newer `progress` (`build` / `verify/checking` / `verify/clean`) → `Building` / `Verifying` / `Verified`, and retracting that `progress` card returns to `Done`.
   - `isWorking` returns `true` when any live non-lead session (sub-lead/verifier/reviewer/mapper) has `turn_ended === false`.
2. **`viewer/test/app-hub.test.js` & `viewer/test/app-thread-list.test.js`**:
   - `done` and `merged` cards unpin `progress`, `shownPins` hides stale `pinned.progress` on already-finished threads, and `retract` accepts `progress`.
   - `Hub.chat` calling `readStatusLocked` when `PLAN.md` changed does not deadlock; remote `readStatus`/`currentStatus`/`PUT /threads/:id/verification` do not read local disk.
   - Multi-repo after-done `done` card preserves already-merged sibling `pr_states`.
   - `/threads?view=list` returns canonical `status` while keeping legacy `progress_stage` backwards-compatible.
3. **`viewer/test/app-auto-merge.test.js` & `viewer/test/app-packages.test.js` & `viewer/test/app-agents.test.js`**:
   - `auto-merge.js` calls tracked `hub.triggerMergePoll()` on `outcome: 'merged'` and ignores retracted/pre-import unverified `done` cards.
   - Multi-repo `pollMerged` does not fire `memberEvent('merged')` on partial merge, and fires it once all PRs merge.
   - `agents.js` uses canonical status for small fixes and excludes `merged` cards from `'needs-you'`.
4. **Browser tests (`viewer/test/helpers/app-views-setup.js`, `viewer/test/app-threads.spec.js`, `viewer/test/app-views.spec.js`)**:
   - Update `app-views-setup.js` so the `Done` fixture has a `done` card (matching the new rule) and add `Verified` and `Merged` fixtures.
   - Verify sidebar reads `t.status` from `/threads?view=list` without `/features`, preserves archived planned thread stage, and does not turn merged threads amber.
   - Verify thread page unpins `progress` on `done` and displays the header status badge.
   - Verify Projects groups `Verified` and `Merged`, excludes `merged` from active totals and Needs you, and renders human-readable `KIND` labels.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| Archived standalone (non-package) threads whose PR merges after archive remain at `Done` rather than flipping to `Merged`. | Polling GitHub indefinitely for every archived thread would create unbounded background `gh` API traffic. `pollMerged` keeps its `!thread.archived || thread.package_of` boundary; archived threads retain their accurate status from archive time. | review-round-1 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-02

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | After-done progress flow has no exit when a fix produces no new `done` card (drop/revert, stub, check failure). | upheld | Added `progress` to `RETRACTABLE` in `card.js` + `cards-lead.md` (Decision 14) and updated Spec §5 (`lead.md` step 9) to retract active `progress` on drop/abort. |
| intent | minor | Spec §2's `addCard` `tasks` preservation when sub-lead stops being live reaches past IDEA.md. | upheld | Removed from Spec §2. |
| intent | minor | Spec §3's `listThreads` lock refactor is outside IDEA.md and adds concurrency risk. | upheld | Removed lock refactor from Spec §3; kept existing lock structure with lock-free `readStatusLocked`. |
| intent | minor | Archived standalone thread whose PR merges after archive stays `Done`. | accepted-risk | Recorded in Accepted Risks and Spec §6 Non-goals to avoid unbounded GitHub polling for archived threads. |
| intent | minor | `docs/guide/` update was conditional ("if needed") and missed `docs/guide/cards.md:37`. | upheld | Made `docs/guide/cards.md`, `docs/guide/threads.md`, and `docs/guide/README.md` definite items in Spec §5. |
| intent | minor | Spec §7 required `status.js` unit tests without naming the file or validation command. | upheld | Added `viewer/test/app-status.test.js` to Spec §7 and assigned all tests to exact files/commands. |
| mechanics | blocking | Calling `currentStatus` from `Hub.chat` deadlocks when `PLAN.md` changes (`Hub.chat` already holds `withThread`). | upheld | Added lock-free `readStatusLocked` for callers holding `withThread` (`chat.js`, `listThreads`, `routes.js`) in Spec §3. |
| mechanics | blocking | Projects projection still requires `thread.slug`, excluding small fixes. | downgraded | Downgraded to minor: Projects' Work board is planned features (`f.slug` in `views.js:46`, `projects.js:327`), while Needs you covers all threads. Clarified explicitly in Spec §3 and §6 Non-goals. |
| mechanics | blocking | Targeted Playwright command fails from repo root with `Project(s) "chromium" not found`. | upheld | Fixed validation command in Spec §7 to pass `--config viewer/playwright.config.js` (verified with `--list`). |
| mechanics | major | After-done fix has no exit to `Done` on drop/revert/other terminal paths. | upheld | Same fix as intent #1: made `progress` retractable and updated `lead.md` step 9 + missed-merge stub. |
| mechanics | major | PR-readiness repair (`Making the pull request mergeable` steps 6–7) can keep showing `Verified` while repairing. | upheld | Updated Spec §5 (`lead.md` steps 6–7) to post `verify/checking` and `verify/clean` progress during repair/merge re-verification. |
| mechanics | major | Already-finished threads keep stale `pinned.progress` after upgrade. | upheld | Updated Spec §3 (`chat.js` `shownPins`) to omit `pinned.progress` whenever superseded by `done`/`merged` or imported `done`. |
| mechanics | major | Imported handoff with `imported.stage === 'done'` and `imported.pr_url` shows `Building` and cannot show `Merged`. | upheld | Added `doneBoundary(thread)` in Spec §1 handling `imported.stage === 'done'` and `imported.pr_url`. |
| mechanics | major | Fire-and-forget `pollMerged(hub)` from `auto-merge.js` bypasses hub merge-poll guard and shutdown tracking. | upheld | Added tracked `hub.triggerMergePoll()` with in-flight guard and single rerun flag in Spec §2. |
| mechanics | major | Multi-repo `pollMerged` calls `memberEvent('merged')` even after saving a partial merge. | upheld | Fixed in Spec §2: return `true` from `withThread` only on full merge commit and gate `memberEvent('merged')` on it. |
| mechanics | major | Archived standalone thread can stay `Done` if its PR merges after archive. | accepted-risk | Same as intent #4: recorded in Accepted Risks and Spec §6 Non-goals. |
| mechanics | major | `PUT /threads/:id/verification` (`routes.js:895-905`) still reads remote `worktree` on hub, disagreeing with `chat.js`. | upheld | Updated Spec §3 to use the same remote-safe `readStatus` check in both `chat.js` and `routes.js`. |
| mechanics | minor | Multi-repo `isMerged` assumed `prs[0]` instead of reusing `handoff.donePr(thread)` primary-repo selection. | upheld | Updated Spec §1 (`doneBoundary`) to reuse `handoff.donePr(thread)`. |
| mechanics | minor | Payload changes contradicted existing test assertions/fixtures (`app-thread-list.test.js`, `app-views-setup.js`, `assistant.test.js`). | upheld | Preserved legacy `progress_stage` semantics in Spec §3 and specified explicit fixture/test updates in Spec §7. |
| mechanics | minor | `assistant-actions.js:52` calls `views.addNeeds`. | upheld | Kept `views.addNeeds` as a delegating wrapper around `status.collectNeeds` in Spec §3. |
| mechanics | minor | Adding `merged` to `STAGES` makes merged threads count as active in `projects.js:175-182`. | upheld | Updated Spec §4 to exclude both `'done'` and `'merged'` from active counts. |
| mechanics | minor | Guide edit was conditional and missed `docs/guide/threads.md:25` and `docs/guide/cards.md:35-43`. | upheld | Same as intent #5: made both guide files + `docs/guide/README.md` definite Spec items in Spec §5. |

### Round 2 — 2026-12-02

**Lanes:** pending start.

**Changed since Round 1:**
- Spec §1: Added `doneBoundary(thread)` (handles `imported.stage === 'done'` and `imported.pr_url`, reuses `handoff.donePr(thread)` for multi-repo primary PR selection).
- Spec §2: Added `progress` to `RETRACTABLE` in `card.js`; removed `addCard` `tasks` preservation; replaced fire-and-forget `pollMerged` with tracked `hub.triggerMergePoll()`; gated `memberEvent('merged')` on full multi-repo merge commit.
- Spec §3: Added lock-free remote-safe `readStatusLocked` for `Hub.chat`, `listThreads`, and `PUT /threads/:id/verification` (fixing deadlock and remote disagreement); removed `listThreads` lock refactor; kept `views.addNeeds` delegating wrapper; hid stale `pinned.progress` in `chat.js` `shownPins`; preserved legacy `progress_stage` compatibility; clarified Projects stage columns remain planned features.
- Spec §4: Excluded both `'done'` and `'merged'` from Projects active counts.
- Spec §5: Added `progress` retract rules in `cards-lead.md` and `lead.md` step 9 / missed-merge stub; added repair progress transitions in `lead.md` steps 6–7; made `docs/guide/cards.md`, `docs/guide/threads.md`, and `docs/guide/README.md` definite Spec items.
- Spec §6 & Accepted Risks: Documented archived standalone thread post-archive merge boundary and Projects planned-features scope.
- Spec §7: Fixed Playwright command with `--config viewer/playwright.config.js`; added `viewer/test/app-status.test.js` and explicit test/fixture assignments.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- 2026-12-02: Created PLAN.md after mapper completed (`4cbf50372`). Messaged `wc-e082234c5c05-lead` about sidebar/status overlap.
- 2026-12-02: Settled Q1–Q3 and overlap with `e082234c5c05`. Completed final Spec and moved status to `ready-for-review`.
- 2026-12-02: Triaged Round 1 (22 findings: 19 upheld, 1 downgraded, 2 accepted-risk). Updated Spec and launched Round 2.
