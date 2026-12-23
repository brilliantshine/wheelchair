---
slug: verification-gap-details
status: ready-for-review   # planning | ready-for-review | approved | implementing | verifying | done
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

## Spec

### S1. The `gaps` field

`progress` gains an optional field `gaps`, allowed only with `stage: verify` and `phase` `fixing` or `clean`; refused on `build`, `review` and verify `checking`. When present it holds 1–50 items and is the whole current list for that pass (never a delta). Each item has exactly:

- `id`: non-empty, at most 40 characters, unique in the array; stable across re-posts within a pass.
- `summary`: one line, 1–200 characters: the judging agent's plain-words description for Collin.
- `detail`: 1–1200 characters, newlines allowed: the checker's GAP text verbatim, cut by the poster with a trailing `…` when longer.
- `outcome`: `fixing`, `fixed`, `rare`, `deferred`, `waiting` or `left`.

Cross-checks in `validate` (`viewer/app/card.js`, `kind === 'progress'` block):
- `phase: fixing` with `gaps`: `found` equals the count of `fixing`/`fixed`/`waiting`/`left` items and `fixed` equals the count of `fixed`; otherwise refused with `progress counts are invalid`.
- `phase: clean` with `gaps`: every outcome is `rare` or `deferred`; verify `clean` stays count-free as today.
- A card without `gaps` validates exactly as today.

### S2. Lead re-post keeps the list

In `viewer/app/cards.js` `addCard`, alongside the build `tasks` carry-over: when a lead posts a `stage: verify` progress card without `gaps` while a non-planning sub-lead is live, and the current pin is a verify card with the same `pass` and `phase` that has `gaps`, the new record copies `gaps`, `found` and `fixed` from the old pin. Otherwise no carry-over.

### S3. Outcomes over a pass

- A gap sent to remediation (or, for the lead's own fixes, to its fix) starts `fixing` and becomes `fixed` in the re-post that raises `fixed`.
- A rare-path gap is `rare`; a lighter-mode deferred gap is `deferred`. Both appear on the pass's `fixing` card if it has one, and on its `clean` card.
- A gap that survives two fix attempts becomes `waiting` while the question is with Collin, then `left` (shipped as it is, or fix dropped), `deferred`, or back to `fixing`.
- A pass with no gaps carries no `gaps`.

### S4. Protocol edits

- `protocol/app/cards.md` progress table: one row for `gaps` stating S1's shape, limits, count rules and the S2 carry-over; one sentence saying the thread shows an expandable gap list on verify cards that carry it, pinned and in chat.
- `protocol/app/sub-lead.md`, Finishing and verifying:
  - Step 3: after merging and judging, give each gap an id and one plain line for Collin; keep the verifier's text as its detail.
  - Step 4 (PASS): the `clean` card carries any `rare` gaps.
  - Step 4a: deferred gaps are listed `deferred`; on "Defer them and finish" the `clean` card lists them as `deferred` (plus any `rare`).
  - Step 5: post `phase: fixing` with `gaps` (remediation gaps `fixing`, plus this pass's `rare`/`deferred`); on each accepted remediation task re-post with that gap `fixed`.
  - Step 6: re-post with the surviving gap `waiting`; the next re-post after Collin answers follows S3.
- `protocol/app/lead.md` §1 small-fix bullet: when its verifier reports gaps, judge them (`realism.md`) and post `phase: fixing` with `gaps` per S3, marking a gap `fixed` when its fix is committed; the `clean` card carries any `rare` gaps. After-done fixes, PR repairs and someone else's PR already follow step 1's progress steps; where a section restates the progress steps separately, point it at step 1 rather than repeating the rule.

### S5. Viewer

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

Update the user-guide entry covering progress cards (`docs/guide/`, via `docs/guide/README.md`) to say verification passes list their gaps.

### Owners

- `viewer/app/card.js` `validate`: the `gaps` field and every count and phase rule. Callers: the `card.js` CLI and the hub (`viewer/app/cards.js:343`).
- `viewer/app/cards.js` `addCard`: the lead re-post carry-over (S2).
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
6. After a re-post, the earlier card is `replaced` and keeps its own list.
7. Carry-over: a lead re-post with no `gaps`, same pass and phase, live build sub-lead, copies `gaps`/`found`/`fixed` (seed the old pin with distinct counts); a different pass or no live sub-lead copies nothing.

`viewer/test/app-threads.spec.js` (Playwright), extending the progress dropdown tests:
8. The pinned verify card expands and collapses; rows show outcome words and summary; detail opens per row and renders `<b>` as text.
9. After a new pass is posted, the earlier pass's chat card still expands with its own list; list ids are unique.
10. A verify card without `gaps` and a review card show no toggle.
11. At phone width the open list has no horizontal overflow (tag only this test `@firefox`).

Commands:
- `npm --prefix viewer test -- test/app-hub.test.js`
- `npm --prefix viewer run test:browser -- app-threads.spec.js`

## Deferred

| # | Item | Why it can wait | Source | Notes for the follow-up |
|---|------|-----------------|--------|-------------------------|

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-23

**Lanes:** intent lens (claude); mechanics lens (other family); cross-family: yes.

**Input:** `8e0d415e3888d3ddf319a58b62b3a9611724dacf`. **State:** reserved.

**Changed since Round 0:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log
