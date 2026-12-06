# Verification attempt 2 remediation

Checked commit `7bc1a239ecc16d57a491cb0b97a05958cde64fa1`.

## Findings as reported

> GAP: Spec 3, ordinary quota after switch rejection — The rollback keeps the queue held but schedules protected recovery from the unclassified general cap. A fixture with a 30-minute classified ordinary reset and a seven-hour unclassified cap scheduled the retry seven hours out. — [sessions.js:819](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier-3/viewer/app/sessions.js:819), [lead-recovery.js:241](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier-3/viewer/app/lead-recovery.js:241), [fixture output](/tmp/wc-1000/14a01bcecb03/wc-scratch-ugK1X1/rollback-quota.log)

— wc-8bab39972da9-verifier-3

> GAP: Spec 4, continuation wording — When only the machine knows the original effort, it restores `high` and returns it in the durable outcome. The hub uses the blank request effort to write the continuation, which incorrectly says Codex chose its default. — [service.js:1178](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier-3/machine/service.js:1178), [lead-recovery.js:465](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier-3/viewer/app/lead-recovery.js:465), [lead-recovery.js:482](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier-3/viewer/app/lead-recovery.js:482), [fixture output](/tmp/wc-1000/14a01bcecb03/wc-scratch-ugK1X1/effort.log)

— wc-8bab39972da9-verifier-3

> GAP: Spec 6, ordinary usage compatibility — The hub rejects account readings that differ from the reporting session’s account even outside protected recovery. Four picker cases regress because the worker starts while the reported GPT account is capped. — [sessions.js:932](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier-3/viewer/app/sessions.js:932), [app-balancer.test.js:182](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier-3/viewer/test/app-balancer.test.js:182)

— wc-8bab39972da9-verifier-3

> GAP: Specs 2 and 6, ordinary submission retry — The receipt lookup runs on ordinary retries and clears the saved submit ID on 404. The picker also caught a lost-response Send Now retry that returned `false` instead of accepting the duplicate acknowledgement and preserving its sequence guard. — [sessions.js:673](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier-3/viewer/app/sessions.js:673), [lead-recovery.js:365](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier-3/viewer/app/lead-recovery.js:365), [app-hub.test.js:1378](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier-3/viewer/test/app-hub.test.js:1378), [app-hub.test.js:2691](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier-3/viewer/test/app-hub.test.js:2691)

— wc-8bab39972da9-verifier-3

> GAP: Spec 6, ordinary stale-turn compatibility — The stale-turn guard correctly keeps the newer turn active, but also suppresses existing side effects on stale same-pane events. Three picker cases fail on missing context updates or missing failure cards. — [sessions.js:997](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier-3/viewer/app/sessions.js:997), [sessions.js:1057](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier-3/viewer/app/sessions.js:1057), [app-hub.test.js:2660](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier-3/viewer/test/app-hub.test.js:2660), [app-hub.test.js:3086](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier-3/viewer/test/app-hub.test.js:3086)

— wc-8bab39972da9-verifier-3

> GAP: Spec 6 (ordinary non-Luna compatibility) — `event()` drops `usage.record(...)` whenever `payload.reading.account !== target.account`, even on `usage` events or sessions not undergoing a switch, breaking ordinary usage ingestion and waiting-worker promotion — [sessions.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier-4/viewer/app/sessions.js#L932-L937); 4 failures in `viewer/test/app-balancer.test.js` (`a reading promotes the same waiting worker and keeps its queue`, `a turn-ended reading promotes the same waiting worker and keeps its token`, `promotion failure marks the waiting session failed`, `waiting sessions survive polling and stop without a machine call`), all passing at comparison commit `2c7f972bc6543cdb5d6951e871f2490e1b1e45c9`.

— wc-8bab39972da9-verifier-4

> GAP: Spec 2 / Spec 5 / Spec 6 (ordinary submit retry compatibility) — `deliver()` calls `leadRecovery.reconcileQueuedSubmits` whenever a protected lead has a queued `submit_id`, even outside recovery, issuing an extra `GET /v1/sessions/:name/submit/:id` probe before ordinary retries and marking `pending_submit_reconcile = true` when a response lacks a `state` field — [sessions.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier-4/viewer/app/sessions.js#L675-L688), [lead-recovery.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier-4/viewer/app/lead-recovery.js#L358-L388); 2 failures in `viewer/test/app-hub.test.js` (`submit IDs survive a failed delivery and differ for the next message`: `4 !== 3`; `duplicate mid-turn acknowledgement after lost response retains sequence guard`: `false !== true`), both passing at comparison commit `2c7f972bc6543cdb5d6951e871f2490e1b1e45c9`.

— wc-8bab39972da9-verifier-4

> GAP: Spec 6 (ordinary non-Luna compatibility) — gating all `turn-failed` notifications/cards and all `turn-ended` metadata/report side effects behind `!effectiveStaleTurnEnd` suppresses error cards, `context_tokens`, session IDs, failure-card clearing, and report delivery on stale completions — [sessions.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier-4/viewer/app/sessions.js#L997-L1009), [sessions.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier-4/viewer/app/sessions.js#L1057-L1069); 3 failures in `viewer/test/app-hub.test.js` (`stale turn end preserves updates and holds queued work until a newer end`: `undefined !== 123`; `stale turn failure reports the error without ending the active turn`; `stale end, failure, and limit events do not emit applied trace even when they record side effects`: `undefined !== 456`), all passing at comparison commit `2c7f972bc6543cdb5d6951e871f2490e1b1e45c9`.

— wc-8bab39972da9-verifier-4

## Fixes

One hub lane owns the five corrections because they share the session-event and recovery modules. The original rollback test now proves that a rejected ordinary switch preserves the hold. The follow-up fixture exposes a separate quota provenance error when the general and ordinary resets disagree.

| Task | Objective | Owned files | Lane | Validation |
|---|---|---|---|---|
| R7 | Use the classified recovery reset when rolling back an ordinary switch | viewer/app/sessions.js, viewer/app/lead-recovery.js, viewer/test/app-switch.test.js | Gemini | Hub and usage, balancer and hub picker |
| R8 | Use the machine-confirmed restored effort in the continuation | viewer/app/lead-recovery.js, viewer/test/app-switch.test.js | Same hub worker | Hub and usage |
| R9 | Restore ordinary usage ingestion | viewer/app/sessions.js | Same hub worker | Balancer picker |
| R10 | Retain original submit IDs on ordinary retries | viewer/app/sessions.js, viewer/app/lead-recovery.js | Same hub worker | Hub picker |
| R11 | Preserve same-pane metadata, reports and errors on stale events | viewer/app/sessions.js | Same hub worker | Hub picker |
## Dispatch

R7–R11 were assigned to `wc-8bab39972da9-worker-6`, Gemini gemini-4-hydrogen.

## Acceptance

- R7–R11 accepted (band: scout). The compatibility command passed 288 checks. The provenance follow-up passed 76 switch and usage checks. It removed general storage as a protected reset source and proved that a classified ordinary reading without a reset cannot inherit a seven-hour legacy hold.
- R8 now keeps the machine-confirmed effort in the resumed session and gives the continuation the same value. A source effort that remains unknown uses Codex's default with an explicit explanation.
- The hub keeps ordinary retry and reporting behavior on the ordinary paths. During protected recovery it reconciles accepted IDs, and it continues to isolate events from a previous pane.
