---
slug: native-by-default
status: done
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
| D22 | A message whose fate on a dead lead is unknown goes to the new lead marked as possibly received, instead of waiting on the old one | Waiting blocks everything behind it; dropping it loses Collin's words | review-round-1 |
| D23 | An agent hung mid-turn is reported after 30 minutes without progress. One with a step still running is left to its supervisors, and a lead in that state is restarted after 2 hours, whatever its screen shows | A long test run looks the same as a hang from outside | review-round-1 |
| D24 | Inactivity is proven by one roster field, `activity_at`, for both kinds of agent | Two proofs would drift, and native had none while idle | review-round-1 |
| D25 | One operation, `releaseStoppedLead`, settles everything a stopped lead leaves behind on every restart route | Four routes each moved queues their own way, and each could leave a block | review-round-2 |
| D26 | A stop a reachable machine cannot confirm counts as a failed try after 10 minutes, and the machine learns to prove a killed runner is gone | Otherwise the wait is endless and silent | review-round-2 |
| D27 | Keep reviewing after round 3 (card bf500247-a1da-7801-e34e-ca14f9ad0641) | Collin pressed Keep going; the check-in count starts again, the eight-round limit does not | user |
| D28 | A lead's accepted messages are kept privately until a turn finishes them normally, and that copy is what a new lead receives | Working out afterwards what a dead lead had finished needed a rule per ending and still missed cases | review-round-4 |
| D29 | Automatic lead restarts move to their own thread (card f9e60cb8-2936-f1ce-82d8-3f4a9061eef1). Here a stuck lead shows the Restart lead card, at the times in answer 4. Moves D19, D22, D25, D26 and D28 there, and the lead half of D23 now shows the card instead of restarting | Collin picked Split it off: that part kept failing review while the rest settled | idea-change |
| D30 | Capped review: move to the build after eight rounds (card 0c77b1c0-d3ab-826a-1630-2ece1b0231bf). Target: the Spec of candidate dc1f2090c, unchanged except for its diagram. Checks C1, C3, C5, C7, C8 and C9 are carried into the build | Collin pressed Move to build | user |

## Spec

The earlier terminal-free design is out of scope and stays at commit 7e37c6802.

**What Collin gets.** Stall cards stop. A message Wheelchair typed gets its Enter within
seconds. A stuck helper is replaced within about 6 minutes whether or not the lead reacts. A
stuck lead shows one Restart lead card. New automatic restarts are a separate thread, split
from this plan; that design is this file's section 3, answer 5 at commit be944bf19.

`~` marks an approximate line. "Native" means an agent run without a terminal.

**Shape:** detectors stop posting cards and report to one ladder in `viewer/app/quiet.js`, on its existing timer. Both transports use the same ladder.

```mermaid
flowchart TD
  A[An agent stops moving] --> B{Our message still<br/>sitting in its box?}
  B -- yes --> C[Press Enter again until it sends]
  C -- sent --> Z[Work carries on]
  C -- still stuck --> D
  B -- no --> D{Who is stuck?}
  D -- a helper --> E[Tell its starter and the lead]
  E --> F{Quiet for 5 more minutes?}
  F -- it moved --> Z
  F -- cannot tell --> E2[Tell them again every 30 minutes,<br/>never stop it]
  F -- yes --> G[Stop it, keep its files and messages]
  G --> H[Its starter puts a new one on the same work]
  H --> Z
  D -- the lead --> I{Does today's own<br/>recovery fix it?}
  I -- yes --> Z
  I -- no --> J[One Restart lead card]
  J -- the lead moves again --> K[Card closes itself]
  K --> Z
  J -- Collin presses --> L[New lead takes over]
  L --> Z
```

### 1. Inventory

Helper = any non-lead. "Ladder" = section 3. Unless noted, tmux and native behave alike.

| Stall | Told today, when | Recovers by itself today | Can sit forever today | New outcome |
|---|---|---|---|---|
| Message never started (tmux helper) | Collin at the first doubtful reading; the sender told to leave it | 2 Enters, 1 re-paste, only for some reasons | After any alert, until Dismiss | Enter until sent; ladder at 60 s |
| Same, tmux lead or native | "Delayed" beside the queue (10 s; native 30 s) | Receipt polling | Receipt stays pending | Terminal lead: Enter until sent, same rule. Then ladder after 3 min idle |
| Hung mid-turn, nothing queued | Nobody | No | Yes | Reported after 30 min without progress (answer 2) |
| Queue stalled | Collin, 3 min idle or 30 min busy (`delivery-checks.js:8`) | Closes if the queue moves | Yes | Idle: ladder. Busy: lead told every 30 min, never stopped automatically |
| Stopped without reporting | Agent after 30 s, starter next, Collin 10 min later | The two reminders | At the card | Same reminders, then ladder |
| Helper ended or died | Starter, private recovery notice | Messages kept in custody | If every supervisor ignores it | Same; an ignoring lead counts as stuck |
| Lead ended or died | Collin, "Sessions ended" | No | Yes | Restart lead card, under the conditions that raise "Sessions ended" today |
| Stuck at startup | Collin | Known prompts answered for 30 s | `needs_open` hold | Helper: ladder. Lead: Restart lead card |
| Stuck on its screen or popup (tmux) | Collin, about 5 min | Clears if the screen clears | `prompt_hold` | Safe cancel, then ladder |
| Permission prompt | Collin | Routine native tool reviews | Until answered | Kept: only he can decide. Not a stall card |
| Turn failed, helper | Starter | No | If the starter ignores it | One "carry on" from the app, then ladder |
| Turn failed or empty, lead | Collin (empty: after one follow-up) | One follow-up for empty | Yes | One "carry on", then Restart lead card |
| Usage limit, tmux | Assistant notice for leads | Account switch, or "Continue." at reset | No | Same, notice removed |
| Usage limit, native | Lead: held. Helper: starter told | No | `native_limit` clears only on a press (`routes.js` ~1590) | Silent resume at reset. Another account has room: helper replaced there, lead gets the Restart lead card |
| Sign-in failure | Card or starter | No | Yes | Other account if any; else the existing sign-in card (only he can) |
| Start refused or timed out | Caller; "Lead couldn't start" for a lead | Some placement retries | Failed lead | Helper: caller retries. Lead: Restart lead card |
| New lead could not finish starting; "Model recovery paused" | Collin (`syncRecoveryNotice`; `lead-recovery.js`, `upsertFailureCard`) | Model recovery retries | First one | Restart lead card |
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
1. **Ownership proof** is a paste record plus unbroken continuity (same session, pane and typing stamp; box empty before the paste). With it, text comparison cannot veto Enter. If continuity fails only as `client_keys` (someone opened or moved in the terminal), Enter is allowed when no typing lease is live and the box still holds what we pasted: the same text, normalised the same way on both sides, or only the same paste chip recorded when the paste landed. Any other content is `foreign_text`. `typed`, `pane_changed` and `session_changed` never pass on text alone.
2. For a retry, scan for a start, then **look at the box before refusing**. Our text still there proves it was not sent, so Enter alone is allowed despite `evidence_unavailable`, `attempt_pending` or a missing boundary. A proven start still wins.
3. Every result says whether we pasted (`pasted: true|false`). A refusal after a paste, including `not_ready`, is `paste_pending`. A refusal before any paste (`not_ready`, `interrupted_before_enter`) stays "no effect", as today.
4. After Enter, and in each `sample()`, if our text is still there and the agent is not working, report `paste_pending` now instead of after 60 s. Report `unverified` only when the box is empty.
5. Each retry stays a new attempt with its own id, as today. Nothing is pruned; the retry timing below keeps the list short.
6. **Terminal leads** use `machine/lib/lead-input.js` (buffered draft), not this path. Its retry takes the same decision from `own-paste.js`, so `focus_lost`, `draft_unverified` and `client_keys` no longer hold our own text.
7. Boundary reads retry for up to 3 s. `sample()` reports `evidence_unavailable` only after the 60 s window.

Hub (`message-start.js`):
- `pasted: false`: nothing was sent. Release the agent and requeue in place, as today; the next delivery pastes normally. A result without the field (old machine) keeps today's handling of that reason.
- `paste_pending`, `paste_unconfirmed`: Enter-only every 5 s for the first minute, every 30 s for the next 10, then once each 30 min, until sent or the ladder replaces the agent. Remove `MAX_ENTER_ONLY` and `MAX_AUTOMATIC_ATTEMPTS`.
- `typed`, `client_keys`, `takeover_ended`, `held_takeover`: wait for the typing lease to end, then try again. A box holding different text is never touched; it goes to the ladder as `draft`.
- `unavailable`: ask again each tick.
- `paste_pending` arriving after `watching` calls `releaseBusy`, so the agent is not shown or treated as working.
- Buffered lead messages follow the same timing.
- Pi/OpenRouter leads keep today's send path, which already checks for a pending Enter (`submitCheck`). A message it cannot send stays queued, so the ladder reports that lead. For this the watchdog's clock starts at the first failed delivery of a queue head and runs until that message starts or leaves the queue; being allowed to retry no longer resets it (`delivery-checks.js` ~129).
- **Re-paste stays limited to one**, and only with an empty box and a complete scan showing no start. That is the duplicate-send guard.
- `alert` becomes `report`, called at 60 s, or at once for `pane_changed`, `session_changed`, `stopped`, `retired`. Dismissal code goes.

**The incident under this design**

| Time | What happens |
|---|---|
| 0:00 | Sub-lead's message reserved; the worker's turn is ending |
| 0:02-0:05 | Text typed; a doubtful reading gives `paste_pending`, no card |
| 0:05-0:10 | Next tick: our text is in the box, nobody typing, so Enter. Normally ends here |
| 1:00 | If Enter keeps failing: sub-lead and lead are told |
| 6:00 | Still stuck and no activity: Wheelchair stops the worker, keeps its checkout, moves the message to private recovery and tells the sub-lead |
| next sub-lead turn | It starts the replacement with `--replaces`. If it ignores two notices, the lead gets the job (answer 3) |

Collin sees nothing. Actual: 45 minutes.

### 3. Design answers

#### 1. One owner
**Recommend** `quiet.js`. It already runs on the queue-retry timer, has stages and calls `helper-recovery.reconcile`. Add:
- `report(hub, thread, session, reason, detail)`: opens one stall per session; repeat reports update it.
- `clear(thread, session)`: on a started message, a completed turn, a moved queue head or a result; for a stall opened by the progress rule, also on newer `progress_at`; for a helper, also when it has ended. A lead that ends keeps its stall.
- One pass in `checkQuiet`. Its candidates come from the synchronous `needsCheck` index, so `needsCheck` is also true for: an open `_stall`; a lead with `_idle_check_at`; a live session whose turn is open; an unarchived thread whose lead ended with no live successor; and an open card with a retired reason. The index is rebuilt once when this version first starts, so old threads are found.
- The pass never restarts a lead itself.

| Step | Helper | Lead |
|---|---|---|
| 0, the detector's own | Enter, safe cancel, reminder, one "carry on" | Same |
| 1, on report | Tell the live starter and the lead, once each | Nobody else to tell |
| 2, 5 min after the report | If not moving, stop it; recovery hands over messages | Restart lead card, at the times in answer 4 |
| 3 | Supervisor starts the replacement | Collin presses |

The clock starts at the report, not when the lead reads it, so a busy lead cannot freeze it.

**Deleted as cards:** `message_start_failed`, `queue_stalled`, `prompt_stuck`, `startup_stuck`, `quiet_agent`, `sessions_ended`, the "Lead message held" card (`surfaceBufferedReason`, `takeover_ended`), `lead_turn_failure`, `lead_empty_turn`, `initialization_recovery`, `lead_recovery_failed`.

**Alternative:** each detector keeps its own escalation. Smaller diff, but it is how one open alert silenced the watchdog (`delivery-checks.js`, `hasLegitimateWatchdogHold`). Rejected.

#### 2. What Wheelchair may do itself
**Recommend** stop, then a supervisor-started replacement, for every provider and transport.
- *Uncommitted work:* `--replaces` reuses the dead worker's checkout and branch.
- *Not repeated:* `helper-recovery.capture` marks each message `undelivered` or `uncertain`; the supervisor checks uncertain ones.
- *When a stop is allowed.* Re-read under the thread lock: the same stall is still open, 5 minutes have passed since the report, no typing lease is live, no step is running, and the agent has been **seen inactive for the last 5 minutes**. New activity only restarts those 5 minutes; it does not protect the agent for good.
- *Seen inactive* is one roster field for both transports, `activity_at`, for the exact launch, at least 5 minutes old. The roster sends it only while observation works; otherwise it is absent. Terminal: from `ActivityTracker`, sampled in the last 30 seconds. A failed read of the pane or a known transcript restarts the window, and Wheelchair's own key presses and their redraw do not count as activity. Native: the time of the last event from the provider, kept apart from our own submissions in the journal and restored when the machine service restarts. A runner started before the update has no such field.
- *A step is running*: for a native agent, `native_activity` for a tool or shell; for a terminal agent, an open step in the hub's own `steps` while its turn is open.
- *No field, no stop.* The supervisors are told again every 30 min.
- *Hung mid-turn, empty queue.* Progress (`progress_at`) is the provider event time for native and transcript growth for a terminal, because a spinner redraws forever. After 30 minutes without progress the agent is reported. With no running step and no activity, it goes through the ladder. Otherwise its supervisors are told and decide; it is never stopped automatically.
- *A lead* is never stopped by the ladder, so its card needs no proof of inactivity; seen activity only holds the card back. The times are in answer 4. The 2-hour rule reads `progress_at` whatever the queue holds, and an open step does not reset it. An open permission prompt or a typing lease holds it back.
- A foreign draft is copied into the recovery record before the stop.

**Alternative A:** relaunch on the same conversation through the switch path (`runSwitch` resumes with `respawn-pane`; lead model recovery already uses it on the same account). Keeps the agent's memory, but native cannot do it (`machine/service.js:2755`), so it adds a second path.
**Alternative B:** the hub starts the replacement from the saved brief. Faster, but nobody checks partial work, it can race the supervisor, and comparison builds need the sub-lead's `--task` binding.

#### 3. The lead's part
Notice text: `[wc:from app] <name> is stuck: <plain reason>. <Its message was not sent | may have been received>. Wheelchair will stop it in 5 minutes unless it moves. To act sooner, stop it now. Do not resend its message.`

- The lead may stop any helper. The hub already allows this (`stopSession`); only the protocol forbids it.
- Worker stuck: the lead stops it, the sub-lead replaces it. Sub-lead stuck: the lead stops it and starts a new one, which resumes from Implementation Tasks.
- If the lead does nothing, step 2 happens anyway. If it also ignores the recovery notice and its reminder (`passed` in `helper-recovery.js`), it is reported as stuck, so the chain always ends.
- A sub-lead that ignores both notices loses custody to the lead, as today. The lead's notice then adds: `<sub-lead> did not replace <name>. Message it once. If it does not act, stop it and start a new sub-lead, which replaces <name> from the plan's task table with --replaces.` `replacedWorker` already lets a new sub-lead of the same build do that. The worker's record stays readable to the lead, who puts what matters in the new brief.

**Alternative:** let leads start workers. Rejected: two owners of one task table.

**Protocol text**
- `lead.md`, "What you may start and stop": replace "You may stop only sessions your role started in this thread, which includes sessions started by an earlier lead that has since died." with "You may stop any helper in this thread. Stop one you did not start only when the app says it is stuck or its starter is not responding; its starter then replaces it. If the starter is the stuck one, stop that and start a new one."
- `lead.md` "Restarting what died" and `sub-lead.md` "While workers run": replace the "starter nudge" and "turn failed" paragraphs with "On `[wc:from app] <name> is stuck`: stop it if you agree, otherwise leave it; the app stops it after 5 minutes without activity. Once it has ended, settle its recovery items, then replace it by its role's restart rule. Never resend a message the app is holding. Never tell the user an agent is stuck." Keep each file's role restart rules.
- `lead.md`, on app-owned cards: name only permission and Restart lead.
- `cards.md` (app-posted `needs`) and `cards-lead.md` (`needs`, `resolve`): replace the stuck, quiet and "Sessions ended" wording with "The app posts Permission needed, sign-in and Restart lead cards. Restart lead closes itself when the lead moves again or a restart succeeds."

#### 4. The Restart lead card
- System `needs` card, reason `lead_restart`, title **Restart lead**. Body: "The lead stopped responding. Restarting it keeps your messages and the work so far." For a usage limit: "The lead's account hit its usage limit. Restarting moves it to another account." Button: **Restart lead**. One per thread, updated in place.
- **When it appears** (time since the stall was reported, unless said otherwise):

| The lead | Card |
|---|---|
| Ended, failed to start, failed to finish starting, or "carry on" did not help | At once |
| At its usage limit, with room on another eligible account | At once |
| Idle or blocked with a message waiting | 5 minutes, held back while activity is seen |
| Mid-turn, no step running, no activity | 5 minutes after the 30-minute progress report |
| Mid-turn with a step open or a spinner moving | 2 hours without progress, whether or not messages are waiting |

- **Recovery that exists today stays and goes first:** account switches, model recovery, a promoted lead's own restart (`succession.js`), and a project lead's single restart for a waiting message (`project-lead.js`). The card appears only when none of them applies or they have given up. This plan adds no automatic lead restart.
- **A thread's very first start** is not covered: if it fails before the first message is queued, the person is still on the New thread screen with that message, and today's error, "Codex preflight failed" card and notices stay. No Restart lead card is shown, because a restart would not have the message. A refusal during a later restart is that restart's failure, shown on the Restart lead card.
- **Press.** The card stores the lead it is about. Under the thread lock the press checks that this is still the thread's lead, its stall is still open and no restart is under way; otherwise it starts nothing and shows the current state. It saves an attempt id. After the lock is released, `hub.press` restarts the lead through what exists today: a lead whose setup gate is not open, `succession.requestGatedRestart` with `recovery: true` under restart admission, as `pressRecovery` does; any other live lead, `hub.liveRestartLead`; an ended lead, `hub.restartLead`. If the stall has cleared by then, nothing is restarted. What happens to messages, helpers, checkout and branch is what these routes do today.
- **"Under way"** is read from the restart itself: a call still running in this hub, a pending live or gated restart, or a new lead starting or waiting for a slot. It is never read from the saved attempt id, so a hub restart cannot leave the button off.
- **On failure** the card stays: "That restart did not work: <reason>. Try again." While one is under way it says so and its button is off.
- **Closes** when the stall clears (answer 1) or a restart succeeds. A new stall opens a new card. For a lead that ended, the card can also be dismissed, and an end whose "Sessions ended" card was already answered never raises one.

**Alternative:** use the existing stopped-lead panel alone. It is hidden for a lead that is live but stuck.

#### 5. A stuck lead
The ladder reports it and shows the card; Collin presses. Automatic restarts, a time limit on restarts that never finish, proof that a killed agent is really gone, and carrying every unfinished message to the new lead belong to the split thread.

#### 6. Popups and prompts
- **Today:** Codex update check off; trust preset; Codex hook review and the Antigravity survey answered; startup prompts answered for 30 s.
- **Add:** each connector may declare a recognised overlay's cancel key. First one: the Codex model picker, Escape. The machine presses it only on an exact match with no typing lease, through the existing `dismissOverlay` path.
- **General way out:** never press a key on an unrecognised screen. The ladder replaces the agent; a fresh process has no popup.
- Real permission prompts stay with Collin.

**Alternative:** try Escape on anything. It can cancel a turn or decline a permission.

#### 7. Usage limits
Native reports `native_limit` without a reset time (`machine/lib/native/lead.js`, `completion`). On that event the hub records the limit in `usage.js`, using its reading's reset or 1 hour if unknown (the fallback `lead-recovery.js` uses), and sets `limited_until`. Antigravity has two quotas on one account, so there it goes through the existing `quota-pending` / `recordPoolEvent` path (`sessions.js` ~3880), which retries when the sign-in inventory is unavailable; other providers use `recordRecoveryLimit`. A limit on one pool never blocks the other.
- **Another account has room**, meaning one the normal placement code would give this replacement (its provider rules, quota pool and comparison arm included), not just any account. Lead: the Restart lead card at once, with the usage-limit text. Helper: reported, and stopped without the 5-minute wait because its turn has already failed.
- **None has room.** Wait silently. `settleExpiredLimit` also clears `native_limit` and queues the same "Continue." tmux gets.
- Remove the "Lead paused at a usage limit" notice, and with it "Lead couldn't start" and "Couldn't confirm the lead started" (`assistant-notices.js` ~99-114). The project lead's blocker updates (`project-follow.js` ~466-483) skip the same three cases, in ongoing updates, in the first report when a follow starts, for facts saved before the update, whose place in the follow still advances, and for updates already pending or prepared for a project lead but not yet sent. The last check is made at sending. Both still report the Restart lead card.

**Alternative:** in-place account switching for native. Better continuity, but a separate project.

#### 8. Messages queued for an ended agent
Helpers: `helper-recovery` already owns this. Change one thing: a queue-stall report first checks the roster; if the agent is not running, it runs the existing confirmed-stop path instead of waiting. That targets the 21+ native cases. Ended lead: the Restart lead press moves the queue, as today.
**Alternative:** auto-forward to the replacement. Risks acting twice on `uncertain` messages.

#### 9. Where stalls are recorded
`thread._stall_log`, last 50: time, session, reason code, step, outcome. No message text. `problem-report.js` `threadDetails` prints them as named fields; each step also writes one hub log line. Remove the "delayed" label from the pages. The quiet recovery count on the Agents page stays: it asks for nothing.

#### 10. Versions, restarts, archive, handoff, update
- **New hub, old machine:** old reasons map to the same retries. An old machine may keep refusing Enter, and has no `activity_at`, so tmux helpers are not stopped automatically and the lead is told. **Old hub, new machine:** same reason names, so it works as today.
- **Hub restart mid-ladder:** the stall is saved with the thread; stops and lead restarts are already durable and replayable.
- **Archive or handoff:** the ladder skips archived and frozen threads. Archive closes the card. Exports drop `_stall`.
- **Existing open cards:** on its first pass the ladder resolves every open card with a retired reason, "Handled by Wheelchair", and reports that session if it is still held. Old `prompt_hold` and `native_limit` holds enter the same way.

#### 11. A lead that stops without starting what it said it would
A lead can end its turn with nothing running and nothing asked. No detector sees this today.

- **Armed** when a lead's turn ends, by saving `_idle_check_at` 3 minutes ahead; a new turn clears it. Threads already idle at the update are never armed.
- **Checked** when due. The cheap conditions are read first and PLAN.md's status last, through `views.currentStatus`.
- **Report** when all hold: the lead is live, ready and its turn ended; its
  queue is empty; no helper in the thread is live and working, starting or waiting to start;
  no usage limit applies; no open card waits on Collin (`question`, `approval`, `offer`,
  `needs`, `permit`, `reach`, `sudo`, `command`, `private_secret`, sign-in or permission); no
  `post_verify` card is running; and
  the thread has unfinished work: PLAN.md `status:` other than `done`, or a pinned `progress`
  card that is not `clean`.
- **Action:** one hidden message to the lead: `[wc:from app] Nothing is running in this thread
  and no card is waiting on the user. If you meant to start something, start it now. If you
  need the user, post a card. If the work is waiting on something else, or you were only
  answering a question, end your turn.`
- **Once only.** It is sent at most once until the lead completes a turn started by anything
  else. It is not a stall: it never leads to a restart or a card.
- Owner: `viewer/app/quiet.js`, in the same pass. Alternative: rely on the role rules alone.
  Rejected, because a lead in this very thread did it. A reply to ordinary chat can trigger it
  once; that costs one hidden turn and is accepted, because the real case was exactly that.

#### 12. What Collin can still see
Removing cards does not hide state from someone who looks. A thread held by a usage limit
keeps its existing passive status line with the reset time. The Agents page keeps showing each
session's state. Neither notifies, badges, or counts under "Needs you".

### 4. Owners

| Rule | Owner |
|---|---|
| Is this our text, may Enter be pressed | `machine/lib/own-paste.js` |
| Send attempts and evidence | `machine/lib/message-start.js`; for terminal leads `machine/lib/lead-input.js` |
| Retry timing for one message | `viewer/app/message-start.js` |
| Ladder, stop decision, idle-lead message, Restart lead card | `viewer/app/quiet.js` |
| Detecting a stalled queue or blocked screen | `viewer/app/delivery-checks.js` |
| Custody of an ended helper's messages | `viewer/app/helper-recovery.js` |
| How a lead restart runs | `hub.liveRestartLead`, `hub.restartLead`, `succession.requestGatedRestart`, unchanged |
| Recognising screens and cancel keys | each connector |

### 5. Saved state

| Field | Lives until |
|---|---|
| `session._stall` `{id, reason, detail, since, told_at, step}` | Cleared (answer 1) |
| `thread._stall_log` | Last 50 entries |
| `session._idle_check_at`, `_idle_nudged` (lead only) | A new turn starts; the lead completes a turn started by anything else |

Removed: `quiet_card`, `_watchdog_rearmed`, and the message chain's alert, dismissal and automatic-count fields. Old values are ignored. All these `_` fields join the private-field lists.

### 6. Edge cases
- The agent moves between report and stop: the 5 minutes start again; the stall clears when the message starts or the turn completes.
- Waiting on a child or on Collin's answer: not a stall (`waiting`, `waitingOnUser` stay).
- Starter and lead are the same session: one notice.
- Many agents stall after a machine restart: `ActivityTracker` starts empty, so each gets a full quiet window before any stop.
- Assistant and project lead: same path; `live-restart` already supports them.

**Accepted risks:** a CLI putting an already-sent message back in the box with an unreadable transcript could send it twice; a person's half-typed text in a stopped helper's terminal survives only as the copied draft.

### 7. Non-goals
Restarting a lead automatically and changing what a restart carries over (split thread); confirming the stop of a native agent whose runner was killed outright (same thread); removing terminals; native account switching in place; a new watcher or timer; hub-started worker replacements; changes to permission, sudo or sign-in cards.

### 8. Docs
- `docs/guide/threads.md`: rewrite "quiet agent does not get my queued messages", "may have missed a message", "queue delivery status", "lead stops", "new lead cannot finish starting"; adjust "helper stops".
- `docs/guide/README.md` (its index of guide pages), `docs/guide/cards.md` ("Needs you"), `agents-and-models.md` (restart, usage limit), `assistant-and-project-lead.md` (notices), and matching `README.md` lines.
- `viewer/AGENTS.md`, `machine/AGENTS.md`, `viewer/app/API.md`, `machine/API.md` where they describe these cards, the restart route or the roster.
- Remap shifted `Source:` lines by script.

### 9. Validation (targeted, extend existing files, injected clocks)

```bash
node --test machine/test/message-start.test.js machine/test/message-start-own-paste.test.js machine/test/own-paste.test.js machine/test/lead-input.test.js machine/test/lead-input-s3.test.js machine/test/idle-backstop.test.js machine/test/native-runner.test.js
npm --prefix viewer test -- test/app-message-start-recovery.test.js test/app-message-start.test.js test/app-message-start-core.test.js
npm --prefix viewer test -- test/app-quiet.test.js test/app-queue-watchdog.test.js test/app-idle-backstop.test.js
npm --prefix viewer test -- test/app-live-restart.test.js test/app-ended.test.js test/app-lead-succession-init.test.js test/app-native-pilot.test.js
npm --prefix viewer test -- test/problem-report.test.js test/assistant.test.js test/protocol-rules.test.js
```

One browser test in `app-needs.spec.js`: the card, its press and its failure text. Add whatever `pick-tests.js` selects.

Must-have cases. Where a case crosses machine and hub (1, 2, 5), one test feeds the machine's real output, not a hand-written copy, into the hub code:
1. Own text in the box with each of `evidence_unavailable`, a null boundary, an unknown footer row, and a message containing `…`: Enter once, one delivery. Same for a terminal lead's buffered message.
2. Post-paste `not_ready` never settles as no-effect; `not_ready` before a paste requeues and is pasted on the next try.
3. Typing during the hold: no key until the lease ends.
4. Box empty, evidence unreadable: never re-pasted.
5. Helper stalled 5 min: stopped once, message in recovery, checkout kept. With activity, or with no activity evidence: not stopped. Run it for a terminal helper, whose Enter retries must not count as activity, and for an idle native helper with an accepted message that never started. The `activity_at` row comes from the real roster. One redraw after the report only delays the stop by 5 minutes; a failed screen read restarts the window.
6. Every retired reason, `takeover_ended` included: no card, no assistant notice, nothing in a newly started project follow or from facts, pending updates and prepared updates saved earlier.
7. Stuck lead, for each way it can get stuck (idle queue, ended, failed start, failed turn, hung mid-turn): one card at the time in answer 4's table, including 2 hours for a spinner that still moves or a message waiting behind an open step. A lead that resumes inside the same turn loses the card. A promoted lead's exit and a project lead's exit with a waiting message still recover by themselves first. A press works for a live lead, a live lead whose setup never finished, and an ended lead, with and without a terminal; a failed press keeps the card with its reason; the card closes when the queue moves or a restart succeeds; two quick presses start one lead, also for a package thread, through the real `hub.press`.
8. Native limit resumes at reset; with another eligible account free, a helper is replaced there and a lead gets the card, whose press moves it; an Antigravity limit on one pool leaves the other usable, also when the inventory fails once first.
9. An old thread with open stall cards is cleaned up on the first pass, found through the real `needsCheck` index.
10. Idle lead: one message after 3 minutes with unfinished work and nothing running; none
    while a helper works, a card waits on Collin or a `post_verify` runs; no second message
    until another turn; found through the real index.
11. Opening an agent's terminal without typing never blocks the Enter for a message
    Wheelchair typed (`client_keys` in `own-paste.js` `continuity()`); different text in the box
    after that is never submitted.
12. A helper hung mid-turn with an empty queue is reported after 30 minutes without progress;
    one with a running step is not stopped, for a terminal and a native helper. A lead
    gets the card at the times in answer 4.
13. A sub-lead ignores both recovery notices: the lead is told what to do, and a new sub-lead
    can start the worker's replacement on its checkout.

Existing tests that change on purpose: own-paste 7 and 8; recovery T4, T8, T9, T10, E and F; quiet 3, 4, 10, 12, 16, 17 and the dismissed-card tests; watchdog card tests.

### 10. Build tasks

| Task | Owns | After |
|---|---|---|
| T1 Sending and machine evidence | `machine/lib/message-start.js`, `own-paste.js`, `lead-input.js`, `lib/activity.js`, `lib/native/` (provider event time), roster `activity_at` and `progress_at` for both transports (sample every ready tmux session, idle or not, so a stalled one has evidence) and overlay cancel in `machine/service.js`, Codex connector, their tests | - |
| T2 Ladder and helper stalls | `quiet.js`, `message-start.js`, `delivery-checks.js`, `helper-recovery.js`, the alert, stuck and ended parts of `sessions.js`, tests | - (roster contract fixed here) |
| T3 Lead recovery and limits | the project-follow check at sending (`project-follow-delivery.js`, `sessions.js`), the Restart lead card and its press (`hub.js`, `threads.js` `press`, `succession.js`), the retired cards in `viewer/app/lead-input.js`, `succession.js` and `lead-recovery.js`, `routes.js`, limit and turn-failed parts of `sessions.js`, tests | T2 |
| T4 Pages and record | thread, Agents and popup pages, `delivery-status.js`, `assistant-notices.js`, `project-follow.js`, `problem-report.js`, browser test | T3 |
| T5 Protocol and guide | `protocol/app/*`, `docs/guide/*`, routers, API docs | T4 |

T2 and T3 share `quiet.js` and `sessions.js`, so they run in order. If this outgrows one PR, T1 stands alone and fixes the incident's cause.

**Riskiest:** (1) stopping a helper that is only quiet, hence "no evidence, no stop"; (2) pressing Enter on text that is not ours, hence continuity first; (3) a stall with no owner once the cards are gone, hence case 6 plus the log.

### Not settled by source, and safe either way

- The reason code behind the reported incident is not recorded in the report. The sending
  rule covers every candidate, so the design does not depend on which one it was.
- Why the message was typed just before the turn end arrived is unknown. The sending rule
  holds whichever came first.
- After a limit is recorded on an account, a pressed restart must choose another
  eligible one; T3 proves it with a test (case 8) and fixes placement if it does not.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| A CLI that puts an already-sent message back in its box while its transcript is unreadable could send it twice | Needs two unlikely things together | planning |
| A person's half-typed text in a stopped helper's terminal survives only as a copy in the recovery record | Typing in a helper that is then replaced is rare, and the text is kept | planning |
| Someone who starts typing in a silent helper's terminal in the instant between the last check and the stop can lose those characters | Sub-second window, and the helper has been silent for 5 minutes | build |
| An old generic follow update whose source card no longer exists is still sent once | Saved threads keep their cards; the worst case is one extra update to a project lead | build |
| A late result from an earlier launch under the same name can clear a newer stall | Needs a delayed card, a relaunch and a new stall together; the next check reports it again, so a stop is at most delayed by about 5 minutes | build |
| One old 'agent is stuck' follow update that was already typed when Wheelchair updated can still be sent once | It is already in the project lead's box; removing it would risk blocking later messages | build |
| A terminal lead killed about a second after it finishes answering can leave that turn unsettled, which holds its replacement's messages | Needs a death inside that short window; a lead killed while idle or mid-turn hands over. The split thread's `releaseStoppedLead` design covers it | lead-check |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| C1 | A real terminal helper that ignores Enter: Wheelchair's repeated key presses and the redraws they cause do not count as activity, and it is stopped 5 minutes after the report | 1 |
| C2 | Moved to the split thread | 1 |
| C3 | A native Antigravity limit through real hub intake, with one inventory failure: the affected pool stays held, the other stays usable, and attribution succeeds when inventory returns | 3 |
| C4 | Moved to the split thread | 3 |
| C5 | A Pi/OpenRouter lead whose Enter is ignored: through the real failed submit and hub tick, the message stays queued and the Restart lead card appears | 3 |
| C6 | Moved to the split thread | 5 |
| C7 | A real native usage-limit completion through hub intake, with another eligible account: one card, and its press moves the lead there | 7 |
| C8 | Through `hub.press`: the stalled lead starts its waiting message after the press releases the lock and before the restart is admitted. The card closes and that lead keeps running | 8 |
| C9 | A press on an ended lead whose replacement waits for a slot: the button stays off while it waits, the card closes on success, and a failed start allows a new press | 8 |

## Review Rounds

### Round 1 — 2026-12-26

**Lanes:** intent, gpt; mechanics, claude / opus (replaced a gemini reviewer that could not read files); cross-family: yes.

**Input:** `5b9c7717d5e3a2a335e12f10fb5b1b8dce4cbed6`. **State:** triaged.

**Changed since Round 0:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | blocking | R1-1 An idle native helper with a submission that never starts gives no activity evidence (the roster emits `native_activity` only for an active job or tool), so it is never replaced. `machine/lib/native/owners.js:128-134`, `machine/lib/native/lead.js:113-141` | upheld | One roster field `activity_at` for both kinds of agent (3.2) |
| intent | major | R1-2 A native lead that died after accepting a message but before its turn started leaves a pending receipt that blocks the new lead's queue forever. `viewer/app/sessions.js:1572,5497-5510` | upheld | Every message leaves an ended lead, uncertain ones marked (3.5), case 12 |
| intent | major | R1-3 The Enter fix skips terminal leads, which use the separate buffered-input path. `viewer/app/sessions.js:2629-2631,2718-2742`, `machine/lib/lead-input.js:1079-1087` | upheld | Terminal leads use the same Enter decision (section 2, item 6), case 1 |
| intent | major | R1-4 A helper that hangs mid-turn with an empty queue is never reported. `viewer/app/delivery-checks.js:100-103`, `viewer/app/quiet.js:15` | upheld | 30-minute progress report (3.2), case 13 |
| intent | major | R1-5 When a sub-lead ignores recovery notices, nobody is told to replace it, so the worker's checkout sits idle. `viewer/app/helper-recovery.js:37-55,259-269` | upheld | The lead is told what to do and a new sub-lead takes the worker over (3.3), case 14 |
| intent | minor | R1-6 "Lead couldn't start" and project-follow blocker updates still notify separately. `viewer/app/assistant-notices.js:99-114`, `viewer/app/project-follow.js:466-483` | upheld | Both notices removed (3.7) |
| intent | minor | R1-7 Removing the passive recovery count goes beyond the request. `docs/guide/threads.md:144-146` | upheld | The count stays (3.9) |
| intent | minor | R1-8 `docs/guide/README.md` index update missing from the docs task. `CONTRIBUTING.md:43` | upheld | Added (section 8) |
| mechanics | major | R1-9 Rules for `client_keys` contradict each other | upheld | One rule, collapsed paste included (section 2, item 1), case 11 |
| mechanics | major | R1-10 `not_ready` before any paste was made Enter-only, so the message would never be sent | upheld | `pasted` field; unsent messages requeue as today, case 2 |
| mechanics | major | R1-11 Same as R1-1: no proof of inactivity for an idle native agent | upheld | With R1-1 |
| mechanics | major | R1-12 The `needsCheck` index would skip idle leads and old threads with retired cards | upheld | Wider predicate and one rebuild (3.1), cases 9 and 10 |
| mechanics | major | R1-13 The two-try limit loops, because the restart turn resets the count | upheld | New end of episode (3.5), case 7 |
| mechanics | major | R1-14 A user message with an uncertain outcome on a restarted lead has no final outcome | upheld | With R1-2 |
| mechanics | major | R1-15 Limits recorded per account break Antigravity's two quotas | upheld | `recordPoolLimit` (3.7), case 8 |
| mechanics | major | R1-16 No test joins real machine output to hub policy | upheld | Section 9, cases 1, 2 and 5 |
| mechanics | minor | R1-17 Attempts list grows without limit | upheld | Attempt reused (section 2, item 5) |
| mechanics | minor | R1-18 `paste_pending` after `watching` leaves the agent marked busy | upheld | `releaseBusy` (section 2) |
| mechanics | minor | R1-19 Same as R1-6: "Lead couldn't start" notices | upheld | With R1-6 |
| mechanics | minor | R1-20 "Another account has room" must mean an account the replacement may use | upheld | 3.7 |
| mechanics | minor | R1-21 Idle-lead message fires on dormant threads, chat replies and a running post-merge check | upheld | Armed at turn end, `post_verify` excluded; a chat reply may trigger it once (3.11) |
| mechanics | major | R1-22 Wheelchair's own key presses could count as activity | check-once-built | C1; the rule itself is now in 3.2 |
| mechanics | major | R1-23 `recoverLead` could deadlock on the thread lock | check-once-built | C2; the rule itself is now in 3.1 |

**Outcome:** unclean

### Round 2 — 2026-12-25

**Input:** `ffb88aaa137256d4e35ac164ff19d91ee1e6e80a`. **State:** triaged.

**Changed since Round 1** (`git diff 5b9c7717d5e3a2a335e12f10fb5b1b8dce4cbed6 ffb88aaa137256d4e35ac164ff19d91ee1e6e80a -- docs/plans/native-by-default/PLAN.md`):

- Section 1: a row for agents hung mid-turn; terminal leads get the Enter rule.
- Section 2: one `client_keys` rule, the `pasted` field, attempt reuse, terminal leads' buffered path, `releaseBusy`.
- 3.1: wider `needsCheck` index, `recoverLead` outside the thread lock.
- 3.2: `activity_at` for both kinds of agent; hung mid-turn rule (30 minutes; 2 hours for a lead).
- 3.3: what the lead is told when a sub-lead ignores recovery notices.
- 3.4, 3.5: when the restart count resets; no message stays on an ended lead.
- 3.7: limits per quota pool, eligible accounts only, two more notices removed. 3.9: recovery count stays.
- 3.11: how the idle-lead check is armed.
- Sections 4, 5, 8, 9, 10: matching owners, fields, docs, test cases and task ownership. Check Once Built C1 and C2. Decisions D22 to D24.

**Lanes:** intent, claude / opus; mechanics, gpt; cross-family: yes.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | R2-1 The two-try count resets before a mid-turn hang can be reported (30 minutes), so a lead that keeps hanging is restarted forever. 3.5 against 3.2 | upheld | Reset only on real work, or idle with an empty queue (3.5), case 7 |
| intent | major | R2-2 One screen change after the report protects a stuck helper for good, because activity only has to be newer than the report. `machine/lib/activity.js` `sample()` | upheld | Activity restarts the 5 minutes instead of ending them (3.2), case 5 |
| intent | major | R2-3 A lead that dies mid-turn leaves a completion hold that also blocks the new lead's queue. `viewer/app/lead-input.js:162-192,1113` | upheld | `settleStoppedLead` clears holds (3.5), case 12 |
| intent | major | R2-4 A stop that can never be confirmed (native runner killed outright) is an endless wait with no card. `machine/lib/native/owners.js:303-348`, `viewer/app/live-restart.js:1404` | upheld | Killed-runner proof and a 10-minute bound (3.5), case 15 |
| intent | minor | R2-5 Section 5 says `_lead_recovery` ends on any completed lead turn, against 3.5 | upheld | Corrected (section 5) |
| mechanics | blocking | R2-6 The 2-hour lead restart contradicts the activity check it must pass | upheld | One stated exception with its guards (3.2), case 13 |
| mechanics | major | R2-7 Each restart route moves queues its own way, so a marked message could be blocked or shown twice | upheld | One `settleStoppedLead` for all routes (3.5), case 12 |
| mechanics | major | R2-8 Same as R2-4 | upheld | With R2-4 |
| mechanics | major | R2-9 An old timestamp does not prove observation continued | upheld | Field sent only while observation works; a failed read restarts the window (3.2), case 5 |
| mechanics | major | R2-10 The running-step guard named a native-only field | upheld | Hub `steps` for terminals (3.2), case 13 |
| mechanics | major | R2-11 Pi/OpenRouter leads are outside both Enter paths. `viewer/app/lead-input.js:55-65`, `viewer/app/sessions.js:2629` | upheld | Watched path opened to them (section 2), case 1 |
| mechanics | major | R2-12 Same as R2-5 | upheld | With R2-5 |
| mechanics | minor | R2-13 Reusing an attempt id replays its verdict and sends no key | upheld | New id per retry, old ones pruned (section 2, item 5) |
| mechanics | minor | R2-14 "Lead message held" is still a stall card | upheld | Retired (3.1), case 6 |
| mechanics | minor | R2-15 Our own submissions overwrite the native event time | upheld | Provider time kept separately (3.2) |
| mechanics | minor | R2-16 A pool limit is lost when sign-in inventory is unavailable | upheld | Existing retrying path (3.7), case 8 |
| mechanics | minor | R2-17 A newly started project follow still reports the retired notices | upheld | Both paths filtered (3.7), case 6 |

**Outcome:** unclean

### Round 3 — 2026-12-25

**Input:** `ffdbe95e6dcf9ecf1d2058dd837ab42c0c26ea94`. **State:** triaged.

**Changed since Round 2** (`git diff ffb88aaa137256d4e35ac164ff19d91ee1e6e80a ffdbe95e6dcf9ecf1d2058dd837ab42c0c26ea94 -- docs/plans/native-by-default/PLAN.md`):

- Section 2: every retry is a new attempt with old ones pruned; Pi/OpenRouter leads use the watched path.
- 3.1: `needsCheck` also covers an ended lead with no successor; the "Lead message held" card is retired.
- 3.2: when a stop is allowed, what `activity_at` proves, what counts as a running step, the 2-hour lead exception.
- 3.5: when an episode ends, the 10-minute bound on unconfirmed stops, proof that a killed runner is gone, `settleStoppedLead`.
- 3.7: pool limits use the existing retrying path; project-follow baselines filtered.
- Sections 5, 6, 9, 10: matching state, cases 1, 5 to 8, 12, 13 and 15, and T1. Decisions D23, D25, D26.

**Lanes:** intent, claude / opus; mechanics, gpt; cross-family: yes.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | R3-1 `settleStoppedLead` settles a message whose turn started, but case 12 wants it delivered, marked. Assistant and project leads get no recent messages in their restart context, so it would be lost. `viewer/app/threads.js` `restartContextState` | upheld | Only finished turns settle; the rest move, marked (3.5), case 12 |
| intent | major | R3-2 A Pi lead's watched message sits only in `_message_start`, which `settleStoppedLead` does not read. `viewer/app/sessions.js` `watchPolicy.firstDelivery` | upheld | Pi keeps today's path; the ladder covers it (section 2), C5 |
| intent | major | R3-3 A replacement launch that never resolves waits forever as "already restarting". `viewer/app/live-restart.js` `reconcileDispatchedLaunch` | upheld | One 10-minute rule for any pending restart (3.5), C4 |
| intent | minor | R3-4 The killed-runner proof does not say when it runs. `machine/lib/native/owners.js` `drain` | upheld | Whenever the runner is unreachable (3.5), case 15 |
| intent | minor | R3-5 The Restart lead card could stay open after a lead recovers without a press (3.4 against 3.5) | upheld | Closes with the episode too (3.4) |
| intent | minor | R3-6 Follow updates already have their own stopped-lead operation of the same name. `viewer/app/project-follow-delivery.js` | upheld | Renamed `releaseStoppedLead`; follow updates left alone (3.5) |
| intent | minor | R3-7 Pruning attempts can drop the newest paste record. `machine/lib/message-start.js` `latestPasteRecord` | upheld | No pruning; slower late retries (section 2) |
| intent | minor | R3-8 Section 6 says movement cancels a stop; 3.2 says it delays it | upheld | Corrected (section 6) |
| mechanics | blocking | R3-9 Pi lacks the connector hooks the watched path needs | upheld | With R3-2: Pi rule removed |
| mechanics | major | R3-10 Same as R3-7; a pruned id could also send keys again | upheld | With R3-7 |
| mechanics | major | R3-11 The killed-runner proof could confirm a stop while a takeover or child process still works in the checkout. `machine/lib/native/runner.js:117-124,372-399` | upheld | Every started process group must be gone (3.5), case 15 |
| mechanics | major | R3-12 Same as R3-1 | upheld | With R3-1 |
| mechanics | minor | R3-13 Blocker facts saved before the update can still be delivered. `viewer/app/project-follow.js:1589-1605` | upheld | Filtered, cursor advances (3.7), case 6 |
| mechanics | minor | R3-14 Antigravity limit through real intake | check-once-built | C3 |
| mechanics | minor | R3-15 Unconfirmed stop on both restart routes | check-once-built | C4 |

**Outcome:** unclean

### Round 4 — 2026-12-25

**Input:** `dc6f628f1db1724efd26e7fd5e0aa78e25aeac97`. **State:** triaged.

**Changed since Round 3** (`git diff ffdbe95e6dcf9ecf1d2058dd837ab42c0c26ea94 dc6f628f1db1724efd26e7fd5e0aa78e25aeac97 -- docs/plans/native-by-default/PLAN.md`):

- Section 2: no pruning of attempts, slower late retries; Pi/OpenRouter leads keep today's send path.
- 3.4: the card also closes when the episode ends.
- 3.5: one 10-minute rule for any pending restart; the killed-runner proof covers every process group and runs whenever the runner is unreachable; `releaseStoppedLead` moves unfinished turns too and leaves follow updates alone.
- 3.7: saved project-follow facts filtered. Section 6: movement delays a stop.
- Section 9: cases 1, 6, 12, 15. Check Once Built C3 to C5.

**Lanes:** intent, claude / opus; mechanics, gpt; cross-family: yes.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | R4-1 "Turn finished: settled" also covers failed, limited and cut-off turns, so an assistant or project lead can lose the message. `machine/lib/native/lead.js` `receipt()`, `viewer/app/threads.js` `restartContextState` | upheld | `_unfinished` is kept until a turn completes normally (3.5), case 12 |
| intent | major | R4-2 The killed-runner proof misses detached `wheelchair_shell` jobs, whose pids are never recorded. `machine/lib/native/shell.js` `create()` | upheld | Every detached group recorded and checked (3.5), case 15 |
| intent | minor | R4-3 A late replacement cannot be retired through `retiring` once its try has failed. `viewer/app/live-restart.js` `runRetireStep`, `viewer/app/succession.js` `gatedPending` | upheld | `_late_launch`, retired before the next launch (3.5), C4 |
| intent | minor | R4-4 Rare path: a very large handoff may start for up to 15 minutes, past the 10-minute limit. `viewer/app/succession.js` `initializationDeadline` | upheld | The route's own deadline applies if later (3.5) |
| mechanics | major | R4-5 The watchdog treats permission to retry as progress, so a Pi lead's stuck message never ages. `viewer/app/delivery-checks.js:129` | upheld | Clock runs from the first failed delivery (section 2), C5 |
| mechanics | major | R4-6 Same as R4-3; the next try must also wait for the late launch to be gone | upheld | With R4-3 |
| mechanics | major | R4-7 Same as R4-2 | upheld | With R4-2 |
| mechanics | major | R4-8 `thread.sent` leaves out private comparison results, so one could not be rebuilt. `viewer/app/lead-input.js:654` | upheld | The original entry is kept in `_unfinished` (3.5), case 12 |
| mechanics | minor | R4-9 Retired blockers already copied to a project lead's pending list are still sent. `viewer/app/project-follow.js:1316-1362` | upheld | Same filter (3.7), case 6 |

**Outcome:** unclean

### Round 5 — 2026-12-25

**Input:** `2a5778b0b4f8c9e7175a2036ac6164da6c57a064`. **State:** triaged.

**Changed since Round 4** (`git diff dc6f628f1db1724efd26e7fd5e0aa78e25aeac97 2a5778b0b4f8c9e7175a2036ac6164da6c57a064 -- docs/plans/native-by-default/PLAN.md`):

- Section 2: the watchdog clock for a Pi lead runs from the first failed delivery.
- 3.5: the 10-minute limit respects a longer startup deadline; `_late_launch`; every detached process group is recorded and checked; `_unfinished` decides what moves to a new lead.
- 3.7: updates already pending for a project lead are filtered.
- Section 5: two fields. Section 9: cases 6, 12, 15. C4 and C5. Decisions D27 and D28.

**Lanes:** intent, claude / opus; mechanics, gpt; cross-family: yes.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | R5-1 `_unfinished` never clears after a failed or limited turn whose work a later "Continue." finished, so an old message could be acted on again. 3.5 | upheld | Any later non-empty turn clears it (3.5), case 12 |
| intent | major | R5-2 An empty turn counts as completed, so its message is dropped before the restart it causes. `machine/lib/native/lead.js` `completion()` | upheld | Only a non-empty turn clears it (3.5), case 12 |
| intent | minor | R5-3 Rare path: a late replacement is retired only by the next try, which may be Collin's press | upheld | `retire` is sent as soon as the try fails (3.5) |
| mechanics | major | R5-4 A message accepted before the update has no `_unfinished` entry | upheld | Rebuilt once from `thread.sent` (3.5); the private case is an accepted risk |
| mechanics | major | R5-5 A child left behind by an exited shell command keeps its group alive with no start time to match, so the stop never confirms. `machine/lib/native/runner.js:118-125` | upheld | Matched by session id and start order (3.5), case 15 |
| mechanics | minor | R5-6 Same as R5-1 | upheld | With R5-1 |
| mechanics | minor | R5-7 A prepared project-lead update skips the filter. `viewer/app/project-follow-delivery.js:688-742` | upheld | Checked at sending (3.7), case 6 |
| mechanics | minor | R5-8 A receipt that already carries its completion | check-once-built | C6 |

**Outcome:** unclean

### Round 6 — 2026-12-25

**Input:** `d4f948337261948727607450cd22a7cae7c2b1a5`. **State:** triaged.

**Changed since Round 5** (`git diff 2a5778b0b4f8c9e7175a2036ac6164da6c57a064 d4f948337261948727607450cd22a7cae7c2b1a5 -- docs/plans/native-by-default/PLAN.md`):

- 3.5: when `_unfinished` clears and what happens to messages accepted before the update; a late launch is retired at once; how a surviving process group is recognised.
- 3.7: the project-lead filter is applied at sending.
- Section 5: `_unfinished` row. Section 9: cases 6, 12, 15. C6. One accepted risk.

**Lanes:** intent, claude / opus; mechanics, gpt; cross-family: yes.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | R6-1 A turn that ended on a refused tool is reported as completed, so it clears `_unfinished` before the restart the refusals cause. `machine/lib/native/protocol.js` `observe()` | upheld | Refused turns clear nothing (3.5), case 12 |
| intent | minor | R6-2 The session id test adds nothing and may not work on a Mac. `machine/lib/native/shell.js` `create()` | upheld | Clause removed (3.5) |
| intent | minor | R6-3 Rare path: the one-time rebuild does not skip restart context notes | upheld | Notes skipped (3.5) |
| mechanics | major | R6-4 An unrelated successful turn clears an unfinished request | upheld | The app's follow-up runs first (3.5), case 12 |
| mechanics | major | R6-5 A native turn limited before the update has no hold to rebuild from. `viewer/app/sessions.js:3980` | upheld | Filled from the last message sent (3.5) |
| mechanics | major | R6-6 A child started in the same clock tick is not recognised, so the stop never confirms | upheld | Same time counts (3.5) |
| mechanics | minor | R6-7 No task owns the project-lead check at sending | upheld | T3 |
| mechanics | minor | R6-8 `retire` after the second try, with no press | check-once-built | Added to C4 |

**Outcome:** unclean

### Round 7 — 2026-12-25

**Input:** `c85d6c5906c9afe624114825de3df93917d01a52`. **State:** triaged.

**Changed since Round 6** (`git diff d4f948337261948727607450cd22a7cae7c2b1a5 c85d6c5906c9afe624114825de3df93917d01a52 -- docs/plans/native-by-default/`):

- Automatic lead restarts are split off (D29): the ladder shows the Restart lead card instead, and a press uses today's restart routes unchanged. Gone from this plan: the retry count, `releaseStoppedLead`, `_unfinished`, `_late_launch`, the killed-runner proof, cases 12 and 15, C2, C4 and C6.
- Sections 1, 3.1, 3.2, 3.4, 3.5, 3.7, 3.8, 3.10, 4, 5, 7, 9, 10 follow from that. IDEA.md: the lead bullet, the usage-limit bullet and Not doing.
- 3.7: the project-lead filter at sending belongs to T3.

**Lanes:** intent, claude / opus; mechanics, gpt; cross-family: yes.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | R7-1 The Restart lead card stays up on a lead that has recovered and is working, and pressing it stops that work. 3.4 "Closes" against 3.1 `clear` | upheld | Closes when the stall clears or a restart succeeds (3.4), case 7 |
| intent | minor | R7-2 A lead that ended in a finished thread gives a card that cannot be dismissed. `viewer/app/sessions.js` `notifyEnded` | upheld | Dismiss allowed for an ended lead; answered ends never raise it (3.4) |
| intent | minor | R7-3 IDEA.md says every account move takes a press; terminal leads still switch by themselves | upheld | Reworded |
| intent | minor | R7-4 A double press on the card for an ended lead. `viewer/app/threads.js` `restartLead` | upheld | One saved attempt per card (3.4), case 7 |
| mechanics | major | R7-5 The named restart calls skip the hub's own checks and would wait on the lock the press holds. `viewer/app/hub.js:596,649` | upheld | The press uses the hub's entry points after the lock is released (3.4), case 7 |
| mechanics | major | R7-6 Same as R7-4; a second press could also hit the replacement | upheld | The card is bound to one lead (3.4), case 7 |
| mechanics | major | R7-7 A hung lead with an open step and a waiting message never gets the card. `viewer/app/delivery-checks.js:156` | upheld | The 2-hour rule ignores the queue (3.2, 3.4), case 7 |
| mechanics | major | R7-8 A start refused before a session exists is missed. `viewer/app/sessions.js:881,1141` | upheld | Reported on the thread (3.4), case 7 |
| mechanics | major | R7-9 Unclear whether today's automatic lead recovery stays | upheld | It stays and goes first (3.4), case 7 |
| mechanics | minor | R7-10 Card times differ between sections | upheld | One table (3.4) |
| mechanics | minor | R7-11 A native limit through real intake to the card | check-once-built | C7 |

**Outcome:** unclean

### Round 8 — 2026-12-25

**Input:** `2af1b59a0bc43cad450691c041eae29bc8bb31e5`. **State:** triaged.

**Changed since Round 7** (`git diff c85d6c5906c9afe624114825de3df93917d01a52 2af1b59a0bc43cad450691c041eae29bc8bb31e5 -- docs/plans/native-by-default/`):

- 3.4: when the card appears (one table), today's lead recovery stays and goes first, starts refused before a session exists, how the press works, when the card closes or can be dismissed.
- 3.1, 3.2, 4, 5, 10: matching wording, `thread._stall`, T3. Cases 7 and 12, C7. One IDEA.md sentence.

**Lanes:** intent, claude / opus; mechanics, gpt; cross-family: yes.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | R8-1 The press always fails for a live lead whose setup never finished: both hub entry points refuse it. Today `pressRecovery` handles it. `viewer/app/live-restart.js` `startOrReplay`, `viewer/app/succession.js` `pressRecovery` | upheld | Setup-gate route named (3.4), case 7 |
| intent | major | R8-2 A lead that resumes inside the same turn keeps its card until the turn ends, because `clear` does not count progress. 3.1 against 3.4 | upheld | New progress clears it (3.1), case 7 |
| intent | minor | R8-3 `clear` on an ended session would close a lead's card in the middle of its restart | upheld | Only for helpers (3.1) |
| intent | minor | R8-4 Rare path: a hub restart between saving the press and reserving the session leaves the button off | upheld | "Under way" read from the restart itself (3.4) |
| mechanics | blocking | R8-5 Same as R8-1 | upheld | With R8-1 |
| mechanics | major | R8-6 A card for a start refused before any lead exists would start a lead without the first message. `viewer/app/threads.js:40-56,120-161` | upheld | Rule removed; a first start keeps today's behaviour (3.4). Replaces the R7-8 fix |
| mechanics | major | R8-7 Same as R8-4 | upheld | With R8-4 |
| mechanics | minor | R8-8 Card times still differ between answers 1 and 4 and case 7 | upheld | Answer 4 is the only place (3.1, case 7) |
| mechanics | minor | R8-9 The lead recovers between the press and the restart | check-once-built | C8 |
| mechanics | minor | R8-10 The replacement waits for a slot | check-once-built | C9 |

**Outcome:** unclean

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1a | tricky. Own typed text is always sent, for helpers | `machine/lib/own-paste.js`, `message-start.js`, `connectors/message-start-evidence.js`, `connectors/codex/managed-turn.js`, tests (with `message-start-core.test.js` and `message-start-evidence.test.js`), composer readers of the other connectors | heavy (gpt-6.2-sol; rung: tier, xhigh attempt hit its fails-twice stop at 70424e13b) | wc-a720a0dfee42-worker-6 | machine half of cases 1-4, 11 | done |
| T1d | tricky. Two stale sending test files brought to the new rule; wait for a slow redraw after Enter | `machine/test/message-start-core.test.js`, `message-start-evidence.test.js`, `machine/lib/message-start.js`, the `createMessageStart({...})` call in `machine/service.js` | standard, effort xhigh (gpt-6.1-terra) | wc-a720a0dfee42-worker-10 | both files pass | done |
| T1c | tricky. `activity_at`, `progress_at`; Codex picker cancel | `machine/lib/activity.js`, `machine/lib/native/`, the typing batch in `machine/lib/terminal-typing.js`, roster and sampling parts of `machine/service.js`, `connectors/codex/machine.js`, tests | heavy (gpt-6.2-sol; rung: tier, xhigh attempt came back partial at 2f289be98) | wc-a720a0dfee42-worker-7 | machine half of cases 5, 12 | done |
| T1b | tricky. The same sending rule for terminal leads | `machine/lib/lead-input.js`, `lead-terminal.js`, tests | standard, effort xhigh (gpt-6.1-terra) | wc-a720a0dfee42-worker-9 | case 1, terminal lead | done |
| T2a | tricky. Core of the ladder in `quiet.js`: report, clear, evidence, stop, stall log, index | `viewer/app/{quiet,native-activity,thread-work}.js`, private-field lists, handoff export, tests | heavy (gpt-6.2-sol; rung: tier, xhigh attempt came back partial at 16cb273ed) | wc-a720a0dfee42-worker-11 | Spec 9 quiet line; hub half of case 5 | done |
| T2c | tricky. `clear` wired at the real events; hung turns reported; stuck planning helpers stopped | `viewer/app/quiet.js`, `cards.js` and event sites of `sessions.js` (`clear` only), `delivery-checks.js` (queue head), tests | standard, effort xhigh (gpt-6.1-terra) | wc-a720a0dfee42-worker-14 | case 12 | done |
| T2e | tricky. Queue and blocked-screen detectors report to the ladder and post no card | `viewer/app/delivery-checks.js`, `quiet.js`, the watchdog call in `sessions.js`, tests | standard, effort xhigh (gpt-6.1-terra) | wc-a720a0dfee42-worker-16 | cases 9, 12 | done |
| T2g | tricky. The other detectors (stopped without reporting, startup, ended, failed helper turn) report to the ladder | `viewer/app/quiet.js`, those parts of `sessions.js`, `helper-recovery.js` card list, tests | standard, effort xhigh (gpt-6.1-terra) | wc-a720a0dfee42-worker-17 | must-have 7 (helper side) | done |
| T2f | tricky. Open stuck-agent cards on old threads are resolved once and their agents reported | `viewer/app/quiet.js` first pass, tests | standard, effort xhigh (gpt-6.1-terra) | wc-a720a0dfee42-worker-28 | Spec 3.10 | done |
| T2d | tricky. Recovery chain and idle-lead reminder | `viewer/app/helper-recovery.js`, `quiet.js`, turn hooks in `sessions.js`, one call in `lead-input.js` `reconcileSessionReceipts`, `isPublicEntry` and `publicQueueEntry` for the reminder only, tests | standard, effort xhigh (gpt-6.1-terra) | wc-a720a0dfee42-worker-18 | cases 10, 13 | done |
| T2b | tricky. Hub retry timing for a sent message, buffered lead timing, reports instead of alerts; joined machine and hub tests (C1) | `viewer/app/message-start.js`, its callers in `sessions.js`, buffered retry in `viewer/app/lead-input.js`, tests | standard, effort xhigh (gpt-6.1-terra) | wc-a720a0dfee42-worker-19 | Spec 9 message-start line; cases 1, 2, 5; C1 | done |
| T2h | tricky. Joined machine and hub tests of the stall itself (no product code unless a test exposes a bug, fixed at the rule's owner) | `viewer/test/app-message-start-core.test.js` and the existing message-start and quiet tests | standard, effort xhigh (gpt-6.1-terra) | wc-a720a0dfee42-worker-22 | cases 1, 2, 5; C1 | done |
| T3a | tricky. Restart lead card, its times and its press (C5, C8, C9) | `quiet.js` lead step, `hub.press`, `threads.js` press and dismiss, first-start rule, exporting the existing `latestRootLead` from `live-restart.js`, an optional restart guard in `hub.js`, `live-restart.js`, `succession.js`, the card-closing loop in `archive-confirmed.js`, tests | heavy (gpt-6.2-sol; rung: tier, xhigh attempt stopped at 84e5038c6 with the card unbuilt) | wc-a720a0dfee42-worker-23 | Spec 9 restart line; case 7; C5, C8, C9 | done |
| T3c | tricky. A lead's failed or empty turn becomes a report | `turn-failed` and empty-turn blocks of `sessions.js`, tests | heavy, effort xhigh (gpt-6.2-sol) | wc-a720a0dfee42-worker-30 | case 7 | done |
| T3e | tricky. An unfinished start, a failed model recovery and a failed restart become reports | `quiet.js`, `succession.js` notice, `lead-recovery.js` card, restart failure branches, tests | heavy, effort xhigh (gpt-6.2-sol) | wc-a720a0dfee42-worker-31 | case 7 | done |
| T3b | tricky. Usage limits of native agents: held and resumed for helpers too, moved when another account has room (C3, C7) | limit and placement parts of `sessions.js`, `balancer.js`, `usage.js`, `quota-pending.js`, the private `_placement` field with its private-field lists and handoff export, tests | heavy (gpt-6.2-sol; rung: tier, xhigh attempt came back partial at bf47467c2) | wc-a720a0dfee42-worker-24 | case 8; C3, C7 | done |
| T3d | tricky. Old "agent is stuck" updates are not sent to a project lead | `project-follow-delivery.js`, the prepared-update branch of `deliverEnrolled` in `sessions.js`, tests | standard, effort xhigh (gpt-6.1-terra) | wc-a720a0dfee42-worker-25 | sending part of case 6 | done |
| T4a | tricky. Notices, project follow and problem report without stuck-agent alerts | `viewer/app/assistant-notices.js`, `project-follow.js`, `problem-report.js`, tests | standard, effort xhigh (gpt-6.1-terra) | wc-a720a0dfee42-worker-13 | Spec 9 last line; case 6 | done |
| T4 | Thread, Agents and popup pages; browser test | pages, `delivery-status.js`, `agents.js`, `app-needs.spec.js` | standard, effort xhigh (gpt-6.1-terra) | wc-a720a0dfee42-worker-27 | browser test | done |
| T4b | tricky. The page learns when a restart runs and when Dismiss is allowed; browser test through a successful restart | `chat.js`, `chat-cache.js`, `dismiss` in `threads.js`, one export in `quiet.js`, test machine, tests | heavy, effort xhigh (gpt-6.2-sol) | wc-a720a0dfee42-worker-32 | C9, browser test | done |
| T5a | Protocol text for stuck agents (Spec 3.3) | `protocol/app/*`, `protocol/AGENTS.md`, `viewer/test/protocol-rules.test.js` | standard (gpt-6.1-terra) | wc-a720a0dfee42-worker-8 | protocol-rules test | done |
| T5 | Guide, routers, API docs, `Source:` remap | `docs/guide/*`, `README.md`, routers, `viewer/app/API.md`, `machine/API.md` | standard, effort xhigh (gpt-6.1-terra) | wc-a720a0dfee42-worker-29 | remap script | done |
| R1 | A redraw must not close the report of a stuck lead (REMEDIATION-1) | one clear condition in `viewer/app/quiet.js`, `app-quiet.test.js`, `app-queue-watchdog.test.js` | standard (gpt-6.1-terra) | wc-a720a0dfee42-worker-33 | 2-hour rule through the queue check | done |

## Log

- Round 3 triaged unclean, the third since Collin's last decision. Pending: soft check-in `needs` card (keep reviewing or talk about it), round 3. Card `bf500247-a1da-7801-e34e-ca14f9ad0641`.
- Round 6 triaged unclean. Lead restart (3.5) drew upheld major findings in rounds 4, 5 and 6 and was the only part that drew any in round 6. Pending: split offer for that part, round 6. Card `f9e60cb8-2936-f1ce-82d8-3f4a9061eef1`.
- Stub handoff complete (split, approved on card f9e60cb8-2936-f1ce-82d8-3f4a9061eef1): "Restart a stuck lead automatically without losing messages", depends on parent, group Agents & workflow, summary exactly as saved on that card. No Deferred rows move. Stub card: `02266b0d-a992-87c4-0d24-f2e9b45e84b0`.
- Round 8 triaged unclean; all its findings are fixed and nothing blocking or major is open. The eight-round limit is reached. Candidate for capped review: the Spec at the commit that adds this line, with checks C1, C3, C5, C7, C8 and C9 carried into the build. Pending: Move to build question, card `0c77b1c0-d3ab-826a-1630-2ece1b0231bf`, candidate dc1f2090c.
- Ready check on hearth: preflight passed (Codex sign-in fresh), claude 2.1.358, codex 0.180.0, gh signed in, hub and machine service answering. Branch is 147 commits behind main, with small changes in shared files; the build merges main first.
- Approval candidate: the commit that adds this line. Its approval card id is recorded in IDEA.md.
- 2026-12-25: Merged origin/main (619a36312). Every function, card reason and test file the Spec names still exists; shared files changed only for the Godot connector.
- 2026-12-25: Choice: decomposition: the plan's T2 is split into T2a (ladder) and T2b (hub sending), T3 into T3a (lead card) and T3b (limits). They run in order: T1 beside T2a, then T2b, T3a, T3b, T4, T5.
- 2026-12-25: Choice: roster contract: `activity_at` and `progress_at` are epoch milliseconds on the machine clock, absent when observation does not work; message-start results carry `pasted`.
- 2026-12-25: Check Once Built owners: C1 T2b; C5, C8, C9 T3a; C3, C7 T3b. No scout tool exists in this session, so the sub-lead reads every worker diff.
- 2026-12-25: T2a attempt 1 came back blocked with no file changed (brief too large). Split into T2a (core), T2c (detectors) and T2d (recovery chain, idle lead); new attempt at effort xhigh. Order: T2a, T2c, T2d, T2b, T3a, T3b, T4, T5.
- 2026-12-25: T1 attempt 1 also came back with no file changed. Split into T1a (helpers' messages), T1b (terminal leads) and T1c (activity evidence, picker); new attempts at effort xhigh. T1a and T1c run together; `machine/service.js` belongs to T1c.
- 2026-12-25: Lead answer to T1c on telling composer redraws from agent output (Spec 3.2, C1; no Spec change): solved in `ActivityTracker`, no other connector changes. After Wheelchair's own paste or key press the next successful sample becomes the new screen baseline without advancing `activity_at`. Transcript growth and an active run always advance it, human typing still counts, a failed read restarts the window. A CLI that cannot support it omits the field, for that CLI only. To check at T1c's task review, including that real output between repeated Enter retries is not missed.
- 2026-12-25: T1a attempt 2 came back partial (70424e13b, not merged): ownership rule and box-first retry in place, 29 of 97 tests failing. I re-ran them: the fake terminals never clear the box on Enter, so the new after-Enter check reports the text as still there. Attempt 3 starts from those files on the Heavy tier with the remaining steps spelled out.
- 2026-12-25: Choice: T1a, chip text: every connector's composer reader returns the visible paste chip, so a chip-only box can be matched after the terminal was opened. Choice: T1a, reply size: verdict history is not redesigned; retry timing bounds it to about 60 attempts.
- 2026-12-25: Wiring `clear` at the real events (message started, turn completed, queue head moved, result posted, helper ended, newer progress), `cards.js` included, is T2c's, with a test through the real intake for each. T2a only exports and tests `clear`. It lands before T2b and T3.
- 2026-12-25: T1a reply and spool cost: attempts are never pruned (Spec 2.5). T1a measures the reply at 60 attempts; if it is large, replies are trimmed and saved attempts stay whole.
- 2026-12-25: Lead decision for T2a: the automatic stop reads the typing lease and activity fresh under the thread lock, then sends the existing DELETE at once. An unreadable lease means no stop. No new machine-side conditional stop. The remaining instant is in Accepted Risks and goes into the verifier briefs.
- 2026-12-26: T1a boundary widened to `machine/test/message-start-core.test.js` and `message-start-evidence.test.js`, only for assertions that contradict the ownership rule or the 60 s evidence window (Spec 2, items 1 and 7). No other task edits them. Each changed assertion is checked at task review.
- 2026-12-26: T1c attempt 2 came back partial (2f289be98, not merged; I re-ran its three test files: 141 of 141 pass). Picker cancel and terminal `progress_at` are done; terminal `activity_at`, sampling during a submission, and native times are missing. Attempt 3 on Heavy restores that work and adds the rest.
- 2026-12-26: Choice: T1c, own redraws: compare the screen just before our own key press, then take a new baseline once the redraw settles, so retries neither refresh `activity_at` nor hide real output. Choice: T1c, native time: kept in runner memory (the runner outlives the service); acknowledgements and echoes of our own message do not count; before the first provider frame it is the runner's start time.
- 2026-12-26: Choice: T5 is split. The protocol text (T5a) runs now, beside T1a, T1c and T2a: the Spec gives its wording and no other task owns those files. The guide, routers and API docs stay last as T5.
- 2026-12-26: T1a accepted (band: self): I read the whole diff and re-ran its five test files: 0 failures in them. 13 tests in `message-start-core` and `message-start-evidence` still assert the old rule (my wider boundary reached the worker too late), so they go to a new task T1d, beside T1b. 60 attempts give a 21.7 KB reply: no trimming needed.
- 2026-12-26: Choice: T1a, chip text: kept in its own field `paste_text`, apart from `draft_text`. Choice: T1a, after someone opened the terminal, whole drafts must match apart from whitespace; a chip must match exactly. Choice: T1a, the pane and typing stamp are saved before the paste call, so a crash keeps custody. Choice: T1a, a provider-queued message stays held even if the box looks like our draft. Choice: T1a, an unclear box may later become `unverified` once seen empty.
- 2026-12-26: For T2b: `pasted` is per attempt. A later Enter-only attempt refused with `pasted: false` does not mean nothing was sent, so the hub must requeue only when no attempt in the chain pasted.
- 2026-12-26: Lead allowed T1d one edit in `machine/service.js`, only inside the `createMessageStart({...})` call: a short Enter-clear limit from `this.options` for the route fixtures. The default stays in `message-start.js`; no environment variable. T1c edits other parts of that file, so I check this call after both merges.
- 2026-12-26: T5a accepted (band: scout, read by me because no scout can run here): wording matches Spec 3.3; protocol-rules re-run, 97 of 97 pass. Its report lists the guide and API lines T5 must update.
- 2026-12-26: Choice: T5a, `cards.md`: names the three app cards and leaves how they close to `cards-lead.md`. Choice: T5a, routing list: "is stuck" replaces the turn-failure notice; the session-ended notice stays. Choice: T5a, test: scans every file in `protocol/app` for the retired card name. Choice: T5a, checks: ran only the viewer Node and machine suites of those the picker chose.
- 2026-12-26: Lead allowed T1c one edit in `machine/lib/terminal-typing.js`: the browser typing batch is marked as a person's, with a test through the typing route, so typing in a helper's terminal counts as activity. T1c also checks whether automatic sends near `service.js:691` are marked as a person's. If that fix belongs in `lead-terminal.js` or `lead-input.js`, T1c reports it and I route it to T1b's files after T1b lands.
- 2026-12-26: T2a attempt 2 came back partial (16cb273ed, not merged). Reporting, notices, evidence cache, index and privacy are sound; the automatic stop is missing because the worker wanted a machine-side condition the lead had already ruled out. Attempt 3 on Heavy restores that work and adds the stop with the lead's decision written out.
- 2026-12-26: Choice: T2a, reminders: the 30 minute reminder says Wheelchair cannot tell whether the helper is working and will not stop it, because the first notice's "in 5 minutes" would be false there. Choice: T2a, reasons: a progress report never replaces another open reason. Choice: T2a, stop order: hub-only gates first, then a fresh roster read, then the pane read with the typing lease last, then the stop. Choice: T2a, foreign draft: the last 60 screen lines from that pane read are kept in private recovery only.
- 2026-12-26: T1c reviewed (band: self) and merged at 52979c41b: I read the whole diff and re-ran its three test files, 155 of 155 pass. The row stays open until the allowed typing edit in `terminal-typing.js` lands. The wrapper near `service.js:691` marks lead terminal keys as a person's; the only key it sends is the one in `handleKeyLocked`, so no automatic send is mislabelled there.
- 2026-12-26: Choice: T1c, redraws: the screen is taken as the new baseline 200 ms after our own key press. Choice: T1c, sampling: evidence is read without locks on the existing 2 second pass; only idle verdicts take locks. Choice: T1c, finding a transcript works on a copy of the session record, so sampling never changes it. Choice: T1c, native: each connector says which frames are only echoes or receipts. Choice: T1c, an unreadable known transcript removes `activity_at` until a full new window.
- 2026-12-26: T1b accepted (band: self): 62 of 62 of its lead and own-paste tests and `service.test.js` (172 of 172) pass on my re-run. T1c accepted (band: self): the typing edit is one line, with a test through the typing route. T1d accepted (band: self): the 13 old tests now use truly foreign text and keep every "no keys" and "never pasted again" check; the one call in `service.js` is intact after both merges and the default stays in `message-start.js`.
- 2026-12-26: Whole machine suite on the merged tree: 2 files failed. `screen.test.js` passed alone (47 pass, 1 skipped; load). `lead-send-now-evidence.test.js` still expected changed text to be refused with no sign of typing; I made its fixture move the terminal's activity clock as real typing does, and it now refuses for that reason (`foreign_text_before_enter`, a name the hub does not read).
- 2026-12-26: Choice: T1b, a boundary saved earlier is kept when a new read fails. Choice: T1b, fresh sends keep their old final check; only retries use the new decision there. Choice: T1b, with no evidence the message stays pending after Enter, never claimed as accepted. Choice: T1d, the screen is checked every 150 ms for up to 1 second after Enter. Choice: T1d, a retry with its own proof of a start counts as started, while the first attempt stays blocked.
- 2026-12-26: T2a accepted (band: self): I read the whole diff and re-ran its four test files, 165 of 165 pass. The stop reads the roster, then the pane with the typing lease, then sends the stop, proven by call order. One gap goes to T2c: a stuck planning helper is never stopped.
- 2026-12-26: Choice: T2c is split. T2c wires `clear`, reports hung turns and covers planning helpers; T2e moves the detectors and retires the cards. T2c starts at effort xhigh because every attempt of this size at the default effort came back partial.
- 2026-12-26: Choice: T2a, an unknown kind of running native work holds the stop. Choice: T2a, a refused stop is retried at most once a minute. Choice: T2a, reminders are logged as `reminded`. Choice: T2a, the copied draft stays private and is dropped again if the stop is refused. Choice: T2a, the whole recovery record is now hidden from browser data, not only the new field.
- 2026-12-26: Choice: T4 is split. The notices, project follow and problem report (T4a) run beside T2c, because they share no file with it. The pages and the browser test stay after T3. The list of retired card reasons now has one home, `viewer/app/stall-reasons.js`, which I moved out of `quiet.js`.
- 2026-12-26: Correction: the T4a row was first written into the Spec's own task table by mistake. The Spec text is restored exactly as approved, and the row now sits in Implementation Tasks.
- 2026-12-26: Checked the failures T1d's report calls unrelated. Outside the worker's sandbox, `machine/test/service.test.js` passes 172 of 172 on T1d's commit (07b722743), on the merge base with main (619a36312) and on the merged branch (77c997440), so none of its 22 failures is ours or an existing one on main. The other five files, each run alone on the same three commits, also pass: `screen` 47 with 1 skipped of 48, `try` 36, `folder-tools-launch` 60, `service-live-restart` 45, `switch-http` 15. The failures appeared only in the worker's own session, which points to its sandbox; the exact cause there was not traced.
- 2026-12-26: The project-follow check at sending (T3b) calls `mayReportFact` from T4a and keeps no second list. T3b tests saved pending and prepared updates, dropping without holding up later ones, and both texts of the Restart lead card. T3a never stores that card with `blocker_type` `usage_limit` or `failed_start`. Choice: a saved update that cannot be judged, because it lacks the fields and its journal fact is gone, is sent.
- 2026-12-26: T4a accepted (band: self): I read the whole diff and re-ran its four test files, 165 of 165 pass. Merged as d6617e030.
- 2026-12-26: Choice: T4a, first start: the first lead of a thread that is neither a saved idea nor an import, with no user message queued or sent, keeps today's failure notices. Choice: T4a, old follow facts without a reason are judged by their source card. Choice: T4a, the problem report prints the last 50 stall entries, session names only when the thread has them, and unlisted words as `unknown`.
- 2026-12-26: Added T4a's last test by hand: the worker was still writing it when it was stopped. It covers answered and withdrawn retired cards, and an update whose source card is gone (sent).
- 2026-12-26: Decided by the lead for T2c: an accepted result card clears the stall for that session name without checking the launch. No change in `machine/service.js` or `routes.js`; T2c tests that a real stall is reported again at the next check.
- 2026-12-26: Decided by the lead for the idle path (T2c, and binding for T2e and T2b): a turn end made up from a quiet screen (`end_reason` `idle`) does not clear a stall for a message that never started or for a stuck queue head. It may clear a hung-turn stall. Real turn ends clear as before. Reason: a helper with our text still in its box could otherwise keep resetting its 5 minutes and never be replaced.
- 2026-12-26: Decided by the lead for every task that clears a stall (T2c, T2e, T2b, T3a): an event with a different `session_instance` or `pane_generation` never clears. An event that lacks one still clears if the hub accepts it as a valid current event. Exact matching stays only where the hub saved the launch it is waiting on. Reason: spooled hooks and managed turns normally omit `session_instance`, so requiring it could keep a healthy helper's stall and stop it.
- 2026-12-26: T2c came back partial from worker-12 (b56c5c982): delivery, confirmed exit, hung turns and planning helpers are done; result cards and turn ends waited on the launch question the lead has settled. A fresh worker restores its files and finishes, at the same tier and effort, because the gap was an open decision and not a wrong result.
- 2026-12-26: Choice: T2c, a queue head counts as moved only when it left the queue. Putting another message in front of it, or reordering, clears nothing, because the stuck message still waits and the agent has not moved.
- 2026-12-26: T2e must test, through the real queue check, that a stall cleared by an accepted result is reported again with a fresh 5 minutes while the queue head is still stuck. The accepted risk about late results relies on it; T2c can only test the ladder side.
- 2026-12-26: Three messages from the lead never reached worker-12. Worker-14's brief covers them, except that a replayed result card clears nothing and that a made-up idle end passes on the launch identity when it has one. Both are now required in T2e.
- 2026-12-26: T2c accepted (band: self) after I finished two small points on worker-14's bbf8c6bc7 in 8348afc3b. A stall now remembers its stuck message, so only that one being taken back or dropped clears it. The idle test never ended a turn, because its setup held the event; it now proves both directions. I broke each clear once and the tests caught it. 146 of 146 tests pass in its five files, and 88 of the 90 files the picker selected.
- 2026-12-26: The other two files, `app-hub-delivery` and `app-switch`, still expected the stuck-agent and usage-limit notices that T4a removed (Spec 3.7). T4a's review missed them. Updated; one test that only counted repeated limit notices is removed.
- 2026-12-26: Choice: T2c, a stalled planning helper's starter is told once its retirement is confirmed, and not when a result had been accepted. Choice: T2c, an open turn counts as hung after the existing 30-minute reminder interval. Choice: T2c, the test of a stall reported again after a result covers only the ladder; T2e covers the queue check.
- 2026-12-26: Choice: T2e is split. T2e moves the detectors to the ladder; T2f retires the cards still open on old threads. Earlier tasks of the combined size came back partial.
- 2026-12-26: The lead waived the break-the-code proof for T2e's replay test (H2) and for all later briefs: a test through the real route plus the sub-lead's own reading is enough, and a scratch setup that fails is not a failed gate. At T2e's review the sub-lead confirms by reading that H2 would fail without the replay guard, and that the deadlock seen came only from the changed scratch copy.
- 2026-12-26: worker-15 finished two small parts of T2e (idle ends pass on the launch identity; a replayed result clears nothing), merged as ae7fc7ae5, and stopped on the break-the-code rule before the main part. By reading: the hub refuses a repeated delivery id in `cards.js` before the code that clears stalls, so that test would fail without the guard, and nothing in the branch saves inside the card transaction.
- 2026-12-26: Choice: the rest of T2e is split again. T2e covers the queue and blocked-screen detectors, T2g the others.
- 2026-12-26: Choice: T2e, a general stall reason (`queue`, `progress`) never replaces a specific one, because the reason decides the wording and whether a draft is copied. Choice: T2e, a busy helper with waiting messages gets no stall; its starter and lead are told every 30 minutes, and only the progress rule can lead to a stop.
- 2026-12-26: Checked: the popup rule of Spec 3.6 (Escape on an exact Codex model picker, never while someone types) is already built by T1c.
- 2026-12-26: The lead allowed T2e two edits in `sessions.js`: `blockedInitial` passes `hub` to `blocked()`, whose report stays synchronous inside the message-start transaction; and `finishManagedStop` may be exported unchanged, called only on the roster's confirmation that the session is not running, with its proof, on a fresh thread under the lock. If the existing path covers the case, nothing is exported. At review: an unreachable machine or a missing roster row never ends a helper, and the starter is told once.
- 2026-12-26: T2e accepted (band: self): worker-16's work (2830b7238) merged after I read the whole diff; I finished the blocked-screen part and the missing tests. 2036 picked viewer tests: 2032 passed. One failure was a port already in use and one a write by the 100 ms test timer landing between two file reads; both files passed three times alone. The other two came from a test seeding state by one direct save while the server saved the same file; the seed now repeats until it sticks, 14 of 14 runs pass, and the seven touched files pass 217 of 217.
- 2026-12-26: Choice: T2e, blocked screen: `blocked()` only records the hold, and the next queue check (within seconds) reports it. `blockedInitial` therefore needs no hub and nothing asynchronous happens inside the message-start transaction, so the lead's first allowed edit was not used. Choice: T2e, ended helper: `pollDead` already ends a helper on its exact stopped roster row, so nothing is exported and only a test was added: an unreachable machine, a missing row or another launch never ends it, and its starter is told once. Choice: T2e, busy clock: activity moves the clock without saving the thread. Choice: T2e, stall log: the causes the code writes are now printed by name.
- 2026-12-26: Order changed: T2f (old open cards) now runs after T3a, when nothing creates those cards any more, so its first pass needs no exceptions for cards of current flows. Order: T2g, T2d, T2b, T3a, T2f, T3b, T4, T5.
- 2026-12-26: T2g accepted (band: self): worker-17 left sound but uncommitted code and stopped at 20 older tests that assert the removed cards. I read the diff, took the code over, updated those tests and added the missing ones. 2474 picked viewer tests: 2470 passed; the four failures (three from the changed failed-turn notice, one a wait for a delivery) are fixed or pass on rerun: 269 of 269 in their files, app-quiet included. Later briefs now say that updating such tests is part of the task.
- 2026-12-26: Choice: T2g, startup: the stall clears on the pass that finds the startup hold gone, so every way of removing the hold counts. Choice: T2g, failed turn: the stuck notice quotes the error. Choice: T2g, silent agent: one function, `revive`, starts it again after its starter's message or a new helper.
- 2026-12-26: T2b runs beside T2d: their files are disjoint except separate parts of `sessions.js`, and T2b leaves T2d's two test files alone.
- 2026-12-26: T3a split: T3a builds the card and its press, T3c turns the lead's other cards into reports. Order: T3a, T3c, T2f, T3b, T4, T5.
- 2026-12-26: T2b review rule from the lead: every changed assertion names the Spec rule that replaces it (no card, or the new retry timing); protections against a double send, typing over someone and a lost message stay as strict; a failure that fits no new rule is a code bug. The old alert-hold assertion in `app-queue-watchdog.test.js` stays with the sub-lead, who changes it when T2b merges, because T2d's worker has that file.
- 2026-12-26: The lead widened T2d by one call in `lead-input.js`: `reconcileSessionReceipts` calls the same turn-start function in `quiet.js` at the top of its accepted branch, before `applyCompletion`. Without it a reminder settled there counts as an ordinary turn and the lead is reminded every 3 minutes. Review looks for four tests (completion attached, accepted while the turn runs, a user message re-arms, settled by both paths) and re-checks the call after T2b merges.
- 2026-12-26: The lead widened T2d again: `isPublicEntry` and `publicQueueEntry` in `sessions.js` hide only the idle reminder (`_idle_lead_reminder`) and strip its marker. They must not hide every `private` entry, because other waiting messages use that flag. T4 needs no filter of its own.
- 2026-12-26: T2h added at the lead's request: tests T2b left open and the plan requires (unknown footer and `…` through machine and hub, a real typing lease, a reload in the middle of the retry schedule, C1 with the real ActivityTracker, an idle native helper stopped from the real roster). Validation cases 1, 2, 5 and C1 stay open until it is done; it lands before verification.
- 2026-12-26: T2d accepted (band: self, no scout tool in this session). The worker's result named two gaps; I took over its unfinished edits after stopping it, fixed the older send path (Pi leads would have been reminded every three minutes) and finished the hiding of the reminder. 135 tests in the three touched files pass. The added call in `lead-input.js` is checked again after T2b merges.
- 2026-12-26: Choice: T2d, recovery: the live lead stays the recovery owner after ignoring both notices, so it can still read and settle; its reminder repeats the replacement instruction. Choice: T2d, idle check: an unknown plan status counts as nothing unfinished unless a progress card is open; a usage limit on any live agent holds the check; a due check stays while something holds it and is dropped when nothing is unfinished.
- 2026-12-26: T2b code merged and reviewed (band: self) up to 59ed56703/abc45af9a; its worker is still adding joined tests, so the row stays open. I went through every changed assertion: each is "no card" or the new retry timing; the double-send, foreign-text and lost-message protections are as strict or stricter. Fixed at review: one unreadable screen or an uncertain Enter still ended the retries for good; a paste that never landed was never pasted again; an unstarted message retried every tick; a retry was checked against the old terminal; Send now waited for the schedule; a working or typing lead was reported for a buffered draft. 81 picked viewer files pass.
- 2026-12-26: Choice (sub-lead): T2b, retries: every refusal can be retried except another text in the box, a replaced terminal or session, and a message the provider has queued. After a paste, `unavailable` is asked again each tick and also retried Enter-only on the schedule, because the text can still be in the box after an uncertain Enter. The one re-paste is allowed after `unstarted` or `budget_exhausted`: both mean an empty box and a complete scan without a start.
- 2026-12-26: The call in `lead-input.js` `reconcileSessionReceipts` was checked after both merges: it is the first line of the accepted branch, before the completion is applied.
- 2026-12-26: T3b started beside T3a: their files do not overlap. Its test F6 (the real Restart lead card reaches the project lead) moves to after both merge.
- 2026-12-26: T2b accepted (band: self). Browser specs 4 of 4 and machine files 4 of 4 from the picker pass too. Its report names two missing tests (12 and 13: C1 with the real activity tracker, and the idle native helper), which T2h owns, with the joined halves of cases 2 and 3.
- 2026-12-26: Choice: T2b, delivery wording: `not_sent` while our text is still in the box, otherwise "may have been received" once anything was pasted. Choice: T2b, late proof of a paste takes the re-paste right only from a retry that has not left yet. Choice: T2b, buffered retry times are saved with the existing receipt.
- 2026-12-26: T3a attempt 1 came back with only the first-start rule extracted (84e5038c6, merged) and no blocker named. Attempt 2 goes one tier up on a rewritten brief.
- 2026-12-26: Choice: T3a, the shared first-start rule is `firstStart` in `assistant-notices.js`.
- 2026-12-26: Lead allowed T3a one edit in `live-restart.js`: export the existing `latestRootLead`, nothing else. `quiet.js` requires it lazily and uses it for the card and the press. To check at review: a thread without `active_lead` whose last lead ended; an older ended lead beside a newer live one; a failed replacement is never chosen; a press after the lead changed starts nothing.
- 2026-12-26: Lead allowed T3a an optional guard at restart admission (C8), passed only by the Restart lead press. The rule stays in `quiet.js`: same lead, same open stall, same saved attempt. It runs in `withRestartAdmission` before a pending succession is cancelled, and again just before the restart is saved or started; replaying an existing attempt comes first. A "no" stops, starts and cancels nothing. To check at review: every other restart caller passes no guard and behaves as before, and the C8 test really holds admission while the waiting message starts.
- 2026-12-26: Lead allowed T3b a private `_placement` field: a new session saves its original placement request (provider, not_provider, quota_pool, cli, tier, effort, role, comparison arm), used only to ask whether another account has room at a native limit. Older sessions fall back to their saved provider, pool and comparison binding. If the question cannot be answered, the agent waits and is never stopped on a guess. To check at review: asking reserves and starts nothing; first placement is unchanged; the field is absent from public session data and handoff exports; a verifier that had to avoid a provider is not stopped when only that provider has room.
- 2026-12-26: Lead allowed T3b one edit in the send path for prepared follow updates in `sessions.js`: one known not to have been sent (a typing refusal) is checked, and dropped if its reason is retired; one already typed and waiting for Enter is neither checked nor dropped. The rule stays in `project-follow-delivery.js` and `reserveForDelivery` uses it too. The remaining case is in Accepted Risks. To check at review: a dropped update does not come back after a reload, the next one still goes out, scheduled runs are never dropped.
- 2026-12-26: T3b attempt 1 came back partial (63e4e0c4f, 42ec15dbd, bf47467c2, merged): lead limits get an end time and resume, saved follow facts are checked. Its two failing native pilot tests pass without T3b and fail only with it: the limit is now recorded for the account, so the second thread that test starts on the same account rightly waits. The test now lets the limit end first; 33 of 33 pass. The rest is split: T3b (room on another account, helpers) one tier up, and T3d (the follow check at sending). Both briefs carry the lead's answers in full.
- 2026-12-26: Choice: T3b, limits: a non-Gemini Antigravity pool never uses the Gemini reading as its reset; it gets the one-hour fallback. Choice: T3b, prepared updates with several facts are dropped only when every fact is retired.
- 2026-12-26: Lead allowed T3a to close an open Restart lead card when the thread is archived (Spec 3.10): in the card-closing loop of `archive-confirmed.js`, and in the older archive route in `threads.js` if that one does not close it. The "is this a Restart lead card" test is exported from `quiet.js`. To check at review: closed in the same save as the archive; a press waiting at admission while Archive goes through starts nothing; restoring a thread does not reopen the old card.
- 2026-12-26: T3a accepted (band: self): merged at 6ff55bf08, then I made the three approved edits (e9bcec393). 640 of 640 tests pass in its suites plus archive and problem report. The placement isolation in `app-live-restart.test.js` only moves cases into subtests; no assertion changed. Fixed at merge: a queue stall with no named case, or an unknown reason, never reached its card.
- 2026-12-26: Choice: T3a, `quiet.js`: older thread-level Sessions ended cards are matched to a lead's exit by title and time. Choice: T3a, card: a failed replacement that becomes the current lead takes over the same card. Choice: T3a, press: it returns `open`, `running` or `closed`. Choice: T3a, guard: a press found no longer needed is dropped silently, not shown as a failed restart; a stall reason with no time of its own uses the five-minute idle wait.
- 2026-12-26: T2h accepted (band: self): cases 1, 2, 5 and C1 run through the real machine service, tracker, native runner and hub with only tmux and the provider scripted. It exposed one bug, fixed at its owner: `machine/lib/own-paste.js` now reports visibly different text after typing as foreign text, so the stall is reported as a draft; Enter is still refused after any typing.
- 2026-12-26: Choice: T2h, native: the five-minute window is measured from the three-minute idle report. Choice: T2h, `own-paste.js`: empty or unreadable text after typing keeps the `typed` refusal.
- 2026-12-26: T3d accepted (band: self): one decision function in `project-follow-delivery.js` is used by both send paths; 224 of 224 follow, schedule and delivery tests pass on the merged tree. Choice: T3d: the drop returns to the existing follow scheduler for the next update instead of sending it in the same call. Choice: T3d: a saved reservation counts as possibly sent, so it is never dropped.
- 2026-12-26: Found at merge, for T3c: when a thread has no saved `active_lead` and a project lead's own automatic restart fails, the failed new lead is the latest lead and carries no stall, so no Restart lead card appears. The test "Restart lead 4" hid this by writing `active_lead` by hand; it must pass without that write.
- 2026-12-26: T3b accepted (band: self): native usage limits hold, resume once at the reset (lead and helper, also after a hub restart and also when a helper was reported but could not be stopped), or move to an account with room. I added: room is asked once a minute instead of on every five-second pass; C7, the real press moves the lead to the free account with its waiting message; F6, a real Restart lead card reaches the project lead for an ordinary stall and for a usage limit. The stale `limit` row in `app-restart-routing.test.js` is removed; the native pilot test covers it for a helper.
- 2026-12-26: Choice: T3b, placement: an old session with no saved request stays within its saved provider. Choice: T3b, `usage.js`: the room question runs on a private copy of the usage file and refuses to write. Choice: T3b, `sessions.js`: a comparison sub-lead's replacement is judged with the original marked stopped. Choice: T3b, `launch-admission.js`: the list of request fields kept for placement lives beside the existing request list.
- 2026-12-26: T2f accepted (band: self): open cards with a retired reason are closed on the first pass and an agent still held starts a fresh stall. Choice: T2f, `quiet.js`: a retracted or replaced card counts as closed; the clean-up runs before helper recovery so the note is always "Handled by Wheelchair".
- 2026-12-26: T3c attempt 1 (worker-26, standard, xhigh) ended with no change: it could not finish the six parts together. Split into T3c (failed and empty turns) and T3e (failed starts and model recovery) with exact places in each brief. Escalated to heavy because effort was already at xhigh.
- 2026-12-26: T4 boundary widened by the lead: `threads.js` `dismiss` (its dismissable rule moves into one function in `quiet.js`, used by the page data too; behaviour and error text unchanged) and `chat-cache.js` (`restartInProgress` as one more dynamic value, like `runningHandoffOp`). Check at review: body and cache proof use the same sampled value, an unchanged thread still gets a 304, the button comes back after a failed start (C9), and the `dismiss()` and `quiet.js` merge with T3b, T3d and T3e.
- 2026-12-26: From the lead, for T5 after T4 merges and before verification (repeat if a verification fix moves the lines): (1) compare the guide's queue note and Restart lead passages and the API.md fields with the merged pages (button and card wording, when Dismiss shows, what a waiting message says, field names); reviewed code wins unless it breaks the Spec. (2) Re-run the `Source:` remapper on the final merged code with `--hand-base` set to the T5 report commit, then open the citations for the changed pages. (3) Search guide and protocol text for the removed cards (message did not start, quiet agent, sessions ended, lead paused at a usage limit) and for any advice to press Enter in a terminal.
- 2026-12-26: Spec 2, machine item 3: after a paste, not_ready becomes paste_pending; more specific reasons are kept and are retried by the hub. (Lead's reading; goes into every verifier brief. The draft reasons, pane_changed and session_changed are the exceptions in `viewer/app/message-start.js`. At T5 review: API.md must say that `pasted` tells whether we typed the message and `reason` says why it is waiting.)
- 2026-12-26: The two failures T5 saw came in with the T3b merge and were already repaired in a92d26b05, after T5's branch point: the schedule test ran the hub on a clock behind its own events, and the build-limit test sent a limit for a turn the agent did not hold (a real one is refused as `stale native usage turn`). Both files pass alone on the tip and on 619a36312. The lead's question about a limit already over at arrival found a real gap, fixed here: the native path compared the reset with the arrival time, so a late event was held another hour; it now compares with the time the limit was hit. An unknown reset still waits 1 hour.
- 2026-12-26: Lead's decision for T3e: a restart of a lead still in setup that fails before the new lead is admitted, with no Restart lead card open, is reported by the quiet pass, not by `succession.js`. `recoveringSetupLead` in `quiet.js` also accepts a lead that is not live when its gate is `recovering`, no restart is under way and no other lead is live, so the saved state triggers one `startup` report from any failure exit and survives a hub restart. Check at review: exactly one card when the hub reloads right after the failure; none while the replacement is still being retired; none for a first start or an archived or frozen thread; an open card moves to the replacement instead of doubling. Also check (mine): dismissing that card must not bring it back on the next pass, since the saved state is still there.
- 2026-12-26: T3c accepted (band: self): a lead's first failed turn gets one carry-on, the second a report; a second empty turn reports instead of posting its own card. 516 of 516 in nine files after the merge. Changed by me at merge: a project update that ends without text counts as a working turn, so it clears a failure.
- 2026-12-26: Choice: T3c, `sessions.js`: an open `turn_failed` stall and its card stay through further empty turns. Choice: T3c, `sessions.js`: the empty-turn mark stays set until new input, an interruption or a reply. Choice: T3c, `sessions.js`: a restricted project update that was refused is reported at once, with no carry-on, because it cannot continue in an ordinary turn. Choice: T3c, tests: `app-restart-queue.test.js` seeds the old card that an older hub would have saved.
- 2026-12-26: T3e accepted (band: self): a lead that cannot finish starting, cannot get its model back, or whose restart fails is reported and gets the Restart lead card. After the merge: 747 of 747 in fourteen files; `app-live-restart.test.js` 124 of 124 alone and in 12 copies at once. The lead's four checks on a failed setup restart each have a route test, except none for a first start or a frozen thread, which are read from the shared predicate. The comparison checkpoint was refused because the worker sent two results; it has no screenshots.
- 2026-12-26: Correction to my dismiss check above: it cannot happen. The exit of a lead whose setup failed keeps the `startup` stall (`recordPromotedExit`), and only an `ended` stall can be dismissed.
- 2026-12-26: Choice: T3e, `succession.js`: a gated restart still marked as initializing is what tells the queue poll there is something to save. Choice: T3e, `quiet.js`: the card for an unfinished start shows even during a usage limit; an open gate clears it. Choice: T3e, `quiet.js`: a new model-recovery attempt closes the card and a later failure opens it again. Choice: T3e, `quiet.js`: a card opened after a failed setup restart shows that restart's error. Choice: T3e, `project-lead.js`: ordinary waiting starts report through the same callback as project ones. Choice: T3e, `live-restart.js`: a retirement is settled under the coordinated thread lock and the Archive gate after its receipt.
- 2026-12-26: T5 accepted (band: self): guide, routers, API docs and protocol recovery facts match the Spec; retry times checked against `message-start.js`; protocol-rules 97 of 97. Report commit for `--hand-base`: a5662d39f. Still due after T4: the lead's three guide checks, the documentation notes at the end of the T3c and T3e reports, `lead_start_error` in `viewer/app/API.md` against what the page is sent, and one sentence in `machine/API.md` saying that `reason` is why the message waits.
- 2026-12-26: Choice: T5, `remap-sources.py`: matches unchanged paragraphs by the prose before them and leaves rewritten ones for hand review; `--hand-base` keeps hand-checked references. Choice: T5, `docs/guide/threads.md`: the missed-message heading stays so existing links work.
- 2026-12-26: T4 accepted in part (band: self): the card's button on the thread page and popup, the stopped panel using the open card, the queue note without "delayed", and the saved attempt kept off the page. The rest (what the page is told, the cache, the full browser test) became T4b with the lead's permissions in its brief. Heavy, because the first attempt at xhigh stopped short.
- 2026-12-26: Choice: T4, `chat.js`: the saved attempt is removed from both the card and its pinned copy. Choice: T4, `app-needs.spec.js`: the running state is held by a delayed machine reply, not by a fixed wait.
- 2026-12-26 — Machine and helper suites on the merged tree: 97 machine files passed, two failed under load. `idle-backstop.test.js` test 34 was ours: its fake `tmux` exited without reading the buffer, so the write could fail with a broken pipe; the fake now reads it (24 of 24 copies at once pass, 8 of 14 failed before). `lead-delivery-integration.test.js` test 9 is not ours: file and delivery code are unchanged here, and it fails with the same error at line 916 on 619a36312 (2 of 72 copies under load, one at that line).
- 2026-12-26 — T4b accepted (band: self): the card says whether a restart is running and whether it can be dismissed, from one rule in `quiet.js`; the chat cache notices a restart that starts or ends without a save. Merged tree: 400 of 400 in the three Node files, 246 of 246 in the three browser files. The ten files that failed in its long picker run ran while my load test was running; each passed alone.
- 2026-12-26 — Choice: T4b, `quiet.js`: the dismissal rule returns the lead, so dismissing clears that stall without a second lookup. Choice: T4b, `chat-cache.js`: a restart that changes while a reply is built sends that reply once and does not cache it. Choice: T4b, `chat.js`: one restart reading per reply, used for the card and its pinned copy. Choice: T4b, `app-machine.js`: the live-restart replies are off unless a test turns them on. Choice: T4b, `app-needs.spec.js`: the restart test uses a project lead so the popup and thread page show the same card. Choice: T4b, `app-chat.test.js`: the reopened-hub case closes the hub before the press is dispatched.
- 2026-12-26 — Guide checks after T4b: guide text matches the merged pages; Source references remapped by script, with the `quiet.js` ones set by function; no text about removed cards is left; `API.md` names `restarting` and `blocking` on the chat route.
- 2026-12-26 — Merged main (525ddc318) before verification; only guide `Source:` lines conflicted. All picked suites pass on the merged tree. COMPLETION.md written; verification attempt 1 starts.
- 2026-12-26 — Verification attempt 1 (gemini-4-neon) on 9138001fa: FAIL, one gap: a screen redraw closed the report of a lead stuck mid-turn with a message waiting, so its card never came. Must-fix, task R1. No rare paths. Two other failures it saw come from its sandbox and pass here.
- 2026-12-26 — R1 accepted (band: scout, read by me because no scout can run here): the extra clear condition is gone; a stuck lead's report closes on real progress only. Both new tests fail on the old code. 369 of 369 in five files after the merge, and the picked tests pass. Choice: R1, `app-quiet.test.js`: the clock moves in one-minute steps. Verification attempt 2 starts.
- 2026-12-26 — Verification attempt 2 (gemini-4-neon) on 961bb0ead: PASS, no gaps. Full run on 961bb0ead: all nine suites exit 0. Evidence is in COMPLETION.md.
- 2026-12-26 — After the pull request opened, the steps-only check on d4a69351b killed a lead and no Restart lead card came. Cause: `pollDead` skipped a thread whose lock was held when the roster answered, and the 5-second queue retry held it at every 10-second poll while a turn was unsettled; main has the same fault. The lead fixed it: a thread with an agent that looks gone waits for the lock. Tried with the real hub, machine service and tmux: the card came within 15 s and the replacement picked up, for a lead killed idle and one killed mid-turn.
- 2026-12-26 — b727fab84 passed its check and a full run, but the second steps-only check saw the card take 34 to 40 s, and none within 35 s twice. Cause: that repair covered one of the four places where `pollDead` gave up on a locked thread; the lock could be taken before the poll or during its saved read just as well. The lead removed the other three: the poll always compares the saved agents with the roster, and the lock only spares a thread whose agents are all running. Tests cover each moment.
- 2026-12-26 — Verification of e6b05719c: FAIL, three gaps, all must-fix and fixed by the lead: a post-verification cancellation on a locked thread used the roster check's slot; the new tests started a server each; two of them relied on a 50 ms wait. The repair's timing held: ten kills by the lead and six by the verifier showed the card within 15 s.
