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

## Spec

### 1. Hub queue identity, delivery boundary, and take-back endpoint

Files: `viewer/app/sessions.js`, `viewer/app/hub.js`, `viewer/app/routes.js`, `viewer/app/chat.js`, `viewer/app/project-lead.js`, `viewer/app/API.md`.

1. **Queue entry `id`:**
   - In `enqueue()` (`viewer/app/sessions.js`), assign `id: crypto.randomUUID()` on every newly created queue entry: `{ id, text, source, at, ... }`.
   - `enqueue()` returns `{ session: target, message }` or exposes `message` so `POST /threads/:id/messages` (and `project-lead.js` `message()`) can return `{ queued: true, id: message.id, at: message.at }` (keeping `start_error` on project-lead failures). Existing callers of `enqueue()` that ignore the return value or expect `target` must not break: keep `enqueue()` returning `target` and attach/read the created entry (or pass an optional callback/out-object, or read the pushed entry from `target.queue` before `deliver()`). Specifically, because `deliver()` may shift the entry synchronously inside `enqueue()`, capture `const created = message` and return `target` from `enqueue()` as before while adding a small helper or returning `id`/`at` from `routes.js` / `project-lead.js` via `enqueue(..., { onEnqueued })` (or storing `last_enqueued` / `out` parameter).
2. **Compacting `submit_id` cleanup:**
   - In `deliver()` (`viewer/app/sessions.js`), inside the `error.status === 409 && error.message?.includes('session is compacting')` branch, delete `next.submit_id` before saving `thread`.
   - On any other submit failure, keep `next.submit_id` intact so uncertain deliveries remain marked.
3. **`sessions.takeBack(hub, thread, { id, at })`:**
   - Refuse with `appError(409, 'thread is archived')` if `thread.archived`.
   - Pick the target lead session: the latest live lead (`[...thread.sessions].reverse().find(s => s.role === 'lead' && s.live)`), falling back to the latest ended lead (`[...thread.sessions].reverse().find(s => s.role === 'lead')`) so messages queued on a failed-to-start project lead or a stopped lead can still be taken back.
   - Validate inputs: `msgId = typeof id === 'string' && id.trim() ? id.trim() : ''`; `msgAt = typeof at === 'string' && at.trim() ? at.trim() : ''`. If neither is non-empty, throw `appError(400, 'missing message id or timestamp')`.
   - If no lead session exists, throw `appError(404, 'message is no longer queued')`.
   - Find the first index in `lead.queue || []` where `item.source === 'user' && (msgId ? item.id === msgId : item.at === msgAt)`.
   - If not found, throw `appError(404, 'message is no longer queued')`.
   - If `lead.queue[index].submit_id` is set, throw `appError(409, 'this message may already have been sent to the lead')`.
   - Remove the entry: `const [removed] = lead.queue.splice(index, 1)`.
   - Sync `thread.queues ||= {}; thread.queues[lead.name] = lead.queue;`.
   - Record the take-back for cross-tab reconciliation:
     `thread.taken_back = [...(thread.taken_back || []), { id: removed.id || null, at: removed.at, text: removed.text, taken_back_at: new Date().toISOString() }].slice(-50)`.
   - Save `thread` (`await hub.save(thread)`) and return `{ taken_back: true, text: removed.text }`.
   - Do not modify `thread.user_at` or `thread.sent`.
4. **Hub wrapper & HTTP route:**
   - In `viewer/app/hub.js`, add `takeBack(id, body)` running inside `this.withThread(id, async () => { const thread = await this.thread(id); handoff.refuseFrozen(this, thread); return sessions.takeBack(this, thread, body || {}); })`.
   - In `viewer/app/routes.js`, add `POST /threads/:id/take-back` calling `await hub.takeBack(id, body)` and responding `200` with `{ taken_back: true, text }`.
   - In `viewer/app/chat.js`, include `taken_back: thread.taken_back || []` in the chat payload returned to the browser.
   - Document `POST /threads/:id/take-back` in `viewer/app/API.md`.

### 2. Thread page UI (`viewer/pages/thread.js`, `viewer/pages/thread.css`)

1. **Pending & cross-tab reconciliation:**
   - When `sendAsUser(text)` posts to `POST /threads/:id/messages`, store `{ text, seen, id: out && out.id || null, at: out && out.at || null, localAt: new Date().toISOString() }` in `pending`.
   - On every poll (before pairing `pending` with `waiting`), drop any `!p.sent` entry from `pending` that matches an entry in `data.taken_back || []` (match by `p.id && tb.id === p.id`, or when `p.id` is absent, by `tb.text === p.text && tb.taken_back_at >= p.localAt`). Also drop matching `pending` entries when the transcript `humanCount` increases as today.
   - When pairing `pending` with `waiting`, match by `id` first when both have `id`, falling back to `text` as today.
2. **Queued bubble action buttons:**
   - Track in-flight take-back requests in `takingBack` keyed by `key = q.id || q.at`.
   - On each queued user bubble (`p.queued`), show **Take back** when `!thread().archived && !p.queued.submit_id`. Show it regardless of lead readiness, busy state, or holds.
   - Keep **Send now** shown when `p.queued && canSendNow` (unchanged).
   - Wrap the action buttons in a `.bubble-actions` flex container (`display: flex; gap: 6px; flex-wrap: wrap; margin-top: 6px;`) inside the queued bubble so **Send now** and **Take back** sit cleanly side by side on desktop and wrap cleanly on narrow phone screens.
   - While `takingBack[key]` is true, **Take back** shows `"Taking back…"` and both **Take back** and **Send now** on that bubble are disabled. While `sendingNow[at]` is true, both **Send now** and **Take back** on that bubble are disabled.
   - Include `Boolean(key && takingBack[key])` and `Boolean(p.queued && p.queued.submit_id)` in the `add(pkey, ...)` signature so button state updates reliably on re-render.
3. **Take-back click behavior (`takeBack(q)`):**
   - Set `takingBack[key] = true`, invalidate `sigs.chat = null`, `render()`.
   - Call `POST /threads/:id/take-back` with `{ ...(q.id ? { id: q.id } : {}), at: q.at }`.
   - On success (`out && out.taken_back`):
     - Remove the matching unsent entry from `pending` (by `id` if present, else first `!p.sent && p.text === q.text`).
     - Parse `out.text` with `splitAttached(out.text)` into `{ text, files }`.
     - Restore text to `msgEl.value`:
       - If `msgEl.value.trim()` is empty: `msgEl.value = text`.
       - Else if `text` is non-empty: `msgEl.value = msgEl.value.replace(/\s+$/, '') + '\n\n' + text`.
       - Call `sizeMsg()` and `writeDraft(msgEl.value)`.
     - Restore attachments (when `!special(thread())` and `files.length`):
       - For each `path` in `files`, derive `file = path.split('/').pop()` and `name = file.replace(/^[0-9]+-/, '')`, and push `{ uploaded: true, path, file, name }` to `attachments` (avoiding duplicate exact `path` if already in `attachments`). Call `renderAttachments()`.
     - Clear error (`showError('')`) and focus `msgEl` if `!msgEl.disabled`.
   - On error:
     - If HTTP 404 (`message is no longer queued`), show `showError('That message was already sent to the lead.')`.
     - Otherwise show `showError('Could not take it back: ' + e.message)`.
   - In `finally`: `delete takingBack[key]; sigs.chat = null; await poll(); render();`.
4. **Pre-uploaded attachment chips in the composer:**
   - `attachments` supports both `File` objects and `{ uploaded: true, path, file, name }` items.
   - In `renderAttachments()`: for an `uploaded` item, render the same `.attachment-chip` with a thumbnail `<img class="attachment-thumb">` loaded from `T + '/files/' + encodeURIComponent(item.file)` when `/^[0-9]+-[A-Za-z0-9._-]+$/.test(item.file) && /\.(png|jpe?g|gif|webp)$/i.test(item.file) && !thread().archived`, the filename label `item.name`, and the `×` remove button (`aria-label: 'Remove ' + item.name`).
   - In `composerEl` `submit`: for each item in `sending`, if `item.uploaded`, push `item.path` straight into `paths` without calling `POST /uploads`; otherwise upload the `File` as today.

### 3. Assistant & project-lead pop-up UI (`viewer/pages/assistant-popup.js`, `viewer/pages/assistant-popup.css`)

1. **Queued message rendering:**
   - In `draw(c)`, find the latest lead session: `const leads = (d.sessions || []).filter(s => s.role === 'lead'); const lead = leads.find(s => s.live) || leads[leads.length - 1] || null;`.
   - Store `{ text, seen, id: out && out.id || null, at: out && out.at || null, localAt: new Date().toISOString() }` when pushing to `c.pending` on submit.
   - Filter `c.pending` against `d.taken_back || []` (same rule as `thread.js`) as well as `humanCounts`.
   - Read `waiting = ((lead && lead.queue) || []).filter(q => q.source === 'user')`.
   - Pair `c.pending` against `waiting` (matching by `id` first, else `text`), and render unmatched `c.pending` as plain pending bubbles and each `waiting` entry as a `.wc-asst-human.wc-asst-pending` bubble with a `queued` tag and, when `!d.thread.archived && !q.submit_id`, a **Take back** button (`.wc-asst-take-back`, disabled and labelled `"Taking back…"` while in flight).
2. **Take-back click behavior:**
   - Track in-flight state per conversation (`c.takingBack = {}`, keyed by `q.id || q.at`).
   - Call `POST <threadApi(c)>/take-back` with `{ ...(q.id ? { id: q.id } : {}), at: q.at }`.
   - On success:
     - Remove the matching entry from `c.pending`.
     - Restore `out.text` into `c.draft` (if `c.draft.trim()` is empty, set `out.text`; else if `out.text` is non-empty, append after `\n\n`), call `setDraft(c, c.draft)`, and if `c === cur`, update `input.value = c.draft` and focus `input`.
     - Clear error (`showError(c, '')`).
   - On error: show `showError(c, e.status === 404 ? 'That message was already sent.' : 'Could not take it back: ' + e.message)`.
   - In `finally`: `delete c.takingBack[key]; sig = ''; await poll(c); if (!gone) render();`.
3. **Styling (`viewer/pages/assistant-popup.css`):**
   - Style `.wc-asst-pending`, `.wc-asst-queued-tag`, and `.wc-asst-take-back` to match the pop-up's existing bubble and button design.

### 4. User guide (`docs/guide/threads.md`, `docs/guide/README.md`)

- Add a `### Can I take back a queued message?` section to `docs/guide/threads.md` (right after `What does Send now do?`) explaining in plain words: tapping **Take back** on a queued message in a thread or the assistant/project-lead pop-up removes it from the queue and puts its text (and any attached files) back into the input box; if it was already delivered, the app tells you. Include accurate `Source:` file:line references.
- Add the matching link in `docs/guide/README.md` under `## Threads`.

### 5. Non-goals

- No recalling or editing messages after delivery to the lead.
- No taking back card button presses (`source: 'card'`), system notices, or peer messages.
- No deleting already-uploaded files from disk when taken back (archive cleanup handles thread uploads as before).

### 6. Validation commands

Targeted checks covering every part of this Spec:

- `node --test viewer/test/app-hub.test.js`
- `node --test viewer/test/project-lead.test.js`
- `npx --prefix viewer playwright test viewer/test/app-take-back.spec.js --project=chromium`
- `npx --prefix viewer playwright test viewer/test/app-send-now.spec.js --project=chromium`

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- 2026-12-03: `IDEA.md` confirmed (`mode: thorough`). `PLAN.md` created. Checked `session leads` and found active thread `93f730a52402` ("Take back a queued message", stage `no plan`). Messaged `wc-93f730a52402-lead` and posted overlap card.
- 2026-12-03: All Open Questions and Watch List settled. Re-checked `session leads` before `ready-for-review`: no new overlaps (`93f730a52402` still `no plan`). Wrote final Spec and set `status: ready-for-review`.
