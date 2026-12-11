# Map: Archive admission, queued messages and stop

Checked against: `9b23fcf70bb016b0705cba95164135b37b3fdf99` (origin/main and HEAD).
Files covered: `viewer/pages/thread.js`, `viewer/app/threads.js`, `viewer/app/lead-input.js`, `viewer/app/routes.js`, `viewer/app/chat.js`, `viewer/app/sessions.js`, `viewer/app/assistant-actions.js`, `machine/service.js`, `machine/lib/lead-input.js`.

```text
Archive (header) or Archive (merged card) -> "Confirm archive" -> POST /threads/:id/archive (no body)
  -> hub.archive -> threads.archive: unrelated guards -> delivery guard (409 if unsettled)
  -> planning/succession cleanup, save last_status -> POST machine /v1/archive
  -> machine guard (409 if unsettled) -> stop sessions -> worktrees -> uploads -> result
  -> hub marks archived, sessions not live
```

## Browser

Two entries, both two-step: the header **Archive** sets `archiveAsk`, then **Confirm archive** runs `doArchive` (`viewer/pages/thread.js:1114`, `:1118`). The merged card does the same with `mergedArchiveAsk` (`:4156`). `doArchive` posts `T + '/archive'` with no body and shows `Archive failed: <message>` on any error (`:1565`). Neither confirmation shows anything about the queue. The page knows the count (`data.queued`, `:4887`) but nothing about receipts or holds.

## Queued count vs. what blocks

The public count is only `queued` in `GET /threads/:id/chat`: queue entries on all sessions' queues, minus `app` and `consultation` sources, follow-through internal entries and held peer entries (`viewer/app/chat.js:502`). It says nothing about delivery state. The list view strips `queues` (`viewer/app/routes.js:1089`).

The Archive delivery guard never counts queue length. `archiveBlockReason` (`viewer/app/lead-input.js:196`) refuses with 409 for a lead session if any of these hold:
- an existing archive hold (`_archive_input_hold`) → "archive cleanup already in progress";
- `hasUnresolvedSessionReceipt` (`:100`): `pending_submit_reconcile`, `active_submit_id`, or any queue entry with a `submit_id` that is not `unsent`/permanent no-effect/consultation (`:79`) → "A queued lead message is still settling";
- a buffered draft (`:169`) → same message;
- `hasUnsettledCompletionHold` (`:144`): `active_completion_hold`, `legacy_completion_hold` or any `active_turns` → "The lead turn completion is still settling".

Plain queued messages with no `submit_id` do not block. So seven queued messages block only when at least one has been dispatched or reserved (has a `submit_id`), or the lead has an unreleased completion hold. That is also what keeps a queue from draining on a lead whose turn never reported its end. I did not inspect the reported thread's saved state, so I cannot say which of these it has.

Before refusing, `threads.archive` refreshes once through `reconcileLeadThread` if there are receipts to refresh (`viewer/app/threads.js:706`, `lead-input.js:213`). Holds clear only by evidence: a receipt lookup saying no completion is due (`lead-input.js:1066`), a confirmed stop (`retireStoppedLegacyHold`, `:130`, called from `stopManagedSession`, `viewer/app/sessions.js:3155`), or turn end.

## Hub admission order (`viewer/app/threads.js:695`)

1. Refusals independent of queues: live restart pending, assistant/project lead, unfinished import, running or recent-starting command, unresolved private secret (`:698`-`:705`).
2. Delivery guard (`:706`-`:711`).
3. Side effects before the machine call: planning retirement (`:719`), succession cancellation (`:720`), `last_status` read and save (`:722`-`:734`).
4. Machine status; if `lead_input_protocol !== 1` the hub sets its own `_archive_input_hold` (`:737`, `:745`, `:768`). A package coordinator also needs members merged/archived (`:752`).
5. `POST /v1/archive`; a definitive 4xx before cleanup clears the hold (`:775`). On `pending` or kept rebase/uploads failure the thread is un-archived and a needs card added (`:802`-`:826`). Success sets `archived`, resolves `merged` cards, ends sessions (`:832`-`:845`).

While `_archive_input_hold` is set, ordinary delivery stops (`viewer/app/sessions.js:1350`); once `archived`, queue retry and take-back stop (`sessions.js:3215`, `:2109`). Queue entries stay in `thread.queues` after archive; nothing deletes them.

## Machine

`archive` first rejects with 409 "lead input or turn completion is unsettled" if any lead session has `hasUnsettledLeadInput` (receipt `pending`/`buffered`/`queued`, or `accepted` with turn not `ended`, or pending candidates; `machine/lib/lead-input.js:93`), an in-flight managed turn or protected submits (`machine/service.js:3877`-`:3884`). This runs before any cleanup, so a refusal leaves uploads, sessions and worktrees untouched. Then it marks `archivingThreads`, stops sessions (stopping a lead runs `finalizeOnStop`, `machine/service.js:3695`, `lead-input.js:1529`), commits/removes worktrees, removes uploads, and adds `archivedThreads` only after uploads are removed (`:3896`, `:4005`). While archiving, lead submits and consultations are refused with 409 "thread is archiving" (`machine/lib/lead-input.js:555`, `:1172`; `machine/service.js:1818`, `:1878`, `:1986`), which is the late-delivery protection. The machine's `/v1/archive` takes `thread_id, keep, aside_turn_ids, cancel_attempts` and has no override (`:5583`).

## Callers of `hub.archive`

- Browser route `POST /threads/:id/archive`, body ignored (`viewer/app/routes.js:1448`). API.md:44 documents the 409s.
- Bulk project disconnect archives each active thread and reports any that fail (`routes.js:349`).
- Assistant `archive` action (`viewer/app/assistant-actions.js:149`, `by: 'assistant'`).
- Package membership event after archive (`viewer/app/hub.js:511`).

## Tests and guide

- Guards: `viewer/test/app-durable-lead-delivery.test.js:853` (completion hold), `:3160` (refused before confirmed stop, zero machine cleanup calls), `viewer/test/app-durable-delivery-admission.test.js` (hold stubs), `machine/test/lead-input.test.js:386`, `:432` (machine 409 and upload stream not destroyed), `:1256`.
- Browser: `viewer/test/app-merged.spec.js:14` (merged card confirm), `app-thread-header-menu.spec.js`, `app-ui.spec.js`, `app-chat-stability.spec.js`, `app-threads.spec.js`.
- Guide: `docs/guide/threads.md:164` states Archive is refused while an enrolled delivery, pinned legacy send or turn completion is unsettled "even when the queue is already empty". API.md:44 same.

Not checked: the reported thread's saved state; connector-specific completion paths; project disconnect UI; the older `message-delivery-runtime` map is behind origin/main and was not re-verified here.
