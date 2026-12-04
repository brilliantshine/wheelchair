---
slug: take-back-queued-message
status: ready-for-review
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

## Spec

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
   - Record the take-back for cross-tab reconciliation and lost-response recovery:
     `thread.taken_back = [...(thread.taken_back || []), { id: removed.id || null, at: removed.at, text: removed.text, taken_back_at: new Date().toISOString() }].slice(-50)`.
   - Save `thread` (`await hub.save(thread)`) and return `{ taken_back: true, text: removed.text }`.
   - Do not modify `thread.user_at` or `thread.sent`.
5. **Hub wrapper, HTTP route, and API contract:**
   - In `viewer/app/hub.js`, add `takeBack(id, body)` running inside `this.withThread(id, async () => { const thread = await this.thread(id); handoff.refuseFrozen(this, thread); return sessions.takeBack(this, thread, body || {}); })`.
   - In `viewer/app/routes.js`, add `POST /threads/:id/take-back` calling `await hub.takeBack(id, body)` and responding `200` with `{ taken_back: true, text }`.
   - In `viewer/app/chat.js`, include `taken_back: thread.taken_back || []` in the chat payload returned to the browser.
   - Update `viewer/app/API.md`: document `taken_back` on `GET /threads/:id/chat`, `{ queued: true, id, at }` on `POST /threads/:id/messages`, and add `POST /threads/:id/take-back`.

### 2. Thread page UI (`viewer/pages/thread.js`, `viewer/pages/thread.css`)

1. **HTTP status propagation in `post()`:**
   - In `post(path, body)` (`viewer/pages/thread.js`), attach `err.status = res.status` to the thrown `Error` so callers can distinguish 404, 409, and transport/network errors (`err.status === undefined`).
2. **Queued lead entries, pending, and cross-tab reconciliation:**
   - Collect queued user entries across lead sessions: if a live lead exists, read its queue; otherwise collect entries from all ended lead sessions' queues in session order (matching `chat.js` and `takeBack`). Filter to `source === 'user'` (keeping `[wc:assistant]` bubbles visible as queued bubbles as today, but marking `canTakeBack = !thread().archived && !/^\[wc:assistant\](?:\s|$)/.test(String(q.text || ''))`).
   - When `sendAsUser(text)` posts to `POST /threads/:id/messages`, store `{ text, seen, id: out && out.id || null, at: out && out.at || null }` in `pending`.
   - On every poll (before pairing `pending` with `waiting`), drop any `!p.sent` entry from `pending` whose `p.id` matches an entry in `data.taken_back || []` (`tb.id && tb.id === p.id`). Do not use browser-vs-hub timestamp comparison.
   - When pairing `pending` with `waiting`, match by `id` first when both have `id`, falling back to `text` as today.
   - In `sendNow(at)` (`viewer/pages/thread.js`), match `pending` by `item.id` first (`p => !p.sent && item.id && p.id === item.id`), falling back to `p => !p.sent && p.text === item.text`.
3. **Queued bubble action buttons:**
   - Track in-flight take-back requests in `takingBack` keyed by `key = q.id || q.at`.
   - On each queued user bubble (`p.queued`):
     - If `canTakeBack && !p.queued.submit_id`, show a **Take back** button (`.take-back`).
     - If `canTakeBack && p.queued.submit_id`, show a muted note `<span class="tag">may already be sent</span>` instead of the Take back button.
     - Keep **Send now** shown when `p.queued && canSendNow` (unchanged).
     - Wrap any shown action buttons (**Send now**, **Take back**) in a `.bubble-actions` flex container (`display: flex; gap: 6px; flex-wrap: wrap; margin-top: 6px;`) so they sit side by side on desktop and wrap cleanly on phone screens.
     - While `takingBack[key]` is true, **Take back** shows `"Taking back…"` and both **Take back** and **Send now** on that bubble are disabled. While `sendingNow[at]` is true, both **Send now** and **Take back** on that bubble are disabled.
     - Include `Boolean(key && takingBack[key])`, `Boolean(p.queued && p.queued.submit_id)`, and `canTakeBack` in the `add(pkey, ...)` signature.
4. **Take-back click behavior, lost-response recovery, and notice persistence:**
   - Maintain a local `restoredTakeBacks = new Set()` (keyed by `id || at`) so a restored message is never restored twice.
   - Define `restoreTakenBack(rawText, key)`:
     - If `key && restoredTakeBacks.has(key)` return; if `key` add it to `restoredTakeBacks`.
     - Parse `rawText` with `splitAttached(rawText)` into `{ text, files }`.
     - Read the current draft from `msgEl.value || readDraft()` (so a draft saved in another tab is preserved if this tab's input was empty).
     - If current draft `.trim()` is empty: set `nextDraft = text`. Else if `text` is non-empty: set `nextDraft = currentDraft.replace(/\s+$/, '') + '\n\n' + text`. Else keep `currentDraft`.
     - Set `msgEl.value = nextDraft`, call `sizeMsg()`, and `writeDraft(nextDraft)`.
     - If `!special(thread()) && files.length`, append each `path` as `{ uploaded: true, path, file, name }` (deduplicated by `path`) to `attachments`, persist restored attachment items to `localStorage` (`wc-draft-files:thread:<id>`), and call `renderAttachments()`.
     - Focus `msgEl` if `!msgEl.disabled`.
   - In `takeBack(q)`:
     - Set `takingBack[key] = true`, `sigs.chat = null`, `render()`.
     - Track `let notice = '';`.
     - Call `POST /threads/:id/take-back` with `{ ...(q.id ? { id: q.id } : {}), at: q.at }`.
     - On success (`out && out.taken_back`):
       - Remove the matching unsent entry from `pending` (by `q.id` if present, else first `!p.sent && p.text === q.text`).
       - Call `restoreTakenBack(out.text, key)`.
     - On error `e`:
       - Remember `errStatus = e.status`, `errMsg = e.message`.
       - Do not set the final notice until after `poll()` below.
     - In `finally`:
       - `delete takingBack[key]; sigs.chat = null; await poll();`
       - After `poll()`, check `const matched = (data && data.taken_back || []).find(tb => q.id ? tb.id === q.id : tb.at === q.at && tb.text === q.text);`:
         - If the POST failed with no HTTP status (lost response / network drop) AND `matched` is present: remove matching `pending` entry, call `restoreTakenBack(matched.text, key)`, and clear error (`showError('')`).
         - Else if `errStatus === 404`: set `notice = matched ? 'That message was already taken back.' : 'That message was already sent to the lead.'` and call `showError(notice)` *after* `poll()` so `poll()` does not clear it.
         - Else if an error occurred: call `showError('Could not take it back: ' + errMsg)` *after* `poll()`.
       - Call `render()`.
5. **Coordinating composer submit with take-back and persisting restored attachment chips:**
   - In `composerEl` `submit` (`viewer/pages/thread.js:2580`), only clear `msgEl.value` when `msgEl.value === rawDraft` (so if the user took back a message while another message was uploading/sending, the restored text in `msgEl.value` is preserved).
   - Persist restored `{ uploaded: true, path, file, name }` entries in `localStorage` under `wc-draft-files:thread:<id>`:
     - On thread load (when `!special(thread()) && !thread().archived`), load valid entries from that key into `attachments` and call `renderAttachments()`.
     - Update that key whenever a restored chip is added, removed via `×`, or submitted (removing submitted entries and clearing the key when none remain).
   - In `renderAttachments()`: for an `uploaded` item, render `.attachment-chip` with `<img class="attachment-thumb">` loaded from `T + '/files/' + encodeURIComponent(item.file)` when `/^[0-9]+-[A-Za-z0-9._-]+$/.test(item.file) && /\.(png|jpe?g|gif|webp)$/i.test(item.file) && !thread().archived`, the filename label `item.name`, and the `×` remove button (`aria-label: 'Remove ' + item.name`).
   - In `composerEl` `submit`: for each item in `sending`, if `item.uploaded`, push `item.path` directly into `paths` without calling `POST /uploads`; otherwise upload the `File` as today.

### 3. Assistant & project-lead pop-up UI (`viewer/pages/assistant-popup.js`, `viewer/pages/assistant-popup.css`)

1. **HTTP status propagation in `post()`:**
   - Attach `err.status = res.status` to errors thrown by `post()` in `viewer/pages/assistant-popup.js`.
2. **Queued message rendering:**
   - In `draw(c)`, read sessions from `d.thread && d.thread.sessions` (NOT `d.sessions`).
   - Collect queued user entries across lead sessions the same way as `thread.js` (live lead if any, else all ended lead sessions in order), filtering to `source === 'user'`.
   - Store `{ text, seen, id: out && out.id || null, at: out && out.at || null }` when pushing to `c.pending` on submit.
   - Filter `c.pending` against `d.taken_back || []` by `id` (`p.id && tb.id === p.id`) as well as `humanCounts`.
   - Pair `c.pending` with `waiting` (by `id` first, else `text`), and render unmatched `c.pending` as plain pending bubbles and each `waiting` entry as a `.wc-asst-human.wc-asst-pending` bubble with a `queued` tag (`.wc-asst-queued-tag`) and:
     - When `!d.thread.archived && !/^\[wc:assistant\](?:\s|$)/.test(String(q.text || '')) && !q.submit_id`: a **Take back** button (`.wc-asst-take-back`, disabled and labelled `"Taking back…"` while in flight).
     - When `!d.thread.archived && !/^\[wc:assistant\](?:\s|$)/.test(String(q.text || '')) && q.submit_id`: a muted `"may already be sent"` tag.
3. **Take-back click behavior:**
   - Track in-flight state per conversation (`c.takingBack = {}`, keyed by `q.id || q.at`) and `c.restoredTakeBacks = new Set()`.
   - Helper `restoreTakenBack(c, rawText, key)`: guarded by `c.restoredTakeBacks`, merges `rawText` into the current draft (`(c === cur ? input.value : c.draft) || getDraft(c)`), appending after `\n\n` if non-empty, updates `c.draft` and `setDraft(c, c.draft)`, and if `c === cur`, sets `input.value = c.draft` and focuses `input`.
   - Call `POST <threadApi(c)>/take-back` with `{ ...(q.id ? { id: q.id } : {}), at: q.at }`.
   - Apply the same lost-response recovery and post-`poll(c)` 404/error notice logic as `thread.js` (`'That message was already taken back.'` vs `'That message was already sent.'` vs `'Could not take it back: ' + errMsg`), setting `showError(c, ...)` *after* `await poll(c)` so the refresh does not wipe the notice.
4. **Styling (`viewer/pages/assistant-popup.css`):**
   - Style `.wc-asst-pending`, `.wc-asst-queued-tag`, and `.wc-asst-take-back` to match the pop-up's existing bubble and button styling.

### 4. User guide (`docs/guide/threads.md`, `docs/guide/README.md`)

- Add a `### Can I take back a queued message?` section to `docs/guide/threads.md` (right after `What does Send now do?`) explaining in plain words: tapping **Take back** on a queued message in a thread or the assistant/project-lead pop-up removes it from the queue and puts its text (and any attached files) back into the input box; if it was already delivered, the app tells you. Include accurate `Source:` file:line references.
- Add the matching link in `docs/guide/README.md` under `## Threads`.

### 5. Non-goals

- No recalling or editing messages after delivery to the lead.
- No taking back card button presses (`source: 'card'`), assistant-forwarded messages (`[wc:assistant]`), system notices, or peer messages.
- No deleting already-uploaded files from disk when taken back (archive cleanup handles thread uploads as before).

### 6. Validation commands

Targeted checks covering every part of this Spec:

- `node --test viewer/test/app-hub.test.js`
- `node --test viewer/test/project-lead.test.js` (update the existing `/messages` response assertion at `:337` to verify `{ queued: true, id, at }` as well as adding project-lead take-back tests)
- `npm --prefix viewer run test:browser -- test/app-take-back.spec.js --project=chromium`
- `npm --prefix viewer run test:browser -- test/app-send-now.spec.js --project=chromium`

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| Hub crashes after machine accepts `/submit` and before hub saves `submit_id` to disk, leaving a delivered message looking cancellable on restart | Rare path (`realism.md`): requires hub process crash inside the sub-second window between machine acceptance and hub save, plus taking back that exact message after restart. | review-round-1 |
| Two pre-upgrade legacy queued messages without `id` sharing the exact same millisecond `at` timestamp | Rare path (`realism.md`): requires two pre-upgrade queued messages created in the same millisecond; all new messages get a unique UUID `id`. | review-round-1 |
| A hidden tab misses more than 50 take-backs on one thread, evicting the oldest `taken_back` record so a stale pending bubble persists until reload | Rare path (`realism.md`): requires over 50 take-backs on one thread while another tab stays open without polling. | review-round-1 |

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

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- 2026-12-03: `IDEA.md` confirmed (`mode: thorough`). `PLAN.md` created. Checked `session leads` and found active thread `93f730a52402` ("Take back a queued message", stage `no plan`). Messaged `wc-93f730a52402-lead` and posted overlap card.
- 2026-12-03: All Open Questions and Watch List settled. Re-checked `session leads` before `ready-for-review`: no new overlaps (`93f730a52402` still `no plan`). Wrote final Spec and set `status: ready-for-review`.
- 2026-12-03: Triaged Round 1 (17 upheld findings fixed, 3 rare-path findings accepted). Starting Round 2.
