---
slug: archive-queued-messages
status: ready-for-review
created: 2026-12-11
---

# Let Archive finish after confirmation

**Idea** See [IDEA.md](IDEA.md).

## Open Questions

None.

## Watch List

None.

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Use Thorough planning mode. | Cover Archive when delivery or cleanup has stalled. | user |
| 2 | Cover Archive blockers across the thread lifecycle. | The user wants the existing second tap to archive the thread, with warnings for blockers and clean shutdown for agents. | idea-change |

| 3 | Save Archive before running cleanup. | Confirming should remove a thread from the active list even when the machine needs more time. | defaulted |
| 4 | Scope the new authority to a confirmed Archive from the thread page. | Bulk, agent, and project operations have their own permissions and side effects. | defaulted |
| 5 | Reuse the confirmation and thread header for warnings and cleanup status. | The change adds text and state to existing controls. It needs no separate mockups. | defaulted |
| 6 | Archive a coordinator without stopping its active members. | The user confirmed Archive for one thread. Its independently active parts can continue. | defaulted |
| 7 | Preserve work and show attention when safe cleanup is blocked. | An archived thread can still hold an active helper request, a rebase, or work that cannot yet be removed safely. | defaulted |

| 8 | Reuse shutdown and existing identity checks, and cover dispatched work and final transcripts explicitly. | Ordinary restarts, lost replies and prior-version records need recovery, without redesigning message delivery or unrelated protocols. | review-round-1 |

## Spec

The first tap opens the existing confirmation with known consequences. The second durably closes the ordinary thread to new work and moves it into Archive. Shutdown and preservation continue there through offline machines, transient failures and work needing attention.

### Admission, warnings and status

- Add an authenticated browser POST at `/threads/:id/archive-confirmed`, using the existing cookie/origin boundary. Send a stable confirmation ID and opaque thread incarnation. After atomic commit return operation ID, original timestamp and public status. Retries and other tabs on the same incarnation get the same operation. Stale incarnations cannot close a reopened thread. The distinct route fails explicitly on an old hub. Do not derive this authority from the action name, a merged card, agent arguments or bulk disconnect.
- Admit accessible ordinary records, including unopened stubs, local handed-off copies, threads restarting a lead, and threads with unfinished import or Undo. Protect assistant/project-lead objects, foreign copies and unrelated resources. Authentication, absence, obsolete incarnation and failure to persist can prevent admission. Work, machine version/reachability, and package readiness cannot.
- Use hub-derived warnings in full and compact chat: queued messages stop sending, unsettled input/completion, running agents/starts/asides/post-verification, command/secret/sudo closure, machine offline/unknown, possible retention, handoff resolution/local-only custody and unfinished package parts/summary. Use known state with a generic shutdown/preservation note when details are unknown. Share confirm state and warnings between header/cards. If a poll takes away the merged card during confirmation, keep that already-open confirmation available in the header and preserve focus. New blockers or changed card state after the first tap never require another confirm.
- Keep one durable status projection on the archived thread: pending with dependency, attention with cause/location and safe recovery, or complete with evidence. Pending and attention may coexist. Preserve read-only transcript, queued text, attachments and artifacts; identify artifacts in retained worktrees accurately. Disable inputs and actionable controls. The background worker retries the same operation. Return HTTP 202 for admitted work still outstanding and 200 for complete replays. Project a phase, revision, last confirmed evidence and bounded public reasons; keep raw machine payloads and operation inputs private.
- On receipt close both confirms, immediately update local thread/list cache, invalidate chat/list views and force a fresh poll. On uncertain reply keep the confirmed request for idempotent retry and reconciliation, including reload in the same tab; clear it on acceptance or definitive rejection. Reject stale pre-confirm 200/304/list/paging results that would restore the row or controls. Include warnings/status in render signatures and conditional chat output. Receipt is a local floor for that incarnation pending fresh state. Other tabs converge via polling.

### Hub commit and recovery

- Atomically save `archived`, first `archived_at`, private operation identity/incarnation/scope and unfinished steps before remote mutations. Once committed, every legacy hub caller must return the existing Archive status or a pending conflict before any cleanup mutation or machine call. Serialize this check with legacy dispatch. For a legacy Archive already admitted, record its identity and settle its result before overlapping cleanup, treating an uncertain reply as pending. Resolve merged actions and stop new work. Move queued input into private archive history under the same commit. Preserve text, attachment references and exact receipt links there, with a read-only projection that distinguishes unsent from uncertain. Remove those entries from both live and ended lead delivery queues and any pending-restart queues. Never feed them into restart context, follow-through or busy checks. Apply late terminal evidence to the history only. Reimport and Undo start with empty delivery queues. Set unfinished coordinator `stopped_at` in the same commit. Use the committed thread store as authority. Keep the commit boundary short: move long I/O out of it, or merge through the record-write boundary with archive fence precedence on later saves. Recheck fence and identity before dispatch and when applying async results. Lock waits behind machine I/O must not make it an admission prerequisite.
- Index unfinished operations at hub startup and on ticks. Persist per-step results, use one in-flight advance and bounded backoff, recheck repairable attention conditions. Persist aside/post-verify/helper identities before closing UI, reuse aside cancellation and planning retirement. Browser acknowledgement never waits for cleanup or a package notice.
- Fence submits, starts, opens, restarts, planning, gate release, post-verify, terminal keys, cards, commands, uploads, private/sudo registration and asides at dispatch and callback boundaries. Keep actual stop evidence distinct from archived presentation and mark sessions ended individually. Reconcile only exact pre-fence receipt/completion/stop/command/sudo/evidence callbacks; retain terminal evidence and output, reject regressions and foreign identities. No late ready event, follow-up input, promotion, automatic retry of user input or fabricated completion.
- Retire exact live-restart, gated init, and planning attempts even before launch replies. Abort undecided succession; settle a persisted decision without feeding/activating another lead, then retire the affected panes. Ordinary restart sweeps that skip archived threads do not settle these obligations.
- Supersede an old `_archive_input_hold` on explicit confirm, retaining receipt/draft/turn evidence. Never infer confirmed intent from the legacy hold at startup. Avoid legacy hold creation before reachability, and clear only on affirmative pre-dispatch/refusal proof. Adopt a stale machine marker for the same closed run only after fencing and inspecting sessions, retained worktrees and kept files. Time or a timeout proves neither safety nor success. Reopen is not a stale-hold repair.

### Machine protocol, stop and cleanup

- Expose a capability and hub-authenticated entry point with a typed receipt matching the archive operation and thread incarnation. Reuse the existing archive stop, preservation and removal routines and their result shapes wherever they provide the described evidence. Persist fence and step state under the per-thread lock before acknowledging, and resume at startup and on bounded ticks independently of sockets. Repeat returns cumulative receipt and resumes. Use stable step identities and persist the per-item custody manifest before destructive steps. Record cumulative results before dropping session records. On retry, inspect the owned path and any recorded destination before repeating a mutation. Retain the terminal receipt for replay. Legacy machine Archive must not enter cleanup under an owned confirmed fence. Use two steps in the same operation: fence/stop/observe first, then preserve/remove only after hub release for resolved ownership and external dependencies. Stop routines must not implicitly discard checkouts that are in custody.
- Fence all starts at admission, launch and publication. Use existing local run and session/attempt identities. Reopen waits until the confirmed archive is settled and the prior work is retired. Use a new archive incarnation for the reopened thread, and reject a replay of the old Archive confirmation. Retire admitted work by exact scope/name/attempt and verify managed panes absent for every role. Hold removal until writes/processes are settled, including asides, commands, tools, bridge and worktree operations. Fence uploads/input at shared locks and account for admitted transfers. Keep the fence through partial results/restarts. Drain or retire old admissions before reopen.
- Freeze new submit/Enter without sending buffers. Under machine session/hook locks reconcile admitted input/structured completion, stop exact panes, finalize and retain receipts with provider evidence. A stop does not prove completion or non-delivery. Before forgetting a session, verify its final transcript copy through the provider's existing transcript path. If the copy fails or the source state is unknown, retain its identity, source and copy metadata and any custody it needs, and retry without presenting the transcript or cleanup as complete. A session that produced no transcript requires positive evidence of that state. Preserve recoverable text and last proof for late ack/replay; terminal ambiguity is attention, without blocking safe local stop.
- Use machine command ledger and process-group cancel for admitted ordinary commands, even stale starting cards or lost replies. Serialize with start admission; close never-started cards from evidence and await terminal outcome. Unconfirmed session or draft, aside stop failure including 5xx, and Windows sync/readying remain pending while independent safe stop steps progress. An unfamiliar receipt or old 409 proves nothing is settled.
- Cancel private secret pre-dispatch locally with its guard; retry dispatched cancellation by exact instance/admission/deadline despite archived/frozen skips. Persist intent first. Reuse the broker's existing cancellation behavior for a registration already in flight. If supply won, record its outcome without new delivery or grant revocation. Never expose codes or broker IDs.
- Hide sudo Run links and fence card actions. Scope machine registration and cancellation by owning thread. Recover ownership of known pre-upgrade requests from the hub sudo index and machine card spool, validating thread and request identity before cancellation. Unattributed helper records must not be cancelled by guessing ownership. If known work may still depend on an unconfirmed helper request, retain custody and show attention. Serialize registration with discovery and retain rejected request IDs for cancellation. Helper cancels waiting requests, including a password check still waiting. If already running, await normal exit/timeout, preserve outcomes and block destructive cleanup. A local ledger miss/network error is not helper expiration. A previously open helper page may still work while unreachable. No root helper update or elevated cancel authority.
- After confirmed stops and successful final Windows reconciliation, preserve existing local WIP-commit/clean non-force removal for owned service-created checkouts. No push, reset, rebase abort or foreign ref/path writes. Retain rebase, unsafe conflict, dirty detached, inaccessible/unknown tree, and failed Git/status/removal with reason/location. Handle multi-repo members individually. Only confirmed ENOENT settles missing paths. Suppress forced verifier removal and comparison sweep until custody records the comparison disposition and safe removal; keep comparison evidence protections. Disposable planning checkouts keep documented semantics. On failed Windows reconciliation preserve both sides and report attention, including unresolved bridge teardown.
- Preserve sent attachments, current lead/sub-lead keeps, previously kept files and references from admitted writes. Keep uncertain files until resolved; preserve private comparison scope. Validate regular files, preserve before removing, retry partial I/O with originals or verified kept copies. Prune only proven disposable files. Preserve transcript, cards, branch and plan/artifact access; capture last plan status before removal when obtainable. Allow safe existing read paths during custody.
- Old/unsupported machine stays archived with upgrade attention (offline is pending); discover capability after reconnect/upgrade. No destructive legacy fallback or relying on ignored fields. Independently supported exact revocations may still run. Complete an unopened stub locally only with proof it never acquired machine work or uploads. Retain legacy routes, refusal tests and historical archives. A fresh confirmation can supersede a stuck legacy hub hold. Prior completed legacy archives do not need backfill.

### Handoff and package interactions

- Archive of handed-off copy is local only. Preserve export/re-download, remote branch and carried outcomes. Do not claim, push, stop destination sessions or count this copy as a package outcome. Archived threads cannot export anew.
- Export already in progress: persist the exact export identity, SHA and validated downloadable bytes before push dispatch. Prevent dispatch once the thread is archived. If dispatch was admitted first, allow safe local stops and defer custody release until that export resolves. When the push succeeded, finish recording local handoff metadata and its download without reopening the archived thread. On definitive pre-push failure close the export and continue local cleanup. An uncertain reply, an ambiguous remote ref or a partial file write retains checkout and export evidence for reconciliation. Never push again just to finish Archive.
- Unfinished import/advance/undo: admit archive and safe local stop, then settle ownership before checkout/ref cleanup. Undispatched claim closes while keeping the thread record. For a possible claim, inspect exact persisted SHA using serialized claim-state. If conclusively absent/lost after old push dispatch has drained, close as local history; if landed, finish safe already-authorized metadata/ref association in archive mode, skipping reopen and restart. A temporary parent tip by itself does not prove closure while a claim push can still land. Preserve operation/gallery/worktree on conflict or uncertainty. No claim push/revocation or normal Cancel that deletes an imported record. Defer/reroute Retry and Cancel to prevent resurrection or deletion; earlier async results cannot undo Archive.
- Explicit new reimport/Undo may reopen after settlement with existing ownership checks and exact machine-fence retirement/new incarnation. Before settlement refuse the new reopen before claim dispatch; allow read-only discovery. No general unarchive.
- Confirmed coordinator archive stops only itself and suppresses unfinished roadmap opens, including in-flight starts before admission. Owned open members and missing closing summary are warnings; admitted members continue and retain dependencies. Preserve finished-package/merge evidence rules. Reconcile the durable owned, actually linked member archive once, without treating it as merge or a second transition at cleanup. Keep the existing assistant, agent, CLI and bulk archive policy. The assistant reports a legacy refusal and points the user to Archive on the thread page. Its action cannot confer the authority of the second tap. Disconnect must account for already archived matching threads whose outstanding teardown would be stranded; wait/report pending without opting those callers into confirmed archive.

### Ownership and targeted validation

- Hub/API owns admission, hub scheduler, projections and handoff/restart/package/private-secret integration. Machine owns fence/receipts, stop, command/sudo and custody. UI owns shared confirm/status/cache. Agree fake capability and exact receipt before splitting. Update both API docs, affected coordinator/card rules, guide/index and moved Source references.
- Hub: `npm --prefix viewer test -- test/app-durable-lead-delivery.test.js test/app-uploads-archive.test.js test/app-live-restart.test.js test/app-lead-succession.test.js test/app-planning-split.test.js test/app-asides.test.js test/app-sudo.test.js test/app-private-secret-integration.test.js test/app-handoff.test.js test/app-handoff-import.test.js test/app-handoff-ops.test.js test/app-packages.test.js test/app-chat-wire.test.js`. Assert durable admission before an offline, blocked or held machine reply; hub kill/restart at commit and after remote completion; stale hold, replay, unsupported version, stale callbacks and duplicate acceptance; legacy Archive before fence delivery and an already-admitted legacy attempt; protected objects/callers and guarded disconnect; owned versus away member and concurrent in-flight package action; uncertain or landed imports and exports, final transcript copy retry, and no archived queue migration on reimport or Undo. Include an exact fake receipt and capability on new episodes.
- Machine: `bash machine/test/run.sh machine/test/service.test.js machine/test/lead-input.test.js machine/test/commands.test.js machine/test/sudo.test.js machine/test/planning-sub-lead.test.js machine/test/multi-repo-workspace.test.js`. Hold start/admission/posting calls across fence; prove stale work cannot land. Kill/restart mid-stop and mid-removal or drop the reply, then replay; verify bytes/refs and per-step evidence. Include pre-upgrade sudo ledger entries linked by hub index or spool, and normal and fatal pane stop failures, aside error, Windows final sync held then failed, dirty detached verifier, rebase/merge/commit/status/remove failures, upload failures and matches for already kept files. Cover occupied or ambiguous sudo/secret ownership; use fake sockets/processes only. Existing helper contract coverage if relevant can be run with `python3 -m unittest discover -s sudo-helper/test`.
- Browser: `npm --prefix viewer run test:browser -- app-thread-header-menu.spec.js app-merged.spec.js app-ui.spec.js`. Exercise both surfaces with meaningful pre-confirmation warnings, poll/retract while confirming, double-click/cross-tab, delayed stale 200/304, lost POST response, refresh/reload, active versus archived navigation and pending→attention→complete without reopening or additional confirmation. Verify queued user text/file availability and that actions stay fenced. Use existing isolated server fixtures and run focused picker commands against the eventual change.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| A simultaneous helper or machine crash and loss of all persisted ownership evidence may leave resources unattributed. | The app preserves surviving evidence and reports uncertainty. Reconstruction from missing records is outside this change. | review-round-1 |
| A provider event from an old, positively retired session arrives after a completed explicit handoff reopen with its identity information missing. | Existing identity checks reject unbound events, and reopen waits for retirement. No new identity protocol for normal delivery is needed. | review-round-1 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-11

**Lanes:** Claude intent, GPT mechanics. Cross-family review.

**Input:** `b2f04d448852d9c541c5f9881fe7887b6e0f0cb5`. **Outcome:** unclean.

**Changed since Round 0:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
| Intent | major | Recovery requirements could expand into rare-path protocols. | upheld in part | Reuse archive routines and existing secret cancellation. Cut new delivery identities and historical backfill. Keep ordinary retry, work preservation and sudo closure. Record missing-state cases as risks. |
| Intent | minor | New incarnation fields could change ordinary message delivery. | upheld | Scope incarnation to Archive confirmation and operation. Use existing session identities and wait for settlement before reopen. |
| Intent | minor | Assistant refusal and handoff to the thread page are unspecified. | upheld | Name assistant behavior and give the user the confirmed route. |
| Mechanics | blocking | Legacy hub Archive can run before the confirmed machine fence. | upheld | Fence all legacy hub cleanup at commit and settle already admitted legacy calls before overlapping teardown. |
| Mechanics | major | A dispatched export can land after Archive starts cleanup. | upheld | Record export bytes and identity before dispatch and settle ownership and download before releasing custody. |
| Mechanics | major | Reopen can replay archived input or remain busy. | upheld | Move queued input out of delivery queues into read-only history atomically and keep late evidence there. |
| Mechanics | major | Forgetting a session can truncate its last transcript. | upheld | Require final copy evidence or retain retry metadata and property needed for another copy. |
| Mechanics | major | Old sudo ledger entries lack thread ownership. | upheld | Join exact hub index and card spool identities before cancellation and retain uncertain work. |

### Round 2 — 2026-12-11

**Lanes:** Claude intent, GPT mechanics. Cross-family review.

**Input:** `cf85ccd5839d8a5ec6128173abe26d2660cb704b`. **State:** reserved.

**Changed since Round 1:** Compare `b2f04d448852d9c541c5f9881fe7887b6e0f0cb5` with the input above. Specify the legacy admission fence, dispatched export, archive-only queue history and final transcript copy. Define old sudo request ownership, narrow recovery and reopen identity work, and document the assistant's legacy behavior.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log
