---
slug: reliable-thread-status
date: 2026-12-02
implemented-by: standard / gpt-6.1-terra (T1–T6)
verified-by:
  - round: 1
    lane: claude / claude-opus-5-5
    checks: standard / gpt-6.1-terra
    commit: 9a070026dd6bcfaecb79d9b1abf4cbdb7e646120
    verdict: FAIL (1 gap — conversationRow needs count)
  - round: 2
    lane: claude / claude-opus-5-5
    checks: gpt / gpt-6.1-terra + gpt-6.2-sol
    commit: 93360a7cfe6eb2e4e6a1dfacb92aff9de5f64df1
    verdict: PASS (full-run found 7 non-baseline failures -> Remediation 2)
  - round: 3
    lane: claude / claude-opus-5-5
    checks: gpt / gpt-6.1-terra + gpt-6.2-sol
    commit: f02610ae6eeeedad2b6dad2cffd5405db4437dc3
    verdict: FAIL (1 gap — docs/guide/handoffs.md:27 threads.js citations)
  - round: 4
    lane: claude / claude-opus-5-5
    checks: gpt / gpt-6.1-terra + gpt-6.2-sol
    commit: 0d88ef5a0a5e6a147e553b2b4b31336b4deaa5b9
    verdict: PASS
---

# Completion Report — Reliable thread status across the app

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| §1 Canonical status resolver (`collectNeeds`, `isWorking`, `doneBoundary`, `isMerged`, `activeProgress`, `progressStage`, `resolveThreadStatus`) | this run | `viewer/app/status.js:6-119` | `node --test viewer/test/app-status.test.js` |
| §1 Precedence rules (reopened `planning` ahead of stale `review` progress; `Verified` on `verify/clean` without `done`; `Building` on `skip` mode `PLAN.md` `done`; `Done` only on accepted `done` or `imported.stage === 'done'`; `Merged` on `isMerged`; active after-done `progress` overrides `Done`/`Merged`; waiting `sudo` in `collectNeeds`; unanswered `merged` excluded from `needs_you`) | this run | `viewer/app/status.js:6-119` | `node --test viewer/test/app-status.test.js` |
| §2 `card.js`: add `'progress'` to retractable kinds | this run | `viewer/app/card.js:313-314` | `node --test viewer/test/app-hub.test.js` |
| §2 `cards.js`: `currentDone` filters `!card.replaced`; unpin `progress` on `done` or `merged`; preserve `'MERGED'` sibling `pr_states` on multi-repo `done` | this run | `viewer/app/cards.js:98-102,122-128` | `node --test viewer/test/app-status.test.js viewer/test/app-done-gate.test.js viewer/test/app-hub.test.js` |
| §2 `handoff.js`: `donePr`/`multiDone` exclude `!card.retracted_at` | this run | `viewer/app/handoff.js:145-155` | `node --test viewer/test/app-status.test.js` |
| §2 `hub.js`: tracked `hub.triggerMergePoll()` with single follow-up `mergePollRerun` and shutdown wait | this run | `viewer/app/hub.js:126,138-140,339-354` | `node --test viewer/test/app-merged.test.js` |
| §2 `auto-merge.js`: call `hub.triggerMergePoll()` on `outcome: 'merged'` (single & multi-repo); filter retracted/replaced/pre-import `done` cards in Gate 6 | this run | `viewer/app/auto-merge.js:38,111,137` | `node --test viewer/test/app-auto-merge.test.js` |
| §2 `threads.js`: `archive` refreshes `last_status` before `/v1/archive` (local `readStatus` and remote one-shot `/v1/plan-files`); `pollMerged` uses `doneBoundary`, gates `memberEvent('merged', { force: true })` on full merge commit, and unpins `progress` | this run | `viewer/app/threads.js:266-310,670-740` | `node --test viewer/test/app-merged.test.js viewer/test/app-packages.test.js` |
| §2 `packages.js`: `memberEvent` `{ force = false }` for full-merge completion; `doneBoundary`/`resolveThreadStatus` for member status | this run | `viewer/app/packages.js:55-68,90-125` | `node --test viewer/test/app-packages.test.js` |
| §3 `views.js`: remote-safe `readStatus` with one-shot local archived-branch `git show` fallback (`''` sentinel); lock-free `readStatusLocked` (`{ mutable = false }`) without mutating frozen snapshots; `addNeeds` delegating to `status.collectNeeds`; `features()` returning `verified` and `merged` buckets using `resolveThreadStatus` | this run | `viewer/app/views.js:40-217` | `node --test viewer/test/app-hub.test.js viewer/test/app-thread-list.test.js viewer/test/assistant.test.js` |
| §3 `routes.js`: `listThreads` uses `readStatusLocked` + attaches canonical `status` while keeping legacy `progress_stage`; `PUT /threads/:id/verification` uses `readStatusLocked(hub, thread, { mutable: true })` | this run | `viewer/app/routes.js:858-875,900` | `node --test viewer/test/app-thread-list.test.js viewer/test/app-hub.test.js` |
| §3 `chat.js`: `shownPins` omits stale `pinned.progress` on finished threads; `chat()` uses `readStatusLocked` and includes canonical `thread.status` | this run | `viewer/app/chat.js:82-98,152-173` | `node --test viewer/test/app-hub.test.js` |
| §3 `agents.js`: uses `collectNeeds` and `resolveThreadStatus` (`stage: null` when no stage instead of `'idea'`; excludes `merged` from `'needs-you'`; exposes `verified`/`merged` on leads and `package_items`) | this run | `viewer/app/agents.js:5,135-145` | `node --test viewer/test/app-agents.test.js` |
| §3 `viewer/app/API.md`: document `status` on `/threads?view=list` and `/threads/:id/chat`, `verified`/`merged` on `/features`, and `stage: null`/`verified`/`merged` on `/agents` | this run | `viewer/app/API.md:45-65,179-190` | Diff review (T3) |
| §4 `viewer/pages/threads.js`: read stage/tone/`needs_you`/`working` from `t.status`, remove `/features` fetch from `poll()`, add `pollSeq` guard, preserve archived stage, update package members and `conversationRow` (without touching search/sort/collapsible UI) | this run | `viewer/pages/threads.js:68-150,309-335` | `npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-threads.spec.js --project=chromium` |
| §4 `viewer/pages/thread.js`: compact header `.status-badge` in `renderHead()` + `t.status` in `headSignature()`; canonical package roadmap labels/tones | this run | `viewer/pages/thread.js:418-425,2094-2100,2184` | `npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-threads.spec.js --project=chromium` |
| §4 `viewer/pages/projects.js`: add `verified` and `merged` to `STAGES`, independent `DONE_SHOWN` toggle for `done`/`merged`, exclude both from active counts, human-readable `KIND` labels and `item.label` | this run | `viewer/pages/projects.js:12-20,175-185,360-385` | `npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-views.spec.js --project=chromium` |
| §4 `viewer/pages/agents.js`: support `verified`/`merged` in lead entries and `itemLabel`, omit stage prefix when `l.stage` is null, render `'Not started'` for `open` package items with null stage | this run | `viewer/pages/agents.js:52,159` | `npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-views.spec.js --project=chromium` |
| §5 `protocol/app/cards-lead.md`, `protocol/app/cards.md`, `protocol/app/lead.md`: retractable `progress`, auto-unpin on `done`/`merged`, after-done fix progress lifecycle, PR repair progress transitions (single & multi-repo, `skip` mode), restart-recovery retraction, and Mockups review-progress retraction | this run | `protocol/app/cards-lead.md`, `protocol/app/cards.md:86-95`, `protocol/app/lead.md:606-615,762-780,860-875,1074-1090` | `node --test viewer/test/protocol-rules.test.js` |
| §5 `docs/guide/`: update `cards.md`, `threads.md`, `pull-requests.md`, check `README.md`, and script-remap all shifted `Source:` citations from merge-base | this run | `docs/guide/cards.md`, `docs/guide/threads.md`, `docs/guide/pull-requests.md` (+ 10 remapped guide files) | `node --test viewer/test/protocol-rules.test.js` + `difflib` remap script (`docs/plans/reliable-thread-status/reports/T6.md`) |
| §7 Unit and browser tests (`app-status.test.js`, `app-thread-list.test.js`, `app-hub.test.js`, `app-done-gate.test.js`, `app-merged.test.js`, `app-auto-merge.test.js`, `app-packages.test.js`, `app-agents.test.js`, `assistant.test.js`, `protocol-rules.test.js`, `app-views-setup.js`, `app-threads.spec.js`, `app-views.spec.js`) | this run | `viewer/test/app-status.test.js` and updated test files | See Validation evidence below |

## Deviations from plan

None.

## Routers

- `viewer/AGENTS.md:21`: added `app/status.js` ("Canonical thread status, action needs, working state and finished boundaries.") to the `viewer/` directory router table. No other directory gained or moved files requiring router updates.

## Validation evidence

### Merged Node unit tests (Spec §7)
```text
$ node --test viewer/test/app-status.test.js viewer/test/app-thread-list.test.js viewer/test/app-hub.test.js viewer/test/app-done-gate.test.js viewer/test/app-merged.test.js viewer/test/app-auto-merge.test.js viewer/test/app-packages.test.js viewer/test/app-agents.test.js viewer/test/assistant.test.js viewer/test/protocol-rules.test.js
ℹ tests 317
ℹ suites 0
ℹ pass 317
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 74868.173545
exit 0
```

### Browser tests (Spec §7, T5 worktree & merged)
- `npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-views.spec.js --project=chromium` — 53 passed, 14 skipped, 0 failed (`docs/plans/reliable-thread-status/reports/T5.md`).
- Targeted T5 browser tests re-run: `sidebar uses canonical status without a features poll` (phone/desktop), `done removes pinned progress and updates the header status` (phone/desktop), `cards: every kind renders and presses call the press route` (phone/desktop), `features are grouped by status` (phone/desktop), `projects show canonical finished groups and readable needs` (phone/desktop), `agents show canonical lead and package stages` (phone/desktop), `the Needs you strip lists open cards with links to them` (phone/desktop) — 14/14 passed.
- Full `viewer/test/app-threads.spec.js --project=chromium` — 96 passed, 1 failed (`phone › S4: a double tap sends one press, and a card answered elsewhere shows answered with no error`, pre-existing failure reproduced identically on `main` `1954d23b6`).

### Pre-push full run (`0d88ef5a0a5e6a147e553b2b4b31336b4deaa5b9`)

```text
commit 0d88ef5a0a5e6a147e553b2b4b31336b4deaa5b9
suite viewer-browser exit 1 seconds 674
suite viewer-node exit 0 seconds 154
suite machine exit 0 seconds 182
suite test-support exit 0 seconds 39
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 19
suite install exit 0 seconds 49
suite sudo-helper exit 0 seconds 10
```

`viewer-browser` result: `2320 passed`, `46 skipped`, `3 failed` — all 3 failures confirmed already on `main` (`1954d23b63506510e9392cb692b10ad3dae3c185`, same test, same error):
1. `[chromium] › test/app-asides.spec.js:51:1 › archiving makes all aside controls read-only and hides creation controls` — 30s timeout at line 87 (`page.unrouteAll: Target page, context or browser has been closed`).
2. `[chromium] › test/app-hidden-tabs.spec.js:79:1 › an aside poll pauses while hidden, and a closed aside is not polled on show` — 30s timeout at line 94 (`<nav class="col-list" aria-label="Threads">…</nav> intercepts pointer events`).
3. `[chromium] › test/app-threads.spec.js:943:5 › phone › S4: a double tap sends one press, and a card answered elsewhere shows answered with no error` — `Expected pattern: /You picked Not quite/` / `Received string: " Answered"` at line 952 (line 915 on `main`).

## Known gaps / residual risks

- **Accepted Risks (from `PLAN.md`):**
  1. Archived standalone (non-package) threads whose PR merges after archive remain at `Done` rather than flipping to `Merged` (`pollMerged` keeps its `!thread.archived || thread.package_of` boundary).
  2. Remote thread `PUT /threads/:id/verification` checks cached `last_status` rather than doing a synchronous remote RPC (`routes.js:900` already blocks writes once a verifier session is live).
  3. Hub crash in the milliseconds between committing `merge_noticed_url` and completing `packages.js` `memberEvent('merged')` (same crash window as existing `pollMerged`).
- **Pre-existing test failure on `main` (`1954d23b6`):** `phone › S4: a double tap sends one press, and a card answered elsewhere shows answered with no error` in `viewer/test/app-threads.spec.js` fails identically on `main` `1954d23b6` (`Received string: " Answered"` instead of `/You picked Not quite/`). Untouched by this feature.

## Remediation 1

- **Gap from verification round 1 (`9a070026d`):** `viewer/pages/threads.js` `conversationRow` rendered `'needs you'` instead of `'<count> needs you'` for assistant and project-lead rows after removing the `/features` poll and reading boolean `t.status.needs_you`, breaking `viewer/test/app-assistant.spec.js:134` and `viewer/test/app-project-lead.spec.js:47` (phone + desktop).
- **Plan:** `docs/plans/reliable-thread-status/REMEDIATION-1.md` (`eccf838a1`).
- **Fix (`3ecaab0e9`, `wc-20249d3ec2f6-worker-9`, `gpt / gpt-6.2-sol`):**
  - `viewer/app/status.js:77-81,101`: exposed integer `needs_count` alongside boolean `needs_you` on both return paths of `resolveThreadStatus`.
  - `viewer/pages/threads.js:132`: read numeric `t.status.needs_count` in `conversationRow` (falling back to boolean `t.status.needs_you` when `needs_count` is omitted, and `waiting[t.id]` when `t.status` is absent).
  - `viewer/app/API.md:178`: documented `needs_count` on canonical `status`.
  - `viewer/test/app-status.test.js:77-83,123-125`: added unit tests for `needs_count` across ordinary and special threads (0, merged-only, 1, 2 open needs).
- **Merged validation (`3ecaab0e9`):**
  - `node --test viewer/test/app-status.test.js viewer/test/app-thread-list.test.js viewer/test/app-hub.test.js viewer/test/assistant.test.js` — 170/170 passed, exit 0.
  - `npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-assistant.spec.js viewer/test/app-project-lead.spec.js --project=chromium` — 24/24 passed, exit 0.
  - `npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-threads.spec.js -g "canonical status" --project=chromium` — 2/2 passed, exit 0.

## Remediation 2 (full-run failures on `93360a7cf`)

- **Failures found by `full-run.sh` on `93360a7cf` (`machine`, `test-support`, `sensitivity`, `codex`, `install`, `sudo-helper` all exited 0; `viewer-node` and `viewer-browser` exited 1):**
  - `viewer/app/remote-plan.js:9`: `isRemote` threw `hub.state.machines is not a function` on minimal fake `hub` objects in `app-chat.test.js` (4 tests) and `app-openrouter-hub.test.js` (1 test).
  - `viewer/app/threads.js:689-731`: `mergedPr` dropped fallback to `handoff.donePr` for imported PRs without `stage: 'done'` and blank `pr_url` done cards (`app-handoff-restart.test.js`, 2 tests).
  - `viewer/test/app-features.test.js:77`: expected `result.done` instead of `result.building` for `PLAN.md status: done` without an accepted `done` card.
  - `viewer/test/fixtures/thread-list-before.json` (`app-snapshot.test.js:76`): golden fixture lacked canonical `status`.
  - `viewer/test/app-packages.spec.js:87`: expected `'Idea · 1 agent'` instead of `'1 agent'` for slugless `Ordinary lead`.
  - `viewer/test/app-ui.spec.js:373` (Chromium + Firefox): expected `'5'` instead of `'6'` after `app-views-setup.js` added the `verified` fixture thread.
  - `viewer/test/background-rendering.spec.js:291` (Chromium + Firefox, 1280px & 390px): expected `6` `.v-group` panels instead of `8` (`verified` and `merged` groups added).
  - *(Baseline failures confirmed identical on comparison commit `1954d23b63506510e9392cb692b10ad3dae3c185`: `app-threads.spec.js:943`, `app-asides.spec.js:51`, `app-hidden-tabs.spec.js:79`; `background-network.spec.js:218` passed 10/10 on standalone rerun.)*
- **Plan:** `docs/plans/reliable-thread-status/REMEDIATION-2.md` (`c1bb6b448`).
- **Fix (`fe2764cd0`, `wc-20249d3ec2f6-worker-10`, `gpt / gpt-6.2-sol`):**
  - `viewer/app/remote-plan.js:8`: guarded `!hub?.state?.machines`.
  - `viewer/app/threads.js:690-691,704,732`: fell back to `handoff.donePr` in `mergedPr` and guarded optional `done?.prs` / `latest?.prs`.
  - Updated `app-features.test.js:77`, `fixtures/thread-list-before.json`, `app-packages.spec.js:87`, `app-ui.spec.js:373`, and `background-rendering.spec.js:291`.
- **Validation (`fe2764cd0`):**
  - Targeted Node (7 files): 89/89 passed, exit 0; standalone `app-snapshot.test.js`: 9/9 passed, exit 0.
  - Chromium (`app-packages.spec.js`, `app-ui.spec.js`, `background-rendering.spec.js`): 39/39 passed, exit 0.
  - Firefox (`app-ui.spec.js`, `background-rendering.spec.js`): 29/29 passed, exit 0.

## Remediation 3

- **Gap from verification round 3 (`f02610ae6`):** Repo law `CONTRIBUTING.md:52` — adding a line to `mergedPr` in `viewer/app/threads.js:688-691` shifted lines below it down by 1; `docs/guide/handoffs.md:27` still cited `viewer/app/threads.js:748` and `viewer/app/threads.js:756` instead of `:749` (`gh pr list ... --state merged`) and `:757` (`currentItem.merged_url = url`).
- **Plan:** `docs/plans/reliable-thread-status/REMEDIATION-3.md` (`5fa3927ea`).
- **Fix (`7eae52106`, `wc-20249d3ec2f6-worker-11`, `gpt / gpt-6.2-sol`):**
  - `docs/guide/handoffs.md:27`: updated `viewer/app/threads.js:748` -> `viewer/app/threads.js:749` and `viewer/app/threads.js:756` -> `viewer/app/threads.js:757`.
- **Validation (`7eae52106`):**
  - Confirmed `viewer/app/threads.js:749` and `:757` match the cited statements, `grep -n 'viewer/app/threads.js:' docs/guide/*.md` shows no other citations past line 688, `git diff --check` passed, worktree clean.
