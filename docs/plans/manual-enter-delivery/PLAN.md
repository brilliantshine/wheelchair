---
slug: manual-enter-delivery
status: verifying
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
| 10 | Cut new Take back/Retry rules (old S6): receipts settle from transcript evidence after takeover or hold, then existing settlement-gated Take back and Retry apply | New rules contradicted existing receipt, typing-transfer and delivery-status design; settling from evidence meets folded thread 844981eb7e2b's aim more simply | review-round-1 |
| 11 | Send now skips the idle conditions of `settled` (keeps empty, focused, no overlay) | Send now exists to deliver mid-turn; "Earlier fixes stay" | review-round-2 |
| 12 | Antigravity non-lead early-Stop protection comes from `settled` alone, not a turn-end change | `onTurnEnded` has no pane or deferral; `settled` plus hub retry already prevents pasting into a busy pane | review-round-2 |
| 13 | Supersedes Decision 6: Collin's first edit of an owned lead draft settles the receipt immediately as handed to him; the text becomes his draft; the original stays in chat from a display-only list, noted "handed to you in the terminal" (no Take back; not recorded as sent). No transcript matching for handed-off receipts | Matching "any later turn" could credit a Send now turn to the original message; three rounds of findings on this rule, so cut rather than patch | review-round-3 |
| 14 | Split off: editing a lead's pending owned draft in the browser terminal (Decisions 6 and 13 no longer apply here). Edits stay refused as today; plain Enter on an unedited owned draft is still a continuation. Moved to a new thread "Let me edit a lead's pending message in the terminal" (stub card ee5ff5c4) | Drew upheld blocking/major findings in rounds 3-5 while the rest settled; routine delivery does not need it. Card 54cc2224 (split offer, Split it off) | user |
| 15 | Antigravity feedback survey (`How's the CLI experience so far?` with `[1] Good [2] Fine [3] Bad [0] Skip`): when an Antigravity pane shows *exactly* that feedback survey and nothing else, Wheelchair presses `0` (Skip) by itself, then the normal `settled` check and delivery proceed; anything that is not *exactly* that survey stays an overlay (`not_ready`, watchdog) | Collin picked A (Skip it automatically) on card db35d49f so Antigravity post-turn surveys do not stall routine delivery | user |

## Spec

A plan with visible work lists its agreed mockups under “Mockups” (path, screen/state, size) instead of describing the look in prose.

### Scope

This thread owns the concerns of the six folded threads (Decision 3); their stub summaries and the plans they cite are inputs. Pi/OpenRouter, Codex first-hook recovery, the Codex stay-on-model prompt, lead follow-through bookkeeping, and editing a lead's pending owned draft in the browser terminal (split off, Decision 14, even where a folded thread asked for it) are out of scope.

The settled design, grown as decisions land. Bar: a fresh agent with no conversation
history can implement from this section alone — behavior, boundaries, edge cases,
non-goals, and concrete validation commands.

### Behaviour

**Paths.** Every message Wheelchair types into an agent's terminal goes through one of: enrolled lead input (`machine/lib/lead-input.js`, leads on Claude, Codex, Antigravity, Kimi), watched non-lead delivery (`machine/lib/message-start.js` via `viewer/app/sessions.js` `startWatchedDelivery`, non-leads on the same four), or legacy submit (`machine/service.js` `runSubmit`: startup `[wc:role]` messages, Send now (`midTurn`) for agents not on enrolled lead input, restart context, and consultation for agents not on enrolled lead input). An enrolled lead's Send now goes through `lead-input.js` intent `send_now`, and an enrolled project lead's consultation through `lead-input.js` `submitConsultation`. Pi/OpenRouter is out of scope and keeps its path unchanged.

**S1 — Own-paste rule (`machine/lib/own-paste.js`, new).** Exports:
- `settled(observe, {settleMs})`: before any paste, the screen must show the box empty and focused, not working, no provider overlay, and idle continuously for the handoff settle time (1.5 s). Otherwise the caller returns `not_ready` (no keys sent). **Send now exemption:** for a Send now (`send_now` intent or legacy `midTurn`), `settled` skips the not-working and idle-duration conditions and keeps empty, focused and no-overlay; Send now still delivers during the current turn as today.
- `pasteLanded(observe, {timeoutMs, stableMs})`: after the paste, poll about every 100 ms up to the paste-land timeout (3 s); landed when two reads at least 150 ms apart both show the box non-empty or a paste marker, focused, no overlay. Not landed → no Enter; outcome `paste_unconfirmed`.
- `continuity(session, record)`: true only when the session instance and pane are the same as at paste, the terminal-typing stamp is unchanged, and (if Check Once Built row 1 holds) no tmux client key activity after `pasted_at`. The record is stored durably on the attempt or receipt: `{pasted_at, physical:{server,target}, typing_stamp, client_activity_at_paste, landed_observation}`.
- `contradicts(visible, payload)`: true only when readable box text, with **all** whitespace removed and `…` truncation and paste-marker chips ignored, is not contained in the payload with all whitespace removed. (Removing all whitespace, not collapsing it, keeps soft-wrapped long tokens from looking foreign.) Unreadable or partial text never contradicts.
Enter is allowed when `settled` held before the paste, `pasteLanded`, `continuity`, and not `contradicts`. Exact text equality is not required on any path. `wrappedPaste` may remain in connectors but gates nothing.

**S2 — Non-lead path (`machine/lib/message-start.js`, `machine/service.js` message-start wiring).** `guard()` uses `settled` before the paste and S1 for the post-paste and Enter-only checks; an unsettled screen returns verdict `not_ready` with `no_keys: true`. Machine restart `recover()` re-proves continuity for a pasted-not-entered attempt instead of marking it blocked: continuity holds → S5 step 1; otherwise S5 step 4.

**S3 — Lead path (`machine/lib/lead-input.js`, `machine/lib/lead-terminal.js`).**
- Before paste, `settled` gates as in S2 (with the Send now exemption); unsettled defers the input without an alert and retries on the next tick or turn end.
- Fresh paste uses `pasteLanded` instead of the single 50 ms read. This includes `submitConsultation` (project-lead consultations), whose retry also moves from exact `composer.draft === input.text` to S1 continuity and contradiction.
- A buffered receipt (`session.lead_input.receipts`, `session.lead_terminal.owned_draft`) is continued with S1 continuity and contradiction instead of exact `draft === input.text`, including after a machine restart. (`pending_candidates`, which replays deferred turn-end hook events, is unchanged.)
- Browser terminal on an owned draft (`lead-terminal.js` steps 5–6): Enter on an **unedited** owned draft is that receipt's Enter-only continuation (written ahead as a possible Enter, settled by transcript). Editing keys on an owned draft stay refused with `owned_draft_protected`, as today (editing a pending owned draft is split out, Decision 14). Non-owned drafts keep `browser_draft_submission_disabled`. Confirmed permission responses keep their current path.

**S4 — Connectors.** All four connectors opt into transcript recovery of held attempts (`messageStartRecoverDraftMismatch`; Antigravity and Kimi added). Each connector's `observeTerminalState` reports `empty`, `focused`, `working`, `paste_indicator`, overlays and best-effort visible text. Antigravity: for leads, `leadInputCompletion` in `connectors/agy/machine.js` treats a Stop with continuation inactive as terminal only once the pane shows the idle footer and not working (`isIdleFooter && !isWorkingPane`), using its existing deferral. Non-leads need no turn-end change: an early Stop may mark the turn ended, but S1 `settled` then returns `not_ready` until the pane has been idle 1.5 s, and the hub retries on its next tick, so a message never lands in Antigravity's own queue. Missing-Stop fallback stays at the idle grace (20 s) unless the live check supports a shorter Antigravity-only grace on an `idle-finished` reading. Per Decision 15, Antigravity reports its feedback survey (`How's the CLI experience so far?` with `[1] Good [2] Fine [3] Bad [0] Skip`) as an overlay in `observeTerminalState` and provides `dismissOverlayKeys` returning `['0']` when the pane shows *exactly* that survey and nothing else so Wheelchair presses `0` (Skip) before `settled` and delivery proceed; anything else stays an overlay (`not_ready`, watchdog).

**S5 — Hub recovery and alerts (`viewer/app/message-start.js`, `sessions.js`, `delivery-checks.js`).** One chain per target, FIFO, head held until its chain settles; every step first scans the bound transcript after the chain's own boundary.
1. Pasted, not started, box holds the paste, continuity intact → automatic Enter-only continuation; at most 2 per message, at least 5 s apart, each re-checking S1.
2. Enter sent, no start in the window, box still holds the paste with continuity → one Enter-only continuation.
3. Enter sent or paste unconfirmed, box empty, complete scan finds no start → the existing single automatic re-paste.
4. Continuity broken (other than a live takeover, below), scan unsafe, or the provider-queued state lasting over 10 min → no keys; stuck alert. Dismissing it re-checks without sending keys, then allows only step 1 or 3 if they now hold.

`not_ready`: posts no card, does not set `prompt_hold`, and does not consume `automatic_used`, the step 1/2 budget or a user authorization; the head is retried on the next tick or turn end.

**Terminal takeover after paste (leads and non-leads).** While the browser-terminal takeover lease is live, Wheelchair sends no keys and posts no card; the attempt is held as `held_takeover` and the bound transcript is scanned each tick. Collin's own Enter that starts a turn after the boundary settles the message once (non-leads: delivered; leads: as in S3). If the lease ends and the paste is still unsent with no start, step 4 applies with the "held because the terminal was taken over" wording.

**User drafts.** A non-empty box before paste that Wheelchair did not paste is a user draft: never touched; existing `prompt_stuck`/draft card. Wheelchair's own held paste is recognized by its continuity record and never described as the user's draft.

**Alerts.** `message_start_failed` body names the case: held because the terminal was taken over; may have sent, checking; nothing typed, screen unreadable. New **queue watchdog** in `delivery-checks.js`, an app `needs` card with reason `queue_stalled`, one per target, auto-resolved when the head entry is delivered or removed, never answered by the lead. It fires when the head entry has waited past a threshold and `canDeliver` is false for a reason other than a known legitimate hold (`limited_until`, compacting, `switching`, `recovery`, `handoff.frozen`, `_archive_input_hold`, follow-update gate, `permission_open`, another open hold or stuck card, or an in-flight chain still within its own bounds). Its body names the case:
- the agent is idle (live, ready, turn ended) and nothing is moving the queue: after 3 min; logs the blocking `canDeliver` condition;
- the agent's session ended with messages waiting (any role; leads keep their existing ended-session card and get no second card): after 3 min;
- the agent is busy with messages waiting and its transcript has shown no new activity for 30 min (a long turn that is still making progress never fires).
The watchdog card does not set `needs_open`, so it never blocks delivery itself. `quiet.js` is unchanged.

**S6 — Receipts in the app.** No new Take back or Retry rules: receipts now settle from transcript evidence (S3, S5) instead of staying uncertain, after which the existing settlement-gated Take back and Retry delivery apply unchanged (`viewer/app/sessions.js` `takeBack`, `viewer/app/delivery-status.js`). A later identical send stays a separate message (S5 invariants).

**S7 — Legacy submit (`machine/service.js` `runSubmit`).** For providers whose connector has `observeTerminalState` (not Pi), every legacy submit (startup `[wc:role]`, restart context, and Send now and consultation for agents not on enrolled lead input) checks `settled` before paste and `pasteLanded` before Enter, replacing the fixed 50 ms wait. On `paste_unconfirmed`, the startup message keeps its pending paste so readiness polling re-checks landed and presses Enter once landed, instead of marking the session stuck after 30 s; other legacy submits (including Send now) return the existing failure so their callers' current retry rules apply. Codex first-hook recovery stays out of scope.

**S8 — Docs.** Per `CONTRIBUTING.md`, update the guide wherever behaviour changes: `docs/guide/README.md` (Take back summary), `docs/guide/threads.md`, `docs/guide/agents-and-models.md`, `docs/guide/assistant-and-project-lead.md`, and any guide section on missed messages, stuck screens or terminal typing, with their `Source:` lines; add `own-paste.js` to `machine/AGENTS.md`.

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
- S6: `npm --prefix viewer test -- test/app-terminal-typing-integration.test.js test/app-restart-queue.test.js` and `npm --prefix viewer run test:browser -- test/app-message-start.spec.js test/app-terminal-controls.spec.js`
- S7: `bash machine/test/run.sh machine/test/service.test.js`
- S9: `bash test-support/smoke/live.sh --only delivery` (costs model turns; run once on the final build)

### Non-goals
Pi/OpenRouter delivery; editing a lead's pending owned draft in the browser terminal (Decision 14); Codex first-hook recovery; the Codex stay-on-model prompt; lead follow-through bookkeeping; replacing the terminal with a provider's own input channel.

### Flow

```mermaid
flowchart TD
  Q[Message waits at the head of the agent's queue] --> S{Agent idle, box empty and focused for 1.5 s?<br/>Send now skips the idle part}
  S -- no --> W[Wait quietly, try again next tick] --> S
  S -- yes --> P[Paste the message]
  P --> L{Paste shows up, steady across two reads, within 3 s?}
  L -- no --> R3[Box empty and no turn started: re-paste once]
  L -- yes --> C{Nobody typed since, nothing foreign in the box?}
  C -- yes --> E[Press Enter] --> T{Turn started in the agent's transcript?}
  T -- yes --> D[Delivered once; next message]
  T -- no, paste still in box --> E2[Press Enter again, at most twice] --> T
  T -- no, box empty --> R3 --> L
  C -- terminal taken over --> H[Hold quietly; Collin's own Enter counts as delivery]
  C -- other change --> A[Stuck alert naming the case]
```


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

### Round 1 — 2026-12-14

**Lanes:** intent: claude / claude-opus-5-5; mechanics: gemini / gemini-4-neon; cross-family: yes.

**Input:** `175a2e8ac`. **Outcome:** unclean (13 counted, all resolved in the Spec).

**Changed since Round N-1:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Legacy submits other than startup (Send now, restart context, consultation) keep blind 50 ms Enter | upheld | S7 now covers every legacy submit |
| intent | major | Non-lead takeover breaks continuity and alerts, contradicting S9 and folded thread 1acc3b1193ae | upheld | S5 "Terminal takeover after paste" for leads and non-leads |
| intent | major | Alerts cover only "stuck", not "busy" or "ended" from IDEA | upheld | S5 queue watchdog names idle, ended and busy cases |
| mechanics | blocking | S3 applied continuity to `pending_candidates` (turn-end hook replay), not buffered receipts | upheld | S3 names `lead_input.receipts`/`owned_draft`; `pending_candidates` unchanged |
| mechanics | blocking | Decision 6 hand-off not specified against `lead-terminal.js` refusals | upheld | S3 browser-terminal bullet: first edit key hands off, refusals lifted for that draft, settlement states |
| mechanics | major | S6 Take back on uncertain receipts contradicts `takeBack`, typing transfers and tests | upheld | Cut: S6 keeps existing settlement-gated Take back; receipts now settle from evidence (Decision 10) |
| mechanics | major | S6 Retry gating contradicts synchronous `delivery-status.js` | upheld | Cut with the above (Decision 10) |
| mechanics | major | Whitespace-collapsed contradiction false-positives on soft-wrapped long tokens | upheld | S1 removes all whitespace |
| mechanics | major | Lead path lacks settle gating; Agy post-Stop wait owner unspecified | upheld | S1 `settled`; S3 first bullet; S4 names `connectors/agy/machine.js` |
| mechanics | major | Watchdog conflicts with legitimate cardless holds; card kind and resolution unspecified | upheld | S5 watchdog: exclusions, `queue_stalled` needs card, auto-resolve, no `needs_open` |
| mechanics | major | S8 misses guide pages required by `CONTRIBUTING.md:43` | upheld | S8 lists the pages |
| mechanics | minor | `not_ready` must not alert or consume retry budget/authorization | upheld | S5 `not_ready` paragraph |
| mechanics | minor | Startup `paste_unconfirmed` leaves no pending paste; Pi lacks observeTerminalState | upheld | S7 |

Reported severity is the reviewer's opinion; the lead verdict
(`upheld`/`downgraded`/`declined`/`accepted-risk`/`check-once-built`/`user-decision`) is what gates the
exit. Downgrades and declines cite evidence.

### Round 2 — 2026-12-14

**Lanes:** intent: claude / claude-opus-5-5; mechanics: gemini / gemini-4-neon; cross-family: yes.

**Input:** `0cb259334`. **Outcome:** unclean (6 counted, all resolved in the Spec).

**Changed since Round 1:** (diff `git diff 175a2e8ac 0cb259334 -- docs/plans/manual-enter-delivery/PLAN.md`) S1 adds `settled` and whole-whitespace removal in `contradicts`; S2 uses `settled`; S3 rewritten (settle gating, buffered receipts not `pending_candidates`, browser-terminal hand-off of owned drafts); S4 names Agy post-Stop owner and enrolls all four connectors in recovery; S5 adds `not_ready` budget rule, takeover-after-paste for all roles, user drafts, queue watchdog cases and card; S6 cut to existing Take back/Retry (Decision 10); S7 covers all legacy submits; S8 lists guide pages; S6 validation commands extended.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | blocking | `settled` blocks Send now mid-turn (leads and legacy) | upheld | S1 Send now exemption; S3, S7, Paths (Decision 11) |
| intent | minor | Busy watchdog fires on healthy long turns | upheld | S5: busy case requires 30 min with no transcript activity |
| mechanics | blocking | Same Send now break | upheld | As above |
| mechanics | blocking | Handed-off edited drafts cannot settle: `leadInputEvidence` matches `receipt.text` | upheld | S3 and S4: handed-off receipts match the first user turn after boundary; not-delivered only after a full window |
| mechanics | major | Agy non-lead post-Stop wait cannot live in the connector (`onTurnEnded` has no pane or deferral) | upheld | S4: non-leads rely on `settled` (Decision 12) |
| mechanics | major | Project-lead consultations go through `submitConsultation`, missed by S7 | upheld | Paths and S3 cover `submitConsultation` |

### Round 3 — 2026-12-14

**Lanes:** intent: claude / claude-opus-5-5; mechanics: gemini / gemini-4-neon; cross-family: yes.

**Input:** `8b6e941d2`. **Outcome:** unclean (3 counted, all resolved in the Spec).

**Changed since Round 2:** (diff `git diff 0cb259334 8b6e941d2 -- docs/plans/manual-enter-delivery/PLAN.md`) Paths names enrolled-lead Send now and consultation routes; S1 Send now exemption to `settled`; S3 settle gating references the exemption, `submitConsultation` uses `pasteLanded` and continuity, handed-off receipts match the first user turn after boundary and settle not-delivered only after a full 60 s window; S4 Antigravity lead wait in `leadInputCompletion`, non-leads rely on `settled` (Decision 12), connectors update `leadInputEvidence`; S5 busy watchdog requires 30 min with no transcript activity; S7 wording for Send now failures.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Handed-off receipt matching "first user turn, whatever its text" can credit a Send now turn and lose the original message | upheld | Cut: handed-off receipt settles on first edit (Decision 13) |
| intent | minor | Edited draft left in the box never settles; watchdog wording wrong | upheld | Resolved by Decision 13: settles on first edit; box text is a user draft |
| intent | minor | S7 lacks the enrolled-lead qualifier for Send now and consultation | upheld | S7 wording |
| mechanics | — | No findings | — | — |

### Round 4 — 2026-12-14

**Lanes:** intent: claude / claude-opus-5-5; mechanics: gemini / gemini-4-neon; cross-family: yes.

**Input:** `9e9b6cb49`. **Outcome:** unclean (1 counted, resolved in the Spec).

**Changed since Round 3:** (diff `git diff 8b6e941d2 9e9b6cb49 -- docs/plans/manual-enter-delivery/PLAN.md`) S3 edited-draft hand-off replaced: first edit settles the receipt as handed to Collin, box text becomes his draft, Take back recovers the original, no transcript matching (Decision 13, superseding 6); S4 drops the `leadInputEvidence` change; S7 wording for enrolled-lead Send now and consultation.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Take back cannot recover a settled, dequeued handed-off message | upheld | S3: original recorded in `thread.sent` with a "handed to you in the terminal" note; no Take back |
| intent | minor | Draft card may ask about a draft Collin just took over | declined | The card is accurate: his draft is what holds the queue, and it tells him so; worst case one prompt |
| mechanics | blocking | Same Take back contradiction | upheld | As above |

### Round 5 — 2026-12-14

**Lanes:** intent: claude / claude-opus-5-5; mechanics: gemini / gemini-4-neon; cross-family: yes.

**Input:** `a0dcf4f36`. **Outcome:** unclean (1 counted, resolved in the Spec).

**Changed since Round 4:** (diff `git diff 9e9b6cb49 a0dcf4f36 -- docs/plans/manual-enter-delivery/PLAN.md`) S3: a handed-off message is recorded in `thread.sent` tagged `handed_to_user` and shown in chat with a "handed to you in the terminal" note; no Take back for it; Decision 13 wording.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Recording the handed-off message in `thread.sent` makes many hub readers treat it as received | upheld | S3: removed like Take back; display-only `thread.handed_to_user` list read only by the chat projection |
| mechanics | — | No findings | — | — |

### Round 6 — 2026-12-14

**Lanes:** intent: claude / claude-opus-5-5; mechanics: gemini / gemini-4-neon; cross-family: yes.

**Input:** `2346a2ccd`. **Outcome:** clean (2 minor counted, both resolved by the split, Decision 14).

**Changed since Round 5:** (diff `git diff a0dcf4f36 2346a2ccd -- docs/plans/manual-enter-delivery/PLAN.md`) S3: a handed-off message is removed from the queue like Take back and kept only in a display-only `thread.handed_to_user` list read by the chat projection; not recorded in `thread.sent`; Decision 13 wording.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Handed-off display row needs projection, `compact.js` paging and pending-bubble reconciliation in `thread.js`; `taken_back` is the wrong precedent | upheld | Removed with the split (Decision 14) |
| mechanics | minor | `polling.js` forwards unknown fields; `handed_to_user` text would leak into thread-list snapshots | upheld | Removed with the split (Decision 14) |

### Round 7 — 2026-12-14

**Lanes:** intent: claude / claude-opus-5-5; mechanics: gemini / gemini-4-neon; cross-family: yes.

**Input:** `d419d5336`. **Outcome:** clean (1 minor counted, resolved).

**Changed since Round 6:** (diff `git diff 2346a2ccd d419d5336 -- docs/plans/manual-enter-delivery/PLAN.md`) Split (Decision 14): S3 no longer hands an edited owned lead draft to Collin; editing keys on an owned draft stay refused with `owned_draft_protected` as today; the `thread.handed_to_user` display list is gone. Plain Enter on an unedited owned draft remains a continuation.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Scope and non-goals did not name the split-off edit case | upheld | Scope and Non-goals now name it (Decision 14) |
| mechanics | — | No findings | — | — |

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
| T1 | S1 shared own-paste rule module | `machine/lib/own-paste.js`, `machine/test/own-paste.test.js` | standard (gemini / gemini-4-hydrogen) | wc-5efe65d64dfe-worker | S1 | done |
| T2 | S2 + S7: non-lead machine path and legacy submit use S1; machine side of the hub contract | `machine/lib/message-start.js`, `machine/service.js` (message-start wiring, runSubmit, startup paste), message-start and service tests | standard (gemini / gemini-4-hydrogen) | wc-5efe65d64dfe-worker-10 | S2, S7 | done |
| T3 | S4 connectors: recovery flag for agy/kimi, observation fields, agy lead Stop gating | `connectors/{claude,codex,agy,kimi}/`, connectors-contract, agy-submit-recovery, idle-backstop tests | standard (gemini / gemini-4-hydrogen) | wc-5efe65d64dfe-worker-2 | S4 | done |
| T4 | tricky: S3 lead path uses S1 (settle, landed, continuity for receipts and consultations, takeover, owned-draft Enter) | `machine/lib/lead-input.js`, `machine/lib/lead-terminal.js`, `viewer/app/lead-input.js`, their tests | standard (gemini / gemini-4-hydrogen) | wc-5efe65d64dfe-worker-9 | S3 | done |
| T5 | S5 + S6: hub recovery steps, alert wording, queue watchdog | `viewer/app/message-start.js`, `viewer/app/delivery-checks.js`, `viewer/app/sessions.js` (message-start wiring, retryQueues), their tests | standard (gemini / gemini-4-hydrogen) | wc-5efe65d64dfe-worker-8 | S5, S6 | done |
| T6 | S9 live delivery harness (`--only delivery`) | `test-support/smoke/` | standard (gemini / gemini-4-hydrogen) | wc-5efe65d64dfe-worker-7 | S9 dry + one Claude run | done |
| T7 | S8 guide and router docs | `docs/guide/`, `machine/AGENTS.md` | sub-lead (gemini / gemini-4-neon) | wc-5efe65d64dfe-sub-lead-3 | Source: lines checked | done |
| R1-1 | Remediation 1 (GAP 1): keep `typing.isActive` false while `acquire` is queued; expose `hasPendingAcquire` for post-paste takeover | `machine/lib/terminal-typing.js`, `machine/lib/lead-input.js`, `machine/service.js`, `docs/guide/agents-and-models.md` | light (gemini / gemini-4-hydrogen) | wc-5efe65d64dfe-worker-11 | S7 + lead-terminal/lead-input-s3 | done |
| R1-2 | Remediation 1 (GAP 2): emit `draft_not_empty` for idle pre-paste user drafts on non-lead watched path so `prompt_stuck` card fires | `machine/lib/message-start.js`, `machine/test/message-start*.test.js`, `viewer/test/app-message-start-recovery.test.js` | light (gemini / gemini-4-hydrogen) | wc-5efe65d64dfe-worker-12 | S2 + S5 recovery | done |
| R2-1 | Remediation 2: update stale fake tmux shims in viewer integration tests for `settled`/`pasteLanded` | `viewer/test/app-codex-missed-turn-end.test.js`, `viewer/test/helpers/real-machine.js` | light (gemini / gemini-4-hydrogen) | wc-5efe65d64dfe-worker-13 | viewer integration tests | done |
| R2-2 | Remediation 2: update stale fake tmux shims and clipped-draft assertions in machine tests | `machine/test/codex-missed-turn-end.test.js`, `machine/test/switch-http.test.js`, `machine/test/folder-tools-launch.test.js`, `machine/test/codex-lead-recovery.test.js`, `machine/test/kimi-turns.test.js` | light (gemini / gemini-4-hydrogen) | wc-5efe65d64dfe-worker-14 | machine tests | done |

Session id = the `thread_id` of a `codex exec` lane, so remediation can resume it.

## Log

- 2026-12-14: Pending review decision (round 5 triage): split offer for the edited-owned-lead-draft hand-off (S3 browser-terminal bullet, Decisions 6/13), which drew upheld blocking/major findings in rounds 3, 4 and 5 while nothing else did in round 5. Card receipt: bd9b0e59-a18f-4755-88a9-0e0b1ef68a45 (answered with a question, no decision); reissued as 54cc2224-7fe3-41c5-9f74-1f153a54c4df. Answered: Split it off (Decision 14). Stub handoff outstanding: title "Let me edit a lead's pending message in the terminal", summary and details as on card 54cc2224's saved child, depends_on_parent true, group Agents & workflow. Stub card: ee5ff5c4-8d60-495a-8270-bd0c38e24e7a. Handoff complete.

- 2026-12-14 — Build started (sub-lead wc-5efe65d64dfe-sub-lead-2). Check Once Built row 1 settled by the sub-lead with a scripted tmux probe on hearth: after a server-side `paste-buffer`/`send-keys`, `#{session_activity}` and `#{client_activity}` stay unchanged; a key typed in an attached client (`script` + `tmux attach`) raises both (1 s resolution). So Decision 7's tmux detection is used (S1 `continuity` reason `client_keys`), not the fallback.
- 2026-12-14 — Decomposition: T1 first (own-paste.js); T3, T5, T6 in parallel with it (disjoint); T2 and T4 after T1 merges; T7 docs last. Machine↔hub contract for T2/T5 (request `allow`, verdict `action`, reasons `not_ready`, `paste_unconfirmed`, `held_takeover`, `takeover_ended`, `paste_pending`, `budget_exhausted`) is written into both briefs. Check Once Built owners: row 1 sub-lead (done above); rows 2 and 3 sub-lead, on the integrated build via the S9 live run.

- 2026-12-14 — Dispatched T1, T3, T5, T6 (Antigravity gemini-4-hydrogen). Panes checked within 2 minutes: every brief was submitted and each worker is working; no manual Enter needed.

- 2026-12-14 — Choice: T1, own-paste.js `settled`: failure detail values and order `unreadable`, `overlay`, `not_focused`, `not_empty`, `working`.
- 2026-12-14 — Choice: T1, own-paste.js: `now` defaults to `Date.now`, `sleep` to a `setTimeout` promise.
- 2026-12-14 — Choice: T1, own-paste.js `mayEnter`: fallback reason `continuity_lost` when continuity fails without a reason.
- 2026-12-14 — Choice (scout-listed, not in report): T1, own-paste.js: `settleMs <= 0` is a single read; `[+1 line]` singular stripped; `pasteRecord` coerces missing fields to null; `pasted_at` in ms; `parseClientActivity` accepts only digits; `contradicts` treats a non-string payload as ''; final poll may be shorter than `pollMs`; empty-string focus is not an overlay.
- 2026-12-14 — T1 accepted (band: bigger-scout): 14/14 tests rerun by the sub-lead; scout found no deviations. Sub-lead follow-up commits ea64ad35f/de70b479b: `contradicts` also ignores a paste chip cut off by `…` or the box edge (scout risk: narrow-pane S9 case c would read it as foreign text); test 4b added and seen to fail with the fix removed.

- 2026-12-14 — Dispatched T2 (wc-5efe65d64dfe-worker-5) and T4 (wc-5efe65d64dfe-worker-6); panes checked: briefs submitted, both working.
- 2026-12-14 — Manual delivery: two sub-lead `message` cards to T3's worker (wc-5efe65d64dfe-worker-2) never reached its pane. The idle Antigravity pane showed a feedback survey under the last answer ("How's the CLI experience so far? Help us improve: [1] Good [2] Fine [3] Bad [0] Skip"). The sub-lead pressed `0` (survey gone, box empty), waited 40 s with no delivery, then pasted the combined follow-up by hand and pressed Enter; the worker started its turn. Finding for this build: the survey is an Antigravity overlay that S4's `observeTerminalState` may not report, so settled/watchdog behaviour around it should be checked in S9.

- 2026-12-14 — QUESTION FOR LEAD (asks): Antigravity's feedback survey replaces the input box after a turn. T3 will report it as an overlay (settled → not_ready). Should Wheelchair press 0 (Skip) itself when the pane shows exactly that survey (A, sub-lead recommends), or leave it to Collin via the watchdog card (B)? Build continues meanwhile.

- 2026-12-14 — Choice: T3, connectors/codex/managed-turn.js and connectors/kimi/machine.js: `…`-truncated drafts now report `draft_text` with a new `truncated: true` composer field; `isCodexIdleReady` ignores truncated drafts for exact owned-draft matching.
- 2026-12-14 — Choice: T3, connectors/agy/machine.js `leadInputCompletion`: deferral reason `pane_not_idle`; an unreadable or blank pane keeps the old completion (sub-lead direction after scout review: pending candidates have no expiry).
- 2026-12-14 — Choice: T3, machine/test/source-bridge.test.js: optional `pane` option on the integrated harness rather than changing the default `''`.
- 2026-12-14 — Choice: T3, test-support/test-map.json: `connector-s4-observe.test.js` listed under `machine/lib/message-start.js` and as its own entry.
- 2026-12-14 — Choice (scout-listed): T3, new test file `machine/test/connector-s4-observe.test.js` with inline panes rather than shared fixtures.
- 2026-12-14 — T3 accepted (band: scout): first result had a broken neighbour test (`source-bridge.test.js`, empty pane stub) and an unreadable-pane deferral with no expiry; follow-up fixed both and registered the new test. Sub-lead rerun: 78/78 across source-bridge, agy-submit-recovery, connectors-contract, connector-s4-observe, idle-backstop.

- 2026-12-14 — T6 attempt 1 sent back (rewrite, same tier; brief defect: no success bar for measurement). The worker's Antigravity environment is not signed in to Claude, so its run exercised nothing; the sub-lead's own Claude run passed lead cases a-d, failed lead (f) (a turn started while the typing lease was held) and failed non-lead setup with 403 "launch caller changed or ended". Bigger-scout review: empty run exits 0, keys never counted, draft_mismatch check cannot fire, 500 ms idle wait, weak (e) and Codex row-3 observations. Attempt 2: wc-5efe65d64dfe-worker-7 (replaces worker-4, same branch).
- 2026-12-14 — T5 attempt 1 sent back (rewrite, same tier). Sub-lead rerun 125/125 green, but the bigger-scout review found S5 gaps: busy watchdog fires on a long running step, thresholds count from queue time, missing hold exclusions (restart_hold, succession, pending_submit_reconcile, awaiting_turn_end_seq), unbounded automatic retries on `action: none`, `screen_unsafe` not alerted, provider_queued timer resets, user attempts consume budget. Attempt 2: wc-5efe65d64dfe-worker-8 (replaces worker-3, same branch).

- 2026-12-14 — T4 attempt 1 sent back (rewrite, same tier; band: self, read by the sub-lead). Own tests 93/93 and browser spec green, but `service.test.js` "confirmed Archive orders successor initialization before Enter" regressed (Archive between paste and Enter now `unsent` instead of `buffered`/`archive_before_enter`); final Enter recheck allows a contradicting box on non-evidence-only adapters; a consultation paste that lands late becomes unrecoverable; takeover-held lead receipts not shown to surface; owned_draft gained a text copy; timings inferred from `pasteSettleMs === 0`. Attempt 2: wc-5efe65d64dfe-worker-9 (replaces worker-6, same branch). Timing option names fixed for T2 and T4: `handoffSettleMs`, `pasteLandTimeoutMs`, `pasteStableMs`, `pastePollMs` (message sent to T2's worker).
- 2026-12-14 — Comparison checkpoints: T1 checkpointed (no evidence). T3's checkpoint is refused ("comparison authority refused") for both of its result ids. Likely cause: the worker posted two results (first result, then the follow-up the sub-lead asked for), and a worker cohort must have exactly one member. Worktree cleanup for T3's worker is deferred by the safeguard. Not blocking; will report to the lead.

- 2026-12-14 — Observed on T4 attempt 2's Antigravity worker (wc-5efe65d64dfe-worker-9): the brief was submitted and the worker started; the startup `[wc:role]` message was typed in afterwards while the agent was busy and now sits in Antigravity's own queue ("Press up to edit queued messages"). That is the legacy startup path S7's `settled` gate is meant to stop; check it in S9.

- 2026-12-14 — T2 attempt 1 sent back (rewrite, same tier; band: self, read by the sub-lead). Its own suites pass (90/90, service 251/251) but: the paste record is saved only after landing, so S5 step 1 Enter-only recovery after `paste_unconfirmed` would refuse as `foreign_text`; a dropped startup paste would hang silently (never re-pasted, `stuck` suppressed); timing options named differently from T4's; `agy-submit-recovery.test.js` 19/25 failing (fixtures do not echo pastes; one expectation S7 deliberately changes); `typing_paused` mid-submit path to `held_takeover` to confirm. The sub-lead's timing-name message never reached the worker (Antigravity survey on its pane again). Attempt 2: wc-5efe65d64dfe-worker-10 (replaces worker-5, same branch).

- 2026-12-14 — T5: worker did not report its attempt-2 choices; the bigger-scout listed them, logged here.
- 2026-12-14 — Choice: T5, viewer/app/sessions.js: `deliveryBlockReason()` extracted; `canDeliver` is `!deliveryBlockReason(...)` (scout confirmed the same boolean for every input; an expired `compacting` flag is now cleared only when reached).
- 2026-12-14 — Choice: T5, viewer/app/delivery-checks.js: thresholds overridable via `hub.watchdogThresholds` / `opts.thresholds`; card title "Queued messages are stalled", field `head_id`, resolve note "Queue head resolved"; one open card per target; stall state persisted on the session as `_watchdog_stalled {case, head_id, since}`; busy `since` is last activity, idle/ended `since` is the first tick the condition holds; a running step counts as activity now; live restart checked thread-wide.
- 2026-12-14 — Choice: T5, viewer/app/message-start.js: `MAX_AUTOMATIC_ATTEMPTS = 3` counting every actionable automatic verdict except `not_ready`/`held_takeover`; a legacy `unstarted` with no `action` sets the count to the max; user-attempt `unstarted` always alerts; `detail_reason` kept on the alert and the open card's body is rewritten when the detail changes; `not_ready` on a user attempt resets `authorization.attempt_id`; `not_ready` keeps kind and `allow`; `bind` returns null while held by takeover or within the 5 s Enter-only cooldown; unknown `blocked` reasons alert; `provider_queued_at` never cleared once set (a dismissed long provider-queued alert can return on the next such verdict).
- 2026-12-14 — Choice: T5, wording strings for `message_start_failed` cases (takeover: "The message was held because the terminal was taken over, and it was not sent."; "may have sent, checking"; "nothing typed, screen unreadable" only when no keys were sent).
- 2026-12-14 — T5 accepted (band: bigger-scout): attempt 2 closed all 11 review items; sub-lead rerun 135/135 viewer tests and the browser spec green. Sub-lead follow-up commit: the busy watchdog no longer marks the thread changed (and saved) on every tick while a step runs; test A2 added and seen to fail without the fix. Residual (minor): a 30-minute turn with no steps or context events could still raise the notice card, because the hub receives no event during pure thinking.

- 2026-12-14 — Choice: T4, machine/lib/lead-input.js: helpers `readClientActivity`, `buildContinuityCurrent`, `buildPasteRecord`, `observeForOwnPaste`, `observeSyncForOwnPaste`, `ownPasteTimings`, `isTakeoverBroken`; unsettled pane → non-permanent `no_effect` (`working` → `not_ready`, else the settled detail); stale-identity check before Enter (`stale_pane_identity_before_enter`); receipt reason `takeover_ended`.
- 2026-12-14 — Choice: T4, viewer/app/lead-input.js: `surfaceBufferedReason` posts a `needs` card (reason `takeover_ended`, title "Lead message held") and `clearBufferedTakeoverCard` resolves it on settle/unsent. Sub-lead wired it into `applyEnrolledResult` (viewer/app/sessions.js) for live buffered replies; the worker's message asking for this never arrived, so the sub-lead found it in the worker's pane.
- 2026-12-14 — T4 accepted (band: self, read by the sub-lead): attempt 2 fixed the final-Enter contradiction check, recorded late consultation pastes, added a stable `takeover_ended` reason with a card, and stopped copying draft text into owned_draft. 130/130 lead machine tests, 49/49 durable lead delivery, browser terminal-controls 50/50 (worker run); sub-lead rerun 66/66 viewer after the sessions.js hook.
- 2026-12-14 — OPEN AT INTEGRATION (for the next sub-lead): (1) `service.test.js` "confirmed Archive orders successor initialization before Enter" fails once the lead path has real 1.5 s/3 s timings, because its fixture service uses default timings and the 2 s poll timer finalizes the receipt in the fake tmux (no live sessions). Fix: give that fixture fast timings (`pasteSettleMs: 0` or the new options) once T2 lands the `handoffSettleMs`/`pasteLandTimeoutMs`/`pasteStableMs`/`pastePollMs` options. (2) Remove the temporary `pasteSettleMs === 0` fallback in `ownPasteTimings` (lead-input.js) if T2's service defaults make it redundant. (3) T4/T2 worktrees not yet removed; T3 cleanup is still deferred (its checkpoint is refused, probably because of its two result cards).
- 2026-12-14 — SUB-LEAD STOPPING: usage limit reached. Done: T1, T3, T4, T5 accepted and merged. Still running: T2 attempt 2 (wc-5efe65d64dfe-worker-10) and T6 attempt 2 (wc-5efe65d64dfe-worker-7, waiting on its own Antigravity live run). Not started: T7 docs (brief not written: S8 guide pages plus `own-paste.js` in machine/AGENTS.md). Then integration items above, Check Once Built rows 2-3 via the S9 live run, COMPLETION.md and verification. Lead question still open: whether Wheelchair should dismiss Antigravity's feedback survey itself (sub-lead recommends yes). Briefs are in /tmp/wc-med/ (T2b.md, T6b.md, contract.md).

- 2026-12-14 — Sub-lead resumed (wc-5efe65d64dfe-sub-lead-3). Reconciled state: T1, T3, T4, T5 done and merged; T2 attempt 2 (`wc-5efe65d64dfe-worker-10`, `2cf055d4d`) and T6 attempt 2 (`wc-5efe65d64dfe-worker-7`, `a97ec0266`) finished and committed; T7 pending. Decision 15 recorded (Collin picked A on card `db35d49f`: auto-skip exact Antigravity feedback survey).
- 2026-12-14 — Choice: T2, machine/lib/message-start.js: `deps.pollNow`/`deps.sleep` used for `settled`/`pasteLanded` instead of `deps.now`; omitted `allow` defaults to `{ enter_only: true, paste: true }` and is forbidden on `initial`; `settled` failures return `not_ready`, `!eligible` returns `screen_unsafe`, thrown `observe` returns `screen_unavailable` (`held_takeover` on `typing_paused`); non-empty box without prior `paste_record` returns `foreign_text`.
- 2026-12-14 — Choice: T2, machine/service.js: `pendingPasteStuckGraceMs` option defaults to `120_000`; `pasteSettleMs === 0` defaults `handoffSettleMs`/`pasteLandTimeoutMs`/`pasteStableMs`/`pastePollMs` to `0/50/0/0`; `observe` passes `{ allowTypingActive: true, allowTakeoverChange: true }` to `writablePane`.
- 2026-12-14 — T2 accepted (band: self, read by sub-lead): attempt 2 closed all 5 review items (paste record saved at paste time, bounded startup dropped-paste re-paste + stuck grace, unified timing options, agy-submit-recovery fixtures updated for S7, mid-submit `typing_paused` -> `held_takeover`). Sub-lead reruns: 142/142 message-start/own-paste/agy/idle, 82/82 lead/source-bridge, 251/251 `service.test.js` (exit 0).
- 2026-12-14 — Choice: T6, test-support/smoke/harness.js: reversed spread `{ calling_session: sublead, ...body }` in `h.agent`; `live.js` rejects `--provider agy|kimi` on non-delivery modes; `live.sh` requires only `tmux`/`git` when `--only delivery` omits `--provider`.
- 2026-12-14 — Choice: T6, test-support/smoke/delivery-live.js: `UNPROTECTED` hub settings; `PUT /api/settings/balancing` to force lead provider; one shared light `sub-lead` reused for worker starts; sequential cases `(a)`–`(f)` on one session per `(provider, role)`; non-lead messages via `POST /wheelchair/api/machine/cards`; `30x20` narrow pane; 15-prime primer for `(d)`/`(e)`; persistent report written to `$TMPDIR/wheelchair-delivery-<ts>.md`.
- 2026-12-14 — T6 accepted (band: bigger-scout): attempt 2 addressed all 12 items; sub-lead verified syntax and CLI exit-2 checks and committed follow-up `2bf9c6c6e` fixing 4 scout findings in `delivery-live.js` (`waitReady` now requires `turn_ended === true && !obs.run.active`, Codex row 3 checks raw pane trailing blank line + 10 s cap, case `(f)` baselines prior attempts and checks `lead_input` receipts, `sharedSublead` resolves actual CLI and `alertCardsFor` scopes `queue_stalled` by session).
- 2026-12-14 — Decision 15 implemented by sub-lead (`connectors/contract.js`, `connectors/README.md`, `connectors/agy/machine.js`, `machine/service.js`, `machine/lib/message-start.js`, `machine/lib/lead-input.js`, tests in `connector-s4-observe.test.js` and `service-own-paste.test.js`; 23/23 green).
- 2026-12-14 — Integration items completed by sub-lead: (1) passed fast `serviceOptions` to `confirmed Archive orders successor initialization` in `machine/test/service.test.js` (4/4 pass); (2) removed temporary `pasteSettleMs === 0` fallback in `ownPasteTimings` (`machine/lib/lead-input.js`; 69/69 lead-input/lead-terminal pass); (3) registered `own-paste.js` and new machine test files in `test-support/test-map.json`; (4) removed merged worktrees `w4`, `w5`, `w6` (`w2`/T3 deferred due to earlier refused checkpoint).
- 2026-12-14 — T7 (S8 docs) completed by sub-lead: updated `machine/AGENTS.md` (`lib/own-paste.js`), `docs/guide/{README,threads,agents-and-models,assistant-and-project-lead}.md`, and ran a `difflib` `Source:` line remap from merge-base across all `docs/guide/*.md` (49 references remapped across 7 guide files).
- 2026-12-14 — Sub-lead resumed (`wc-5efe65d64dfe-sub-lead-4`): cleaned up merged T3 worktree `w2`; fixed Codex ellipsis test payload (`6a2a7d710`) and busy watchdog disk-write race with `app-quiet.test.js` (`f1384f31a`, `8a53d75b2`); registered remaining new tests in `test-support/test-map.json` (`862444802`). Ran S9 live delivery check on hearth, which caught and drove fixes for 4 real-world CLI/concurrency behaviors: Codex scrolled-composer `↑`/`↓` arrows (`c61ad2a27`), Antigravity scrolled-composer `↑ N more lines` (`97b32c671`), Kimi `[paste #N ...]` chips (`5c9fe6b25`, `e4833f68c`), and `pendingAcquires` in `terminal-typing.js` so browser takeover during `pasteLanded` withholds Enter immediately (`07b025609`). Final live S9 run passed 32/32 exercised cases across Codex (lead/sub-lead/worker), Antigravity (lead/worker), and Kimi (lead) with 0 alerts and 0 manual keys (except the 1 scripted takeover Enter in case f), settling Check Once Built rows 2 and 3; `claude` CLI not signed in on hearth (reported under Not exercised). Wrote `COMPLETION.md` and advancing to `status: verifying`.
- 2026-12-14 — Stage 4 verification attempt 1 (`48f36c75c`, verifier `wc-5efe65d64dfe-verifier` on `gemini` fallback after `claude` unavailable): `VERDICT: FAIL` with 2 gaps (`REMEDIATION-1.md`). Dispatched `R1-1` (`worker-11`) and `R1-2` (`worker-12`).
- 2026-12-14 — R1-1 accepted (band: scout, 11 lines; choices: none): reverted `typing.isActive(s)` to `Boolean(r.owner)` and added `hasPendingAcquire(s)` used by `messageStartController` and `lead-input.js` post-paste takeover checks; scout passed with zero issues; merged and re-validated (`service.test.js` + `service-own-paste.test.js` 257/257 pass, `lead-terminal.test.js` + `lead-input-s3.test.js` 48/48 pass).
- 2026-12-14 — R1-2 accepted (band: scout, 61 lines; choices: none): `machine/lib/message-start.js` `guard` now emits `draft_not_empty` when `!res.ok && res.detail === 'not_empty' && !res.observation?.working` (keeping `not_ready` for busy panes); scout passed with zero issues; merged and re-validated (`message-start*.test.js` 65/65 pass, `app-message-start*.test.js` 35/35 pass); all 1306/1306 `docs/guide/` `Source:` line references verified in-bounds.
- 2026-12-14 — Stage 4 verification attempt 2 (`f1f4f34ea`, verifier `wc-5efe65d64dfe-verifier-2` on `gemini` fallback): confirmed both Remediation 1 fixes pass (S7 `service.test.js` 257/257, lead-input 80/80, message-start 149/149, browser 51/51), and flagged `viewer/test/app-codex-missed-turn-end.test.js` (0/16 on HEAD, 16/16 on merge-base) due to its fake tmux shim not reflecting `paste-buffer`. Full sweep of remaining machine and viewer suites identified all stale fake tmux shims and T3 clipped-draft assertions (`REMEDIATION-2.md`).
- 2026-12-14 — Choice: R2-1 (`viewer/test/app-codex-missed-turn-end.test.js`, `viewer/test/helpers/real-machine.js`): updated both `installProcessShims()` and `attachMachineStubs()` in `app-codex-missed-turn-end.test.js`; keyed pane files by target session (`tmux-pane-<target>`) and buffers by `-b <buf>` (`tmux-buf-<buf>`) under `root` in `real-machine.js`.
- 2026-12-14 — Choice: R2-2 (`machine/test/switch-http.test.js`, `machine/test/folder-tools-launch.test.js`): used `mv "$FAKE_PANE.idle" "$FAKE_PANE"` on `Enter` in `switch-http.test.js`; tracked the launched CLI's idle prompt in `${root}/idle` from `new-session|respawn-pane` in `folder-tools-launch.test.js`.
- 2026-12-14 — R2-1 (band: scout, 98 lines) and R2-2 (band: scout, 38 lines) accepted and merged; sub-lead added fast fake-tmux timing defaults (`handoffSettleMs: 0, pasteLandTimeoutMs: 500, pasteStableMs: 0, pastePollMs: 10`) to `new MachineService(...)` in `viewer/test/helpers/real-machine.js` and `machine/test/folder-tools-launch.test.js`. Re-validated on merged HEAD: R2-1 viewer suite 28/28 pass (exit 0), R2-2 machine suite 149/149 pass (exit 0).

Free-form running notes: deviations discovered mid-implementation, scope events,
anything a future session needs that fits nowhere above.
