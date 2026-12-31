# Thread life events

Checked against `a88a57a5be8e5352cb92dd9bafe70495e8957557` (origin/main). Files: `viewer/app/{views,status,planning,cards,threads,round-start,rounds,archive-confirmed,completion-merges}.js`.

```text
card or press -> thread record saved -> list status resolved
plan file -> status read on list request -> last_status saved -> list status resolved
PR observation -> completion evidence -> merged card -> list status resolved
```

| Event | Hub entry; one or several hooks | Can fire twice? | Can restart miss it? | Existing repeat protection |
|---|---|---|---|---|
| Mode answer / planning starts | `threads.js:1604` handles offer/question press; plan itself is read separately in `views.js:160` | Press once; reads repeat | Transient planning status can be missed | Press is single-answer; planning has no independent durable event, so a transient status can be missed between reads. |
| PLAN `planning` | `views.js:160`, `:195`: read at list/status request, not a transition callback | Yes, repeated reads | Yes, intermediate statuses | Repeated reads; only latest value is cached in `last_status`, so intermediate values can be missed after restart. |
| PLAN `ready-for-review` | Same `views.js:160`, `:195` | Yes, repeated reads | Yes, intermediate statuses | Same latest-value limitation. |
| PLAN `approved` | Same `views.js:160`, `:195` | Yes, repeated reads | Yes, intermediate statuses | Same latest-value limitation. |
| PLAN `implementing` | Same `views.js:160`, `:195` | Yes, repeated reads | Yes, intermediate statuses | Same latest-value limitation. |
| PLAN `verifying` | Same `views.js:160`, `:195` | Yes, repeated reads | Yes, intermediate statuses | Same latest-value limitation. |
| PLAN `done` | Same `views.js:160`, `:195` | Yes, repeated reads | Yes, intermediate statuses | Same latest-value limitation; displayed stage need not be done. |
| Start building accepted | `threads.js:1580`, `:1591`, `:1663`: press plus revision binding | Yes, retries or later events | Saved state survives; a callback can be missed | Answered card and revision binding guard repeat; reconcile saved press after restart, not callback alone. |
| Progress build | `cards.js:300`, `:357`, `:827`; `status.js:80` | Yes, retries or later events | Saved state survives; a callback can be missed | Multiple updates expected; later progress replaces the pin (`cards.js:20`, `:101`); saved cards survive restart. |
| Progress review | `cards.js:300`, `:357`, `:827`; `status.js:89` | Yes, retries or later events | Saved state survives; a callback can be missed | Multiple passes expected; pin replaced; saved cards survive restart. |
| Progress verify | `cards.js:300`, `:357`, `:827`; `status.js:89` | Yes, retries or later events | Saved state survives; a callback can be missed | Multiple updates expected; pin replaced; saved cards survive restart. |
| Done accepted | `cards.js:300`, `:740`, `:827` | Yes, retries or later events | Saved state survives; a callback can be missed | Equal done payload replays existing ID (`:741`); new completions are possible. Saved card survives restart. |
| PR merged | `threads.js:1789`, `:1803` merge sweep and completion evidence | Yes, sweep repeats | Delayed observation can recover | Sweep repeats; completion identity and historical merged card guard duplicates. Restart can delay observation, later sweep recovers it. |
| PR closed unmerged | `threads.js:1735`, `:1782` observes GitHub; `round-start.js:31`, `:530` handles a saved next round | Yes, multiple readers | Yes, if observation unavailable | Several readers; the saved-next-round notice sets `next.closed` in the enqueue transaction (`round-start.js:530`), cleared if the PR reopens; GitHub observation can fail. |
| Waiting on user | `cards.js:300`, `status.js:8` | Yes, retries or later events | Saved state survives; a callback can be missed | Each unanswered question, needs or approval is a separate durable card; `collectNeeds` excludes answered, replaced and retracted cards. Re-reading repeats. |
| Dead / stuck lead | Machine stuck event `sessions/event-finish.js:59` invokes `quiet.js:46`; dead lead restart closes open needs cards (`threads.js:988`) | Yes | Transient conditions can be missed | No single lifecycle callback follows from list stage; state is recoverable from saved sessions/cards but transient conditions can be missed. |
| Archive confirmed | `archive-confirmed.js:366`, `:401` saves operation and marks archived before cleanup | Yes, retries or later events | Saved state survives; a callback can be missed | Operation identity guards replay; cleanup may continue after restart (`archive-confirmed.js:1004`). |
| Archive finished | `threads.js:1140`, `:1174`; confirmed archive has separate advancement (`archive-confirmed.js:1004`) | Yes, retries or later events | Saved state survives; a callback can be missed | Multiple archive paths; success flag saved after cleanup, failures remain retryable. |
| Restore | `handoff-ops.js:388`, `:249` checks and saves explicit import/undo restoration; `archive-confirmed.js:441` protects incarnation | Yes, retries or later events | Saved state survives; a callback can be missed | Separate persisted incarnation; repeated observations are possible. |
| Round start | `round-start.js:110`, `:133`, `:193`, `:282` | Yes, retries or later events | Saved state survives; a callback can be missed | Saved decision/receipt and startup sweep reconcile retries; each new round is distinct. |
| Next round saved | `round-start.js:482`, `:526`, `:540` | Yes, retries or later events | Saved state survives; a callback can be missed | Saved card/record and sweep survive restart; later replacement is a distinct state. |
| Small fix without PLAN | `status.js:80`, `:89`, `:105` resolves progress, done and merged directly | Yes | Persisted cards remain | Card-based progress works without a plan; repeated progress replaces prior pin. |

`views.js:58` calls `currentStatus` and `status.js:105` resolves list/board stage from plan, current-round cards, merge evidence and needs; this is a shared projection, not an event log. `viewer/pages/threads.js:643` polls every five seconds and `viewer/pages/projects.js:1370` polls project views every five seconds; `views.js:160` reads the worktree on each applicable request, falls back to last status or archived branch; remote status uses last status. `planning.js:116` separately reads committed HEAD or remote pinned revision for approval. A projection hook alone cannot recover a status that came and went between polls.

## Not checked

- The timing of future external observations and failures cannot be determined from source.
