---
slug: native-by-default
date: 2026-12-26
implemented-by: standard gpt-6.1-terra and heavy gpt-6.2-sol workers; merge fixes, small finishing edits and docs by the sub-lead (Claude Opus 5.6)
verified-by:
  - round: 1
    lane: gemini-4-neon (FAIL, one gap)
    checks: gpt-6.1-terra and gpt-6.2-sol workers
  - round: 2
    lane: gemini-4-neon (PASS)
    checks: gpt-6.1-terra and gpt-6.2-sol workers
---

# Completion Report — Agents never sit stuck waiting for the user

Line numbers are at the commit that adds this report. The build includes main at `525ddc318`, merged as `6c3920088`; only guide `Source:` lines conflicted.

## Spec coverage

All rows are from this run. Prior Work held no `pre-existing` item for this Spec. Test files are under `viewer/test/` or `machine/test/`.

| Spec item | Origin | Implemented at (file:line) | Validated by |
|---|---|---|---|
| 2, machine 1: ownership proof decides Enter | this run | `machine/lib/own-paste.js:92`, `:134`, `:139` | `own-paste.test.js`, `message-start-own-paste.test.js` |
| 2, machine 2: look at the box before refusing a retry | this run | `machine/lib/message-start.js:320`, `:480` | `app-message-start-core.test.js`: machine and hub send an owned draft once despite unreadable evidence or a missing boundary |
| 2, machine 3: `pasted` on every result, post-paste `not_ready` is `paste_pending` | this run | `machine/lib/message-start.js:16`, `:31`, `:43` | `message-start.test.js`; `app-message-start-core.test.js`: machine pre-paste not_ready requeues and the next chain pastes once |
| 2, machine 4-5: `paste_pending` at once while our text is in the box; a new attempt per retry | this run | `machine/lib/message-start.js:518`, `:579` | `message-start-core.test.js`, `message-start-evidence.test.js` |
| 2, machine 6: the same rule for terminal leads | this run | `machine/lib/lead-input.js:406`, `:1098`, `:1434`, `:1869` | `lead-input.test.js`, `lead-input-s3.test.js` |
| 2, machine 7: boundary reads retry for 3 s | this run | `machine/lib/message-start.js:381`, `:534` | `message-start.test.js`, `message-start-evidence.test.js` |
| 2, hub: retry times, no caps, one re-paste, report instead of alert | this run | `viewer/app/message-start.js:17`, `:25`, `:100`, `:129`, `:142` | `app-message-start-core.test.js`, `app-message-start-recovery.test.js`, `app-message-start.test.js` |
| 3.1: one ladder: report, clear, one pass, index | this run | `viewer/app/quiet.js:46`, `:100`, `:491`, `:506`; events at `viewer/app/sessions.js:2605`, `:2672`, `:3021`, `:4124`, `:4231` | `app-quiet.test.js`, `app-idle-backstop.test.js` |
| 3.1: stuck-agent cards removed, reasons in one list | this run | `viewer/app/stall-reasons.js:5` | `app-quiet.test.js`: app card creation does not use a retired stall reason |
| 3.2: when a helper may be stopped | this run | `viewer/app/quiet.js:131`, `:136`, `:153` | `app-quiet.test.js` stall stop tests; `app-message-start.test.js` joined tests |
| 3.2: `activity_at` and `progress_at` for both transports | this run | `machine/lib/activity.js:27`, `machine/lib/native/runner.js:422`, `machine/lib/native/owners.js:137` | `idle-backstop.test.js`, `native-runner.test.js` |
| 3.2: hung mid-turn reported after 30 minutes | this run | `viewer/app/quiet.js:546` | `app-quiet.test.js`: an open turn with an empty queue reports at thirty minutes and clears on progress |
| 3.3: notices, custody passing to the lead, protocol text | this run | `viewer/app/quiet.js:75`, `viewer/app/helper-recovery.js:225`, `protocol/app/lead.md:210`, `:1714`, `protocol/app/sub-lead.md:207` | `app-queue-watchdog.test.js`: two ignored sub-lead recovery notices transfer the replacement instruction to the lead; `protocol-rules.test.js` |
| 3.4: Restart lead card and its times | this run | `viewer/app/quiet.js:28`, `:204`, `:281`, `:347` | `app-quiet.test.js` Restart lead 1-7, 13 |
| 3.4: the press, its three routes and its guard | this run | `viewer/app/threads.js:1186`, `viewer/app/hub.js:677-709`, `viewer/app/quiet.js:257` | `app-live-restart.test.js` Restart lead 8-12, C8, C9; `app-lead-succession-init.test.js` Restart lead 8 and 10 |
| 3.4: under way, failure text, dismissal | this run | `viewer/app/quiet.js:237`, `:251`, `:269`, `viewer/app/chat.js:636`, `viewer/app/chat-cache.js:292`, `viewer/app/threads.js:1467` | `app-chat.test.js` Restart lead and ETag tests; `app-needs.spec.js` |
| 3.4: a thread's very first start is not covered | this run | `viewer/app/quiet.js:67` | `app-quiet.test.js` Restart lead 5; `app-live-restart.test.js`: the first start still returns its error before the user message is queued |
| 3.5: a stuck lead is reported, never restarted by this plan | this run | `viewer/app/quiet.js:347` | `app-quiet.test.js` Restart lead 1, 4 |
| 3.6: Codex picker closed with Escape only on an exact match | this run | `connectors/codex/machine.js:687`, `machine/service.js:3300` | `idle-backstop.test.js`: idle sampler safely dismisses a complete picker only without a typing lease |
| 3.7: native limits recorded, silent resume, move when there is room | this run | `viewer/app/sessions.js:1851-1879`, `:4005-4021`, `viewer/app/lead-recovery.js:77` | `app-native-pilot.test.js` limit tests; `app-agy-balancer.test.js`; `app-balancer.test.js` |
| 3.7: retired lead notices and follow facts | this run | `viewer/app/assistant-notices.js:88`, `viewer/app/project-follow.js:105`, `viewer/app/project-follow-delivery.js:688`, `:737` | `assistant.test.js`, `app-project-follow.test.js`, `app-project-follow-delivery.test.js` |
| 3.8: a queue report for an ended helper uses the confirmed stop | this run | `viewer/app/delivery-checks.js:69`, `viewer/app/helper-recovery.js:65` | `app-queue-watchdog.test.js`: a stalled helper ends only on its exact stopped roster row |
| 3.9: the stall log | this run | `viewer/app/quiet.js:38`, `viewer/app/problem-report.js:20` | `problem-report.test.js`: stall history prints named safe fields and rejects forged values |
| 3.10: old machines, hub restarts, archive, old cards | this run | `viewer/app/quiet.js:263`, `:464` | `app-quiet.test.js`: old retired cards are resolved through the real index without new needs or notices |
| 3.11: a lead that stops without starting its work | this run | `viewer/app/quiet.js:390`, `:405`, `:412`, `viewer/app/sessions.js:4267` | `app-quiet.test.js`: idle lead reminder uses the indexed pass and respects work, cards, limits and plan status |
| 3.12 and pages: no "delayed" label, card button on page and popup | this run | `viewer/pages/thread.js:7569`, `:5720`, `viewer/pages/assistant-popup.js:1140` | `app-needs.spec.js`, `app-threads.spec.js`, `app-assistant-popup.spec.js` |
| 5: saved state, removed fields, private lists | this run | `viewer/app/sessions.js:401`, `:414`, `viewer/app/chat-comparisons.js:17` | `app-handoff.test.js`: handoff excludes saved stall state and placement requests |
| 8: guide, routers, API docs | this run | `docs/guide/threads.md:125`, `docs/guide/cards.md:37`, `viewer/app/API.md:22`, `:43`, `machine/API.md` | text compared with the merged pages; every `Source:` line resolves |

## Deviations from plan

- The build ran as 20 smaller tasks instead of T1 to T5. Ownership follows the Spec's Owners table.
- The Restart lead card has one more reason, `recovery_failed`, for a lead whose model could not be brought back. Spec 3.1 removes its old card and 3.4 gives it "at once".
- A usage limit whose reset already passed when its event arrives resumes at once. The Spec only names the reset or one hour when unknown.
- A project update that a lead ends without text counts as a working turn, so it clears a failure.
- After a paste, `not_ready` becomes `paste_pending`; more specific reasons are kept and are retried by the hub. The lead confirmed this reading of Spec 2, machine item 3.

## Routers

- `machine/AGENTS.md`, `viewer/AGENTS.md`: the sending rule, the ladder, the Restart lead card and lead recovery name their owners.
- `protocol/AGENTS.md`: unchanged; no ownership moved there.

## Validation evidence

### Check Once Built

| # | Owner | Test on the integrated build | Result |
|---|---|---|---|
| C1 | T2h | `app-message-start.test.js:561` joined ignored Enter remains inactive and the helper is stopped with private recovery. Real machine service, tracker and hub; only tmux and the provider are scripted | passed at `6c3920088` |
| C3 | T3b | `app-agy-balancer.test.js:441` native third-party limit fences its pool through an inventory failure and attributes after retry | passed at `6c3920088` |
| C5 | T3a | `app-quiet.test.js:1812` Restart lead C5 | passed at `6c3920088` |
| C7 | T3b | `app-native-pilot.test.js:903` a lead reports a native limit once when another pinned account has room; its press is at `:943` | passed at `6c3920088` |
| C8 | T3a | `app-live-restart.test.js:4001` and `:4032` Restart lead C8 | passed at `6c3920088` |
| C9 | T3a, T4b | `app-live-restart.test.js:4136` Restart lead C9; `app-chat.test.js` chat enables a Restart lead card after reopening the hub before dispatch | passed at `6c3920088` |

### Suites on the integrated build

Every suite the test picker selects for `525ddc318..6c3920088`, run through the cached runner (a cached file is a pass recorded for identical content):

```text
[cache] viewer-node: 114 passed, 0 failed, 99 cached
[cache] viewer-browser: 80 passed, 0 failed, 3 cached
[cache] machine: 100 passed, 0 failed, 40 cached
[cache] test-support: 3 passed, 0 failed, 7 cached
[cache] sensitivity: cached pass
codex RESULT 251 passed, 0 failed
install RESULT 185 passed, 0 failed
install bootstrap RESULT 49 passed, 0 failed
[cache] sudo-helper: cached pass
[cache] secret-helper: cached pass
```

These include every file in Spec 9's command list. The Restart lead card was also opened and checked in screenshots from the real browser test: open at 1280 and after a refused restart at 1280.

### Full run and later checks

- Full run on `961bb0ead`, the commit verification attempt 2 passed, through the file-level cache (its default). No failures.

```text
commit 961bb0ead64443168d7275418a4fe75877899743
suite viewer-browser exit 0 seconds 146
suite viewer-node exit 0 seconds 18
suite machine exit 0 seconds 1
suite test-support exit 0 seconds 60
suite sensitivity exit 0 seconds 0
suite codex exit 0 seconds 0
suite install exit 0 seconds 0
suite sudo-helper exit 0 seconds 1
suite secret-helper exit 0 seconds 0
```

Focused checks on later commits: None. The commit that records this evidence changes only files in `docs/plans/`.

## Known gaps / residual risks

- The six rows in PLAN.md Accepted Risks.
- An old machine service sends no `activity_at`, so its terminal helpers are reported and never stopped automatically (Spec 3.10).
- Automatic lead restarts are in another thread. A stuck lead needs one press.
- `lead-delivery-integration.test.js` can fail under heavy load. Test 9 fails with the same error on 619a36312, and neither the test nor the delivery code it covers was changed by this build.

## Remediation rounds

### Remediation 1

Attempt 1 checked `9138001fa` and found one gap (`REMEDIATION-1.md`): a screen redraw closed the report of a lead stuck mid-turn with a message waiting, so its card never came.

- Cause: `checkQuiet` had a second clear condition on `activity_at`, added in 241e203a0 with no Spec line behind it.
- Fix (R1, 839656317): the condition is removed. `viewer/app/quiet.js:564-565` clears a mid-turn stall on newer `progress_at` only; `leadCardDue` at `:204` still delays the card on activity.
- Tests, both through the real queue check and quiet pass, both failing on the old code: `app-quiet.test.js`: busy queue redraws preserve a lead stall until progress resumes; busy queue card arrives five minutes after redraws stop.
- After the merge: `app-quiet`, `app-queue-watchdog`, `app-idle-backstop`, `app-live-restart` and `app-native-pilot` 369 passed, 0 failed. Picker from `9138001fa`: viewer-node 18 files and machine 1 file, 0 failed.
