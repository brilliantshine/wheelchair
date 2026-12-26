---
slug: native-by-default
status: ready-for-review
created: 2026-12-25
---

# Stuck agents get going again without Collin

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here.

## Open Questions

None.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | Two native mappers were told to run `wc.js` commands their session has no token for; one stopped its work over it | Whether role instructions must match native tools before native becomes the default | no | Out of this plan (D14) |
| W2 | The missed-message notice goes to the user and the message's sender, not the lead, and the queue watchdog stays quiet while that alert is open | Who acts, and after how long | no | Settled in the Spec |
| W3 | Multi-repo groups need one exact member list per machine | How every group can be covered without a config edit | no | Out of this plan (D14) |
| W4 | The shell grant is not the only way to run a command. A native lead or sub-lead without it still has `wheelchair_screen run`, which on Linux starts any command as the local user in the thread worktree and is wrapped only for a sandboxed Codex session (`machine/lib/screen.js:236-253`, `machine/lib/screen.js:3`, `connectors/codex/machine.js:455`); checked in source by the lead | Q1 must state the real boundary. Decide whether screens follow the same grant, and say so to Collin when Q1 is asked | yes | Settled by D2 and D3 |
| W5 | Native agents cannot switch accounts in place (`machine/service.js:2755`) | What a usage limit does to a native agent, now that every project depends on it | no | Settled in the Spec |
| W6 | A native message that never starts stays pending with no alert or lead notice (`machine/lib/native/lead.js:113`) | The stuck-message rule must cover native delivery, not only terminals | no | Settled in the Spec |
| W7 | The enrollment list is read once at startup, and older unbound sessions use it as identity (`machine/lib/native/selection.js:25`) | How "every project" replaces the list without breaking those sessions | no | Out of this plan (D14) |
| W8 | Terminal-free Codex needs 0.178.0 (`connectors/codex/native.js:9`); the install in the problem report runs 0.171.0, so its GPT agents would stop starting after the switch | The switch must update agent programs first or say what to update before it takes effect | no | Out of this plan (D14) |
| W9 | In the incident screenshot the held message sits in the Codex input box, typed but not sent, although Wheelchair retries Enter by itself | Why the Enter retry gave up; fix that cause as well as the recovery | yes | Settled in the Spec |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Plan depth is thorough | A mistake could stop agents starting on every install | user |
| D2 | Terminal-free agents keep the access terminal agents have today, in every project, with no per-project approval and no new off switch | Terminal agents already run as the local user without prompts by default, so this adds nothing new; asking per project would stall work in existing projects. Replaces the IDEA.md non-goal that wrongly treated this access as extra. A session set to a narrower mode keeps that mode | idea-change |
| D3 | Screens need no separate rule (closes W4) | With D2 a lead that can run a screen command already has the same access through its shell | defaulted |
| D4 | A thread already in terminals keeps them, helpers included, until its lead restarts; any lead restart moves it to terminal-free. New threads are terminal-free at once | Nothing running is interrupted, and Restart lead moves a thread sooner. Requires admitting terminal children of a live terminal lead, which required native refuses today | user |
| D5 | Every role runs terminal-free on every platform and provider, in single and multi-repo work and in both build modes. Workers and verifiers get the same command access in their own checkout that terminal ones have, so none depends on the Linux sandbox | Follows from D2 and IDEA.md's "every agent"; the refusals in MAP.md's matrix are missing grants, not provider limits | defaulted |
| D6 | When a terminal-free agent still cannot start (for example an outdated agent program), Wheelchair says what is wrong and how to fix it and does not fall back to a terminal | IDEA.md, What good looks like; a silent fallback is the problem being fixed | defaulted |
| D7 | When an agent does not start on a message, its lead is told at once. The user gets a card only if it is still stuck a few minutes later, or at once if the stuck agent is the lead | The lead can check or replace the agent without the user, which is what ended the reported stall. Applies to terminal and native delivery (W2, W6) | user |
| D8 | Overlap with 2d9edbe33ea9: keep the plan as it is. That thread is changing how multi-repo groups are compared in `machine/lib/native/selection.js`, `documents.js`, `edit.js` and `special.js`; this plan builds on it, bringing it in once merged, and compares groups only by its `sameRepositories` rule (alias, path, order, group id, primary), never whole member objects or in a digest. Its lead named `machine/test/native-providers.test.js`, `native-runner.test.js`, `base-switch.test.js` and `viewer/test/app-round-start.test.js` as the coverage. (overlap card 718eaae3-951b-2804-4e4a-dad41a9eae94) | Its change is nearly final and compatible | user |
| D9 | The default is a built-in policy in `machine/lib/native/selection.js`, not a list from the hub or the installer. A child takes its parent's transport; everything else is native. Groups are authorized by the launch and bound to the session. `viewer/app/message-start.js` alone owns "message did not start" for both kinds of delivery | One owner per rule, no list to go stale, and new projects are covered at once. The rejected alternatives are in the Spec beside each rule | defaulted |
| D10 | Assistants and project leads keep today's scoped native tools with no shell | Their job is done through Wheelchair commands and they already run this way here | defaulted |
| D11 | A project's own `.mcp.json` tools also work for terminal-free agents | Terminal agents have them, so D2 requires it | defaulted |
| D12 | The user's card about a stuck message comes 5 minutes after the lead is told | Long enough for a lead to finish a short turn and act | defaulted |
| D13 | The goal is now that a stuck agent never leaves Collin with a card he can do nothing about. How it is done is left to the lead | Collin, on card b5fa6e90: "I don't care how we do it"; "We never need to drop terminals"; he does not want to see a missed-message card and find a stagnant agent he can do nothing about | idea-change |
| D14 | This plan builds recovery only, for agents with and without terminals. Terminal-free by default is dropped from this plan; its design stays at commit 7e37c6802 (this file's Spec) with MAP.md. Supersedes D2, D3, D4, D5, D6, D9, D10 and D11 for this plan | Recovery helps every install at once and is one pull request; the switch is large and does not by itself stop stalls | defaulted |
| D15 | D7 and D12 stand, extended: before or beside telling the lead, Wheelchair does any recovery that is safe without judgement, and every stuck-agent card carries an action that works | D13 | defaulted |
| D16 | D8 stays as the record of the overlap answer. This plan no longer changes the group comparison code it was about | D14 | defaulted |
| D17 | Collin is never told that an agent is stuck, stopped or has unsent messages. The only card he may get is Restart lead, when the lead is stuck and automatic recovery of it failed. Supersedes the user-card parts of D7, D12 and D15; the lead is still told | Collin: "the only thing I would ever do in a last resort is restart the lead. Nothing else matters. Otherwise I do not want to hear that agents are stuck, messages are unsent, and whatnot" | idea-change |
| D18 | One ladder in `viewer/app/quiet.js` owns every stall for both kinds of agent. The lead and starter are told once, a helper that shows no activity for 5 minutes is stopped, and its supervisor starts the replacement on the same checkout. A helper with no activity evidence is never stopped automatically | Several separate watchers silencing each other is how the reported stall lasted 45 minutes. Rejected: per-detector escalation, resuming the same conversation (native cannot), and hub-started replacements (nobody checks partial work) | defaulted |
| D19 | A stuck lead is restarted automatically at most twice before the Restart lead card | One try lets a brief provider fault reach Collin; unlimited tries burn usage | defaulted |
| D20 | A lead that ends its turn with unfinished work, nothing running and nothing asked gets one hidden reminder | It happened in this thread and nothing detects it today | defaulted |
| D21 | Corrects D16: this plan still touches files thread 2d9edbe33ea9 changes (`viewer/app/sessions.js`, `live-restart.js`, `lead-recovery.js`, `routes.js`, `threads.js`, `machine/service.js`). D8's answer stands: keep the plan, and merge that work in once it lands | Different parts of the same files | defaulted |

## Spec

The earlier terminal-free design is out of scope and stays at commit 7e37c6802.

**What Collin gets.** Stall cards stop. A message Wheelchair typed gets its Enter within
seconds. A stuck helper is replaced within about 6 minutes whether or not the lead reacts. A
stuck lead is restarted automatically; if that fails twice, one Restart lead card appears.

`~` marks an approximate line. "Native" means an agent run without a terminal.

**Shape:** detectors stop posting cards and report to one ladder in `viewer/app/quiet.js`, on its existing timer. Both transports use the same ladder.

### 1. Inventory

Helper = any non-lead. "Ladder" = section 3. Unless noted, tmux and native behave alike.

| Stall | Told today, when | Recovers by itself today | Can sit forever today | New outcome |
|---|---|---|---|---|
| Message never started (tmux helper) | Collin at the first doubtful reading; the sender told to leave it | 2 Enters, 1 re-paste, only for some reasons | After any alert, until Dismiss | Enter until sent; ladder at 60 s |
| Same, tmux lead or native | "Delayed" beside the queue (10 s; native 30 s) | Receipt polling | Receipt stays pending | Ladder after 3 min idle |
| Queue stalled | Collin, 3 min idle or 30 min busy (`delivery-checks.js:8`) | Closes if the queue moves | Yes | Idle: ladder. Busy: lead told every 30 min, never stopped automatically |
| Stopped without reporting | Agent after 30 s, starter next, Collin 10 min later | The two reminders | At the card | Same reminders, then ladder |
| Helper ended or died | Starter, private recovery notice | Messages kept in custody | If every supervisor ignores it | Same; an ignoring lead counts as stuck |
| Lead ended or died | Collin, "Sessions ended" | No | Yes | Automatic restart |
| Stuck at startup | Collin | Known prompts answered for 30 s | `needs_open` hold | Helper: ladder. Lead: restart |
| Stuck on its screen or popup (tmux) | Collin, about 5 min | Clears if the screen clears | `prompt_hold` | Safe cancel, then ladder |
| Permission prompt | Collin | Routine native tool reviews | Until answered | Kept: only he can decide. Not a stall card |
| Turn failed, helper | Starter | No | If the starter ignores it | One "carry on" from the app, then ladder |
| Turn failed or empty, lead | Collin (empty: after one follow-up) | One follow-up for empty | Yes | One "carry on", then restart |
| Usage limit, tmux | Assistant notice for leads | Account switch, or "Continue." at reset | No | Same, notice removed |
| Usage limit, native | Lead: held. Helper: starter told | No | `native_limit` clears only on a press (`routes.js` ~1590) | Another account, else silent resume at reset |
| Sign-in failure | Card or starter | No | Yes | Other account if any; else the existing sign-in card (only he can) |
| Start refused or timed out | Caller; "Lead couldn't start" for a lead | Some placement retries | Failed lead | Helper: caller retries. Lead: counts as a restart try |
| New lead could not finish starting; "Model recovery paused" | Collin (`syncRecoveryNotice`; `lead-recovery.js`, `upsertFailureCard`) | Model recovery retries | First one | Lead restart |
| Sub-lead stuck | Same as its stall type | As above | As above | Ladder; the lead starts the new one |

### 2. The incident, and sending at the cause

**Proven defect.** The hub treats the first doubtful reading as final. In `viewer/app/message-start.js`, `apply()` (:71-170) alerts at once for `foreign_text`, `typed`, `client_keys`, `interrupted_before_enter` and most `unavailable` results. `bind()` (:203-244) then refuses every further attempt while an alert exists. So retries did not run out at 5 seconds; they were never allowed.

**Not proven: which reading it was.** The report lacks the reason. The card's generic wording (`sessions.js:2547`) rules out `unstarted`, `screen_unsafe`, `takeover_ended` and `provider_queued`. Candidates:

1. **Transcript changing as the turn ended.** `connectors/message-start-evidence.js` `snapshot()` returns null if the file changes during the read or ends mid-line. With no saved boundary, the next attempt returns `evidence_unavailable` **before looking at the screen** (machine `lib/message-start.js`, `submit`).
2. **A Codex footer row read as part of the draft.** `findCodexComposerRegion` excludes only known footers; anything else gives `foreign_text`.
3. **`contradicts()` in `own-paste.js`** strips `…` and paste chips from the screen text but not from the message, so a message containing them never matches.

Two related defects:
- After a paste, `not_ready` is settled as "no effect" with the text left in the box. The next try then sees someone's draft.
- An initial Enter without a boundary is reported `unverified`, which the hub counts as delivered, even if the text is still in the box.

**Rule: a message Wheelchair typed, still in the box with nobody else typing, always ends up sent.**

Machine (`lib/message-start.js`, `lib/own-paste.js`):
1. **Ownership proof** is a paste record plus unbroken continuity (same session, pane and typing stamp; box empty before the paste). With it, text comparison cannot veto Enter. Without it, compare text normalised the same way on both sides; equal still counts as ours.
2. For a retry, scan for a start, then **look at the box before refusing**. Our text still there proves it was not sent, so Enter alone is allowed despite `evidence_unavailable`, `attempt_pending` or a missing boundary. A proven start still wins.
3. Any refusal after a paste, including `not_ready`, is `paste_pending`.
4. After Enter, and in each `sample()`, if our text is still there and the agent is not working, report `paste_pending` now instead of after 60 s. Report `unverified` only when the box is empty.
5. Boundary reads retry for up to 3 s. `sample()` reports `evidence_unavailable` only after the 60 s window.

Hub (`message-start.js`):
- `paste_pending`, `paste_unconfirmed`, `not_ready`, `interrupted_before_enter`: Enter-only every 5 s for the first minute, then every 30 s, until sent or the ladder replaces the agent. Remove `MAX_ENTER_ONLY` and `MAX_AUTOMATIC_ATTEMPTS`.
- `typed`, `client_keys`, `takeover_ended`, `held_takeover`: wait for the typing lease to end, then try again. A box holding different text is never touched; it goes to the ladder as `draft`.
- `unavailable`: ask again each tick.
- **Re-paste stays limited to one**, and only with an empty box and a complete scan showing no start. That is the duplicate-send guard.
- `alert` becomes `report`, called at 60 s, or at once for `pane_changed`, `session_changed`, `stopped`, `retired`. Dismissal code goes.

**The incident under this design**

| Time | What happens |
|---|---|
| 0:00 | Sub-lead's message reserved; the worker's turn is ending |
| 0:02-0:05 | Text typed; a doubtful reading gives `paste_pending`, no card |
| 0:05-0:10 | Next tick: our text is in the box, nobody typing, so Enter. Normally ends here |
| 1:00 | If Enter keeps failing: sub-lead and lead are told |
| 6:00 | Still stuck: Wheelchair stops the worker, keeps its checkout, moves the message to private recovery and tells the sub-lead |
| next sub-lead turn | It starts the replacement with `--replaces`. If it ignores two notices, the lead gets the job |

Collin sees nothing. Actual: 45 minutes.

### 3. Design answers

#### 1. One owner
**Recommend** `quiet.js`. It already runs on the queue-retry timer, has stages and calls `helper-recovery.reconcile`. Add:
- `report(hub, thread, session, reason, detail)`: opens one stall per session; repeat reports update it.
- `clear(thread, session)`: on a started message, a completed turn, a moved queue head, a result or an ended session.
- One pass in `checkQuiet`; `needsCheck` includes open stalls.

| Step | Helper | Lead |
|---|---|---|
| 0, the detector's own | Enter, safe cancel, reminder, one "carry on" | Same |
| 1, on report | Tell the live starter and the lead, once each | Restart (answer 5) |
| 2, 5 min after the report | If not moving, stop it; recovery hands over messages | Second restart |
| 3 | Supervisor starts the replacement | Restart lead card |

The clock starts at the report, not when the lead reads it, so a busy lead cannot freeze it.

**Deleted as cards:** `message_start_failed`, `queue_stalled`, `prompt_stuck`, `startup_stuck`, `quiet_agent`, `sessions_ended`, `lead_turn_failure`, `lead_empty_turn`, `initialization_recovery`, `lead_recovery_failed`.

**Alternative:** each detector keeps its own escalation. Smaller diff, but it is how one open alert silenced the watchdog (`delivery-checks.js`, `hasLegitimateWatchdogHold`). Rejected.

#### 2. What Wheelchair may do itself
**Recommend** stop, then a supervisor-started replacement, for every provider and transport.
- *Uncommitted work:* `--replaces` reuses the dead worker's checkout and branch.
- *Not repeated:* `helper-recovery.capture` marks each message `undelivered` or `uncertain`; the supervisor checks uncertain ones.
- *Quiet workers:* stop only if, re-read under the thread lock, the same stall is open, no step is running, no typing lease is live, and there was **positive evidence of no activity since the report**. Native uses the roster's `native_activity`. For tmux, add `activity_at` to the roster from the existing `ActivityTracker`. Missing evidence means no stop: the lead is told again every 30 min.
- A foreign draft is copied into the recovery record before the stop.

**Alternative A:** relaunch on the same conversation through the switch path (`runSwitch` resumes with `respawn-pane`; lead model recovery already uses it on the same account). Keeps the agent's memory, but native cannot do it (`machine/service.js:2755`), so it adds a second path.
**Alternative B:** the hub starts the replacement from the saved brief. Faster, but nobody checks partial work, it can race the supervisor, and comparison builds need the sub-lead's `--task` binding.

#### 3. The lead's part
Notice text: `[wc:from app] <name> is stuck: <plain reason>. <Its message was not sent | may have been received>. Wheelchair will stop it in 5 minutes unless it moves. To act sooner, stop it now. Do not resend its message.`

- The lead may stop any helper. The hub already allows this (`stopSession`); only the protocol forbids it.
- Worker stuck: the lead stops it, the sub-lead replaces it. Sub-lead stuck: the lead stops it and starts a new one, which resumes from Implementation Tasks.
- If the lead does nothing, step 2 happens anyway. If it also ignores the recovery notice and its reminder (`passed` in `helper-recovery.js`), it is reported as stuck, so the chain always ends.

**Alternative:** let leads start workers. Rejected: two owners of one task table.

**Protocol text**
- `lead.md`, "What you may start and stop": replace "You may stop only sessions your role started in this thread, which includes sessions started by an earlier lead that has since died." with "You may stop any helper in this thread. Stop one you did not start only when the app says it is stuck or its starter is not responding; its starter then replaces it. If the starter is the stuck one, stop that and start a new one."
- `lead.md` "Restarting what died" and `sub-lead.md` "While workers run": replace the "starter nudge" and "turn failed" paragraphs with "On `[wc:from app] <name> is stuck`: stop it if you agree, otherwise leave it; the app stops it after 5 minutes without activity. Once it has ended, settle its recovery items, then replace it by its role's restart rule. Never resend a message the app is holding. Never tell the user an agent is stuck." Keep each file's role restart rules.
- `lead.md`, on app-owned cards: name only permission and Restart lead.
- `cards.md` (app-posted `needs`) and `cards-lead.md` (`needs`, `resolve`): replace the stuck, quiet and "Sessions ended" wording with "The app posts Permission needed, sign-in and Restart lead cards. Restart lead closes itself when a lead completes a turn."

#### 4. The Restart lead card
- System `needs` card, reason `lead_restart`, title **Restart lead**. Body: "The lead stopped and two automatic restarts did not work. Your messages and the work so far are saved." Button: **Restart lead**. No Dismiss.
- **Shown** only after two failed tries. One per thread, updated in place.
- **Press** calls the same `recoverLead` as the automatic path, with a new attempt id. Settled messages move to the new lead in order; uncertain ones stay until their receipt settles; helpers keep running; the checkout and branch stay (`live-restart.js`, `migrateWithUnresolvedPreserved`).
- **On failure** the card stays: "That restart did not work: <reason>. Try again." A double press replays the same attempt.
- **Closes** when a lead completes a non-empty turn.

**Alternative:** use the existing stopped-lead panel alone. It is hidden for a lead that is live but stuck.

#### 5. A stuck lead
`recoverLead(hub, id, attempt)` in `quiet.js` picks the existing route by state:
- Live: `live-restart.startOrReplay` (tmux and native).
- Setup gate not open, or an ended lead in a succession lineage: `succession.requestGatedRestart`.
- Otherwise ended: `threads.restartLead`.

The two existing restart routes call it too, so the choice lives in one place.

- **Two tries per episode**, the second at least 2 minutes after the first fails. An episode ends only when a lead completes a non-empty turn; reaching "ready" does not reset it, which prevents loops.
- "Already restarting", "delivery settling", "switch in progress", an unreachable machine and waiting for an account are waits, not tries. Settling refusals become a failed try after 10 minutes.
- A live lead passes the activity check in answer 2 first. A busy lead is never restarted automatically.

**Alternatives:** one try (a brief provider fault reaches Collin) or unlimited (burns usage on a repeating failure).

#### 6. Popups and prompts
- **Today:** Codex update check off; trust preset; Codex hook review and the Antigravity survey answered; startup prompts answered for 30 s.
- **Add:** each connector may declare a recognised overlay's cancel key. First one: the Codex model picker, Escape. The machine presses it only on an exact match with no typing lease, through the existing `dismissOverlay` path.
- **General way out:** never press a key on an unrecognised screen. The ladder replaces the agent; a fresh process has no popup.
- Real permission prompts stay with Collin.

**Alternative:** try Escape on anything. It can cancel a turn or decline a permission.

#### 7. Usage limits
Native reports `native_limit` without a reset time (`machine/lib/native/lead.js`, `completion`). On that event the hub records the account's limit in `usage.js`, using its reading's reset or 1 hour if unknown (the fallback `lead-recovery.js` uses), and sets `limited_until`.
- **Another account has room.** Lead: `recoverLead`, not counted as a try. Helper: reported, and stopped without the 5-minute wait because its turn has already failed.
- **None has room.** Wait silently. `settleExpiredLimit` also clears `native_limit` and queues the same "Continue." tmux gets.
- Remove the "Lead paused at a usage limit" notice.

**Alternative:** in-place account switching for native. Better continuity, but a separate project.

#### 8. Messages queued for an ended agent
Helpers: `helper-recovery` already owns this. Change one thing: a queue-stall report first checks the roster; if the agent is not running, it runs the existing confirmed-stop path instead of waiting. That targets the 21+ native cases. Ended lead: `recoverLead` moves the queue.
**Alternative:** auto-forward to the replacement. Risks acting twice on `uncertain` messages.

#### 9. Where stalls are recorded
`thread._stall_log`, last 50: time, session, reason code, step, outcome. No message text. `problem-report.js` `threadDetails` prints them as named fields; each step also writes one hub log line. Remove the "delayed" label and the pending-recovery count from the pages; the log replaces both.

#### 10. Versions, restarts, archive, handoff, update
- **New hub, old machine:** old reasons map to the same retries. An old machine may keep refusing Enter, and has no `activity_at`, so tmux helpers are not stopped automatically and the lead is told. **Old hub, new machine:** same reason names, so it works as today.
- **Hub restart mid-ladder:** the stall is saved with the thread; stops and lead restarts are already durable and replayable.
- **Archive or handoff:** the ladder skips archived and frozen threads. Archive closes the card. Exports drop `_stall` and `_lead_recovery`.
- **Existing open cards:** on its first pass the ladder resolves every open card with a retired reason, "Handled by Wheelchair", and reports that session if it is still held. Old `prompt_hold` and `native_limit` holds enter the same way.

#### 11. A lead that stops without starting what it said it would
A lead can end its turn with nothing running and nothing asked. No detector sees this today.

- **Report** when all hold for 3 minutes: the lead is live, ready and its turn ended; its
  queue is empty; no helper in the thread is live and working, starting or waiting to start;
  no usage limit applies; no open card waits on Collin (`question`, `approval`, `offer`,
  `needs`, `permit`, `reach`, `sudo`, `command`, `private_secret`, sign-in or permission); and
  the thread has unfinished work: PLAN.md `status:` other than `done`, or a pinned `progress`
  card that is not `clean`.
- **Action:** one hidden message to the lead: `[wc:from app] Nothing is running in this thread
  and no card is waiting on the user. If you meant to start something, start it now. If you
  need the user, post a card. If the work is waiting on something else, end your turn.`
- **Once only.** It is sent at most once until the lead completes a turn started by anything
  else. It is not a stall: it never leads to a restart or a card.
- Owner: `viewer/app/quiet.js`, in the same pass. Alternative: rely on the role rules alone.
  Rejected, because a lead in this very thread did it.

#### 12. What Collin can still see
Removing cards does not hide state from someone who looks. A thread held by a usage limit
keeps its existing passive status line with the reset time. The Agents page keeps showing each
session's state. Neither notifies, badges, or counts under "Needs you".

### 4. Owners

| Rule | Owner |
|---|---|
| Is this our text, may Enter be pressed | `machine/lib/own-paste.js` |
| Send attempts and evidence | `machine/lib/message-start.js` |
| Retry timing for one message | `viewer/app/message-start.js` |
| Ladder, stop decision, `recoverLead`, idle-lead message, Restart lead card | `viewer/app/quiet.js` |
| Detecting a stalled queue or blocked screen | `viewer/app/delivery-checks.js` |
| Custody of an ended helper's messages | `viewer/app/helper-recovery.js` |
| How a lead restart runs | `live-restart.js`, `succession.js`, `threads.js` |
| Recognising screens and cancel keys | each connector |

### 5. Saved state

| Field | Lives until |
|---|---|
| `session._stall` `{id, reason, detail, since, told_at, step}` | Cleared, or session ended |
| `thread._lead_recovery` `{tries, last_at, attempt, card}` | A completed lead turn |
| `thread._stall_log` | Last 50 entries |
| `session._idle_nudged` (lead only) | The lead completes a turn started by anything else |

Removed: `quiet_card`, `_watchdog_rearmed`, and the message chain's alert, dismissal and automatic-count fields. Old values are ignored. Both `_` thread fields and `_stall` join the private-field lists.

### 6. Edge cases
- The agent moves between report and stop: the re-read cancels the stop.
- Waiting on a child or on Collin's answer: not a stall (`waiting`, `waitingOnUser` stay).
- Starter and lead are the same session: one notice.
- Many agents stall after a machine restart: `ActivityTracker` starts empty, so each gets a full quiet window.
- Assistant and project lead: same path; `live-restart` already supports them.

**Accepted risks:** a CLI putting an already-sent message back in the box with an unreadable transcript could send it twice; a person's half-typed text in a stopped helper's terminal survives only as the copied draft.

### 7. Non-goals
Removing terminals; native account switching in place; a new watcher or timer; hub-started worker replacements; changes to permission, sudo or sign-in cards.

### 8. Docs
- `docs/guide/threads.md`: rewrite "quiet agent does not get my queued messages", "may have missed a message", "queue delivery status", "lead stops", "new lead cannot finish starting"; adjust "helper stops".
- `docs/guide/cards.md` ("Needs you"), `agents-and-models.md` (restart, usage limit), `assistant-and-project-lead.md` (notices), and matching `README.md` lines.
- `viewer/AGENTS.md`, `machine/AGENTS.md`, `viewer/app/API.md`, `machine/API.md` where they describe these cards, the restart route or the roster.
- Remap shifted `Source:` lines by script.

### 9. Validation (targeted, extend existing files, injected clocks)

```bash
node --test machine/test/message-start.test.js machine/test/message-start-own-paste.test.js machine/test/own-paste.test.js
npm --prefix viewer test -- test/app-message-start-recovery.test.js test/app-message-start.test.js test/app-message-start-core.test.js
npm --prefix viewer test -- test/app-quiet.test.js test/app-queue-watchdog.test.js test/app-idle-backstop.test.js
npm --prefix viewer test -- test/app-live-restart.test.js test/app-ended.test.js test/app-lead-succession-init.test.js test/app-native-pilot.test.js
npm --prefix viewer test -- test/problem-report.test.js test/assistant.test.js test/protocol-rules.test.js
```

One browser test in `app-needs.spec.js`: the card, its press and its failure text. Add whatever `pick-tests.js` selects.

Must-have cases:
1. Own text in the box with each of `evidence_unavailable`, a null boundary, an unknown footer row, and a message containing `…`: Enter once, one delivery.
2. Post-paste `not_ready` never settles as no-effect.
3. Typing during the hold: no key until the lease ends.
4. Box empty, evidence unreadable: never re-pasted.
5. Helper stalled 5 min: stopped once, message in recovery, checkout kept. With activity, or with no activity evidence: not stopped.
6. Every retired reason: no card and no assistant notice.
7. Lead: two failed restarts give one card; "ready" does not reset the count; a press works for tmux and native.
8. Native limit resumes at reset and moves when another account has room.
9. An old thread with open stall cards is cleaned up on the first pass.
10. Idle lead: one message after 3 minutes with unfinished work and nothing running; none
    while a helper works or a card waits on Collin; no second message until another turn.
11. Opening an agent's terminal without typing never blocks the Enter for a message
    Wheelchair typed (`client_keys` in `own-paste.js` `continuity()`).

Existing tests that change on purpose: own-paste 7 and 8; recovery T4, T8, T9, T10, E and F; quiet 3, 4, 10, 12, 16, 17 and the dismissed-card tests; watchdog card tests.

### 10. Build tasks

| Task | Owns | After |
|---|---|---|
| T1 Sending | `machine/lib/message-start.js`, `own-paste.js`, roster `activity_at` (sample every ready tmux session, idle or not, so a stalled one has evidence) and overlay cancel in `machine/service.js`, Codex connector, their tests | - |
| T2 Ladder and helper stalls | `quiet.js`, `message-start.js`, `delivery-checks.js`, `helper-recovery.js`, the alert, stuck and ended parts of `sessions.js`, tests | - (roster contract fixed here) |
| T3 Lead recovery and limits | `recoverLead`, `live-restart.js`, `succession.js`, `threads.js`, `lead-recovery.js`, `routes.js`, limit and turn-failed parts of `sessions.js`, tests | T2 |
| T4 Pages and record | thread, Agents and popup pages, `delivery-status.js`, `assistant-notices.js`, `problem-report.js`, browser test | T3 |
| T5 Protocol and guide | `protocol/app/*`, `docs/guide/*`, routers, API docs | T4 |

T2 and T3 share `quiet.js` and `sessions.js`, so they run in order. If this outgrows one PR, T1 stands alone and fixes the incident's cause.

**Riskiest:** (1) stopping a helper that is only quiet, hence "no evidence, no stop"; (2) pressing Enter on text that is not ours, hence continuity first; (3) restart loops, hence the episode count; (4) a stall with no owner once the cards are gone, hence case 6 plus the log.

### Not settled by source, and safe either way

- The reason code behind the reported incident is not recorded in the report. The sending
  rule covers every candidate, so the design does not depend on which one it was.
- Why the message was typed just before the turn end arrived is unknown. The sending rule
  holds whichever came first.
- After a limit is recorded on an account, `live-restart.startOrReplay` must choose another
  eligible one; T3 proves it with a test (case 8) and fixes placement if it does not.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| A CLI that puts an already-sent message back in its box while its transcript is unreadable could send it twice | Needs two unlikely things together | planning |
| A person's half-typed text in a stopped helper's terminal survives only as a copy in the recovery record | Typing in a helper that is then replaced is rare, and the text is kept | planning |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-26

**Lanes:** intent, gpt; mechanics, claude / opus (replaced a gemini reviewer that could not read files); cross-family: yes.

**Input:** `5b9c7717d5e3a2a335e12f10fb5b1b8dce4cbed6`. **State:** reserved.

**Changed since Round 0:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | blocking | R1-1 An idle native helper with a submission that never starts gives no activity evidence (the roster emits `native_activity` only for an active job or tool), so it is never replaced. `machine/lib/native/owners.js:128-134`, `machine/lib/native/lead.js:113-141` | pending | |
| intent | major | R1-2 A native lead that died after accepting a message but before its turn started leaves a pending receipt that blocks the new lead's queue forever. `viewer/app/sessions.js:1572,5497-5510` | pending | |
| intent | major | R1-3 The Enter fix skips terminal leads, which use the separate buffered-input path. `viewer/app/sessions.js:2629-2631,2718-2742`, `machine/lib/lead-input.js:1079-1087` | pending | |
| intent | major | R1-4 A helper that hangs mid-turn with an empty queue is never reported. `viewer/app/delivery-checks.js:100-103`, `viewer/app/quiet.js:15` | pending | |
| intent | major | R1-5 When a sub-lead ignores recovery notices, nobody is told to replace it, so the worker's checkout sits idle. `viewer/app/helper-recovery.js:37-55,259-269` | pending | |
| intent | minor | R1-6 "Lead couldn't start" and project-follow blocker updates still notify separately. `viewer/app/assistant-notices.js:99-114`, `viewer/app/project-follow.js:466-483` | pending | |
| intent | minor | R1-7 Removing the passive recovery count goes beyond the request. `docs/guide/threads.md:144-146` | pending | |
| intent | minor | R1-8 `docs/guide/README.md` index update missing from the docs task. `CONTRIBUTING.md:43` | pending | |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log
