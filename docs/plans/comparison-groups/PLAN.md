---
slug: comparison-groups
status: ready-for-review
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

## Spec

At the existing screenshot sharing step, queue one comparison row for each passing task or planned-verification report with screenshot evidence. The row keeps its screens and original report label together through retries, restart, Archive and supported handoff. The reader can select a screen, compare the two available halves and reopen the exact evidence later. This implements the confirmed IDEA and parent Decisions 19–20, including the comparison parts of Decisions 6, 8, 11, 13 and 16 and Review Rounds 1–4. Read with `fe4d80e22:docs/plans/mockup-replies/PLAN.md:62–81,97–105`. Designer publications, the Mockups overlay, design agreement, task acceptance and verification decisions keep their existing contract.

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

Use the saved hidden result card ID and bind it to thread, origin run, reporter role/session/start attempt and checked revision. Workers additionally bind the task ID and its successful result to that worker's acceptance instance. For planned verification record a round ID and displayed attempt number before launching the roster. Bind each child attempt/slot and checked revision to that round. A blocked slot replacement is explicit and takes a new child/result ID. Seal the final roster at sharing. Use full trusted SHAs from launch/result records, with alias-to-SHA maps for multi-repo. Same-commit reports and replacement attempts keep distinct IDs. Replay uses the original result ID. Expose it in the owning starter's private notice/status. Other verifiers keep their existing workflow. See `viewer/app/cards.js:68–82,719–726` and `viewer/app/sessions.js:512–524,539,689–738,2436–2459`.

Use a bounded optional versioned attachment on worker results and the same structured entries in a delimited section in the verifier's final report. Parse after the existing provider reader selects the report. Each ordered entry has a report-local ID, screen name, optional device/state, screenshot path or explicit capture failure, optional exact mockup and structured observations. For a worker result with comparison evidence, the source machine derives the retry key from thread, run, authenticated worker start attempt, task, report path and full committed revision. Use the committed revision and repo identity per alias for a multi-repo report. Reserve the original result delivery ID, canonical payload and intake jobs in one durable write before relay or copy. Resubmitting the same report through the same command reuses the receipt. Reject conflicting payload under that key. A distinct committed report revision or replacement worker has a distinct identity. Bind custody to the authoritative hidden result ID at hub acceptance. The hub retains the scoped key and result ID for the thread lifetime, including when the generic delivery window rolls over. Legacy result submissions retain their existing behavior. Give each report and entry opaque public IDs. Record available screenshot dimensions and trusted mockup dimensions. Preserve valid screenshots if optional comparison fields are malformed.

For a named pair show “N gap(s)” for distinct tagged GAP IDs per screen, “Difference reported” for other explicit differences, “Matches” for an explicit match without contrary observations, or “Unreported”. Tag existing verifier GAPs with report-local IDs and one or more entry IDs without changing verdict syntax, writing a duplicate finding or altering triage. Built-only entries have no badge. Missing media does not change the report evidence. A public summary and entry notes come only from explicit sub-lead input. Never quote private GAP text or infer a match.

For old reports use the exact ordered screenshot list with IDs assigned once by result ID and ordinal. If unable to parse an old layout, the owning sub-lead supplies its explicit list at intake before cleanup. Legacy named pairs are Unreported. A report with no evidence gets no row. Reported losses and failed captures get unavailable entries. Existing standalone cards retain their original rows and links. See `protocol/app/worker.md:67–77`, `protocol/app/verifier.md:92–97` and `protocol/app/sub-lead.md:344–359`.

### Exact mockup identity and reads

Prefer the exact same-thread member ID recorded by the agreement or named in the report. Persist member identity, plan, directory, name and dimensions independent of gallery current. A well-formed missing/deleted/retracted historical member or unreadable file leaves Mockup unavailable. A known foreign ID, wrong kind, malformed/path-escaping reference or conflicting asserted metadata is a pair refusal identifying the entry. Keep Built independently and never substitute a similarly named screen.

Bind legacy `{artifact|graph,width,height}` to the trusted primary plan from the report's build context at intake. Use the indicated directory. For the old bare graph input only, canonicalize to the same name in artifacts once when graphs is definitively absent and the exact artifact exists. A timeout or failure keeps the exact graph target. Explicit paths and resolved refs never switch directories. Current slug and gallery selection do not retarget history.

Reuse the authenticated member resolver and strict lower-level HTML reader for saved legacy refs through a thread/entry route. Resolve the owning primary repo locally or through the authenticated machine reader, using its checked SHA/ref and never a composite head or another member's checkout. Use a committed source when known, otherwise the bound live worktree under immutable mockup naming. Persist the exact resolved content identity and require a match on later reads. Archive reads the bound commit or its exact identity under the existing archive branch policy. Keep strict path, regular blob/file and size checks. Missing, purged or temporarily unreachable media affects that half only. Standalone cards keep their old routes. See `viewer/app/cards.js:281–286,382–402`, `mockup-files.js:11–57`, `remote-plan.js:7–19`, `multi-repo.js:8–14,35–36`, `routes.js:1044–1050` and `machine/service.js:97–107,125–166`.

### Custody and sharing checkpoint

1. Copy report screenshots privately on the source machine into storage outside disposable worktrees and TMPDIR. The machine preserves the registered capture roots for in-scope reporters from report intake through custody settlement. Enroll structured entries at worker report submission or verifier final-report selection. For a legacy report that needs interpretation, retain the roots while the starter can provide its list. End that hold at the first of the starter's disposition, the existing sharing step, closing or abandonment of the attempt, or 24 hours from report intake. At sharing, a known capture with an unreadable source becomes an unavailable entry. If the legacy report has no identifiable capture, record the unparsed evidence privately and follow the no-evidence rule. A verifier attempt that ends without reaching sharing stays private. Deliver the existing result or report notice on its existing schedule. Copy work and retry stay independent of report delivery, task merge and verifier triage. Hold only destructive cleanup of the source worktree and TMPDIR, including after ordinary stop, replacement or process exit. Release each hold after the source is copied or has a recorded terminal unavailable disposition. When an accepted worker's Worktree Remove request passes the existing stopped and merged checks and custody alone is pending, the machine journals a cleanup job scoped to that exact worker and member worktrees. The machine retries it after settlement and after restart without the sub-lead. Recheck identity, stopped state and the existing merged safeguard before removal, including partially completed multi-repo cleanup. Preserve the ordinary refusal if a safeguard fails. Lead-started post-verification follows its existing workflow.
2. Use the reporting session's registered worktrees/member worktrees, session TMPDIR and own managed capture directory. Reject sibling/host paths and escapes. Verify supported image type, regular file and 25 MB limit on the opened source. Reuse upload reservation and keep storage. Journal the immutable report/entry source and handle, with recoverable reservation and atomic write/rename. Lost acknowledgements and restart reuse the same bytes/receipt. Staged/partial uploads must be inaccessible through generic file routes. Serve a staged asset as published only with a matching published card binding, through the authorized hub. Clean abandoned intake and unreferenced copies under thread/upload cleanup.
3. At the existing passing-task screenshot step, submit the accepted report to the source machine's local journal. At the existing all-verifiers-returned step, submit the entire eligible set, including no-evidence dispositions, in one local journal write before delivery of any batch. Record original report and attempt IDs, checked revisions, ordered entries, pending or settled custody slots, requested pair or withdrawal, public fields, sharing time and report order. This write enrolls the complete set for delivery. A handle may settle later and the pair can still be unchecked. The checkpoint receipt confirms the local write. Hub acknowledgement, copying and pair validation are outside the critical path for task merge and verifier triage. Retry an uncertain local receipt by the same checkpoint key. A confirmed local write failure is visible in the workflow's evidence status, with the source retained for an exact retry where possible. It does not change the task or verification decision. Only a successful sharing checkpoint authorizes delivery.
4. On restart query the source machine's journal privately by original attempt and reconcile every checkpointed report, including those whose individual dispatch never started. Close interrupted uncheckpointed attempts, including their late results, without publication. Keep the existing fresh-attempt and verdict rules. Task recovery reuses the original accepted instance while an unaccepted result remains private.

See `protocol/app/sub-lead.md:42–62,234–242,344–359`, `machine/service.js:715–729,769–786,2145–2160`, `machine/lib/tmp-cleanup.js:355–375` and `viewer/app/state.js:527–547`.

### Delivery and durable outcomes

- Expose private evidence status and intake, and `card.js publish-comparisons <json-file>` for the active build sub-lead's local sharing checkpoint. The machine authenticates the submitter, binds the checkpoint to the recorded run, attempt, reporter set and entry sources, and serializes admission with its thread lifecycle fence. It derives one delivery batch per report. Reconcile from the journal on restart or periodic work, including when the submitting session has ended or missed the local receipt. Relay with the owning machine's existing authentication. The hub verifies the machine, thread, original run and report membership, and that the relay attests to a checkpoint admitted under the active build sub-lead. The machine rejects new checkpoints or changes from ended or wrong-role sessions, planning assignments and other runs. A batch request cannot replace an enrolled batch. Require explicit comparison support and distinguish a local checkpoint receipt from the hub's final publication receipt. Keep legacy image delivery independent.
- During report preparation the active sub-lead may check a pair and correct or withdraw it under the same report and entry IDs. This optional check returns the exact refused entry and never delays the sharing checkpoint. After enrollment, validate each report independently and settle permanent refusals or withdrawals as “Mockup unavailable” immediately, without waiting for a correction. A temporarily unreadable exact authorized mockup keeps its binding and uses the retryable read state. Keep Built and all unaffected entries. Finalize a pending copy with its stable handle or explicit terminal loss. Seal the report's delivery payload before the first relay, then retry it exactly. At admission the hub settles any late permanent media or pair refusal as an unavailable half in the same transaction, without storing the invalid reference in public data. A structural authorization or identity conflict refuses the request as a whole. Record the exact refusal and retain the authoritative local record. Store pending transport/copy outcomes separately from terminal media loss and publication. A delayed file or lost acknowledgement stays accounted for.
- A finalized report commits its full group, available Built image cards, entry aliases and terminal receipt in one hub transaction. Use stable card IDs allocated by report and entry, or preserve an already assigned exact screenshot card ID for a known group entry. No partial row, orphan card or duplicate publication after lost response. Exact replay returns original group/entry/card IDs, time/order and outcome even after worktree removal, later reports, frozen/archived state or replacement. Reject changed payload under that key. Keep receipt identity for the thread lifetime, independent of the generic last-500 deliveries. Retry pending reports independently in durable order and allow a ready sibling report to appear while another waits. A terminal partial/failed-media report returns per-entry reasons and displays the available evidence and explicit unavailable slots. Archive and handoff may proceed once the authorized batches have a recoverable terminal accounting. Preserve the existing loose-image spool workflow.
- `machine/service.js:5009–5021` provides the explicit gallery receipt pattern; `:5081–5116,3645–3720` shows why the ordinary card spool is insufficient. `viewer/app/gallery.js:151–166` checks caller and replay, and `viewer/app/cards.js:290–308` has the rolling delivery deduplication. Reuse thread-save and authentication plumbing, with comparison-specific authorization, records and reconciliation.

### Order, paging, links and public data

Project one `comparison:<group-id>` row before slicing the 50-row pages. Sort by saved checkpoint sharing time, keeping ordinary tie order, then parent design order, then saved comparison sequence and roster order. Delayed publication backfills that position. Keep grouped Built cards for Files/picture and suppress their independent chat rows. Compact and full/fallback use the same projection, including imported rows ahead of new activity. Fingerprint order, visible fields, targets and availability. Append preserves the prefix revision. Backfill or a changed prefix reconciles around a surviving anchor and discards stale responses.

Resolve row, exact entry and grouped Built card targets before paging. Off-page targets and picture return select the exact entry. An exact missing/retracted target reports its state. Bare group targets use saved selection or the first entry. Keep full card lookups and Files metadata independent of visible pages, including trusted entries retained past the import cutoff. For imported missing Built, its original `picture?thread&card&view=image` displays the entry's unavailable state. A linked mockup retains its original design navigation home.

Allowlist public labels, captions, IDs, status/counts, dimensions, order and authorized actions in chat, compact/full cache and fallback, Files, picture, poll/list and handoff. Keep local paths, tokens, sessions, raw GAP IDs and content, report/commit metadata, custody bindings and receipts private. Only a published, verified association enables access to comparison media. Allow only bounded public text under existing credential guards. Keep named mockup identity for picture/comments. Preserve hidden result and sent-comment filtering. `wc.js session history` stays with its existing human/lead and decision contract. See `viewer/app/compact.js:70–81,129–187`, `chat.js:454–502`, `chat-cache.js:21–35`, `history.js:30–47`, `routes.js:1156–1171` and `viewer/pages/thread.js:260–317,1409–1416,1716–1725`.

### Archive and handoff

Before Archive computes its keep list, Export freezes or Advance claims, persist a boundary reservation on the hub with a unique operation ID, original run, generation and action. Extend Archive and Export with this identity and reserve Advance's identity before preclaim, then use it in the existing operation journal. The owning machine atomically checks its outstanding comparison receipts and attempts the closing fence under that identity. If any batch is pending, it returns a retryable outcome without holding the fence and schedules relay independently. A pending batch leaves the thread open with bytes preserved. A boundary that holds the hub thread lock must never wait for an incoming relay. If the machine has a publication receipt, the hub's corresponding group must already be durable before the boundary builds its snapshot. Permanent media errors can resolve to explicit unavailable slots.

Once acquired, the fence blocks new checkpoints for the reserved run. Release the exact reservation on refusal, cancellation or any known failure leaving the thread open, including failed export validation or push. Keep release work durable until the machine confirms it. Replay using the same operation ID and generation, and reconcile an ambiguous outcome against authoritative archive, export or handoff state and the existing operation journal. On restart, cancel and release a reservation that never crossed into a live boundary operation. For a boundary already in flight, finish its journaled work or rollback before deciding release. On success, archive or export closes the generation and Advance consumes it, reopening admission only for the next valid run. Undo follows the existing reopen transition. Stale fence releases cannot open a later reservation or generation. Protect the referenced media through the boundary. Keep confirmed, locally available published comparison files through Archive, including trusted retained entries with an ended owner. Discard private unshared intake under normal cleanup. Continue serving kept media and the other available half. Frozen/archived threads admit no new group and exact receipt replay is read-only.

Read v1–v5. Use v6 only for exports that carry comparisons. Require a bounded top-level comparisons section in v6, independently of whether the export has gallery content. Apply all existing v5 semantics whenever a gallery travels. Carry only settled group/entry/card IDs, sharing order/time, labels, public captions and status, and exact committed mockup references. A portable ref is a checked HTML blob at the exported head or exact reachable source commit in the same repository, with frozen path/dimensions and blob identity. For a card ref retain the exact member metadata where applicable. If it cannot travel, preserve the explicit unavailable half. Validate bounds, syntax, uniqueness, collisions, membership, reachability and referenced files before claim. Export no screenshot bytes, host pointers or filename bindings, private reports, receipts or pending work. Omit redundant title lines for grouped cards. Trim ordinary history only and fail visibly before freeze/claim if structured data cannot fit.

Restore through journaled Create/Advance/Undo/Retry, preserving original order across import cutoff and re-export. Merge exact stable IDs once and reject conflicting immutable metadata pre-claim. Receiver availability is local state, outside the collision comparison. For a matching entry an explicit unavailable marker caused by a nonportable mockup omission preserves the trusted exact local binding. A different asserted reference still conflicts. Retain exact locally trusted group/entry/card bindings and available files on Advance/Undo, including local comparison history through old-format Advance. Never bind an imported filename. Without trusted local bytes show “Screenshot unavailable on this machine” at the original entry and link, with its committed Mockup when readable. Advance's new run cannot use old receipts to authorize new writes. Old title-only imports stay readable. Keep multi-repo handoff unsupported. Support live comparison groups and archive for multi-repo threads.

See `viewer/app/threads.js:600–625,739,751–755`, `machine/service.js:3447–3464,4881–4893`, `viewer/app/handoff.js:15–75,117–181,197–211,258–264,290–304`, `handoff-groups.js:17–33,55–77` and `handoff-ops.js:107–164,190–210`.

### Upkeep and focused validation

Update canonical `protocol/app/sub-lead.md` sharing, retirement and restart steps, `worker.md` and `verifier.md` report formats, and `cards.md` private comparison commands and receipts. Update the incorrect build-sharing summary in `lead.md:1810` without revising design approval. Document machine intake, worker/verifier report/stop integration, capabilities, relay/replay and archive fencing in `machine/API.md`. Document hub admission, card and media reads, compact/full rows/targets and v6 in `viewer/app/API.md`. Update the viewer/machine and protocol routers wherever ownership moves or new modules have an owning entry. Update the pictures/mockups, threads and handoffs answers and guide index. Remap displaced guide Source citations from the merge-base with a script-generated line map, checking ambiguous/deleted references manually. Review canonical protocol output as an old worker report, a passing task, a two-verifier attempt and a restart. Check the report and API examples against the actual handlers. Run `git diff --check` and `node test-support/pick-tests.js --base <comparison-commit> --head <candidate>` on the built candidate. Ensure new fixture/module paths select their focused checks.

1. Custody. `bash machine/test/run.sh machine/test/service.test.js machine/test/multi-repo-workspace.test.js machine/test/plan-files.test.js machine/test/hook-timing-lookup.test.js machine/test/package.test.js machine/test/assistant.test.js`. Exercise result, transcript/hook and old-report intake, replay of the initial worker key after a lost acknowledgement or rolling-window eviction, worktree and TMPDIR cleanup, unavailable vs retryable copy, lost acknowledgement before and after rename, restart with reconciled bytes, remote primary and alias-bound source, archive/stop races, cleanup replay after the sub-lead exits, and no exposure by guessable staged URL. Include two verifiers on one commit, a replaced slot, a fresh same-commit attempt and two concurrent reports. Assert an old/new service disagreement yields explicit capability/receipt behavior.
2. Hub admission and read paths. `npm --prefix viewer test -- test/app-hub.test.js test/app-mockup-cards.test.js test/app-mockup-access.test.js test/protocol-rules.test.js`. Cover an unreachable hub and blocked copy at the sharing point, independent merge and triage, loss before and after the whole-set checkpoint and report-one delivery, a rejected sibling pair, a late report from an uncheckpointed round, replay after an ended sub-lead and invalid relay subjects, deterministically degraded pairs, old explicit graph fallback, delayed remote read, zero evidence, GAP deduplication and contrary match, and exact alias/path boundaries. Keep gates and hidden result unchanged.
3. Chat and privacy. `npm --prefix viewer test -- test/app-chat.test.js test/app-chat-wire.test.js test/app-session-history.test.js`. Seed more than 50 rows on either side with mixed comparison, design reply, approval, standalone and ordinary rows. Check latest/older/newer/item/row/card, ties, backfill and append revisions, exact off-page entry, compact/full parity, and inactive media handling. Assert no private data leak through either representation, nested cards, queues, conditional/poll responses or history.
4. Retention and handoff. `npm --prefix viewer test -- test/app-uploads-archive.test.js test/app-kept-files.test.js test/app-handoff.test.js test/app-handoff-import.test.js test/app-handoff-ops.test.js test/app-handoff-restart.test.js`. Race a delayed relay with Archive, Export and Advance. Verify a retryable boundary releases the hub lock, and refusal, failed push, cancellation and restart reconcile the closing fence without losing media or blocking later valid sharing. Exercise v1–v5 compatibility, v6 with/without gallery, trusted keep list, absent Built with committed Mockup, exact local retention on Advance/Undo including omitted nonportable mockups versus conflicting asserted refs, lost apply receipt, re-export, oversized structure vs history trimming, and forged/colliding refs before claim.
5. Browser. `npm --prefix viewer run test:browser -- test/app-mockups.spec.js test/app-screenshot-view.spec.js test/app-chat-stability.spec.js test/app-spot-comment.spec.js test/app-handoff.spec.js`. Put comparison geometry, scroll and interaction in the Firefox-listed specs. Check both reference sizes and narrower stacking; one selection and one pair, 12 similar wrapping names, keyboard/focus/polling, restored anchor and exact entry after off-page/full-size return, old link halves and Files, media retry and receiver-unavailable states. Send point and rectangle from a scaled preview with repeated use of the same mockup and prove exact path, CSS coordinates and draft ownership. Include Firefox for these visual, scroll and comment cases using the existing coverage list. Validate mixed v5/v6 handoff UI in the existing handoff spec.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| 1 | End a verifier after it reports a screenshot in its TMPDIR. Hold intake through the normal cleanup grace period, then resume it. The source survives the sweep and the original screenshot appears once when shared. | 1 |
| 2 | Start Archive, Export or Advance with a comparison ready to relay. It either includes the already committed group or returns a retryable response and releases the hub lock to let the relay commit. Retrying the boundary includes the group once. | 2 |
| 3 | Restart the machine after deferred cleanup removes the first worker member worktree and before its removal flag is saved. The job recognizes the first removal and applies the stopped and merged checks to each remaining member. | 3 |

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
| Mechanics | major | Archive or Advance can lose the original Export closure | upheld | Keep the generation's prior closure while reserving Archive or Advance. Carry forward or restore that closure according to the outcome. Pending split decision. |
| Mechanics | major | Archive lacks a durable operation-specific keep list and recovery receipt | upheld | Persist the keep list and operation before destructive work. Recover the exact kept result after an uncertain response. Pending split decision. |
| Mechanics | minor | A crash may occur after a worktree removal but before its flag is written | check-once-built | Reconcile one removed member before attempting the rest, with the current cleanup safeguards. |

## Prior Work

| Spec item | State | Evidence | Confidence |
|-----------|-------|----------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

## Log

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
