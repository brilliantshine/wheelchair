---
slug: post-verify-card
status: ready-for-review
created: 2026-12-02
---

# Post-verification card with Skip

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

None.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan mode is `thorough`. | Collin chose Thorough to cover restarts, races, multi-repo, and tests in one pass. | user |
| 2 | Post-verification means the "Check it yourself" steps-only agent run. | Collin confirmed this is the step that runs without a card today. | user |
| 3 | The post-verification card settles in place in the thread history when finished or skipped (never vanishes). | Matches every other interactive card in wheelchair (`question`, `approval`, `command`, `sudo`), keeping a clear record of whether post-verification ran or was skipped. | defaulted |
| 4 | Post-verification ("Check it yourself") runs before the `done` card is accepted. | Collin chose to show the post-verification card (with Skip) after PR readiness and before `done`, blocking `done` while it runs; finishing normally leads to `done` + `check`, and clicking Skip stops the check and immediately accepts the thread as `done`. | user |
| 5 | Skipping post-verification leaves merging to the user (no auto-merge). | Collin chose not to auto-merge when post-verification is skipped; the thread is accepted as Done immediately with the pull request link so he merges it himself. | user |
| 6 | Agreed mockups: `docs/plans/post-verify-card/artifacts/mockup-mobile-running.html` (390×844), `mockup-mobile-skipped.html` (390×844), `mockup-mobile-finished.html` (390×844), and `mockup-desktop-running.html` (1024×768). | Collin agreed to the initial mockup version (commit `1cfc1895f`). | user |

## Spec

### Mockups

| File | Screen / state | Size |
|------|----------------|------|
| `docs/plans/post-verify-card/artifacts/mockup-mobile-running.html` | Thread stream: post-verification card running with Skip button (mobile) | 390 × 844 |
| `docs/plans/post-verify-card/artifacts/mockup-mobile-skipped.html` | Thread stream: post-verification card settled as skipped above Done card (mobile) | 390 × 844 |
| `docs/plans/post-verify-card/artifacts/mockup-mobile-finished.html` | Thread stream: post-verification card settled as finished above Done and Check it yourself cards (mobile) | 390 × 844 |
| `docs/plans/post-verify-card/artifacts/mockup-desktop-running.html` | Thread stream: post-verification card running with Skip button (desktop) | 1024 × 768 |

### 1. New card kind: `post_verify`

#### 1.1 Schema and role validation (`viewer/app/card.js`)
- Add `'post_verify'` to `roles` (lead-only: `['lead']`) and `fields`:
  - `head`: optional string — 40-character lowercase hex commit id (single-repo threads).
  - `commits`: optional object — `{ [alias]: <40-hex> }` (multi-repo threads, using the same commit-map validation as `result.commits`).
- Exactly one of `head` or `commits` must be provided:
  - Single-repo threads supply `head` (40-char lowercase hex) and must omit `commits`.
  - Multi-repo threads supply `commits` (non-empty map of repo alias to 40-char lowercase hex) and must omit `head`.
  - Providing neither or both fails validation with a 400 error.
- Reject any caller-supplied `state` field (the hub assigns `state: 'running'` on acceptance, like `sudo` and `command` assign `state: 'waiting'`).

#### 1.2 Hub acceptance, `done` gate, `resolve`, and `retract` (`viewer/app/cards.js`)
- **Posting `post_verify`:**
  - Single-repo threads must use `head` (refuse `commits` with 422 `post_verify commits is only supported on multi-repo threads`); multi-repo threads must use `commits` (refuse `head` with 422 `post_verify head is only supported on single-repo threads`).
  - At most one active (`state === 'running' && !answered && !retracted_at`) `post_verify` card may exist per thread. If one is already running, refuse with 422 `post-verification is already running`.
  - When stored via `addCard`, initialize `state: 'running'`. `post_verify` is NOT a singleton/pinned card (`SINGLETONS` unchanged); it sits in the thread stream as its own card.
- **Blocking `done` while `post_verify` is running:**
  - In `acceptCard`, when `checked.card.kind === 'done'`, check whether the thread has an active `post_verify` card (`c.kind === 'post_verify' && c.state === 'running' && !c.answered && !c.retracted_at`).
  - If so, refuse with 422 `post-verification is still running; finish or skip it before posting done`.
  - Perform this check before `addCard` inside `withThread` (and optionally before calling GitHub in `hub.js` to fail fast, while keeping the authoritative check inside `withThread` so it is atomic against concurrent Skip or resolve).
- **Resolving `post_verify` (`resolve`):**
  - Extend `resolve` target validation so a lead may resolve an open `post_verify` card (in addition to `needs` and `question`).
  - When `resolve` succeeds on a `post_verify` card, set `card.state = 'finished'` alongside the standard `resolveCard` fields (`answered = true`, `resolved_by`, `resolved_note`, `resolved_at`).
  - If the card was already answered (e.g. user clicked Skip before the lead resolved it) or retracted, `resolve` fails with the existing 422 `card is already answered`.
- **Retracting `post_verify` (`retract`):**
  - Add `'post_verify'` to the retractable card kinds list (updating both the code check and the refusal error message in `cards.js` and `protocol/app/cards-lead.md`).
  - Retracting an open `post_verify` card marks it withdrawn (`retracted_at`, `answered: true`) and unblocks `done`. Retracting an already answered/skipped/finished card fails with 422 `card is already answered`.

#### 1.3 Pressing Skip (`viewer/app/threads.js`)
- In `press(hub, threadId, cardId, input)` (routed from `POST /threads/:id/cards/:cardId/press`):
  - When `card.kind === 'post_verify'`:
    - Require `input.action === 'skip'`; otherwise throw 400 `a post_verify card takes skip`.
    - Existing withdrawn/answered checks apply (`card.retracted_at` → 422 `this card was withdrawn`; `card.answered || card.state !== 'running'` → 422 `card is already answered`).
    - Require a live lead session (`[...thread.sessions].reverse().find(s => s.role === 'lead' && s.live)`); if none, throw 409 `no live lead`.
    - Inside the thread save: set `card.answered = true`, `card.state = 'skipped'`, `card.answered_action = 'skip'`, `card.answered_value = 'skip'`, call `attribute()`, and enqueue `${prefix}[card ${card.id}] skipped post-verification` to the live lead (source `'card'`).
    - Identify live lead-started verifier sessions on this thread: `thread.sessions.filter(s => s.role === 'verifier' && s.live && thread.sessions.some(p => p.name === s.started_by && p.role === 'lead'))`.
    - After committing the thread state, best-effort stop each such live verifier session using the hub's session stop helper (`sessions.stop(hub, thread.id, s.name, ...)` with app/lead authority, catching and logging/ignoring stop errors so a slow or unreachable machine never undoes the Skip press).
    - Return `{ queued: true, text: 'skipped post-verification' }`.
- Confirm `viewer/app/assistant-actions.js` / `viewer/app/project-lead-actions.js` need no special allowlist changes (or if they whitelist press actions per card kind, allow `skip` on `post_verify` or leave user-only per their existing rules).

### 2. Thread status and auto-merge

#### 2.1 Thread status (`viewer/app/status.js`)
- In `resolveThreadStatus` (and `isWorking`):
  - When the thread has an active `post_verify` card (`c.kind === 'post_verify' && c.state === 'running' && !c.answered && !c.retracted_at`) created after any current `done` boundary (or when no `done` exists):
    - Resolve status to `{ key: 'verifying', label: 'Verifying', tone: 'blue' }`, with `working: true` and `needs_you: false`.
  - Once the `post_verify` card is `skipped` or `finished` and `done` is posted, normal `done` / `merged` status resolution applies.

#### 2.2 Auto-merge (`viewer/app/auto-merge.js`)
- Auto-merge continues to trigger only when a `check` card is accepted (`viewer/app/cards.js`).
- When post-verification is skipped, no `check` card is posted, so auto-merge does not run and merging is left to the user via the `done` card's pull request link.
- Add a defensive guard in `auto-merge.js`: if the thread has a `post_verify` card with `state === 'skipped'` matching the current `done` head (single-repo `card.head === done.head`, or multi-repo matching all `done.prs` heads), treat the thread as ineligible for auto-merge (reason: `post-verification was skipped`).

### 3. Thread UI (`viewer/pages/thread.js`, `viewer/pages/thread.css`)

- Add `'post_verify'` to the thread card renderer (`viewer/pages/thread.js`) and signature/hash calculation (`sigs` tracks `card.state`, `card.answered`, `card.retracted_at`, and local pending-skip state):
  - **Running state** (`card.state === 'running' && !card.answered && !card.retracted_at`):
    - Card classes: `card card-post-verify post-verify-running`.
    - Eyebrow: `<span class="post-verify-dot" aria-hidden="true"></span>Post-verification`.
    - Heading (`h3`): `Post-verification running`.
    - Body (`p`): `An agent is trying the “Check it yourself” steps. Done is waiting for it to finish.`
    - Actions row:
      - `Skip` button (`button(skipping ? 'Skipping…' : 'Skip', '', onSkip, thread().archived || skipping)`), dispatching `press(live(card), 'skip')`.
      - Hint text (`span.post-verify-hint`): `Skip the check and mark Done now.`
  - **Skipped state** (`card.state === 'skipped' || card.answered_action === 'skip'`):
    - Compact settled card (`card card-post-verify post-verify-settled`).
    - Eyebrow: `Post-verification`.
    - Heading (`h3`): `Post-verification skipped`.
    - No Skip button.
  - **Finished state** (`card.state === 'finished' || (card.answered && !card.retracted_at)`):
    - Compact settled card (`card card-post-verify post-verify-settled`).
    - Eyebrow: `Post-verification`.
    - Heading (`h3`): `Post-verification finished`.
    - No Skip button.
  - **Withdrawn state** (`card.retracted_at`):
    - Standard retracted card styling (`Withdrawn · <retracted_note>`), matching other retractable cards.
- Add CSS rules in `viewer/pages/thread.css` using the existing theme CSS variables so both dark and light themes render with accessible contrast, matching the agreed mockups at mobile (`390px`) and desktop (`1024px+`) widths (including the subtle dot indicator in the running eyebrow and compact padding for settled cards).

### 4. Protocol, docs, and API updates

#### 4.1 Card specs (`protocol/app/cards.md`, `protocol/app/cards-lead.md`)
- `protocol/app/cards.md`:
  - Add `post_verify` to the "Which kinds exist" table (`Shown to the user: yes`, `Emitted by: lead`, `Pinned: no`).
  - Add `[card <id>] skipped post-verification` to the press forms list.
- `protocol/app/cards-lead.md`:
  - Add a `### \`post_verify\`` section documenting `head` (single-repo) / `commits` (multi-repo), hub-assigned `state` (`running` | `finished` | `skipped`), blocking of `done` while `running`, `resolve` transitioning `running` → `finished`, `retract`, and the `[card <id>] skipped post-verification` press.
  - Update `### \`resolve\`` to note that a lead may also resolve an open `post_verify` card (marking it `finished`).
  - Update `### \`retract\`` refusal #2 to include `post_verify`.
  - Update `### \`done\`` to note that `done` is refused while a `post_verify` card is `running`.

#### 4.2 Lead protocol (`protocol/app/lead.md`)
- Update Steps 1, 8, 9, **Making the pull request mergeable**, and **Step 10 (Check it yourself)** for `full` verification threads:
  - **Order:** Once PR readiness succeeds (ready or merged at the pushed head), run Step 10 (post-verification) **before** posting `done`.
  - **Starting post-verification:** Confirm local branch tip matches the target head(s) (fast-forward if `HEAD` is an ancestor). If it matches, post `post_verify` (`head` for single-repo, `commits` for multi-repo), then start the fresh steps-only verifier on that head. (If `HEAD` cannot match, post no `post_verify` card; post `done` and the all-`not-tried` `check` card directly.)
  - **On `[card <id>] skipped post-verification`:** Confirm no steps-only verifier is still live (stop it if `session list` still shows it), ignore any late result from it, post `done` immediately (setting `verified: true` if the build/fix verification rules hold, and noting in `done.note` that post-verification was skipped), and post **no** `check` card.
  - **On normal completion:** Stop the steps-only verifier, post `resolve` on the `post_verify` card (note `"Finished"`). If `resolve` is refused with `card is already answered` (Collin clicked Skip concurrently), honor the Skip (post `done` with no `check` card). Otherwise post `done`, then post `check` with the `done` card's `head` (or composite receipt head on multi-repo).
  - **Quick / Skip verification:** Unchanged — never post `post_verify`, never start a steps-only verifier, post `done` directly once PR readiness passes.
  - **PR closed / superseded while `post_verify` is running:** Stop the steps-only verifier and `retract` the open `post_verify` card.
  - **Restart (`[wc:context restart]`):** Stop any live steps-only verifier from the dead lead. If an open `running` `post_verify` card exists in the context: if the PR is still ready/merged at that head and no current `done` covers it, start a fresh steps-only verifier and resolve the existing `post_verify` card when done (do not post a second `post_verify` card). If a `skipped` `post_verify` card exists for the current pushed head and no `done` covers it yet, post `done` with no `check` card. If a `done` card already exists for a head that has a `skipped` `post_verify` card, do not start a steps-only verifier or post `check`.
  - **Two-part follow-up stub:** Continues to be posted right after `done` is accepted.

#### 4.3 User guide & API docs (`docs/guide/`, `viewer/app/API.md`)
- Update `docs/guide/review-and-verification.md` (`What is Check it yourself?`) to explain that post-verification runs before the Done card behind its own card with a **Skip** button, and that clicking Skip stops it and accepts the thread as Done without auto-merging.
- Update `docs/guide/cards.md` (`What kinds of cards will I see?`, `What do done check and merged cards tell me?`) to include the Post-verification card and its Skip button.
- Update `docs/guide/pull-requests.md` (`When does the app try to merge?`) to note that skipping post-verification skips auto-merge and leaves merging to the user.
- Update `Source:` line references in those guide files if changed, and check `docs/guide/README.md` links.
- Update `viewer/app/API.md` if it enumerates card kinds or press actions.

#### 4.4 Protocol test (`viewer/test/protocol-rules.test.js`)
- Add `'post_verify'` to `leadKinds` so the schema-to-doc parity test passes.

### 5. Edge cases & non-goals

- **Skip clicked right as verifier finishes:** Hub serialization via `withThread` makes the race deterministic — whichever arrives first (`press('skip')` vs `resolve`) wins; the loser gets 422 `card is already answered`, and the lead follows the winner.
- **Double-click / stale tab on Skip:** Second press gets 422 `card is already answered`; UI disables the button while in flight and switches to settled state on poll.
- **Archived thread:** Skip button is disabled; hub rejects presses on archived threads as usual.
- **Quick and Skip verification modes:** Never post `post_verify` and never block `done`.
- **Existing threads:** Legacy `done` and `check` cards without any `post_verify` card continue to render and behave unchanged.
- **Non-goals:** No changes to pre-PR build verification or `full-run.sh`, no separate manual "Mark Done" button when post-verification finishes normally, and no changes to Quick/Skip verification levels.

### 6. Validation commands

Targeted suites covering this change (full suite runs before push per `AGENTS.md` `Test picker and full run`):

```bash
node --test viewer/test/protocol-rules.test.js viewer/test/app-check-card.test.js viewer/test/app-done-gate.test.js viewer/test/app-auto-merge.test.js viewer/test/app-post-verify.test.js
npx --prefix viewer playwright test viewer/test/app-post-verify.spec.js viewer/test/app-check-card.spec.js
```

New tests to add:
- `viewer/test/app-post-verify.test.js`: unit/integration tests covering `post_verify` schema validation (single-repo `head`, multi-repo `commits`, invalid fields), duplicate-running refusal, `done` blocked while `post_verify` is `running`, `resolve` transitioning to `finished` and unblocking `done`, `retract` unblocking `done`, `press('skip')` marking `skipped` + stopping live lead-started verifier + enqueuing skip message + unblocking `done`, race between `skip` and `resolve`, `status.js` reporting `Verifying` while running, and `auto-merge.js` not merging when post-verification was skipped.
- `viewer/test/app-post-verify.spec.js`: Playwright browser test verifying the `post_verify` card renders in running state (indicator dot, copy, Skip button), clicking Skip transitions it to `Post-verification skipped` and removes the Skip button, and `Post-verification finished` renders cleanly above `done` and `check` cards (at both mobile and desktop viewports).

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-02

**Lanes:** pending.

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

- 2026-12-02: IDEA.md confirmed; PLAN.md created (`status: planning`); checked `session leads` (no active overlaps); designer started for card mockups.
- 2026-12-02: All Open Questions settled (Q1 before-done, Q2 no auto-merge on Skip, Q3 mockups agreed); designer stopped; overlap check (b) found no active overlaps; Spec finalized and `status: ready-for-review` set.
