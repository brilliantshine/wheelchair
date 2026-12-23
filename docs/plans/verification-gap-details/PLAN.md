---
slug: verification-gap-details
status: verifying   # planning | ready-for-review | approved | implementing | verifying | done
created: 2026-12-23
---

# See the gaps each verification pass found

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

None.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Mode is two-part | Collin picked it on the mode card | user |
| 2 | Small fixes and after-done fixes the lead verifies also show their gaps, not only planned builds | IDEA.md says "a build or fix"; small fixes are where gaps are least visible today | defaulted |
| 3 | Gaps appear once a pass's outcome is known (after the lead or sub-lead judges them), not live while checkers run | Each gap must show what happened to it; that is only known after judging | defaulted |
| 4 | Each gap shows one plain-words line written by the judging agent, with the checker's own wording behind it | IDEA.md asks for plain words; checker text is technical but useful as evidence | defaulted |
| 5 | A pass's gaps show on its verify progress card, which expands to list them like the build task dropdown; each pass's card stays in the chat as history. No separate page | Collin picked "On the progress card" (card 2f523b51-64e7-19c1-f9fe-55da05df64af) | user |
| 6 | Only verification passes get the gap list; plan review progress keeps showing counts and review findings stay in PLAN.md | Collin picked "Verification only" (card eebed952-0f29-7595-d82e-bccf18558634) | user |
| 7 | The list is an optional `gaps` field on verify `progress` cards, checked by `viewer/app/card.js` `validate` (shared by the CLI and hub, `viewer/app/cards.js:11`). Rejected: deriving it from committed REMEDIATION-N.md/PLAN.md like `machine/lib/build-progress.js` does for tasks | Small fixes have no plan (Decision 2); rare and deferred gaps aren't in REMEDIATION-N.md; a parser would be a second route for the same card. Planning draft compared both | defaulted |
| 8 | A lead re-post of a verify card without `gaps` while a build sub-lead is live keeps the pinned list, extending the existing build `tasks` carry-over in `addCard` (`viewer/app/cards.js:82-90`) | The lead sets `choice_waiting` on the sub-lead's line (sub-lead.md step 6) but doesn't hold the list | defaulted |
| 9 | Outcomes: being fixed, fixed, set aside as too rare, deferred, waiting on you, and left as is (shipped as-is or fix dropped at Collin's choice) | Without "left as is", a settled gap would read "waiting on you" forever in chat history | defaulted |
| 10 | A long checker text is cut with "…" rather than refusing the card | A long GAP line must never block posting the progress card | defaulted |
| 11 | Every re-post of a pass stays in chat as today; no folding of duplicate cards | Out of scope; changes how all progress history shows | defaulted |
| 12 | Mockups agreed: gallery version gv-00a6c1f4-f495-467a-abc8-68c487451824, group ga-e4600086-6c3f-438c-95ba-6fbb36f38230, question ccfca10a-5171-cfe7-e461-d49bec50a103. Files in order: 4f1db695-d3ef-40ab-84b7-2e8e40a59422 `docs/plans/verification-gap-details/artifacts/mockup-verify-folded-v2.html` (Phone: folded pin and closed gaps, 390×844); d99c7f0b-d71a-4568-bf05-bd7f9e036fb3 `.../mockup-verify-expanded-v2.html` (Phone: expanded gaps and checker wording, 390×844); c0004175-6a6e-4715-ad58-ce80fb4ef1d9 `.../mockup-verify-history-v2.html` (Phone: earlier and later verification passes, 390×844); 112beb10-46e9-4aa2-8af9-b663005d8246 `.../mockup-verify-desktop-v2.html` (Desktop: expanded gaps in thread, 1280×800). The v2 set replaces the first draft's text arrows with the build dropdown's chevron icon, at Collin's request | Collin approved the redrawn set | user |
| 13 | Supersedes 11 in part: a replaced verify progress card that carries `gaps` stays in the chat when it is the last card of its pass; other replaced progress cards stay hidden as today | The chat drops replaced cards (`viewer/app/chat.js:628`), so earlier passes would vanish; keeping only each pass's last card avoids one chat card per re-post | review-round-1 |
| 14 | With `gaps`, `found` is the number of listed gaps (every outcome) and `fixed` the number marked fixed | One count rule for every list, including all-deferred passes and a waiting gap later deferred; matches the agreed history mockup ("2 gaps, 1 fixed" over one fixed and one rare row). Without `gaps`, counts work as today | review-round-1 |
| 15 | A non-baseline full-run failure is listed as a gap like a checker's gap | It is what stopped the pass; leaving it out would hide the real reason | review-round-1 |
| 16 | Supersedes the pass-only grouping in 13: a replaced verify card with `gaps` stays in chat unless the next progress card after it is a re-post of the same pass (same `pass`, `stage: verify`, phase `fixing` or `clean`); the rule lives in one helper in `viewer/app/chat.js` used by every chat list | Each fix restarts attempt numbering at 1, so grouping by `pass` would hide earlier sequences; a new attempt or fix always starts with a `checking` or `build` card | review-round-2 |
| 17 | The lead's Final-tip gate is its own verification sequence: its first verifier or full run posts a verify `checking` card at pass 1, and a failure is that pass's gap | Gives a gate full-run failure without a fresh verifier a pass to belong to | review-round-2 |

## Spec

```mermaid
flowchart TD
  A[Checker reports gaps for a pass] --> B[Build lead or thread lead judges each gap]
  B --> C[Posts the pass's progress card with its gap list and each gap's outcome]
  C --> D{Every gap settled?}
  D -- "fix in progress" --> E[Re-post same pass as each gap is fixed]
  E --> D
  D -- "pass ends" --> F[Next pass or the fix starts a new card]
  F --> G[Earlier pass's last card stays in the chat, list still expandable]
  C --> H[Pinned line shows counts; tap to open the list]
```

### S1. The `gaps` field

`progress` gains an optional field `gaps`, allowed only with `stage: verify` and `phase` `fixing` or `clean`; refused on `build`, `review` and verify `checking`. When present it holds 1–50 items and is the whole current list for that pass (never a delta). Each item has exactly:

- `id`: non-empty, at most 40 characters, unique in the array; stable across re-posts within a pass.
- `summary`: one line, 1–200 characters: the judging agent's plain-words description for Collin.
- `detail`: 1–1200 characters, newlines allowed: the checker's GAP text verbatim, cut by the poster with a trailing `…` when longer. For a full-run failure (Decision 15) it is the failing suite and test names and the first error lines from the run's log.
- `outcome`: `fixing`, `fixed`, `rare`, `deferred`, `waiting` or `left`.

Cross-checks in `validate` (`viewer/app/card.js`, `kind === 'progress'` block):
- `phase: fixing` with `gaps`: `found` equals the number of items and `fixed` equals the number whose outcome is `fixed`; otherwise refused with `progress counts are invalid`. Today's rule that `fixing` needs `found >= 1` holds automatically.
- `phase: clean` with `gaps`: every outcome is `rare` or `deferred`; verify `clean` stays count-free as today.
- A card without `gaps` validates exactly as today.

### S2. Lead re-post keeps the list

In `viewer/app/cards.js` `addCard`, alongside the build `tasks` carry-over: when a lead posts a `stage: verify` progress card without `gaps` while a non-planning sub-lead is live, and the current pin is a verify card with the same `pass` and `phase` that has `gaps`, the new record copies `gaps`, `found` and `fixed` from the old pin. Otherwise no carry-over.

### S3. Outcomes over a pass

- A gap sent to remediation (or, for the lead's own fixes, to its fix) starts `fixing` and becomes `fixed` in the re-post that raises `fixed`.
- A rare-path gap is `rare`; a lighter-mode deferred gap is `deferred`. Both appear on the pass's `fixing` card if it has one, and on its `clean` card.
- A gap that survives two fix attempts becomes `waiting` while the question is with Collin, then `left` (shipped as it is, fix dropped, or left unpublished), `deferred`, or back to `fixing`.
- A pass whose gaps are all deferred (lighter mode) or all rare and that still does not pass is shown on a `fixing` card with every gap listed (Decision 14), posted before the next attempt's `checking` card. A `waiting` gap later deferred or left is re-posted the same way.
- A non-baseline full-run failure after a verifier PASS is added to that pass's list as one gap (`fixing`), alongside any `rare` or `deferred` gaps already judged, and handled like any other.
- A pass with no gaps carries no `gaps`.

### S4. Protocol edits

- `protocol/app/cards.md` progress table: one row for `gaps` stating S1's shape, limits, count rules and the S2 carry-over. Replace in place the sentence saying verify cards render without a dropdown (`protocol/app/cards.md:113-115`) with one saying verify cards that carry `gaps` show an expandable gap list, pinned and in chat, and each pass's last card stays in the chat.
- `protocol/app/sub-lead.md`, Finishing and verifying:
  - Step 3: after merging and judging, give each gap an id and one plain line for Collin; keep the verifier's text as its detail.
  - Step 4 (PASS): the `clean` card carries any `rare` gaps.
  - Step 4a: deferred gaps are listed `deferred`; on "Defer them and finish" the `clean` card lists them as `deferred` (plus any `rare`).
  - Step 4 full-run failure: list it as a gap per S3.
  - Step 4a: replace in place "count and list only those gaps" (`protocol/app/sub-lead.md:437`): deferred gaps stay in the pass's list and count (Decision 14), and only the remaining gaps go to remediation. All-deferred: before starting the re-check, post the pass's `fixing` card with every gap `deferred` (S3).
  - Step 5: replace in place the sentence that sets `found` to the remediation gaps (`protocol/app/sub-lead.md:435-438`): post `phase: fixing` with `gaps` (remediation gaps `fixing`, plus this pass's `rare`/`deferred`), counts per Decision 14; on each accepted remediation task re-post with that gap `fixed`.
  - Step 6: re-post with the surviving gap `waiting`; the next re-post after Collin answers follows S3.
- `protocol/app/lead.md` §1 small-fix bullet: when its verifier reports gaps, judge them (`realism.md`) and post `phase: fixing` with `gaps` per S3, marking a gap `fixed` when its fix is committed; the `clean` card carries any `rare` gaps. After-done fixes, PR repairs, someone else's PR and the **Final-tip gate** (`protocol/app/lead.md`, step 8) follow the same rule: name the Final-tip gate explicitly; where a section restates the progress steps separately, point it at step 1 rather than repeating the rule. A full-run failure on any of these is listed as a gap per S3. The Final-tip gate is its own sequence (Decision 17): when it starts a verifier or a full run, post a verify `checking` card at pass 1 (then 2 for a retry); a failure, including a full run with no fresh verifier, is listed on that pass's `fixing` card; post `phase: clean` once the gate passes. In a multi-repo build the gate is one sequence for all members: a pass covers every member checked in it, and its card lists every member's gaps, each `detail` naming the repository.

### S5. Viewer

Chat history (Decision 16): one helper in `viewer/app/chat.js` decides which replaced cards the chat keeps, and both places that drop replaced cards use it (the `publicCards` filter at `:628` and the result's `cards` list at `:698`, which `viewer/app/compact.js` `projectChat` reads). A replaced `progress` card with `stage: verify` and `gaps` is kept unless the next `progress` card after it in thread order is a re-post of the same pass: `stage: verify`, same `pass`, phase `fixing` or `clean`. All other replaced cards stay hidden as today. So each pass of each sequence (a build, each fix, the Final-tip gate) keeps exactly one card in chat: its last.


Owner: `viewer/pages/thread.js` `renderCard`, `progress` case, plus its stylesheet. A verify progress card with `gaps` gets the same fold control as the build task list, pinned and in chat, each with its own open state. The control has `aria-expanded` and `aria-controls` pointing at `progress-gaps-pin` or `progress-gaps-chat-<card id>`.

- Open: one row per gap with its outcome in words ("Being fixed", "Fixed", "Set aside as too rare", "Saved for the follow-up", "Waiting on you", "Left as is") and its `summary`. The `detail` sits behind a per-row "Show checker’s wording" / "Hide checker’s wording" disclosure using the same chevron icon as the fold control (`icon('M6 9l6 6 6-6', 16)`, `viewer/pages/thread.js:5471`), never a text arrow; shown as plain text with line breaks kept, never as HTML or markdown.
- Rows fit a phone with no horizontal overflow.
- Cards without `gaps`, `checking` cards and review cards render exactly as today. The folded line text is unchanged. `viewer/app/peers.js` is unchanged.
- Every arrow (fold control and per-row disclosure) is the build dropdown's SVG chevron, rotated when open as `.is-open .progress-toggle svg` does (`viewer/pages/thread.css:763-764`); no text characters.
- Layout and styling follow the agreed mockups. Sample gap text in them is illustrative.

#### Mockups

| File | Screen / state | Size |
|------|----------------|------|
| `docs/plans/verification-gap-details/artifacts/mockup-verify-folded-v2.html` | Phone: folded pin and closed gaps | 390×844 |
| `docs/plans/verification-gap-details/artifacts/mockup-verify-expanded-v2.html` | Phone: expanded gaps and checker wording | 390×844 |
| `docs/plans/verification-gap-details/artifacts/mockup-verify-history-v2.html` | Phone: earlier and later verification passes | 390×844 |
| `docs/plans/verification-gap-details/artifacts/mockup-verify-desktop-v2.html` | Desktop: expanded gaps in thread | 1280×800 |

### S6. Guide

Update the user-guide entry covering progress cards in `docs/guide/` to say verification passes list their gaps, and update its index `docs/guide/README.md` in the same change (CONTRIBUTING.md, Editing conventions).

### Owners

- `viewer/app/card.js` `validate`: the `gaps` field and every count and phase rule. Callers: the `card.js` CLI and the hub (`viewer/app/cards.js:343`).
- `viewer/app/cards.js` `addCard`: the lead re-post carry-over (S2).
- `viewer/app/chat.js` chat projection: which replaced verify cards stay in chat (S5).
- `viewer/pages/thread.js` `renderCard` progress case and its stylesheet: rendering.
- `protocol/app/cards.md`: the field contract. `protocol/app/sub-lead.md` steps 3–6 and `protocol/app/lead.md` §1: who posts what, when.

### Non-goals

Changing how gaps are judged or the attempt budget; acting on gaps from the card; review-pass findings; folding duplicate chat cards; any machine code change.

### Validation

`viewer/test/app-hub.test.js` (Node), extending the progress tests:
1. A verify `fixing` card with `gaps` is accepted, stored, and returned unchanged in the thread snapshot.
2. `gaps` is refused on `build`, `review` and verify `checking`.
3. Mismatched `found`/`fixed` vs outcome tallies are refused with `progress counts are invalid`.
4. `clean` with a `fixing` or `waiting` outcome is refused; `clean` with `rare`/`deferred` is accepted.
5. Limits refused: 51 items, duplicate `id`, a 201-character or multi-line `summary`, a 1201-character `detail`, an unknown outcome, an extra item key.
6. After a re-post, the earlier card is `replaced` and keeps its own list. In the chat timeline rows (`result.cards` and the compact projection), the last card of pass 1 is present after pass 2 starts; an earlier re-post of pass 1 is not; a replaced build or review progress card is not. With two sequences that each have a pass 1 (a build's attempt 1, then a later fix's build card and attempt 1), both pass-1 cards stay.
6a. A `fixing` card whose gaps are all `deferred`, with `found` equal to the item count and `fixed: 0`, is accepted.
7. Carry-over: a lead re-post with no `gaps`, same pass and phase, live build sub-lead, copies `gaps`/`found`/`fixed` (seed the old pin with distinct counts); a different pass or no live sub-lead copies nothing.

`viewer/test/app-threads.spec.js` (Playwright), extending the progress dropdown tests:
8. The pinned verify card expands and collapses; rows show outcome words and summary; detail opens per row and renders `<b>` as text.
9. After a new pass is posted, the earlier pass's chat card still expands with its own list; list ids are unique.
10. A verify card without `gaps` and a review card show no toggle.
11. At phone width the open list has no horizontal overflow (tag only this test `@firefox`).

Commands:
- `npm --prefix viewer test -- test/app-hub.test.js`
- `npm --prefix viewer test -- test/protocol-rules.test.js`
- `npm --prefix viewer run test:browser -- app-threads.spec.js`
- Plus every focused command `node test-support/pick-tests.js --base <merge-base>` selects for the changed files.

## Deferred

| # | Item | Why it can wait | Source | Notes for the follow-up |
|---|------|-----------------|--------|-------------------------|
| D1 | A replacement sub-lead recovers an interrupted pass's gap list and publishes any missing outcome before advancing | Only matters when the sub-lead dies between a saved decision and its card; the next pass still shows. Worst case an old row reads "Being fixed" | review-round-1 | Rebuild from the pinned card, REMEDIATION-N.md and PLAN.md Deferred/Accepted Risks; keep gap ids; re-post the pass's last card before the next `checking` (`protocol/app/sub-lead.md:40-62`) |

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| A pass with more than 50 merged gaps cannot list them all | Rare path: verifiers do not raise that many in ordinary builds | review-round-1 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-23

**Lanes:** intent lens (gpt); mechanics lens (gpt); cross-family: no (the intent start moved to gpt).

**Input:** `8e0d415e3888d3ddf319a58b62b3a9611724dacf`. **Outcome:** unclean.

**Changed since Round 0:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | blocking | Earlier passes vanish: chat drops replaced cards (`viewer/app/chat.js:628`) | upheld | Decision 13; S5 chat projection; test 6 |
| intent + mechanics | blocking | All-deferred pass has no valid card before the re-check | upheld | Decision 14; S3; S4 step 4a; test 6a |
| mechanics | blocking | Waiting gap later deferred leaves zero counted gaps | upheld | Decision 14 (found = all listed gaps) |
| intent + mechanics | major | Full-run failure after a verifier PASS has no list entry | upheld | Decision 15; S1 detail; S3; S4 |
| mechanics | major | Interrupted pass not recovered after a sub-lead restart | upheld → Deferred | D1 (hardening: stale label only) |
| mechanics | major | Final-tip gate not covered | upheld | S4 lead bullet names it |
| intent | minor | History mockup count vs tally rule | upheld | Decision 14 makes them agree |
| intent + mechanics | minor | Guide index not required | upheld | S6 |
| intent + mechanics | minor | Validation omits protocol-rules and picker-selected checks | upheld | Validation commands |
| mechanics | minor | Old sentences contradict new rules | upheld | S4 replace-in-place for cards.md and sub-lead.md step 5 |
| mechanics | minor | More than 50 gaps | accepted-risk (rare) | Accepted Risks |

### Round 2 — 2026-12-23

**Lanes:** intent lens (claude); mechanics lens (gpt); cross-family: yes.

**Input:** `883df77a8ffbdd45c131eb7bb217f5ebfd9a33e7`. **Outcome:** unclean.

**Changed since Round 1:** diff `8e0d415e3..883df77a8` on PLAN.md: Decisions 13–15; S1 count rule (found = all listed gaps) and full-run detail; S3 all-deferred, waiting→deferred/left and full-run bullets; S4 cards.md and sub-lead.md replace-in-place, steps 4/4a/5, Final-tip gate; S5 chat-history projection in `viewer/app/chat.js`; S6 guide index; Owners adds chat.js; Validation tests 6/6a and commands; Deferred D1; Accepted Risk (>50 gaps).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent + mechanics | major / blocking | Grouping by `pass` hides an earlier sequence's pass 1 once a fix starts its own attempt 1 | upheld (blocking) | Decision 16; S5; test 6 two-sequence case |
| intent + mechanics | minor / blocking | `result.cards` (`viewer/app/chat.js:698`) drops replaced cards again, so compact chat would lose them | upheld (blocking) | Decision 16: one helper for both filters; test 6 asserts on timeline rows |
| mechanics | major | Final-tip gate full run without a fresh verifier has no pass | upheld | Decision 17; S4 |
| mechanics | minor | Step 4a still says count and list only remaining gaps | upheld | S4 step 4a replace-in-place |

### Round 3 — 2026-12-23

**Lanes:** intent lens (claude); mechanics lens (gpt); cross-family: yes.

**Input:** `e977a066703cb0b6d1338563f9140bcdbf7e8039`. **Outcome:** clean.

**Changed since Round 2:** diff `883df77a8..e977a0667` on PLAN.md: Decisions 16–17; S5 chat-history rule (re-post of the same pass, one helper for both filters in `viewer/app/chat.js`); S4 Final-tip gate as its own sequence; S4 step 4a replace-in-place; test 6 timeline rows and two-sequence case.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Final-tip gate never posts `clean`, leaving a "checking" card as the newest line | upheld | S4 gate posts `clean` on pass |
| mechanics | major | Multi-repo member gates could share pass numbers and hide each other's cards | downgraded to minor: display only, loses no work or decision; multi-repo is uncommon | S4: one gate sequence for all members |
| mechanics | minor | "Leave it unpublished" has no terminal outcome | upheld | S3 `left` includes left unpublished |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Hub side of `gaps`: S1 validation, S2 lead carry-over, S5 chat-history helper; tests 1–7, 6a | viewer/app/card.js, cards.js, chat.js, compact.js (if needed); viewer/test/app-hub.test.js | standard xhigh (gpt, gpt-6.1-terra); rung 2: effort raised after attempt 1 returned no work | wc-dafd5f1b987d-worker-3 | `npm --prefix viewer test -- test/app-hub.test.js`; protocol-rules; picker Node commands | done |
| T2 | Viewer rendering of verify gap lists (S5 render), per v2 mockups; tests 8–11 (after T1) | viewer/pages/thread.js renderCard progress case, viewer/pages/thread.css; viewer/test/app-threads.spec.js | standard xhigh (gpt, gpt-6.1-terra); rung 2: effort raised after attempt 1 returned no work | wc-dafd5f1b987d-worker-5 | `npm --prefix viewer run test:browser -- app-threads.spec.js`; picker commands | done |
| T3 | Protocol and guide edits (S4, S6) | protocol/app/cards.md, sub-lead.md, lead.md; docs/guide/cards.md, docs/guide/README.md, `Source:` reference lines in any docs/guide/*.md; viewer/test/protocol-rules.test.js | standard (gpt, gpt-6.1-terra) | wc-dafd5f1b987d-worker-2 | `npm --prefix viewer test -- test/protocol-rules.test.js`; picker commands | done |

## Log

- 2026-12-23 — Build started; decomposed into T1 (hub), T2 (viewer, after T1), T3 (protocol and guide). All Spec work is this run; no pre-existing items. No Check Once Built rows. Deferred D1 out of scope.
- 2026-12-23 — T1 attempt 1 (wc-dafd5f1b987d-worker) reported it could not complete and changed no files; brief rewritten to work in committed steps, restarted at Standard with effort xhigh as wc-dafd5f1b987d-worker-3.
- 2026-12-23 — T3 boundary widened (lead answered worker-2): may remap `Source:` reference lines in any docs/guide/*.md shifted by its protocol edits; no other task touches those lines.
- 2026-12-23 — Choice: T1, viewer/app/card.js: a `clean` card with an unsettled gap outcome is refused with `invalid or missing field: gaps`.
- 2026-12-23 — Choice: T1, viewer/test/app-hub.test.js: phase, count, outcome and limit checks grouped in one test; carry-over tested through `addCard` directly, history through the API.
- 2026-12-23 — Choice: T1, viewer/app/chat.js: `chatCardSelector` keeps card ids in one reverse pass shared by both chat lists.
- 2026-12-23 — T1 accepted (band: scout; no scout tool available, read by me under the no-scout fallback): re-ran app-hub (78 pass). I moved a comment the helper had displaced and added the replaced review-card case Validation 6 names.
- 2026-12-23 — T2 attempt 1 (wc-dafd5f1b987d-worker-4) reported it could not complete and changed no files; brief rewritten to work in committed steps, restarted at Standard with effort xhigh as wc-dafd5f1b987d-worker-5.
- 2026-12-23 — Choice: T3, worker didn't report its choices (wrote 'none'); I listed 3: the guide answer cites only `protocol/app/cards.md:106`; the PR-repair and after-done progress paragraphs in lead.md were replaced by pointers to step 1; the README index entry has no "Includes" note.
- 2026-12-23 — T3 accepted (band: scout; no scout tool available, read by me under the no-scout fallback). protocol-rules passes (86). The picker-selected whole suites failed under concurrent load in tests unrelated to a docs-only diff (machine folder-tools-launch git-pid ENOENT twice, three viewer Node tests); the full run before push covers them. I fixed a sentence the worker split in lead.md step 1, named the Final-tip gate there as S4 requires, and wrote "the user" for "Collin" in the new protocol lines.
- 2026-12-23 — Choice: T2, viewer/pages/thread.js: the gap fold's open state is kept apart from the build fold's; checker wording opens per card and per gap, separately for the pin and the chat.
- 2026-12-23 — Choice: T2, viewer/pages/thread.css: rare, deferred, waiting and left rows use a muted circle mark (the mockups show only fixed, fixing and rare).
- 2026-12-23 — Choice: T2, viewer/test/app-threads.spec.js: the four new tests sit in their own describe block outside the phone/desktop loop; one uses a `constructor` gap id to check inherited names don't open a row; id uniqueness is checked before and after pass 2.
- 2026-12-23 — Choice: T2, folded pin: the pinned strip keeps its existing unboxed Show control (no border or chevron as in the folded mockup); that control belongs to every pinned card, not the progress card. It has no text arrow.
- 2026-12-23 — T2 accepted (band: scout; no scout tool available, read by me under the no-scout fallback). Re-ran `npm --prefix viewer run test:browser -- app-threads.spec.js`: 157 passed. Screenshots match the v2 mockups apart from the app's own surroundings; both the fold and the per-row arrows are the SVG chevron.
- 2026-12-23 — Verification attempt 1 on c63ed1c73: both verifiers (Gemini, then Claude) were blocked by a sandbox with no node_modules, Playwright or git history; their code read found no gaps. The lead directed option (b): count it as a pass with no gaps, with my own browser, picker and mockup evidence. The full run on c63ed1c73 passed (an earlier run's flaky machine test passed alone and on the rerun). 0 rare paths accepted.
