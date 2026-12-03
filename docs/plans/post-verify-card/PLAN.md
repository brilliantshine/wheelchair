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
| 7 | Bind steps-only verifier sessions to their `post_verify` card via `--post-verify <card-id>`, relay `post_verify` and `resolve` synchronously from the machine service, and allow Skip even when no lead is live. | Fixes verifier targeting, eliminates the Skip-vs-start and Skip-vs-resolve spooling races, and lets Skip settle immediately on a crashed lead so the restarted lead finishes `done`. | review-round-1 |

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
  - Providing neither or both fails validation with a 400 error.
- Reject any caller-supplied `state` field (the hub assigns `state: 'running'` on acceptance).

#### 1.2 Synchronous relay (`machine/service.js`)
- Add `'post_verify'` and `'resolve'` to the synchronous-relay card kinds in `machine/service.js` (alongside `'done'`, `'lesson'`, and `'permit'`), so the lead always receives a confirmed hub acceptance or refusal before starting a steps-only verifier or deciding the Skip-vs-resolve race (never a spooled `"queued": true` receipt).

#### 1.3 Hub acceptance, `done` gate, `resolve`, and `retract` (`viewer/app/cards.js`)
- **Posting `post_verify`:**
  - Single-repo threads must use `head` (refuse `commits` with 422 `post_verify commits is only supported on multi-repo threads`).
  - Multi-repo threads must use `commits` (refuse `head` with 422 `post_verify head is only supported on single-repo threads`), and `commits` must contain an entry for **every** member repository alias in the thread (`multiRepo` member set: changed repos at their pushed PR head, omitted repos at their clean default-branch tip). Missing or unknown repo aliases fail with 422 `post_verify commits must name every repository in the thread`.
  - At most one active (`state === 'running' && !answered && !retracted_at`) `post_verify` card may exist per thread. If one is already running, refuse with 422 `post-verification is already running`.
  - When stored via `addCard`, initialize `state: 'running'`. `post_verify` is NOT a singleton/pinned card (`SINGLETONS` unchanged); it sits in the thread stream as its own card.
- **Blocking `done` while `post_verify` is running:**
  - In `acceptCard` (inside `withThread`, atomic against Skip and `resolve`), when `checked.card.kind === 'done'`, check whether the thread has an active `post_verify` card (`c.kind === 'post_verify' && c.state === 'running' && !c.answered && !c.retracted_at`).
  - If so, refuse with 422 `post-verification is still running; finish or skip it before posting done`.
  - Also run the same fast-fail check in `hub.js` before calling `pr-gate.js` so GitHub is not queried while blocked, keeping the authoritative check inside `withThread`.
- **Resolving `post_verify` (`resolve`):**
  - Extend `resolve` target validation so a lead may resolve an open `post_verify` card (in addition to `needs` and `question`).
  - When `resolve` succeeds on a `post_verify` card, set `card.state = 'finished'` alongside the standard `resolveCard` fields (`answered = true`, `resolved_by`, `resolved_note`, `resolved_at`).
  - If the card was already answered (e.g., user clicked Skip before the lead resolved it) or retracted, `resolve` fails with 422 `card is already answered`.
- **Retracting `post_verify` (`retract`):**
  - Add `'post_verify'` to the retractable card kinds list (updating both the code check and refusal error text in `cards.js` and `protocol/app/cards-lead.md`).
  - Retracting an open `post_verify` card marks it withdrawn (`retracted_at`, `answered: true`) and unblocks `done`. Retracting an already answered/skipped/finished card fails with 422 `card is already answered`.

#### 1.4 Binding steps-only verifiers to `post_verify` (`viewer/app/wc.js`, `viewer/app/sessions.js`)
- Add an optional `--post-verify <card-id>` flag to `wc.js session start` (passed in the start payload as `post_verify`).
- In `viewer/app/sessions.js` (`start`):
  - When `post_verify` is supplied:
    - Require `role === 'verifier'` and starter role `'lead'` (else 422 `post_verify is only allowed for a lead-started verifier`).
    - Verify inside the thread lock that `card` exists in `thread.cards`, has `kind === 'post_verify'`, and is still active (`state === 'running' && !answered && !retracted_at`). Otherwise refuse with 422 `that post-verification card is no longer running`.
    - Persist `post_verify_card: card.id` on the created session record.
  - Because `sessions.start` checks the card's live `running` state inside `withThread`, any start or retry attempted after Skip is refused deterministically.

#### 1.5 Pressing Skip (`viewer/app/threads.js`)
- In `press(hub, threadId, cardId, input)` (routed from `POST /threads/:id/cards/:cardId/press`):
  - When `card.kind === 'post_verify'`:
    - If `thread.archived`, throw 409 `thread is archived`.
    - Require `input.action === 'skip'`; otherwise throw 400 `a post_verify card takes skip`.
    - Existing withdrawn/answered checks apply (`card.retracted_at` → 422 `this card was withdrawn`; `card.answered || card.state !== 'running'` → 422 `card is already answered`).
    - Inside `withThread`:
      - Set `card.answered = true`, `card.state = 'skipped'`, `card.answered_action = 'skip'`, `card.answered_value = 'skip'`, call `attribute()`.
      - Find a live lead (`[...thread.sessions].reverse().find(s => s.role === 'lead' && s.live)`). If one is live, enqueue `${prefix}[card ${card.id}] skipped post-verification` to it (source `'card'`). If no lead is live, do NOT fail — save the `skipped` state so the restarted lead will post `done` immediately on recovery.
      - Collect the session names of live verifiers bound to this card: `thread.sessions.filter(s => s.live && s.post_verify_card === card.id).map(s => s.name)`.
      - Save the thread and release `withThread`.
    - **Outside `withThread`** (never holding the thread lock across machine HTTP calls):
      - Trigger best-effort cancellation of each collected verifier session using `sessions.stopManagedSession` (or an internal helper in `sessions.js` that acquires `withThread` on fresh thread state, issues the machine `DELETE`, and uses `sessions.js`'s existing pending-stop handling if the machine is slow or unreachable). Never fail or roll back the Skip HTTP response if a stop call errors or stays pending; fire it asynchronously (or catch all errors) so Skip returns immediately.
    - Return `{ queued: Boolean(liveLead), text: 'skipped post-verification' }`.
- In `threads.js` `archive()`:
  - Retract any open `running` `post_verify` card (`retractCard(card, 'app', 'Thread archived')`) when archiving a thread so archived threads never show a card stuck in `Post-verification running`.

### 2. Thread status, handoff, and auto-merge

#### 2.1 Thread status (`viewer/app/status.js`)
- In `resolveThreadStatus` (and `isWorking`):
  - When the thread has an active `post_verify` card (`c.kind === 'post_verify' && c.state === 'running' && !c.answered && !c.retracted_at`) created after any current `done` boundary (or when no `done` exists):
    - Resolve the stage to `{ key: 'verifying', label: 'Verifying', tone: 'blue' }` with `working: true`.
  - Keep `collectNeeds(thread)` unchanged: `post_verify` is not added to `collectNeeds`, and genuine action needs (such as a `Sessions ended` system `needs` card when the lead crashes) are never suppressed.
  - Once `post_verify` settles and `done` is posted, normal `done` / `merged` status resolution applies.

#### 2.2 Handoff export (`viewer/app/handoff.js`)
- In `quietReason(hub, thread)`: block export while any `post_verify` card is active (`c.kind === 'post_verify' && c.state === 'running' && !c.answered && !c.retracted_at`), returning a plain reason (e.g., `'post-verification is still running'`), so an after-Done fix cannot export under the older `done` boundary while post-verification is open.

#### 2.3 Auto-merge (`viewer/app/auto-merge.js`)
- No changes needed to `auto-merge.js`: auto-merge already triggers exclusively on `check` card acceptance (`viewer/app/cards.js`), and the Skip path posts `done` with no `check` card, leaving merging to the user.

### 3. Thread UI (`viewer/pages/thread.js`, `viewer/pages/thread.css`)

- Add `'post_verify'` to the thread card renderer (`viewer/pages/thread.js`) and signature/hash calculation (`sigs` tracks `card.state`, `card.answered`, `card.retracted_at`, and `Boolean(pressing[card.id])`):
  - Do **not** add `'post_verify'` to the optimistic `once` set in `press()` — keep the card in its running visual state with a disabled `Skipping…` button while `pressing[card.id]` is true, and transition to a settled view strictly from `card.state` (`'skipped'` or `'finished'`) or `card.retracted_at` returned by the hub.
  - **Running state** (`card.state === 'running' && !card.retracted_at`):
    - Card classes: `card card-post-verify post-verify-running`.
    - Eyebrow: `<span class="post-verify-dot" aria-hidden="true"></span>Post-verification`.
    - Heading (`h3`): `Post-verification running`.
    - Body (`p`): `An agent is trying the “Check it yourself” steps. Done is waiting for it to finish.`
    - Actions row:
      - `Skip` button (`button(pressing[card.id] ? 'Skipping…' : 'Skip', '', () => press(live(card), 'skip'), thread().archived || Boolean(pressing[card.id]))`).
      - Hint text (`span.post-verify-hint`): `Skip the check and mark Done now.`
  - **Skipped state** (`card.state === 'skipped' && !card.retracted_at`):
    - Compact settled card (`card card-post-verify post-verify-settled`).
    - Eyebrow: `Post-verification`.
    - Heading (`h3`): `Post-verification skipped`.
    - No Skip button.
  - **Finished state** (`card.state === 'finished' && !card.retracted_at`):
    - Compact settled card (`card card-post-verify post-verify-settled`).
    - Eyebrow: `Post-verification`.
    - Heading (`h3`): `Post-verification finished`.
    - No Skip button.
  - **Withdrawn state** (`card.retracted_at`):
    - Standard retracted card styling (`Withdrawn · <retracted_note>`).
- Add CSS rules in `viewer/pages/thread.css` using the existing theme CSS variables so both dark and light themes match the agreed mockups at mobile (`390px`) and desktop (`1024px+`) widths.

### 4. Protocol, docs, and API updates

#### 4.1 Card specs (`protocol/app/cards.md`, `protocol/app/cards-lead.md`)
- `protocol/app/cards.md`:
  - Add `post_verify` to the "Which kinds exist" table (`Shown to the user: yes`, `Emitted by: lead`, `Pinned: no`).
  - Add `[card <id>] skipped post-verification` to the press forms list.
- `protocol/app/cards-lead.md`:
  - Add `### \`post_verify\`` documenting `head` (single-repo) / `commits` (multi-repo: every member repo alias → 40-hex SHA), synchronous relay, hub-assigned `state` (`running` | `finished` | `skipped`), blocking of `done` while `running`, `--post-verify <card-id>` binding for steps-only verifiers, `resolve` transitioning `running` → `finished`, `retract`, and `[card <id>] skipped post-verification`.
  - Update `### \`resolve\`` to allow resolving an open `post_verify` card (marking it `finished`) and note synchronous relay.
  - Update `### \`retract\`` refusal #2 to include `post_verify`.
  - Update `### \`done\`` to note that `done` is refused while a `post_verify` card is `running`.

#### 4.2 Lead protocol (`protocol/app/lead.md`)
- Update Steps 1, 8, 9, **Making the pull request mergeable**, and **Step 10 (Check it yourself)** for `full` verification threads:
  - **Order:** Once PR readiness succeeds (ready or merged at the pushed head), run Step 10 (post-verification) **before** posting `done`.
  - **Starting post-verification:** Confirm local branch tip matches the target head(s) (fast-forward if `HEAD` is an ancestor; for multi-repo, every changed repo matches its PR head and every omitted repo has zero commits ahead of its default branch). If it matches, post `post_verify` (`head` for single-repo; `commits` naming every member repo's exact SHA for multi-repo), receive its confirmed `<card-id>`, then start the fresh steps-only verifier with `--post-verify <card-id>` (`--not-provider <lead provider>` when `review_families` is `both`, else no provider flag). If `HEAD` cannot match, post no `post_verify` card; post `done` and the all-`not-tried` `check` card directly.
  - **Retries while `post_verify` is running:** Every reword-retry or failed-try replacement steps-only verifier passes the same `--post-verify <card-id>`. If `session start` is refused with `that post-verification card is no longer running`, Skip already won — stop retrying and follow the Skip path below.
  - **On `[card <id>] skipped post-verification`:** Confirm no steps-only verifier is still live (stop it if `session list` still shows it), ignore any late result from it, and if no current `done` already covers that card's `head`/`commits`, post `done` immediately (setting `verified: true` if the build/fix verification rules hold, and noting in `done.note` that post-verification was skipped) with **no** `check` card. A Skip applies strictly to the card's `head`/`commits` — never to a replacement head.
  - **On normal completion:** Stop the steps-only verifier and post `resolve` on the `post_verify` card (note `"Finished"`). If `resolve` is refused with `card is already answered` (Skip won), follow the Skip path (post `done` with no `check` card). Otherwise post `done`, then post `check` with the `done` card's `head` (or composite receipt head on multi-repo).
  - **PR refusal on `done` after `post_verify` settles:** If `done` is refused by the PR gate (conflicts, moved, closed, or checks not passed), follow the existing "Making the pull request mergeable" refusal rules (steps 3–8). Any repair or merge that produces a new commit starts a fresh `post_verify` cycle for that new head; an earlier Skip never waives post-verification for a new head.
  - **Quick / Skip verification:** Unchanged — never post `post_verify`, never start a steps-only verifier, post `done` directly once PR readiness passes.
  - **PR closed / superseded while `post_verify` is running:** Stop the steps-only verifier and `retract` the open `post_verify` card.
  - **Restart (`[wc:context restart]`):**
    - Stop any live steps-only verifier from the dead lead.
    - Before any `post_verify` or `done` exists for the pushed cycle, read `verification` from `wc.js session list` as in Making the pull request mergeable step 9 (skipping post-verification for `quick` or `skip`); once `done` exists, `done.verification` governs on restart as before.
    - If an open `running` `post_verify` card exists: if the PR is still ready/merged at that card's `head`/`commits` and no current `done` covers it, start a fresh steps-only verifier with `--post-verify <card-id>` and resolve the existing card when done (do not post a second `post_verify` card); otherwise retract it and follow PR readiness recovery.
    - If a `skipped` `post_verify` card exists for the current pushed `head`/`commits`: if no current `done` covers it yet, post `done` with no `check` card; if a current `done` already covers it, do nothing (consuming any replayed Skip message and never posting `check`).
    - If a `finished` `post_verify` card exists for the current pushed `head`/`commits` and no current `done` covers it yet: post `done` now, then follow the `done`-without-`check` recovery rule (one fresh steps-only verifier without a second `post_verify` card, since the card already settled as Finished, to produce `check`).
    - If a current `done` exists without a `check` card: if a `skipped` `post_verify` card matches that `done` head/prs, do nothing; otherwise follow Step 10's existing recovery rule.
  - **Two-part follow-up stub:** Continues to be posted right after `done` is accepted.

#### 4.3 User guide & API docs (`docs/guide/`, `viewer/app/API.md`)
- `docs/guide/review-and-verification.md`:
  - Update `What is Check it yourself?` to explain that post-verification runs before the Done card behind its own card with a **Skip** button.
  - Add a new section `## How do I skip post-verification?` explaining how to click **Skip** on the Post-verification card, that it stops the running agent and accepts the thread as Done immediately, and that merging is left to the user (no auto-merge).
- `docs/guide/README.md`:
  - Add `- [How do I skip post-verification?](review-and-verification.md#how-do-i-skip-post-verification)` under `## Review and verification`.
- `docs/guide/cards.md`:
  - Update `What kinds of cards will I see?` and `What do done check and merged cards tell me?` to include the Post-verification card and its Skip button.
- `docs/guide/pull-requests.md`:
  - Update `When does the app try to merge?` to note that skipping post-verification skips auto-merge and leaves merging to the user.
- Update `Source:` references in edited guide files and update `viewer/app/API.md` if it lists card kinds or press actions.

#### 4.4 Protocol test (`viewer/test/protocol-rules.test.js`)
- Add `'post_verify'` to `leadKinds` so the schema-to-doc parity test passes.

### 5. Edge cases & non-goals

- **Skip clicked right as verifier finishes:** Hub serialization via `withThread` plus synchronous relay of `resolve` makes the race deterministic — whichever arrives first (`press('skip')` vs `resolve`) wins; the loser gets 422 `card is already answered`, and the lead follows the winner.
- **Skip clicked between posting `post_verify` and starting the verifier:** `sessions.start` checks the card inside `withThread` and rejects `--post-verify <card-id>` with 422 once settled.
- **Skip clicked when lead crashed:** Skip still settles the card to `skipped`, stops the bound verifier asynchronously, and returns 200; when the lead restarts, it sees the `skipped` card with no `done` and posts `done` immediately.
- **Double-click / stale tab on Skip:** Second press gets 422 `card is already answered`; UI disables the button while `pressing[card.id]` is true and transitions strictly from server `card.state`.
- **Archived thread:** Archiving retracts any running `post_verify` card; hub refuses Skip on archived threads with 409 `thread is archived`.
- **Quick and Skip verification modes:** Never post `post_verify` and never block `done`.
- **Existing threads:** Legacy `done` and `check` cards without any `post_verify` card continue to render and behave unchanged.
- **Non-goals:** No changes to pre-PR build verification or `full-run.sh`, no separate manual "Mark Done" button when post-verification finishes normally, and no changes to Quick/Skip verification levels.

### 6. Validation commands

Targeted suites covering this change (full suite runs before push per `AGENTS.md` `Test picker and full run`):

```bash
node --test viewer/test/protocol-rules.test.js viewer/test/app-check-card.test.js viewer/test/app-done-gate.test.js viewer/test/app-auto-merge.test.js viewer/test/app-post-verify.test.js
npm --prefix viewer run test:browser -- test/app-post-verify.spec.js test/app-check-card.spec.js
bash machine/test/run.sh
```

New tests to add:
- `viewer/test/app-post-verify.test.js`: unit/integration tests covering `post_verify` schema validation (single-repo `head`, multi-repo full-member `commits`, invalid fields), duplicate-running refusal, `done` blocked while `post_verify` is `running`, `--post-verify <card-id>` verifier binding and rejection once settled, `resolve` transitioning to `finished` and unblocking `done`, `retract` unblocking `done`, `press('skip')` marking `skipped` + stopping only the bound verifier outside `withThread` + enqueuing skip message (and succeeding cleanly with no live lead) + unblocking `done`, archive retracting a running card and 409 on Skip when archived, `handoff.js` blocking export while `post_verify` is running, race between `skip` and `resolve`, `status.js` reporting `Verifying` without suppressing `needs_you`, and `auto-merge.js` not merging when post-verification was skipped.
- `viewer/test/app-post-verify.spec.js`: Playwright browser test verifying the `post_verify` card renders in running state (indicator dot, copy, Skip button), clicking Skip transitions from `Skipping…` to `Post-verification skipped` (never flashing `Finished`) and removes the Skip button, and `Post-verification finished` renders cleanly above `done` and `check` cards (at both mobile and desktop viewports).

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-02

**Lanes:** claude / claude-opus-5-5; gpt / gpt-6.2-sol; cross-family: yes.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Skip fails with 409 `no live lead` when lead is down | upheld | Removed 409 on dead lead in §1.5; Skip settles and stops the verifier immediately, and restarted lead posts `done`. |
| intent | minor | Skip stops every lead-started verifier instead of only the steps-only one | upheld | Added `--post-verify <card-id>` binding in §1.4; Skip stops only bound verifiers. |
| intent | minor | Redundant `auto-merge.js` head-matching guard when Skip already posts no `check` | upheld | Cut the redundant `auto-merge.js` guard (§2.3); kept `head`/`commits` for restart & PR-head binding. |
| intent | minor | `Verifying` status label matches build verification instead of a new label | declined | Agreed mockups (`mockup-mobile-running.html`, `mockup-desktop-running.html`, Decision #6) explicitly show `Verifying`; keeping `Verifying` matches the mockups and `viewer/pages/threads.js:47`. |
| mechanics | blocking | Skip only settles card & queues message; dead lead fails outright | downgraded | Downgraded to `minor`: in wheelchair (`viewer/app/threads.js:650-677`), all lead-acted presses queue to the idle lead because the lead authors `done` fields; removed the dead-lead 409 so Skip always settles and stops the verifier immediately. |
| mechanics | blocking | Skip targets all lead-started verifiers and can race with session start | upheld | Added `--post-verify <card-id>` in §1.4; `sessions.start` checks active `running` state inside `withThread` and rejects starts once settled. |
| mechanics | major | Spooled `post_verify`/`resolve` receipts can mask Skip-vs-resolve race | upheld | Added `'post_verify'` and `'resolve'` to synchronous relay in `machine/service.js` (§1.2). |
| mechanics | major | Stopping verifier inside `withThread` holds lock; `sessions.stop` doesn't exist | upheld | Specified stopping bound verifiers outside `withThread` via `sessions.stopManagedSession` on fresh thread state (§1.5). |
| mechanics | major | Restart gaps after `resolve` before `done`, after `done` before `check`, and replayed Skip | upheld | Added explicit restart recovery branches for `running`, `skipped`, `finished`, and replayed Skip in §4.2. |
| mechanics | major | PR close/move/unready handling after Skip and binding Skip to exact head | upheld | Specified PR-gate refusal handling and exact `head`/`commits` binding for Skip in §4.2. |
| mechanics | major | Multi-repo `commits` membership undefined | upheld | Defined `commits` to require every member repo alias in the thread (§1.3). |
| mechanics | major | Pre-Done restart verification level before `post_verify` exists | upheld | Specified `wc.js session list` `verification` fallback before `post_verify`/`done` exists in §4.2. |
| mechanics | major | Handoff can export after-Done fix while `post_verify` is running | upheld | Added active `post_verify` check to `quietReason` in `viewer/app/handoff.js` (§2.2). |
| mechanics | minor | Archive leaves `post_verify` labeled Running; `press` lacks archive guard | upheld | Retract open `post_verify` in `archive()` and throw 409 `thread is archived` on Skip in §1.5. |
| mechanics | minor | `needs_you: false` suppresses real action needs like Sessions ended | upheld | Left `collectNeeds(thread)` untouched in §2.1 so genuine needs are never suppressed. |
| mechanics | minor | Optimistic `answered` in `press()` can flash `Finished` on Skip | upheld | Excluded `post_verify` from `once` optimistic-answered set; render strictly from `card.state` and `pressing[card.id]` (§3). |
| mechanics | blocking | Playwright command didn't load `viewer/playwright.config.js` | upheld | Updated validation command to `npm --prefix viewer run test:browser -- ...` (§6). |
| mechanics | minor | `docs/guide/README.md` needs index entry for Skip | upheld | Added `How do I skip post-verification?` guide section and README index entry (§4.3). |

### Round 2 — 2026-12-02

**Lanes:** pending.

**Changed since Round 1:**
- §1.2: Added synchronous relay in `machine/service.js` for `post_verify` and `resolve`.
- §1.3: Defined multi-repo `commits` to require every member repo alias; added fast-fail `done` gate check in `hub.js`.
- §1.4: Added `--post-verify <card-id>` flag to `wc.js session start` / `sessions.js` binding verifiers to an active `post_verify` card and rejecting starts once settled.
- §1.5: Allowed Skip even with no live lead; moved verifier cancellation outside `withThread` using `sessions.stopManagedSession` on fresh state; added archive guard (409) and retraction of open `post_verify` in `archive()`.
- §2.1–§2.3: Kept `collectNeeds` untouched in `status.js`; blocked handoff export while `post_verify` is running (`handoff.js`); cut redundant `auto-merge.js` guard.
- §3: Excluded `post_verify` from optimistic `once` answered mutation; render settled states strictly from `card.state` and `pressing[card.id]`.
- §4.2–§4.3: Tightened restart recovery (`running`, `skipped`, `finished`, pre-`post_verify` verification level, replayed Skip), PR-gate refusal handling and head binding; added `How do I skip post-verification?` guide section and `docs/guide/README.md` link.
- §6: Fixed Playwright validation command to `npm --prefix viewer run test:browser -- ...` and added `bash machine/test/run.sh`.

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
- 2026-12-02: Round 1 triaged (16 upheld, 1 downgraded, 1 declined); all 17 counted findings folded into Spec; starting Round 2.
