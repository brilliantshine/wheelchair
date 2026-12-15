---
slug: project-lead-attachments
status: verifying
created: 2026-12-13
---

# Attach files in project-lead chat

Read [IDEA.md](IDEA.md) for the agreed scope and [MAP.md](MAP.md) for the current paths.

## Open Questions

None.

## Watch List

None.

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Plan in Thorough mode. | Collin chose to cover the full feature in one pass. | user |
| D2 | Reuse the existing thread attachment controls and rendering in both project-lead composers. Skip separate mockups. | The visible change adds familiar controls and states to the current composers without a new layout or interaction. | defaulted |
| D3 | Extend the existing project-lead message action for a file handoff. | A handoff has the same destination and attribution as an existing message, plus files owned by the receiving thread. | defaulted |
| D4 | Give replacement leads on-demand lookup of prior attachments with message context. | A lead can recover a file from an earlier turn without replaying the conversation or loading file bytes into a startup prompt. | defaulted |
| D5 | Keep existing target admission for handoff. | A file can accompany a message to an active thread in the same project. The lead can report when a thread needs to be opened, without gaining thread-start privileges. | defaulted |
| D6 | Continue review after the round 3 check-in. | Collin pressed Keep going on card `990faddd-6740-4713-8d7c-7c9532e4dfbc`. | user |
| D7 | Account for the Pi editor in direct file sends and file handoffs. | Collin chose Revise the plan on card `8bc7e234-285e-4f48-8470-a6f2f36b3bef`. Tests must exercise what Pi actually submits while chat preserves the original message. | user |

## Spec

```mermaid
flowchart TD
  Attach[Attach files in project-lead chat] --> Save[Save files with the message]
  Save --> Read[Read the file to answer]
  Save -->|after a restart| Find[Find the file again]
  Find --> Read
  Save -->|take back while queued| Draft[Return text and files to the draft]
  Save -->|when you ask| Copy[Copy the files into the chosen thread]
  Copy --> Receive[The receiving message links to the copies]
  Receive -->|if delivery needs checking| Recover[Recover the handoff receipt after a restart]
```

### Send files in project-lead chat

- Enable uploads on the project-lead full chat and popup. Reuse the ordinary picker, paste and drop, ordered preview/removal, progress, error and retry conventions. Allow file-only and text-plus-files messages. An attachment belongs to the message that sent it and stays visible and openable in both transcript views and after reload. The personal assistant and ordinary thread behavior stay outside this change.
- Apply the ordinary upload limit (25 MiB per file), sanitized names, credential-name handling and machine-side admission. Reuse the project-lead conversation's canonical machine and upload directory. Permit upload before a live project lead exists when the existing project-lead message route could accept a turn for that conversation, including the initial send and queued restart. Upload by itself does not start a lead. Keep disabled, closing, and archived conversations fenced.
- Bind the submitted attachment list to the source conversation from server-verified upload references. Validate the whole ordered list before accepting the message. Reject missing or foreign references and arbitrary paths. Store the original message body and exact accepted association on the durable message before scheduling delivery, including when startup is unavailable. Carry both fields through the queued and sent browser records, and match them to the corresponding transcript entry using the existing delivery identifiers so one send renders once. Generate the existing attachment trailer from the trusted association only for agent delivery. Both browsers render the body as written and render file links only from the structured association. A literal trailer in the body stays text. A legacy project-lead entry with no association displays as text.
- Match ordinary drafts on failed upload or failed submission. Keep text and successfully staged references available for retry, preserve selection order, and clear the draft only after successful queue admission. Taking back a queued project-lead message atomically saves a recovery record under the message ID when it removes that message from the queue. The record carries the original body and ordered verified staged references. Repeating the take-back by ID returns the same recovery payload until acknowledged. Retain unacknowledged payloads across hub restart and separately from the capped recent take-back markers. Scope replay and acknowledgment to the same project-lead chat access as the original take-back. Once acknowledged, discard the payload and let any further retry settle without restoring anything.
- Both composers persist the pending take-back ID before sending the request. On opening or reloading chat they check pending IDs against the server, retrying by ID if the result was lost. Use the same per-conversation draft persistence for the pending IDs and restores in both composers. Merge the body, ordered removable file references and restored message ID into one durable draft update before acknowledging the recovery to the server. A reload before that update recovers from the server, and a reload after it can repeat acknowledgment without appending files or text. Use one revisioned draft snapshot per project-lead conversation and serialize its mutations across both views, including open tabs. Initialize the first snapshot under the same serialization from the existing per-thread saved text draft, retaining the credential guard's safe draft and paused-state behavior. Both composers use the new record once migration succeeds. Run the migration once, before any new draft write, and never re-import an old draft after an intentional clear. Every mutation reads the latest saved snapshot under that serialization. Apply the initiating edit or file change to that snapshot instead of replacing it with stale composer state. Refresh open composers when another view saves. If a stale text edit overlaps a newer change and cannot be merged safely, preserve both contributions and let the user reconcile the text before sending. At Send, compare the currently displayed text and ordered file selection with the latest snapshot under the same serialization. If the visible payload is stale, refresh it, show that the draft changed, and require a new Send press before uploading or queueing anything. Identical payloads can proceed despite metadata-only changes. Track the accepted revision and entries captured at send start. Successful send clears the sent entries that have not changed and preserves newer text, files and recovery metadata, including a take-back completed during upload or submission. Two views applying the same recovery ID produce one restore. A take-back that loses the delivery race clears the pending ID and leaves the draft untouched. Retain uploaded bytes in the existing conversation upload storage across lead restart. Preserve archive and closing fences where applicable. Project-lead conversations remain ineligible for Archive.

### Use an attachment after delivery or replacement

- Initial delivery and transfers of queued messages must preserve the same ordered attachments. Provide the lead with readable machine-local paths for the accepted files in the message. Prove an agent in the supported sandbox configuration can open an actual uploaded fixture. Keep bytes out of the text queue and restart prompt.
- Extend the scoped project-lead interface with a read-only, paginated lookup of sent user messages with attachments, including spilled history. Return the originating message identifier, text for context, ordered file names, readable paths and server-issued attachment references. Pin lookup to the authenticated project-lead conversation across changes of session identity. Current turns receive paths inline for reading. Every lead uses the lookup to obtain trusted references for handoff, selecting the current or earlier message by its returned identity and context. Include the current accepted message in lookup by the time the live lead can act on it, regardless of when queued delivery is reconciled. The role prompt tells all leads how to look up attachments and how to use message context to disambiguate multiple uploads with the same name. Keep old text-only conversations compatible and disclose a missing file clearly if storage is unavailable.
- Attachment contents are input to read. They confer neither a new role nor permission to hand off files. The role instructions require Collin's explicit request, and unresolved file or destination references call for a clarification.

### Pass files to a thread on request

- Extend the existing project-lead message interface with optional ordered attachment references from messages actually sent by Collin to this project-lead conversation. Preserve the text-only command and its existing admission, rate limit, attribution and delivery semantics. For a file handoff apply the same live source, feature-enabled, same canonical machine and project, ordinary target, active lead and archive/freeze checks. Reject unavailable targets clearly. Never treat a path in text, an arbitrary local path, a file belonging to another conversation, or a draft upload reference as an eligible source.
- The authenticated machine copies the selected files into the receiving thread's upload storage using the existing bounded regular-file and safe name checks. Keep the ordered file set tied to a retry identifier and immutable source, destination, message and file selection. Serialize admission and publication against the destination upload and archive fences and honor the source archive fence when staging a new transfer. After a copy is accepted, the receiving thread owns its files independently of the source lifetime.
- Client supplies a stable handoff operation key before sending. Scope it to the project-lead conversation across session replacement, bind it to the exact request and reject changed payload reuse. Record enough durable operation state to resume a staged copy and settle uncertain delivery. Keep the machine-side copy idempotent and the hub queue admission and successful operation result in the same durable write, before wake or dispatch. A replay of an accepted operation returns its existing receipt without copying, charging the rate limit or queueing again. Recheck permissions for pending work and use archive cleanup for copies left unreferenced by a permanent refusal. Never publish a partial selection or a thread message with unresolved file references. Provide a scoped paginated handoff history on the same interface, including in-progress and accepted operations, with operation key, target identity, message body, ordered file references, creation time, and current status or receipt. Make the durable operation discoverable before any machine copy. A replacement lead checks that history when continuing an uncertain handoff, reuses its exact key and payload if pending, and uses the existing receipt if accepted. Ambiguous matches require clarification before a new send.
- The receiving lead gets the attributed message and target-owned readable paths through the ordinary queued delivery path, including any target lead restart after admission. The receiving transcript displays the attributed body and structured attachment links whose URLs resolve against that thread. Use the same structured-body rendering rule for these attributed handoff entries, while preserving ordinary thread user-message rendering. A successful result says queued or sent using existing semantics. The lead may report successful handoff without claiming the other lead has read it.
- Update the project-lead role reference, matching user guide entries and guide index. Update source references and routers where ownership changes.

### Pi attachment delivery

- Associate the native Pi transcript row with the verified direct Send or attributed file handoff even when Pi's editor changes whitespace on paste or submit. Require the existing private per-delivery reference and thread, machine, and session binding, plus proof the native row corresponds to that delivery. Keep old receipts readable and require unique evidence before assigning an identity. Preserve the original body, ordered file links, attribution where applicable, and real reply. Keep private delivery material out of chat and honor recorded publication visibility.
- Scope of the local path rule: it covers Wheelchair's delivery projection, meaning the queued and sent message, structured file links, the reply and notices. The expanded details of the agent's own tool calls, such as a Read of the attached file, keep their existing shared behavior.

### Validation

- Exercise the installed, supported Pi editor's paste and submit behavior in both the authenticated direct Send and attributed handoff integration checks. Cover leading and trailing whitespace, tabs, and ordinary text that resembles internal notices. Assert that each delivery shows one message with the exact original body, ordered file links and real reply, with no private delivery fields, local paths, or false notices. Check cold and warm full and compact reads before and after receipt settlement, retry and restart behavior, and that neighboring ordinary messages and genuine notices retain their behavior. Preserve the existing Pi and Codex transcript checks.

- Browser coverage in `viewer/test/app-project-lead.spec.js` exercises popup and full chat, live and not yet started, text plus files and file-only, multi-file ordering, removal, upload/submission retry, text that looks like an attachment trailer, a file-only queued take-back and resend in both views, a committed take-back with a lost response followed by reload, repeated recovery without duplicated draft content, a stale full-chat edit after the popup restores and acknowledges a take-back, a concurrent send that preserves another view's newer draft, migration of a saved pre-upgrade project-lead draft in either view, stale Send after the other view removes a file, and transcript links after reload. Re-run ordinary upload browser tests.
  ```sh
  npm --prefix viewer run test:browser -- test/app-project-lead.spec.js test/app-diagrams-uploads.spec.js test/app-take-back.spec.js
  ```
- Hub tests cover admission without a live lead, association validation, recovery by message ID after restart, idempotent acknowledgment and delivery-race refusal, successful and failed startup, transfer of a queued turn, lookup after replacement including spilled history, missing/foreign references, text-only compatibility, the explicit handoff action, target not active, authorization, closing/archived and cross-project/machine rejection, and stable replay after an uncertain result, including a replacement lead recovering both a pending operation and an accepted receipt. Cover target history rendering and byte access independently of the source's lifetime.
  ```sh
  npm --prefix viewer test -- test/project-lead.test.js test/project-lead-known-paths.test.js test/app-uploads-archive.test.js test/protocol-rules.test.js
  ```
- Machine tests cover safe staging and reads, all-or-nothing copy, stable replay, custody, open/read through the supported sandbox configuration, and interruption or archive racing with admission. Confirm allowed paths work and rejected sources yield no published file reference.
  ```sh
  bash machine/test/run.sh machine/test/upload-source-integration.test.js machine/test/upload-source.test.js machine/test/project-lead.test.js
  ```

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| The full chat response lists a hidden file message's text in its sent-message data, while the timeline hides it. | Attached files are sent as `chat` or `input`, never `replies` or `private`, so the app never writes the state this needs. The verifier's probe edited the saved record. The list was built the same way before this change, and the text is the user's own message. | verification-9 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| C1 | Seed a valid pre-upgrade paused draft and open the popup before full chat. Full chat retains the saved safe edits and keeps Send disabled until Collin resolves the pause. | 5 |

## Review Rounds
n### Round 1 — 2026-12-13

**Lanes:** intent GPT / gpt-6.2-sol, mechanics Gemini / gemini-4-neon. Cross-family review.

**Input:** `12b1475a217c1bc89bebf70fce738d9c34a2cd65`. **Outcome:** unclean.

**Changed since prior round:** n/a (initial whole-Spec review).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | Taking back a queued message drops its files (`sessions.js:2816`, both browser composers). | upheld | Restore the ordered attachment list from the settled take-back response. |
| Intent | major | Replacement lead cannot recover an uncertain handoff receipt (`project-lead.test.js:227`). | upheld | Add lookup and recovery of earlier handoffs across source sessions. |
| Intent | minor | Role prompt validation omits tests selected by `test-map.json:289,337`. | upheld | Add both targeted commands. |
| Mechanics | major | Parsing a trailer from rendered text strips user text and can create a bogus file link (`attachment-body.js:3-12`). | upheld | Render from structured fields, preserve raw text and exclude text-only fallback for project-lead content. |
| Mechanics | major | Taking back a queued message drops files (`sessions.js:2816`). | declined | Same defect as the first intent finding, fixed together. |
| Mechanics | minor | Project-lead Archive is disabled (`archive-confirmed.js:309`). | upheld | Preserve the existing defensive fences without adding an archive path. |
| Mechanics | minor | The active lead has no clear way to obtain trusted references for the current message. | upheld | Document the same reference lookup for all lead sessions and make current-message selection explicit. |

### Round 2 — 2026-12-13

**Lanes:** intent GPT / gpt-6.2-sol, mechanics Gemini / gemini-4-neon. Cross-family review.

**Input:** `10eaee21d8383846e955e342666d3d6c2bdc0f6c`. **Outcome:** unclean.

**Changed since Round 1:** structured transcript files and literal text, queued take-back recovery, current-message reference lookup, handoff history and restart recovery, project-lead Archive clarification and the targeted validation commands.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | Browser reload after an accepted take-back can lose the only draft association (`viewer/app/sessions.js:2811-2816`, both composers). | upheld | Persist and replay the committed take-back by message ID. |

### Round 3 — 2026-12-13

**Lanes:** intent GPT / gpt-6.2-sol, mechanics Gemini / gemini-4-neon. Cross-family review.

**Input:** `5375ebc91`. **Outcome:** unclean.

**Changed since Round 2:** durable take-back payload and browser restoration across reload; targeted retry and acknowledgment checks.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | Stale saves from an open composer can erase another composer's recovered draft after acknowledgment (`thread.js:577-581,5984-5986`, `assistant-popup.js:710`). | upheld | Reconcile every project-lead draft writer against the last persisted revision. |
| Intent | minor | The targeted browser command omits `app-take-back.spec.js`, which covers existing popup and lost-response behavior. | upheld | Add the existing suite to the targeted browser command. |

### Round 4 — 2026-12-13

**Lanes:** intent GPT / gpt-6.2-sol, mechanics Gemini / gemini-4-neon. Cross-family review.

**Input:** `78b822ace`. **Outcome:** unclean.

**Changed since Round 3:** shared project-lead draft revisions and conflict handling, safe send clearing, stale-view and overlapping-send browser cases, and the existing take-back spec command.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | Initializing an empty snapshot can lose a legacy draft (`thread.js:29`, `assistant-popup.js:41`). | upheld | Migrate the existing draft during serialized initialization. |
| Intent | major | A stale Send can submit files the user has since removed (`PLAN.md:38`). | upheld | Compare the displayed payload before upload or submission and refresh for a new Send press if it changed. |

### Round 5 — 2026-12-13

**Lanes:** intent GPT / gpt-6.2-sol, mechanics Gemini / gemini-4-neon. Cross-family review.

**Input:** `582b7a050`. **Outcome:** clean.

**Changed since Round 4:** legacy draft migration, visible payload check before Send, and focused browser coverage for both.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | Open the popup first when an older saved draft is paused. | check-once-built | Verify full chat retains edits and keeps Send paused. |

## Prior Work

| Spec item | State | Evidence | Confidence |
|-----------|-------|----------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|
| T1 | tricky: Validate staged files and copy handoffs with machine custody and replay | `machine/` | Standard, GPT gpt-6.1-terra | wc-e2825bec7f77-worker-4 | Spec machine command | done |
| T2 | tricky: Admit project-lead uploads and messages, persist trusted file associations and take-back payloads | Hub upload, message and take-back paths and tests | Standard, Gemini gemini-4-hydrogen (xhigh) | wc-e2825bec7f77-worker-9 | Spec hub command | done |
| T3 | tricky: Serialize project-lead draft mutations and retain structured transcript rendering | Project-lead draft store and prior transcript changes | Standard, GPT gpt-6.1-terra (high) | wc-e2825bec7f77-worker-6 | Draft-store fixtures and Spec browser command | done |
| T4 | tricky: Admit and recover file handoffs in the existing project-lead action | Hub project-lead dispatch, handoff transaction and dedicated tests | Standard, Gemini gemini-4-hydrogen (xhigh) | wc-e2825bec7f77-worker-17 | Spec hub command | done |
| T5 | tricky: Carry accepted associations to lead delivery and public history | Hub authenticated route, delivery, sent records, spill and transcript projection, tests | Standard, Gemini gemini-4-hydrogen (high) | wc-e2825bec7f77-worker-16 | Spec hub command | done |
| T6 | tricky: Connect shared draft and upload behavior in full chat | Full-chat browser, shared draft send-clear and credential reconciliation, and scenario tests | Standard, Gemini gemini-4-hydrogen (high) | wc-e2825bec7f77-worker-11 | Spec browser command | done |
| T7 | tricky: Connect shared draft and upload behavior in popup | Popup browser files and popup, cross-view and C1 scenario tests | Standard, Gemini gemini-4-hydrogen (high) | wc-e2825bec7f77-worker-19 | Spec browser command and C1 | done |
| T8 | tricky: Expose the scoped action CLI and document files and handoff | Agent CLI, role, guide/index and app API | Standard, GPT gpt-6.1-terra | wc-e2825bec7f77-worker-7 | Spec hub command | done |
| T9 | tricky: Recover trusted source attachment references from durable and current lead input | New scoped history helper, tests and report | Standard, Gemini gemini-4-hydrogen (high) | wc-e2825bec7f77-worker-18 | Spec hub command and attachment history fixtures | done |
| T10 | Refresh guide source references against the integrated build | User guide citations and report | Standard, Gemini gemini-4-hydrogen | wc-e2825bec7f77-worker-22 | Protocol rules and diff check | done |
| T11 | Verify real project-lead handoff through normal routes and render trusted queued attribution | Full-chat queued attribution and integrated hub/browser fixtures | Standard, Gemini gemini-4-hydrogen (high) | wc-e2825bec7f77-worker-21 | Spec hub and browser commands | done |
| T12 | tricky: Preserve accepted handoff associations and bytes through target Archive | Archive service, archived queue renderer and isolated archive tests | Standard, GPT gpt-6.1-terra | wc-e2825bec7f77-worker-25 | Spec hub and archive commands | done |
| T13 | tricky: Keep take-back IDs through temporary scope refusal | Recovery route and both browser recovery paths, targeted tests | Standard, GPT gpt-6.1-terra (high) | wc-e2825bec7f77-worker-28 | Spec hub and browser commands | done |
| T14 | tricky: Refuse stale draft conflict or credential resolution | Shared draft store, both browser resolution paths, tests and shifted guide citations | Standard, GPT gpt-6.1-terra | wc-e2825bec7f77-worker-29 | Spec browser and store tests | done |
| T15 | Wait for usable file pickers in shared draft browser fixtures | Project-lead browser fixture only | Standard, GPT gpt-6.1-terra | wc-e2825bec7f77-worker-26 | Spec browser and repeated test | done |
| T16 | tricky: Preserve consistent stored upload paths under a symlinked machine state directory | Machine stored upload admission and real hub/machine integration regression | Standard, GPT gpt-6.1-terra | wc-e2825bec7f77-worker-30 | Spec machine and hub commands | done |
| T17 | tricky: Preserve user-authored literal prefixes and queued take-back with attachments | Hub take-back, both composer queue paths and targeted regressions | Standard, GPT gpt-6.1-terra | wc-e2825bec7f77-worker-32 | Spec hub and browser commands, C1 | done |
| T18 | tricky: Preserve exact delivered file-message body in the popup | Popup human bubble rendering and focused browser regression | Standard, GPT gpt-6.1-terra (high) | wc-e2825bec7f77-worker-35 | Spec browser command and exact sent body check | done |
| T19 | tricky: Preserve focus after opening a popup with a loading draft | Popup focus/readiness and app-assistant-popup regression | Standard, GPT gpt-6.1-terra | wc-e2825bec7f77-worker-38 | Failed popup spec and Spec browser gate | done |
| T20 | tricky: Test take-back pending and recovery across a real disconnect boundary | Project-lead disconnect browser fixture | Standard, GPT gpt-6.1-terra | wc-e2825bec7f77-worker-37 | Failed project-lead case and Spec browser gate | done |
| T21 | tricky: Match structured sent receipts before transcript control interpretation | Shared transcript parser, hub receipt glue and HTTP regressions | Standard, GPT gpt-6.1-terra | wc-e2825bec7f77-worker-40 | Spec hub and focused connector, cache and chat checks | done |
| T22 | tricky: Bind Pi file sends to their actual transcript turn | Pi delivery and parser, Pi-only receipt glue and focused HTTP regressions | Heavy, GPT gpt-6.2-sol | wc-e2825bec7f77-worker-48 | Spec and Pi delivery/transcript checks | done |
| T23 | tricky: Keep literal Codex wrapper-shaped user turns with recorded replies | Codex parser and focused hub projection tests | Standard, GPT gpt-6.1-terra | wc-e2825bec7f77-worker-44 | Spec hub and Codex parser/receipt/tail checks | done |
| T24 | tricky: Preserve attachment messages through Pi editor submission | Pi delivery correlation and actual-editor direct Send and handoff regressions | Heavy, GPT gpt-6.2-sol (high) | wc-e2825bec7f77-worker-50 | Pi editor integration, Spec and provider checks | done |

## Log

- Review check-in, round 3: needs card 990faddd-6740-4713-8d7c-7c9532e4dfbc to decide whether to continue review or talk through shared-draft recovery.

- Ready check: the hub and machine answered, no planning session was live or starting, and Codex login and preflight passed. The app rechecks service version and account readiness when Start building is pressed.

- 2026-12-13 — T1 first attempt: 30 machine checks passed on independent rerun. The self review found that a valid upload ending in .part would fail to resolve and an interrupted handoff left a partially published file reachable through the ordinary read route. A fresh T1 brief carries the two required regressions.

- 2026-12-13 — T2 and T3 first attempts reported partial take-back and transcript work. Retained both commits as input to narrower retries. Split hub delivery and source lookup into T5, full chat and popup into T6 and T7, and action CLI and documentation into T8. C1 moves to T7 and remains required on the integrated build.

- 2026-12-13 — T1 accepted (band: self): 30 targeted machine tests passed on the replacement branch, including real sandbox read, legitimate .part names and private interrupted publication. Enrolled no-media comparison checkpoint pla-t1-2-accept.
- 2026-12-13 — Choice: T1, selection and keys: accept at most 100 stored basenames of up to 255 characters, bind UUIDs globally, and normalize the journal key while preserving the supplied request.
- 2026-12-13 — Choice: T1, byte custody: derive ordered target names from UUID and index, stage in a hidden target directory, use random private temporary names, and use the completed receipt to allow reads including archive-kept copies.
- 2026-12-13 — Choice: T1, fixtures: exercise kept and foreign reads; run the real sandbox check when Codex is installed. Codex was available in the acceptance run.

- 2026-12-13 — T8 accepted (band: self): isolated CLI check passed and all 188 targeted viewer Node tests passed on the CLI branch. Enrolled no-media comparison checkpoint pla-t8-1-accept. T4 and T5 own the integrated hub actions.
- 2026-12-13 — Choice: T8, CLI parsing and validation: refuse duplicate singleton and unknown handoff flags locally, preserve repeated reference order, and use an isolated fake machine to verify the CLI contract.

- 2026-12-13 — T3 accepted (band: self): 38 browser checks plus four dedicated store checks passed on rerun. The comparison accepted the unavailable transcript capture. T6 owns two additional integrated concurrency cases flagged during review: a newer text edit returning to the original text, and a stale credential-bearing edit racing a newer safe contribution.
- 2026-12-13 — Choice: T3, storage and concurrency: use IndexedDB records keyed by thread and BroadcastChannel revision notifications, merge disjoint single-span edits, and retain ambiguous alternatives for explicit resolution.
- 2026-12-13 — Choice: T3, send and recovery: callers generate non-reused entry IDs, replacing a file updates the captured version, and restored IDs and ACK flags remain durable.
- 2026-12-13 — Choice: T3, fixtures: exercise shared storage on test HTTPS pages with a second tab.

- 2026-12-14 — T2 second attempt: 190 targeted tests passed on independent rerun; worker reported blocked because its recovery check reopened hub state without restarting the HTTP service. Request a narrow retry for the real HTTP restart check and own-property validation, selection cap and safe display names. Preserve both commits as input.

- 2026-12-14 — T6 first attempt: 42 targeted browser and six store tests passed on rerun. The initial comparison result was refused on its abbreviated revision and the worker recovered an accepted result with screenshot custody. Self review found no-op draft flush can poison later edits, exact body whitespace is stripped, and an upload can silently omit a captured entry removed in another view. Preserve 5024b5958 for a narrow higher-effort retry with regression assertions.

- 2026-12-14 — T4 first attempt: 195 targeted checks passed on rerun. Self review found history could report an accepted target receipt as pending, stricter admission altered legacy text-only actions, and final admission did not cover the destination reopen race. Fresh higher-effort brief retains 6083480c3 and requires regressions for those gaps.

- 2026-12-14 — Split read-only source attachment lookup into T9, separate from T5 delivery. Scout confirmed modern accepted-receipt read before reconciliation, plus a third accepted-sent writer to cover in T5. T5 and T9 can run in parallel after T2.

- 2026-12-14 — T2 accepted (band: self): 191 targeted tests passed on independent rerun, including real HTTP hub restart and same-machine staged files, repeated acknowledgment, delivery-race refusal, safe names and no private registry in browser data. Enrolled checkpoint pla-t2-3-accept.
- 2026-12-14 — Choice: T2, upload validation: UUID and own-property scoped registry, 100-reference bound, duplicate refs retained in order, exact re-resolved path, 502 for connectivity and 409 for archive exclusion.
- 2026-12-14 — Choice: T2, display names: strip path components and ASCII/C1 control characters and fall back to the sanitized machine basename.
- 2026-12-14 — Choice: T2, take-back and projections: use own-property recovery and idempotent ACK, and omit private recovery/staging records from public thread listing and chat.
- 2026-12-14 — Choice: T2, fixtures: exercise both failed startup and real machine early upload across an HTTP hub restart over shared state and cache directories.

- 2026-12-14 — T6 accepted (band: self): 46 targeted browser and seven store checks passed, including no-op then edit without reload, exact whitespace, incomplete upload retry, stale Send and in-flight removal. Checkpoint pla-t6-2-accept enrolled the accepted full-chat screenshot. T7 owns popup and C1.
- 2026-12-14 — Choice: T6, draft versioning: track actual text/pause/conflict edit generation and independent captured entry clear identity/version so stale work preserves later changes without losing the in-flight reference.
- 2026-12-14 — Choice: T6, editor lifecycle: disable controls through initialization, retry failed storage initialization on poll, avoid caching synchronous no-op flush and signal promises, and retain the dirty edit's merge base.
- 2026-12-14 — Choice: T6, Send and transcript: require complete staged ref/file/name, post exact text, reconcile using existing queue ID and original-text information with a project-lead legacy trimming fallback, and show optimistic file chips.
- 2026-12-14 — Choice: T6, reconciliation UI: present current, alternative and combined conflict choices inline using the existing warning styling.

- 2026-12-14 — Added a final guide citation pass after integrated code stabilizes. T8 already wrote the user-facing attachments entry and index; runtime branch changes shift source lines across that guide and other entries.

- 2026-12-14 — Integration review: T4 needs to count an active file reservation against concurrent project-lead text sends and recheck an expired reservation before pending replay. T5 needs explicit omission of both actual handoff journal keys in browser projections. T9 needs to recover raw_text from a reconciled sent record instead of returning the agent-facing delivery trailer. Narrow retries retain the completed changes and require regressions.

- 2026-12-14 — T7 first attempt: 51 browser checks passed on rerun, including C1 and actual pause resolution. Self review found a zero-work recovery promise can remain permanently cached in both composers, leaving a later take-back or ACK without retry until a reload. Narrow retry preserves 99b26c6bb and expands same-document recovery evidence.

- 2026-12-14 — T11 owns integrated real-HTTP handoff evidence and the composition mismatch between T5 queued by/structured body and the full-chat renderer's existing attribution-marker fallback. T10 guide citations follow the final application changes.

- 2026-12-14 — T7 accepted (band: self): 55 browser checks passed on independent rerun. C1 retained the safe edit and pause from popup-first migration through full-chat explicit resolution. Same-document recovery, failed ACK retry and page-cache restoration passed. Checkpoint pla-t7-2-accept enrolled the popup screenshot. Repeat C1 on the integrated candidate.
- 2026-12-14 — Choice: T7, popup lifecycle: load the shared store before mounting, initialize on conversation identity, separate displayed IDs from the store capture, and gate Enter on enabled Send.
- 2026-12-14 — Choice: T7, recovery: retry on open, page restore and unchanged polls, retain unacknowledged state until the explicit server ACK, and deduplicate ACK attempts within a pass. Keep recovery controls styled as the ordinary attachment chips.

- 2026-12-14 — T4 accepted (band: self): 203 targeted tests passed on rerun, including concurrent ordinary text and file sends, expired pending replays, accepted-history recovery and target reopen fencing. Checkpoint pla-t4-3-accept enrolled no media.
- 2026-12-14 — Choice: T4, rate accounting: count active reservations only for project-lead text, retain a separate renewed reservation time, avoid persistent pair pauses for temporary reservation contention, and recheck rate after the copy without nesting source locks in target admission.
- 2026-12-14 — Choice: T4, operation storage: persist source requests and target queue receipts separately, use a newest-first cursor, and include exact raw body and structured attribution on target entries.

- 2026-12-14 — T5 accepted (band: self): 196 targeted tests passed on rerun. Both handoff journals remain private, and queued/sent chat projects exact body and safe links across receipt writers and restart. No-media checkpoint pla-t5-2-accept. T11 exercises the normal integrated handoff route.
- 2026-12-14 — Choice: T5, public projection: share private thread field keys and a structured projection helper, preserve take-back and authorized lookup reference shapes, keep ordinary stub attachment strings, and show trusted attribution in search and queue rendering.

- 2026-12-14 — T9 accepted (band: self): 200 targeted tests passed on rerun, covering spill, exact original body, current accepted receipt binding, bounded missing-byte resolution, and replacement scope. No-media checkpoint pla-t9-2-accept.
- 2026-12-14 — Choice: T9, history: scoped newest-first text and identity cursor, prioritize durable raw_text including empty bodies, use authenticated modern and legacy acceptance evidence, and cap concurrent fallback resolution after missing or unsafe file errors.

- 2026-12-14 — T11 first attempt returned blocked after two fixture failures. The targeted integration reached the real copied-file endpoint (which needs a remember cookie), and the browser reached the own-composer test (which used #input instead of #msg). Retry keeps the code and realistic HTTP/link assertions. T10 can check disjoint guide citations against the retained T11 runtime bytes.

- 2026-12-14 — T10 accepted (band: scout): 78 protocol checks and diff check passed. Scout found only Source citation changes across 14 guides, with new direct attachment references. Checkpoint pla-t10-1-accept enrolled no media; T11 checkout has the exact thread.js the guide used, to confirm again at final integration.
- 2026-12-14 — Choice: T10, citation remap: preserve accurate T8 protocol anchors and user-facing prose, and cite a single take-back range covering both branches.

- 2026-12-14 — T11 accepted (band: bigger-scout): 197 hub and 56 browser checks passed on independent rerun, including signed-in target byte access after source deletion, zero additional copy on replay, and exact attributed queued/sent browser rows. The final thread.js matches the guide's checked bytes. Enrolled no-media checkpoint pla-t11-2-accept.
- 2026-12-14 — Choice: T11, queued attribution: use the trusted per-row attribution before the legacy prefix, retain raw text and disable ordinary Take back for an attributed queued row.
- 2026-12-14 — Choice: T11, fixture scope: use the remember cookie, a pass-through copy count and before/after file identity and bytes; seed accepted sent rows because fixture tmux does not run provider turns. Record exact test seams in the report.

- 2026-12-14 — Independent verification attempt 1 on 4c89fd893 found four must-fix gaps. C1 passed. Remediation tasks and verbatim reports are tracked in REMEDIATION-1.md.

- 2026-12-14 — Collin picked Use GPT on card 3512327c-e3bb-4ce0-b4e8-c11cec1ef13d. This is an exception to builder-provider routing only for remediation T12–T15 at the same Standard tier. Retired the unstarted Gemini attempts pla-t12-1 and pla-t15-1. Approved scope, briefs, validation, independent Full verification and the full run are unchanged.

- 2026-12-14 — T15 accepted (band: scout) on a6d14186bd13c200338e33a19014832a0c05a08d. All 56 required browser tests passed on rerun, and the triggering case passed five repeats. Only the fixture changed. Accepted comparison checkpoint pla-t15-2-accept has no media.
- 2026-12-14 — Choice: T15, browser harness: share one helper across both surfaces that waits for enabled Attach, clicks the real control, and uses the resulting file chooser.

- 2026-12-14 — T12 accepted (band: self): 199 targeted hub tests and the focused archive browser test passed on independent rerun. The real hub/machine fixtures read the exact target bytes both before and after confirmed Archive for queued and delivered handoffs. Checkpoint pla-t12-2-accept enrolled the archived handoff screenshot.
- 2026-12-14 — Choice: T12, archive retention: require the stored structured path to be absolute, normalized and match the target upload directory and stored basename. Use isolated browser archive response fixtures for rendering and real machine HTTP tests for custody.

- 2026-12-14 — T13 first GPT attempt stopped after two browser gate failures: the full-chat reproduction reloaded before the injected disconnect retry and the popup fixture expected bare chip labels. Review also requires explicit authoritative no-recovery once a recent ACK marker expires and a true settled delivery case. Narrow retry keeps Standard GPT and carries 4d2b0ac3f.

- 2026-12-14 — T13 accepted (band: self): 199 Node and 60 browser tests passed on independent rerun. Both composers keep pending through temporary access refusal, recover exact text and ordered refs once, and preserve the draft when delivery is settled. Checkpoint pla-t13-2-accept enrolled the composer capture.
- 2026-12-14 — Choice: T13, server proof: use explicit successful response dispositions for accepted delivery, recent ACK and authoritative absence after scope and queue checks. Ordinary take-back responses keep the legacy contract.
- 2026-12-14 — Choice: T13, fixtures and feedback: separate actual scope refusal from controlled browser response loss, show a distinct no-recovery notice, and prove delivery race through the real send-now route in both composers.

- 2026-12-14 — T14 accepted (band: self) on 44581a16f. The independent browser rerun passed all 68 tests, including C1, the held conflict choice after recovery, and the two-tab store test. Checkpoint pla-t14-1-accept records unavailable capture evidence for the existing controls.
- 2026-12-14 — Choice: T14, transaction: compare the displayed text generation, text, pause and alternatives during reconciliation. Preserve metadata-only changes and refresh stale choices.
- 2026-12-14 — Choice: T14, interaction and regression: bind warning actions to the rendered state, retain edits made while resolution is pending, and hold a rendered choice across a separate recovery transaction in the browser fixture.
- 2026-12-14 — Choice: T14, guide citations: map unchanged source lines to their new offsets and inspect the changed take-back range directly.

- 2026-12-14 — Independent verification attempt 2 on 32037e74f passed C1 and all four round-one rechecks. One verifier found that a symlinked machine state root produces valid files with mismatched path representations. Treat as must-fix because the machine supports configured state paths and the issue prevents ordinary Send and handoff. T16 routes to GPT under the existing T1 machine builder rule.

- 2026-12-14 — T16 accepted (band: self) on d5ae92c07. Reproduced both original failures, then passed all 31 machine tests, 200 hub tests and both focused real-service custody variants. No media was captured for this machine-only change.
- 2026-12-14 — Choice: T16, stored path contract: return the configured path after the existing opened-source validation, in the same representation as persisted upload refs and completed handoff receipts.

- 2026-12-14 — Independent verification attempt 3 on 973b81036 passed C1 and the symlinked upload recheck. One verifier reproduced misattribution and refused take-back for literal user text in a verified file message. T17 is a must-fix violation of exact structured body and queued recovery. Route to the original Gemini builder provider.

- 2026-12-14 — T17 Gemini launch pla-t17-1 is waiting for provider room until 2026-12-17 13:34:21 PST. The T12–T15 exception does not cover this task. Requested a new scoped routing decision through the lead.

- 2026-12-14 — Collin authorized Standard GPT for T17 if Gemini was still blocked on card 15624c3a-aab6-4d34-b5db-5c025a3935fe. Rechecked pla-t17-1: still waiting for quota, with no worktree or terminal. The hub confirmed that unstarted launch stopped. The same brief, tests, independent Full verification and full run apply. This exception applies to T17.

- 2026-12-14 — T17 accepted (band: self) on 26f2d49dd, the follow-up revision on the worker branch. Re-ran all 200 hub and 61 browser tests on that exact revision. The comparison checkpoint pla-t17-2-accept refers to the original worker result on d4df53b03 and records its unavailable capture. The follow-up assertion also preserves the legacy card case.
- 2026-12-14 — Choice: T17, queue interpretation: distinguish trusted user and attributed entries using project-lead or structured context, preserving legacy card attribution and the predicate’s one-argument behavior.
- 2026-12-14 — Choice: T17, regression: extend both disconnect browser cases and the real hub restart test to exercise literal prefixes with exact recovery attachments, and add a legacy attributed card case.

- 2026-12-14 — Independent verification attempt 4 on 8cc2c31e7 passed C1 and the T17 recheck. One verifier reproduced popup trimming in a delivered file message, contrary to the exact-body Spec. T18 is a new must-fix display gap. Route to the original Gemini popup builder provider.

- 2026-12-14 — T18 Gemini launch pla-t18-1 is waiting for provider room until 2026-12-17 13:34:21 PST. The earlier GPT exceptions covered T12–T15 and T17. Requested a separate T18 routing decision through the lead.

- 2026-12-14 — Collin chose Use GPT and don’t ask again on card d23dfe9d-f623-4866-82b1-519a38712914. Antigravity Gemini has quota; the selected Antigravity third-party quota pool is exhausted. Rechecked and retired the unstarted T18 Gemini launch pla-t18-1, then routed T18 to Standard GPT. This standing authorization applies to subsequent same-provider remediation in this thread when the selected pool blocks the launch, using available GPT at the same tier. The approved scope, briefs, tests, independent Full verification and full run still apply.

- 2026-12-14 — T18 first GPT attempt stopped at 80b00b8c3. The durable sent fixture proved full chat’s exact text, but an invalid mixed XPath/CSS selector failed twice before reaching the popup comparison. The retry carries the fixture and the existing CSS file-link selector, at Standard GPT high effort under the same routing authorization.

- 2026-12-14 — T18 accepted (band: self) on ee699b337. All 62 browser tests and the isolated exact body check passed independently. The before-fix case reaches a real whitespace mismatch and the after-fix assertions prove exact text and the file URL in both reloaded views. Checkpoint pla-t18-3-accept records the unavailable capture.
- 2026-12-14 — Choice: T18, rendering and fixture: keep the exact body for project-lead, structured and trusted attributed rows while preserving the unstructured personal assistant trim. Use the existing durable sent-row fixture and stable CSS file locator.

- 2026-12-14 — Both independent verifiers passed attempt 5 on 288b4e858. Its completed full run found two branch failures: popup focus after draft readiness in both browsers, and the popup disconnect pending assertion in Chromium. The unrelated mockup waitForURL timeout and machine name guard reproduced at the comparison commit. T19 and T20 cover the branch failures.

- 2026-12-14 — T19 same-provider attempt pla-t19-1 remained blocked in the Antigravity third-party pool until Dec 17 at 13:34:21 PST. Retired unstarted worker-36 and used Standard GPT under standing card d23dfe9d-f623-4866-82b1-519a38712914 with the same brief and validation.

- 2026-12-14 — T20 accepted (band: self) on 5bda5f68f. The original pending assertion reproduced after a later successful replay. All 62 required browser tests and ten focused repeats passed on independent rerun of the corrected fixture. The no-media checkpoint is pla-t20-1-accept.
- 2026-12-14 — Choice: T20, fixture: both surfaces keep the simulated disconnect active until one 409 is fulfilled and the pending ID is asserted; then permit the real recovery route and preserve exact restoration and ACK assertions.

- 2026-12-14 — T19 accepted (band: self). Independent reruns passed all 86 assistant popup tests in Chromium and Firefox and all 62 Spec browser tests. Accepted worker result 535db2613 and citation-only follow-up ceadc7c41. Checkpoint pla-t19-2-accept records unavailable capture of transient focus.
- 2026-12-14 — Choice: T19, focus and test seam: key the focus request to the current conversation and cancel when focus moves, the user switches or the popup closes. Delay the underlying store’s real read for the focused test, then release it.

- 2026-12-14 — Independent verification attempt 6 on f449304ca passed C1 and the two full-run repairs. One verifier reproduced a distinct server-side control-prefix interpretation failure in both chat endpoints. T21 must preserve all literal structured user bodies and their recorded replies while retaining genuine control and publication boundaries. Route to the original Gemini delivery and projection provider.

- 2026-12-14 — T21 same-provider launch pla-t21-1 was still waiting without a worktree in the Antigravity third-party pool until Dec 17 at 13:34:21 PST. Retired worker-39 and applied the standing same-tier GPT authorization from card d23dfe9d-f623-4866-82b1-519a38712914.

- 2026-12-14 — T21 accepted (band: self) on c04a1a546 after indexed matching, public body, privacy and refresh follow-ups. All 201 Spec hub tests and 224 connector/chat/tail/delivery/lookup checks passed independently on that revision. Checkpoint pla-t21-2-accept records the original worker result on 3bbea5453 with no media; the exact follow-up is in the task report.
- 2026-12-14 — Choice: T21, receipt parsing and visibility: index named-session coordinates before parsing and render only the receipt’s display body for a proven user turn. Honor current recorded publication and inherited reply privacy. Use an empty early body for old receipts without raw text and leave association reconciliation to the existing durable merge.
- 2026-12-14 — Choice: T21, cache and fixture: key the parser by eligible coordinates and display values, preserve offline reuse only with unchanged receipt evidence, and refresh publication for structured receipts carrying a follow-through marker. The HTTP regression warms both routes before adding a receipt and verifies literal prefixes next to genuine controls. Added UUID-only and unstructured-poll coverage.

- 2026-12-14 — Independent verification attempt 7 on 73406a9ba passed C1 and the two earlier full-run browser fixes. The shared receipt remediation covered its verified path, but the GPT verifier reproduced the same delivered transcript contract failure for Pi without receipt coordinates and Codex with early wrapper filtering. T22 and T23 are the second remediation of the delivered transcript gap.

- 2026-12-14 — T22 and T23 same-provider launches pla-t22-1 and pla-t23-1 were waiting in the Antigravity third-party pool until Dec 17 at 13:34:21 PST, with no worktrees. Retired unstarted workers 42 and 41 and applied the standing same-tier GPT fallback authorized by card d23dfe9d-f623-4866-82b1-519a38712914.

- 2026-12-14 — T22 first GPT attempt stopped at 41138cd03 after reproducing the missing Pi reply. The legacy acknowledgement has no native coordinate. The high-effort retry calls out a write-ahead per-submit correlation or durable native transcript-boundary proof, including delayed acceptance, cold/warm and repeat checks. No production change was accepted from the first worker.

- 2026-12-14 — T22 high-effort worker reproduced the same issue at d2e64eece and produced no implementation. The xhigh retry specifies the exact Pi legacy submit reservation boundary and the native record matcher. No product or validation gate is relaxed.

- 2026-12-14 — T23 accepted (band: self) on dab240f65. All 202 Spec hub and 109 focused parser/cache tests passed independently. The underlying receipt probe and new cold/warm HTTP regressions preserve wrapper-shaped user turns and replies with genuine wrappers still hidden. Checkpoint pla-t23-2-accept has no media.
- 2026-12-14 — Choice: T23, identity: retain candidate response offsets without assigning wrapper ordinals. Use provider event offsets only when the wrapper text has one candidate. Focused tests include delayed tail evidence and genuine neighboring wrappers.

- 2026-12-14 — T22 Standard xhigh stopped after committing only the tested native Pi coordinate constituent ef430d45b. It still lacks any send-to-transcript binding. The Heavy retry retains that exact commit and concentrates on private write-ahead correlation, a stable actual-Send fixture and exact session-scoped matching.

- 2026-12-14 — T22 Heavy Gemini launch pla-t22-5-heavy also waited without a worktree in the selected third-party pool until Dec 17 at 13:34:21 PST. Retired worker-47 and applied the authorized same-tier Heavy GPT fallback under card d23dfe9d-f623-4866-82b1-519a38712914.

- 2026-12-14 — T22 accepted (band: self) on edc9261a3, including the ordinary-thread handoff and unrelated literal text follow-ups. The exact revision passed 202 Spec hub, 486 focused and 102 machine tests independently. The comparison authority refused checkpoint pla-t22-6-accept on two identical calls. The worker attempt has three bound result revisions in one cohort, which requires exactly one report. The original direct-send capture remains ready and the source worktree is retained. Comparison publication and code acceptance are recorded separately.
- 2026-12-14 — Choice: T22, evidence: reserve a private unique reference and exact emitted payload in the existing legacy submit before dispatch; retain the binding across retry and use it with Pi native row identity. Duplicate or unproved rows retain separate identity.
- 2026-12-14 — Choice: T22, projection: accept the same proof for direct project-lead Send and verified attributed handoff to a Pi target. Compare exact native payload and bind session, machine and thread. Keep older exact payloads safe for display without claiming an identity, preserve unrelated literals, and apply genuine publication rules.
- 2026-12-14 — Choice: T22, fixtures: exercise the real Hub upload, Send and handoff through a Pi machine double that records the native input. Cover uncertain retry, receipt lag, ordering, duplicate identity, ordinary replies and public cache paths.

- 2026-12-14 — Independent verification attempt 8 on 71d43b942 passed C1, the approved Spec commands and prior full-run browser rechecks. One verifier’s installed Pi editor probe reproduced the delivered transcript gap after T21 and T22/T23. The sub-lead independently reproduced both failures on the same commit. Left the build in verification on the finishing rule requiring a lead decision before a third remediation. See REMEDIATION-8.md.

- 2026-12-14 — Build resumed by a new sub-lead on 3bfca97ef after Collin chose Revise the plan on card 8bc7e234-285e-4f48-8470-a6f2f36b3bef. T1–T23 stay done: each has a recorded acceptance and a merged branch, and no worker is live. T24 is the only open work. The probe scratch directory from attempt 8 no longer exists, so T24 rebuilds the reproduction in the checked-in tests.
- 2026-12-14 — Kept status at verifying while T24 runs. The machine accepts a new task for this build during verification only, and T24 is the repair from verification attempt 8. Its worker lane is Heavy GPT as the revised plan names.
- 2026-12-14 — T24 first attempt (f2849d398, worker-49): my rerun passed all 18 Pi, 490 regression, 202 Spec hub and 60 machine Pi tests, and the self review accepted the matching. It is not merged: its new `'pi'` checks in chat.js and chat-sent.js add four lines to the connector name guard, which the first brief did not list as a gate. A fresh worker carries the commit and moves those checks behind the connector.
- 2026-12-14 — T24 accepted (band: self) on d00fe0e29, worker-50. My rerun passed 73 machine Pi and connector, 187 viewer Pi, connector and chat, and 202 Spec hub tests. The name guard reports only the two settings.js lines that are also on the comparison commit. A private run of the real Pi 1.5.2 in tmux with a local stub wrote the same text the editor helper produced. Checkpoint pla-t24-2-accept records no capture, since no layout changed. The T22 checkpoint hold is untouched and its source worktree is kept.
- 2026-12-14 — Choice: T24, matching: normalize both the saved payload and the native row the way tmux and Pi's editor do, and require the delivery's own private reference in the native row. Two old receipts that differ only in whitespace show the shared editor text and get no identity.
- 2026-12-14 — Choice: T24, visibility and privacy: check publication against the saved payload's trailer hash, and redact known references from the whole public chat response, not only timeline rows.
- 2026-12-14 — Choice: T24, connector contract: fileDeliveryMarker, fileDeliveryView and redactFileReferences are one all-or-none optional group. redactFileReferences takes the known correlations and returns a text redactor. Shared chat code finds adapters by that support and groups references per adapter.
- 2026-12-14 — Choice: T24, tests: load the editor from the installed pi on PATH and fail as blocked when it is missing or unsupported. The live check includes a CRLF to confirm the tmux mapping, and the retry fixture keeps the first native row when the response is dropped.
- 2026-12-14 — C1, the Spec browser and machine commands, and both Remediation 5 browser rechecks passed on the integrated commit 58f7b2e936766240e2d195574eab2af7a147ffc6. Starting verification attempt 9 with two independent verifiers.
- 2026-12-14 — Verification attempt 9 on a42bdc735: Gemini passed, GPT failed with two findings. Both passed C1, the Spec commands, both Remediation 5 browser rechecks and the installed Pi editor tests. Checkpoint pla-verify-9-checkpoint holds both reports, with no captures. The hidden-message finding is an accepted risk. The other, a file path inside Pi's shown tool steps, is with the lead as a question about what the plan covers, so the attempt is undecided.
- 2026-12-14 — The lead answered question 41b31e1d-743e-4227-976d-b6083cc71295: a file path in the expanded details of the agent's own Read call is existing shared tool-step behavior, outside the Pi delivery rule. The Spec now says so. Attempt 9 passes with one accepted rare path. Both raw reports and the dispositions are in VERIFICATION-9.md. The full run starts on a commit that differs from a42bdc735 only in plan records.
- 2026-12-14 — The full run on 40e258a10 passes: its four failing tests also fail on the comparison commit with the same errors. Details are in COMPLETION.md. The build is ready to report to the lead.
