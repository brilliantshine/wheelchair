---
slug: mockup-gallery
status: implementing
created: 2026-12-07
---

# Group mockups in chat

**Idea:** `IDEA.md`

## Open Questions

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Use Thorough planning. | Cover browsing, finding mockups, revisions, and spot feedback in one feature. | user |
| 2 | Preserve each mockup's identity when presenting it in the gallery. | Existing full-size links and spot feedback refer to the individual card and versioned file. | defaulted |
| 3 | Use the designer's publication as the boundary for new versions. | A set has an explicit order and version even when chat messages arrive in between. Existing records do not identify designer result boundaries. | defaulted |
| 4 | Use `artifacts/mockup-phone.html` and `artifacts/mockup-desktop.html`, both first versions. Show Mockups only after a mockup is published. | “looks good. make sure the mockups button doesn't show until there are actual mockups” | user |
| 5 | Keep the gallery at the first mockup's position in chat. Offer earlier publications within the same gallery. | A revision can be found immediately without moving or adding a chat message. | defaulted |
| 6 | Publish a complete current set on each revision and reuse unchanged cards. Carry the collection through handoff. | A reader can still find current screens after a partial revision or a move to another hub. | review-round-1 |
| 7 | Reuse older mockups by card ID when building the first ordered set. Preserve the destination's gallery when an old export has no gallery data. | Neither upgrade nor a handoff should hide published screens. | review-round-2 |
| 8 | Keep the agreed legacy set and merge carried history on a return handoff. | Both an earlier design agreement and a saved link should remain usable. | review-round-3 |
| 9 | An agreement recorded after the destination's prior checkout can become current on a return handoff. Earlier recovery preserves the current version. | Restoring older history should not undo a revision, and an agreement made on the other hub should be available as current. | review-round-8 |
| 10 | Move to build after capped review of Spec revision `d0b886953`. Carry Check Once Built rows 1–3. | Collin selected Move to build on card `439aacfb-e61e-44c1-9f8c-6a4d7f9df0f6`. Start building remains a separate decision. | user |

## Spec

```mermaid
flowchart TD
  A["Designer saves an ordered set"] --> B{"Can every screen be opened?"}
  B -->|"Yes"| C["Save the version and keep earlier versions"]
  B -->|"No"| D["Report the problem and keep the saved gallery"]
  E["Import a thread"] --> F["Restore carried or explicitly agreed mockups"]
  F --> G{"Does the thread have any saved mockups?"}
  C --> G
  G -->|"No"| H["Keep the Mockups shortcut hidden"]
  G -->|"Yes"| I["Offer one chat gallery and a Mockups shortcut"]
  I --> J["Browse screens and versions"]
  J --> K["Open or comment on the screen shown"]
```

### Compatibility and publication

- Update the designer result contract to include a nonempty ordered manifest of the complete set. Each entry is either an artifact name, title and dimensions for a new file in the thread's plan, or an existing gallery member's card ID to reuse it with its exact stored file and metadata. Reuse works for standalone cards and older `graphs/` paths. Reject references other than eligible members of this thread. The lead briefs the designer with the gallery's saved current ordered set and its IDs. Before the first manifest-backed revision on an older thread, establish the current list from the agreed mockup paths in the plan or the current designer results and feedback when agreement is still open. Match exact paths to existing card IDs, preferring the latest card for the same path. If the current list still cannot be determined, confirm only the ambiguous screens before revising. The unversioned history is never copied wholesale as a current set.
- A revision keeps unchanged entries in order. Removing a screen requires explicit direction in the revision brief and is reflected by omitting it from the complete manifest. Keep the human-readable result summary. Store the manifest in the result card and expose the ID in the lead's live notice and in restart context. A successful result from the thread's designer supplies the publication ID, and publishing it consumes the saved manifest. On restart, compare saved successful results with accepted publication IDs and publish an unaccepted result for the active mockup assignment using its saved manifest and same ID before asking for agreement. Previously issued result cards without a manifest keep the standalone path.
- Recover a known agreed legacy set as a durable “Agreed mockups” version before starting its first revision. Expose the saved version ID and ordered member IDs in the lead's restart context. Publication reads the existing gallery record and appends the revision, so it does not depend on recovering members that were replaced in the revision. Existing member IDs are reused. If a file lacks a card, create the corresponding `diagram` member for `graphs/` or `artifact` member for `artifacts/`, using its exact path, title and dimensions after checking containment, regular file, size and dimensions. Save the recovered version and any new member records in one state update. Key the recovery by the exact normalized agreed set in its original order, and return the saved IDs on replay. For a lead-triggered recovery, use the synchronous, no-spool publication transport and wait for confirmed IDs before briefing the designer.
- For an older import without gallery data, look for an explicitly agreed ordered set in the claimed commit's `PLAN.md` regardless of the export stage. Skip this lookup when the export has no plan slug. Reuse a matching saved version or recover the set while preserving all local IDs. With no explicit current version, make the recovered or reused set current. For an advance with a current version, save the machine's inspected local head in the handoff operation before changing the checkout. Compare the incoming verified agreement with the agreement at that recorded pre-advance commit, using the same normalized ordered contents. If the incoming agreement is different, or the older commit has no recorded agreement, use the incoming set as current. If the agreement is the same or the older evidence is inconclusive, preserve the destination's current version and keep the recovered set in history. If no incoming set is recovered or matched, preserve the current version.
- Agreement may be in the Mockups section or recorded in the Decision Log naming the approved files. Use the ordered list, titles or screen descriptions, and dimensions in the Mockups section. Support Markdown tables and bullets, repository-relative or plan-relative paths, and bare filenames or stems with a shared `docs/plans/<slug>/graphs/` or `artifacts/` directory declared in that section. Match an explicit brace list or phone/desktop pair to the listed paths, expanding literal alternatives in list order with a bounded count. Use explicitly stated shared dimensions when they identify the listed variant. Match only entries under the permitted directories in the imported plan. Do not guess from files on disk, execute expansions, or use chat history. Exercise the formats in `docs/plans/easy-tools/PLAN.md`, `docs/plans/theme-options/PLAN.md`, `docs/plans/edit-thread-stub/PLAN.md`, `docs/plans/project-lead/PLAN.md` and `docs/plans/personal-assistant/PLAN.md`.
- Read the incoming agreement, ordered list and mockup blobs from the same claimed commit. Before writing anything, validate the complete list on the owning machine. If explicit agreement is ambiguous or a referenced file is missing, outside the allowed scope, not a regular blob, or too large, finish the import with any known gallery. Save a short recovery warning on the imported thread and display it on the thread page after either automatic redirect or Retry. Clear the warning on successful recovery, a subsequent local publication, or an advance whose incoming gallery installs a published current version. Do not create a partial version or fail the handoff over immutable content. Treat a transient machine transport error as retryable through the same handoff operation.
- The lead publishes through a synchronous, lead-only card operation. Check that the source result belongs to this thread, has the mockups task and succeeded, and was authored by a designer started by this thread's lead. The operation acknowledges only a committed hub update. On an unavailable or uncertain response the machine does not spool the publication, the CLI reports that it could not confirm acceptance, and the lead retries the same result ID before asking for review. Return the original receipt for a repeated accepted ID, even after restart. Assign version order when accepted. Store the entire version in one thread state update. An invalid request leaves the gallery and version history untouched.
- For each new file verify the regular HTML file and the size ceiling of 2 MiB in the actual primary worktree being published. Reuse the preview's resolved-path rules. The plan and artifacts directory must resolve under that checkout's `docs/plans/<slug>/artifacts/`, and a file must resolve to a direct child of that actual directory. Apply the existing dimension limits. Enforce the check at the authoritative machine or hub boundary using trusted session checkout metadata, including for calls that skip the CLI. Check all new files before persisting any part of a version. Reject duplicate file paths in one manifest and conflicting metadata for a previously published path. Reuse the original artifact card ID and body for an unchanged entry. Each publication stores an ordered list of member IDs independently of other versions so a screen can appear in several versions with the same identity.
- Both standalone `artifact` and legacy `diagram` cards qualify when their format is `mockup`. Form one unversioned history entry in chat order from standalone mockups, excluding any canonical file already in “Agreed mockups.” Label the entry “Earlier mockups” once explicit versions exist. Apply this rule after local recovery as well as after import or advance. A later old-format post joins the entry if eligible. Never guess version boundaries from filenames or timestamps. Keep individual cards addressable by ID for old picture links, Files, archived threads, and direct card navigation. Paired image cards, non-mockup diagrams, forms and other artifacts keep their presentation.
- Project one gallery row in the ordered timeline before slicing chat pages. Anchor it to the first eligible mockup row's position and use its stable row key. Suppress other mockup rows in the display only. Return gallery order and membership independently of the loaded page, using references to individual cards. A direct target for a member maps to the gallery row and selects that member. When the same member belongs to multiple versions, select the newest containing it. Apply this to both compact and fallback rendering. Keep late arrivals compatible with existing cursor and revision behavior.
- In a standard handoff, carry an optional structured gallery payload with just the mockup card fields and IDs needed to render and link them, and the ordered version membership and current version identity. Validate it as untrusted input, including each member's plan slug and allowed directory and filename, unique IDs, limits, and references to the exported members. Preserve standalone cards that refer to another plan in the primary repository with their own plan slugs. They are subject to the same in-repository file containment check. Older exports without a payload remain readable.
- A fresh import installs the incoming gallery, if present. Advance merges the destination and incoming galleries, preserving all member IDs and versions. Deduplicate equal records by ID, reject conflicting records before advancing, retain destination-only versions in their prior order before the incoming ordered set, and use the incoming current version when provided. For an absent payload use the legacy recovery rule above. Identical files registered on both hubs retain both IDs as link targets. Use the canonical file key to show one Files entry and omit the standalone duplicate from “Earlier mockups” if the identical file is already in “Agreed mockups.” A link to an omitted duplicate selects the equivalent displayed member while Open full size via the original card ID still resolves. Apply under the existing handoff operation, without duplicates on retry. Rebase the single gallery row to the destination's handoff boundary, outside imported historical chat and inside current chat. Keep other card history and import behavior unchanged.
- Preview, full size, and HTML download resolve a gallery member via an authenticated thread-and-card route. Resolve the stored plan, directory and filename on the owning machine. Read a live thread's primary worktree when present, the exact claimed checkout commit for an imported thread without a worktree, or the recorded branch for archive. Extend the existing authenticated hub-to-machine plan-file bridge for remote reads. Use server-derived thread and repository identity, the same file scope and size checks as publication, and the existing sandbox and inert download behavior. For committed reads require a regular blob at the permitted path. Do not pass a browser-supplied filesystem path or Git ref to a machine. A missing file shows the existing unavailable state for that member. A remote checkout must work when its path and files do not exist on the hub.

### Browsing and access

- The app shows no gallery placeholder or Mockups shortcut on a thread with zero published mockups. As soon as the first published mockup is present, show the gallery message and the Mockups shortcut in the thread header on desktop and phone. Eligibility requires a saved standalone mockup, an accepted batch, or a saved set recovered from explicit prior agreement. An HTML file alone does not qualify. Both surfaces use the same eligibility condition.
- The header shortcut opens the same gallery, even when its row is outside the current chat page. Reuse card-targeted paging and focus the gallery heading once it is in view. Both initial view and the shortcut select the first screen of the saved current version, or the first standalone mockup when there is no explicit version. A new publication sets the current version. Legacy recovery uses the handoff rules above. Regular chat updates leave the viewing selection and focus in place and do not shift the gallery down the chat.
- Render only the selected preview. Show the screen title and position, with Previous and Next for the set being viewed. Controls stop at either end. Identify the current version in history and offer a direct return to it. List other saved versions in reverse stored order. Saving an earlier set later does not by itself make it current. Switching versions starts on the first screen in that set. Direct links may select a particular screen instead.
- Use named native buttons, visible keyboard focus and touch targets at least 44 CSS pixels across each dimension. Announce the new screen title and position to screen readers after navigation. The order and labels work without swiping. Keep controls outside the preview iframe and keep the gallery usable on narrow phones and desktop. Use the current preview sizing and sandbox.
- Open full size and Comment on a spot operate on the selected artifact. Preserve the current per-file draft if the user switches screens or versions, including the exact file, dimensions and point or area on submission. Preserve full-size zoom, pan, downloads and the archive restriction on leaving feedback. Keep Files links useful for direct access to individual mockups.

### Mockups

Agreed by Collin. The header shortcut is conditional on the presence of a published mockup.

| Path | Screen and state | Size |
|------|------------------|------|
| `artifacts/mockup-phone.html` | Phone thread with the inline gallery and Mockups shortcut | 390 × 844 |
| `artifacts/mockup-desktop.html` | Desktop thread with version history open | 1280 × 900 |

### Validation

- Extend hub and card coverage for complete, idempotent publication, legacy records, one row across pagination, access to individual members, and a thread with no published mockups. Run `npm --prefix viewer test -- test/app-mockup-cards.test.js test/app-chat.test.js test/protocol-rules.test.js`.
- Cover the synchronous relay and pre-acceptance file checks, including lost acceptance, no queued receipt, a symlink escaping the preview directory and an invalid item among valid items. From the repo root run `node --test machine/test/service.test.js machine/test/name-guard.test.js machine/test/plan-files.test.js`.
- Cover fresh import, advance, operation retry, existing handoff files, malformed gallery payload, membership and member-ID preservation. Run `npm --prefix viewer test -- test/app-handoff.test.js test/app-handoff-import.test.js test/app-handoff-ops.test.js test/app-handoff-restart.test.js`.
- Include advance from an old export that lacks the payload and a handoff to a machine whose checkout is inaccessible on the hub filesystem. Cover an eligible legacy member in another plan, full-size and inline previews on that machine, and a remote read refused outside the allowed plan directory.
- Exercise a round trip from an older export where the returning gallery lacks some destination member IDs and contains a recovered copy of an agreed file. Check that both original and recovered links resolve, the gallery has no duplicate browsing entry for that file, and the incoming current version opens by default. Cover an older idea-confirmed import with an agreed set in its planning document and an advance with only older local standalone members. In the no-worktree fixture, give the claimed commit and branch tip different agreed lists and different mockup contents. Make the divergent tip visible after branch setup and before recovery reads the plan, and again for preview and download. Import must display only the claimed set in order and return the claimed contents before session startup. Verify that an invalid agreed file allows the handoff to complete and displays the warning, and that a temporary machine outage follows the existing retry path. Cover a lead restart between saving an agreed baseline and accepting the revised publication.
- Extend browser coverage for empty-to-published state, the old gallery outside the loaded chat page, keyboard and phone controls, revision arrival without a selection or focus reset, legacy links and spot drafts across screen switches. Run `npm --prefix viewer run test:browser -- app-mockups.spec.js app-chat-stability.spec.js app-files.spec.js app-pictures.spec.js app-spot-comment.spec.js app-picture-zoom.spec.js`. Phone and scrolling coverage belongs in the Firefox allowlist.
- Check that a slugless coordinator import skips gallery recovery. Advance a legacy export onto an existing explicit current version with the same agreement as the prior commit, then with a changed agreement in a separate fixture. Verify the saved current ID, initial view, header shortcut and next revision baseline in each case. Check the warning after successful redirect and successful Retry, and its clearance after either a local publication or return through a structured handoff with a published current version. Run `npm --prefix viewer run test:browser -- app-handoff.spec.js` for the browser handoff cases.
- Update the lead protocol, the card contract and the relevant guide entries and index links together. Check that the documented operation and browser controls match the exercised paths.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| 1 | Put the gallery outside the newest chat page, open an earlier-only member from its card link, and focus a gallery control. Publish a new version during polling. The picked member and control focus remain. Opening Mockups from the header then selects the new version's first screen and focuses the gallery heading. | review-round-1 |
| 2 | Interrupt the lead after the hub commits a publication but before the CLI receives its receipt. Restart. The saved result is recognized as accepted, the gallery holds one version with the original member IDs, and the lead can ask for agreement. | review-round-2 |
| 3 | On a return from an older export, recover an unchanged agreement in one case and a newly agreed set in another. The first view, header shortcut and next design revision all use the same current version. Earlier links still open. | review-round-8 |

## Review Rounds
### Round 1 — 2026-12-07

**Lanes:** intent GPT (gpt-6.2-sol), mechanics GPT (gpt-6.2-sol), cross-family: no.

**Input:** `a7238b919`. **Outcome:** unclean.

**Changed since:** n/a (initial whole-Spec review).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent and mechanics | Major | A partial revision can hide unchanged screens from the latest version. | Upheld, major. The designer reports revised files as new versions (`protocol/app/designer.md:29–45`), while the original Spec treats each publication list as the whole replacement. | A complete ordered manifest keeps unchanged entries and their existing IDs. |
| Intent | Major | Older standalone diagram mockups may be excluded from the gallery. | Upheld, major. `viewer/pages/thread.js:3267–3283` renders both card kinds as mockups when their format matches. | Both standalone card kinds qualify. |
| Intent and mechanics | Minor and major | Standard handoff drops gallery continuity. | Upheld, major. A handoff exports artifact titles as history, then creates a thread with an empty card list. Advance cuts the older rows (`viewer/app/handoff.js:68,91–103`, `viewer/app/handoff-ops.js:105–114,157–164`, `viewer/app/compact.js:80–83`). | Carry and validate structured gallery data and restore on fresh import and advance. |
| Mechanics | Major | A replacement lead cannot safely recover an unpublished designer result. | Upheld, major. The result notice generally omits the ID, and restart sees stored cards (`viewer/app/cards.js:691–699`, `viewer/app/threads.js:332–351`). | Keep the manifest on the result, use its ID for publication and compare accepted IDs on restart. |
| Mechanics | Major | A queued receipt can lead to asking for agreement before the gallery is visible. | Upheld, major. The normal relay returns 202 for spooled cards (`machine/service.js:4816–4827`). | Use confirmed synchronous acceptance and retry by result ID. |
| Mechanics | Major | A file accepted at publication can be rejected by the preview's containment check. | Upheld, major. The current CLI stat and preview realpath checks differ (`viewer/app/card.js:515–520`, `viewer/server.js:1719–1732`). | Validate each new file at the authoritative boundary against the same primary checkout and directory rules. |
| Mechanics | Minor | Validation omits the machine name guard. | Upheld, minor. The picker selects it for viewer app and page changes (`test-support/test-map.json:160–172`). | Name the targeted command. |
| Mechanics | Minor | Focus and selection on an older member need a check during arrival of a new version. | Check once built. The expected behavior is in the Spec but depends on the actual DOM and polling behavior. | Row 1 in Check Once Built. |

### Round 2 — 2026-12-07

**Lanes:** intent GPT (gpt-6.2-sol), mechanics GPT (gpt-6.2-sol), cross-family: no.

**Input:** `2cc4dfb8f`. **Outcome:** unclean.

**Changed since Round 1:** Complete ordered manifests with retained screen IDs and restart recovery, synchronous batch acceptance and preview path validation, explicit legacy eligibility and handoff continuity, and targeted validation additions.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent and mechanics | Major | A partial revision cannot carry forward an unchanged legacy screen, and the first manifest has no baseline. | Upheld, major. The manifest only names canonical artifacts while `viewer/pages/diagram.js:13–26` still serves legacy cards. Old results may list only revised files (`protocol/app/designer.md:42–45`). | Reuse existing member IDs. Establish the current set from agreed paths or active design history before briefing the revision. |
| Intent | Major | Advancing on a pre-upgrade handoff can hide mockups already on the destination. | Upheld, major. Standard advance retires the local cards and compact chat excludes pre-import rows (`viewer/app/handoff-ops.js:105–114`, `viewer/app/compact.js:80–83`). | Preserve the local gallery on advance when the incoming export has no gallery payload. |
| Mechanics | Major | A same-plan handoff check can drop otherwise eligible legacy members. | Upheld, major. Standalone artifacts can name a plan without being limited to the thread's slug (`protocol/app/cards-lead.md:272–285`). | Preserve each member's plan slug and validate its scope inside the primary checkout. |
| Mechanics | Major | A handoff to a remote checkout can restore IDs while preview routes still assume local files. | Upheld, major. The current live preview reads a filesystem path on the hub (`viewer/pages/diagram.js:17–26`, `viewer/server.js:1719–1733`). | Resolve the exact member through the owning machine using the authenticated plan-file bridge. |
| Mechanics | Minor | A lost publication receipt needs an actual restart check. | Check once built. The expected behavior is specified but depends on durable acceptance and restart delivery. | Row 2 in Check Once Built. |

### Round 3 — 2026-12-07

**Lanes:** intent GPT (gpt-6.2-sol), mechanics GPT (gpt-6.2-sol), cross-family: no.

**Input:** `92f7530b9`. **Outcome:** unclean.

**Changed since Round 2:** Reusing legacy members by card ID, establishing the first revision baseline, preserving local gallery records when advancing an old export, cross-plan members, and remote preview and download with targeted coverage.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent and mechanics | Major | A newly imported thread can have a gallery and no worktree. | Upheld, major. An import can install only the branch; a later lead receipt adopts the worktree (`viewer/app/handoff-ops.js:96–105`, `viewer/app/sessions.js:373–377,570–581`). | Read the accepted import commit on the destination while its worktree is absent. |
| Intent and mechanics | Major | An incoming gallery can omit old members already present on the destination. | Upheld, major. A hub that received an old export has no record of those earlier IDs, and replacing the destination list loses them on a subsequent return handoff. | Merge by member and version identity while keeping the incoming current set. |
| Intent | Minor | A known agreed legacy set is mixed with all standalone history. | Upheld, minor. The revised plan explicitly reconstructs the approved set; keeping it as a version makes the approved combination reproducible. | Save the exact agreed baseline with its first revision. |
| Mechanics | Major | A fresh legacy import has no existing ID for a known unchanged `graphs/` mockup. | Upheld, major. Older imports can lack cards and the new manifest otherwise only accepts IDs or canonical artifacts. | Register the agreed path via the matching standalone mockup kind and reuse its saved ID. |
| Mechanics | Minor | The machine plan-files bridge suite is absent from the targeted command. | Upheld, minor. `machine/test/plan-files.test.js:21–34` tests the extended endpoint. | Include the bridge suite. |

### Round 4 — 2026-12-07

**Lanes:** intent GPT (gpt-6.2-sol), mechanics GPT (gpt-6.2-sol), cross-family: no.

**Input:** `f7410bc51`. **Outcome:** unclean.

**Changed since Round 3:** Registration of missing legacy cards and retention of the agreed baseline, return-handoff gallery merge, committed reads before worktree creation, and focused coverage.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | Major | Approved older imports can open with no gallery despite having the agreed files. | Upheld, major. An approved import can resume without another revision (`viewer/app/handoff.js:172–176`, `viewer/app/handoff-ops.js:157–164`). | Recover an explicitly agreed set from the imported commit, without treating an arbitrary HTML file as a publication. |
| Intent | Minor | A recovered file can appear twice after return when its original and rebuilt card IDs differ. | Upheld, minor. Distinct IDs are valid link targets, but current Files browsing already deduplicates by file (`viewer/pages/thread.js:1280–1286`). | Retain both IDs for lookup and omit the duplicate earlier browsing entry. |
| Mechanics | Major | A restart can lose the exact ordered baseline when a revised manifest no longer references it. | Upheld, major. The saved result and current restart context do not inherently preserve that previous order (`viewer/app/threads.js:332–351`). | Save the agreed gallery version before briefing the revision and carry it in restart context. |
| Mechanics | Minor | A retry competing with a queued legacy registration can create a duplicate. | Upheld, minor. The normal relay spools by delivery ID before hub acceptance (`machine/service.js:3361–3375,4816–4827`). | Use the synchronous operation and identity of the agreed set. |
| Mechanics | Minor | A no-worktree fixture can pass even if the implementation reads the branch tip. | Upheld, minor. Import initially sets the branch to the claim (`viewer/app/handoff-ops.js:101–103`). | Seed different content at the saved claim and tip. |

### Round 5 — 2026-12-07

**Lanes:** intent GPT (gpt-6.2-sol), mechanics GPT (gpt-6.2-sol), cross-family: no.

**Input:** `72c9c9743`. **Outcome:** unclean.

**Changed since Round 4:** Durable recovery of the agreed legacy version before briefing, recovery on an older import, duplicate link handling on return, no-spool recovery, and focused committed-read fixtures.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent and mechanics | Major | Real older plans separate agreement from the list of files. | Upheld, major. `docs/plans/easy-tools/PLAN.md:54,273–282`, `docs/plans/theme-options/PLAN.md:33,53–59` and `docs/plans/edit-thread-stub/PLAN.md:33,61–65` record agreement in a decision and list files in tables or bullets. | Match approved files to the ordered list in those formats and use fixtures. |
| Intent | Minor | Local recovery can duplicate an agreed file in Earlier mockups. | Upheld, minor. The existing standalone IDs used to form the agreed set also qualify for Earlier mockups. | Apply file-key exclusion whenever forming the earlier browsing entry, keeping the IDs resolvable. |
| Mechanics | Major | Permanently invalid recovered files can strand a handoff after its claim lands. | Upheld, major. A landed claim cannot be cancelled (`viewer/app/handoff-ops.js:201–205`) and retry would check the same commit. | Treat immutable validation failure as a completed import without reconstructed records. Keep transient transport failure retryable. |
| Mechanics | Minor | The divergent-tip fixture leaves the source of recovered membership untested. | Upheld, minor. Import initially points the branch to the claim (`viewer/app/handoff-ops.js:101–103`) so differing content alone does not distinguish membership. | Use different agreed lists as well as different file content. |

### Round 6 — 2026-12-07

**Lanes:** intent Claude (claude-opus-5-5), mechanics GPT (gpt-6.2-sol), cross-family: yes.

**Input:** `f2e62825c`. **Outcome:** unclean.

**Changed since Round 5:** Concrete older agreement formats, invalid committed data versus transient failure, local deduplication, and divergent-tip membership coverage.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | Major | Restricting recovery to approved and done exports misses a planning export that already contains agreement. | Upheld, major. An idea-confirmed export can have a planning document (`viewer/app/handoff.js:172–181`), and the committed agreement is the evidence the gallery should use. | Make recovery depend on a valid recorded agreement regardless of export stage. |
| Intent | Minor | A lead could interpret legacy plan formats after import instead of the app parsing them. | Declined. Lead startup follows completion and can wait for a provider (`viewer/app/handoff-ops.js:148–153`, `viewer/app/sessions.js:570–581`). This would drop the reviewed behavior of browsing before startup. | Keep a bounded reader for explicit legacy agreements and use the established no-recovery path for ambiguous formats. |
| Mechanics | Major | Older standalone members on the destination can suppress recovery of the incoming agreed set. | Upheld, major. An unversioned entry does not identify an agreed set and advance already preserves local member identities. | Reuse only an exact explicit set and recover the incoming agreement otherwise. |
| Mechanics | Major | Explicit grouped legacy filenames have no matching rule. | Upheld, major. `docs/plans/project-lead/PLAN.md:38,247–262` and `docs/plans/personal-assistant/PLAN.md:42,67–79` record approved file groups. | Match bounded literal groups and shared sizes against the listed paths and add fixtures. |
| Mechanics | Minor | The successful-import warning is lost on redirect and Retry. | Upheld, minor. `viewer/pages/new.js:1012–1018` navigates on success and `viewer/pages/thread.js:1009–1014` polls after Retry. | Persist the warning on the imported thread and show it after either path. |
| Mechanics | Minor | A divergent tip may not be visible when the operation reads the agreement. | Upheld, minor. Import sets the branch to the claim before continuing (`viewer/app/handoff-ops.js:101–103`). | Set the alternate tip after branch setup and before plan recovery in the fixture. |

### Round 7 — 2026-12-07

**Lanes:** intent Claude (claude-opus-5-5), mechanics GPT (gpt-6.2-sol), cross-family: yes.

**Input:** `c98bf423b`. **Outcome:** unclean.

**Changed since Round 6:** Eligibility by recorded agreement instead of export stage, matching existing ordered sets and grouped files, a persistent recovery warning, and focused fixtures.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent and mechanics | Minor and major | Recovery is described as both preserving and replacing the destination's current version when a legacy advance has no gallery payload. | Upheld, major. The two former clauses produce different visible results for an existing current version. A plan agreement alone does not establish a newer publication. | Recover into history when an explicit current version exists. Otherwise use the recovered version as current. Cover both cases. |
| Intent | Minor | A recovery warning can outlive the issue it describes. | Upheld, minor. The thread-level warning had no defined lifetime. | Clear it on successful recovery or publication. |
| Mechanics | Minor | A stage-independent lookup can pass a null slug to the machine. | Upheld, minor. `viewer/app/handoff.js:23–29` accepts slugless package handoffs. | Skip recovery when there is no plan slug. |
| Mechanics | Minor | One successful-import fixture can miss the warning on the other browser path. | Upheld, minor. Redirect (`viewer/pages/new.js:1012–1018`) and Retry (`viewer/pages/thread.js:1009–1014`) update the thread via different paths. | Test both browser paths and warning clearance. |

### Round 8 — 2026-12-07

**Lanes:** intent Claude (claude-opus-5-5), mechanics GPT (gpt-6.2-sol), cross-family: yes.

**Input:** `ccccd0f87`. **Outcome:** unclean.

**Changed since Round 7:** A single current-selection rule for recovered history, slugless recovery skip, warning clearance, and browser validation of redirect and Retry.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | Major | Preserving the destination's current version unconditionally can hide a newer agreement from work done after handoff. | Upheld, major. An advance brings in a descendant of the destination's saved checkout (`viewer/app/handoff-import.js:36–61`). A newly recorded agreement along that change is a later explicit design choice. Merely failing to match a saved gallery ID does not prove it is new. | Compare the actual agreed set in the incoming commit with the agreement at the destination's pre-advance commit. |
| Intent and mechanics | Minor and major | History order and the current selection can disagree after a recovered version is saved. | Upheld, major. Recovery time cannot determine which version opens, and both entry points said to use the latest order. | Use the saved current-version ID for both entry points and the lead's next revision brief. |
| Mechanics | Minor | A warning can survive a successful structured return with a published current version. | Upheld, minor. The warning formerly cleared on local publication or recovery only. | Clear it when installing the carried published current version. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|
| T1 | Hub gallery core: `gallery.js`, result manifest, synchronous publish/recover hub operation, CLI commands, live notice and restart context (`tricky`) | `viewer/app/gallery.js` (new), `viewer/app/cards.js`, `viewer/app/card.js`, `viewer/app/threads.js` (restart context only), `viewer/app/routes.js` + `viewer/app/hub.js` (machine gallery route only), `viewer/test/app-mockup-cards.test.js`, `viewer/test/app-gallery.test.js` (new) | standard (gpt-6.1-terra) | wc-790005cdb228-worker-3 (attempt 2; attempt 1 wc-790005cdb228-worker) | `npm --prefix viewer test -- test/app-mockup-cards.test.js test/app-gallery.test.js test/protocol-rules.test.js` | done |
| T2 | Machine side: lead-only synchronous gallery relay and plan-files `check-mockups`, `read-mockup`, `read` at commit | `machine/service.js`, `machine/test/service.test.js`, `machine/test/plan-files.test.js`, `machine/test/name-guard.test.js` | standard (gpt-6.1-terra) | wc-790005cdb228-worker-2 | `node --test machine/test/service.test.js machine/test/name-guard.test.js machine/test/plan-files.test.js` | done |
| T3 | Chat projection: one gallery row before paging, gallery payload, card targets, Files dedupe data | `viewer/app/compact.js`, `viewer/app/chat-cache.js`, `viewer/app/chat.js`, `viewer/test/app-chat.test.js` | standard (gpt-6.1-terra) | wc-790005cdb228-worker-5 | `npm --prefix viewer test -- test/app-chat.test.js` | done |
| T4 | Member access: thread-and-card preview, full-size and download routes, local and remote, committed reads | `viewer/app/routes.js` (mockup routes), `viewer/app/threads.js` (archived/member reads), `viewer/app/remote-plan.js`, `viewer/server.js`, new `viewer/app/mockup-files.js`, `viewer/test/app-mockup-access.test.js` (new) | standard (gpt-6.1-terra) | wc-790005cdb228-worker-4 | `npm --prefix viewer test -- test/app-mockup-access.test.js test/app-mockup-cards.test.js` | done |
| T5 | Handoff, structured path: gallery payload export and validation, fresh import install, advance merge and conflict refusal, keep mockup cards on advance, anchor rebasing (`tricky`) | `viewer/app/handoff.js`, `viewer/app/handoff-ops.js`, `viewer/app/handoff-import.js`, `install`/`mergeIncoming` in `viewer/app/gallery.js`, `viewer/test/app-handoff*.test.js` | standard (gpt-6.1-terra) | wc-790005cdb228-worker-7 (attempt 2; attempt 1 wc-790005cdb228-worker-6) | `npm --prefix viewer test -- test/app-handoff.test.js test/app-handoff-import.test.js test/app-handoff-ops.test.js test/app-handoff-restart.test.js test/app-gallery.test.js` | done |
| T9 | Bounded parser for explicitly agreed mockup sets in older plans | new `viewer/app/agreed-mockups.js`, new `viewer/test/app-agreed-mockups.test.js` | standard (gpt-6.1-terra) | wc-790005cdb228-worker-11 (attempt 2; attempt 1 wc-790005cdb228-worker-8) | `npm --prefix viewer test -- test/app-agreed-mockups.test.js` | done |
| T10 | Legacy recovery on import and advance: claimed-commit reads, current selection against the pre-advance agreement, recovery warning and its lifetime, slugless skip (`tricky`) | `viewer/app/handoff-ops.js`, `viewer/app/handoff-import.js`, `viewer/app/gallery.js` (import-time recovery helper), `viewer/test/app-handoff*.test.js`, new `viewer/test/app-gallery-recovery.test.js`, `viewer/app/agreed-mockups.js` (two named fixes) | standard (gpt-6.1-terra) | wc-790005cdb228-worker-13 | `npm --prefix viewer test -- test/app-handoff.test.js test/app-handoff-import.test.js test/app-handoff-ops.test.js test/app-handoff-restart.test.js test/app-gallery.test.js test/app-gallery-recovery.test.js` | done |
| T11 | Projection follow-ups: order the gallery row by `gallery_at`, falling back to `at`, keeping the anchor id, respect the import cutoff for the anchor, gallery state in the page revision even without a row, integration check that a restored gallery sits at the handoff boundary | `viewer/app/compact.js`, `viewer/app/chat.js`, `viewer/test/app-chat.test.js` | standard (gpt-6.1-terra) | wc-790005cdb228-worker-10 | `npm --prefix viewer test -- test/app-chat.test.js test/app-gallery.test.js test/app-handoff-ops.test.js` | done |
| T6 | Browser gallery: inline gallery, version history, header Mockups shortcut, focus, accessibility, drafts, picture page (`tricky`) | `viewer/pages/thread.js`, `viewer/pages/diagram.js`, `viewer/pages/picture.js`, page CSS, `viewer/test/app-mockups.spec.js`, `app-chat-stability.spec.js`, `app-files.spec.js`, `app-pictures.spec.js`, `app-spot-comment.spec.js`, `app-picture-zoom.spec.js`, `viewer/test/firefox-specs.js` | heavy (gpt-6.2-sol) | wc-790005cdb228-worker-16 (attempt 3, Heavy; attempt 2 wc-790005cdb228-worker-12 xhigh; attempt 1 wc-790005cdb228-worker-9) | `npm --prefix viewer run test:browser -- app-mockups.spec.js app-chat-stability.spec.js app-files.spec.js app-pictures.spec.js app-spot-comment.spec.js app-picture-zoom.spec.js` | done |
| T12 | Browser gallery completion: full accessibility checks, phone sizes, legacy links and aliases, spot drafts across switches, full-size from a member, Check Once Built row 1, screenshots | `viewer/pages/thread.js`, `viewer/pages/picture.js`, thread page CSS, browser specs | standard xhigh (gpt-6.1-terra) | wc-790005cdb228-worker-18 (attempt 2, effort xhigh; attempt 1 wc-790005cdb228-worker-17) | `npm --prefix viewer run test:browser -- app-mockups.spec.js app-chat-stability.spec.js app-files.spec.js app-pictures.spec.js app-spot-comment.spec.js app-picture-zoom.spec.js` | done |
| T7 | Handoff browser cases and recovery warning display | `viewer/test/app-handoff.spec.js`, warning display in `viewer/pages/thread.js` | standard |  | `npm --prefix viewer run test:browser -- app-handoff.spec.js` | pending |
| T8 | Protocol: designer manifest, lead publication and recovery steps, restart, card contract | `protocol/app/designer.md`, `protocol/app/lead.md`, `protocol/app/cards.md`, `protocol/app/cards-lead.md`, `viewer/test/protocol-rules.test.js` | standard (gpt-6.1-terra) | wc-790005cdb228-worker-14 | `npm --prefix viewer test -- test/protocol-rules.test.js` | done |
| T13 | Guide: gallery entries in `docs/guide/asides-diagrams-mockups.md` and index links in `docs/guide/README.md`; remap every shifted `Source:` reference from the merge-base | `docs/guide/` | standard |  | `npm --prefix viewer test -- test/protocol-rules.test.js` and a Source-reference check script | pending |
| T14 | Local archived and imported mockup member reads use the hub checkout with git (regression against the old archived route) | `viewer/app/mockup-files.js`, `viewer/test/app-mockup-access.test.js` | light (gpt-6-luna) | wc-790005cdb228-worker-15 | `npm --prefix viewer test -- test/app-mockup-access.test.js test/app-mockup-cards.test.js`; `npm --prefix viewer run test:browser -- app-pictures.spec.js` | done |

## Log

Capped review candidate: `d0b886953`. The scope remains one mockup gallery per thread. The current-version rules for a return handoff are settled in that revision. Carry Check Once Built rows 1–3. No unresolved major or mandatory fixes remain.
Capped review decision card for candidate `d0b886953` is `439aacfb-e61e-44c1-9f8c-6a4d7f9df0f6`.

Intended approval candidate: Spec revision `d0b886953` with the approved diagram and Check Once Built rows 1–3. Readiness check returned OK. The machine is reachable and matches the app checkout, the thread CLI is available, and Codex preflight passed.
Approval card for capped Spec candidate `d0b886953` is `3503d3e8-39dc-4951-92ce-b5be640e4569`.
Build accepted: approval 3503d3e8-39dc-4951-92ce-b5be640e4569
- 2026-12-07 — Decomposed into T1–T8 with a binding shape and seam contract in `BUILD-CONTRACT.md`. Order: T1 ∥ T2; then T3 ∥ T4 ∥ T5; then T6; then T7; then T8. Check Once Built ownership: row 1 task-owned by T6; row 2 task-owned by T1; row 3 task-owned by T5 (server) and T7 (initial view and shortcut in the browser), with the integrated check kept by the sub-lead.
- 2026-12-07 — T1 attempt 1 (`4f4a9e736`, band: self, tricky) sent back: the worker reported an incomplete test matrix (no disk reload, cross-thread, spool or hub-route tests) and its 30 s timeout applied to every card post. Rewrote the brief with named tests T-a to T-i and three code fixes; attempt 2 continues on the same branch at the same tier (sharpened brief, no step up).
- 2026-12-07 — T2 accepted (band: scout): machine gallery relay and plan-files `check-mockups`/`read-mockup`/`read` at commit; re-ran `node --test machine/test/service.test.js machine/test/name-guard.test.js machine/test/plan-files.test.js` → 184 pass, 0 fail. Scout found no traversal or symlink escape. `check-mockups` accepts `graphs/` for any action; the hub (T1) restricts publication to `artifacts/`, so this stays.
- 2026-12-07 — Choice: T2, machine relay: 503 when no hub URL is configured; non-JSON hub error bodies wrapped as `{error}`; any hub 2xx returned as 200.
- 2026-12-07 — Choice: T2, plan-files: missing or invalid worktree mockup reads return 404, malformed check requests 400 naming the file; a live registry session for the thread with the same worktree string skips the git branch check; `read-mockup` `source: branch` falls back to `origin/`.
- 2026-12-07 — T1 accepted (band: self, tricky): attempt 2 `efc7bc79c`; re-ran `npm --prefix viewer test -- test/app-mockup-cards.test.js test/app-gallery.test.js test/protocol-rules.test.js` → 91 pass, 0 fail. Check Once Built row 2 evidence: `lost receipt survives a fresh hub and restart context` in `viewer/test/app-gallery.test.js`.
- 2026-12-07 — Choice: T1, `viewer/app/card.js`: 30-second timeout on the gallery publish/recover requests only.
- 2026-12-07 — Choice: T1, `viewer/app/gallery.js`: each new file is checked in its own machine call, all before the update; refusal texts `thread has no plan slug` and `could not confirm mockup file check` (503).
- 2026-12-07 — Choice: T1, `viewer/app/gallery.js` (from the diff, unreported): new publication cards are stored as `system: true` with no session; a new manifest entry reuses an existing card only when that file is already in a saved version; recovery reuses the latest card for the exact file key.
- 2026-12-07 — T4 accepted (band: scout): member html/download routes; re-ran `npm --prefix viewer test -- test/app-mockup-access.test.js test/app-mockup-cards.test.js` → 16 pass, 0 fail. Archived and imported reads always go through the machine bridge, including the hub's own machine, as the existing archived multi-repo read does (`viewer/app/threads.js:708`).
- 2026-12-07 — Choice: T4, `viewer/app/mockup-files.js`: every unavailable member read returns the existing `archived diagram not found` 404; non-400/404 machine errors return 502 `Couldn't reach <machine>`; a local mockup-card predicate instead of importing `gallery.js`; the 2 MiB cap is enforced locally and on the machine, not again on the hub for remote content.
- 2026-12-07 — T5 attempt 1 (`4aa9d07cb`) came back with no code: the worker could not complete the coupled payload, recovery and retry work. Rewrote it narrower (structured payload only) and split the rest: T9 (pure parser, parallel) and T10 (legacy recovery wiring, after T5 and T9). Same tier; the failure was brief scope, not model. Check Once Built row 3 server half moves to T10.
- 2026-12-07 — T3 accepted (band: scout): one gallery row before paging, gallery payload, card targets; re-ran `npm --prefix viewer test -- test/app-chat.test.js test/app-gallery.test.js` → 86 pass, 0 fail. The scout found the response ETag covers gallery-only changes, but the page revision misses gallery changes when no gallery row is on the projection, and the anchor ignores the import cutoff. Both go to T11 together with the lead's request (via T5's worker) to order the row by `gallery_at || at` and check a restored gallery lands at the handoff boundary.
- 2026-12-07 — Choice: T3, `viewer/app/compact.js`: the whole gallery view is part of the anchor row's revision proof; `gallery_target.card` echoes the requested id (not the alias target); the fallback chat path carries `gallery` but no `gallery_target`; `view()`'s `warning` and `aliases` are public in the response.
- 2026-12-07 — T5 accepted (band: self, tricky): attempt 2 `d91e6e662`, structured gallery payload, install, conflict-safe merge, mockup cards kept on advance; re-ran `npm --prefix viewer test -- test/app-handoff.test.js test/app-handoff-import.test.js test/app-handoff-ops.test.js test/app-handoff-restart.test.js test/app-gallery.test.js` → 139 pass, 0 fail. The anchor's `gallery_at` is the operation start, while compact chat cuts at `thread.imported.at`; T11 places the row at the first position after the cutoff when its time is earlier.
- 2026-12-07 — Choice: T5, `viewer/app/handoff.js`: payload members and versions require the exact contracted fields and ISO timestamps.
- 2026-12-07 — Choice: T5, `viewer/app/handoff-ops.js` (from the diff, unreported): the payload is saved on the operation record for retries; the conflict check runs on a copy of the thread before the pre-claim; `gallery_at` is set to `op.started_at` on create and advance; a fresh install starts with empty `publications`/`recoveries` replay maps.
- 2026-12-07 — T9 attempt 1 (`1bf2714ad`, band: scout) sent back: the scout found the unlisted-file check skipped when the Mockups section says agreed, whole-parse failure on an unnamed out-of-slug row, silent partial sets, negated agreement read as agreement, a hard-coded personal-assistant phrase, a quadratic title regex, and abridged fixtures. Rewrote the brief as findings F1–F8 with one failing test each; attempt 2 on the same branch at the same tier.
- 2026-12-07 — T11 accepted (band: scout): gallery row ordered by `gallery_at` else `at`, placed at the import boundary when older, gallery state in page revisions; re-ran `npm --prefix viewer test -- test/app-chat.test.js test/app-gallery.test.js test/app-handoff-ops.test.js` → 121 pass, 0 fail. The scout's remaining points need input the app never writes (an unparsable card `at`; every member card of every version missing with no cutoff), so they were not sent back.
- 2026-12-07 — Choice: T11, `viewer/app/compact.js`: events sort by `Date.parse(at)` with the gallery after cards at equal times; at an import boundary the gallery row is first after the cutoff; the revision fingerprint hashes the whole gallery view (member card bodies included); a gallery with no available anchor and no cutoff stays a timeline event.
- 2026-12-07 — T9 accepted (band: scout): attempt 2 `917c717e9`; re-ran `npm --prefix viewer test -- test/app-agreed-mockups.test.js` → 21 pass, 0 fail. The scout confirmed F1–F6 fixed. Two small leftovers go into T10's brief as named changes: a quadratic trailing-punctuation trim on Decision Log tokens (`agreed-mockups.js:127`), and the negations `not yet` and `no longer`. A prose bullet with dimensions under a declared shared directory can become a bogus path; the file check then refuses it and the import shows the warning, so it is not chased.
- 2026-12-07 — Choice: T9, `viewer/app/agreed-mockups.js`: duplicate paths or more than 50 entries are ambiguous; a Decision Log agreement must name every listed member when the Mockups section does not state agreement; negation is line-scoped; a phone/desktop pair needs `each`/`both` with `phone` and `desktop` on one line; trailing dimension parentheticals are stripped from titles; fixtures read the live plan files with pinned expectations.
- 2026-12-07 — T6 attempt 1 (`4a8eb9762`) came back incomplete: it moved previews to the member routes but built no gallery, and 61 existing browser cases failed because the server already folds mockup rows into one gallery row. Rewrote the brief narrower (core rendering, reuse of the existing mockup card DOM, five new browser tests; full accessibility and Check Once Built row 1 tests move to T12) and stepped effort up one level to xhigh at the same tier, per the escalation rules.
- 2026-12-07 — T10 ownership extended to the four handoff test files and `viewer/test/helpers/` so the fake machine answers commit-pinned plan-file reads (existing handoff tests hit ECONNREFUSED); no other task holds those files.
- 2026-12-07 — T10 accepted (band: self, tricky): legacy agreed-set recovery at the claimed commit, current selection against the pre-advance agreement, warning lifetime, plus parser fixes P1 and P2; re-ran the handoff, gallery, recovery, parser and chat suites together → 247 pass, 0 fail. Check Once Built row 3 server-half evidence: `unchanged agreement chooses the correct current version` and `new agreement chooses the correct current version` in `viewer/test/app-gallery-recovery.test.js`.
- 2026-12-07 — Choice: T10, `viewer/app/handoff-ops.js`: a 404 reading the claimed `PLAN.md` means no recoverable plan; other read failures stay retryable; recovery is skipped when the export has no slug (`op.export_slug`); the warning text is `Some earlier mockups could not be restored from the plan.`; file-check refusals (400/404/422) set the warning.
- 2026-12-07 — Choice: T10, `viewer/test/helpers/handoff-plan.js`: fake committed files are keyed by commit and path, absent files return 404.
- 2026-12-07 — T6's worker found the member html route returns 404 for an archived local thread where the old archived route returns 200: `mockup-files.js` sends local archived and imported reads to the machine bridge instead of `git show` on the hub checkout (`threads.js:762`). Dispatched T14 (Light: the exact change is in its brief).
- 2026-12-07 — T6 attempt 2 (`fe7a71355`) built the gallery row, header button, selection state and five new tests, then hit its fails-twice guardrail with 3 cases failing in both browsers: scroll anchoring behind the composer, a 2 px preview width difference, and the archived legacy 404 (T14's server bug). Rewrote the brief to the two page-side cases and stepped up to the Heavy tier (effort was already xhigh), per the escalation rules.
- 2026-12-07 — T8 accepted (band: scout): designer manifest, lead publication/recovery/restart steps, card contract; re-ran `npm --prefix viewer test -- test/protocol-rules.test.js` → 65 pass, 0 fail. The scout confirmed the command forms, the `[result-card <id>]` tag, the failure line, the recovery input and the receipt fields match `card.js`, `cards.js`, `gallery.js` and `threads.js`. A refusal prints the hub's JSON body rather than only its reason, which is a small wording difference left as is.
- 2026-12-07 — Choice: T8, `protocol/app/cards-lead.md`: the gallery paragraph and the "Mockup publication and recovery" subsection sit after the existing mockup framing paragraph; the new protocol test checks phrase presence across the four files, like the existing cross-file tests.
- 2026-12-07 — T14 accepted (band: scout; the 71-line diff is the brief's exact transcription and I compared it line by line against the brief instead of starting a scout, a deviation from the band rule): local archived/imported member reads via git on the hub checkout; re-ran `npm --prefix viewer test -- test/app-mockup-access.test.js test/app-mockup-cards.test.js` → 20 pass, 0 fail. The worker's `app-pictures.spec.js` run failed one card-count case (expects 4 artifact cards, gets 3) because the gallery page code (T6) is not merged yet; re-checked at integration.
- 2026-12-07 — Choice: T14: none reported; the diff follows the brief.
- 2026-12-07 — T6 accepted (band: self, tricky): attempt 3 `11353212b` (Heavy), merged. On the integrated build the six browser specs had one case failing in both browsers (archived legacy diagram). Cause: the gallery member URL is now identical live and archived, so the test's first recorded load could be a live read after the checkout copy was removed and before the archive edit stuck. Sub-lead fixes: the test now counts only loads after the archive edit holds (the checkout copy is still gone, so a 200 still proves a branch read), and the member route reads `hub.thread(id)` like the old archived route instead of the cached snapshot. Re-ran `npm --prefix viewer run test:browser -- app-mockups.spec.js app-chat-stability.spec.js app-files.spec.js app-pictures.spec.js app-spot-comment.spec.js app-picture-zoom.spec.js` → 238 passed, 2 skipped, 0 failed; node suites for access, cards, chat and gallery → 111 pass.
- 2026-12-07 — Choice: T6, `viewer/pages/thread.js`: the selected member is rendered with the standalone card (its title bar, Open full size and Comment on a spot) inside the gallery; history stays open while its list updates; the preview is replaced only when the selected member changes; scroll restoration also matches the gallery's anchor id.
- 2026-12-07 — Choice: T6, `viewer/pages/thread.css`: history is a stacked list of full-width buttons; the gallery is 90 % wide on desktop and 100 % below 900 px, with an inset outline so the preview keeps the standalone width.
- 2026-12-07 — Choice: T6, `viewer/pages/thread.js`: on desktop the Mockups button joins the head-actions row after the group control; on phone it sits before the Files toggle.
- 2026-12-07 — Choice: T6, tests: gallery versions are seeded through `ctx.patch`; spot-draft restoration is triggered by changing the selected member's `created_at`.
- 2026-12-07 — T12 attempt 1 stopped at its fails-twice guardrail with 8 uncommitted tests and no report. Its keyboard test exposed a real gap: at either end Previous/Next became natively `disabled`, so keyboard focus on Next dropped to the page on reaching the last screen. Rewrote the brief with the settled fix (`aria-disabled` at the ends, focus kept on the activated control, the test's accessibility expectations kept) and stepped effort up to xhigh at the same tier.
- 2026-12-08 — T12 accepted (band: self): attempt 2 `9aa41e363` merged (end controls keep focus with `aria-disabled`; 8 new browser tests). Two of its tests failed on test mechanics, fixed by the sub-lead: the spot-draft test clicked the middle of a 260 px screen, which the floating comment box covers (now clicks 52 px from the top, allowing Firefox's 1 px subpixel difference, as `app-spot-comment.spec.js` does); the download check requested a relative URL outside the page's session (now fetched inside the page). Break check: restoring native `disabled` makes the keyboard test fail. Re-ran the six browser specs on the integrated build → 254 passed, 2 skipped, 0 failed; `app-mockups.spec.js` twice over in both browsers → 88 passed. Check Once Built row 1 evidence: `old member link survives publication and shortcut opens the new version`.
- 2026-12-08 — Choice: T12, `viewer/pages/thread.js`: Previous/Next stay focusable at the ends with `aria-disabled="true"` and ignore activation; the focused history version is restored after the list is rebuilt. Tests: keyboard traversal checks each control with Shift+Tab then Tab rather than a full wraparound loop.
