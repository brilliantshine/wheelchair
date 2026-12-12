# MAP: archive with queued messages and other blockers

Full detail, with every `file:line`: `docs/maps/archive-admission.md` (checked against `9b23fcf70`, which is current origin/main). Read by hand only; nothing was run. This map makes no design decisions.

## Flow today

```text
header or merged-card Archive -> Confirm archive -> POST /threads/:id/archive (no body, no in-flight flag)
  -> hub refusals (restart, import, command, secret, delivery)
  -> planning stop, succession cancel, last_status save      <- side effects, before the machine call
  -> machine /v1/archive: refusals (lead input, running command) -> retire restarts
       -> stop drafts, asides, sessions -> worktrees -> uploads
  -> pending / rebase kept / uploads failed: un-archive + needs card "Archive again"
  -> otherwise archived, sessions not live
```

## What matters

1. **One 409 covers two different things.** A thread's reachability (restart in progress, half-done import, special thread) and things archive must finish (stopping sessions, a command, a secret request, git state, uploads). The page and the API do not tell them apart, and the page shows none of them before the second tap. It has only `data.queued`.
2. **Queued messages are not what blocks.** The guard looks at receipts, a buffered draft, the legacy hold and unreleased completion holds. Plain queued entries do not count. The reported thread's real state is still unknown.
3. **Everything that can refuse, twice.** Nine hub refusals and nine machine outcomes (table in the area map). Machine side only two are hard 409s before any change (lead input, running command); the rest return `pending`, keep a worktree, or fail uploads. The hub treats only `pending`, a kept rebase and failed uploads as "not archived" (un-archive + needs card). Other kept worktrees (commit or removal failed) archive silently; the result is stored in `thread.archive` and no page reads it.
4. **Refusals leave side effects.** Planning stop and succession cancel run before the machine call and are not undone on a later refusal or an unreachable machine. Aside turns are the one cleanup already tracked for retry (`pending_cancels`).
5. **Commands and secrets.** A running command blocks on the hub and again on the machine (`commands.js:124`), even when the hub card says `starting` and older than 11 min. A secret admission blocks while `cancelling`, so Decline does not release archive until the broker confirms. After archive, the 3 s secret reconcile skips the thread and card posts are refused, so an admission left open would stay open; the broker `cancel` call exists. Root (`sudo`) cards are not checked by archive and stay pressable after.
6. **Likely defects found by reading (not run):**
   - Machine offline or request timed out: the hub's own `_archive_input_hold` is set (status probe failed, so it assumes no machine protection), the plain network error has no `status`, and the hold is cleared only for 4xx. It then reads "archive cleanup already in progress" on every later try. No other clearer found; `error.pre_cleanup` is read but never set.
   - 30 s timeout: the machine keeps going and finishes (sessions, worktrees and uploads gone) while the hub reports `Archive failed: machine timeout` and the thread stays unarchived.
   - Machine restart mid-archive leaves an `archiving` marker that refuses submits, uploads and commands for the thread until an archive completes or `reopen` runs; no start-up sweep.
7. **Retries.** Hub requests are serialized per thread, but `threads.archive` has no already-archived guard, so a second tap after success runs everything again. The page has no in-flight guard, so a double tap sends two requests. Machine guards run before its lock, so overlapping requests both pass them.
8. **Most background retry jobs skip archived threads** (queue retry, secret reconcile, command expiry, post-verify cancel, planning, thread-work buckets). Survivors: aside `pending_cancels`, succession/gated-restart reconcile, machine `archived_pending` session records (cleared by a later archive). Anything left pending on a thread that is `archived` needs its own retry path.
9. **Status.** Today `archived` appears only after success; no "archiving" state exists. A partial outcome shows only as a system `needs` card on an un-archived thread. The status-card path (`addCard(..., {system: true})`) and `thread.archive` are what exist to build on.

## Entry points

- Header Archive (shown even for handed-off threads) and merged-card Archive (hidden when the card is answered or the thread is frozen). Same `doArchive`.
- Project disconnect confirmation archives every active thread through `hub.archive` and refuses to remove the project unless all archive (409/502 with a per-thread reason).
- Assistant action, project-lead and package-coordinator `archive`, and the package membership event all call `hub.archive(id, by)` with no confirmation of their own (whether the assistant asks the user first: not checked). Only the browser press is a double-tap.

## Contracts that say "refused"

`viewer/app/API.md:44`, `:255`; `machine/API.md:19` ("refuses with 409 before mutating anything"), `:55`; `docs/guide/threads.md:164`, `:170`; `protocol/app/cards-lead.md:437`, `:462`; tests `app-durable-lead-delivery.test.js:853`, `:1871`-`:1928`, `:3160`, `machine/test/commands.test.js:219`-`:233` ("without mutation"), `:250`, `machine/test/lead-input.test.js:386`, `:432`, `:1256`. `routes.js:349` (project disconnect) depends on the same failure shapes. A mixed-version machine without `lead_input_protocol: 1` makes the hub hold input itself.

## Not checked

The reported thread's saved state; connector-specific completion paths; the root sudo helper; whether the assistant confirms with the user; every machine `stop` path per connector; handoff undo of an archived thread (`handoff-ops.js:163`); package member edge cases; any UI design for a warning. Items under point 6 are from reading only.
