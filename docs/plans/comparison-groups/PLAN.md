---
slug: comparison-groups
status: verifying
created: 2026-12-09
---

# Group built-versus-mockup comparisons

**Idea:** [IDEA.md](IDEA.md)

## Open Questions

None pending.

## Watch List

None pending.

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Use Thorough planning | Cover the comparison view and the report and media lifecycle together. | user |
| 2 | Confirm the scope in IDEA.md | Group shared build and verification evidence without changing task acceptance or the verification decision. | user |
| 3 | Carry forward the two approved comparison mockups and the parent review's comparison decisions | The parent implemented the shared design foundations and passed the comparison work to this thread. | adopted |
| 4 | Follow the two approved files for layout at the reference sizes | Both show side-by-side panes with the screen list below. Stack the panes only when the available width makes them hard to use. | defaulted |
| 5 | Save the complete report set at the existing sharing point and keep capture custody on the source machine | Restart can recover a report even if individual delivery had yet to begin. | defaulted |
| 6 | Carry settled comparisons in handoff v6 | A receiving machine can recover the exact committed mockup and show when screenshot bytes are available locally. | defaulted |
| 7 | Checkpoint sharing on the source machine and deliver reports independently | Pending files, invalid pairs and hub delivery cannot hold up task merge, verification triage or ready sibling reports. | review-round-1 |
| 8 | Use actual task and attempt labels in the byline | The approved mockups show example copy. Real labels distinguish reports from the same check or commit. | review-round-1 |
| 9 | Reserve a stable worker result receipt before the first relay or copy | Retrying after a lost acknowledgement preserves one result and one set of screenshots. | review-round-1 |
| 10 | Keep a trusted local mockup binding when a handoff omits a nonportable reference | Omission describes what can travel. A different asserted reference still conflicts. | review-round-1 |
| 11 | Settle permanent pair refusals automatically after sharing | A correction during report preparation is optional. A refusal cannot keep the prepared Built screenshots out of chat. | review-round-2 |
| 12 | Derive the worker result retry key from its authenticated attempt and committed report identity | A worker can rerun the same command without generating, storing or remembering a key. | review-round-2 |
| 13 | Release the closing fence when the operation leaves the thread open | An interrupted archive or handoff cannot strand new comparisons. | review-round-2 |
| 14 | Split archive and handoff into the dependent follow-up approved on card `d9e7ae1c-3095-447f-aab9-fa02f843ea40` in Round 3 and confirmed on card `fdae3bd5-9df3-499a-9852-4ad18813e39c` | This thread delivers comparison groups for build and verification chat, including receipt retries and missing-file fallback. Decisions 6, 10 and 13 and the boundary findings move with the follow-up. | idea-change |
| 15 | Bind new group admission to the thread's local run and save Built cards with their sharing sub-lead and upload name | Ended or replaced build sessions can finish enrolled deliveries while the same thread run is open. Existing archive and handoff readers continue to handle the screenshot cards. | review-round-4 |
| 16 | Carry the thread's local run ID on authenticated machine launches | The machine can check custody and sharing requests without accepting a run ID from the caller. | review-round-5 |
| 17 | Finalize screenshot files in the archive-readable location before group admission | A published card always names bytes that the existing archive code can keep. | review-round-5 |
| 18 | Keep attempts already launched without the comparison binding on the existing screenshot path | Existing builds can finish sharing screenshots without registering with the hub mid-build. | review-round-6 |
| 19 | Keep private comparison files outside the ordinary image and file copy path | The stored screenshot can be published only through its own report's comparison receipt. | review-round-6 |
| 20 | Discuss the review check-in for Round 6 (card `1b297eb2-f042-4790-876c-8bd6b041ccd7`) | Pending follow-up choice for Round 6: review the revised chat plan as written or leave it paused. | user |
| 21 | Review the revised chat plan after Round 6 (card `928e1a47-c8a7-4aff-bb69-f3391b698254`) | Continue review of the screenshot privacy changes and the existing sharing path for builds already running during an upgrade. | user |
| 22 | Pin screenshot mode to the approved build within its thread local run | Replacement sub-leads inherit the build's mode. The ordinary launch version gate remains authoritative. | review-round-7 |
| 23 | Apply the protected machine-state source guard across all machine card copy paths | Credential and comparison storage stay private even when an ordinary upload is requested. | review-round-7 |
| 24 | Bind screenshot mode to the saved Start building press and recover unanswered launches without starting a new session | Account waits and upgrades cannot switch the screenshot workflow or bypass the launch version check. | review-round-8 |
| 25 | Validate provider credential and project-folder boundaries against the opened upload source | All upload copy paths enforce the applicable access check on the file they actually read. | review-round-8 |
| 26 | Advance the capped review candidate `90cae46ccf8b3fd6a149baceef9802e52f1ed4b2` to build approval (card `dcd71eaa-6a8f-4485-aa16-1b7a84f00505`) | Carry Check Once Built 1, 3, 4 and 5. Start building still needs a Ready check and an explicit press. | user |

## Spec

At the existing screenshot sharing step, queue one comparison row for each passing task or planned-verification report with screenshot evidence. The row keeps its screens and original report label together through retries and restart in the originating thread. The reader can select a screen, compare the two available halves and reopen the exact evidence later. This implements the confirmed chat scope and the chat and publication portions of the parent comparison decisions and Review Rounds 1–4. Decision 14 assigns the archive and handoff portions to the follow-up. Read with `fe4d80e22:docs/plans/mockup-replies/PLAN.md:62–81,97–105`. Designer publications, the Mockups overlay, design agreement, task acceptance and verification decisions keep their existing contract.

### From report to chat

```mermaid
flowchart TD
  A["Worker or verifier reports evidence"] --> B["Save the screenshot source before cleanup"]
  A --> C["Deliver the result to the sub-lead"]
  B --> D["Keep captures private while the report is prepared"]
  C --> E{"Does the report reach the existing sharing step?"}
  E -- "Yes" --> F["Save all eligible reports on the machine"]
  E -- "No" --> G["Keep unshared evidence out of chat"]
  F --> H["Continue task merge or verification triage"]
  D --> I["Copy available screenshots"]
  F --> J["Deliver each report when its files are accounted for"]
  I --> J
  J --> K["Show one group with the selected Built and Mockup"]
```

### Mockups

| State | Approved parent artifact | Size |
|---|---|---|
| Phone | [mockup-compare-phone-v3.html](../mockup-replies/artifacts/mockup-compare-phone-v3.html) | 390 × 844 |
| Desktop | [mockup-compare-desktop-v3.html](../mockup-replies/artifacts/mockup-compare-desktop-v3.html) | 1440 × 900 |

### Comparison in chat

At both reference sizes show adjacent Built and Mockup panes with the screen list below, as drawn in both approved artifacts (line 15). Stack Built first when narrower effective width makes adjacent panes illegible. Show the selected name and position, byline (“Build · T3” or “Verifier · attempt 2 · verifier 1”), optional public summary, selected observation and per-screen status. Mount only the selected pair. A Built-only entry has one pane. A named unavailable half shows a short reason and retry for temporary failure. Keep the other half and screen controls usable.

Reuse the shared named list. Omit it for one screen. Wrap names and distinguish similar labels with device/state, then dimensions or a safe file label. Bound long lists with internal scroll. Use labelled native controls, visible focus, selection indication, Tab/Shift+Tab, Enter/Space and a concise announcement. Focus the selection and scroll inside its list. Preserve selected IDs, unchanged mounted media and reading anchor through polling, paging, media loads and retry. Reserve known preview sizes.

Use the existing screenshot zoom and sandboxed mockup full-size surfaces and labelled actions for each available side. Preserve downloads and spot comments. Serialize the exact mockup file, size and point/rectangle in its CSS pixels. Key inline drafts by occurrence, entry and exact file/card. Preserve full-size and standalone drafts, verbatim sent history and send restrictions. Cancel gestures on unmount. Return to the exact row and entry, including off-page. Keep both existing standalone picture URL forms and use existing keyboard/focus behavior for any modal actions. See `viewer/pages/thread.js:1383–1384,3188–3230,4017–4041`, `viewer/pages/picture.js:78–118,123–152` and `protocol/app/lead.md:1522–1528`.

### Report identity and evidence

Use the saved hidden result card ID and bind it to thread ID, thread local run ID, reporter role/session/start attempt and checked revision. The local run is `thread.local_run_id`, changed by Advance. It outlives a build sub-lead instance. Carry it on the hub-authenticated launch for each participating sub-lead, worker and verifier, and persist it with the machine's session record before the session can report or checkpoint. Use only that authenticated binding. For planned builds, bind screenshot mode in the same durable write that records the accepted Start building press, before any launch or account wait. Key it by thread ID, local run ID and exact approval card ID. Do this for both direct and delegated planning. Waiting and unanswered session records carry that exact binding and launch identity. At dispatch or resume check the saved approval remains eligible under the current plan gates. Refuse a superseded reservation without retargeting it to a later approval. Replacement sub-leads and the build's workers and verifiers inherit this build identity and mode. A pre-upgrade or imported build already started without a matching mode record keeps standalone mode. A pre-upgrade accepted approval already waiting for a first answer also keeps standalone mode.

Separate recovery of a launch receipt from provisioning a session. Before treating a build as fresh, reconcile every matching unanswered start by an authenticated read-only lookup using the saved thread, role, session identity and launch attempt. Verify the exact identity of a found receipt or in-progress launch. Reuse it with its original mode and never create a second session while the outcome is unknown. A missing or unavailable lookup alone cannot upgrade an existing build's screenshot mode. If the original never started and a new provision is eligible, retry with the saved identity and mode. Apply the existing version gate to all new provisioning, including each transport retry. For the updated path the machine checks the expected hub version before creating a checkout or starting the CLI, after checking for an exact existing or in-progress launch. If the installed machine cannot support that guarded provision, recover only a matching existing receipt or wait for a compatible service. Receipt recovery itself works while versions differ and never provisions. A genuinely new build chooses comparison mode only under a fresh eligible press in the current local run with supported software. A build that already started using standalone cards keeps its existing sharing, cleanup and missing-mockup behavior. Never re-enroll a standalone report or fall back to standalone because an enrolled comparison is delayed. A stale or unbound session cannot create a comparison checkpoint. The local checkpoint of a comparison-enabled attempt works without a fresh hub lookup. Workers additionally bind the task ID and its successful result to that worker's acceptance instance. For planned verification record a round ID and displayed attempt number before launching the roster. Bind each child attempt/slot and checked revision to that round. A blocked slot replacement is explicit and takes a new child/result ID. Seal the final roster at sharing. Use full trusted SHAs from launch/result records, with alias-to-SHA maps for multi-repo. Same-commit reports and replacement attempts keep distinct IDs. Replay uses the original result ID. Expose it in the owning starter's private notice/status. Other verifiers keep their existing workflow. See `viewer/app/cards.js:68–82,719–726` and `viewer/app/sessions.js:512–524,539,689–738,2436–2459`.

Use a bounded optional versioned attachment on worker results and the same structured entries in a delimited section in the verifier's final report. Parse after the existing provider reader selects the report. Each ordered entry has a report-local ID, screen name, optional device/state, screenshot path or explicit capture failure, optional exact mockup and structured observations. For a worker result with comparison evidence, the source machine derives the retry key from thread ID, thread local run ID, authenticated worker start attempt, task, report path and full committed revision. Use the committed revision and repo identity per alias for a multi-repo report. Reserve the original result delivery ID, canonical payload and intake jobs in one durable write before relay or copy. Resubmitting the same report through the same command reuses the receipt. Reject conflicting payload under that key. A distinct committed report revision or replacement worker has a distinct identity. Bind custody to the authoritative hidden result ID at hub acceptance. The hub retains the scoped key and result ID for the thread lifetime, including when the generic delivery window rolls over. Legacy result submissions retain their existing behavior. Give each report and entry opaque public IDs. Record available screenshot dimensions and trusted mockup dimensions. Preserve valid screenshots if optional comparison fields are malformed.

For a named pair show “N gap(s)” for distinct tagged GAP IDs per screen, “Difference reported” for other explicit differences, “Matches” for an explicit match without contrary observations, or “Unreported”. Tag existing verifier GAPs with report-local IDs and one or more entry IDs without changing verdict syntax, writing a duplicate finding or altering triage. Built-only entries have no badge. Missing media does not change the report evidence. A public summary and entry notes come only from explicit sub-lead input. Never quote private GAP text or infer a match.

For old reports use the exact ordered screenshot list with IDs assigned once by result ID and ordinal. If unable to parse an old layout, the owning sub-lead supplies its explicit list at intake before cleanup. Legacy named pairs are Unreported. A report with no evidence gets no row. Reported losses and failed captures get unavailable entries. Existing standalone cards retain their original rows and links. See `protocol/app/worker.md:67–77`, `protocol/app/verifier.md:92–97` and `protocol/app/sub-lead.md:344–359`.

### Exact mockup identity and reads

Prefer the exact same-thread member ID recorded by the agreement or named in the report. Persist member identity, plan, directory, name and dimensions independent of gallery current. A well-formed missing/deleted/retracted historical member or unreadable file leaves Mockup unavailable. A known foreign ID, wrong kind, malformed/path-escaping reference or conflicting asserted metadata is a pair refusal identifying the entry. Keep Built independently and never substitute a similarly named screen.

Bind legacy `{artifact|graph,width,height}` to the trusted primary plan from the report's build context at intake. Use the indicated directory. For the old bare graph input only, canonicalize to the same name in artifacts once when graphs is definitively absent and the exact artifact exists. A timeout or failure keeps the exact graph target. Explicit paths and resolved refs never switch directories. Current slug and gallery selection do not retarget history.

Reuse the authenticated member resolver and strict lower-level HTML reader for saved legacy refs through a thread/entry route. Resolve the owning primary repo locally or through the authenticated machine reader, using its checked SHA/ref and never a composite head or another member's checkout. Use a committed source when known, otherwise the bound live worktree under immutable mockup naming. Persist the exact resolved content identity and require a match on later reads. Keep strict path, regular blob/file and size checks. Missing, purged or temporarily unreachable media affects that half only. Standalone cards keep their old routes. See `viewer/app/cards.js:281–286,382–402`, `mockup-files.js:11–57`, `remote-plan.js:7–19`, `multi-repo.js:8–14,35–36`, `routes.js:1044–1050` and `machine/service.js:97–107,125–166`.

### Custody and sharing checkpoint

1. Copy report screenshots privately on the source machine into storage outside disposable worktrees and TMPDIR. The machine preserves the registered capture roots for in-scope reporters from report intake through custody settlement. Enroll structured entries at worker report submission or verifier final-report selection. For a legacy report that needs interpretation, retain the roots while the starter can provide its list. End that hold at the first of the starter's disposition, the existing sharing step, closing or abandonment of the attempt, or 24 hours from report intake. At sharing, a known capture with an unreadable source becomes an unavailable entry. If the legacy report has no identifiable capture, record the unparsed evidence privately and follow the no-evidence rule. A verifier attempt that ends without reaching sharing stays private. Deliver the existing result or report notice on its existing schedule. Copy work and retry stay independent of report delivery, task merge and verifier triage. Hold only destructive cleanup of the source worktree and TMPDIR, including after ordinary stop, replacement or process exit. Release each hold after the source is copied or has a recorded terminal unavailable disposition. When an accepted worker's Worktree Remove request passes the existing stopped and merged checks and custody alone is pending, the machine journals a cleanup job scoped to that exact worker and member worktrees. The machine retries it after settlement and after restart without the sub-lead. Recheck identity, stopped state and the existing merged safeguard before removal, including partially completed multi-repo cleanup. Preserve the ordinary refusal if a safeguard fails. Lead-started post-verification follows its existing workflow.
2. Use the reporting session's registered worktrees/member worktrees, session TMPDIR and own managed capture directory. Reject sibling/host paths and escapes. Verify supported image type, regular file and 25 MB limit on the opened source. Reuse upload reservation and keep storage. Journal the immutable report/entry source and handle, with recoverable reservation and atomic write/rename. Lost acknowledgements and restart reuse the same bytes and receipt. Before any relay claims Built is available, atomically finalize the complete file under its stable basename in the existing archive-readable uploads directory. A finalization failure leaves the entry pending or explicitly unavailable. Reserve a comparison basename namespace that ordinary uploads cannot produce. Keep partial copies private. Share protected-source validation across the machine's ordinary image, file and comparison copy paths. Reject private machine state, including configuration, session data, spools and comparison custody, staging, finalized and kept objects. Also protect configured credential files and machine-managed default and named provider account credential files and roots outside the state directory. Derive them server-side from the supported connectors' own account resolution and the service's configuration. Apply this across providers regardless of which account requests the copy. Preserve authorized worktree roots and the exact managed capture files the service exposes for screenshots. Do not treat a managed screen directory's other state as an upload source. For state-directory exceptions use the session's authorized roots and capture records, including the subordinate report sources authorized for the sharing sub-lead's existing standalone flow. Resolve source identities independently of the caller's path or filename extension. Reject protected objects reached by an alias. Open the source once and apply both private-source exclusion and any role-specific containment check to the same regular file descriptor used to copy. In particular the existing project-lead own-folder rule applies inside both ordinary copy paths, using the authenticated project root and the actual opened source. Reuse the existing state-directory protections without weakening them. A refusal exposes neither the protected path nor its contents. For a basename in that namespace, the hub's generic files route and any preview or download route require an authorized published card binding before reading from the machine. The machine upload read remains hub-authenticated. The namespace check also covers a name absent from the hub's card table, so a finalized but uncommitted file is inaccessible. Archive can use the final basename as soon as the group commits, without waiting for the machine's acknowledgement. Retain finalized files for enrolled, nonterminal reports while the thread is open. Clean abandoned intake and unreferenced copies under the existing cleanup policy.
3. At the existing passing-task screenshot step, submit the accepted report to the source machine's local journal. At the existing all-verifiers-returned step, submit the entire eligible set, including no-evidence dispositions, in one local journal write before delivery of any batch. Record original report and attempt IDs, checked revisions, ordered entries, pending or settled custody slots, requested pair or withdrawal, public fields, sharing time and report order. This write enrolls the complete set for delivery. A handle may settle later and the pair can still be unchecked. The checkpoint receipt confirms the local write. Hub acknowledgement, copying and pair validation are outside the critical path for task merge and verifier triage. Retry an uncertain local receipt by the same checkpoint key. A confirmed local write failure is visible in the workflow's evidence status, with the source retained for an exact retry where possible. It does not change the task or verification decision. Only a successful sharing checkpoint authorizes delivery.
4. On restart query the source machine's journal privately by original attempt and reconcile every checkpointed report, including those whose individual dispatch never started. Close interrupted uncheckpointed attempts, including their late results, without publication. Keep the existing fresh-attempt and verdict rules. Task recovery reuses the original accepted instance while an unaccepted result remains private.

See `protocol/app/sub-lead.md:42–62,234–242,344–359`, `machine/service.js:715–729,769–786,2145–2160`, `machine/lib/tmp-cleanup.js:355–375` and `viewer/app/state.js:527–547`.

### Delivery and durable outcomes

- Expose private evidence status and intake, and `card.js publish-comparisons <json-file>` for the active build sub-lead's local sharing checkpoint. The machine authenticates the submitter, binds the checkpoint to the authenticated sharing sub-lead, thread local run ID, report attempts, reporter set and entry sources. Reuse existing machine lifecycle admission checks. It derives one delivery batch per report. Reconcile from the journal on restart or periodic work, including when the submitting session has ended or missed the local receipt. Relay with the owning machine's existing authentication. The hub verifies the owning machine, thread ID, local run ID and report membership and that the relay attests to a checkpoint admitted by the active build sub-lead. The machine rejects new checkpoints or changes from ended or wrong-role sessions, planning assignments and another thread local run. An enrolled relay remains eligible when its sharing sub-lead ends or is replaced in the same thread local run. A batch request cannot replace an enrolled batch. Require explicit comparison support and distinguish a local checkpoint receipt from the hub's final publication receipt. Keep legacy image delivery independent.
- During report preparation the active sub-lead may check a pair and correct or withdraw it under the same report and entry IDs. This optional check returns the exact refused entry and never delays the sharing checkpoint. After enrollment, validate each report independently and settle permanent refusals or withdrawals as “Mockup unavailable” immediately, without waiting for a correction. A temporarily unreadable exact authorized mockup keeps its binding and uses the retryable read state. Keep Built and all unaffected entries. Finalize a pending copy with its stable handle or explicit terminal loss. Seal the report's delivery payload before the first relay, then retry it exactly. At admission the hub settles any late permanent media or pair refusal as an unavailable half in the same transaction, without storing the invalid reference in public data. A structural authorization or identity conflict refuses the request as a whole. Record the exact refusal and retain the authoritative local record. Store pending transport/copy outcomes separately from terminal media loss and publication. A delayed file or lost acknowledgement stays accounted for.
- A finalized report commits its full group, available Built image cards, entry aliases and terminal receipt in one hub transaction. Use stable card IDs allocated by report and entry, or preserve an already assigned exact screenshot card ID for a known group entry. No partial row, orphan card or duplicate publication after lost response. Exact replay returns original group/entry/card IDs, time/order and outcome even after worktree removal, later reports, frozen/archived state or replacement. Reject changed payload under that key. Keep receipt identity for the thread lifetime, independent of the generic last-500 deliveries. Retry pending reports independently in durable order and allow a ready sibling report to appear while another waits. A terminal partial/failed-media report returns per-entry reasons and displays the available evidence and explicit unavailable slots. Use the same hub thread lock as Archive, Export and Advance for new admission, from reading the current thread and checking archived/frozen state and matching `local_run_id` through group, card and receipt commit. Release the lock before awaiting media, delivery or retry work. The normal lifecycle operations do not wait for pending comparison relays. A comparison already committed before Archive takes the lock is included in its normal keep snapshot. Exact replay of an accepted receipt stays read-only after archival, freeze or replacement. Preserve the existing loose-image spool workflow.
- `machine/service.js:5009–5021` provides the explicit gallery receipt pattern; `:5081–5116,3645–3720` shows why the ordinary card spool is insufficient. `viewer/app/gallery.js:151–166` checks caller and replay, and `viewer/app/cards.js:290–308` has the rolling delivery deduplication. Reuse thread-save and authentication plumbing, with comparison-specific authorization, records and reconciliation.

### Order, paging, links and public data

Project one `comparison:<group-id>` row before slicing the 50-row pages. Sort by saved checkpoint sharing time, keeping ordinary tie order, then parent design order, then saved comparison sequence and roster order. Delayed publication backfills that position. Keep grouped Built cards for Files/picture and suppress their independent chat rows. Compact and full/fallback use the same projection. Fingerprint order, visible fields, targets and availability. Append preserves the prefix revision. Backfill or a changed prefix reconciles around a surviving anchor and discards stale responses.

Resolve row, exact entry and grouped Built card targets before paging. Off-page targets and picture return select the exact entry. An exact missing/retracted target reports its state. Bare group targets use saved selection or the first entry. Keep full card lookups and Files metadata independent of visible pages. A linked mockup retains its original design navigation home.

Allowlist public labels, captions, IDs, status/counts, dimensions, order and authorized actions in chat, compact/full cache and fallback, Files, picture and poll/list. Keep local paths, tokens, sessions, raw GAP IDs and content, report/commit metadata, custody bindings and receipts private. Only a published, verified association enables access to comparison media. Allow only bounded public text under existing credential guards. Keep named mockup identity for picture/comments. Preserve hidden result and sent-comment filtering. `wc.js session history` stays with its existing human/lead and decision contract. See `viewer/app/compact.js:70–81,129–187`, `chat.js:454–502`, `chat-cache.js:21–35`, `history.js:30–47`, `routes.js:1156–1171` and `viewer/pages/thread.js:260–317,1409–1416,1716–1725`.

### Existing archive and handoff behavior

Store each available Built screenshot as an ordinary image card with the authenticated sharing sub-lead as its saved `session` and the published upload basename as its `file`. Include a useful screenshot title for old readers and exports. Use the reporting role only in the group byline. The existing archive keep list uses those image card fields. Apply the existing import cutoff and replacement retractions to comparison projection. After Advance, old comparison rows are absent from active chat and screenshot titles travel through the existing title-only history. Direct targets to retracted entries use the existing unavailable-target response. Preserve the existing handoff format. Private journals, source paths and upload pointers stay out of exports. The approved follow-up owns comparison-specific boundary recovery, structured handoff and retention guarantees. See `viewer/app/hub.js:229–240,503`, `viewer/app/threads.js:613–619`, `viewer/app/handoff.js:94,117–121,258–263` and `viewer/app/handoff-ops.js:126,133–140,218–220`.

### Upkeep and focused validation

Update canonical `protocol/app/sub-lead.md` sharing, retirement and restart steps, `worker.md` and `verifier.md` report formats, and `cards.md` private comparison commands and receipts. Update the incorrect build-sharing summary in `lead.md:1810` without revising design approval. Document machine intake, authenticated launch binding, guarded start retry and legacy build selection, worker/verifier report and stop integration, capabilities, final upload placement and relay/replay in `machine/API.md`. Document hub admission, card and media reads, compact/full rows and targets in `viewer/app/API.md`. Update the viewer/machine and protocol routers wherever ownership moves or new modules have an owning entry. Update the pictures/mockups and threads answers and guide index, including that grouping starts with a new supported build and an already-started build uses individual screenshots with the existing behavior. Remap displaced guide Source citations from the merge-base with a script-generated line map, checking ambiguous/deleted references manually. Review canonical protocol output as an old worker report, a passing task, a two-verifier attempt and a restart. Check the report and API examples against the actual handlers. Run `git diff --check` and `node test-support/pick-tests.js --base <comparison-commit> --head <candidate>` on the built candidate. Ensure new fixture/module paths select their focused checks.

1. Custody. `bash machine/test/run.sh machine/test/service.test.js machine/test/multi-repo-workspace.test.js machine/test/plan-files.test.js machine/test/hook-timing-lookup.test.js machine/test/package.test.js machine/test/assistant.test.js`. Exercise result, transcript/hook and old-report intake, replay of the initial worker key after a lost acknowledgement or rolling-window eviction, worktree and TMPDIR cleanup, unavailable vs retryable copy, lost acknowledgement before and after rename, restart with reconciled bytes, remote primary and alias-bound source, stop and cleanup races, cleanup replay after the sub-lead exits, and no exposure by guessable staged URL. Include two verifiers on one commit, a replaced slot, a fresh same-commit attempt and two concurrent reports. Exercise authenticated launch binding and a pre-upgrade build that stays on standalone sharing across an update, replacement and reconnect. Check that both directions of the version mismatch still refuse new provisioning, including exact retry after the original request never reached the machine. After a lost receipt, recover a matching pending or already started session across a version mismatch without a duplicate. Confirm a saved pre-upgrade launch keeps standalone mode and an existing comparison build keeps its mode on replacement. Exercise direct and delegated planning through account wait with a superseded approval and reject retargeting. Exercise a fresh approved build that enables comparison without enrolling prior standalone reports. Reject stale or caller-supplied run IDs. With isolated dummy credentials and registered sources, verify that the ordinary and comparison copiers reject protected machine objects and aliases, including default and named provider credential sources, while allowing legitimate screenshot and report files. Check both ordinary copy paths enforce the project lead's own-folder boundary on the opened file and keep protected screen state private.
2. Hub admission and read paths. `npm --prefix viewer test -- test/app-hub.test.js test/app-mockup-cards.test.js test/app-mockup-access.test.js test/protocol-rules.test.js`. Cover an unreachable hub and blocked copy at the sharing point, independent merge and triage, loss before and after the whole-set checkpoint and report-one delivery, a rejected sibling pair, a late report from an uncheckpointed round, replay after an ended sub-lead and invalid relay subjects, deterministically degraded pairs, old explicit graph fallback, delayed remote read, zero evidence, GAP deduplication and contrary match, and exact alias/path boundaries. Keep gates and hidden result unchanged.
3. Chat and privacy. `npm --prefix viewer test -- test/app-chat.test.js test/app-chat-wire.test.js test/app-session-history.test.js`. Seed more than 50 rows on either side with mixed comparison, design reply, approval, standalone and ordinary rows. Check latest/older/newer/item/row/card, ties, backfill and append revisions, exact off-page entry, compact/full parity, and inactive media handling. Assert no private data leak through either representation, nested cards, queues, conditional/poll responses or history.
4. Lifecycle compatibility. `npm --prefix viewer test -- test/app-uploads-archive.test.js test/app-kept-files.test.js test/app-handoff.test.js test/app-handoff-import.test.js test/app-handoff-ops.test.js`. Confirm existing screenshot retention and handoff snapshots still work. Assert a queued comparison can publish after its sub-lead ends in the same thread local run. Race publication against Archive under the existing hub lock and verify each committed screenshot appears in the normal keep list even before the machine receives its publication receipt. Verify a finalized but uncommitted basename is unreadable through generic files and previews. Confirm ordinary image and file copies reject private comparison sources via direct paths, symlinks and aliases, while ordinary screenshots still work. Check the image card owner and basename, title-only export without private data and absence of old comparison rows after Advance. Reject new publication after freeze, archive or local run replacement while permitting exact receipt replay.
5. Browser. `npm --prefix viewer run test:browser -- test/app-mockups.spec.js test/app-screenshot-view.spec.js test/app-chat-stability.spec.js test/app-spot-comment.spec.js`. Put comparison geometry, scroll and interaction in the Firefox-listed specs. Check both reference sizes and narrower stacking; one selection and one pair, 12 similar wrapping names, keyboard/focus/polling, restored anchor and exact entry after off-page/full-size return, old link halves and Files, media retry and unavailable-half states. Send point and rectangle from a scaled preview with repeated use of the same mockup and prove exact path, CSS coordinates and draft ownership. Include Firefox for these visual, scroll and comment cases using the existing coverage list.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| Removing read permission from an individual object inside the local Git database makes a pinned Mockup show a terminal 404 until the object is readable and the page is reopened. | Reproduction directly changed the permissions of a private Git object. Ordinary worktree permission failures and remote read interruptions remain retryable. The verifier restored the original bytes at the same pinned SHA and digest. | verification-4 |
| The R7-1 lifecycle test fails with `MODULE_NOT_FOUND` when `TMPDIR` contains a space, because its observer preload path is unquoted in `NODE_OPTIONS`. | Test-only, and it needs a temp folder path with a space, which neither the project's runners nor the default Linux and macOS temp folders produce. The product is unaffected. | verification-8 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| 1 | End a verifier after it reports a screenshot in its TMPDIR. Hold intake through the normal cleanup grace period, then resume it. The source survives the sweep and the original screenshot appears once when shared. | 1 |
| 2 | Archive, Export or Advance with a queued comparison relay. Moved to the archive and handoff follow-up by Decision 14. | 2 |
| 3 | Restart the machine after deferred cleanup removes the first worker member worktree and before its removal flag is saved. The job recognizes the first removal and applies the stopped and merged checks to each remaining member. | 3 |
| 4 | Publish a grouped Built image after the sharing sub-lead ends. Archive keeps the file by the stored image owner. Full chat, compact chat and Files omit the owner and local source path from their public image data. | 5 |
| 5 | Share a still-available managed capture from a stopped verifier through a replacement sub-lead on the standalone path. The authorized capture works. Screen state and authentication files are refused without exposing private paths or contents. | 8 |

## Review Rounds

### Round 1 — 2026-12-09

**Lanes:** Intent claude / claude-opus-5-5. Mechanics gpt / gpt-6.2-sol. Cross-family: yes.

**Input:** `108156bc619ba846411b9061c8cba9e223880791`. **Outcome:** unclean.

**Changed since previous round:** n/a (initial whole-Spec review).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | A hub receipt before sharing can block task merge and verifier triage | declined | Same checkpoint gate as the blocking mechanics finding. Resolve it once there. |
| Intent | minor | Copy retries can delay delivery of the result itself | upheld | Deliver results independently and fence only source cleanup while custody is pending. |
| Intent | minor | The byline differs from the static example | upheld | Record that real task and attempt labels replace example copy. |
| Intent | minor | Preflight of one pair can block the entire report set | upheld | Record eligible reports before validation and resolve references per report. |
| Mechanics | blocking | Hub acknowledgement and completed custody are new workflow gates | upheld | Save the sharing checkpoint locally, including entries still awaiting copy. Relay independently of merge and triage. |
| Mechanics | major | A worker result retry can allocate another delivery ID and copy | upheld | Reserve a comparison result receipt before relay or copying and replay it by stable worker result key. |
| Mechanics | major | A nonportable mockup omission can conflict with trusted local metadata on Advance | upheld | Preserve the matching local binding on omission. Continue refusing different asserted refs. |
| Mechanics | minor | The TMPDIR sweeper may reap an intake source after verifier exit | check-once-built | Exercise the cleanup grace period with an active intake hold. |

### Round 2 — 2026-12-09

**Lanes:** Intent claude / claude-opus-5-5. Mechanics gpt / gpt-6.2-sol. Cross-family: yes.

**Input:** `6af5f1daf411ac645075ec537dbe725875c41245`. **Outcome:** unclean.

**Changed since Round 1:** Spec from `108156bc619ba846411b9061c8cba9e223880791` to `6af5f1daf411ac645075ec537dbe725875c41245`. Move the sharing checkpoint to the source machine and separate delivery from task and verification decisions. Decouple capture retries and per-report pairing. Make worker result retries durable, record dynamic bylines, and keep trusted local mockup references on handoff omission.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | A refused pair can wait indefinitely for an optional correction | upheld | Keep correction at preparation, then have delivery settle permanent refusals automatically. |
| Intent | minor | A worker must remember and reuse a retry key | upheld | Derive it from the authenticated worker attempt and committed report identity. |
| Intent | minor | An uninterpreted legacy report can retain capture roots indefinitely | upheld | Settle at sharing, abandonment, closing or the bounded legacy hold. |
| Mechanics | major | Closing fences have no release or restart contract | upheld | Journal the boundary token before use, release on an open-thread outcome, and reconcile uncertain outcomes from authoritative lifecycle state. |
| Mechanics | minor | A deferred accepted-worker removal can be lost if the sub-lead ends | upheld | Make stopped, merged worker removal a durable machine job while custody holds it. |
| Mechanics | minor | A boundary can wait on a relay sharing the same hub lock | check-once-built | Check all three boundaries with a queued relay and exact replay after the retryable response. |

### Round 3 — 2026-12-09

**Lanes:** Intent claude / claude-opus-5-5. Mechanics gpt / gpt-6.2-sol. Cross-family: yes.

**Input:** `ed5957a7d1e5c51d34b4bd3bd1adde35f49e917e`. **Outcome:** unclean.

**Changed since Round 2:** Spec from `6af5f1daf411ac645075ec537dbe725875c41245` to `ed5957a7d1e5c51d34b4bd3bd1adde35f49e917e`. Settle permanent pair refusals without waiting for a correction, derive the worker retry key, bound legacy source holds, persist deferred worker cleanup and specify how lifecycle fences release or recover.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | Restart cleanup includes workers outside the comparison custody path | upheld | Remove the general restart cleanup rule. The machine handles already deferred removal requests. |
| Mechanics | major | Archive or Advance can lose the original Export closure | upheld | Keep the generation's prior closure while reserving Archive or Advance. Carry forward or restore that closure according to the outcome. Moved to the archive and handoff follow-up by Decision 14. |
| Mechanics | major | Archive lacks a durable operation-specific keep list and recovery receipt | upheld | Persist the keep list and operation before destructive work. Recover the exact kept result after an uncertain response. Moved to the archive and handoff follow-up by Decision 14. |
| Mechanics | minor | A crash may occur after a worktree removal but before its flag is written | check-once-built | Reconcile one removed member before attempting the rest, with the current cleanup safeguards. |

### Round 4 — 2026-12-09

**Lanes:** Intent claude / claude-opus-5-5. Mechanics gpt / gpt-6.2-sol. Cross-family: yes.

**Input:** `20f88a96a9f3f55872ab44cc4fabfae0e1d7b385`. **Outcome:** unclean.

**Changed since Round 3:** Spec from `ed5957a7d1e5c51d34b4bd3bd1adde35f49e917e` to `20f88a96a9f3f55872ab44cc4fabfae0e1d7b385`. Move comparison-specific archive and handoff lifecycle work to the approved follow-up. Scope this plan to grouping, media and delivery in build and verification chat, with the existing archive and handoff behavior. Remove the unrelated general restart cleanup rule.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | Original run could be read as the life of the build sub-lead | upheld | Use the thread's local run ID and archived/frozen state. A sub-lead stop or restart does not close the thread run. |
| Intent | minor | Grouped Built cards could fall outside the existing keep list | declined | Same as the higher-severity mechanics finding. |
| Intent | minor | A comparison row can survive retraction on Advance | declined | Same old group projection case as the mechanics finding. |
| Mechanics | major | Admission can race the Archive keep-list snapshot | upheld | Hold the existing hub thread lock from guard checks through the group commit. |
| Mechanics | major | The keep list needs the sharing sub-lead and upload basename | upheld | Use those existing image card fields. Use the reporter role only for the group byline. |
| Mechanics | minor | Old groups can appear alongside imported title history | upheld | Follow the import cutoff and image retraction while preserving title-only export. |

### Round 5 — 2026-12-09

**Lanes:** Intent claude / claude-opus-5-5. Mechanics gpt / gpt-6.2-sol. Cross-family: yes.

**Input:** `8b3203c284e491a513088d9a7d0ba21be3e98fa2`. **Outcome:** unclean.

**Changed since Round 4:** Spec from `20f88a96a9f3f55872ab44cc4fabfae0e1d7b385` to `8b3203c284e491a513088d9a7d0ba21be3e98fa2`. Distinguish the thread local run from a build session. Serialize group admission through commit with the existing thread lock. Use normal screenshot card ownership and file names and respect the existing import cutoff.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | The machine has no trusted local run ID at checkpoint time | upheld | Carry it on authenticated launch and obtain a matching authoritative binding for older sessions. |
| Mechanics | major | Archive can race final file promotion after publication | upheld | Finalize bytes in the archive-readable location before the relay. Gate public reads by the committed card binding. |
| Mechanics | minor | A stored image owner can leak through nested public projections | check-once-built | Check full and compact chat and Files with an ended sub-lead's grouped image. |

### Round 6 — 2026-12-09

**Lanes:** Intent claude / claude-opus-5-5. Mechanics gpt / gpt-6.2-sol. Cross-family: yes.

**Input:** `0bb47bcd0d083d7568d3c360b0abb873c0c56dde`. **Outcome:** unclean.

**Changed since Round 5:** Spec from `8b3203c284e491a513088d9a7d0ba21be3e98fa2` to `0bb47bcd0d083d7568d3c360b0abb873c0c56dde`. Bind local run identity on authenticated machine launch and define older session registration. Finalize bytes in the existing upload location before relay and serve comparison uploads only after a matching card is published.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | Live registration adds upgrade-only work and a hub dependency | declined | Same legacy session path as the higher-severity mechanics finding. Assign one screenshot workflow before intake. |
| Mechanics | blocking | The ordinary upload copier can expose a private comparison file | upheld | Deny comparison storage as a source for ordinary image and file copies at the machine boundary. |
| Mechanics | major | An unbound sharing session can lose its report while waiting for a hub lookup | upheld | Use the existing screenshot workflow for pre-upgrade unbound attempts. Comparison attempts already have the trusted launch binding and do not need a lookup at sharing. |

### Round 7 — 2026-12-09

**Lanes:** Intent gpt / gpt-6.2-sol. Mechanics gpt / gpt-6.2-sol. Cross-family: no.

**Input:** `aeb4088cde6a7e7c78240843968ef70b9cff11c9`. **Outcome:** unclean.

**Changed since Round 6:** Spec from `0bb47bcd0d083d7568d3c360b0abb873c0c56dde` to `aeb4088cde6a7e7c78240843968ef70b9cff11c9`. Use the existing standalone screenshot workflow for attempts launched without comparison support. Keep comparison custody files out of the ordinary upload copy path. Update validation for both.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | A pre-upgrade verifier can lose a source before standalone posting | declined | Existing behavior in the standalone workflow, which this plan preserves for builds already started. Comparison-enabled attempts retain the source before cleanup. |
| Intent | major | An optional mockup refusal can drop a legacy standalone card | declined | Existing standalone card behavior. The missing-half guarantee applies to enrolled comparison reports. Clarify the transition in the guide. |
| Mechanics | blocking | Standalone mode for mismatched new launches conflicts with the version gate | upheld | Preserve the existing version gate. Limit legacy behavior to an already-started build that passed launch admission. |
| Mechanics | major | Resuming a build can choose a different screenshot mode | upheld | Pin the mode to the original approved build and local run. Replacements inherit it and a missing record on a previously started build means standalone. |
| Mechanics | blocking | The copy guard also needs to protect machine credentials | upheld | Factor the existing state-folder protection into source validation shared by image, file and comparison copies. Protect configured credential paths outside that folder. |

### Round 8 — 2026-12-09

**Lanes:** Intent gpt / gpt-6.2-sol. Mechanics gpt / gpt-6.2-sol. Cross-family: no.

**Input:** `82945640b400e8f486ef6f1dddce9e2907fd58a0`. **Outcome:** unclean.

**Changed since Round 7:** Spec from `aeb4088cde6a7e7c78240843968ef70b9cff11c9` to `82945640b400e8f486ef6f1dddce9e2907fd58a0`. Keep the launch version gate intact. Pin standalone or comparison sharing to the approved build and its local run. Share protected source validation across upload paths while preserving authorized report sources.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | blocking | A start retry can provision on a mismatched machine | declined | Same exact retry issue as the blocking mechanics finding. |
| Intent | major | A pre-upgrade unanswered launch can be treated as a fresh build | upheld | Reconcile the saved launch first, keeping its pre-upgrade standalone identity. |
| Intent | blocking | The project lead folder check can validate a different file than the copier opens | upheld | Apply the own-folder check to the opened file before copying it. |
| Mechanics | blocking | A start retry can bypass the launch version gate | upheld | Recover the receipt without provisioning. Require matching versions for any new provisioning, including an exact retry. |
| Mechanics | major | A build can bind a different approval after waiting for an account | upheld | Persist the original approval and mode before waiting or dispatch. Resume only under that saved binding. |
| Mechanics | blocking | Default or named provider credentials can fall outside the protected source rule | upheld | Cover every supported provider's machine-managed default and named account credential roots. |
| Mechanics | minor | Managed screenshot and private screen state should remain distinguishable | check-once-built | Verify an authorized saved capture through a replacement sub-lead and keep screen state and authentication private. |

## Prior Work

| Spec item | State | Evidence | Confidence |
|-----------|-------|----------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|
| T1 | tricky: Guard provisioning and expose exact launch receipts | Machine start, version guard and authenticated receipt, machine launch fixtures | Heavy / gpt-6.2-sol | wc-d1ba1ff177aa-worker-9 | Machine launch and version gate fixtures, approved custody commands | done |
| T2 | tricky: Authorize published Built and exact Mockup media | Hub media reader, public routes and dedicated hub fixtures | Heavy / gpt-6.2-sol | wc-d1ba1ff177aa-worker-28 | Approved media and lifecycle commands | done |
| T3 | tricky: Journal private comparison evidence and durable delivery | New machine comparison custody and report modules and journal fixtures | Heavy / gpt-6.2-sol | wc-d1ba1ff177aa-worker-22 | Custody journal fixture checks | done |
| T4 | tricky: Render the selected comparison pair and screen list | Thread renderer, styles and gallery/stability browser fixtures | Heavy / gpt-6.2-sol | wc-d1ba1ff177aa-worker-25 | Approved browser commands at both v3 sizes | done |
| T5 | Complete canonical workflow, API, guide and test-picker upkeep | Protocol, API docs, routers, guide and picker | Standard / gpt-6.1-terra xhigh | wc-d1ba1ff177aa-worker-40 | Protocol fixtures, guide citation audit, picker, git diff --check | done |
| T6 | tricky: Authenticate machine evidence intake and local checkpoints | New comparison service adapter and isolated integration fixtures | Standard / gpt-6.1-terra xhigh | wc-d1ba1ff177aa-worker-27 | Role, reporter, roster and private transport tests | done |
| T7 | tricky: Retain an accepted build’s mode through waiting, retry and replacement | Hub approved press, launch orchestration and fixtures | Heavy / gpt-6.2-sol | wc-d1ba1ff177aa-worker-30 | Hub approval and guarded launch fixtures | done |
| T8 | tricky: Check upload authorization against the opened source | New shared machine upload-source guard and fixture | Standard / gpt-6.1-terra | wc-d1ba1ff177aa-worker-7 | Opened-file, session root and dummy credential fixtures | done |
| T9 | tricky: Preserve exact managed capture and connector source scope | Machine capture records, upload scope helper and focused fixtures | Standard / gpt-6.1-terra xhigh | wc-d1ba1ff177aa-worker-24 | Capture eligibility, restart and scoped connector fixtures | done |
| T10 | Finish exact full-size comparison navigation | Picture page, screenshot and spot-comment fixtures | Standard / gpt-6.1-terra xhigh | wc-d1ba1ff177aa-worker-20 | Approved picture and comments browser fixtures | done |
| T11 | tricky: Project allowlisted comparison chat and exact page targets | Hub chat projection, paging, cache, polling and related Node fixtures | Standard / gpt-6.1-terra xhigh | wc-d1ba1ff177aa-worker-23 | Approved chat commands and public projections for Check Once Built 4 | done |
| T12 | Record planned verifier rounds and the exact child roster | Independent hub round policy and focused fixtures | Standard / gpt-6.1-terra | wc-d1ba1ff177aa-worker-15 | Comparison round and child identity fixtures | done |
| T13 | Send private comparison intake, checkpoint and status commands | Agent card CLI and isolated CLI fixtures | Standard / gpt-6.1-terra | wc-d1ba1ff177aa-worker-16 | CLI request, legacy compatibility and receipt fixtures | done |
| T14 | tricky: Bind checked worker reports and expose sealed checkpoint proof | Machine worker evidence runtime helper and focused real journal fixtures | Standard / gpt-6.1-terra | wc-d1ba1ff177aa-worker-34 | Worker intake identity and journal proof fixtures | done |
| T15 | tricky: Bind hidden result receipts to authoritative reporting attempts | Hub comparison result identity, cards and focused fixtures | Standard / gpt-6.1-terra | wc-d1ba1ff177aa-worker-21 | Hidden result identity, persistence and retry fixtures | done |
| T16 | tricky: Commit a comparison group, image cards and receipt atomically | Hub delivery policy and focused fixtures | Standard / gpt-6.1-terra | wc-d1ba1ff177aa-worker-26 | Archive lock and immutable report admission fixtures | done |
| T17 | tricky: Enforce opened-source privacy on ordinary card copies | Machine upload wiring, authenticated replacement grant and fixtures | Standard / gpt-6.1-terra xhigh | wc-d1ba1ff177aa-worker-31 | Approved upload access checks and Check Once Built 5 | done |
| T18 | tricky: Expose authoritative publication and result transport | Hub publication and machine-card HTTP routes after T2, T15 and T16 | Standard / gpt-6.1-terra | wc-d1ba1ff177aa-worker-33 | Approved hub, lifecycle, privacy and Check Once Built 4 | done |
| T19 | tricky: Connect existing machine result, cleanup and relay entry points | Machine service and temp cleanup integration after T14, T17 and T21 | Standard / gpt-6.1-terra xhigh and sub-lead | wc-d1ba1ff177aa-worker-46 | Approved custody and end-to-end Check Once Built 1 and 3 | done |
| T20 | tricky: Bind planned verification and replacement ancestry at launch | Hub comparison workflow helper, roster CLI and focused fixtures | Standard / gpt-6.1-terra xhigh | wc-d1ba1ff177aa-worker-38 | Planned launch, transcript results and runtime authority fixtures | done |
| T21 | tricky: Scope local comparison authority and planned verifier intake | Machine authority and trusted cohort helpers and fixtures | Standard / gpt-6.1-terra | wc-d1ba1ff177aa-worker-37 | Comparison roster and verifier source-hold fixture evidence | done |
| T22 | tricky: Connect planned launch and final reports to the existing hub lifecycle | Hub session entry points after T7 and T20 | Standard / gemini-4-hydrogen and sub-lead | wc-d1ba1ff177aa-worker-47 | Approved launch, verifier report, trusted roster and placement fixtures | done |

## Log

- 2026-12-10 — The fifth Full run passed every suite on `ae6f3d299`, the verified code plus this plan record. COMPLETION.md records the summary. Verification is clean, with one rare path accepted (verification-8).

- 2026-12-10 — Verification attempt 8 on `e3d45a299`: Claude (`wc-d1ba1ff177aa-verifier-15`) passed. GPT (`wc-d1ba1ff177aa-verifier-16`) passed every retry command, repeat and mutation probe, and reported one gap: the R7-1 test fails when `TMPDIR` contains a space. That condition is a rare path, so it is recorded in Accepted Risks (verification-8). The merged gap list is empty, so attempt 8 passes. The Full run starts next.

- 2026-12-10 — R7-2 accepted (band: scout). S4's `until` deadline rose from 20 s to 60 s and its test timeout from 120 s to 1,800 s. Its steps, assertions and failure message are unchanged, and S4 is the file's only test. The starter passed the file and 12 exact repeats, and the diff check exited 0. The worker's forced `see` failure reported the descriptive message at the deadline.
- 2026-12-10 — Choice: R7-2, `viewer/test/app-planning-experience.test.js`: 60 s per wait and a 1,800 s test timeout, sized for 26 sequential waits (1,560 s worst case) plus overhead.

- 2026-12-10 — R7-1 accepted (band: scout). The rollback test now writes a marker from the child HTTP server's own `close` event through a test-local preload. That event fires only after the rollback's `server.close()` releases the listener, so port reuse cannot affect the result. The exit code 1 and `.server` absence assertions remain. The starter passed the lifecycle file (31/31), 12 exact repeats and `git diff --check`. The worker's no-op `close` mutation failed the test before it was restored.
- 2026-12-10 — Choice: R7-1, `viewer/test/lifecycle.test.js`: generated preload patching `http.createServer` via `NODE_OPTIONS` (existing value kept) with a marker file, rather than a new mode in `viewer/test/hooks/lifecycle.js`; also asserts the injected rename error text; 10 s exit deadline with `stop()` in `finally`; the port probe is removed entirely.

- 2026-12-10 — Remediation dispatch R7-1 to `wc-d1ba1ff177aa-worker-72` and R7-2 to `wc-d1ba1ff177aa-worker-73`, Standard / gpt-6.1-terra, on the original GPT provider. The ownership boundaries are disjoint, so the two run in parallel.

- 2026-12-10 — Verification attempt 7 passed both verifiers (Claude `wc-d1ba1ff177aa-verifier-13` and GPT `wc-d1ba1ff177aa-verifier-14`) on `d3ff9cfdb`. The fourth Full run on that commit failed only in viewer Node, with two timing failures (a lifecycle port-reuse check and the S4 planning story's 20 s wait). Neither reproduced on either commit. Both are not confirmed on main, so both go to Remediation 7 (R7-1, R7-2) and count toward the two-attempt budget.

- 2026-12-10 — R6-1 accepted (band: scout). Replacement sub-lead `wc-d1ba1ff177aa-sub-lead-3` reconciled worker 71's commit `4c346b4f5` on `wc-d1ba1ff177aa-w69`, whose result card was queued while the predecessor sat idle, and adopted it without re-dispatch. The starter reran the four-file focused command (15/15), 12 isolated exact repeats (12/12) and `git diff --check`. The scout confirmed one live Hub writer after startup and unchanged event, custody, checkpoint, replay, bytes and privacy assertions. Stopped finished workers 39 and 43 (T19, T19c, branches already merged) and removed their worktrees.
- 2026-12-10 — Choice: R6-1, `viewer/test/helpers/real-machine.js`: optional `beforeViewerStart` seed callback whose returned `env` configures the server child; existing callers unchanged.
- 2026-12-10 — Choice: R6-1, delayed-intake fixture: seed a hand-built `emptyThread` through an in-process `Hub.save` before startup instead of the API create path (no lead session); wait on the real Hub retry timer (`WHEELCHAIR_QUEUE_RETRY_MS=100`, 10 s deadline, 50 ms polling) instead of calling `retryQueues()`; read the thread file directly. The worker reported the env seam and timer; the scout listed the rest.

- 2026-12-09 — R6-1 remains queued on the original lane. The lead question reached replacement lead `wc-d1ba1ff177aa-lead-2`. The starter canceled the later Gemini reservation and requeued GPT as `wc-d1ba1ff177aa-worker-71`, with capacity estimated at 23:41 Pacific.

- 2026-12-09 — R6-1 waiting for a worker. GPT reserved worker 69 until 23:41 Pacific. The starter canceled that reservation while testing the other original implementation lane. Gemini reserved worker 70 until Dec 12 at 13:59 Pacific. The starter asked the lead for a lane decision via `fd1755c1-53ec-49a2-bc21-be5d602e2519`. The original Full run continues on its unchanged suite code.

- 2026-12-09 — R5-1 accepted (band: scout). Playwright now reacquires the board target and moves the pointer before the existing mouse hold. The starter independently passed all 25 Chromium board tests and 12 repeats of the exact failure. The worker listed no unbriefed choices.

- 2026-12-09 — R5-1 first review (band: scout). The locator is lazy and was re-queried on each poll, but the manual bounding-box approach has an unbounded call and can pass stale geometry to the separately dispatched pointer move. The starter requested Playwright’s existing tracked hover. The second GPT request resolved to Standard / claude-sonnet-5-5 in `wc-d1ba1ff177aa-worker-68`.

- 2026-12-09 — Remediation dispatch R5-1 to `wc-d1ba1ff177aa-worker-67`. Requested the original GPT viewer implementation provider. The hub selected Standard / claude-sonnet-5-5. The second Full run passed viewer Node and the machine suite, including Windows Stop and Archive. Four browser failures matched the comparison commit. The phone board gesture failure remains a required fixture repair.

- 2026-12-09 — R4-5 accepted (band: self, lifecycle). Requested the original GPT implementation provider. The hub selected Standard / gemini-4-hydrogen for `wc-d1ba1ff177aa-worker-66`. The two-line change schedules Windows reconciliation after Linux checkout removal without awaiting it in Stop. The starter independently passed all 196 machine checks, including the exact Windows stop and archive test and guarded comparison cleanup. Worker listed no unbriefed choices.

- 2026-12-09 — R4-4 accepted (band: scout). The Kimi fixture now initializes the map that the production constructor already owns. The starter passed 29 direct Kimi tests and 216 service/Kimi tests. The existing input refusal and confirmed absence assertions stay in the fixture.

- 2026-12-09 — R4-2 accepted (band: self). The worker and starter passed 44 focused Chromium and Firefox cases, and the revised exact navigation and delayed-script tests passed all six integrated cases.
- 2026-12-09 — Choice: R4-2, picture return: leave Back anchors without a placeholder href until the exact route is ready. With JavaScript disabled the anchors are inert. The normal no-thread fallback is installed by the same initialization function.
- 2026-12-09 — Choice: R4-2, delayed-script fixture: use the requested script as the synchronization point and release the held request even if the assertion fails. Remap three guide Source references after the markup change.
- 2026-12-09 — R4-3 accepted (band: self). The 37 standalone cancellation and comparison launch checks passed, including both Full failures. An older verifier start without a request body remains on the standalone cancellation path.
- 2026-12-09 — Remediation dispatch R4-3 to `wc-d1ba1ff177aa-worker-64` and R4-4 to `wc-d1ba1ff177aa-worker-65`. Requested the original GPT implementation provider. The hub selected Standard / claude-sonnet-5-5 for each.

- 2026-12-09 — R4-1 accepted (band: self). The starter passed 137 integrated Agents, chat, history and comparison tests. The original non-baseline succession case passed with the sanitized view retaining the shared lead node.
- 2026-12-09 — Choice: R4-1, comparison privacy projection: keep one per-call reference map and preserve own data keys while continuing to remove private comparison fields. The starter added a regression check for both properties.
- 2026-12-09 — Remediation dispatch R4-2 to `wc-d1ba1ff177aa-worker-63`. Requested the original GPT renderer provider. The hub selected Standard / claude-sonnet-5-5.

- 2026-12-09 — Remediation dispatch R4-1 to `wc-d1ba1ff177aa-worker-62`. Requested the original GPT provider. The hub selected Standard / claude-sonnet-5-5 as its available fallback.

- 2026-12-09 — R3-1 accepted (band: self). The starter passed 28 Node and 32 comparison browser checks and reran the red physical regression successfully in Chromium and Firefox.
- 2026-12-09 — Choice: R3-1, exact source reads: classify local file permission failures as temporary and keep ambiguous remote errors separate from typed absence, unsafe sources and malformed bodies. The legacy artifact fallback is adopted only after the exact artifact read succeeds.
- 2026-12-09 — Choice: R3-1, fixtures: inject permission denial for deterministic Node coverage even under a privileged runner, and rerun the authenticated physical file-permission and deletion scenario in both browsers.
- 2026-12-09 — Choice: R3-1, API upkeep: document the same-response inline representation used by comparison preview.

- 2026-12-09 — Remediation dispatch R3-1 completion to `wc-d1ba1ff177aa-worker-61`, Standard / gpt-6.1-terra. The physical reader fix passed its reproduction. Review required preserving the meaning of ambiguous remote 404 and accepting the legacy artifact fallback only after an exact successful read.

- 2026-12-09 — R3-2 accepted (band: scout). The original merge-base audit reviewed 415 citations; six new displaced anchors were reattached to the exact code. The starter passed all 77 protocol tests.

- 2026-12-09 — Remediation dispatch R3-1 to `wc-d1ba1ff177aa-worker-60`, Standard / gpt-6.1-terra, for terminal and temporary exact reader outcomes.
- 2026-12-09 — Remediation dispatch R3-2 to `wc-d1ba1ff177aa-worker-59`, Standard / gpt-6.1-terra, for the additional guide anchor findings and original merge-base audit.

- 2026-12-09 — R2-5 accepted (band: scout). Updated 25 Source rows in eight guide files. The starter passed 77 protocol tests and the scout verified the off-page gallery and comparison controls, sidebar and full-size anchors.
- 2026-12-09 — Choice: R2-5, gallery citations: use the exact surviving header and control ranges where the old endpoints were replaced, and consolidate adjoining anchors where they describe the same action.

- 2026-12-09 — R2-1, R2-2 and R2-3 accepted (band: self). The starter passed 41 route tests and 40 integrated comparison browser tests, including preserved iframe identity on the next poll, one authorized response, off-page full-size retry, exact comments and recovery focus.
- 2026-12-09 — Choice: R2-2, exact preview: select the inline representation on the authenticated media GET with X-Wheelchair-Inline, apply the existing HTML sandbox policy and embed the same checked response once.
- 2026-12-09 — Choice: R2-2, page CSP: preserve embedded data font behavior on Thread and Picture while retaining the default app policy on other pages.
- 2026-12-09 — Choice: R2-3, picture keyboard recovery: focus the existing HTML download action after successful Retry. In chat, focus the recovered Mockup action.

- 2026-12-09 — Remediation dispatch R2-5 to `wc-d1ba1ff177aa-worker-58`, Standard / gpt-6.1-terra, after the final renderer code landed.

- 2026-12-09 — Remediation dispatch R2-1, R2-2 and R2-3 completion to `wc-d1ba1ff177aa-worker-57`, Standard / gpt-6.1-terra. The first worker reported its browser gate after two failures. The tightened brief identifies the missing exact chat route interception and scopes inline font CSP to the pages that use it.

- 2026-12-09 — R2-4 accepted (band: self). The starter passed 22 machine and 11 hub tests on the combined branch and inspected padded summaries, notes, valid siblings and immutable replay.
- 2026-12-09 — Choice: R2-4, machine custody: validate bounded public text before trimming, retain own-property lookup, and omit empty optional text.
- 2026-12-09 — Choice: R2-4, fixtures: simulate an old unsealed journal, extend the actual machine-to-hub publication fixture with a second capture, and exercise omitted and explicit prototype-named note keys.

- 2026-12-09 — Remediation dispatch R2-4 completion to `wc-d1ba1ff177aa-worker-56`, Standard / gpt-6.1-terra. Review found that optional notes must retain an own-property lookup for valid report-local IDs that match inherited property names.

- 2026-12-09 — Remediation dispatch R2-1, R2-2 and R2-3 to `wc-d1ba1ff177aa-worker-54`, Standard / gpt-6.1-terra. These three browser fixes share the exact media reader.
- 2026-12-09 — Remediation dispatch R2-4 to `wc-d1ba1ff177aa-worker-55`, Standard / gpt-6.1-terra. R2-5 guide citations follow the final renderer line changes.

- 2026-12-09 — R1-5 accepted (band: self). The 1440 × 900 comparison renders at approximately 810 px versus the approved 812 px, and the approved phone arrangement stays intact. Posted the desktop and phone build captures.
- 2026-12-09 — R1-2 accepted (band: self). The starter passed 20 Chromium and Firefox comparison tests covering initial 503, reselect, stale completion, 404, retry, unchanged Built and retained controls and draft.
- 2026-12-09 — Choice: R1-5, viewer/pages/thread.css: center the comparison row into existing desktop chat padding and cap it at 812 px.
- 2026-12-09 — Choice: R1-2, viewer/pages/thread.js: treat a confirmed 404 as terminal and preserve a local recovered identity for projection stability while still probing each newly mounted pane.
- 2026-12-09 — Choice: R1-2, browser fixture: compare the original screen-control nodes and a thread composer draft across Retry.

- 2026-12-09 — Remediation dispatch R1-2 remaining reselect behavior to `wc-d1ba1ff177aa-worker-53`, Standard / gpt-6.1-terra. The first patch fixed initial 503. The review identified that reselecting a previously available entry bypassed the HTTP check.

- 2026-12-09 — R1-3 accepted (band: self). The starter passed 21 machine and 20 hub checks after inspecting exact reference parsing, refusal, withdrawal, and source privacy.
- 2026-12-09 — Choice: R1-3, exact pair wire: carry one sanitized reserved reason for a refused pair through repeated parsing, with a generic unavailable public half.
- 2026-12-09 — Choice: R1-3, withdrawal: keep the existing generic unavailable envelope for an explicit null checkpoint choice.
- 2026-12-09 — Choice: R1-3, focused fixtures: exercise conflicting and malformed fields, unaffected Built and the authenticated pair check.

- 2026-12-09 — R1-7 accepted (band: scout). With provider config variables unset, the starter passed the approved custody command at 218/218, including the two image and file tests. The fixture restores the original environment state.

- 2026-12-09 — Remediation dispatch R1-3 remaining pair-refusal work to `wc-d1ba1ff177aa-worker-52`, Standard / gpt-6.1-terra. The first patch resolved exact paths. A direct check found that conflicting asserted metadata was still stripped before binding.

- 2026-12-09 — R1-6 accepted (band: scout). The task corrected the three build verification links and the starter independently passed all 77 protocol tests.
- 2026-12-09 — R1-1 and R1-4 accepted (band: self). The starter reran 20 machine checks and 24 hub checks and inspected the authoritative binding diff. The same branch established exact path support for R1-3, with malformed and conflicting metadata still pending.
- 2026-12-09 — Choice: R1-4, comparison labels: trim label whitespace at public projection while retaining the existing credential guard and 256-character machine/hub boundary.
- 2026-12-09 — Choice: R1-4, verification fixtures: exercise grouped intake, exact resolver and delivery separately, including an unaffected sibling.

- 2026-12-09 — Remediation dispatch R1-1, R1-3, R1-4: `wc-d1ba1ff177aa-worker-50`, Standard / gpt-6.1-terra.
- 2026-12-09 — Remediation dispatch R1-2, R1-5: `wc-d1ba1ff177aa-worker-49`, Standard / gpt-6.1-terra.
- 2026-12-09 — Remediation dispatch R1-6: `wc-d1ba1ff177aa-worker-48`, Standard / gpt-6.1-terra.
- 2026-12-09 — Remediation dispatch R1-7: `wc-d1ba1ff177aa-worker-51`, Standard / gpt-6.1-terra.

- 2026-12-09 — T22d accepted (band: self): independently passed nine machine and 30 hub and workflow tests on the combined candidate. Both approved provider fallback cases preserve the deliberate one-verifier outcome, reject ineligible omission, and recover stored omission after a lost reply. The final hub publication adapter reads only the authenticated eligible roster.
- 2026-12-09 — Choice: T22d, Keep machine journal version `2` with an optional `omissions` array initialized to `[]` on load so existing journals remain readable; chosen locally, not asked.
- 2026-12-09 — Choice: T22d, Bind machine `POST /v1/comparisons/omit` and journal `omitSlot` to slot `2` and `slot_count: 2`, anchoring `comparison_omission` on the slot-1 session so slot 1 replacement never breaks authority; chosen locally, not asked.
- 2026-12-09 — Choice: T22d, Represent hub retry intent in `round.slots[1].omission` (`state: 'pending'` -> `'accepted'`) indexed by `needsQueueRetry` rather than adding a new queue array so durable retries and CLI replays share one record; chosen locally, not asked.
- 2026-12-09 — Choice: T22d, Treat Case 2 `second_same_provider` as valid whenever slot 2 is stopped, abandoned on machine, and landed on slot 1's provider via fallback note, rejecting any fallback onto a third distinct provider; chosen locally, not asked.
- 2026-12-09 — Choice: T22d, Leave `viewer/app/routes.js`, `viewer/app/balancer.js`, `API.md`, routers, and `test-support/test-map.json` untouched to respect peer task boundaries while routing only `action === 'verification-omit'` in `Hub.sessionRequest`; chosen locally, not asked.
- 2026-12-09 — Choice: T22, capacity and Quick verification: a canceled reservation that never provisioned does not prevent a fresh eligible press. The private session list gives the active sub-lead the saved sharing mode. A Quick verifier uses the same private checkpoint flow with one planned slot.

- 2026-12-09 — T5 accepted (band: bigger-scout): independently passed 77 protocol and 115 test-support checks. Merged the guide source remap, refreshed shifted citations against the integrated handlers, reviewed the one changed launcher anchor manually and updated picker and router destinations. The fallback supplement remains T22d.
- 2026-12-09 — T18 accepted (band: self): integrated the worker’s authenticated card transport and exact result receipt with the starter publication adapter. Real hub HTTP tests passed closed-stage file denial, same-run publication after an ended sharing session, archive keep by saved image owner, racing new admission, exact replay and public chat and list filtering. The real-machine/real-hub test publishes delayed verifier evidence.
- 2026-12-09 — T19 accepted (band: self): split exact mockup reads, runtime HTTP, verifier source release and deferred worker cleanup. Reran 218 approved custody tests, 19 worker cleanup and multi-repo tests, focused runtime and receipt checks, and the real-machine/real-hub Check Once Built 1 fixture. Check Once Built 3 used a real Git worktree removal before flags were saved and checked the remaining member after restart.
- 2026-12-09 — T22a–c: integrated authenticated launch and roster open, safe session projection, selected report registration and private completion notices. Independently passed normal HTTP exact-HEAD launch and replacement tests, result delivery across retry, and public chat filtering. Assigned the two provider-fallback dispositions to T22d without altering the accepted timing.
- 2026-12-09 — Choice: T18, publication: verify exact sealed and complete cohort proof outside the lock, recheck saved subjects and settle each authorized pair under the lock. Persist verifier sealing in the same transaction as the first published row.
- 2026-12-09 — Choice: T18, privacy: filter the comparison-owned hidden reports from chat and list responses, and retain public Files metadata by projecting only image-card fields.
- 2026-12-09 — Choice: T19, worker report replay: use the existing spool retry schedule and private journal payload to reconstruct the same authenticated worker delivery after a lost reply. Only the matching hub result receipt marks it bound.
- 2026-12-09 — Choice: T19, verifier exit: persist the first observed exit for the exact planned attempt before releasing unregistered source after 24 hours. Machine journal disposition takes over once a report is selected or explicitly abandoned.
- 2026-12-09 — Choice: T22, older attempts: retire exact stopped attempts after a newer round or slot replacement is saved. Keep a checkpointed report eligible for replay and retry closure outside the thread lock.
- 2026-12-09 — Choice: T22, notices: deliver the result and cohort IDs only in the private result input to the authenticated starter. Exclude that input and the definitive raw report from public queues, chat and history.
- 2026-12-09 — Choice: T5, `protocol/app/cards.md`: use a concrete header entry and checkpoint example; describe the stricter service status filter and checkpoint notes.
- 2026-12-09 — Choice: T5, `protocol/app/sub-lead.md`: put roster opening before verifier dispatch and keep the whole-attempt checkpoint at the existing all-reports sharing point; direct unreadable old reports to explicit ordered intake.
- 2026-12-09 — Choice: T5, `docs/guide/asides-diagrams-mockups.md` and `threads.md`: add a comparison question and cross-link in both relevant areas of the index.
- 2026-12-09 — Choice: T5, `docs/guide/assistant-and-project-lead.md`: map the changed done-card source range to `viewer/app/cards.js:691-699` after comparing the old and current operations.
- 2026-12-09 — Choice: T5, `test-support/test-map.json`: group related comparison and upload modules onto their focused fixture sets, add explicit service and card CLI coverage, and retain future workflow/publication names in the matching glob.
- 2026-12-09 — Choice: T5, `viewer/AGENTS.md`: label the workflow and publication modules as pending destinations until their integration lands.
- 2026-12-09 — Choice: T5, `docs/plans/comparison-groups/reports/T5.md`: record endpoint and CLI wiring as an integration recheck rather than claiming it was tested in the absent adapters.
- 2026-12-09 — Choice: T19, `machine/service.js`: use HTTP 503 for exact source read failures, including invalid UTF-8 and oversize data, so the hub cannot mistake failure for absence.
- 2026-12-09 — Choice: T19, `machine/test/comparison-exact-entrypoint.test.js`: exercise the independently integrable exact-reader contract in a separate real-service fixture, with invalid UTF-8 as a deterministic read failure.
- 2026-12-09 — Choice: T19b, `comparison-runtime.js`: use the existing spool interval for a separate unreferenced reconciliation timer, and queue an immediate pass after startup, intake, publish, and abandonment.
- 2026-12-09 — Choice: T19b, `comparison-runtime.js`: derive exact capture roots from the saved reporter's worktrees and machine-derived session TMPDIR, and use only that reporter's registered capture records; reuse the shared connector credential roots. The cleanup adapter is looked up at call time so the cleanup lane can supply it independently.
- 2026-12-09 — Choice: T19b, `comparison-runtime.js`: require saved starter-instance identity for verifier selection, use the saved replacement chain to refuse superseded children, and admit late selected reports independently of active sub-lead status.
- 2026-12-09 — Choice: T19b, `comparison-runtime.js`: authenticate checkpoint proof separately from agent projection, allow only the four specified lookup fields, and use exact runtime route schemas; enforce journal source refusal as 422 so custody can settle it.
- 2026-12-09 — Choice: T19b, `comparison-runtime.js`: treat hub 400, 403, 422 and exact replay-conflict 409 as terminal; keep connection errors, malformed replies, 5xx, 401, 404, 408, 429 and admission-closed 409 retryable.
- 2026-12-09 — Choice: T19b, `comparison-runtime.test.js`: use a single real-journal HTTP fixture with a one-slot roster and a deterministic fake hub, explicit replacement and abandoned attempts, a temporary hub closure, and authentication mutation evidence. The fake cannot establish real hub publication semantics.
- 2026-12-09 — Choice: T19c, `tmp-cleanup.js`: treat any callback result other than `false` as a hold, and exceptions as a hold.
- 2026-12-09 — Choice: T19c, `tmp-cleanup.test.js`: cover the hook independently while service integration is outstanding.
- 2026-12-09 — Choice: T19d, `comparison-cleanup.js`: require exact canonical absolute paths and matching Git common directories; reject symlinks or ambiguous/moved worktrees rather than guessing their identity.
- 2026-12-09 — Choice: T19d, `comparison-cleanup.js`: recognize an already-removed target from both absent filesystem path and absent Git worktree record, persist its session bookkeeping, and allow a missing workspace parent after the final member was removed.
- 2026-12-09 — Choice: T19d, `comparison-cleanup.js`: use a SHA-256 opaque job ID derived from the worker instance and preserve the caller's exact saved instance and per-alias membership in each fingerprint.
- 2026-12-09 — Choice: T19d, `comparison-cleanup.js`: treat any identity, Git, liveness, path or merge ambiguity as a retryable safeguard refusal; the journal supplies no reliable terminal-reason API, so do not fabricate a terminal removal outcome.
- 2026-12-09 — Choice: T19d, `service.js`: fail closed for a comparison worker while its journal is unavailable, or when a matching held report cannot be bound to the exact worker and starter instances.
- 2026-12-09 — Choice: T19d, `machine/test/comparison-worker-cleanup.test.js`: simulate restart using a new MachineService and journal loaded from the persisted session and journal files, without starting a server; inject the crash at the first session bookkeeping write and verify the real Git records on both sides.
- 2026-12-09 — Choice: T22, The focused test checks that public projection does not mutate the saved private session.
- 2026-12-09 — Choice: T22b, `sessions.js`: use `reviewFamilies` to cap new rosters at two for `both`, otherwise one; exact retries retain their original slot count.
- 2026-12-09 — Choice: T22b, `sessions.js`: retain the existing same-run saved build identity for a proven replacement; only stopped same-worktree predecessor and stopped saved children enter the capture grant.
- 2026-12-09 — Choice: T22b, `sessions.js`: reserve the worker attempt UUID when binding the child, including an account wait, and use the same UUID on resume and receipt recovery.
- 2026-12-09 — Choice: T22b, `app-comparison-launch-integration.test.js`: proxy only the specified heads call and forward all other traffic to the existing machine double; preserve socket failure for the lost-response test.
- 2026-12-09 — Choice: T22c, `sessions.js`: use the hook delivery ID as selected event identity, or a fresh UUID when absent; decided under the template, not asked.
- 2026-12-09 — Choice: T22c, `sessions.js`: store `outcome: blocked` only for the exact standard verdict line, allowing the existing replacement helper to use that saved status; decided under the template, not asked.
- 2026-12-09 — Choice: T22c, `sessions.js`: retry each saved pending registration independently and accept only the unchanged record and exact receipt; decided under the template, not asked.
- 2026-12-09 — Choice: T22c, `app-comparison-verifier-delivery.test.js`: use an isolated in-memory hub double for selection and retry because the machine route is not present in this checkout; decided under the template, not asked.

- 2026-12-09 — T4 accepted (band: self): Captured phone and desktop at the approved v3 sizes and reviewed each against its reference. Posted both captures at the accepted-task sharing step. The worker passed 281 browser cases with the existing Firefox touch skip, and the starter passed 14 selected comparison cases and 2 media-retry cases across both browsers. Two starter attempts of the full focused browser command exited 143 late in the run without an assertion failure. A fresh focused run is in progress.
- 2026-12-09 — Choice: T4, `viewer/pages/thread.css` uses the comparison container's 314px inner width as the stack breakpoint so the pane layout follows the available chat width.
- 2026-12-09 — Choice: T4, `viewer/pages/thread.js` uses separate “Open Built” and “Open Mockup” labels to fit the actions in one row at the reference phone width. The picture page provides full-size downloads.
- 2026-12-09 — Choice: T4, `viewer/pages/thread.js` shows a named pair's badge beside the title when the one-screen list is hidden.
- 2026-12-09 — Choice: T4, `viewer/pages/thread.js` disambiguates repeated visible names with dimensions and the bound file's basename after device and state.
- 2026-12-09 — Choice: T4, `viewer/pages/thread.js` rechecks the authorized media URL on Retry and focuses the recovered pane's full-size link. The recovery and the hub's available projection share one mounted media identity.
- 2026-12-09 — Choice: T4, `viewer/pages/thread.js` reads T11's group/entry target and also accepts an explicit target row key or an entry object with an ID.
- 2026-12-09 — Choice: T4, `viewer/test/app-chat-stability.spec.js` projects an existing history marker into a comparison to use the real paging cursors and prefix proof while the independent backend work proceeds.
- 2026-12-09 — Choice: T4, `viewer/test/app-mockups.spec.js` uses optional extracted v3 screen art for the visual captures and fixture media for ordinary runs.
- 2026-12-09 — T7 accepted (band: self): Independently passed all 224 hub and planning checks, including direct and delegated approval, authenticated exact receipt and unmatched retry guard.
- 2026-12-09 — Choice: T7, `viewer/app/threads.js` stores the launch binding on the approval card and limits prior standalone evidence to the current local run, including older sessions with no run ID.
- 2026-12-09 — Choice: T7, `viewer/app/planning.js` applies the latest-card and single-press checks to direct approvals as well as delegated approvals.
- 2026-12-09 — Choice: T7, `viewer/app/planning.js` reconstructs a legacy waiting reservation's approval from the latest accepted press at or before its creation time, then checks that exact press against the current gates.
- 2026-12-09 — Choice: T7, `viewer/app/sessions.js` uses the approval ID `legacy` for an old unanswered start with no accepted press, when a supported read confirms absence.
- 2026-12-09 — Choice: T7, `viewer/app/sessions.js` uses the existing waiting-session retry to recover a lost reply when capacity had been reserved and no foreground start call remains.
- 2026-12-09 — Choice: T7, `viewer/app/sessions.js` inherits a bound build sub-lead's run for the workers and verifiers it starts. A child that still needs provisioning must have that original live starter.
- 2026-12-09 — Choice: T7, `viewer/app/sessions.js` recognizes the machine's explicit missing-receipt response, preserving the unresolved reservation for a generic 404 or identity conflict.
- 2026-12-09 — Choice: T7, `viewer/app/sessions.js` clears an unanswered record after a confirmed stop and retains stopped status when a receipt recovers an already stopped pane.
- 2026-12-09 — Choice: T7, `viewer/test/app-comparison-launch.test.js` uses an in-process hub fixture to check save ordering and a real isolated hub to check the private header and the rollout paths.
- 2026-12-09 — Choice: T7, `viewer/test/app-planning-remote-single.test.js` uses the existing isolated remote machine fixture to run and read back a direct nondelegated launch.
- 2026-12-09 — Choice: T7, `viewer/test/helpers/app-machine.js` enables guard support by default and models old software by omitting the capability and returning a generic unsupported-route response.
- 2026-12-09 — Choice: T7, `viewer/test/app-planning-approval.test.js` and `viewer/test/app-planning-experience.test.js` keep the existing scripted pane sets and publish a guarded pane only after the real launch returns.
- 2026-12-09 — Choice: T7, `viewer/test/app-hub.test.js` verifies one lost response followed by an exact read and exercises waiting recovery through the existing usage-triggered retry.
- 2026-12-09 — T14 accepted (band: self): Independently passed 19 worker-result and custody checks with real Git and journal. T19 owns HTTP and replay integration.
- 2026-12-09 — Choice: T14, `comparison-worker-results.js`: expose prepare, bind and proof functions with a required machine-supplied asynchronous live-session predicate; T19 owns the actual tmux and current-record check (interface question sent to lead).
- 2026-12-09 — Choice: T14, `comparison-worker-results.js`: accept full lowercase SHA-1 or SHA-256 only and require each commit to be an ancestor of that checkout's current HEAD; reject abbreviated or detached unrelated revisions.
- 2026-12-09 — Choice: T14, `comparison-worker-results.js`: require the report to be a committed regular blob even when a structured attachment is present, and limit Git output to 128 KiB for the report.
- 2026-12-09 — Choice: T14, `comparison-worker-results.js`: auto-read only unambiguous Markdown screenshot headings with bare backticked absolute-path list items, single inline backticked screenshot, or explicit none; all other formats remain held for explicit intake.
- 2026-12-09 — Choice: T14, `comparison-worker-results.js`: use the journal delivery ID as the proposed hidden result ID, and reject spooled responses as acceptance; duplicate accepted hub responses bind the same ID.
- 2026-12-09 — Choice: T14, `comparison-worker-results.js`: expose the persisted sealed JSON as a string and verify the checkpoint's canonical roster alongside its stored member IDs; remove report paths and allowlist scope fields.
- 2026-12-09 — Choice: T14, `comparison-worker-results.test.js`: use temporary Git repositories with a real journal and intentionally unavailable capture or relay adapters to exercise the sealed proof without external services.
- 2026-12-09 — T17 accepted (band: self): Independently passed 223 machine tests, including the exact standalone capture from a stopped verifier. Moved the canonical path/device/inode check into the shared opened-source guard and passed 11 descriptor and comparison service checks. T22 owns trusted hub-side ancestry.
- 2026-12-09 — Choice: T17, machine/service.js, legacy direct reporters: backfill starter-instance bindings only when saved same-thread creation and stop times establish that the child belongs to the stored starter lifetime; otherwise refuse.
- 2026-12-09 — Choice: T17, machine/service.js, state worktrees: preserve the prior ordinary-file allowance for the machine worktrees root while applying the shared credential and capture checks.
- 2026-12-09 — Choice: T17, machine/service.js, source refusal: retain existing static file validation messages and 422s, and use a static 403 for opened-source project-lead refusals.
- 2026-12-09 — Choice: T17, machine/service.js, grant persistence: retain each named predecessor instance as well as each named reporter instance, and compare a replacement retry's token, attempt, role, thread and immutable grant.
- 2026-12-09 — Choice: T17, machine/service.js, credential roots: derive adapter default login environments and usual homes, include saved named-account directories and resolve relative configured secret files against the service working directory.
- 2026-12-09 — Choice: T17, machine/service.js, descriptor verification: add the optional afterUploadOpen fixture hook to swap a path after validation without changing the descriptor used for copying.
- 2026-12-09 — Choice: T17, machine/test/upload-source-integration.test.js: use isolated fake tmux with authenticated HTTP start/stop and card routes, registry-backed PNG files and dummy private-state aliases; seed foreign and wrong-thread records to exercise refusals.
- 2026-12-09 — Choice: T17, machine/test/upload-source-integration.test.js: add a legacy lifetime backfill restart case and an explicit guarded-launch suite because the implementation changes launch persistence.
- 2026-12-09 — T20 accepted (band: self): Independently passed 16 workflow, roster and result checks. The starter corrected exact retry after HEAD changes and the legacy standalone capture wire, then passed all 17 checks.
- 2026-12-09 — Choice: T20, `comparison-workflow.js`: the trusted head resolver accepts the exact machine request body and returns the revision directly; T22 adapts the transport response.
- 2026-12-09 — Choice: T20, `comparison-workflow.js`: pending and in-progress pinned tasks are eligible for trusted acceptance, while finished or blocked tasks are not.
- 2026-12-09 — Choice: T20, `comparison-workflow.js`: trusted predecessor proof includes both exact predecessor and replacement launch identities and the build, including when validating a pre-upgrade record.
- 2026-12-09 — Choice: T20, `comparison-workflow.js`: a persisted capture grant carries machine and build identity as well as thread/run and predecessor reporter identities; invalid inherited entries are omitted when their saved identity no longer matches.
- 2026-12-09 — Choice: T20, `comparison-workflow.js`: accepted registration receipt is `{accepted: true, result_id}`; the caller authenticates the machine response before reconciliation.
- 2026-12-09 — Choice: T20, `comparison-workflow.js`: the optional close callback receives the exact round and child identity and owns checkpoint-aware transport semantics.
- 2026-12-09 — Choice: T20, `wc.js`: numeric slot validation is limited to the new verification slot flag; existing reviewer round, standalone and post-verification routes remain otherwise unchanged.
- 2026-12-09 — Choice: T20, `app-comparison-workflow.test.js`: focused in-memory fixtures use trusted adapters and exercise mutation sensitivity without live endpoints.
- 2026-12-09 — T21 accepted (band: self): Independently passed five local authority checks. T19 owns wiring from real saved machine records.
- 2026-12-09 — Choice: T21, `normalizeActiveAgent`: accept only the machine's `ready` status and reject recovered, ended, stopped, archived-pending or explicitly unstarted sessions.
- 2026-12-09 — Choice: T21, `normalizeActiveAgent`: require an exact unique saved session snapshot and treat the newest nonplanning sub-lead by creation time in the thread as current; ties fail closed even if the newer record stopped or has another build.
- 2026-12-09 — Choice: T21, `comparison-authority.js`: use generic 403 errors and return cloned private adapter data; no journal entry bodies are returned.
- 2026-12-09 — Choice: T21, `resolveReport`: require one bound journal record and one exact reporter session started by the active sharer; verifier reports must also be the latest child of a complete saved round.
- 2026-12-09 — Choice: T21, `resolveCohort`: use the worker acceptance ID or verifier round ID directly as the cohort ID, rejecting collisions and duplicate records; slot numbers are one-based.
- 2026-12-09 — Choice: T21, `resolveCohort`: require complete linear replacement chains with unique names and attempts, and strictly later child creation times; reject forks, missing predecessors and inconsistent round metadata.
- 2026-12-09 — Choice: T21, `resolveCohort`: accept evidence and no-evidence records equally, retaining only their exact scope and bound result ID; require full lowercase SHA revisions or alias-to-SHA maps.
- 2026-12-09 — Choice: T21, `resolveAbandonment`: require a distinct newer complete machine-recorded round started by the same active sharer, all older round sessions earlier than all newer ones, at least one matching older report and no checkpointed or already abandoned older reports; allow unbound older reports and return scopes only.
- 2026-12-09 — Choice: T21, `comparison-authority.test.js`: use deterministic in-memory snapshots, isolated private-path examples, five grouped tests and five temporary mutation checks.
- 2026-12-09 — Choice: T4, screenshot sharing: saved the approved-reference comparison captures as separate legacy Built image cards. The existing image CLI accepts paired mockup paths from this plan, while the approved v3 mockups are stored in the earlier mockup-replies plan. The v3 artifact references stayed in their original plan.
- 2026-12-09 — Choice: T20, integration correction: the replacement grant now returns only the machine-approved thread/run/predecessor fields. Same-run standalone history can qualify, and an exact saved round is replayed without rereading HEAD.

- 2026-12-09 — T14 first attempt returned blocked at `ef8372aba83ec328badc170d810ea2bbad56f454` without a runtime change. Narrowed it to checked worker result intake and sealed proof. T21 owns machine cohort authority and verifier holds.

- 2026-12-09 — T2 accepted (band: self): independently passed all 33 focused media and archive-adjacent tests. Checked exact source pins, authorized public access and retry. T19 must supply the explicit exact remote-reader outcomes. Verified integrated access and projection tests with ordinary positive-index filenames and old-run retraction.
- 2026-12-09 — Choices: T2, source: check for known foreign members after local miss, allow safe explicit paths with no substitution, use saved primary checkout context, and pin strict UTF-8 content.
- 2026-12-09 — Choices: T2, public read: use the receipt run when a group lacks one, allow previously authorized pinned media while visible, restrict first-time pinning to open threads, and disable caching for reserved images and exact media reads.
- 2026-12-09 — Choice: T2, fixtures: use isolated hub HTTP and lock fixtures, a scratch Git checkout and an authenticated machine double. Integrated work narrowed reservation to the zero prefix and private staging so ordinary upload names remain valid.
- 2026-12-09 — T15 accepted (band: self): independently passed 213 result and hub fixtures. Added a machine-checked worker revision proof distinct from launch base, stripped raw comparison attachment from relay card, and accepted transcript-selected verifier events without forcing a committed report file. All 5 result identity fixtures passed on the integrated shape.
- 2026-12-09 — Choices: T15, authority: private receipt store by machine key, selected event identity and exact checked revision and report alias, stable event IDs, exact final cohort check and rejection on missing machine adjunct.
- 2026-12-09 — Choice: T15, evidence: use fake-authority fixtures for policy and the real card accept handler for result delivery and idempotence.

- 2026-12-09 — T3 accepted (band: self): independently passed 14 custody tests. Reviewed the sealed wire, persistent private staging, exact receipt, source handle and deferred cleanup checks.
- 2026-12-09 — Choices: T3, journal identity and reconciliation: schema 2, canonical authenticated scope hash and random reserved delivery IDs, checkpoint sequence by local run, and independent oldest-ready report processing.
- 2026-12-09 — Choices: T3, source and staging: private upload-adjacent staging for atomic rename, bounded descriptor reads and digest checks, spent stage cleanup with finalized retention left to existing Archive.
- 2026-12-09 — Choices: T3, evidence: generic unavailable reasons, validated receipt entry order and opaque card IDs, invalid optional field handling, attempt-level abandoned and cleanup holds, safe design names and bounded structured GAP IDs.
- 2026-12-09 — Choice: T3, tests: real process termination between stage/rename phases plus opened-source, sibling delivery, late reporter and partial cleanup fixtures.
- 2026-12-09 — T6 accepted (band: self): independently passed 7 adapter tests. Joined its preparation contract to T3's real journal, then passed all 22 custody and adapter tests including correction and withdrawal through restart and local checkpoint.
- 2026-12-09 — Choices: T6, authority and private output: normalize trusted build subjects, require full revision and sealed scope, merge per-entry choices, distinguish legacy list and correction, allowlist status and check exact protected/capture descriptor identity.
- 2026-12-09 — T11 accepted (band: self): independently passed 104 projection and history tests. The integrated target carries the projected entry and group, and nested projection removes result, approval and capture grant bindings.
- 2026-12-09 — Choices: T11, presentation: safe exact public mockup path, unretracted available Built card only, stored order fallback, allowlisted statuses and text, exact group and entry target.
- 2026-12-09 — Choice: T11, evidence: used a seeded grouped image with owner and source path to verify Check 4 public projection; the real archive keep scenario remains pending.
- 2026-12-09 — T16 accepted (band: self): independently passed 7 publication policy tests and reran the integrated relay contract. The integrated branch accepts the machine's numeric checkpoint time, preserves immutable replay across machine/run changes and prevents a second checkpoint from publishing the same result.
- 2026-12-09 — Choices: T16, admission: canonical payload digest, bounded public labels and exact IDs, saved sharing timestamp for group and cards, atomic private snapshot save, scoped replay and explicit unpaired receipt.
- 2026-12-09 — Choice: T16, evidence: injected trusted adapters and modeled the archive lock in fixtures. Real media routes and archive compatibility remain integrated checks.
- 2026-12-09 — T7 second attempt returned a partial hub launch implementation at `de202145d` with focused tests passing and shared fake/legacy planning tests failing. Rebriefed at Heavy for exact fixture and guard integration. T17 first attempt returned blocked with no product code; a narrowed retry uses the lead-confirmed authenticated predecessor grant.

- 2026-12-09 — T10 accepted (band: scout): independently passed 83 picture and spot-comment cases with one existing Firefox touch-only skip. Matched the compact projection's retryable state in the integrated worktree and reran 14 comparison cases in Chromium and Firefox. The combined exact return against real chat projection remains an integrated build check.
- 2026-12-09 — Choice: T10, retry: use the agreed retryable availability state in the integrated picture view.
- 2026-12-09 — Choice: T10, comments: use the entry name, then title, then file basename for the label when no separate mockup title is supplied.
- 2026-12-09 — Choice: T10, Built source: accept an embedded redacted image card or resolve it from public card metadata, applying type, file and retraction checks either way.
- 2026-12-09 — Choice: T10, validation: reject a mismatched compact entry and retracted Built card, and test a point and rectangle across two full-size entries using the same mockup.

- 2026-12-09 — T9 accepted (band: self): reviewed registered capture creation and identity matching, and independently passed all 5 source and capture fixture tests. T17 connects the captured identity to the opened upload descriptor.
- 2026-12-09 — Choice: T9, registration: key by exact thread, session and authenticated instance, store canonical path and string-encoded device and inode, and skip unbound sessions.
- 2026-12-09 — Choice: T9, integration: export an opened-descriptor matcher and preserve the existing screenshot producers and retention limits.
- 2026-12-09 — Choice: T9, tests: simulate Linux stop and archive removal with synthetic files and use a fake PowerShell destination.
- 2026-12-09 — T6 returned a tested but incomplete adapter at `31c24d9981526f5daa365a43f2eb78296e7ac59e`. The fresh attempt has the agreed sealed relay contract and is limited to the machine comparison request adapter; real machine and hub entry points remain under T14.
- 2026-12-09 — T2 reported a partial media reader at `1f05a7d8e`. Narrowed T2 to media and route access on a fresh Heavy attempt. T15 and T16 own the hidden result trust and gallery-independent group receipt.

- 2026-12-09 — T3 second attempt ended without reporting. I independently ran 10 passing journal fixtures on its uncommitted work. Preserved the working files for a fresh Heavy attempt and specified the confirmed publication payload, final basename and receipt.
- 2026-12-09 — T9 ended without reporting while capture ancestry was being clarified. One isolated capture fixture passed when I ran it. Preserved the working files and narrowed a fresh attempt to exact managed capture registration and checks; the normal service adapter owns authenticated starter ancestry.
- 2026-12-09 — T11 ended without a result. I independently ran the 102 existing and new chat tests on its uncommitted work. Preserved the working files for a fresh attempt with agreed hub storage and public privacy fields.
- 2026-12-09 — T4 second attempt returned unmerged at `6f041d8ff48d491a467380c8fb8a0f4847981271`. The earlier browser set passed before its final polling change. The changed-summary fixture then failed at each width in both browsers. Rebriefed at Heavy against the exact compact response and polling contract.

- 2026-12-09 — Assigned separate atomic hub delivery policy to T16. Exact media, hidden result authority and the real HTTP entry point remain in their respective tasks.

- 2026-12-09 — T1 accepted (band: self): independently passed 224 machine tests, including all 6 guarded launch fixtures. Reviewed exact receipt recovery, new-provision version check, launch identity and stop behavior.
- 2026-12-09 — Choice: T1, admission: validate scope against build roles and safe names; require a full lowercase version hash and bound optional report metadata to 16 KiB.
- 2026-12-09 — Choice: T1, receipt: compare exact token, build and report on guarded retry. Use private start-token proof only for legacy records without an attempt.
- 2026-12-09 — Choice: T1, restart: store prepared and dispatched phases, use a tmux launch UUID and only retry a prepared record when absence is confirmed. Keep uncertain dispatch pending.
- 2026-12-09 — Choice: T1, lifecycle: fence visibility and machine access while pending, preserve the direct fallback only before tmux dispatch, use exact stop targeting and preserve an archive stop guard.
- 2026-12-09 — Choice: T1, verification: use an isolated fake tmux registry across service restarts, including wrong same-name and unavailable service cases.

- 2026-12-09 — T13 accepted (band: scout): independently passed 78 CLI and protocol checks. The retry fixture returns an explicit HTTP 503 and checks identical retries. A lost response after durable acceptance remains a journal and integrated service check.
- 2026-12-09 — Choice: T13, result envelope: validate 128 KiB and 100 entries at the CLI, leaving per-entry normalization to machine intake.
- 2026-12-09 — Choice: T13, private commands: permit empty status filter, preserve the private server receipt and accept a null mockup as withdrawal.
- 2026-12-09 — Choice: T13, validation: run the command process against an isolated HTTP endpoint, including a temporary bad route check.

- 2026-12-09 — T12 accepted (band: scout): checked helper boundaries against the plan and independently passed all 4 policy tests. T14 must supply the authoritative blocked outcome, cap allocated slots to the approved roster size and save bindings before starting.
- 2026-12-09 — Choice: T12, round store: synchronous policy methods with detached results and 409 errors. The adapter saves under the thread lock.
- 2026-12-09 — Choice: T12, round identity: UUIDs, one-based slots and 40- or 64-character lowercase revisions. Open keys are scoped to the starter and a replacement opens its own round.
- 2026-12-09 — Choice: T12, child lifecycle: seal requires all slots bound. Exact child replay is read-only after seal and cross-round reuse is refused. Preserve prior child history and use the latest eligible child per slot.
- 2026-12-09 — Choice: T12, tests: use isolated in-memory thread records for policy, with true launch and sharing integration covered by T14.
- 2026-12-09 — T10 had a partial implementation at `624c78c6b18c3b5f10868d1366a0090b6678e8a4`. Two test runs failed, including the asynchronous send assertion. Assigned a fresh attempt with the fixture correction and temporary-half retry.

- 2026-12-09 — T7 stopped after ending without a result and with uncommitted press edits. Narrowed its retry to accepted press, build mode and exact launch receipt recovery. T12 now owns planned roster policy while T14 owns integration.

- 2026-12-09 — T2 and T4 ended with no result and their follow-up messages remained queued. T2 had a route stub and fixture in its worktree and T4 had no edits. Stopped both attempts. Rebriefed T2 for admission and private media and T4 for the comparison renderer, with projection and full-size navigation split off.

- 2026-12-09 — T1 second attempt stopped at `ed969093d` after the focused test double counted its systemd fallback. The candidate was unverified. Rebriefed at Heavy to verify the machine guard and reconcile a persisted pending launch after restart.

- 2026-12-09 — T8 accepted (band: self): inspected the opened-source helper and fixtures and independently passed all 3 focused tests. T6 will supply the real configured and connector-derived defaults and exact authorized capture records to the shared guard at each copy entry point.
- 2026-12-09 — Choice: T8, opened source: returned a Node FileHandle and bigint stat with explicit caller close ownership; reused the existing extension policy and default 25 MiB cap.
- 2026-12-09 — Choice: T8, source aliases: refused multiply linked sources and required a stable descriptor device/inode.
- 2026-12-09 — Choice: T8, credentials: accepted machine-derived configured and environment roots in addition to conventional provider and named account storage.
- 2026-12-09 — Choice: T8, role restriction: an omitted allowedRoots makes no additional role restriction; an empty list permits only exact allowed paths.
- 2026-12-09 — Choice: T8, descriptor fixture: swapped the pathname after authorization and checked that the opened handle still reads the original bytes.

- 2026-12-09 — T3 first attempt returned an unfinished prototype at `6f33fef0772e468e00aa288180aa1d74942f2095`. The gated fixtures failed, so it was not integrated. Split source authorization into T8; T3 retains the custody journal and format.

- 2026-12-09 — T1 first attempt committed a blocked report at `bca5d10ff9209db3b7edaaf20788a2e43a8beb42` and no production changes. Existing launch suites passed as a baseline. Narrowed T1 to machine guarded launch and exact read-only recovery. Carved hub accepted-press and roster work into T7.

- 2026-12-09 — Checks Once Built 1, 3 and 5 belong to T3. Check 4 belongs to the integrated build, with T2 and T11 fixture evidence. Check 2 remains with the accepted follow-up.

- The default branch already includes parent PR #359 at `be105cff3`.
- The map checks the merged parent at `be105cff3`. The approved HTML and pre-split prose differ on the pane and list placement. Decision 4 follows the approved HTML.

- Pending review decision, Round 3: split the archive and handoff lifecycle work into a dependent follow-up or keep it here. The core comparison work still covers build and verification chat, screenshot retries, and missing-file fallback. Exact proposed child:

  Title: "Keep comparison groups through archive and handoff"
  Summary: "Carry grouped Built | Mockup reports through archive and handoff. Build on the comparison group feature in branch wc/d1ba1ff177aa and docs/plans/comparison-groups/PLAN.md. Use the Archive and handoff section and the comparison decisions and findings in its Review Rounds. Preserve published evidence, account for submitted groups before closing, and recover interrupted operations without losing available files or changing the current thread state. Cover Archive and Advance on a thread already handed off, an interrupted Archive after files moved, trusted local media retention, and portable committed mockups on the receiving machine. Keep the approved comparison view, report status, task acceptance and verification decisions."
  Depends on parent: yes
  Commits: null
  Group: "d7bba438"

- Round 3 archive and handoff split card: `54764c72-6306-4ae0-949e-3e113fc37c9c`.

- The Round 3 scope card closed on a request for clarification. The existing scope still applies. Reissue the same exact proposed child with the effect of the split stated plainly.

- Round 3 replacement archive and handoff split card: `d9e7ae1c-3095-447f-aab9-fa02f843ea40`.

- Scope split approved on `d9e7ae1c-3095-447f-aab9-fa02f843ea40` and confirmed on `fdae3bd5-9df3-499a-9852-4ad18813e39c`. The full pre-split Archive and handoff Spec remains available at `b6de045dee36a35d840c85267f3f4bdf672bb18f:docs/plans/comparison-groups/PLAN.md`. Review Rounds preserve the lifecycle findings.
- Outstanding archive and handoff follow-up: post the exact saved child above with review approval `d9e7ae1c-3095-447f-aab9-fa02f843ea40`.

- Archive and handoff follow-up saved. Stub card: `b2daceb9-32e0-41c0-933a-8734afbdb7f3`.

- Pending review check-in after Round 6. Three rounds since the archive and handoff split have refined how comparison files stay private and how builds already running during an upgrade share screenshots. Offer Keep going to review the revised chat plan, or Talk about it to pause and discuss it.

- Round 6 review check-in card: `1b297eb2-f042-4790-876c-8bd6b041ccd7`.

- Round 6 review discussion question: `928e1a47-c8a7-4aff-bb69-f3391b698254`.

- Capped review candidate after Round 8: Spec revision `90cae46ccf8b3fd6a149baceef9802e52f1ed4b2`. Scope is grouped Built | Mockup reports in build and verification chat. Proposed checks to carry: Check Once Built 1, 3, 4 and 5. Pending Move to build or Pause here.

- Capped review choice for `90cae46ccf8b3fd6a149baceef9802e52f1ed4b2`: card `dcd71eaa-6a8f-4485-aa16-1b7a84f00505`.

- Intended approval candidate: capped Spec `90cae46ccf8b3fd6a149baceef9802e52f1ed4b2`, with the report-to-chat diagram and Check Once Built 1, 3, 4 and 5. This committed approved PLAN.md is the revision to show on the Start building card.
