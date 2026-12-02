---
slug: progress-task-dropdown
date: 2026-12-01
implemented-by: "standard / gpt-6.1-terra (T1, T2, T3, T4); sub-lead: gemini-4-neon"
verified-by:
  - round: 1
    lane: "claude / claude-opus-5-5"
    checks: "standard / gpt-6.1-terra"
  - round: 2
    lane: "claude / claude-opus-5-5"
    checks: "standard / gpt-6.1-terra"
---

# Completion Report — Expandable task list in the building progress card

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|---|---|---|---|
| S1.1 `fields.progress.tasks` optional array (1–100 items, exact keys `id`/`title`/`status`, `id` <= 40 unique, `title` <= 200 single-line, `status` enum) | this run | `viewer/app/card.js:154-161` | `node --test viewer/test/app-hub.test.js` (`progress tasks validate their shape and counts`) |
| S1.2 Stage restriction (`tasks` forbidden on `review` and `verify`) | this run | `viewer/app/card.js:263` | `node --test viewer/test/app-hub.test.js` (`progress tasks validate their shape and counts`) |
| S1.3 Count consistency (`tasks.length === total` and `done` count matches `done`) | this run | `viewer/app/card.js:276-278` | `node --test viewer/test/app-hub.test.js` (`progress tasks validate their shape and counts`) |
| S1.4 Hub storage & lead carry-forward when `sub-lead` is live (`addCard` / `acceptCard`) | this run | `viewer/app/cards.js:78-88`, `viewer/app/cards.js:331` | `node --test viewer/test/app-hub.test.js` (`progress tasks persist in storage and chat, and omitted tasks remain absent`, `lead progress retains a live sub-lead snapshot, but replaces it without a live sub-lead`) |
| S2.1 Eligibility (pinned build progress cards with non-empty `tasks` only; chat copy, non-task, and review/verify unchanged) | this run | `viewer/pages/thread.js:1454`, `viewer/pages/thread.js:1633`, `viewer/pages/thread.js:2102` | `npm --prefix viewer run test:browser -- app-threads.spec.js` (`pinned build tasks expand, retain focus and survive replacement`, `progress without eligible build tasks has no dropdown`) |
| S2.2 State (`progressOpen`), `sync('pinned', ...)` & `cardSig`, `.pin-list` `scrollTop` preservation, `.progress-toggle` focus preservation (`preventScroll: true`) | this run | `viewer/pages/thread.js:63`, `viewer/pages/thread.js:1008`, `viewer/pages/thread.js:1652-1654`, `viewer/pages/thread.js:2068-2070`, `viewer/pages/thread.js:2104`, `viewer/pages/thread.js:2202` | `npm --prefix viewer run test:browser -- app-threads.spec.js` (`pinned build tasks expand, retain focus and survive replacement`) |
| S2.3 DOM structure & styling matching v2 mockups + `.progress-task-id` (Q2/Decision 5), arrow-only 44×44 hit-area toggle, persistent `hidden` `#progress-tasks-pin`, dark/light theme & phone wrapping, unchanged `pinLabel` | this run | `viewer/pages/thread.js:1635-1677`, `viewer/pages/thread.css:601-624` | `npm --prefix viewer run test:browser -- app-threads.spec.js` (`pinned build tasks expand, retain focus and survive replacement`, `phone task list fits in dark and saved light themes`) |
| S3.1 `protocol/app/cards.md` `tasks` row, constraints, >100 omission note, and UI dropdown note | this run | `protocol/app/cards.md:92`, `protocol/app/cards.md:99-107` | Rendered Markdown & contract review (`docs/plans/progress-task-dropdown/reports/T2.md`) |
| S3.2 `protocol/app/sub-lead.md` dispatch/acceptance `tasks` snapshot and resuming reconciliation/republish rules | this run | `protocol/app/sub-lead.md:59-79`, `protocol/app/sub-lead.md:160-165`, `protocol/app/sub-lead.md:214-224` | Rendered Markdown & contract review (`docs/plans/progress-task-dropdown/reports/T2.md`) |
| S3.3 `protocol/app/lead.md` `choice_waiting` re-post omits `tasks` during live sub-lead build | this run | `protocol/app/lead.md:536-540` | Rendered Markdown & contract review (`docs/plans/progress-task-dropdown/reports/T2.md`) |
| S3.4 `docs/guide/cards.md` Q&A, `docs/guide/README.md` link, and script-driven `Source:` line remap across `docs/guide/*.md` | this run | `docs/guide/cards.md:41-45`, `docs/guide/README.md:38`, and 11 remapped guide files (`docs/plans/progress-task-dropdown/reports/T4.md`) | Python `difflib` verification script from merge-base `29c4c34ea6bfde2d3600f033b6ba9333596d5fe4` (190 citations checked, 0 drift failures) |
| S4.1 Hub unit tests (14 cases covering validation, storage, chat/pinned responses, lead carry-forward with/without live sub-lead) | this run | `viewer/test/app-hub.test.js:69-136` | `node --test viewer/test/app-hub.test.js` |
| S4.2 Browser Playwright tests in Chromium and Firefox (5 scenarios across phone & desktop, keyboard/focus, scroll preservation, dark & saved light theme) | this run | `viewer/test/app-threads.spec.js:461-548` | `npm --prefix viewer run test:browser -- app-threads.spec.js` |

## Deviations from plan

None.

## Routers

None — this change moved no ownership and no router named a file it touched.

## Validation evidence

### T1 (`viewer/test/app-hub.test.js`)
Worker report (`docs/plans/progress-task-dropdown/reports/T1.md`): `node --test viewer/test/app-hub.test.js` — exit 0, 125/125 passed.
Sub-lead targeted re-run in T1 worktree:
```text
✔ validates progress stages and their counts (4.071573ms)
✔ progress tasks validate their shape and counts (1.421193ms)
✔ progress tasks persist in storage and chat, and omitted tasks remain absent (632.120979ms)
✔ lead progress retains a live sub-lead snapshot, but replaces it without a live sub-lead (1836.759614ms)
✔ verify progress replaces build progress in the pin (379.38053ms)
ℹ tests 5
ℹ pass 5
ℹ fail 0
```

### T2 (Protocol Markdown & contract review)
Worker report (`docs/plans/progress-task-dropdown/reports/T2.md`):
```text
cards: rendered 25823 bytes; table row column counts [3, 4]; /tmp/wc-t2-cards.html
sub-lead: rendered 36271 bytes; table row column counts []; /tmp/wc-t2-sub-lead.html
lead: rendered 124132 bytes; table row column counts [2]; /tmp/wc-t2-lead.html
PASS: Markdown rendered; cards tables retain expected 3- or 4-column rows
```

### T3 (`viewer/test/app-threads.spec.js`, Chromium + Firefox)
Sub-lead re-run of all new dropdown tests across Chromium and Firefox, phone and desktop:
```text
Running 12 tests using 2 workers
  ✓  12 passed (24.7s)
```
Note: In the full `app-threads.spec.js` run (186 tests), 185 passed and 1 unrelated Chromium phone test (`phone › S4: a double tap sends one press, and a card answered elsewhere shows answered with no error`) failed with `Expected pattern: /You picked Not quite/, Received string: " Answered"`. Sub-lead confirmed this exact failure already reproduces on the branch before T3 (`BASE_EXIT=1`, same locator/error).

### T4 (`docs/guide/` citation verification)
Sub-lead re-run of `/tmp/t4_verify.py` in T4 worktree:
```text
Checked 190 citations; drift failures: 0; anchor matches heading: yes
Existing citations: equal source lines retained, except one corrected pre-existing unrelated line; new citations inspected against their claims.
```

## Known gaps / residual risks

- Accepted risk from `PLAN.md` (`review-round-1`): A build exceeding 100 tasks cannot carry `tasks` in `progress` (capped at 100 items in `card.js`); `protocol/app/cards.md` documents omitting `tasks` in that rare case so counts still publish cleanly.
- Pre-existing Chromium phone failure in `viewer/test/app-threads.spec.js` (`S4: a double tap sends one press`) confirmed reproducing before T3; will be confirmed against comparison commit `29c4c34ea6bfde2d3600f033b6ba9333596d5fe4` during verification/full-run.

## Remediation rounds

### Remediation 1
- **Verifier 1 (`claude / claude-opus-5-5`, commit `a46e07114c2bf38f5e2e070e9d23e80b461a6319`):** `VERDICT: FAIL` — 1 gap: desktop collapsed `#pinned .card-progress.has-tasks` measured 82.8px (`.progress-head` 62.8px) vs ~39–45px mockup. (Pre-existing Chromium phone `S4: a double tap sends one press` failure was independently confirmed at comparison commit `29c4c34ea6bfde2d3600f033b6ba9333596d5fe4`.)
- **Fix (`R1`, `standard / gpt-6.1-terra`, commit `d7d11e6b6`):** Added `flex-wrap: nowrap` on `.card-progress.has-tasks` and `min-height: 0` on `.progress-toggle` in `viewer/pages/thread.css`, and added desktop collapsed (`<= 48px`) and expanded head (`<= 28px`) bounding-box assertions in `viewer/test/app-threads.spec.js`. Measured desktop collapsed card: **40px** (head 20px), phone collapsed: 58.39px, toggle 20×20px with 44×44px `::before` hit area.
- **Validation:** `npm --prefix viewer run test:browser -- app-threads.spec.js --grep "pinned build tasks|progress without eligible|phone task list fits"` — exit 0, 12/12 passed in Chromium and Firefox (19.9s).

### Verification Attempt 2 & Pre-Push Full Run
- **Verifier 2 (`claude / claude-opus-5-5`, commit `90d886b3f5c849f754bbdc8634914c739d6a87e3`):** `VERDICT: PASS` — 0 gaps. Desktop collapsed card measured **40px** (expanded **211px**), phone collapsed **58px** (expanded **229px**), matching both v2 mockups (plus agreed `T<n>` id prefix from Decision 5).
- **Pre-push full run (`bash test-support/full-run.sh /tmp/wc-full-run-progress-task-dropdown`):**
```text
commit 90d886b3f5c849f754bbdc8634914c739d6a87e3
suite viewer-browser exit 1 seconds 655
suite viewer-node exit 0 seconds 145
suite machine exit 0 seconds 180
suite test-support exit 0 seconds 39
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 19
suite install exit 0 seconds 49
suite sudo-helper exit 0 seconds 10
```
- **Failures confirmed already on `main` at comparison commit `29c4c34ea6bfde2d3600f033b6ba9333596d5fe4` (all 3 `viewer-browser` failures; 2292 passed, 46 skipped, 3 failed):**
  1. `[chromium] › test/app-asides.spec.js:51:1 › archiving makes all aside controls read-only and hides creation controls` — `Test timeout of 30000ms exceeded. Error: page.unrouteAll: Target page, context or browser has been closed` (reproduced identically in a detached clone of `29c4c34ea6bfde2d3600f033b6ba9333596d5fe4`).
  2. `[chromium] › test/app-hidden-tabs.spec.js:79:1 › an aside poll pauses while hidden, and a closed aside is not polled on show` — `Test timeout of 30000ms exceeded. Error: locator.click: <nav class="col-list" aria-label="Threads">…</nav> intercepts pointer events` (reproduced identically in a detached clone of `29c4c34ea6bfde2d3600f033b6ba9333596d5fe4`).
  3. `[chromium] › test/app-threads.spec.js:915:5 › phone › S4: a double tap sends one press, and a card answered elsewhere shows answered with no error` — `Expected pattern: /You picked Not quite/, Received string: " Answered"` (reproduced identically at `29c4c34ea6bfde2d3600f033b6ba9333596d5fe4` by Verifier 1 and Verifier 2).
