---
slug: thread-agent-activity
status: ready-for-review   # planning | ready-for-review | approved | implementing | verifying | done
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

## Spec

A strip just above the thread page's composer that lists the thread's helper agents that are busy or stuck, and nothing else. It disappears when none are.

### Who is shown

A session of this thread appears on the strip when all of these hold:

- It is not a lead (current or superseded) and it is a managed session. Internal in-process subagents (`viewer/app/internal-agents.js`) are never shown.
- It is live and not finished, using the Agents projection's own `finished` rule (`viewer/app/agents.js:166`: `!live || finished === true`).
- Its Agents state (`viewer/app/agents.js:166`) is `working`, `waiting` (waiting on its children), or `not-started`; **or** it is stuck (below).

Everything else (idle, finished, stopped, died) is absent. Rows for the sub-lead and each of its workers appear as separate rows. Order: by start time (`turn_started_at`, else `created_at`), oldest first.

### Stuck

A shown session is stuck when any of these hold, first match giving the reason text:

1. An open app-posted `needs` card in the thread names that session (permission needed, stuck at startup, quiet agent). Reason: that card's title.
2. `quiet_stage >= 1` (`viewer/app/quiet.js`: the app has reminded it after its turn ended without a report). Reason: `Quiet <N>m`, N = whole minutes since its turn ended.
3. Its `status` is `waiting` (the start is held for an account). Reason: `Waiting for an account`.

An idle session that is stuck is shown (that is how a helper owing a report reappears). No new timers are added.

### Data

New route `GET /wheelchair/api/threads/:id/helpers`, behind the same thread guard and auth as the other `/threads/:id` routes (`viewer/app/routes.js:73`). It returns `{ helpers: [...] }`, each entry:

| Field | Meaning |
|---|---|
| `name` | Session name |
| `title` | The Agents screen's `display_title` |
| `role` | Session role |
| `state` | `working`, `waiting`, `not-started` or `idle` |
| `step` | The Agents activity's current step label (`activity.current.label`), or null |
| `since` | ISO time of the current turn's start (`turn_started_at`, else `created_at`) |
| `stuck` | null, or `{ reason }` per Stuck above |

It reuses the Agents projection for that one thread (factor a per-thread builder out of `buildAgents` in `viewer/app/agents.js` so the `/agents` route and this route share it; `/agents` output must not change). An archived or unknown thread returns `{ helpers: [] }` / the guard's usual refusal respectively. The route is read-only.

### Placement and look

Agreed mockups below are the target. In words:

- Sits directly above `#composer` (`viewer/pages/thread.html:66`), inside the main column, on phone and desktop. The header and the lead's working spinner are unchanged.
- Hidden entirely when `helpers` is empty or the thread is archived.
- Collapsed (default): one line, at least 44px tall, with a dot, a summary and a chevron. Summary: `N working` (N = shown helpers that are not stuck), with ` · M may be stuck` when M > 0, followed by the latest step: the `step` of the non-stuck helper with the most recent `since`, if any. The panel border and dot turn amber when M > 0.
- Tapping the line expands it to one row per helper: pulsing dot (amber when stuck), title, then the step (or the stuck reason, in amber), a role pill, elapsed time since `since` (`4m`), and for a stuck helper a badge with the reason. Tapping again collapses. Expanded/collapsed is remembered per thread for the browser session.
- Each row is a link to the Agents screen at `?lead=<thread id>&agent=<session name>` (`viewer/pages/agents.js:276`, `:283`).
- Text is plain text, never HTML. Long titles and steps truncate with an ellipsis.

### Updating

The thread page fetches the helpers route on the same poller and cadence as the chat poll (`viewer/pages/thread.js:4601`, every 2 s, paused while the page is hidden). A failed fetch leaves the last strip as it was; it never shows an error banner. A helper whose session finishes disappears on the next successful poll; when the last one goes, the strip goes.

### Docs

Add an answer to `docs/guide/threads.md` (and its line in `docs/guide/README.md`) on what the strip shows, when it disappears, and what "may be stuck" means, with `Source:` references.

### Non-goals

No finished line or lingering rows, no change to the header or lead spinner, no chat messages, no terminal output, no new agent reporting duties, no change to quiet detection or to `/agents` output.

### Validation

- `node --test viewer/test/app-thread-helpers.test.js` (new): the route's selection (lead excluded, internal subagents excluded, finished/stopped/idle excluded, working/waiting/not-started included, idle-but-quiet included), each stuck reason and its precedence, ordering, archived thread empty, unknown thread refused.
- `node --test viewer/test/app-agents.test.js`: `/agents` output unchanged after the refactor.
- `npm --prefix viewer run test:browser -- test/app-thread-helpers.spec.js` (new): strip hidden with no helpers; collapsed summary text and latest step; expand/collapse; stuck amber state and badge; row link target; strip disappears after the helper finishes; phone 390x844 and desktop 1280x800 screenshots compared by eye against the mockups.

### Mockups

| Path | Screen / state | Size |
|---|---|---|
| docs/plans/thread-agent-activity/artifacts/mockup-a-strip-working-phone.html | Thread, two agents working | 390x844 |
| docs/plans/thread-agent-activity/artifacts/mockup-a-strip-working-desktop.html | Thread, two agents working | 1280x800 |
| docs/plans/thread-agent-activity/artifacts/mockup-a-strip-stuck-phone.html | Thread, one working, one may be stuck (expanded) | 390x844 |
| docs/plans/thread-agent-activity/artifacts/mockup-a-strip-stuck-desktop.html | Thread, one working, one may be stuck | 1280x800 |

The other mockup files in `artifacts/` (A finished, B, C) are not targets.

## Deferred

| # | Item | Why it can wait | Source | Notes for the follow-up |
|---|------|-----------------|--------|-------------------------|

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Review Rounds

### Round 1 — 2026-12-09

**Lanes:** intent (pending); mechanics (pending); cross-family: pending.

**Input:** `479f339aa`. **State:** reserved.

**Changed since Round 0:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log
