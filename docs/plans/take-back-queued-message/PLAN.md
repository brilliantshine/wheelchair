---
slug: take-back-queued-message
status: implementing
created: 2026-12-03
---

# Take back a queued message

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

None.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---|---|---|---|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|---|---|---|
| D1 | Skip separate mockups for the Take back button on queued bubbles | Adding one small action button beside **Send now** on the existing queued message bubble reuses existing button styling and is a trivial visible part. | defaulted |
| D2 | Allow taking back any queued `source: 'user'` message regardless of whether the lead is busy, starting, switching, compacting, rate-limited, or waiting on a permission (refuse only if archived, frozen by handoff, or already delivered/uncertain) | Unlike **Send now**, taking back does not need the lead to be ready to accept input; users especially need it when a lead is stuck starting or paused. | defaulted |
| D3 | Assign a unique `id` to each newly enqueued message and accept either `id` or `at` when taking back | Prevents collisions if two messages are queued within the same millisecond while remaining backward-compatible with already-queued entries. | defaulted |
| D4 | One-tap take back with no confirmation dialog, showing an in-flight state and an inline notice if the message was already delivered | Keeps the phone interaction fast; if delivery won the race, the user sees clearly that it was already sent. | defaulted |
| D5 | Overlap with 93f730a52402: keep taking back queued messages in this plan (93f730a52402 was not yet planning or editing it — only had an open planning offer) (overlap card 75957586-3afb-4106-8f05-4e23eb0aa1d7) | Collin chose to keep the work in this thread, which already has the map and confirmed IDEA.md. | user |
| D6 | Taking back a queued message restores its text to the composer input box (if a draft is already in the box, append the taken-back text after a blank line so nothing is lost) and saves the updated draft | Lets users fix typos or reword without losing text. | user |
| D7 | Support taking back queued messages on both the thread page and the floating assistant/project-lead pop-up | Consistent behavior everywhere the user sends messages to a lead; the pop-up will render the lead's queued user messages with Take back too. | user |
| D8 | When a taken-back message had attached files, restore them as removable chips in the thread composer input bar and reuse their already-uploaded paths on resend without re-uploading | Avoids making the user re-pick and re-upload files just to fix a typo. | user |
| D9 | Clear `submit_id` when the machine rejects a submit with 409 `session is compacting`; refuse take-back with 409 whenever a queued entry still carries `submit_id` | A 409 compacting rejection happens before tmux is touched, so the message is confirmed undelivered. Any other failed submit may have already reached the machine, so refusing take-back prevents falsely claiming a possibly-delivered message was cancelled. | defaulted |
| D10 | Refine D9: only clear `submit_id` on a definitively pre-delivery error (409 `session is compacting` or `ECONNREFUSED`) when the entry had no `submit_id` before this attempt; preserve `submit_id` from any earlier uncertain attempt. Also exclude `[wc:assistant]` messages from take-back, keep aside `(from aside …)` suffixes intact, and persist restored uploaded-file chips across page reloads. | Fixes Round 1 findings on earlier-attempt uncertainty, assistant-forwarded messages, aside text, and reload survival of restored chips. | review-round-1 |
| D11 | Keep `thread.taken_back` text-free (`{ id, at, taken_back_at }`) and recover lost responses via client-side `pendingRecoveries` across subsequent polls; merge cross-tab drafts and restored attachment chips against current `localStorage`; scan all lead queues in both UIs and `chatSig`; show take-back notices inline above the composer instead of the poll-cleared top error banner. | Fixes Round 2 findings on lost-response recovery, cross-tab draft/chip overwrites, notice visibility, queue/signature alignment, and not persisting withdrawn text on the hub. | review-round-2 |
| D12 | Simplify Round 2's cross-tab draft/chip merge back to single-tab composer behavior (matching `thread.js:51-53` and `assistant-popup.js`), keep `pendingRecoveries` until an item leaves the queue or appears in `taken_back`, update/clear the inline notice on settlement, and gate **Send now** to the live lead's queue entries only. | Cuts over-engineered cross-tab draft/chip sync that drew repeated findings because the composer itself is per-tab, and fixes the in-flight poll race in lost-response recovery. | review-round-3 |
| D13 | Confirm keeping lost-response recovery client-side (no withdrawn text saved on the hub) and keeping drafts and restored chips per-tab to match the existing composer (`card 0ce4da9a-9411-4129-b1c4-cead98460d40`). | Collin explicitly chose the simple option over storing withdrawn text on the hub or adding live cross-tab draft/chip syncing. | user |

## Spec

```mermaid
flowchart TD
  A["User taps Take back on a queued message"] --> B["Browser sends take-back request to hub"]
  B --> C{"Still waiting in a lead queue?"}
  C -- "No (already delivered or taken back)" --> D["Hub returns 404"]
  D --> E["Browser refreshes and shows inline notice above input box"]
  C -- "Yes, but delivery already started" --> F["Hub returns 409"]
  F --> E
  C -- "Yes, safe to pull back" --> G["Hub removes message, records cancellation id, returns text"]
  G --> H["Browser removes queued bubble and restores text to input box"]
  H --> I{"On thread page with attached files?"}
  I -- "Yes" --> J["Restore uploaded files as removable chips"]
  I -- "No" --> K["Keep text ready to edit or resend"]
```

### 1. Hub queue identity, delivery boundary, and take-back endpoint

Files: `viewer/app/sessions.js`, `viewer/app/hub.js`, `viewer/app/routes.js`, `viewer/app/chat.js`, `viewer/app/project-lead.js`, `viewer/app/API.md`.

1. **Queue entry `id` and return value:**
   - In `enqueue()` (`viewer/app/sessions.js`), assign `id: crypto.randomUUID()` on every newly created queue entry: `{ id, text, source, at, ... }`.
   - Keep `enqueue()` returning `target` for existing callers, and accept an optional `onEnqueued` callback in its options object (invoked synchronously with `message` right after creation, before `deliver()`).
   - `POST /threads/:id/messages` (`viewer/app/routes.js`) and `project-lead.js` `message()` use `onEnqueued` to return `202` with `{ queued: true, id: message.id, at: message.at }` (retaining `start_error` when a project lead fails to start).
2. **Eligibility helper (`isTakeBackableUserEntry`):**
   - Define a shared rule (on the hub in `viewer/app/sessions.js`, mirrored in `thread.js` and `assistant-popup.js`): an entry is eligible for user take-back only when `entry.source === 'user'` and `!/^\[wc:assistant\](?:\s|$)/.test(String(entry.text || ''))`.
   - This excludes assistant-forwarded messages (`viewer/app/assistant-actions.js:122`), card presses (`source: 'card'`), system notices (`source: 'app'`), context messages (`source: 'context'`), and peer messages.
   - Messages sent from an aside (`(from aside N on: "<quote>")`) remain eligible as user messages; their text is restored as sent without stripping the suffix so the user can edit or remove it in the composer.
3. **Delivery uncertainty (`submit_id`):**
   - In `deliver()` (`viewer/app/sessions.js`), record `const hadSubmitId = Boolean(next.submit_id);` immediately before `next.submit_id ||= crypto.randomUUID();`.
   - In the `catch (error)` block:
     - On `error.status === 409 && error.message?.includes('session is compacting')`: if `!hadSubmitId`, `delete next.submit_id;` before saving. (If `hadSubmitId` was already true from an earlier uncertain attempt, keep `next.submit_id`.)
     - On a connection-refused error before the request reached the machine (`error.code === 'ECONNREFUSED'` or `error.cause?.code === 'ECONNREFUSED'`, with no HTTP `error.status`): if `!hadSubmitId`, `delete next.submit_id;` before saving.
     - On any other submit failure (timeouts, network drops mid-request, 5xx, etc.): keep `next.submit_id` intact so uncertain deliveries remain marked.
4. **`sessions.takeBack(hub, thread, { id, at })`:**
   - Refuse with `appError(409, 'thread is archived')` if `thread.archived`.
   - Validate inputs: `msgId = typeof id === 'string' && id.trim() ? id.trim() : ''`; `msgAt = typeof at === 'string' && at.trim() ? at.trim() : ''`. If neither is non-empty, throw `appError(400, 'missing message id or timestamp')`.
   - Search all lead sessions (`[...thread.sessions].reverse().filter(s => s.role === 'lead')`, checking live leads first and then ended leads, so messages left on an older ended lead after a failed manual restart are also reachable) for the first queue entry matching `isTakeBackableUserEntry(item) && (msgId ? item.id === msgId : item.at === msgAt)`.
   - If not found in any lead session, throw `appError(404, 'message is no longer queued')`.
   - If the matched entry has `submit_id`, throw `appError(409, 'this message may already have been sent to the lead')`.
   - Remove the entry (`const [removed] = lead.queue.splice(index, 1)`), sync `thread.queues ||= {}; thread.queues[lead.name] = lead.queue;`.
   - Record the take-back for cross-tab reconciliation and lost-response recovery (without storing the withdrawn message text on the hub):
     `thread.taken_back = [...(thread.taken_back || []), { id: removed.id || null, at: removed.at, taken_back_at: new Date().toISOString() }].slice(-50)`.
   - Save `thread` (`await hub.save(thread)`) and return `{ taken_back: true, text: removed.text }`.
   - Do not modify `thread.user_at` or `thread.sent`.
5. **Hub wrapper, HTTP route, and API contract:**
   - In `viewer/app/hub.js`, add `takeBack(id, body)` running inside `this.withThread(id, async () => { const thread = await this.thread(id); handoff.refuseFrozen(this, thread); return sessions.takeBack(this, thread, body || {}); })`.
   - In `viewer/app/routes.js`, add `POST /threads/:id/take-back` calling `await hub.takeBack(id, body)` and responding `200` with `{ taken_back: true, text }`.
   - In `viewer/app/chat.js`, include `taken_back: thread.taken_back || []` in the chat payload returned to the browser.
   - Update `viewer/app/API.md`: document `taken_back` on `GET /threads/:id/chat`, `{ queued: true, id, at }` on `POST /threads/:id/messages`, and add `POST /threads/:id/take-back`.

### 2. Thread page UI (`viewer/pages/thread.html`, `viewer/pages/thread.js`, `viewer/pages/thread.css`)

1. **HTTP status propagation in `post()`:**
   - In `post(path, body)` (`viewer/pages/thread.js`), attach `err.status = res.status` to the thrown `Error` so callers can distinguish 404, 409, and transport/network errors (`err.status === undefined`).
2. **Queued lead entries, pending, `chatSig`, and cross-tab reconciliation:**
   - Collect queued user entries across **all** lead sessions (`leads()` — live leads first, then ended leads in session order, matching `sessions.takeBack`) so any queued user message the hub can take back is also shown in the UI. Track whether each entry belongs to the current live lead (`fromLiveLead = Boolean(session.live)`). Filter to `source === 'user'` (keeping `[wc:assistant]` bubbles visible as queued bubbles as today, but marking `canTakeBack = !thread().archived && !/^\[wc:assistant\](?:\s|$)/.test(String(q.text || ''))`).
   - Update the outer `chatSig` in `render()` (`viewer/pages/thread.js:2416`) to include all lead sessions' queues (`leads().map((s) => [s.name, s.queue])`) and `takingBack`, so queue changes on older ended leads or take-back state transitions always trigger `renderChat()`.
   - When `sendAsUser(text)` posts to `POST /threads/:id/messages`, store `{ text, seen, id: out && out.id || null, at: out && out.at || null }` in `pending`.
   - On every successful `fetchChat()` / poll (before pairing `pending` with `waiting`):
     - Reconcile `pendingRecoveries` (see §2.4 below) against `data.taken_back || []` and the current `waiting` list.
     - Drop any `!p.sent` entry from `pending` whose `p.id` matches an entry in `data.taken_back || []` (`tb.id && tb.id === p.id`). Do not use browser-vs-hub timestamp comparison.
   - When pairing `pending` with `waiting`, match by `id` first when both have `id`, falling back to `text` as today.
   - In `sendNow(at)` (`viewer/pages/thread.js`), match `pending` by `item.id` first (`p => !p.sent && item.id && p.id === item.id`), falling back to `p => !p.sent && p.text === item.text`.
3. **Queued bubble action buttons:**
   - Track in-flight take-back requests in `takingBack` keyed by `key = q.id || q.at`.
   - On each queued user bubble (`p.queued`):
     - If `canTakeBack && !p.queued.submit_id`, show a **Take back** button (`.take-back`).
     - If `canTakeBack && p.queued.submit_id`, show a muted note `<span class="tag">may already be sent</span>` instead of the Take back button.
     - Keep **Send now** shown only when `p.queued && p.queued.fromLiveLead && canSendNow` (since `sessions.sendNow` searches only the current live lead's queue).
     - Wrap any shown action buttons (**Send now**, **Take back**) in a `.bubble-actions` flex container (`display: flex; gap: 6px; flex-wrap: wrap; margin-top: 6px;`) so they sit side by side on desktop and wrap cleanly on phone screens.
     - While `takingBack[key]` is true, **Take back** shows `"Taking back…"` and both **Take back** and **Send now** on that bubble are disabled. While `sendingNow[at]` is true, both **Send now** and **Take back** on that bubble are disabled.
     - Include `Boolean(key && takingBack[key])`, `Boolean(p.queued && p.queued.submit_id)`, `Boolean(p.queued && p.queued.fromLiveLead)`, and `canTakeBack` in the `add(pkey, ...)` signature.
4. **Take-back click behavior, lost-response recovery, and inline composer notice:**
   - Add an inline `#take-back-note` element directly above `#composer` in `viewer/pages/thread.html` (styled in `thread.css` with a dismiss `×` button, `role="status"`). Manage it via `showTakeBackNote(msg)` — independent of `showError()`, so background `poll()` never clears it. Clear it automatically when the user types in `msgEl`, submits the composer, clicks Take back on another message, or clicks its dismiss button.
   - Maintain `restoredTakeBacks = new Set()` (keyed by `id || at`) so a message is never restored twice, and `pendingRecoveries = new Map()` (keyed by `key = q.id || q.at`, storing `{ id: q.id || null, at: q.at, text: q.text }`).
   - Define `restoreTakenBack(rawText, key)`:
     - If `key && restoredTakeBacks.has(key)` return; if `key` add it to `restoredTakeBacks`.
     - If `!special(thread())`, parse `rawText` with `splitAttached(rawText)` into `{ text, files }`; on special threads (which have no attachment bar), keep `{ text: rawText, files: [] }` without stripping `[attached: …]` lines.
     - Append to the current tab's composer text (`const baseDraft = msgEl.value`, matching how typing in `msgEl` already writes `wc-draft:thread:<id>`): if `baseDraft.trim()` is empty, set `nextDraft = text`; else if `text` is non-empty, set `nextDraft = baseDraft.replace(/\s+$/, '') + '\n\n' + text`; else keep `baseDraft`.
     - Set `msgEl.value = nextDraft`, call `sizeMsg()`, and `writeDraft(nextDraft)`.
     - If `!special(thread()) && files.length`, append each `path` as `{ uploaded: true, path, file, name }` (deduplicated by `path`) to `attachments`, save the restored uploaded items to `localStorage` (`wc-draft-files:thread:<id>`), and call `renderAttachments()`.
     - Focus `msgEl` if `!msgEl.disabled`.
   - Reconciling `pendingRecoveries` on every successful `fetchChat()` (using the freshly fetched `data` and its collected `waiting` entries):
     - For each `[key, rec]` in `pendingRecoveries`:
       - Match `tb` in `data.taken_back || []` by `rec.id ? tb.id === rec.id : tb.at === rec.at`.
       - If `tb` is found: delete `key` from `pendingRecoveries`, remove the matching unsent entry from `pending`, call `restoreTakenBack(rec.text, key)`, and call `showTakeBackNote('Taken back — text is back in the input box.')`.
       - Else if the entry is no longer in `waiting` (absent from both `waiting` and `taken_back`): delete `key` from `pendingRecoveries` and call `showTakeBackNote('That message was already sent to the lead.')`.
       - Else (still in `waiting`): keep `key` in `pendingRecoveries` so if a dropped POST finishes behind `withThread` on a later poll, it still restores the draft; if `!takingBack[key]`, show `'Still checking whether that message was taken back…'`.
   - In `takeBack(q)`:
     - Clear `showTakeBackNote('')`, delete any stale `pendingRecoveries.delete(key)`, set `takingBack[key] = true`, `sigs.chat = null`, `render()`.
     - Track `let errStatus = undefined, errMsg = '', succeeded = false;`.
     - Call `POST /threads/:id/take-back` with `{ ...(q.id ? { id: q.id } : {}), at: q.at }`.
     - If `out && out.taken_back`:
       - `succeeded = true`; remove matching unsent entry from `pending` (by `q.id` if present, else first `!p.sent && p.text === q.text`); call `restoreTakenBack(out.text || q.text, key)`.
     - Else (e.g., 200 with truncated/empty body swallowed as `{}`):
       - Register `pendingRecoveries.set(key, { id: q.id || null, at: q.at, text: q.text })`.
     - On error `e`:
       - Remember `errStatus = e.status`, `errMsg = e.message`.
       - If `errStatus === undefined` (network drop / lost response): register `pendingRecoveries.set(key, { id: q.id || null, at: q.at, text: q.text })`.
     - In `finally`:
       - `delete takingBack[key];`
       - `sigs.chat = null; const refreshed = await poll(true);` (using `force = true` so an in-flight poll never skips the post-action refresh).
       - If `!succeeded && !restoredTakeBacks.has(key)`:
         - If `errStatus === 404`: check `const matched = (data && data.taken_back || []).some(tb => q.id ? tb.id === q.id : tb.at === q.at);` and call `showTakeBackNote(matched ? 'That message was already taken back.' : 'That message was already sent to the lead.')`.
         - Else if `errStatus !== undefined`: call `showTakeBackNote('Could not take it back: ' + errMsg)`.
         - Else if `!refreshed`: keep the entry in `pendingRecoveries` so the next successful poll resolves it, and call `showTakeBackNote('Connection dropped while taking back — checking status…')`.
         - Else if `pendingRecoveries.has(key)` (still in `waiting` after refresh): call `showTakeBackNote('Still checking whether that message was taken back…')`.
       - Call `render()`.
5. **Coordinating composer submit with take-back and persisting restored attachment chips:**
   - In `composerEl` `submit` (`viewer/pages/thread.js:2580`), only clear `msgEl.value` when `msgEl.value === rawDraft` (so if the user took back a message while another message was uploading/sending, the restored text in `msgEl.value` is preserved).
   - Persist restored `{ uploaded: true, path, file, name }` entries in `localStorage` under `wc-draft-files:thread:<id>` (per-tab persistence matching `writeDraft`):
     - On thread load (when `!special(thread()) && !thread().archived`), load valid entries from that key into `attachments` and call `renderAttachments()`.
     - Update `wc-draft-files:thread:<id>` from the remaining `attachments.filter(a => a.uploaded)` whenever a restored chip is added, removed via `×`, or submitted (removing the key when empty).
   - In `renderAttachments()`: for an `uploaded` item, render `.attachment-chip` with `<img class="attachment-thumb">` loaded from `T + '/files/' + encodeURIComponent(item.file)` when `/^[0-9]+-[A-Za-z0-9._-]+$/.test(item.file) && /\.(png|jpe?g|gif|webp)$/i.test(item.file) && !thread().archived`, the filename label `item.name`, and the `×` remove button (`aria-label: 'Remove ' + item.name`).
   - In `composerEl` `submit`: for each item in `sending`, if `item.uploaded`, push `item.path` directly into `paths` without calling `POST /uploads`; otherwise upload the `File` as today.

### 3. Assistant & project-lead pop-up UI (`viewer/pages/assistant-popup.js`, `viewer/pages/assistant-popup.css`)

1. **HTTP status propagation in `post()` and forced refresh in `poll()`:**
   - Attach `err.status = res.status` to errors thrown by `post()` in `viewer/pages/assistant-popup.js`.
   - Support `poll(which, force = false)` using a per-conversation `c.pollInFlight` promise (matching `thread.js`'s `poll(true)`), returning `true` when the fetch succeeds and `false` otherwise, so post-action refreshes are never skipped by an already-running poll.
2. **Queued message rendering:**
   - In `draw(c)`, read sessions from `d.thread && d.thread.sessions` (NOT `d.sessions`).
   - Collect queued user entries across **all** lead sessions (live leads first, then ended leads in session order, matching `sessions.takeBack` and `thread.js`), filtering to `source === 'user'`.
   - Store `{ text, seen, id: out && out.id || null, at: out && out.at || null }` when pushing to `c.pending` on submit.
   - Filter `c.pending` against `d.taken_back || []` by `id` (`p.id && tb.id === p.id`) as well as `humanCounts`.
   - Pair `c.pending` with `waiting` (by `id` first, else `text`), and render unmatched `c.pending` as plain pending bubbles and each `waiting` entry as a `.wc-asst-human.wc-asst-pending` bubble with a `queued` tag (`.wc-asst-queued-tag`) and:
     - When `!d.thread.archived && !/^\[wc:assistant\](?:\s|$)/.test(String(q.text || '')) && !q.submit_id`: a **Take back** button (`.wc-asst-take-back`, disabled and labelled `"Taking back…"` while in flight).
     - When `!d.thread.archived && !/^\[wc:assistant\](?:\s|$)/.test(String(q.text || '')) && q.submit_id`: a muted `"may already be sent"` tag.
   - Include `c.takingBack` and `c.data.taken_back` in `render()`'s redraw signature `next` (`viewer/pages/assistant-popup.js:360`) so toggling in-flight state immediately disables the **Take back** button.
3. **Take-back click behavior, lost-response recovery, and inline notice:**
   - Track per conversation: `c.takingBack = {}` (keyed by `q.id || q.at`), `c.restoredTakeBacks = new Set()`, `c.pendingRecoveries = new Map()`, and `c.takeBackNote = ''`.
   - Render `c.takeBackNote` in an inline notice bar directly above the pop-up input form (`.wc-asst-take-back-note`, with a dismiss `×` button, independent of `poll()`'s `showError(c, '')`), cleared automatically when the user types in `input`, sends a message, clicks Take back again, or dismisses it.
   - Helper `restoreTakenBack(c, rawText, key)`: guarded by `c.restoredTakeBacks`, appends `rawText` to the current tab's draft (`const baseDraft = (c === cur ? input.value : c.draft)`), after `\n\n` if non-empty, updates `c.draft` and `setDraft(c, c.draft)`, and if `c === cur`, sets `input.value = c.draft` and focuses `input`.
   - Reconcile `c.pendingRecoveries` on every successful `poll(c)` against `c.data.taken_back || []` and `waiting` using the exact same rules and wording as `thread.js` (restoring `rec.text` and setting `'Taken back — text is back in the input box.'` on `taken_back` match; showing `'That message was already sent to the lead.'` when absent from both `waiting` and `taken_back`; keeping in `pendingRecoveries` while still in `waiting` and showing `'Still checking whether that message was taken back…'`).
   - Call `POST <threadApi(c)>/take-back` with `{ ...(q.id ? { id: q.id } : {}), at: q.at }`, handle `out && out.taken_back`, lost/truncated responses via `c.pendingRecoveries`, and post-`await poll(c, true)` inline notices (`'That message was already taken back.'` vs `'That message was already sent to the lead.'` vs `'Could not take it back: ' + errMsg`).
4. **Styling (`viewer/pages/assistant-popup.css`):**
   - Style `.wc-asst-pending`, `.wc-asst-queued-tag`, `.wc-asst-take-back`, and `.wc-asst-take-back-note` to match the pop-up's existing bubble and button styling.

### 4. User guide (`docs/guide/threads.md`, `docs/guide/README.md`)

- Add a `### Can I take back a queued message?` section to `docs/guide/threads.md` (right after `What does Send now do?`) explaining in plain words: tapping **Take back** on a queued message removes it from the queue and puts its text back into the input box — on the thread page, any attached files come back as removable chips, while in the assistant/project-lead pop-up any attached-file lines stay as text in the input box; if the message was already delivered, the app tells you. Include accurate `Source:` file:line references.
- Add the matching link in `docs/guide/README.md` under `## Threads`.

### 5. Non-goals

- No recalling or editing messages after delivery to the lead.
- No taking back card button presses (`source: 'card'`), assistant-forwarded messages (`[wc:assistant]`), system notices, or peer messages.
- No deleting already-uploaded files from disk when taken back (archive cleanup handles thread uploads as before).

### 6. Validation commands

Targeted checks covering every part of this Spec (plus `node test-support/pick-tests.js --base <base>` on the final implementation diff):

- `node --test viewer/test/app-hub.test.js`
- `node --test viewer/test/app-chat.test.js`
- `node --test viewer/test/app-compaction.test.js`
- `node --test viewer/test/app-handoff-restart.test.js`
- `node --test viewer/test/char-hub-dispatch.test.js`
- `node --test viewer/test/project-lead.test.js` (update the existing `/messages` response assertion at `:337` to verify `{ queued: true, id, at }` as well as adding project-lead take-back tests)
- `node --test machine/test/name-guard.test.js`
- `npm --prefix viewer run test:browser -- test/app-take-back.spec.js --project=chromium`
- `npm --prefix viewer run test:browser -- test/app-send-now.spec.js --project=chromium`

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| Hub crashes after machine accepts `/submit` and before hub saves `submit_id` to disk, leaving a delivered message looking cancellable on restart | Rare path (`realism.md`): requires hub process crash inside the sub-second window between machine acceptance and hub save, plus taking back that exact message after restart. | review-round-1 |
| Two pre-upgrade legacy queued messages without `id` sharing the exact same millisecond `at` timestamp | Rare path (`realism.md`): requires two pre-upgrade queued messages created in the same millisecond; all new messages get a unique UUID `id`. | review-round-1 |
| A hidden tab misses more than 50 take-backs on one thread, evicting the oldest `taken_back` record so a stale pending bubble persists until reload | Rare path (`realism.md`): requires over 50 take-backs on one thread while another tab stays open without polling. | review-round-1 |
| User reloads the page inside the sub-second window after the hub commits a take-back whose HTTP response was dropped and before the next poll arrives, losing the withdrawn draft | Rare path (`realism.md`): requires both a dropped HTTP response after hub commit and a manual page reload before the next 2-second poll arrives; keeping `thread.taken_back` text-free avoids storing withdrawn text on disk (confirmed by Collin in `D13`). | review-round-3 |
| Editing or restoring drafts and attachment chips simultaneously in two already-open browser tabs of the same thread can let one tab overwrite the other's `localStorage` draft | Matches existing app composer behavior (`viewer/pages/thread.js:51-53` and `assistant-popup.js` overwrite the shared draft key on every keystroke with no live cross-tab composer sync); confirmed by Collin in `D13`. | review-round-3 |
| Retrying Take back while a first dropped Take back POST is still queued behind `withThread` deletes `pendingRecoveries`, so if the first POST commits ahead of the retry the retry's 404 does not restore the draft | Rare path (`realism.md`): requires a dropped response whose first POST is still waiting behind `withThread` AND the user manually clicking Take back a second time before the first POST finishes so the first commits ahead of the retry. | review-round-4 |
| Taking back a brand-new message during the millisecond window after `hub.save(thread)` and before its own `POST /messages` returns can race with composer submit cleanup | Rare path (`realism.md`): requires a 2-second poll landing inside the sub-second window before `POST /messages` returns AND the user clicking Take back before `POST /messages` finishes (and when `deliver()` awaits the machine, `submit_id` is already set so Take back is refused). | review-round-4 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-03

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Take back would also show on `[wc:assistant]` messages queued as `source: 'user'` (`viewer/app/assistant-actions.js:122`) | upheld | Added shared `isTakeBackableUserEntry` rule excluding `/^\[wc:assistant\](?:\s|$)/` in hub and both UIs (Spec §1.2, §2.2, §3.2). |
| intent | minor | D9 keeps `submit_id` on pre-connect errors like `ECONNREFUSED` and hides button without explanation | upheld | Clear `submit_id` on `ECONNREFUSED` when `!hadSubmitId`, and show a muted `"may already be sent"` tag when `submit_id` is set (Spec §1.3, §2.3, §3.2). |
| intent | minor | Any 404 says "already sent to the lead", even when another tab already took it back | upheld | Propagate HTTP status in `post()`, check `data.taken_back` after `poll()`, and show `"That message was already taken back."` vs `"That message was already sent to the lead."` (Spec §2.1, §2.4, §3.3). |
| intent | minor | Clock-comparison fallback (`taken_back_at >= p.localAt`) compares browser vs hub clocks unnecessarily | upheld | Removed fallback; match `pending` against `taken_back` by `id` only (Spec §2.2, §3.2). |
| intent | minor | Aside messages `(from aside N on: "...")` not specified as kept vs stripped | upheld | Specified keeping aside text as sent so the user can edit or remove the suffix in the composer (Spec §1.2). |
| mechanics | blocking | Pop-up read `d.sessions` instead of `d.thread.sessions` (`viewer/app/chat.js:170,179`) | upheld | Fixed Spec §3.2 to read `d.thread && d.thread.sessions`. |
| mechanics | blocking | `source === 'user'` permitted cancelling `[wc:assistant]` messages (`viewer/app/assistant-actions.js:116`) | upheld | Added shared `isTakeBackableUserEntry` rule excluding `[wc:assistant]` (Spec §1.2, §2.2, §3.2). |
| mechanics | blocking | Compaction 409 clearing `submit_id` could erase uncertainty from an earlier failed attempt (`viewer/app/sessions.js:649`, `machine/service.js:1630`) | upheld | Check `hadSubmitId` before generating UUID; only clear `submit_id` when `!hadSubmitId` (Spec §1.3, D10). |
| mechanics | blocking | Browser commands ran from repo root without loading `viewer/playwright.config.js` | upheld | Fixed validation commands to `npm --prefix viewer run test:browser -- test/<spec> --project=chromium` (Spec §6). |
| mechanics | major | Rare path: hub crashes after machine accepts submit and before saving `submit_id` | accepted-risk | Recorded in Accepted Risks (`review-round-1`). |
| mechanics | major | Failed manual restart can leave queued messages on an older ended lead (`viewer/app/threads.js:334,341`) | upheld | Hub `takeBack` searches all lead sessions (live first, then ended); both UIs gather ended lead queues when no live lead exists (Spec §1.4, §2.2, §3.2). |
| mechanics | major | Lost HTTP response on `POST /take-back` drops pending bubble without restoring draft | upheld | Recover committed cancellation after `poll()` by matching `data.taken_back` and restoring draft once via `restoredTakeBacks` (Spec §2.4, §3.3). |
| mechanics | major | Composer submit clears `msgEl.value` unconditionally, erasing text restored mid-upload (`viewer/pages/thread.js:2580`) | upheld | Only clear `msgEl.value` when `msgEl.value === rawDraft` (Spec §2.5). |
| mechanics | major | Restoring text overwrites `localStorage` draft key without checking latest saved draft from another tab | upheld | Merge against `msgEl.value || readDraft()` (and pop-up `getDraft(c)`) before writing (Spec §2.4, §3.3). |
| mechanics | major | Restored attachment chips live only in memory and are lost on reload | upheld | Persist restored uploaded-file chips under `wc-draft-files:thread:<id>` in `localStorage` (Spec §2.5). |
| mechanics | minor | `post()` discards HTTP status and `poll()` clears the 404 notice immediately | upheld | Propagate `err.status` in `post()` and show the notice *after* `await poll()` (Spec §2.1, §2.4, §3.1, §3.3). |
| mechanics | minor | `Send now` matches `pending` by text instead of `id` when duplicate text exists | upheld | Match `pending` by `item.id` first in `sendNow()` (Spec §2.2). |
| mechanics | minor | Rare path: two legacy messages without `id` sharing exact millisecond `at` | accepted-risk | Recorded in Accepted Risks (`review-round-1`). |
| mechanics | minor | Rare path: hidden tab misses > 50 take-backs, evicting `taken_back` record | accepted-risk | Recorded in Accepted Risks (`review-round-1`). |
| mechanics | minor | New `/messages` response shape changes `viewer/app/API.md` and `viewer/test/project-lead.test.js:337` | upheld | Added `API.md` updates and `project-lead.test.js:337` assertion update to Spec §1.5 and §6. |

### Round 2 — 2026-12-03

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 1:**
- Excluded `[wc:assistant]` messages from take-back on hub and both UIs (`isTakeBackableUserEntry`); clarified aside `(from aside …)` text stays intact (Spec §1.2, §2.2, §3.2).
- Refined `submit_id` clearing in `deliver()` to only clear on 409 compacting or `ECONNREFUSED` when `!hadSubmitId`, and show a muted `"may already be sent"` tag when `submit_id` is set (Spec §1.3, §2.3, §3.2, D10).
- Fixed pop-up to read `d.thread.sessions` instead of `d.sessions` (Spec §3.2).
- Scanned all lead sessions (live first, then ended) in `takeBack` and both UIs so messages left on an older ended lead after a failed restart are still cancellable (Spec §1.4, §2.2, §3.2).
- Added `err.status` propagation in `post()`, lost-response draft recovery via `data.taken_back` + `restoredTakeBacks`, and post-`poll()` 404 wording distinguishing already-taken-back vs already-sent (Spec §2.1, §2.4, §3.1, §3.3).
- Removed browser-vs-hub clock comparison fallback in `pending` reconciliation; matched `Send now` pending entries by `id` first (Spec §2.2, §3.2).
- Preserved `msgEl.value` on composer submit when changed mid-upload, merged restored text against `msgEl.value || readDraft()`, and persisted restored uploaded-file chips under `wc-draft-files:thread:<id>` (Spec §2.4, §2.5, §3.3).
- Fixed targeted Playwright commands to use `npm --prefix viewer run test:browser -- test/<spec> --project=chromium` and added `API.md` + `project-lead.test.js:337` updates (Spec §1.5, §6).
- Recorded 3 rare-path findings in Accepted Risks (`review-round-1`).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | `thread.taken_back` stores and broadcasts withdrawn message `text` even though the clicking client already holds `q.text` | upheld | Dropped `text` from `thread.taken_back` (storing `{ id, at, taken_back_at }` only); lost-response recovery restores `rec.text` from client-side `pendingRecoveries` (Spec §1.4, §2.4, §3.3, D11). |
| intent | minor | Hub `takeBack` searches all lead sessions while both UIs only scan ended leads when no live lead exists | upheld | Both UIs now collect queued user entries from all lead sessions (live first, then ended) matching `sessions.takeBack` (Spec §2.2, §3.2). |
| intent | minor | Guide wording implied attached files come back as chips in the pop-up as well as the thread page | upheld | Clarified Spec §4 guide text to state that attached files return as removable chips on the thread page and text returns to the input box in the pop-up. |
| intent | minor | On special threads, `splitAttached` stripped `[attached: …]` lines without adding chips | upheld | Specified running `splitAttached` only when `!special(thread())`; special threads restore `rawText` directly (Spec §2.4). |
| mechanics | major | Lost-response recovery checked only one non-forced poll and `post()` swallowed truncated 200 bodies as `{}` | upheld | Added `pendingRecoveries` reconciled on every successful poll, forced post-action refresh (`poll(true)` in both UIs), and treated `!out.taken_back` as uncertain (Spec §2.2, §2.4, §3.1, §3.3, D11). |
| mechanics | major | `msgEl.value \|\| readDraft()` in a tab with a nonempty stale draft could overwrite newer text saved by another tab | upheld | Track `lastSyncedDraft` (and `storage` events) in both UIs and preserve newer saved drafts alongside local edits (Spec §2.4, §3.3, D11). |
| mechanics | major | Two open tabs taking back messages could overwrite each other's restored chips in `wc-draft-files:thread:<id>` | upheld | Merge additions, removals, and submits against current `localStorage` array by `path` (Spec §2.4, §2.5, D11). |
| mechanics | minor | Outer `chatSig` watched only `leadSession().queue`, missing queue changes on older ended leads | upheld | Updated `chatSig` to watch `leads().map(s => [s.name, s.queue])` and `takingBack` (Spec §2.2). |
| mechanics | minor | Take-back notice in top `#error` banner was wiped by the next 2s poll and could be scrolled off-screen | upheld | Added inline composer-adjacent take-back notice in both UIs, independent of `poll()`'s `showError('')` (Spec §2.4, §3.3, D11). |
| mechanics | minor | Validation commands omitted `node --test machine/test/name-guard.test.js` picked by `test-map.json` | upheld | Added `node --test machine/test/name-guard.test.js` to Spec §6. |

### Round 3 — 2026-12-03

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 2:**
- Dropped `text` from `thread.taken_back` (`{ id, at, taken_back_at }` only) and added client-side `pendingRecoveries` reconciled on every successful poll plus forced post-action `poll(true)` in both `thread.js` and `assistant-popup.js`, handling truncated 200 bodies (`!out.taken_back`) as well as network drops (Spec §1.4, §2.2, §2.4, §3.1, §3.3, D11).
- Tracked `lastSyncedDraft` (with `storage` sync) in both UIs so restoring a taken-back message never overwrites a newer draft saved in another tab, and merge-wrote `wc-draft-files:thread:<id>` against current `localStorage` on add/remove/submit (Spec §2.4, §2.5, §3.3).
- Collected queued user entries from all lead sessions (live first, then ended) in both UIs and updated `thread.js` `chatSig` to watch all lead queues and `takingBack` (Spec §2.2, §3.2).
- Replaced top `#error` take-back notices with an inline composer-adjacent notice in both UIs (`#take-back-note` / `.wc-asst-take-back-note`) independent of `poll()`'s `showError('')` (Spec §2.4, §3.3, §3.4).
- Skipped `splitAttached` on special threads, clarified guide text for thread page vs pop-up attachments, and added `node --test machine/test/name-guard.test.js` to Validation commands (Spec §2.4, §4, §6).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Three-way cross-tab draft merge (`lastSyncedDraft`, `storage` listener) is over-engineered and broken because composer already overwrites shared draft on every keystroke (`thread.js:51-53`) | upheld | Cut three-way cross-tab draft/chip merge; simplified restore to append to current tab's composer and persist per-tab matching existing `writeDraft` (Spec §2.4, §2.5, §3.3, D12). |
| intent | minor | Lost/truncated take-back response followed by delivery shows raw network error or no notice instead of "already sent" | upheld | Reconciling `pendingRecoveries` now shows `'That message was already sent to the lead.'` (or `'That message was already sent.'` in pop-up) when absent from both `waiting` and `taken_back` (Spec §2.4, §3.3). |
| intent | minor | `"Connection dropped while taking back — checking status…"` stays visible after a later poll settles the entry | upheld | Settlement now updates or clears the inline notice (clears on restore, shows already-sent on delivery, shows `'Could not take it back — still queued.'` if still waiting) (Spec §2.4, §3.3). |
| mechanics | major | `pendingRecoveries` could be deleted prematurely by an in-flight poll or a `/chat` read while `takeBack` waits behind `deliver()` under `withThread` | upheld | Removed `rec.settled` premature deletion; keep `pendingRecoveries` while the item remains in `waiting`, resolving only when it enters `taken_back` or leaves `waiting` (Spec §2.4, §3.3, D12). |
| mechanics | major | Reloading after hub commits a take-back whose HTTP response was dropped loses the withdrawn draft | accepted-risk | Rare path (`realism.md`): requires dropped response after hub commit AND page reload before next 2s poll. Recorded in Accepted Risks (`review-round-3`). |
| mechanics | major | Cross-tab draft protection only runs on restore; typing in another open tab still overwrites the shared draft key (`thread.js:28-53`) | accepted-risk | Matches existing per-tab composer behavior; cut cross-tab merge per Intent finding 1 and recorded concurrent multi-tab composer editing in Accepted Risks (`review-round-3`). |
| mechanics | major | Attachment chip merge protects `localStorage` but leaves another open tab's in-memory `attachments` stale | accepted-risk | Same as above: composer is per-tab in memory; simplified `wc-draft-files:thread:<id>` to per-tab persistence and recorded concurrent multi-tab editing in Accepted Risks (`review-round-3`). |
| mechanics | minor | Rendering all lead queues under global `canSendNow` puts **Send now** on older ended-lead rows (`sessions.js:690-695` only searches live lead) | upheld | Track `fromLiveLead` per queued entry and gate **Send now** to `p.queued.fromLiveLead && canSendNow` (Spec §2.2, §2.3). |
| mechanics | minor | Validation list omits `app-compaction.test.js` and `app-chat.test.js` selected by `pick-tests.js` | upheld | Added `node --test viewer/test/app-chat.test.js` and `node --test viewer/test/app-compaction.test.js` to Spec §6. |

### Round 4 — 2026-12-03

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 3:**
- Collin explicitly confirmed (`D13`, `card 0ce4da9a-9411-4129-b1c4-cead98460d40`) keeping lost-response recovery client-side (no withdrawn text stored on the hub) and keeping drafts and restored attachment chips per-tab to match the existing composer.
- Simplified cross-tab draft and attachment-chip restore back to single-tab composer behavior matching `thread.js:51-53` and `assistant-popup.js`, recording concurrent multi-tab composer editing and sub-second lost-response reload in Accepted Risks (Spec §2.4, §2.5, §3.3, D12, D13).
- Kept `pendingRecoveries` entries alive while the item remains in `waiting` (removing `rec.settled` premature deletion), and updated/cleared the inline take-back notice on every settlement outcome (Spec §2.4, §3.3).
- Gated **Send now** to `fromLiveLead` entries only, and added `viewer/test/app-chat.test.js` and `viewer/test/app-compaction.test.js` to Spec §6.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Saying `"Could not take it back — still queued."` while still in `pendingRecoveries` contradicts a later delayed restore or delivery | upheld | Changed waiting note to `'Still checking whether that message was taken back…'` and delayed restore note to `'Taken back — text is back in the input box.'` in both UIs (Spec §2.4, §3.3). |
| intent | minor | Spec §2.4 said "clear it or show …", leaving wording open vs §3.3 | upheld | Unified unambiguous wording in both Spec §2.4 and §3.3. |
| intent | minor | Guide text didn't mention that attached-file lines stay as text in the pop-up input box | upheld | Clarified Spec §4 guide text to state that attached-file lines stay as text in the pop-up input box. |
| intent | minor | Thread page said `'That message was already sent to the lead.'` while pop-up said `'That message was already sent.'` | upheld | Unified both UIs to `'That message was already sent to the lead.'` (Spec §2.4, §3.3). |
| mechanics | major | Retrying Take back while a first dropped POST is still queued behind `withThread` deletes `pendingRecoveries` | accepted-risk | Rare path (`realism.md`): requires dropped response still behind `withThread` plus manual retry before first POST finishes. Recorded in Accepted Risks (`review-round-4`). |
| mechanics | major | Taking back a brand-new message before its own `POST /messages` returns races with composer submit cleanup | accepted-risk | Rare path (`realism.md`): requires poll + user click inside millisecond window before `POST /messages` returns (and when `deliver()` awaits the machine, `submit_id` is already set). Recorded in Accepted Risks (`review-round-4`). |
| mechanics | minor | Pop-up `render()` signature `next` (`assistant-popup.js:360`) omits `c.takingBack` | upheld | Added `c.takingBack` and `c.data.taken_back` to `render()`'s redraw signature `next` (Spec §3.2). |
| mechanics | minor | Validation list omits `app-handoff-restart.test.js` and `char-hub-dispatch.test.js` selected by `pick-tests.js` | upheld | Added both test files and `node test-support/pick-tests.js` to Spec §6. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|---|---|---|---|---|---|
| T1 | Hub queue identity, delivery boundary, take-back endpoint, API docs, and unit tests | `viewer/app/{sessions,hub,routes,chat,project-lead}.js`, `viewer/app/API.md`, `viewer/test/{app-hub,app-chat,app-compaction,app-handoff-restart,char-hub-dispatch,project-lead}.test.js` | standard / gpt-6.1-terra | `wc-d8bc25122cde-worker-4` | `node --test viewer/test/{app-hub,app-chat,app-compaction,app-handoff-restart,char-hub-dispatch,project-lead}.test.js` & `machine/test/name-guard.test.js` | done |
| T2 | Thread page UI for taking back queued messages, attachment chips, and lost-response recovery | `viewer/pages/thread.{html,js,css}` | standard / gpt-6.1-terra | `wc-d8bc25122cde-worker-2` | `node --check viewer/pages/thread.js`, `test/app-send-now.spec.js` | done |
| T3 | Assistant and project-lead pop-up UI for taking back queued messages | `viewer/pages/assistant-popup.{js,css}` | standard / gpt-6.1-terra | `wc-d8bc25122cde-worker-3` | `node --check viewer/pages/assistant-popup.js`, `test/app-assistant-popup.spec.js` | done |
| T4 | End-to-end Playwright browser tests for take-back on thread page and pop-up (and update `app-send-now.spec.js` for the new `may already be sent` tag) | `viewer/test/app-take-back.spec.js`, `viewer/test/app-send-now.spec.js` | standard / gpt-6.1-terra | `wc-d8bc25122cde-worker-7` | `test/app-take-back.spec.js`, `test/app-send-now.spec.js` | done |
| T5 | User guide update and Source line remap | `docs/guide/threads.md`, `docs/guide/README.md` (and any shifted `docs/guide/*.md` Source lines) | standard / gpt-6.1-terra | `wc-d8bc25122cde-worker-6` | verify `Source:` file:line accuracy | done |

## Log

- 2026-12-03: `IDEA.md` confirmed (`mode: thorough`). `PLAN.md` created. Checked `session leads` and found active thread `93f730a52402` ("Take back a queued message", stage `no plan`). Messaged `wc-93f730a52402-lead` and posted overlap card.
- 2026-12-03: All Open Questions and Watch List settled. Re-checked `session leads` before `ready-for-review`: no new overlaps (`93f730a52402` still `no plan`). Wrote final Spec and set `status: ready-for-review`.
- 2026-12-03: Triaged Round 1 (17 upheld findings fixed, 3 rare-path findings accepted). Starting Round 2.
- 2026-12-03: Triaged Round 2 (10 upheld findings fixed). Starting Round 3.
- 2026-12-03: Triaged Round 3 (1 upheld major, 5 upheld minor, 3 accepted-risk — 8 counted findings resolved). Hit 3-round review budget without a clean round; posting `needs` card for Collin.
- 2026-12-03: Collin chose "Keep it simple (match the current input box)" (`D13`, `card 0ce4da9a-9411-4129-b1c4-cead98460d40`). Review budget reset; starting Round 4.
- 2026-12-03: Round 4 clean (6 minor findings fixed, 2 rare-path findings recorded in Accepted Risks). Added Spec Mermaid diagram, set `status: approved`, ran Ready check, and posted `approval` card.
- 2026-12-04 — Choice: T3, assistant-popup.js: when matching pending and queued entries, text fallback is used only when both entries do not have conflicting IDs.
- 2026-12-04 — T3 accepted (band: scout): assistant and project-lead pop-up take-back UI merged; 23/23 `app-assistant-popup.spec.js` passed with `TMPDIR` on `/` (worker hit `/tmp` ENOSPC).
- 2026-12-04 — Choice: T2, thread.css: used a sticky, composer-adjacent notice (`position: sticky; bottom: var(--composer-h, 0px)`) with an explicit `×` dismiss button for `#take-back-note`.
- 2026-12-04 — T2 accepted (band: scout): thread page take-back UI merged; `node --check` passed and 5/6 `app-send-now.spec.js` passed (the 1 expected failure is line 34 asserting only `['queued']` before the new `may already be sent` tag on `submit_id`, deferred to T4 which owns `app-send-now.spec.js`).
- 2026-12-04 — Choice: T1, sessions.js: explicitly partitioned reversed lead sessions into live then ended to enforce priority even when an ended session appears later.
- 2026-12-04 — Choice: T1, project-lead.test.js: used a second message to exercise a live lead queue because the first is delivered during startup.
- 2026-12-04 — T1 accepted (band: scout): hub take-back endpoint, delivery boundary, API docs, and unit tests merged; 61/61 `project-lead.test.js`, 72/72 `app-chat`/`app-compaction`/`app-handoff-restart`/`char-hub-dispatch`/`name-guard`, and 4/4 targeted `app-hub.test.js` take-back tests passed with `TMPDIR` on `/` (full `app-hub.test.js` had 3 unrelated `/tmp` ENOSPC fixture failures due to host `/tmp` being 100% full).
- 2026-12-04 — Choice: T5, docs/guide/threads.md: matched the replaced Send now source line to `viewer/pages/thread.js:1344` by inspection because SequenceMatcher could not map changed text.
- 2026-12-04 — T5 accepted (band: scout): user guide updated (`docs/guide/threads.md`, `docs/guide/README.md`) and all shifted `Source:` references remapped across `docs/guide/*.md` and verified.
- 2026-12-04 — Choice: T4, app-take-back.spec.js: used truncated successful response `{}` to exercise committed recovery and a network abort to exercise delivery recovery; seeded synthetic uploaded paths to verify chip reuse without upload setup; split additional pop-up cases into separate tests; simulated 404 races with a stateful route.
- 2026-12-04 — T4 accepted (band: bigger-scout): Playwright tests merged (12/12 `app-take-back.spec.js`, 6/6 `app-send-now.spec.js` passed); removed hardcoded scratch screenshot write from committed test caught by bigger-scout.
