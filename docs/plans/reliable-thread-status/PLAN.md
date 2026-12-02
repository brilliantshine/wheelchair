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
| 5 | Do not read remote thread `worktree` paths via local `fs.readFile` (`views.js`, `chat.js`); use `last_status` and trigger `remote-plan.refresh()` from `/features` as well. | Fixes remote-machine status lag and avoids spurious local `ENOENT` reads. | defaulted |
| 6 | Bring `Agents`, `Package` roadmap, and archived threads onto the same canonical status (giving `Review` and `Verified` accent tone in the roadmap, and preserving archived threads' last status). | Fixes cross-page drift where small fixes showed `Idea` on Agents and archived planned threads lost their stage. | defaulted |
| 7 | Refresh merge state immediately after `auto-merge.js` merges a PR and preserve already-merged sibling PR states on multi-repo after-done `done` cards. | Avoids up to 60s lag after auto-merge and avoids already-merged sibling PRs reverting to `Ready`. | defaulted |
| 8 | Treat any live active session in a thread (lead, sub-lead, worker, verifier, reviewer, mapper, designer, researcher with active turn) as working for the sidebar pulsing indicator. | Prevents threads from looking idle while sub-leads, verifiers, reviewers, or mappers are actively running. | defaulted |
| 9 | Skip designer mockups for this feature. | Visible changes are status labels, existing dot/badge styles, and clearing stale progress bars—no new screen layouts. | defaulted |
| 10 | Switch to `Done` only when a current `done` card is accepted; show `Verified` once verification passes (for both planned builds and small fixes) and keep showing `Verified` while the PR is pushed and checked (`skip` mode stays `Building` until `done`). | Prevents planned threads from turning green `Done` before PR checks pass, and gives planned builds parity with small fixes for `Verified`. `PLAN.md` still commits `status: done` before push for the PR and state-machine contract. | user |
| 11 | Show `Merged` everywhere (sidebar, thread header, Projects, Agents, package roadmap) once a thread's PR(s) merge, and do not count unanswered `merged` cards in "Needs you". | Merged work is finished, not blocked on a decision; the "Pull request merged" card remains in the thread with Archive / Keep it without turning the thread amber. | user |
| 12 | Unpin the progress bar when a `done` card is accepted (and on merge), add a status badge to the thread header, and let after-done fixes show active `Building`/`Verifying`/`Verified` status until the new `done` card lands. | Removes stale banners after completion, keeps the thread page consistent with the sidebar, and makes after-done fixes visibly active instead of stuck on `Done`. | user |
| 13 | Overlap with e082234c5c05: keep the threads sidebar status updates in this plan; e082234c5c05 was not yet planning or editing the threads sidebar when answered (overlap card 020cec48-8e4c-45e0-bd8c-f9d7eee005cf) | Unifying server-computed status and wiring `viewer/pages/threads.js` to read it first gives `e082234c5c05` a single canonical status field to filter on when it starts planning. | user |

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
- `isMerged(thread, doneCard)`:
  - Returns `false` if `!doneCard`.
  - Computes `doneAt = Date.parse(doneCard.created_at || doneCard.at) || 0` and `importAt = thread.imported?.at ? Date.parse(thread.imported.at) : 0`.
  - For multi-repo (`Array.isArray(doneCard.prs) && doneCard.prs.length > 0`):
    - Returns `true` if `thread.merge_noticed_url` matches the primary/done PR URL (`doneCard.prs[0]?.pr_url`) AND no newer non-retracted `done` card exists (i.e. `doneCard` is `currentDone(thread)` and `thread.merge_noticed_at && Date.parse(thread.merge_noticed_at) >= doneAt`), OR if `thread.pr_states_head === doneCard.head` and every `pr` in `doneCard.prs` has `thread.pr_states?.[pr.pr_url] === 'MERGED'`, OR if a non-retracted `merged` card exists with `Date.parse(c.created_at || c.at) >= Math.max(doneAt, importAt)`.
  - For single-repo:
    - Returns `true` if `(doneCard.pr_url && thread.merge_noticed_url === doneCard.pr_url)` OR a non-retracted `merged` card exists with `Date.parse(c.created_at || c.at) >= Math.max(doneAt, importAt)`.
- `activeProgress(thread, doneCard)`:
  - Finds the latest non-replaced, non-retracted `progress` card (`thread.pinned?.progress` if present and `!replaced && !retracted_at`, otherwise last matching card in `thread.cards`).
  - If `!doneCard`, returns that progress card (or `null`).
  - If `doneCard` exists, returns that progress card **only if** `Date.parse(progress.created_at || progress.at) > Date.parse(doneCard.created_at || doneCard.at)` (representing an active after-done fix). Otherwise returns `null`.
- `progressStage(progress)`:
  - Returns `null` if `!progress`.
  - `progress.stage === 'verify'`: `progress.phase === 'clean'` → `{ key: 'verified', label: 'Verified' }`, else `{ key: 'verifying', label: 'Verifying' }`.
  - `!progress.stage || progress.stage === 'build'` → `{ key: 'building', label: 'Building' }`.
  - `progress.stage === 'review'` → `{ key: 'review', label: 'Review' }`.
  - Otherwise `null`.
- `resolveThreadStatus(thread, planStatus)`:
  - Uses `doneCard = currentDone(thread)` (from `viewer/app/cards.js`, updated so `currentDone` also filters `!card.replaced`).
  - Computes `needs = collectNeeds(thread)`, `needs_you = needs.length > 0`, `working = isWorking(thread)`.
  - For `special(thread)` (assistant / project lead), package coordinator (`Boolean(thread.package)`), or unopened stub (`thread.stub && !(thread.sessions || []).length`): returns `{ key: null, label: null, group: null, tone: needs_you ? 'amber' : '', needs_you, working, merged: false, done: false, plan_status: null }`.
  - Otherwise computes `merged = isMerged(thread, doneCard)`, `prog = activeProgress(thread, doneCard)`, `pStage = progressStage(prog)`.
  - Stage precedence:
    1. If `merged`: `{ key: 'merged', label: 'Merged', group: 'merged' }`.
    2. Else if `doneCard && pStage` (after-done fix in progress on an open PR): `{ key: pStage.key, label: pStage.label, group: pStage.key === 'verified' ? 'verified' : pStage.key }`.
    3. Else if `doneCard`: `{ key: 'done', label: 'Done', group: 'done' }`.
    4. Else (no current `done` card yet — both planned builds and small fixes):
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
  - Returns `{ key, label, group, tone, needs_you, working, merged, done: Boolean(doneCard), plan_status: planStatus || null }`.

### 2. Cards, unpinning, `currentDone`, and merge refresh (`viewer/app/cards.js`, `viewer/app/threads.js`, `viewer/app/auto-merge.js`)

- **`viewer/app/cards.js`**:
  - `currentDone(thread)`: also filter `!card.replaced` alongside `!card.retracted_at` and the `imported.at` cutoff.
  - When `addCard` records a `done` card (or in `handleCard` when `card.kind === 'done'`):
    - Delete `thread.pinned.progress` so the stale `Verified`/`Building` progress bar unpins immediately.
    - For multi-repo threads (`Array.isArray(card.prs)`): if `thread.pr_states` already records `'MERGED'` for any `pr_url` still present in `card.prs`, preserve those `'MERGED'` entries in `thread.pr_states` (dropping URLs not in `card.prs`) and set `thread.pr_states_head = card.head` so already-merged sibling PRs do not revert to `Ready` while waiting for the next `pollMerged`.
  - When `addCard` records a `merged` card: delete `thread.pinned.progress`.
  - In `addCard` for `progress` (`stage === undefined || stage === 'build'`): when a lead posts a `build` progress card omitting `tasks` while `old` is an active `build` progress card with `Array.isArray(old.tasks)` (e.g. updating `choice_waiting`), preserve `old.tasks`, `old.done`, `old.total`, and `old.machines` even if the sub-lead just stopped being `live`.
- **`viewer/app/auto-merge.js`**:
  - After `auto-merge.js` records `outcome: 'merged'` (single-repo or multi-repo), trigger `require('./threads.js').pollMerged(hub).catch(() => {})` immediately (fire-and-forget) so the `merged` card, `merge_noticed_url`, and package member event update promptly without waiting up to 60 seconds.
  - In `auto-merge.js`'s check for unverified done cards (`thread.cards.some(c => c.kind === 'done' && ...)`), filter `!c.retracted_at && !c.replaced` and respect `imported.at`.
- **`viewer/app/threads.js`**:
  - In `pollMerged`: when marking a thread merged, also `delete current.pinned.progress`.

### 3. Server endpoints and remote plan reads (`viewer/app/views.js`, `viewer/app/routes.js`, `viewer/app/chat.js`, `viewer/app/agents.js`, `viewer/app/packages.js`, `viewer/app/API.md`)

- **Remote `PLAN.md` safety (`viewer/app/views.js`, `viewer/app/chat.js`)**:
  - `currentStatus(hub, snapshot)` checks `await require('./remote-plan.js').isRemote(hub, snapshot)` before reading local `fs.readFile`; for remote threads it returns `snapshot.last_status` without attempting a local filesystem read, and `features(hub)` triggers `require('./remote-plan.js').refresh(hub, thread)` for remote threads (just like `listThreads` does).
  - `chat.js` skips local `fs.readFile` for `verification_locked` when the thread is remote, falling back to `thread.last_status`.
- **`GET /wheelchair/api/features` (`viewer/app/views.js`)**:
  - Uses `collectNeeds(thread)` from `viewer/app/status.js` (so `merged` is excluded and waiting `sudo` is included).
  - Output adds `verified: []` and `merged: []` alongside `idea`, `planning`, `review`, `building`, `verifying`, `done`, `needs`.
  - For each eligible planned thread (`thread.slug`, non-archived, non-special, non-unopened-stub), computes `planStatus = await currentStatus(hub, thread)` and `resolved = resolveThreadStatus(thread, planStatus)`.
  - Places `{ id: thread.id, project: thread.project, slug: thread.slug, status: resolved.key || 'idea', label: resolved.label || 'Idea', plan_status: planStatus || null }` into `output[resolved.group || 'idea']`.
- **`GET /wheelchair/api/threads?view=list` (`viewer/app/routes.js`)**:
  - Stop wrapping every thread unconditionally in `hub.withThread` on read: read snapshots first (as `views.features` does), and acquire `hub.withThread` only when `discoverSlug(snapshot, hub)` finds a new slug to save (or when `currentStatus` sees a changed local `PLAN.md` status to persist).
  - Compute `planStatus = summary.slug ? await currentStatus(hub, thread) : null` and `status = resolveThreadStatus(thread, planStatus)`.
  - Include `status` (the full resolved status object `{ key, label, group, tone, needs_you, working, merged, done, plan_status }`) on every returned thread summary.
  - Keep `done_card: status.done` (now backed by `currentDone`, excluding retracted/replaced/pre-import done cards) and `progress_stage` (backed by `activeProgress`/`progressStage`, populated whenever active progress exists) for backwards compatibility.
- **`GET /wheelchair/api/threads/:id/chat` (`viewer/app/chat.js`)**:
  - Include `status: resolveThreadStatus(thread, planStatus)` on the response's `thread` object (using `currentStatus` for local planned threads or `thread.last_status` for remote ones).
- **`GET /wheelchair/api/agents` (`viewer/app/agents.js`)**:
  - Compute `stages[thread.id]` using `resolveThreadStatus(thread, planStatus).key || 'idea'` (so small fixes show `building`/`verifying`/`verified`/`done`/`merged` instead of `idea`, and planned threads show `verified`/`merged` consistently).
  - Use `collectNeeds(thread)` for `'needs-you'` session state so unanswered `merged` cards no longer mark a live lead `'needs-you'`.
- **`viewer/app/packages.js`**:
  - Use `currentDone(t)` (not raw `!c.replaced`) and `resolveThreadStatus` when computing package member status so retracted/pre-import done cards do not mark members Done and `Verified`/`Merged` match the rest of the app.
- **`viewer/app/API.md`**:
  - Document the canonical `status` object on `/threads?view=list` and `/threads/:id/chat`, and the `verified` and `merged` arrays on `/features`.

### 4. Client pages (`viewer/pages/threads.js`, `viewer/pages/thread.js`, `viewer/pages/projects.js`, `viewer/pages/agents.js`)

- **Thread sidebar (`viewer/pages/threads.js`)**:
  - Read stage, dot tone, `needs_you`, and `working` directly from `t.status` returned by `/threads?view=list` (with graceful fallback to existing `stages`/`waiting` fields if an older payload lacks `t.status`).
  - No longer fetch `/features` inside `threads.js` `poll()` just to populate stage labels or `needs you` (eliminates split-request inconsistency and `/features`-failure blank-outs).
  - Add a monotonic poll sequence counter (`pollSeq`) so out-of-order responses are ignored.
  - Archived threads render their `t.status.label` and tone normally instead of going blank.
  - Package member rows use the same canonical `member.status.label` (preserving `On another machine` / `Archived` / `Merged` overrides from `item.state`).
  - Working pulse (`dotmark ... working`) uses `t.status.working` (pulsing when any live session in the thread is active, not only the lead).
- **Thread page (`viewer/pages/thread.js`)**:
  - Add a compact status badge in `renderHead()` (inside `.thread-title-line`, right after the title / lead chip, for non-special, non-package-coordinator threads when `t.status?.label` is non-null): `<span class="badge status-badge ...">`, styled with `good` for `done`/`merged`, `warn` when `t.status.needs_you`, or default/accent for active stages (`Idea`, `Planning`, `Review`, `Building`, `Verifying`, `Verified`). Include `t.status` in `headSignature()` so header updates re-render immediately when status changes.
  - Package Roadmap (`renderPinned`): use the canonical member status (`member?.status?.label`) with consistent precedence, and apply accent tone to `'Review'` and `'Verified'` as well as `'Planning'`, `'Building'`, `'Verifying'` (and green/`good` for `'Done'` and `'Merged'`).
- **Projects page (`viewer/pages/projects.js`)**:
  - Add `['verified', 'Verified']` (between `Verifying` and `Done`) and `['merged', 'Merged']` (after `Done`) to `STAGES`. Apply the `DONE_SHOWN` collapse toggle to both `done` and `merged` groups (independently toggleable).
  - Update `KIND` to `{ question: 'Question', needs: 'Needs you', approval: 'Plan approved', reach: 'Cross-project', permit: 'Pull request', command: 'Run command', sudo: 'Run as root', merged: 'Merged' }`.
  - Display human-readable `item.label || item.status` on feature cards (falling back to `Waiting on you` when in `features.needs`).
- **Agents page (`viewer/pages/agents.js`)**:
  - Support `verified` (`Verified`) and `merged` (`Merged`) in stage labels so Agents matches the sidebar and Projects.

### 5. Protocol & guide updates (`protocol/app/lead.md`, `protocol/app/cards.md`, `docs/guide/`)

- **`protocol/app/lead.md`** (step 9, After done, `OPEN` fix path):
  - Instruct the lead to post `progress` cards during an after-done fix (`stage: build`, `done: 0`, `total: 1` when starting; `stage: verify`, `pass: <attempt>`, `phase: checking` when its verifier starts; `phase: clean` once verified), matching the small-fix progress flow so the UI visibly tracks after-done fixes instead of staying on `Done`.
  - Update the sentence in `lead.md` ("The step-1 small-fix verifier and step-9 after-done verifier post no progress line (for a small fix the lead posts it, step 1)") to note that the lead posts the progress line for both small fixes and step-9 after-done fixes.
- **`protocol/app/cards.md`** (`progress` section):
  - Note that the pinned progress card is unpinned automatically when a `done` or `merged` card is accepted.
- **`docs/guide/`**:
  - Check `docs/guide/cards.md` (and `docs/guide/README.md`) and update the "Needs you" / card description if needed to clarify that merged pull request notices do not flag "Needs you" and that threads show `Verified`, `Done`, and `Merged`.

### 6. Non-goals

- Redesigning the visual layout of the sidebar, thread page, Projects page, or Agents page beyond the header status badge and consistent labels/tones.
- Changing `PLAN.md`'s `status:` state-machine values or verification level behavior (`full`, `quick`, `skip`).
- Changing `pollWaiting` or `threads.js` search/sort/collapsible project features (those belong to `e082234c5c05`).

### 7. Validation commands

Targeted tests per area (whole-suite / full run is run by the pusher before push):
- `node --test viewer/test/app-thread-list.test.js`
- `node --test viewer/test/app-hub.test.js`
- `node --test viewer/test/app-done-gate.test.js`
- `node --test viewer/test/app-auto-merge.test.js`
- `node --test viewer/test/app-packages.test.js`
- `node --test viewer/test/app-agents.test.js`
- `npx --prefix viewer playwright test viewer/test/app-threads.spec.js viewer/test/app-views.spec.js --project=chromium`

New/updated tests required:
1. Unit tests for `viewer/app/status.js` covering:
   - Planned build with `PLAN.md` `status: done` and `progress` `verify/clean` but no `done` card → `Verified` (not `Done`).
   - Planned build in `skip` mode with `PLAN.md` `status: done` and `progress` `build` but no `done` card → `Building` (not `Done`).
   - Planned build and small fix with accepted `done` card → `Done` (green), and `thread.pinned.progress` cleared.
   - Retracted or pre-import `done` card → ignored (`done: false`, not `Done`).
   - Merged single-repo and multi-repo threads → `Merged` (green), `needs_you: false` even with unanswered `merged` card.
   - Waiting `sudo` card → `needs_you: true` (`amber`).
   - After-done fix posting a newer `progress` (`build` / `verify/checking` / `verify/clean`) → `Building` / `Verifying` / `Verified` until new `done` card lands.
   - `isWorking` returns `true` when a sub-lead/verifier/reviewer/mapper has an active turn even when lead's turn ended.
   - Remote thread `currentStatus` does not read local disk and uses `last_status`.
   - Multi-repo after-done `done` card preserves already-merged sibling `pr_states`.
   - `auto-merge.js` triggers immediate merge refresh on `outcome: 'merged'`.
2. Browser tests (`app-threads.spec.js` and `app-views.spec.js`) verifying:
   - Thread sidebar displays `Verified`, `Done`, and `Merged` from `/threads?view=list` without depending on `/features`, preserves archived planned thread stage, and does not turn merged threads amber.
   - Thread page unpins the progress bar on `done` and displays the header status badge.
   - Projects page groups `Verified` and `Merged` properly, does not put `merged` in Needs you, and renders human-readable `KIND` labels.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-02

**Lanes:** pending start.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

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
