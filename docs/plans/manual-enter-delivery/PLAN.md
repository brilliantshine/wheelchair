---
slug: manual-enter-delivery
status: ready-for-review   # planning | ready-for-review | approved | implementing | verifying | done
created: 2026-12-14
---

# Stop agents waiting on manual Enter

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

None open.

## Watch List

Things noticed that need looking into — not yet decisions for the user. Written down the
moment they're spotted so they can't be forgotten, surfaced to the user one line at a
time as they appear, and emptied before Stage 1 exits.

Each item ends up settled by the agent (noted in the Log), promoted to an Open Question,
promoted to a Constraint or Accepted Risk, or waved off by the user.

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Mode: thorough | Collin picked Thorough on the mode card | user |
| 2 | This thread's agents do not rely on app delivery; lead and sub-lead watch terminals and files and submit stuck messages by hand | Collin: "assume that delivery does not work in the app for this. work around the app." | user |
| 3 | Fold in six related threads: Recover terminal message delivery (75dcf02f0dab), Recover a held lead draft safely (50b0f92be9d2), Recover browser terminal draft submission (1acc3b1193ae), Recover uncertain chat after terminal typing (844981eb7e2b), Fix Antigravity's early handoff to queued messages (e7943105068a), Fix stalled follow-up messages to idle designer (27ee29b777e4). Kept separate: Pi enrollment (7dd35715a979), Codex first hook (f5146889cb1a), Codex stay-on-model prompt (85b10ddf4e08), lead follow-through H1 (33156df82608) | All six are a pasted message not being submitted or its start not being recognized; the others are different problems. Card 5e2b8725 | user |
| 4 | Enter authority: Wheelchair presses Enter on its own paste on proof (box empty and focused before; paste landed and stable; nothing else typed since; no foreign visible text), then confirms the start from the transcript, with automatic recovery. Exact text matching no longer gates Enter. Same rule for leads and non-leads. Supersedes agent-messages-stuck Decision 5 for fresh pastes and Enter-only continuations | Exact matching failed on ordinary payloads (multiline+wrap, `…`, slow echo); the lead path already uses a landed-paste rule (`machine/lib/lead-input.js:1123`). Design comparison: option B with a positive-contradiction check (planning draft 63462f1e); option A rejected as fragile per CLI redraw. Card 16f8aba0 | user |
| 5 | Shared rule lives in a new `machine/lib/own-paste.js`, called by `message-start.js` and `lead-input.js`; connectors only report empty/focused/working/paste marker/overlays and best-effort visible text | One owner for one rule; connectors stop needing exact layout models | defaulted |
| 6 | An edited owned lead draft (Collin changes Wheelchair's pasted text in the browser terminal) is handed to Collin: the receipt becomes "may have sent" with Take back, and his Enter is allowed and recorded | Keeps his edit and matches thread 844981eb7e2b's ask; refusing his Enter is the current surprise | defaulted |
| 7 | Foreign keys from a raw `tmux attach` client: detect with tmux activity if Check Once Built row 1 shows tmux separates them; otherwise accept the remaining few-second window as a rare path | Browser typing is already caught by the typing stamp; raw attach typing inside a seconds-long window is a two-actor race | defaulted |
| 8 | Starting numbers: paste-land timeout 3 s, handoff settle 1.5 s, at most 2 automatic Enter-only continuations per message, queue watchdog 3 min, provider-queued bound 10 min; tunable from the live check | Reasonable first values; the live check measures them | defaulted |
| 9 | Live acceptance: an isolated live harness run before merge (all four providers, lead and non-lead, the case matrix in S9) with zero manual keys and no stall alerts; after install, Collin counts manual Enters over a day of normal hearth use (via the Check it yourself card, not a Spec item) | Catches problems before merge; the day of use is the real goal. Card ad6d548c | user |

## Spec

A plan with visible work lists its agreed mockups under “Mockups” (path, screen/state, size) instead of describing the look in prose.

### Scope

This thread owns the concerns of the six folded threads (Decision 3); their stub summaries and the plans they cite are inputs. Pi/OpenRouter, Codex first-hook recovery, the Codex stay-on-model prompt and lead follow-through bookkeeping are out of scope.

The settled design, grown as decisions land. Bar: a fresh agent with no conversation
history can implement from this section alone — behavior, boundaries, edge cases,
non-goals, and concrete validation commands.

### Behaviour

**Paths.** Every message Wheelchair types into an agent's terminal goes through one of: enrolled lead input (`machine/lib/lead-input.js`, leads on Claude, Codex, Antigravity, Kimi), watched non-lead delivery (`machine/lib/message-start.js` via `viewer/app/sessions.js` `startWatchedDelivery`, non-leads on the same four), or legacy submit (startup `[wc:role]` messages, Send now, restart context, consultation). Pi/OpenRouter is out of scope and keeps its path.

**S1 — Own-paste rule (`machine/lib/own-paste.js`, new).** Exports:
- `pasteLanded(observe, {timeoutMs, stableMs})`: after the paste, poll the screen about every 100 ms up to the paste-land timeout (3 s); landed when two reads at least 150 ms apart both show the box non-empty or a paste marker, focused, no overlay. Not landed → no Enter; outcome `paste_unconfirmed`.
- `continuity(session, record)`: true only when the session instance and pane are the same as at paste, the terminal-typing stamp is unchanged, and (if Check Once Built row 1 holds) no tmux client key activity after `pasted_at`. The record is stored durably on the attempt or receipt: `{pasted_at, physical:{server,target}, typing_stamp, client_activity_at_paste, landed_observation}`.
- `contradicts(visible, payload)`: true only when readable box text contains something not in the payload, comparing with whitespace collapsed and ignoring `…` truncation and paste-marker chips. Unreadable or partial text never contradicts.
Enter is allowed when the box was empty and focused before the paste, `pasteLanded`, `continuity`, and not `contradicts`. Exact text equality is not required anywhere on these paths. `wrappedPaste` may remain in connectors but gates nothing.

**S2 — Non-lead path (`machine/lib/message-start.js`, `machine/service.js` message-start wiring).** `guard()` uses S1 for the post-paste and Enter-only checks. Before any key, if the screen shows working, a provider overlay is settling, or idle has not been stable for the handoff settle time (1.5 s), return `not_ready` with `no_keys: true`; this is not an alert. Machine restart `recover()` re-proves continuity for a pasted-not-entered attempt instead of marking it blocked: continuity holds → recovery step 1; otherwise step 4.

**S3 — Lead path (`machine/lib/lead-input.js`, `machine/lib/lead-terminal.js`).** Fresh paste uses `pasteLanded` instead of the single 50 ms read. A buffered retry uses S1 continuity and contradiction instead of exact `draft === input.text`. Browser-terminal Enter on an unedited owned draft is that receipt's Enter-only continuation (written ahead as possible Enter, settled by transcript). An edited owned draft follows Decision 6. Confirmed permission responses keep their current path. `pending_candidates` replay after machine restart uses the same continuity rule.

**S4 — Connectors.** Antigravity and Kimi opt into transcript recovery of held attempts (`messageStartRecoverDraftMismatch`, today Codex and Claude only). Each connector's `observeTerminalState` reports `empty`, `focused`, `working`, `paste_indicator`, overlays and best-effort visible text. Antigravity: queued delivery waits for the handoff settle after a Stop with continuation inactive, so a message never lands in Antigravity's own queue; missing-Stop fallback stays at the idle grace (20 s) unless the live check supports a shorter Antigravity-only grace on an `idle-finished` reading.

**S5 — Hub recovery and alerts (`viewer/app/message-start.js`, `sessions.js`, `delivery-checks.js`).** One chain per target, FIFO, head held until its chain settles; every step first scans the bound transcript after the chain's own boundary.
1. Pasted, not started, box holds the paste, continuity intact → automatic Enter-only continuation; at most 2 per message, at least 5 s apart, each re-checking S1.
2. Enter sent, no start in the window, box still holds the paste with continuity → one Enter-only continuation.
3. Enter sent or paste unconfirmed, box empty, complete scan finds no start → the existing single automatic re-paste.
4. Continuity broken, scan unsafe, or the provider-queued state lasting over 10 min → no keys; stuck alert. Dismissing it re-checks without sending keys, then allows only step 1 or 3 if they now hold.
`not_ready` and a busy target post no card and do not set `prompt_hold`; the head is retried on the next tick or turn end. A non-empty box before paste that Wheelchair did not paste is a user draft: never touched, existing `prompt_stuck`/draft card. Wheelchair's own held paste is recognized by its continuity record and never described as the user's draft. `message_start_failed` body names the case: held because the terminal was taken over; may have sent, checking; nothing typed, screen unreadable. New queue watchdog: when the head entry of a live, ready, turn-ended target with no hold card has waited over 3 min, post "messages waiting, nothing is moving them" and log which `canDeliver` condition blocks. `quiet.js` is unchanged.

**S6 — Receipts in the app.** A lead receipt that may have sent shows Take back (kept across reload, with a warning that it may already have sent) and Retry delivery only when step 3 conditions hold. A later identical send stays a separate message.

**S7 — Startup messages.** Legacy submit for `[wc:role]` adds `pasteLanded` before Enter and the handoff settle; Codex first-hook recovery stays out of scope.

**S8 — Docs.** Update `docs/guide/` sections on missed messages and stuck screens (and their `Source:` lines) and add `own-paste.js` to `machine/AGENTS.md`.

**S9 — Live delivery check (`test-support/smoke/live.js`, `live.sh`).** Add `--only delivery` (and extend `live.sh`'s tool check so `agy` and `kimi` are required only when selected). In the isolated harness (temp state, ports other than 7373/7374, real CLIs), for each of Claude, Codex, Antigravity and Kimi, as a lead and as a non-lead (worker or sub-lead): a short line; a multiline message that also soft-wraps; a payload that makes the box show `…` or a paste chip (narrow pane); three messages queued while the agent is busy; for Antigravity, a message queued right as a Stop arrives with the pane still busy; and a scripted browser-terminal takeover after paste (Wheelchair sends no Enter; the test's own Enter settles exactly one delivery). Pass: each message starts exactly one turn, in queue order, with zero keys from the test except the takeover case; no `draft_mismatch` in the machine log; no `prompt_stuck` or `message_start_failed` card. The run writes a table of provider × role × case → turns started, keys sent, alerts, and lists paths not exercised (machine crash between paste and Enter, raw `tmux attach` typing, missing Antigravity Stop, provider-queued timeout, hub restart mid-chain if not run). A provider whose CLI is not signed in is reported as not exercised, not passed.

### Invariants
- Wheelchair re-pastes only when the box is empty and a complete bound scan shows no start.
- An Enter-only continuation requires the box non-empty with continuity intact, so it cannot create a second copy.
- Evidence counts for a chain only after its own boundary; the next chain is reserved only after settlement, so a late receipt never settles a newer message.
- A user's own draft is never pasted over, submitted or cleared by Wheelchair.
- Restarting an agent (new pane) breaks continuity: the old attempt is scanned against its own transcript; if not started, it is delivered fresh to the new pane. Existing live-restart rules (confirmed stop, restart context first) are unchanged.

### Validation (targeted)
- S1: `bash machine/test/run.sh machine/test/own-paste.test.js` (new: wrap+newline, `…`, paste chip, slow echo, foreign text, stamp change, pane change).
- S2: `bash machine/test/run.sh machine/test/message-start-core.test.js machine/test/message-start.test.js machine/test/message-start-evidence.test.js machine/test/connectors-contract.test.js`
- S3: `bash machine/test/run.sh machine/test/lead-input.test.js machine/test/lead-terminal.test.js`
- S4: `bash machine/test/run.sh machine/test/agy-submit-recovery.test.js machine/test/idle-backstop.test.js machine/test/connectors-contract.test.js`
- S5: `npm --prefix viewer test -- test/app-message-start-core.test.js test/app-message-start.test.js test/app-durable-delivery-admission.test.js test/app-idle-backstop.test.js test/app-quiet.test.js`
- S6: `npm --prefix viewer test -- test/app-terminal-typing-integration.test.js` and `npm --prefix viewer run test:browser -- test/app-message-start.spec.js`
- S7: `bash machine/test/run.sh machine/test/service.test.js`
- S9: `bash test-support/smoke/live.sh --only delivery` (costs model turns; run once on the final build)

### Non-goals
Pi/OpenRouter delivery; Codex first-hook recovery; the Codex stay-on-model prompt; lead follow-through bookkeeping; replacing the terminal with a provider's own input channel.

A Mermaid diagram of the flow belongs here, added by Stage 2 at approval — not while the
Spec is still churning. See `protocol/diagrams.md`.

## Deferred

Optional; present only in the lighter modes.

| # | Item | Why it can wait | Source | Notes for the follow-up |
|---|------|-----------------|--------|-------------------------|

## Accepted Risks

Real issues consciously not fixed, each with the reason. Part of the spec, not review
scaffolding — an implementer should read these, and later review rounds must not
re-raise them. Rare paths per `protocol/app/realism.md` land here in every mode, with round
`review-round-N`, `verification-N` or `lead-check`.

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

Review findings only the built code can settle, per `protocol/app/realism.md`. Record each
row as a scenario and observable expected outcome drawn from the Spec. Applicable rows are
validated by the assigned task or by the sub-lead on the integrated build, and verifiers
check them against the built code in Full and Quick. A listed row is settled for later
review rounds and stays as review history.

| # | What to check | Round |
|---|---------------|-------|
| 1 | After a server-side paste into the pane, tmux client/session activity does not change, but a key typed in an attached client does; if not separable, Decision 7's fallback applies | planning |
| 2 | Antigravity: an early Stop while the pane is still busy, a normal Stop, and a missing Stop each deliver the next queued message once, with nothing entering Antigravity's own queue; record the fallback time | planning |
| 3 | Codex: Enter sent after the landed-and-stable poll submits the message instead of being taken as a newline from the paste burst | planning |

## Review Rounds

At most eight numbered rounds per thread. Commit `**Input:**` and `**State:** reserved`
before dispatching the first reviewer. Persist `**Outcome:** clean` or `**Outcome:** unclean`
with triage (superseding `**State:** reserved`), or `**State:** abandoned` when discarding
a round's reports for a reopened plan.

### Round 1 — <date>

**Lanes:** <family / model>; <family / model>; cross-family: <yes|no>.

**Input:** `<spec-revision>`. **State:** reserved.
<!-- Replace **State:** reserved with **Outcome:** clean | unclean on triage, or **State:** abandoned if discarded. -->

Written for every round, including one where the table below stays empty. The table gets a row
per finding, so a clean round would otherwise leave no record of which gate ran — which is the
round where knowing it matters most.

<!-- Before any round has completed: whole Spec in scope. After a completed round: list what changed since the last completed round's Input (saved before/after Spec reference or explicit diff, including changes in abandoned briefs and after-approval edits; for legacy plans without recorded refs, an explicit changed-sections diff from saved history). -->

**Changed since Round N-1:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

Reported severity is the reviewer's opinion; the lead verdict
(`upheld`/`downgraded`/`declined`/`accepted-risk`/`check-once-built`/`user-decision`) is what gates the
exit. Downgrades and declines cite evidence.

## Prior Work

Parts of the Spec already built before this plan reached Stage 3 — adopted from outside
with work already done, or left behind by an implementation run that died partway.

Stage 3 does not re-implement `pre-existing` items and does not touch their code. Stage 4
verifies them exactly as rigorously as everything else: this code has never been through
the gate, so skipping it would leave the least-trustworthy part of the change as the only
part nobody checked.

Ambiguous evidence means **not done**. A wrong "done" is a silent hole; a wrong "not done"
costs a worker one look.

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|
|           | pre-existing / partial | | high / low |

`partial` items are implemented by Stage 3 — the brief names what exists so the worker
completes it instead of restarting it.

## Implementation Tasks

Filled by Stage 3. One row per worker brief.

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

Session id = the `thread_id` of a `codex exec` lane, so remediation can resume it.

## Log

Free-form running notes: deviations discovered mid-implementation, scope events,
anything a future session needs that fits nowhere above.
