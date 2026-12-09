---
slug: thread-agent-activity
status: verifying   # planning | ready-for-review | approved | implementing | verifying | done
created: 2026-12-09
---

# See helper agents working from the thread

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows. Source map: `MAP.md`.

## Open Questions

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Mode is two-part. | Collin picked it on the mode card. | user |
| 2 | "Stuck" uses signals the app already has (quiet-agent detection, a session that died, a start still waiting for an account); no new timeout is invented. | IDEA.md constraint: no new reporting duties; quiet detection already escalates at 10 minutes. | defaulted |
| 3 | Tapping an agent in the view opens the Agents screen focused on that agent. | Named in IDEA.md "What good looks like". | defaulted |
| 4 | The data comes from the same projection as the Agents screen (`viewer/app/agents.js`), reused, not re-derived on the thread page. | MAP.md: the thread's compact chat lacks derived states, titles and activity; duplicating that logic would drift. | defaulted |
| 5 | The view includes every managed agent in the thread (lead's helpers, the sub-lead and each worker); internal in-process helpers are left out. | Collin picked "All real agents"; internal helpers often report no status. | user |
| 6 | Placement A: a strip just above the composer, collapsed to a count plus the latest step, tap to expand the list of agents. | Collin picked A on the placement card. | user |
| 7 | Overlap with cedee46aa532: moot. That thread tidies the header controls; placement A leaves the header and lead spinner untouched, so nothing shared remains. Shared work: thread header; that thread was doing it then. | Decision 6 moved this feature out of the header. | defaulted |
| 8 | No finished state: each agent leaves the strip as soon as its session finishes, and the strip disappears when none are left. A stuck agent stays (it has not finished). | Collin, in chat: if helpers aren't working and work remains, the lead is on it and its spinner shows, so nothing should linger after a session ends. | user |
| 9 | Mockups agreed: strip A working and stuck, phone 390x844 and desktop 1280x800 (four files under Mockups). The A finished, B and C mockups are not targets. | Collin pressed Agree them; finished state dropped by decision 8. | user |
| 10 | Supersedes part of 2: a session that died or was stopped leaves the strip like any finished one; the existing "session ended" needs card and the lead's restart cover it. Stuck = quiet detection has reminded it, it is waiting for an account, or an open system needs card names it. | Decision 8: nothing lingers after a session ends. | defaulted |
| 11 | The strip gets its own small read-only endpoint, polled by the thread page alongside the chat poll, instead of adding fields to the compact chat body. | Keeps the chat cache and its ETag rules out of it (MAP.md: chat cache invalidation not traced); same 2-second cadence. | defaulted |
| 12 | Idle live helpers (turn ended, not waiting on children, not stuck), e.g. a designer awaiting feedback, are not shown. | They are not working; showing them would make a quiet thread look busy. Quiet detection turns a helper that owes a report into "stuck". | defaulted |
| 13 | A helper waiting on its starter's answer is not shown. | Round 1 (both lenses): it is not working; Collin's rule (decision 8) is that the lead's spinner covers the gap. | review-round-1 |
| 14 | Quiet counts as stuck only while the helper's turn is still ended; a start held for an account is a normal row, not stuck. | Round 1: the reminder starts a new turn without resetting `quiet_stage`; account queuing is normal. Supersedes the account part of 10. | review-round-1 |
| 15 | The strip lives inside the sticky composer, with the expanded list capped at min(40vh, 6 rows). | Round 1 mechanics: a sibling above the form would scroll away. | review-round-1 |

## Spec

A strip just above the thread page's composer that lists the thread's helper agents that are busy or stuck, and nothing else. It disappears when none are.

### Flow

```mermaid
flowchart LR
  S[thread sessions] --> P["buildAgents([thread])[0]"]
  P --> F{shown?}
  F -- "working / not-started / waiting on own children / stuck" --> R["GET /threads/:id/helpers"]
  F -- "idle / waiting on starter / finished" --> X[left out]
  R --> T[thread page poll, every 2 s]
  T --> U[strip inside the composer]
  U -- tap row --> A["Agents screen ?lead=&agent="]
```

### Who is shown

A session of this thread appears on the strip when all of these hold:

- It is not a lead (current or superseded) and it is a managed session. Internal in-process subagents (`viewer/app/internal-agents.js`) are never shown.
- It is live and not finished, using the Agents projection's own `finished` rule (`viewer/app/agents.js:166`: `!live || finished === true`).
- Its Agents state (`viewer/app/agents.js:166`) is `working` or `not-started`, or `waiting` **because it waits on its own children** (`waiting_on` names a child, as for a sub-lead with workers running); **or** it is stuck (below).
- A helper whose `waiting_on` is its starter (it asked a question and ended its turn, `viewer/app/agents.js:155-158`) is **not** shown: it is not working, and the lead (spinner) or a question card covers it.

Everything else (idle, waiting on its starter, finished, stopped, died) is absent. Rows for the sub-lead and each of its workers appear as separate rows. Order: by start time (`turn_started_at`, else `created_at`), oldest first.

### Stuck

A shown session is stuck when either holds, first match giving the reason:

1. An open app-posted `needs` card in the thread names that session (permission needed, stuck at startup, quiet agent). Reason: that card's title. A quiet-agent card (`viewer/app/quiet.js:30-32`) counts only under the same conditions as rule 2 below; once the helper is working again it is not stuck even while that card stays open.
2. `quiet_stage >= 1` **and** `turn_ended === true` **and** it is not waiting on its own children (the same exemption quiet detection uses, `viewer/app/quiet.js:8-9`) (`viewer/app/quiet.js`: the app has reminded it after its turn ended without a report, and it has not started a new turn since). Reason: `Quiet <N>m`, N = whole minutes since its turn ended. Once the reminder starts a new turn, rule 2 no longer applies (`quiet_stage` alone is not reset by a turn starting).

An idle session that is stuck is shown (that is how a helper owing a report reappears). A start held for an account (`status: waiting`, Agents state `not-started`) is **not** stuck: it is shown as a normal row with the step text `Waiting for an account`. No new timers are added.

### Data

New route `GET /wheelchair/api/threads/:id/helpers`, behind the same thread guard and auth as the other `/threads/:id` routes (`viewer/app/routes.js:73`). It returns `{ helpers: [...] }`, each entry:

| Field | Meaning |
|---|---|
| `name` | Session name |
| `title` | The Agents screen's `display_title` |
| `role` | Session role |
| `state` | `working`, `waiting`, `not-started` or `idle` |
| `step` | `Waiting for an account` for a start held for an account; else the Agents activity's current step label (`activity.current.label`); else null |
| `since` | ISO time of the current turn's start (`turn_started_at`, else `created_at`) |
| `stuck` | null, or `{ reason }` per Stuck above |

The route first returns `{ helpers: [] }` for an archived thread (explicit check of the thread record, not relying on the projection). Otherwise it calls the existing Agents projection for that one thread, `buildAgents([thread], {}, [], {})[0]` as `viewer/app/polling.js:24` already does, and walks that row's session tree; `/agents` is not changed. An unknown thread gets the guard's usual refusal. The route is read-only.

### Placement and look

Agreed mockups below are the target. In words:

- It is the first child inside `#composer` (`viewer/pages/thread.html:66`), above the composer box, so it shares the composer's sticky bottom position (`viewer/pages/thread.css:224`) and stays visible while Collin scrolls back through older messages. The floating jump buttons stay above it. The header and the lead's working spinner are unchanged.
- Hidden entirely when `helpers` is empty or the thread is archived.
- Collapsed (default): one line, at least 44px tall, with a dot, a summary and a chevron. Summary: up to three parts joined with ` · `, each omitted when zero: `N agents working` (`1 agent working`; N = shown helpers that are working or waiting on their own children and not stuck), `K waiting for an account`, `M may be stuck`; then the latest step: the `step` of the most recent (`since`) working, non-stuck helper, if any. A helper held for an account is never counted as working. The panel border and dot turn amber when M > 0.
- Tapping the line expands it to one row per helper: pulsing dot (amber when stuck), title, then the step under it (or nothing when `step` is null), a role pill, then on the right either elapsed time since `since` (`4m`) for a non-stuck helper or, for a stuck one, an amber badge with the stuck reason in place of the time. The reason appears only in the badge, never repeated in the step slot. Tapping again collapses.
- The expanded list is capped at `min(30dvh, 4 rows)` and scrolls inside itself beyond that, so a build with many workers, the pinned cards and an open phone keyboard still leave conversation visible.
- The composer is hidden during a lead handoff (`viewer/pages/thread.js:1099`), and the strip with it; that is intended, as a handoff is brief and its own state shows. Expanded/collapsed is remembered per thread for the browser session.
- Each row is a link to the Agents screen at `?lead=<thread id>&agent=<session name>` (`viewer/pages/agents.js:276`, `:283`).
- Text is plain text, never HTML. Long titles and steps truncate with an ellipsis.

### Updating

The thread page fetches the helpers route on the same poller and cadence as the chat poll (`viewer/pages/thread.js:4601`, every 2 s, paused while the page is hidden), independently of whether the chat poll got a `304`. It skips the fetch (and hides the strip) while the latest chat data lists no live session other than the lead (`viewer/app/chat.js:444`). A failed fetch leaves the last strip as it was; it never shows an error banner. A helper whose session finishes disappears on the next successful poll; when the last one goes, the strip goes.

### Docs

Add an answer to `docs/guide/threads.md` (and its line in `docs/guide/README.md`) on what the strip shows, when it disappears, and what "may be stuck" means, with `Source:` references.

### Non-goals

No finished line or lingering rows, no change to the header or lead spinner, no chat messages, no terminal output, no new agent reporting duties, no change to quiet detection or to `/agents` output.

### Validation

- `node --test viewer/test/app-thread-helpers.test.js` (new): the route's selection (lead excluded, internal subagents excluded, finished/stopped/idle excluded, waiting-on-children included, waiting-on-starter excluded, working/not-started included, idle-but-quiet included), each stuck reason and its precedence, quiet not stuck once a new turn starts (`quiet_stage` 1, `turn_ended` false), a sub-lead with `quiet_stage` 1 waiting on running workers not stuck, an open quiet-agent card ignored while the helper works, account-held start shown with `Waiting for an account`, not stuck and not counted as working, archived package coordinator thread empty, ordering, archived thread empty, unknown thread refused.
- `npm --prefix viewer run test:browser -- test/app-thread-helpers.spec.js` (new): strip hidden with no helpers; collapsed summary text and latest step; expand/collapse; stuck amber state and badge; row link target; strip disappears after the helper finishes; with a long transcript scrolled up, the strip stays visible above the composer; with enough helpers to overflow, the expanded list scrolls inside its cap; on a phone with a build progress pin and the strip both expanded, part of the conversation stays visible; summary reads `1 waiting for an account` for a lone account-held helper; phone 390x844 and desktop 1280x800 screenshots compared by eye against the mockups. Add the spec to `viewer/test/firefox-specs.js` (it covers scroll and layout).

### Mockups

| Path | Screen / state | Size |
|---|---|---|
| docs/plans/thread-agent-activity/artifacts/mockup-a-strip-working-phone.html | Thread, two agents working | 390x844 |
| docs/plans/thread-agent-activity/artifacts/mockup-a-strip-working-desktop.html | Thread, two agents working | 1280x800 |
| docs/plans/thread-agent-activity/artifacts/mockup-a-strip-stuck-phone.html | Thread, one working, one may be stuck (expanded) | 390x844 |
| docs/plans/thread-agent-activity/artifacts/mockup-a-strip-stuck-desktop.html | Thread, one working, one may be stuck | 1280x800 |

The other mockup files in `artifacts/` (A finished, B, C) are not targets. Where the mockups and this Spec differ in text (the stuck mockup's `Waiting for an account` row is no longer stuck; the stuck badge replaces the elapsed time), the Spec wins; the mockups set layout, sizes and colours.

## Deferred

| # | Item | Why it can wait | Source | Notes for the follow-up |
|---|------|-----------------|--------|-------------------------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| 1 | When the chat poll returns 304 and the helpers response changes, the strip updates; when the helpers request fails, the strip keeps its last state and chat still refreshes. | 1 |
| 2 | After lead succession, a helper still working that was started by the previous lead appears exactly once, and its row opens that helper on the Agents screen. | 1 |

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Review Rounds

### Round 1 — 2026-12-09

**Lanes:** intent claude; mechanics gpt; cross-family: yes.

**Input:** `479f339aa`. **Outcome:** unclean (3 upheld major).

**Changed since Round 0:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Quiet reminder leaves a working helper amber (`quiet_stage` not reset on turn start) | upheld | Stuck rule 2 requires `turn_ended === true`; test added; decision 14 |
| intent | major | `waiting` also covers waiting on the starter; such a helper would show as working | upheld | Shown only when waiting on its own children; decision 13; test added |
| intent | minor | Account-held start shouldn't be amber | upheld | Normal row with step `Waiting for an account` |
| intent | minor | Wording differs from mockups; reason repeated in step and badge | upheld | `N agents working`; reason only in badge, replacing time; Spec wins over mockup text |
| intent | minor | Refactor of buildAgents unnecessary | upheld | Use `buildAgents([thread])[0]` like polling.js |
| intent | minor | Fetch every 2 s even with no helpers | upheld | Skip while chat lists no live non-lead session |
| mechanics | major | Waiting-for-starter ambiguity | upheld (same as intent 2) | As above |
| mechanics | major | Quiet stuck never clears | upheld (same as intent 1) | As above |
| mechanics | major | Strip above sticky composer scrolls away; unbounded list | upheld | Strip inside `#composer`; list capped and scrolls; browser checks added; decision 15 |
| mechanics | minor | Mockups vs row contract | upheld (same as intent 4) | As above |
| mechanics | minor | Add spec to Firefox list | upheld | Added to Validation |
| mechanics | minor | 304 / failed helpers fetch behaviour | check-once-built | Check Once Built 1 |
| mechanics | minor | Helper of a previous lead after succession | check-once-built | Check Once Built 2 |

### Round 2 — 2026-12-09

**Lanes:** intent claude; mechanics gpt; cross-family: yes.

**Input:** `7fbaabb17`. **Outcome:** clean (7 minor, all fixed).

**Changed since Round 1** (diff `479f339aa..7fbaabb17` of the Spec):
- Who is shown: `waiting` only when waiting on its own children; waiting on the starter excluded.
- Stuck: quiet needs `turn_ended === true`; account-held start no longer stuck, shown with step `Waiting for an account`.
- Data: `step` field; projection via `buildAgents([thread])[0]`, no refactor.
- Placement: strip inside `#composer`; summary wording; badge replaces time for stuck rows; list cap `min(40vh, 6 rows)`.
- Updating: independent of chat 304; skip fetch with no live non-lead session.
- Validation: new selection/stuck tests, scroll and overflow checks, Firefox list.
- Mockups note: Spec wins over mockup text. New Check Once Built section.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Quiet-agent needs card keeps a working helper amber | upheld | Rule 1 applies rule 2's conditions to quiet-agent cards; test added |
| intent | minor | Account-held helper counted as working | upheld | Separate `K waiting for an account` summary part; test added |
| intent | minor | Strip hidden with the composer during handoff | upheld | Stated as intended in Placement |
| intent | minor | Expanded list crowds phone with keyboard | upheld | Cap `min(30dvh, 4 rows)` |
| mechanics | minor | Cap ignores sticky build pin | upheld | Same cap; phone test with both expanded |
| mechanics | minor | Sub-lead waiting on workers regains Quiet badge | upheld | Rule 2 exempts waiting on own children; test added |
| mechanics | minor | `1 agent working` for account-held helper | upheld (same as intent 2) | As above |
| mechanics | minor | Archived package coordinators kept by buildAgents | upheld | Explicit archive check first; test added |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

| T1 | Define and test the authenticated helper projection (tricky) | viewer/app/routes.js, viewer/app/agents.js or local selector, viewer/test/app-thread-helpers.test.js | Standard / claude-sonnet-5-5 | wc-c19bd4f9435e-worker | `node --test viewer/test/app-thread-helpers.test.js` | done |
| T2 | Render and test the thread activity strip (tricky) | viewer/pages/thread.{html,css,js}, viewer/test/app-thread-helpers.spec.js, viewer/test/firefox-specs.js | Standard / claude-sonnet-5-5 xhigh | wc-c19bd4f9435e-worker-3 | `npm --prefix viewer run test:browser -- test/app-thread-helpers.spec.js` | done |

| T3 | Preserve chat at keyboard height (remediation, tricky) | viewer/pages/thread.css and existing phone pin test | Light / claude-haiku-5-5 | wc-c19bd4f9435e-worker-4 | `npm --prefix viewer run test:browser -- test/app-thread-helpers.spec.js --grep "phone with the build pin"` | done |
| T4 | Use the agreed starting-only summary behavior (remediation, tricky) | viewer/pages/thread.js and existing count test | Light / claude-haiku-5-5 | wc-c19bd4f9435e-worker-5 | `npm --prefix viewer run test:browser -- test/app-thread-helpers.spec.js --grep "only working and waiting helpers"` | done |

| T5 | Preserve chat with a multiline draft at keyboard height (tricky) | viewer/pages/thread.css and phone pin test | Light / claude-haiku-5-5 xhigh | wc-c19bd4f9435e-worker-8 | Browser phone pin check | done |
| T6 | Keep long stuck reasons readable (tricky) | viewer/pages/thread.css and stuck browser test | Light / claude-haiku-5-5 | wc-c19bd4f9435e-worker-9 | Browser stuck badge check | done |
| T7 | Reuse the quiet detector’s waiting exemption (tricky) | viewer/app/agents.js and helper unit tests | Light / claude-haiku-5-5 | wc-c19bd4f9435e-worker-7 | Helpers and Agents Node tests | done |

## Log

Build accepted: approval d63345a9-ff8e-41a1-a162-75910a9881e6

- 2026-12-09 — T2 owns Check Once Built #1. The sub-lead owns the integrated succession and agent link check in row #2, with a route regression from T1. The sub-lead owns the guide and source references.
- 2026-12-09 — Choice: T1, selector: exported helpers from agents.js, with no new module.
- 2026-12-09 — Choice: T1, cards: the three current app reasons qualify, with permission then startup then quiet used as a tie-break among simultaneously open cards.
- 2026-12-09 — Choice: T1, card title: used the recorded title with the app’s known title as a fallback.
- 2026-12-09 — Choice: T1, quiet duration: used turn_ended_at and fell back to created_at, clamping at zero.
- 2026-12-09 — Choice: T1, account hold: suppressed stuck reasons for a queued start, even if an older startup card is open.
- 2026-12-09 — Choice: T1, session state: excluded finished and superseded nodes even when a stale card remains.
- 2026-12-09 — Choice: T1, route test: checked that machine-secret access matches chat and that anonymous requests get the same refusal.
- 2026-12-09 — T1 accepted (band: self): reviewed the route, selector and test diff, and reran the targeted command, 12 passed and 0 failed. Merged a7189f1da.
- 2026-12-09 — Superseded T1’s card allowlist and fixed title fallback during integration. The first open app-posted needs card that names the session supplies its title, with the Spec’s quiet exception. The targeted route and Agents suites passed again, 32 tests.
- 2026-12-09 — T2 attempt 1 did not pass review (band: self). A same-step new turn could keep stale elapsed time and latest step, ordinary not-started helpers counted as working, and an in-flight fetch could render after chat lost its last live helper. Rewritten brief preserves the working candidate, adds regression checks, and escalates the Standard lane from CLI default effort to xhigh.
- 2026-12-09 — Choice: T2, layout: used the native thread column at desktop widths and lowered the four-row cap when expanded pins take phone space.
- 2026-12-09 — Choice: T2, polling: reused the chat tick, started the two requests independently, and paused helpers while the composer is hidden by a handoff.
- 2026-12-09 — Choice: T2, elapsed time: used <1m, whole minutes, and hours plus minutes.
- 2026-12-09 — Choice: T2, summary: added Helper starting or Helpers starting only when a regular start is all there is to show.
- 2026-12-09 — Choice: T2, latest step: used the newest actual working turn even if its step is empty, with later rows breaking ties and unparseable times ranked oldest.
- 2026-12-09 — Choice: T2, chat synchronization: hid the strip in the chat render after the handoff update and discarded pending answers after eligibility was lost.
- 2026-12-09 — Choice: T2, scroll and focus: kept list scroll and row focus across redraws, and kept bottom-following readers at the bottom through strip size changes.
- 2026-12-09 — Choice: T2, hidden state: cleared the summary and rows when hiding the strip.
- 2026-12-09 — Choice: T2, test fixtures: used live waiting sessions to avoid the fake machine reaping them and seeded a fresh helper after handoff.
- 2026-12-09 — Choice: T2, browser coverage: added the spec to Firefox, observed windowing and amber states, and strengthened 304 and chevron assertions before comparing screenshots.
- 2026-12-09 — T2 accepted (band: self): reviewed the corrected implementation and test diff, reran Chromium and Firefox with screenshot mode, and compared all four approved mockups. Merged 7a586227e.
- 2026-12-09 — Integrated Check Once Built #2 passed on Chromium and Firefox against the real route and Agents page. The final height formula keeps 30dvh as a hard limit even when the viewport is shorter than one row divided by the cap. The focused overflow and expanded-pin checks passed in both browsers. Added the API route entry and remapped shifted guide references from the comparison commit.
- 2026-12-09 — Verification 1 found a short-phone visibility issue and extra starting-only wording. The lead directed both fixes and confirmed the desktop strip should span the real thread column, with no sidebar redesign or Deferred row. Both Check Once Built rows passed independently.
- 2026-12-09 — Choice: T3, pin cap: retained the existing vh fallback before the dvh rule.
- 2026-12-09 — Choice: T3, test: verified actual inner scroll movement after resizing.
- 2026-12-09 — T3 accepted (band: self): reviewed the conditional cap and reran the 390×844 and 390×550 browser assertions, both browser projects passed.
- 2026-12-09 — Choice: T4, accessibility: named the toggle only when its count and step text are both empty.
- 2026-12-09 — Choice: T4, test: identified the exact button by accessible name and verified its id.
- 2026-12-09 — Choice: T4, summary comment: clarified that ordinary starts remain visible as rows.
- 2026-12-09 — T4 accepted (band: self): reviewed the plain-text and toggle changes, and reran the targeted Chromium and Firefox cases. The starting-only fallback wording was removed as the lead directed.
- 2026-12-09 — Verification 2 passed both Check Once Built rows and confirmed the starting-only wording and desktop layout. The lead directed a second fix for conversation space with a growing draft and first fixes for a long clipped stuck reason and a quiet sub-lead whose child is waiting on it.
- 2026-12-09 — Choice: T7, predicate binding: used a local alias for the shared quiet predicate. The regression sits next to the positive quiet exemption test it complements.
- 2026-12-09 — T7 accepted (band: self): reviewed the predicate and fixture, and reran the helpers and Agents suites with 33 passing tests.
- 2026-12-09 — T5 candidate did not pass acceptance (band: self). The first draft used a selector that could not match the sibling helper strip and Firefox measured 17 px, below the 20 px test minimum. The rewritten brief corrects the selector and reserves another 16 px. Escalated the Light lane from CLI default to xhigh within this remediation attempt.
- 2026-12-09 — Choice: T5, layout: reserved 88 px for the pin’s surrounding controls and a visible conversation line, with separate vh and dvh forms. The package roadmap is outside the scrollable pin-list region and was outside the tested build-pin composition.
- 2026-12-09 — Choice: T5, test: checked computed and rendered heights before the draft, tested the rendered 52 px limit again after the draft grew, and reset inner scroll position before checking movement.
- 2026-12-09 — T5 accepted (band: self): corrected the selector for the sibling layout and reran the required phone test in Chromium and Firefox with an empty and a multiline draft.
- 2026-12-09 — Choice: T6, badge: retained the 40% width allowance and wrapped longer reasons in the same pill.
- 2026-12-09 — Choice: T6, test: reloaded after changing the mocked reason and checked its own scroll and client widths.
- 2026-12-09 — T6 accepted (band: self): reviewed the badge diff and reran the full-reason assertion on Chromium and Firefox.
