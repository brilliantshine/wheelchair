---
slug: archive-queued-messages
status: verifying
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

| 9 | Treat cleanup conflicts by resource and wait for ownership before counting a package outcome. | Retained work on the checkout and unresolved handoff can affect later operations. Separate retained data can stay in custody when it does not conflict. | review-round-2 |

| 10 | Split automatic recovery of interrupted handoff exports into a dependent follow-up. | Archive still takes effect and keeps the checkout safe while ownership is uncertain. Scope decision card c1cc0861-926c-468e-87ca-c2a2ce7ec7a7. | idea-change |

| 11 | Keep going with the Archive plan. | Collin chose to continue on card 278faa39-d618-4403-a969-3088784f5db5. | user |

## Spec

The first tap opens the existing confirmation with known consequences. The second durably closes the ordinary thread to new work and moves it into Archive. Shutdown and preservation continue there through offline machines, transient failures and work needing attention.

```mermaid
flowchart TD
    Warn["Show warnings on the first tap"] --> Confirm["Confirm archive"]
    Confirm --> Move["Move the thread to Archive"]
    Move --> Clean["Stop agents and preserve work"]
    Clean -->|Safe cleanup finished| Complete["Show cleanup complete"]
    Clean -->|More time or attention needed| Pending["Show what is still waiting"]
    Pending -->|When cleanup can continue| Clean
```

### Admission, warnings and status

- Add an authenticated browser POST at `/threads/:id/archive-confirmed`, using the existing cookie/origin boundary. Send a stable confirmation ID and opaque thread incarnation. After atomic commit return operation ID, original timestamp and public status. Retries and other tabs on the same incarnation get the same operation. Stale incarnations cannot close a reopened thread. The distinct route fails explicitly on an old hub. Do not derive this authority from the action name, a merged card, agent arguments or bulk disconnect.
- Admit accessible ordinary records, including unopened stubs, local handed-off copies, threads restarting a lead, and threads with unfinished import or Undo. Protect assistant/project-lead objects, foreign copies and unrelated resources. Authentication, absence, obsolete incarnation and failure to persist can prevent admission. Work, machine version/reachability, and package readiness cannot.
- Use hub-derived warnings in full and compact chat: queued messages stop sending, unsettled input/completion, running agents/starts/asides/post-verification, command/secret/sudo closure, machine offline/unknown, possible retention, handoff resolution/local-only custody and unfinished package parts/summary. Use known state with a generic shutdown/preservation note when details are unknown. Share confirm state and warnings between header/cards. If a poll takes away the merged card during confirmation, keep that already-open confirmation available in the header and preserve focus. New blockers or changed card state after the first tap never require another confirm.
- Keep one durable status projection on the archived thread: pending with dependency, attention with cause/location and safe recovery, or complete with evidence. Pending and attention may coexist. Preserve read-only transcript, queued text, attachments and artifacts; identify artifacts in retained worktrees accurately. Disable inputs and actionable controls. The background worker retries the same operation. Return HTTP 202 for admitted work still outstanding and 200 for complete replays. Project a phase, revision, last confirmed evidence and bounded public reasons; keep raw machine payloads and operation inputs private.
- On receipt close both confirms, immediately update local thread/list cache, invalidate chat/list views and force a fresh poll. On uncertain reply keep the confirmed request for idempotent retry and reconciliation, including reload in the same tab; clear it on acceptance or definitive rejection. Reject stale pre-confirm 200/304/list/paging results that would restore the row or controls. Include warnings/status in render signatures and conditional chat output. Receipt is a local floor for that incarnation pending fresh state. Other tabs converge via polling.

### Hub commit and recovery

- Atomically save `archived`, first `archived_at`, private operation identity/incarnation/scope and unfinished steps before remote mutations. Once committed, every legacy hub caller must return the existing Archive status or a pending conflict before any cleanup mutation or machine call. Serialize this check with legacy dispatch. For a legacy Archive already admitted, settle its result before overlapping cleanup. On a lost reply, use the machine fence receipt to prove earlier legacy handlers drained. Do not rely on a hub attempt ID or on the absence of a persisted marker. Resolve merged actions and stop new work. Move queued input into private archive history under the same commit. Preserve text, attachment references and exact receipt links there, with a read-only projection that distinguishes unsent from uncertain. Remove those entries from both live and ended lead delivery queues and any pending-restart queues. Never feed them into restart context, follow-through or busy checks. Apply late terminal evidence to the history only. Reimport and Undo start with empty delivery queues. Set unfinished coordinator `stopped_at` in the same commit. Use the committed thread store as authority. Keep the commit boundary short: move long I/O out of it, or merge through the record-write boundary with archive fence precedence on later saves. Recheck fence and identity before dispatch and when applying async results. Lock waits behind machine I/O must not make it an admission prerequisite.
- Index unfinished operations at hub startup and on ticks. Persist per-step results, use one in-flight advance and bounded backoff, recheck repairable attention conditions. Persist aside/post-verify/helper identities before closing UI, reuse aside cancellation and planning retirement. Browser acknowledgement never waits for cleanup or a package notice.
- Fence submits, starts, opens, restarts, planning, gate release, post-verify, terminal keys, cards, commands, uploads, private/sudo registration and asides at dispatch and callback boundaries. Keep actual stop evidence distinct from archived presentation and mark sessions ended individually. Reconcile only exact pre-fence receipt/completion/stop/command/sudo/evidence callbacks; retain terminal evidence and output, reject regressions and foreign identities. No late ready event, follow-up input, promotion, automatic retry of user input or fabricated completion.
- Retire exact live-restart, gated init, and planning attempts even before launch replies. Abort undecided succession; settle a persisted decision without feeding/activating another lead, then retire the affected panes. Ordinary restart sweeps that skip archived threads do not settle these obligations.
- Supersede an old `_archive_input_hold` on explicit confirm, retaining receipt/draft/turn evidence. Never infer confirmed intent from the legacy hold at startup. Avoid legacy hold creation before reachability, and clear only on affirmative pre-dispatch/refusal proof. Adopt a stale machine marker for the same closed run only after fencing and inspecting sessions, retained worktrees and kept files. Time or a timeout proves neither safety nor success. Reopen is not a stale-hold repair.

### Machine protocol, stop and cleanup

- Expose a capability and hub-authenticated entry point with a typed receipt matching the archive operation and thread incarnation. Reuse the existing archive stop, preservation and removal routines and their result shapes wherever they provide the described evidence. Persist fence and step state under the per-thread lock before acknowledging, and resume at startup and on bounded ticks independently of sockets. Repeat returns cumulative receipt and resumes. Use stable step identities and persist the per-item custody manifest before destructive steps. Record cumulative results before dropping session records. On retry, inspect the owned path and any recorded destination before repeating a mutation. Retain the terminal receipt for replay. Use one machine admission lock for legacy Archive and confirmed fencing. Register legacy handlers at admission before any async guard and retain that registration through the final result or refusal. Installing the durable confirmed fence closes legacy admission and reports pending until all earlier handlers and their cleanup children have exited. After a machine restart, verify that no prior cleanup writer is active and reconcile stopped sessions, owned worktrees, kept files, and uploads under the fence. A drained call may have refused without writing a marker, so inspect surviving custody before resuming and report missing evidence instead of claiming success. An old machine without this capability stays pending or shows upgrade attention. Use two steps in the same operation: fence/stop/observe first, then preserve/remove only after hub release for resolved ownership and external dependencies. Stop routines must not implicitly discard checkouts that are in custody.
- Fence all starts at admission, launch and publication. Use existing local run and session/attempt identities. Reopen requires prior work to be retired and relevant ownership and custody to be settled, as defined under Handoff and package interactions. Use a new archive incarnation for the reopened thread, and reject a replay of the old Archive confirmation. Retire admitted work by exact scope/name/attempt and verify managed panes absent for every role. Hold removal until writes/processes are settled, including asides, commands, tools, bridge and worktree operations. Fence uploads/input at shared locks and account for admitted transfers. Keep the fence through partial results/restarts. Drain or retire old admissions before reopen.
- Freeze new submit/Enter without sending buffers. Under machine session/hook locks reconcile admitted input/structured completion, stop exact panes, finalize and retain receipts with provider evidence. A stop does not prove completion or non-delivery. Before forgetting a session, verify its final transcript copy through the provider's existing transcript path. If the copy fails or the source state is unknown, retain its identity, source and copy metadata and any custody it needs, and retry without presenting the transcript or cleanup as complete. A session that produced no transcript requires positive evidence of that state. Preserve recoverable text and last proof for late ack/replay; terminal ambiguity is attention, without blocking safe local stop.
- Use machine command ledger and process-group cancel for admitted ordinary commands, even stale starting cards or lost replies. Serialize with start admission; close never-started cards from evidence and await terminal outcome. Unconfirmed session or draft, aside stop failure including 5xx, and Windows sync/readying remain pending while independent safe stop steps progress. An unfamiliar receipt or old 409 proves nothing is settled.
- Cancel private secret pre-dispatch locally with its guard; retry dispatched cancellation by exact instance/admission/deadline despite archived/frozen skips. Persist intent first. Reuse the broker's existing cancellation behavior for a registration already in flight. If supply won, record its outcome without new delivery or grant revocation. Never expose codes or broker IDs.
- Hide sudo Run links and fence card actions. Scope machine registration and cancellation by owning thread. Recover ownership of known pre-upgrade requests from the hub sudo index and machine card spool, validating thread and request identity before cancellation. Unattributed helper records must not be cancelled by guessing ownership. If known work may still depend on an unconfirmed helper request, retain custody and show attention. Serialize registration with discovery and retain rejected request IDs for cancellation. Helper cancels waiting requests, including a password check still waiting. If already running, await normal exit/timeout, preserve outcomes and block destructive cleanup. A local ledger miss/network error is not helper expiration. A previously open helper page may still work while unreachable. No root helper update or elevated cancel authority.
- After confirmed stops and successful final Windows reconciliation, preserve existing local WIP-commit/clean non-force removal for owned service-created checkouts. No push, reset, rebase abort or foreign ref/path writes. Retain rebase, unsafe conflict, dirty detached, inaccessible/unknown tree, and failed Git/status/removal with reason/location. Handle multi-repo members individually. Only confirmed ENOENT settles missing paths. Suppress forced verifier removal and comparison sweep until custody records the comparison disposition and safe removal; keep comparison evidence protections. Disposable planning checkouts keep documented semantics. On failed Windows reconciliation preserve both sides and report attention, including unresolved bridge teardown.
- Preserve sent attachments, current lead/sub-lead keeps, previously kept files and references from admitted writes. Keep uncertain files until resolved; preserve private comparison scope. Validate regular files, preserve before removing, retry partial I/O with originals or verified kept copies. Prune only proven disposable files. Preserve transcript, cards, branch and plan/artifact access; capture last plan status before removal when obtainable. Allow safe existing read paths during custody.
- Old/unsupported machine stays archived with upgrade attention (offline is pending); discover capability after reconnect/upgrade. No destructive legacy fallback or relying on ignored fields. Independently supported exact revocations may still run. Complete an unopened stub locally only with proof it never acquired machine work or uploads. Retain legacy routes, refusal tests and historical archives. A fresh confirmation can supersede a stuck legacy hub hold. Prior completed legacy archives do not need backfill.

### Handoff and package interactions

- Archive of handed-off copy is local only. Preserve export/re-download, remote branch and carried outcomes. Do not claim, push, stop destination sessions or count this copy as a package outcome. Archived threads cannot export anew.
- Export already in progress: serialize dispatch with Archive admission and before sending the push, save the validated download bytes in private staging and persist an unresolved export marker naming its exact export identity, staged file, head SHA and pre-push remote ref. Use existing handoff file limits and restrict the staged file to the owning thread. Preserve that staging through export errors, Archive and startup sweeps while the marker is unresolved. Keep the existing ability to press Export again on an active thread. Give each admitted retry separate staging and a separate marker, without replacing any still-unresolved attempt. Only delete staging on a definitive failure of its own attempt. A successful export publishes its own verified download through the existing handoff path. Once prior push handlers have drained under the shared machine lock, that published handoff supersedes earlier unresolved export staging for the same thread and can retire those markers. If drain or publication is unconfirmed, keep those markers and their files. Archive must preserve custody while any attempt could still affect ownership. A later rejection is not evidence about an earlier attempt. Prevent new export dispatch after Archive. For a previously admitted export, allow safe local stops while retaining custody and leaving the package member outcome unresolved. When the ordinary export path returns definitive success and saves the download, apply the local handoff metadata without reopening the thread. A definitive pre-push failure or an exact drained push rejection with verified unchanged pre-push remote state settles only that attempt. Classify the thread as locally owned and resume checkout cleanup only after all attempts have been resolved and no export owns the handoff. If one attempt is still unresolved, its evidence, checkout custody and the pending package outcome remain even when another attempt was rejected at the same SHA. A lost reply, ambiguous remote state, or interrupted download write leaves the worktree and saved export evidence in custody. The attention state names the retained checkout and explains that handoff recovery is pending. The thread page offers no repeat Export or delete action for this state. Automatic recovery of those interrupted exports and their pending cleanup outcomes belongs to the dependent follow-up.
- Unfinished import/advance/undo: admit archive and safe local stop, then settle ownership before checkout/ref cleanup. Undispatched claim closes while keeping the thread record. For a possible claim, inspect exact persisted SHA using serialized claim-state. If conclusively absent/lost after old push dispatch has drained, close as local history; if landed, finish safe already-authorized metadata/ref association in archive mode, skipping reopen and restart. A temporary parent tip by itself does not prove closure while a claim push can still land. Preserve operation/gallery/worktree on conflict or uncertainty. No claim push/revocation or normal Cancel that deletes an imported record. Defer/reroute Retry and Cancel to prevent resurrection or deletion; earlier async results cannot undo Archive.
- Explicit new reimport or Undo may reopen after stop and ownership have settled, subject to existing handoff ownership and checkout checks. Attention about retained data elsewhere does not block reopen if that obligation is durably recorded and cleanup cannot touch the reopened checkout, refs, uploads, or agents. If a retained worktree, rebase, or unresolved cleanup shares any of those resources, wait for that conflict to clear before claim dispatch. Retire the old machine fence for the exact incarnation as part of permitted reopen. Allow read-only discovery while waiting. No general unarchive.
- Confirmed coordinator archive stops only itself and suppresses unfinished roadmap opens, including in-flight starts before admission. Owned open members and missing closing summary are warnings; admitted members continue and retain dependencies. Preserve finished-package/merge evidence rules. Use the same ownership decision for package status and reconciliation. A linked member whose export, import, or undo could still change ownership remains unresolved for package completion, even if the thread already appears in Archive. Do not publish a member Archive outcome, finished stamp or closing eligibility based on that member until ownership resolves. Reconcile a locally owned archived member once, subject to existing merge evidence rules. If it became away, use the existing away behavior. Cleanup completing later is not a second transition. Keep the existing assistant, agent, CLI and bulk archive policy. The assistant reports a legacy refusal and points the user to Archive on the thread page. Its action cannot confer the authority of the second tap. Disconnect must account for already archived matching threads whose outstanding teardown would be stranded; wait/report pending without opting those callers into confirmed archive.

### Approved revision after verification attempt 4

The user selected **Revise and fix** on card `c74a271d-6553-41fa-80a8-8ccc6d2e5c7c`. The revised dispatch rule is shared by legacy Archive, planning retirement, aside cancellation and export push. Resolve the machine endpoint and prepare transport before taking the short admission lock. Under that lock, confirm the latest thread is still open, save any required local custody, and start only the prepared transport. Confirmed Archive commits in the same ordering. Requests that reach transport first can settle and keep verified evidence. Once Archive commits, an undispatched request must stay at the hub. Machine I/O never holds the admission lock while confirmation waits. A late legacy or export reply gives the caller the current confirmed outcome. Independently proven export data stays available from Download and cannot replace the Archive operation.

A coordinator warning distinguishes a running member from a member with positive Archive stop evidence and unresolved ownership. A member whose ownership is unresolved cannot satisfy package completion or unblock a dependent part through either local or carried merge evidence. Existing ordinary exact export results still settle their own attempts, and the dependent follow-up owns automatic recovery of interrupted exports.

Codex transcript discovery with transient unreadable data holds the session and retry metadata until the final source is found and copied or absence is proven. The browser applies the first rendered header's sticky offsets before any delayed ResizeObserver notification. An exact Firefox regression holds that notification while opening the overlay.

The sub-lead can apply these fixes directly under the already approved exception for verification-stage dispatch. A recurrence of the revised invariants goes to the lead with evidence. The independent passing verifier and full run remain mandatory.

### Approved cleanup ownership revision after verification attempt 5

The user selected **Unify cleanup** on card `fa80c758-416e-4d29-a05b-4b4b2efe5f56`. One owner issues cleanup sends at a time. Successful export publishes the exact verified file and saves outstanding aside and session identities. The shared Archive admission boundary covers the aside sweep, managed-session stop and gated retirement. Confirmation transfers every unsent obligation to confirmed Archive and records the exact pre-commit sends in its durable operation. The machine fence drains scoped requests that already arrived and refuses late arrivals. A late reply contributes only positive evidence for its original identity. Unknown outcomes leave obligations pending for confirmed reconciliation. The dependent follow-up still owns automatic recovery for interrupted export results.

Test a prepared first send held across confirmation, a dispatched request whose reply is held across confirmation with a second obligation queued, and an ordinary successful export without Archive. Run the exact suites, a fresh independent verifier and the full run of the passing candidate. If independent verification finds another violation, report the mechanism before making more changes.

### Approved restart cleanup ownership revision after verification attempt 9

The user selected **Fix restart cleanup** on card `b487d525-26da-4c00-b688-47c3abfc851f`. Under the direct-remediation exception, ordinary gated restart and live restart share prepared cleanup dispatch for the initial stop, stop retry and replacement retirement. Finish transport and machine checks before the thread write. Preserve the first-stop intent and project disconnect checks, then admit the prepared request against the current exact attempt. Confirmation retires the pending restart in the same durable record and takes ownership of remaining work. A late reply can add exact evidence and cannot resume restart. The machine validates thread and session identity and drains stop, retire and equivalent retirement requests admitted before its fence, including requests with no cleanup query. Read-only inspection remains available. Export custody, Download and the interrupted-export follow-up boundaries are unchanged.

Independent round 10 passed those four stop and retirement paths. Its new finding is activation of a gated replacement, a separate dispatch that the existing Spec already forbids after Archive. Card `b487d525-26da-4c00-b688-47c3abfc851f` and the direct-remediation exception cover the first activation repair. Gate the prepared activation and initial context send on the exact current lead and attempt. Recheck the machine fence at mutation, and keep ready, successor promotion and initialization completion from restoring active state after Archive. Compare held preparation, an admitted late reply, machine-side fence and ordinary pre-Archive activation. Preserve the interrupted-export split and the independent passing verifier and full run gates.

The lead confirmed that the same approval covers the first fix at the machine keypress boundary. A receipt can be admitted while the thread is open and then await persistence or pane evidence while Archive installs its fence. Check the fence after the last awaited composer and intent check, in the same synchronous operation that sends Enter. If the fence wins, preserve an existing draft for confirmed stop and retain positive unsent evidence when no paste ran. An earlier Enter can still contribute its normal receipt. Exercise the held effect and ordinary initialization, including replay and stop settlement. Keep the handoff scope and verification gates.

The lead confirmed that the invariant also covers the first fix for ordinary legacy submits. The final paste and Enter ordering uses the thread's Archive ownership for all managed input. It applies to an ordinary Claude paste delay and an ordinary Codex persisted protected boundary. A protected attempt prevented at Enter restores prior evidence and cannot become accepted merely because preparation persisted. Verify both tools before and during Archive. Audit other managed terminal effects against the same synchronous boundary, including deferred startup input, raw or scoped terminal keys, consultation and compaction. Detached login sends are outside thread Archive.

### Ownership and targeted validation

- Hub/API owns admission, hub scheduler, projections and handoff/restart/package/private-secret integration. Machine owns fence/receipts, stop, command/sudo and custody. UI owns shared confirm/status/cache. Agree fake capability and exact receipt before splitting. Update both API docs, affected coordinator/card rules, guide/index and moved Source references.
- Hub: `npm --prefix viewer test -- test/app-durable-lead-delivery.test.js test/app-uploads-archive.test.js test/app-live-restart.test.js test/app-lead-succession.test.js test/app-planning-split.test.js test/app-asides.test.js test/app-sudo.test.js test/app-private-secret-integration.test.js test/app-handoff.test.js test/app-handoff-import.test.js test/app-handoff-ops.test.js test/app-packages.test.js test/app-chat-wire.test.js`. Assert durable admission before an offline, blocked or held machine reply; hub kill/restart at commit and after remote completion; stale hold, replay, unsupported version, stale callbacks and duplicate acceptance; legacy Archive before fence delivery and an already-admitted legacy attempt with a lost reply and no marker; protected objects/callers and guarded disconnect; owned versus away member and concurrent in-flight package action; custody retention for uncertain exports, exact staged download retention across startup, error cleanup, and a failed active-thread retry, later successful publication superseding drained earlier attempts, and ordinary settlement of definitively rejected or landed exports, including a rejected retry that leaves an earlier unresolved attempt's checkout custody and package outcome pending, ownership-dependent package completion, uncertain or landed imports, final transcript copy retry, and no archived queue migration on reimport or Undo. Include an exact fake receipt and capability on new episodes.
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
| 3 | Retry an unresolved export at the same head with different file bytes, and fail publication. The first marker and file survive until its push is drained and the later export's exact bytes are available through Download. | review-round-6 |
| 2 | Archive the last outstanding package member during unresolved export. Resolve it as locally owned, then restart the hub before coordinator reconciliation. The package gains one Archive outcome and becomes eligible for closing without another member action. | review-round-3 |
| 1 | Archive a fatally ended Kimi session with a final complete record still in the source file. The record appears in the kept transcript before cleanup completes, or the source and retry metadata remain available while cleanup is outstanding. | review-round-2 |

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

**Input:** `cf85ccd5839d8a5ec6128173abe26d2660cb704b`. **Outcome:** unclean.

**Changed since Round 1:** Compare `b2f04d448852d9c541c5f9881fe7887b6e0f0cb5` with the input above. Specify the legacy admission fence, dispatched export, archive-only queue history and final transcript copy. Define old sudo request ownership, narrow recovery and reopen identity work, and document the assistant's legacy behavior.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

| Intent | minor | Saving export evidence handles a rare crash. | declined | A lost response alone is ordinary and can follow a landed push. The current in-memory export bytes at handoff.js cannot recover a download after restart. Retain a small durable record before dispatch. |
| Intent | minor | Reopen eligibility with retained work is unclear. | upheld | Make unresolved stop or ownership and shared custody block reopen. Disjoint retained data may remain in custody. |
| Intent | minor | Use elapsed time for older sudo requests instead of exact lookup. | declined | Helper limits are configurable and a waiting request can start before expiry. Time alone does not prove closure. Exact hub and spool ownership already exists. |
| Mechanics | major | Legacy Archive with a lost reply can leave no marker or accessible result. | upheld | Fence and drain handlers at machine admission, then inspect custody under the new fence even when there is no marker. |
| Mechanics | major | An export push rejected after dispatch has no release rule. | upheld | Confirm that the push drained and reconcile its exact outcome and remote ref before releasing custody. |
| Mechanics | major | An unresolved export can count as member Archive before ownership settles. | upheld | Use one ownership boundary for package status, finish stamps, reconciliation and closing eligibility. |
| Mechanics | minor | Ended Kimi copier can miss the final transcript record. | check-once-built | Check the final record or retained source and retry metadata on the built machine. |

### Round 3 — 2026-12-11

**Lanes:** claude intent, gpt mechanics.

**Input:** `5eacd3af96a0cc056b499d7874bdfb7752e4e440`. **Outcome:** unclean.

**Changed since Round 2:** Compare `cf85ccd5839d8a5ec6128173abe26d2660cb704b` with the input above. Specify the drain check for previously admitted legacy cleanup, settlement after a rejected export push, reopen with retained work, and package outcomes while handoff ownership is unresolved.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

| Mechanics | major | An exact rejection with an unchanged already-matching GitHub ref has no release rule. | upheld | Use the verified rejection and unchanged baseline as evidence the export did not change ownership. The unchanged ref alone proves nothing. |
| Mechanics | minor | Package completion can miss local ownership settlement after hub restart. | check-once-built | Exercise the archived member's settlement across restart and verify the coordinator sees a single outcome. |

**Follow-up handoff:** Split approved on card c1cc0861-926c-468e-87ca-c2a2ce7ec7a7. Stub posted as 22b60a09-9c36-4b4a-a4e0-c849f65daa29. Handoff complete.

- Title — Recover Archive after an interrupted handoff export
- Summary — The parent plan at docs/plans/archive-queued-messages/PLAN.md archives immediately and keeps the checkout while an already-dispatched handoff export is unresolved. Add automatic recovery from a lost push reply or hub restart, preserve the downloadable handoff file when the push landed, and settle local cleanup and package outcomes once ownership is known.
- Depends on parent — yes
- Commits — null
- Group — null

### Round 4 — 2026-12-11

**Lanes:** claude intent, gpt mechanics.

**Input:** `3e79eb469e0f513a2c3baac2ceb1c1777aa90c82`. **Outcome:** unclean.

**Changed since Round 3:** Compare `5eacd3af96a0cc056b499d7874bdfb7752e4e440` with the input above. Interrupted export recovery moved to the approved follow-up. Verify that the parent safely retains the checkout and settles ordinary export outcomes. Carry the package restart check.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

| Intent | minor | A bare marker loses the bytes needed for the follow-up. | upheld | Stage the existing validated download before dispatch and bind it to the exact export. |
| Intent | minor | Attention would otherwise imply a user-triggered recovery. | upheld | Describe the retained checkout and pending recovery without offering an action. |
| Mechanics | major | Error or startup cleanup can delete the staged handoff file before ownership resolves. | upheld | Protect exact staged bytes throughout the unresolved marker's lifetime. |

### Round 5 — 2026-12-11

**Lanes:** claude intent, gpt mechanics.

**Input:** `d75c562c35468001b38c283d550be46e71eba510`. **Outcome:** unclean.

**Changed since Round 4:** Compare `3e79eb469e0f513a2c3baac2ceb1c1777aa90c82` with the input above. Protect the validated export file before dispatch and throughout unresolved Archive. Describe the status without a new user action.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

| Intent | minor | A successful ordinary export retry can leave an older marker behind. | upheld | Allow verified later publication to supersede drained attempts from the same thread. |
| Mechanics | major | A rejected retry can overwrite ownership evidence for an earlier unresolved export. | upheld | Keep separate markers and staging until definitive per-attempt failure or superseding verified publication. An admitted Archive keeps custody while any prior attempt can affect ownership. |

### Round 6 — 2026-12-11

**Lanes:** claude intent, gpt mechanics.

**Input:** `5754b8b594296456f562f67fa1597e29670f9464`. **Outcome:** unclean.

**Changed since Round 5:** Compare `d75c562c35468001b38c283d550be46e71eba510` with the input above. Keep active-thread export retries separate until prior attempts are definitively settled or a verified handoff supersedes them.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

| Mechanics | major | Rejecting one retry could still classify the whole thread as locally owned. | upheld | Settle only the rejected attempt. Keep the checkout and package outcome pending until all ownership-affecting attempts settle. |
| Mechanics | minor | Same-head retry publication can expose the wrong download bytes. | check-once-built | Require exact later bytes to be available through Download before retiring earlier staging. |

**Decision:** Continue after the Round 6 check-in. Archive still moves the thread on the second tap. The remaining check concerns checkout protection when an in-progress handoff loses its result and a retry is rejected.

### Round 7 — 2026-12-11

**Lanes:** claude intent, gpt mechanics.

**Input:** `2f766f48384734eb7bfb7d21d48f527d19241e18`. **Outcome:** clean.

**Changed since Round 6:** Compare `5754b8b594296456f562f67fa1597e29670f9464` with the input above. A failed export settles only that attempt. Keep earlier evidence, checkout custody and the package outcome pending while any relevant attempt remains unresolved. Carry the same-head download check.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

| Intent | minor | The per-attempt rejection needs a specific package and custody assertion. | upheld | Require the targeted hub test to verify both the checkout and package outcome stay pending. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

| T1 | tricky — Durable machine Archive fence, stop evidence and custody | `machine/**` | Standard high, claude-sonnet-5-5 | wc-85af66abfc18-worker-8 | Exact Machine Spec command | done |
| T2 | tricky — Hub admission, recovery, warnings, projections, shutdown integration and fencing | `viewer/app/**` and `viewer/test/**` except T3, T4 and guide/API docs | Standard xhigh, claude-sonnet-5-5 | wc-85af66abfc18-worker-9 | Hub Spec command except the four T3 files | done |
| T3 | tricky — Save handoff bytes and resolve exact ownership and package effects | `viewer/app/handoff{,-ops,-import}.js`, `viewer/app/{packages,package-completion}.js`, four corresponding Node test files | Standard xhigh, claude-sonnet-5-5 | wc-85af66abfc18-worker-10 | Hub Spec handoff, handoff-import, handoff-ops, packages files, Check Once Built #2 and #3 | done |
| T4 | tricky — Existing Archive confirmation, status and browser cache | `viewer/pages/**`, exact three Browser Spec files, necessary browser-only helper files | Standard high, claude-sonnet-5-5 | wc-85af66abfc18-worker-7 | Exact Browser Spec command | done |

| T5 | tricky — Preserve sent and queued uploads | `viewer/app/archive-confirmed.js`, `viewer/test/app-archive-confirmed.test.js` | Codex direct (approved) | wc-85af66abfc18-sub-lead-2 | Exact Hub Spec and focused Archive suite | done |
| T6 | tricky — Keep Kimi transcript custody when discovery fails | `connectors/{contract.js,README.md,kimi/machine.js}`, `machine/lib/archive-confirmed.js`, `machine/test/service.test.js` | Codex direct (approved) | wc-85af66abfc18-sub-lead-2 | Exact Machine Spec and focused Kimi suite | done |
| T7 | tricky — Apply only current machine receipts | `viewer/app/archive-confirmed.js`, `viewer/test/app-archive-confirmed.test.js` | Codex direct (approved) | wc-85af66abfc18-sub-lead-2 | Exact Hub Spec and focused Archive suite | done |
| T8 | tricky — Stop labelling a removed checkout as retained | `viewer/app/archive-confirmed.js`, `viewer/test/app-archive-confirmed.test.js` | Codex direct (approved) | wc-85af66abfc18-sub-lead-2 | Exact Hub Spec and focused Archive suite | done |
| T9 | tricky — Capture remote checkout plan status before removal | `viewer/app/archive-confirmed.js`, `machine/test/service.test.js`, `machine/service.js` and API docs | Codex direct (approved) | wc-85af66abfc18-sub-lead-2 | Exact Machine Spec and focused Archive machine cases | done |
| T10 | tricky — Distinguish running members from stopped members with unsettled ownership | `viewer/app/packages.js`, `viewer/test/app-packages.test.js`, `viewer/app/chat.js` and `viewer/app/chat-cache.js` | Codex direct (revised approval) | wc-85af66abfc18-sub-lead-2 | Exact Hub Spec and focused Archive hub cases | done |
| T11 | tricky — Order legacy transport dispatch and follow-up with confirmed Archive | `viewer/app/threads.js`, `viewer/test/app-archive-confirmed-gaps.test.js` | Codex direct (revised approval) | wc-85af66abfc18-sub-lead-2 | Exact Hub Spec and focused Archive hub cases | done |
| T12 | tricky — Keep Claude transcript custody during failed discovery | `connectors/claude/machine.js`, `machine/test/service.test.js` | Codex direct (approved) | wc-85af66abfc18-sub-lead-2 | Exact Machine Spec and focused Archive machine cases | done |

| T13 | Clarify Archive command-card rules | `protocol/app/cards-lead.md` and moved guide sources | Codex direct (approved) | wc-85af66abfc18-sub-lead-2 | Focused protocol rules | done |
| T14 | tricky — Serialize export transport dispatch with Archive | Export path in `viewer/app/handoff.js` and handoff tests | Codex direct (revised approval) | wc-85af66abfc18-sub-lead-2 | Exact Hub Spec with export pre-send race | done |
| T15 | tricky — Keep package completion unresolved during uncertain carried ownership | `viewer/app/packages.js` and package tests | Codex direct (revised approval) | wc-85af66abfc18-sub-lead-2 | Exact Hub Spec with unresolved carried merge | done |
| T16 | Retain inaccessible Codex transcript for retry | Codex connector, machine Archive and service tests | Codex direct (revised approval) | wc-85af66abfc18-sub-lead-2 | Exact Machine Spec with Codex discovery probe | done |
| T17 | Stabilize the Firefox header offset Spec case | Thread header browser test and confirmed source if required | Codex direct (revised approval) | wc-85af66abfc18-sub-lead-2 | Exact Browser Spec plus focused Firefox checks | done |
| T18 | tricky — Transfer successful export cleanup to confirmed Archive at admission | Hub Archive, shared aside sweep, managed stops, gated retirement and machine admission | Codex direct (cleanup ownership approval) | wc-85af66abfc18-sub-lead-2 | Exact Spec commands and prepared, dispatched, lost reply and ordinary cleanup regressions | done |
| T19 | tricky — Order gated and live-restart cleanup with confirmed Archive | Hub restart lifecycles, shared cleanup dispatch, durable first-stop write and machine retirement admission | Codex direct (restart cleanup approval) | wc-85af66abfc18-sub-lead-2 | Exact Spec suites, eight held-transport hub cases and real unscoped machine drain | done |
| T20 | tricky — Fence successor activation and its initialization across confirmed Archive | Succession activation and ready updates, initialization send, machine succession fence and drain | Codex direct (restart ownership approval) | wc-85af66abfc18-sub-lead-2 | Exact Spec suites, held activation and reply, held initialization, machine activation and release, and ordinary succession | done |
| T21 | tricky — Fence the machine Enter effect after awaited initialization checks | Enrolled input and legacy restart input effect and receipts | Codex direct (restart ownership approval) | wc-85af66abfc18-sub-lead-2 | Exact Spec suites, held paste and Enter, admitted Enter replay, normal initialization, and legacy restart fallback | done |
| T22 | tricky — Fence ordinary legacy submits and audit all managed machine input effects | Machine submit and terminal write boundary | Codex direct (Archive input approval) | wc-85af66abfc18-sub-lead-2 | Exact Spec suites, held ordinary Claude and Codex probes, ordinary replay controls and shared terminal effects | done |

## Log

- 2026-12-11 — Started approved revision `a9f5b84e1` under approval `efdad957-e044-4f9d-ad08-e724029a0763`. Check Once Built #1 belongs to T1. Rows #2 and #3 belong to T3 with integrated rechecks.
- 2026-12-11 — Shared lane contract: versioned exact machine receipt, explicit stop then preserve, independent legacy drain and stopped evidence, and per-attempt push receipts with remote baseline. Browser admission and read-only chat projection share the incarnation and public status. Hub admission serializes handoff mutation dispatch without waiting on machine I/O.
- 2026-12-11 — T3 first attempt (self review) needs a fresh attempt at Standard high effort. Generic legacy push failure, publication verification by inspecting a candidate rather than the Download path, and the split same-head scenario left required ownership and custody proofs open. The replacement keeps the prior implementation and closes those proof gaps.
- 2026-12-11 — T2 first attempt (self review) showed atomic browser admission and a durable scheduler. Legacy cleanup still had a gap between its last fence check and dispatch, and late queue evidence and retained artifact checks were missing. The Standard high-effort replacement closes these integration gaps.
- 2026-12-11 — Sub-lead reran the first T2 Spec subset (242 passed) and first T3 subset (215 passed, 1 failed). The T3 failure was the earlier/later bytes equality assertion, so the replacement brief explicitly changes source bytes between retries.
- 2026-12-11 — T4 first attempt (self review) kept the shared confirmation and passed its reported browser gate. The replacement is required for uncertain successful responses, storage-denial receipt flooring and accurate retained artifact and attachment display. An isolated pre-integration smoke of the real browser and hub route passed on phone and desktop in Chromium and Firefox.
- 2026-12-11 — Hub and browser contract also carries verified retained checkout and readable file projections for the archived artifact and attachment labels.
- 2026-12-11 — T1 first attempt (self review) has Kimi final-copy evidence and a passing worker gate. The replacement closes unsafe release-first and reopen paths, proves prior child drain across restart, and handles a rejection at an already-matching remote tip as required.
- 2026-12-11 — Machine reopen adds a read-only exact-incarnation custody check before a new claim. The hub also identifies new aside requests by owning thread at dispatch.
- 2026-12-11 — T2 replacement passed the nine exact hub subset files (242 tests). Integration review found that a retained plan-directory symlink could escape the checkout and an old whole-record save could restore retired export markers. A focused Standard xhigh attempt addresses these and the browser read projections.
- 2026-12-11 — Choice: T4, browser: "Generation" in finding 2: no such field exists in the pages, so the floor is retired by a different incarnation only (`archive-floor.js`).
- 2026-12-11 — Choice: T4, browser: Floor storage copy keeps its 5 minute limit; only this document's memory copy is unlimited (`archive-floor.js`).
- 2026-12-11 — Choice: T4, browser: A receipt whose `incarnation` is absent while one was sent counts as incomplete; a missing one with none sent is accepted (`thread.js:1667`).
- 2026-12-11 — Choice: T4, browser: A receipt with a non-integer status revision is treated as malformed (`thread.js:1667`).
- 2026-12-11 — Choice: T4, browser: A file only checked during cleanup stays linked until `archive_available_files` stops listing it, whatever the phase; the hub owns that list (`thread.js:1519`).
- 2026-12-11 — Choice: T4, browser: `archive_available_files` entries must match the safe stored-name pattern; `kept_files` keeps its earlier unrestricted match (`thread.js:1517`).
- 2026-12-11 — Choice: T4, browser: The merged card's note moved from the button row to the `archive-ask` block above it (`thread.js:4375`, `thread.css`).
- 2026-12-11 — Choice: T4, browser: Retained-checkout label shows the path and keeps the branch in parentheses (`thread.js:4514`).
- 2026-12-11 — Choice: T4, browser: `expect.configure({ timeout: 15000 })` per spec file for the Archive sections rather than a config change, since `playwright.config.js` is outside the boundary.
- 2026-12-11 — T4 accepted (band: self): independently reran the exact Browser Spec command, 271 passed in Chromium and Firefox. Three visual captures enrolled at the accepted checkpoint.
- 2026-12-11 — T3 replacement passed its worker-owned checks and the combined draft passes the three core handoff assertions. Its Download and startup paths still automatically restore a failed publication from staging. Because the approved split expressly leaves interrupted download writes in custody for the follow-up, the Standard xhigh attempt corrects only that scope and the final machine reopen wire.
- 2026-12-11 — Choice: T2, hub: Incarnation = hash of thread id + created_at unless `_archive_incarnation` is set (archive-confirmed.js).
- 2026-12-11 — Choice: T2, hub: `archived_queue.files` are plain path strings from `[attached: …]` lines, like `stub_attachments`.
- 2026-12-11 — Choice: T2, hub: Queue entries counted/archived: non-internal, source not app/consultation/initialize/context, not restart_context/quiet.
- 2026-12-11 — Choice: T2, hub: Timer interval 2.5 s (2000 collides with an aside test that captures 2000 ms intervals); `hub.archiveAutoSchedule=false` test knob.
- 2026-12-11 — Choice: T2, hub: Stale-save rule: a higher `_archive_operation.rev` wins; late queued text in a stale save moves to history as `unsent`.
- 2026-12-11 — Choice: T2, hub: Legacy complete replay returns `{archived:true,…status}`.
- 2026-12-11 — Choice: T2, hub: Network failure to answer any hub→machine call marks the machine `offline` until its next answer of any status; never-answered is `unknown` with its own wording (`hub.js`, `archive-confirmed.js` warnings).
- 2026-12-11 — Choice: T2, hub: An unanswered status probe skips the legacy hold and the dispatch goes ahead; the hold needs an affirmative answer that the machine lacks protection (`threads.js`). I first refused the call instead, which broke existing aside/archive tests and is not what the brief asks.
- 2026-12-11 — Choice: T2, hub: Queue history rows carry a private version `v`; the greater version wins per row on stale merges (`archive-confirmed.js`).
- 2026-12-11 — Choice: T2, hub: A reopen is recognised only by a new `_archive_incarnation` with no operation and `archived !== true` (`archive-confirmed.js`).
- 2026-12-11 — Choice: T2, hub: `pending_cancels` is not cleared at completion; the existing aside cancel retry owns it.
- 2026-12-11 — Choice: T2, hub: A held command start is closed as `declined` (never reached the machine); a refused aside start retires the turn (`threads.js`, `asides.js`).
- 2026-12-11 — Choice: T2, hub: Late sudo/command outcomes are recorded on the card only after Archive (`cards.js`).
- 2026-12-11 — Choice: T2, hub: Retained-read containment demands canonical equality of the whole chain, not just "inside the checkout": a link that stays inside the checkout is also refused (`documents.js:32`).
- 2026-12-11 — Choice: T2, hub: A checkout that is itself a symlink is refused; a symlinked parent of the checkout is allowed because the checkout's `realpath` becomes the root (`documents.js:32`).
- 2026-12-11 — Choice: T2, hub: `availableFiles` excludes retracted file cards even though the files route would still serve them, because the Archive does not promise to keep them (`archive-confirmed.js:141`).
- 2026-12-11 — Choice: T2, hub: Queued attachments count only when their path is under `uploads/<this thread id>/`, so another thread's upload is never listed (`archive-confirmed.js:141`).
- 2026-12-11 — Choice: T2, hub: `archive_available_files` is limited to unreleased custody plus receipt-proven kept files; a durable private `preserve_started` mark on the operation is the release boundary (`archive-confirmed.js:823`). This adds one operation write (and one revision bump) before the first preserve dispatch.
- 2026-12-11 — Choice: T2, hub: `protectExports` leaves a record with revision 0 and no markers alone, so a first export written without a bump is not dropped (`archive-confirmed.js:323`).
- 2026-12-11 — Choice: T2, hub: No retired-incarnation list is stored; staleness of an older life is read from the operation's own incarnation (`archive-confirmed.js:350`).
- 2026-12-11 — Choice: T2, hub: A saved aside `dispatch` is never rewritten with `thread_id` (`asides.js:226`).
- 2026-12-11 — Choice: T2, hub: `viewer/app/archive-confirmed.js` (`protectArchive`, `mergeQueue`, new `asList` helper near `:387`): the stopped-session read, the `cancel_attempts` merge and both queue lists default to an empty array when missing or not an array; non-object queue entries are skipped. The settlement test now compares `Number(rev) || 0` on both sides, so a missing baseline revision is 0. The `cur.operation_id === prev.operation_id` identity test is unchanged and still exact; no other check was loosened.
- 2026-12-11 — Choice: T2, hub: Test: `viewer/test/app-archive-confirmed-corrections.test.js`, "an older or reconstructed operation record without its lists or revision never makes the guard throw". It stores an operation of `{operation_id, incarnation, complete, cancel_attempts: {…}}` (no lists, no revision), then saves a stale copy with a live session and a non-list queue (kept as stored, no throw); then the same operation at revision 1 (accepted against baseline 0, session stopped); then another operation id at revision 9 and the same id at a revision that is not newer (both refused).
- 2026-12-11 — Choice: T2, hub: Mutation checks (each broken once, test failed, restored): `stopped_sessions` read without a default, baseline revision without the zero default, queue list without the default, `prev.cancel_attempts` without the default, and operation identity loosened to `true`.
- 2026-12-11 — Choice: T2, hub: Validation after the change: exact nine-file chunk `exit 0`, `# tests 242 # pass 242 # fail 0`; archive set (`app-archive-confirmed`, `-gaps`, `-corrections`, `app-chat`, `app-snapshot`, `app-documents`) `exit 0`, `# tests 182 # pass 182 # fail 0`.
- 2026-12-11 — Choice: T2, hub: Choice: only the guard path was made tolerant; `applyReceipt` and `finalize` still assume lists made by `newOperation` (they run on operations this hub created).
- 2026-12-11 — T2 accepted (band: self): exact nine-file suite 242 passed, targeted hub/chat suite 170 passed, and retained path/projection plus document suite 11 passed. Legacy intake recorded no visual evidence; the comparison service refused checkpoint publication for the empty worker result.
- 2026-12-11 — Choice: T1, machine: Preserve gating: a preserve that widens stop scope is merged into the record (safe extension), marks the stop stale and answers 409. the 409 body is the generic `{error}` (no extra `stale` field). `machine/lib/archive-confirmed.js:request`.
- 2026-12-11 — Choice: T1, machine: `load` resets `stopped`, `legacy_drained` and the stop scope on an unfinished record so every restart gathers stop evidence again. a finished operation keeps its terminal receipt.
- 2026-12-11 — Choice: T1, machine: `released` replay: a preserve against an already released operation is not re-gated (it authorizes nothing new). new protective scope still resets the stop.
- 2026-12-11 — Choice: T1, machine: Known but unconfirmed sudo request (hub index or unsent spool): `holds` list (private), `attention`, and no checkout, upload or reopen action. a hub-named request that the ledger or spool attributes elsewhere is also held. A ledger entry nobody names stays ignored without attention. `archive-confirmed.js:cancelSudo`.
- 2026-12-11 — Choice: T1, machine: Reopen treats any retained session record, any manifest checkout that still exists, and an existing `uploads/<thread>` folder as overlapping (the reopened thread would reuse those names). kept files, transcripts and the manifest are disjoint. `archive-confirmed.js:reopenConflicts`.
- 2026-12-11 — Choice: T1, machine: Writer evidence for the archive ledger is path-based. push entries add the exact pid and start time. Scan excludes the machine's own children and zombies.
- 2026-12-11 — Choice: T1, machine: `claim-state` and export push `drained` is `false` when a previous run's push cannot be proven gone. the export push still runs and reports `drained: false` (documented extension of the agreed `drained: true`. the hub must treat anything but `true` as not drained). Reported to the sub-lead by message.
- 2026-12-11 — Choice: T1, machine: Handoff mutations after the fence are refused at admission only. an action admitted earlier keeps its place and runs.
- 2026-12-11 — Choice: T1, machine: A push that the child itself refused (non-zero exit, no signal or timeout) with a verified baseline is `rejected` even if the tip equals `sha`. `pushed` also needs either a zero exit or a changed remote that holds `sha`.
- 2026-12-11 — Choice: T1, machine: `rejected` still needs a successful fetch. a remote verified absent is `null` and equals only a `null` baseline.
- 2026-12-11 — Choice: T1, machine: Asides: an unknown id that the machine itself validates (a uuid) is recorded stopped. a malformed id counts as never started only for the exact `invalid turn_id` refusal. everything else stays pending. Verification also checks the process table for the turn marker.
- 2026-12-11 — Choice: T1, machine: Aside admission is registered at `AsideTurns.start` entry (before the serialized queue) so a fence sees it. replay of an already admitted turn is still answered.
- 2026-12-11 — Choice: T1, machine: `settled` in the test helpers now needs `legacy_drained` as well as `stopped`.
- 2026-12-11 — T1 accepted (band: self): exact six-file Machine Spec command 298 passed. A separate final Kimi transcript test passed, including the retained exact source and retry metadata path. Empty visual evidence intake was recorded and checkpoint publication received the existing comparison authority refusal.
- 2026-12-11 — Choice: T3, handoff: Removed `settlePublication` and the "healable" early-report path instead of leaving them unused (handoff.js, handoff-ops.js).
- 2026-12-11 — Choice: T3, handoff: Kept the `pushed: {drained}` stamp, written in the same save as `handed_off`. it now records the reply's own `drained` value, and nothing reads it automatically (handoff.js :461).
- 2026-12-11 — Choice: T3, handoff: An undrained versioned success is accepted (it names this exact push) and publishes, but retires only its own marker. this follows the sub-lead's message after T1's confirmation (handoff.js :290, :483).
- 2026-12-11 — Choice: T3, handoff: A failed write, rename check or save leaves any candidate `.new` or published file in place (not deleted). the sweep keeps them while a marker is unsettled (handoff.js :551-562).
- 2026-12-11 — Choice: T3, handoff: For an archived or fenced record the success apply skips held-message drop, aside close and cancel, and session stops (handoff.js :456, :462, :487).
- 2026-12-11 — Choice: T3, handoff: "Exact `{ok:true}`" is an object with exactly one key, `ok === true`. an extra key is refused (handoff-ops.js :102).
- 2026-12-11 — Choice: T3, handoff: `reopen-check` is sent from `reopenGate` before the operation record exists, and again from `claim` only for a retry without a claim commit (handoff-ops.js :112, :379).
- 2026-12-11 — Choice: T3, handoff: The two-field identity on `fast-forward`/`set-branch` is sent both for an explicit reopen's own checkout writes (from the operation's stored identity) and for archive-mode settlement (from the fresh fence) (handoff-ops.js :58).
- 2026-12-11 — Choice: T3, handoff: An explicit reopen whose Archive identity is absent from the fresh record stops with a 409 and sends nothing. a different fence routes the operation through Archive (handoff-ops.js :76, :78).
- 2026-12-11 — Choice: T3, handoff: A machine or transport error on `reopen-check` becomes a 409 carrying the machine's message. an admission refusal keeps its own message (handoff-ops.js :95).
- 2026-12-11 — Choice: T3, handoff: `packages.js` tolerance covers all five unguarded `.sessions` reads, though only `notify` is driven by a test.
- 2026-12-11 — Choice: T3, handoff: Tests that flip an active record to Archived mid-test take the fence incarnation from T2's `incarnationOf` when that module exists, else a fixed string (`app-handoff-ops.test.js:718-719`, `app-handoff.test.js:741`). R22 bumps `_handoff_export_revision` where it removes a marker.
- 2026-12-11 — Choice: T3, handoff: The typed machine double is duplicated in the ops and import test files because a shared helper is outside the boundary.
- 2026-12-11 — Choice: T3, handoff: Attempt 2 choices that conflict with the above are replaced: the "failed publication after `handed_off` is saved relies on staged-bytes Download plus `settlePublication`" choice no longer holds.
- 2026-12-11 — T3 accepted (band: self): exact four-file worker checks 246 passed. Integrated Hub Spec suite passed 488 tests. The integrated targeted run passed Check Once Built #2 and #3 and the direct rejected-retry custody/package assertion. Empty visual evidence intake was recorded and checkpoint publication received the existing comparison authority refusal.
- 2026-12-11 — Integration preserves completed Downloads only when their exact bytes are readable, including a verified complete pending file with a failed rename. The hub uses one export mutation revision guard, filters published binding details from public JSON, and recognizes a positively removed checkout at reopen. The machine matches the next incarnation on a retired fence replay.
- 2026-12-11 — Exact integrated checks passed (hub 488, machine 298, browser 271). The browser fixtures now use the hub list incarnation, and a cached older incarnation cannot clear a newer Archive receipt. The three Check Once Built rows and the rejected-retry custody case passed.
- 2026-12-11 — Independent verification 1 of `7567ac1e9` passed all exact Spec suites and found six additional gaps. Remediation is recorded in REMEDIATION-1.md. The verifier’s three browser captures were enrolled.
- 2026-12-11 — The user approved one-time direct remediation on card `ef4a21dc-76e7-4fac-b094-deccaa14dfdb`. T5–T10 are integrated. Exact Spec reruns passed (488 hub, 299 machine, 271 browser). Targeted Archive, Kimi and handoff ownership checks also passed.
- 2026-12-11 — Independent verification 2 passed the exact Spec suites and all Check Once Built rows. Four remaining normal-use gaps are recorded in REMEDIATION-2.md. Remote plan status and away-member warnings use their existing task IDs. Legacy dispatch and Claude discovery are new findings. Four browser captures were checkpointed.
- 2026-12-11 — The user approved direct repair and any later eligible in-scope remediation on card `0a539988-ff2f-4e97-98bc-5d16b55f9a83`. T9–T12 are integrated. T9 and T10 have used two fix attempts. The four new regressions passed, and the integrated exact Hub, Machine and Browser Spec commands passed.
- 2026-12-11 — Independent verification 3 passed the second-attempt T9 and T10 checks. A later legacy aside cancellation fell outside T11’s first fix. The command-card rules also needed to distinguish the two Archive paths. Both findings and the authorized direct scope are recorded in REMEDIATION-3.md. Three browser captures were checkpointed.
- 2026-12-11 — The authorized second T11 fix and first T13 fix are integrated. Both follow-up cancellation regressions failed before the repair and passed afterward. Exact Hub, Machine, and Browser Spec reruns and focused Archive and protocol checks passed.
- 2026-12-11 — Independent verification 4 reproduced T10 and T11 after their second fix attempts. Both were escalated to the lead. Four additional findings are recorded in REMEDIATION-4.md. The full run awaits a clean independent verdict.
- 2026-12-11 — The user approved the bounded invariant revision on card `c74a271d-6553-41fa-80a8-8ccc6d2e5c7c` after the T10/T11 escalation. Direct remediation covers those revised findings and T14–T17. Recheck independently before the full run.
- 2026-12-11 — The six revised invariants are implemented and their exact Spec and focused checks pass. Round 5 is an independent check before the required full run. See COMPLETION.md and REMEDIATION-4.md.
- 2026-12-11 — Independent round 5 passed the exact Spec commands and required custody scenarios. It found that an already successful export can still send follow-up aside DELETEs after Archive commits. The revised dispatch invariant is escalated to the lead with the exact failed probe in REMEDIATION-4.md. The implementation is parked and the full run has not started.
- 2026-12-11 — The user approved unified cleanup ownership on card `fa80c758-416e-4d29-a05b-4b4b2efe5f56`. The direct repair and exact Spec and focused checks passed. Independent round 6 checks the revised invariant before the full run.
- 2026-12-11 — A wider picker run exposed outdated mock entry points in four aside integration checks. The corrected fixtures pass all 55 focused checks and preserve the same product implementation. The independent candidate now includes both fixtures.
- 2026-12-11 — Independent round 9 checked the exact fixture-inclusive candidate. The exact Spec commands, original export cleanup race and all required custody scenarios passed. Ordinary gated retirement and two live-restart paths bypassed the cleanup boundary, and the initial live-restart stop delayed Archive admission. Evidence is in REMEDIATION-4.md. The build is parked under the cleanup approval's stop rule before the full run.
- 2026-12-11 — The user approved the bounded restart cleanup repair on card `b487d525-26da-4c00-b688-47c3abfc851f`. The shared prepared gate covers ordinary gated and live-restart cleanup. First-stop intent and project guards remain in the local commit. Machine fallback admission uses the validated thread and session identity.
- 2026-12-11 — The restart cleanup repair passed the three exact Spec commands and focused restart, custody and protocol checks. The prior implementation reproduced the blocked confirmation on the new initial-stop test. Full verification proceeds on the integrated candidate.
- 2026-12-11 — Independent round 10 passed all four restart cleanup scenarios, the exact Spec commands and the required custody scenarios. It reproduced a separate gated activation after confirmed Archive returned `202` and after the machine fence was durable. The build is parked under the approval's stop rule. The exact evidence is recorded in REMEDIATION-4.md.
