# MAP: archive with queued messages

Full detail: `docs/maps/archive-admission.md` (checked against `9b23fcf70`).

## Flow today

```text
merged card / header Archive -> Confirm archive -> POST /threads/:id/archive (no body)
   -> hub guards (commands, secrets, restart) -> delivery guard --409--> "Archive failed: ..."
   -> planning/succession cleanup -> machine /v1/archive -> machine unsettled guard --409-->
   -> stop sessions, worktree, uploads -> archived
```

## What matters

1. **The block is not about the queued count.** The count shown is `data.queued` (`viewer/app/chat.js:502`, shown at `viewer/pages/thread.js:4887`). The block is `archiveBlockReason` (`viewer/app/lead-input.js:196`): an unresolved receipt (`active_submit_id`, `pending_submit_reconcile`, or a queue entry with a `submit_id`), a buffered draft, or an unreleased completion hold (`active_completion_hold`, `legacy_completion_hold`, `active_turns`). Seven plain queued messages do not block; a stuck dispatch or never-released hold does, and it is the same state that keeps the queue from draining. For the merged thread I could not see which one it has. Needed: read its saved thread JSON before choosing the fix.
2. **There are two guards, not one.** After the hub guard, the machine refuses too with 409 for unsettled receipts or in-flight turns (`machine/service.js:3877`). It has no override (`:5583`). A hub-only bypass would still fail whenever the machine itself holds unsettled state, and the hub's `retireForArchive` and `cancelForArchive` (`threads.js:719`-`:720`) would already have run: partial cleanup on refusal.
3. **The browser confirmation is blind.** Both confirmations post no body and show a generic note; neither shows the count or delivery state (`thread.js:1114`, `:4156`, `:1565`). A warning needs either the count the page already has or a hub-reported reason.

## How confirmation could allow archive (options, not decided)

- **Stop first, then archive.** The safest fit: for a confirmed archive, hub stops each lead via `stopManagedSession` (`sessions.js:3131`), which stops the original machine session, proves it stopped and clears the legacy hold; machine `finalizeOnStop` settles receipts (`machine/lib/lead-input.js:1529`). Then both guards pass naturally. A test already shows this order, archive refused before confirmed stop, zero cleanup calls (`app-durable-lead-delivery.test.js:3160`). Unconfirmed stop must still refuse ("cannot confirm ... stopped", `sessions.js:3144`). Risk: a receipt the machine cannot finalize still blocks; this is correct, and the UI must show that reason.
- **Explicit override flag** on the route body, honored by hub guards and passed to the machine. More invasive: the machine would have to drop unsettled receipts without proof, and an accepted-but-unfinished turn could still be live.
- Either way, preserve the unrelated 409s (restart pending, command running/starting, private secret, package members, `_archive_input_hold`).

Late delivery: after the machine marks `archivingThreads`, lead submits get 409 "thread is archiving" (`machine/lib/lead-input.js:555`). On the hub, `archived` stops queue retry (`sessions.js:3215`) and entries stay in `thread.queues` (not deleted; take-back refuses an archived thread, `sessions.js:2109`). A partial failure (pending stop, kept rebase, uploads failure) un-archives the thread with a needs card (`threads.js:802`-`:826`), so queued messages must keep draining normally there.

## Compatibility and shared callers

- `hub.archive(id, by)` is shared by the browser route, bulk project disconnect (`routes.js:349`, which reports failures per thread) and the assistant action (`assistant-actions.js:149`). Only the browser's confirmed press should opt in. Default (no body, no flag) must stay as it is, so old pages and the assistant do not silently force.
- A new route body field is backward compatible: today's body is ignored (`routes.js:1448`). API.md:44 and `docs/guide/threads.md:164` both say Archive is refused for unsettled deliveries and would need updating.
- Mixed versions: a machine without `lead_input_protocol: 1` makes the hub hold input itself (`threads.js:737`); an older machine lacks the stop-first guarantees, so confirm behavior there needs checking.

## Tests that cover it now

Refusal assertions in `app-durable-lead-delivery.test.js:853`, `:3160`; `machine/test/lead-input.test.js:386`, `:432`, `:1256`; merged-card confirm in `app-merged.spec.js:14` (stubs the route, so it would not see a new warning). No test covers archive of a thread with queued-but-dispatched messages through the browser.

## Not checked

The reported merged thread's real state; every connector's completion path; the machine's behavior for an `accepted` receipt after the pane is gone (only that `finalizeOnStop` exists); a UI design for the warning.
