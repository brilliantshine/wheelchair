---
slug: edit-thread-stub
status: done
created: 2026-12-02
---

# Edit a thread stub

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

None.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Only unopened, non-archived, non-frozen, non-package-member stubs can be edited (`stub && !sessions.length && !archived && !package_of`, not handed off). | Package member stubs are owned by the package coordinator's roadmap; editing them directly would drift from the roadmap. Started, archived, or handed-off threads are no longer editable stubs. | defaulted |
| 2 | Editing a stub does not retroactively rewrite historical `stub` cards in a parent thread's chat log. | The parent thread's card is a historical record of what it emitted; the stub thread itself (header, Threads list, Project board, peer discovery, and lead start context) reflects the edits. | defaulted |
| 3 | Verification level remains controlled by its existing header selector (`PUT /threads/:id/verification`) rather than being duplicated in the stub edit form. | Avoids two competing controls for the same field. | defaulted |
| 4 | Unopened stubs allow editing only their title and description text; existing attached files stay untouched. | Chosen by user. Existing uploaded attachments are preserved automatically rather than exposed for accidental deletion. | user |
| 5 | The Edit button lives only on the stub page inside `#stub-open`, next to Open and start. | Chosen by user. Keeps Threads list and Project board uncluttered and avoids touching `project-board.js`. | user |
| 6 | Agreed mockups: `docs/plans/edit-thread-stub/artifacts/mockup-desktop-view.html` (1280×800), `docs/plans/edit-thread-stub/artifacts/mockup-desktop-edit.html` (1280×800), and `docs/plans/edit-thread-stub/artifacts/mockup-phone-edit.html` (390×844). | Approved by user. | user |
| 7 | Track uploaded stub attachment paths explicitly in `thread.stub_attachments` (populated by `POST /threads/:id/stub-attachments`, with a one-time fallback for legacy stubs on first edit) and expose server-computed `stub_text` and `stub_attachments` on `GET /threads/:id/chat`. | Single source of truth between server and browser; prevents literal `[attached: ...]` text typed by the user from being misclassified as uploaded files. | review-round-1 |
| 8 | Require optimistic concurrency checks (`expected_title`, `expected_context`) on `PUT /threads/:id/stub` when supplied by the UI, returning `409 { conflict: true, ... }` on mismatch; keep unsaved drafts recoverable if a stub changes or becomes uneditable while the form is open. | Prevents silent overwrites of concurrent `adds_to` appends or edits from another tab, and prevents losing typed edits when a stub starts, archives, or freezes mid-edit. | review-round-1 |
| 9 | Cap changed stub titles at 80 characters (matching `title` cards in `viewer/app/cards.js:241`, rejected with `400` if longer rather than silently truncated); preserve an unchanged existing title verbatim even if a parent-created stub exceeded 80 characters. | Avoids silently shortening existing parent-stub titles on text-only edits and avoids `truncateTitle`'s 81-character ellipsis edge case. | review-round-1 |
| 10 | Keep conflict and uneditable-draft recovery inline inside `#stub-open` (no `#stub-recovery` section in `thread.html`, no `Copy` button, no extra conflict action buttons): on `409` conflict, show the latest saved text above the form (explicitly calling out another thread's `adds_to` addition when present), advance `stubBase` to the latest server state, and relabel Save to `Save and overwrite`; when a stub becomes uneditable mid-edit with a dirty draft, keep `#stub-open` visible read-only with the reason and a `Dismiss` button. | Supersedes the separate `#stub-recovery` card and two-button conflict box from Round 1; stays closer to the approved mockups while still preventing silent data loss. | review-round-2 |

## Spec

### Flow

```mermaid
flowchart TD
  A["Open stub page"] --> B{"Unopened, non-package, active stub?"}
  B -- no --> C["Show stub view without Edit"]
  B -- yes --> D["Show stub view with Edit button"]
  D --> E["Click Edit"]
  E --> F["Edit title and text inline"]
  F --> G{"Click Save or Cancel?"}
  G -- Cancel --> D
  G -- Save --> H{"Valid and unchanged by others?"}
  H -- "invalid input" --> I["Show inline error and keep draft"]
  H -- "text changed concurrently" --> J["Show latest saved version and relabel Save to overwrite"]
  H -- "stub started, archived, or frozen" --> K["Keep draft visible read-only with Dismiss"]
  H -- "valid and current" --> L["Save title and text, keep attachments in place, refresh page and sidebar"]
  J --> F
  I --> F
```

### Mockups

- `docs/plans/edit-thread-stub/artifacts/mockup-desktop-view.html` — Thread page unopened stub card in view mode with `Edit` next to `Open and start` and attachments in a muted paragraph (`1280x800`)
- `docs/plans/edit-thread-stub/artifacts/mockup-desktop-edit.html` — Thread page unopened stub card in inline edit mode with `Title`, `Text`, kept-attachments note, `Save`, and `Cancel` (`1280x800`)
- `docs/plans/edit-thread-stub/artifacts/mockup-phone-edit.html` — Thread page unopened stub card in inline edit mode on phone (`390x844`)

### 1. Attachment tracking & single-source context split (`viewer/app/threads.js`, `viewer/app/routes.js`)

1. **Initializing and recording uploaded attachments (`viewer/app/threads.js`, `viewer/app/routes.js`)**:
   - Initialize `stub_attachments: []` on stub creation in both `createThread()` (`viewer/app/threads.js:93`, when `isStub`) and `createStub()` (`viewer/app/threads.js:125`) so every newly created stub starts with explicit attachment tracking and never falls back to the legacy regex parser (literal `[attached: ...]` text in a new stub's initial message remains editable text).
   - In `POST /threads/:id/stub-attachments` (`viewer/app/routes.js:1092`):
     - Keep existing behavior that appends `[attached: <path>]` lines to `thread.context` and clears `saving_files` when `done === true`.
     - If `!Array.isArray(thread.stub_attachments)` (a legacy stub created before `stub_attachments` existed, including one receiving a second upload batch or a `done: true` callback with `paths: []`), seed `thread.stub_attachments` from `stubParts(thread).attachments` first so earlier uploaded paths are never dropped.
     - Push each trimmed path from `body.paths` into `thread.stub_attachments`.

2. **Server-side split/join helpers (`viewer/app/threads.js`)**:
   - Export `stubParts(thread)` returning `{ text, attachments }`:
     - Normalize `thread.context || ''` line endings (`\r\n` → `\n`) into lines.
     - If `Array.isArray(thread.stub_attachments)`:
       - `attachments` is `thread.stub_attachments.slice()`.
       - If `attachments.length === 0`, return `{ text: normalizedContext.trim(), attachments: [] }` without altering internal blank lines in the user's text.
       - Otherwise, remove each recorded path's exact `[attached: <path>]` line from the lines array (matching once per recorded entry, scanning from the end so user-typed text earlier in the message is untouched if it happens to repeat a path), collapsing only blank lines immediately adjacent to a removed attachment line down to at most one blank line (never altering unrelated blank lines inside the user's text), then join remaining lines with `\n` and trim to produce `text`.
     - Else (legacy stub created before `stub_attachments` existed):
       - Scan lines for standalone lines matching `/^\[attached:\s+(.+)\]$/`; collect each captured trimmed path into `attachments`, remove those lines (collapsing only blank lines immediately adjacent to a removed line down to at most one blank line), join remaining lines with `\n`, and trim to produce `text`.
   - Export `joinStubContext(text, attachments)`:
     - `const cleanText = String(text || '').trim();`
     - `const lines = (attachments || []).map((p) => `[attached: ${p}]`).join('\n');`
     - If `!lines`, return `cleanText`; if `!cleanText`, return `lines`.
     - Split `cleanText` into paragraphs on `/\n\n+/` and find the first paragraph whose trimmed text starts with `Added from "` or `Also came up in "` (the attribution boundary from `viewer/app/cards.js:322-323` and `protocol/app/lead.md:1066-1068`).
     - If found at index `idx`, insert `lines` immediately before paragraph `idx` (`[...paragraphs.slice(0, idx), lines, ...paragraphs.slice(idx)].join('\n\n')`), keeping the user's uploaded attachments above any agent attribution paragraphs.
     - Otherwise return `[cleanText, lines].join('\n\n')` (matching `POST /threads/:id/stub-attachments` at `viewer/app/routes.js:1099`).

3. **Expose computed fields on `GET /threads/:id/chat` (`viewer/app/routes.js`)**:
   - In the `thread` object returned by `GET /threads/:id/chat`, when `thread.stub` is true, include `stub_text` and `stub_attachments` computed by `stubParts(thread)`. The browser page uses these directly and never runs its own attachment regex.

### 2. Hub stub update logic (`viewer/app/threads.js`, `viewer/app/hub.js`, `viewer/app/routes.js`, `viewer/app/API.md`)

1. **`updateStub(hub, id, input)` in `viewer/app/threads.js`** (exposed on `hub` in `viewer/app/hub.js` as `updateStub(id, input)` wrapped in `this.withThread(id, () => threads.updateStub(this, id, input))`):
   - Validate request fields:
     - `input` must be an object with `typeof input.title === 'string'` and `typeof input.context === 'string'`; otherwise throw `appError(400, 'title and context must be strings')`.
     - If `input.expected_title !== undefined && typeof input.expected_title !== 'string'` or `input.expected_text !== undefined && typeof input.expected_text !== 'string'`, throw `appError(400, 'invalid expected stub state')`.
   - Load `thread = await hub.thread(id)` (throws `404` if unknown).
   - Check eligibility in order:
     1. `require('./handoff.js').refuseFrozen(hub, thread)` (`409` if handed off / frozen).
     2. If `thread.package_of` → throw `appError(409, 'package parts are managed by the coordinator')`.
     3. If `!isUnopenedStub(hub, thread)` → throw `appError(409, 'this thread is not an unopened stub')`.
   - Optimistic concurrency check:
     - Compute `const latest = stubParts(thread);`
     - Compare against `latest.text` (not raw `thread.context`) so background attachment uploads finishing while the form is open do not cause false-positive conflicts: if `(input.expected_title !== undefined && (thread.title || '') !== input.expected_title)` or `(input.expected_text !== undefined && latest.text !== input.expected_text)`:
       - Return a `409` conflict payload: `{ error: 'this stub changed while you were editing it', detail: 'this stub changed while you were editing it', conflict: true, title: thread.title || '', context: thread.context || '', stub_text: latest.text, stub_attachments: latest.attachments, updated_at: thread.updated_at }` (thrown via an error with `status: 409` and body fields, or handled cleanly in `routes.js`).
   - Validate and normalize `title`:
     - `const existingTitle = typeof thread.title === 'string' ? thread.title : '';`
     - If `input.title === existingTitle` (unchanged title): if `!existingTitle.trim()` (for example, an existing attachment-only stub created without a title), throw `appError(400, 'title is required')`; otherwise keep `nextTitle = existingTitle` verbatim (preserving parent-created titles longer than 80 characters on text-only edits).
     - Otherwise (changed title): collapse newlines and whitespace runs (`input.title.replace(/\s+/g, ' ').trim()`). If empty → throw `appError(400, 'title is required')`. If `nextTitle.length > 80` → throw `appError(400, 'title must be 80 characters or fewer')`.
   - Preserve existing attachments and validate `context`:
     - `const { attachments } = stubParts(thread);`
     - `const incomingText = input.context.trim();`
     - If `!incomingText && !attachments.length && !thread.saving_files` → throw `appError(400, 'a stub needs a message')`.
     - `const combinedContext = joinStubContext(incomingText, attachments);`
   - Persist:
     - `thread.title = nextTitle;`
     - `thread.context = combinedContext;`
     - `thread.stub_attachments = attachments;` (explicitly locks in the attachment list, including `[]` when none exist, so future literal `[attached: ...]` text in the body is never misclassified)
     - `thread.updated_at = new Date().toISOString();`
     - `await hub.save(thread);`
     - Return `{ title: thread.title, context: thread.context, stub_text: incomingText, stub_attachments: attachments, updated_at: thread.updated_at }`.

2. **Route in `viewer/app/routes.js` (`handleThreads`)**:
   - Add `PUT /threads/:id/stub` (`request.method === 'PUT' && bits.length === 3 && bits[2] === 'stub'`).
   - Calls `await hub.updateStub(id, body)`; responds `200` with the saved payload (or `409` with the conflict payload when `conflict: true`).
   - Uses the existing cookie + same-origin browser write boundary in `server.js` / `routes.js` automatically.

3. **API contract (`viewer/app/API.md`)**:
   - Document `PUT /threads/:id/stub` beside `POST /threads/:id/stub-attachments` and `POST /threads/:id/open`:
     - Request: `{title:string, context:string, expected_title?:string, expected_text?:string}`
     - Response: `200 {title, context, stub_text, stub_attachments, updated_at}`; `400` for non-string fields, empty title, changed title >80 characters, or empty text with no attachments or `saving_files`; `404` for unknown thread; `409` for frozen/handed-off threads, package member stubs, threads that are not unopened stubs, or concurrent edits (`conflict: true` with latest `title`, `context`, `stub_text`, `stub_attachments`, `updated_at`).
   - Update `GET /threads/:id/chat` note if needed to mention `stub_text` and `stub_attachments` on stub threads.

4. **Downstream consistency (verified by tests)**:
   - `GET /threads` (full) and `GET /threads/:id/chat` expose the updated `title` and `context` (plus `stub_text` and `stub_attachments` on chat).
   - `GET /threads?view=list` and `GET /boards` expose the updated `title` (neither endpoint exposes `context`).
   - `peers.js` (`session leads`) exposes the updated `title` and `summary` (from `thread.context`).
   - `openStub()` continues to deliver `[wc:context stub]`, the `SAVED_IDEA` line for saved ideas, `thread.context` (with uploaded `[attached: ...]` lines kept above any `Added from` / `Also came up in` paragraphs), and `stubCommits(thread)` unchanged (matching `viewer/test/app-new-stub.test.js:124` and `protocol/app/lead.md:1066-1069`).
   - Historical `stub` cards in a parent thread are untouched.

### 3. Thread page inline stub editor (`viewer/pages/thread.js`, `viewer/pages/thread.css`, `viewer/pages/threads.js`)

Match the layout and visual treatment of the three agreed mockups (`mockup-desktop-view.html`, `mockup-desktop-edit.html`, `mockup-phone-edit.html`).

1. **Sidebar refresh hook (`viewer/pages/threads.js`)**:
   - Register `window.addEventListener('wc-threads-refresh', () => poll());` in `viewer/pages/threads.js` so `thread.js` can trigger an immediate sidebar list refresh after saving a stub edit.

2. **Editable check and local state (`viewer/pages/thread.js`)**:
   - `function canEditStub(t) { return Boolean(t && t.stub && !t.sessions.length && !t.archived && !frozen() && !t.package_of); }`
   - Track local UI state:
     - `stubEditing = false`, `stubSaving = false`, `stubEditError = ''`, `stubEditGen = 0` (incremented on entering edit, cancelling, dismissing recovery, or poll exiting edit so delayed `PUT` responses cannot clobber newer UI state)
     - `stubBase = null` (`{ title, text, attachments }` captured when entering edit mode, used as `expected_title` / `expected_text` and to check whether the draft is dirty)
     - `stubDraft = null` (`{ title, text }` updated on every `input` event)
     - `stubConflict = null` (`{ title, text, addedByPeer }` captured when Save receives a `409` with `conflict: true`)
     - `stubRecovery = null` (`{ reason, title, text }` shown read-only inside `#stub-open` when a dirty draft can no longer be saved because the stub started, archived, or froze while open)

3. **View mode (`renderStub()` when `!stubEditing && !stubRecovery`)**:
   - If `!unopened`, hide `#stub-open` (`stubEl.hidden = true`) and return.
   - Render heading `This thread has not started`.
   - Render main text paragraph (`t.stub_text`, falling back to `t.context || ''` if absent) with `white-space: pre-line` when non-empty.
   - When `Array.isArray(t.stub_attachments) && t.stub_attachments.length > 0`, render a separate muted paragraph (`<p class="dim stub-attach-list">`) listing each `[attached: <path>]` on its own line, matching `mockup-desktop-view.html`.
   - Keep parent link/PR, `saving_files` warning, and package-member notice as today.
   - When `canEditStub(t)` is true, add a secondary `Edit` button inside `.actions` beside `Open and start` (or `Start now anyway`).
   - Clicking `Edit` increments `stubEditGen`, sets `stubEditing = true`, clears `stubEditError`, `stubConflict`, and `stubRecovery`, captures `stubBase = { title: t.title || '', text: t.stub_text ?? (t.context || ''), attachments: Array.isArray(t.stub_attachments) ? t.stub_attachments.slice() : [] }`, initializes `stubDraft = { title: stubBase.title, text: stubBase.text }`, and calls `renderStub()`.

4. **Edit mode (`renderStub()` when `stubEditing && canEditStub(t)`)**:
   - Renders `#stub-open` with the heading `This thread has not started` and `<form class="stub-edit-form" novalidate>`:
     - When `stubConflict` is set, render a compact notice box (`.stub-conflict`) above the fields showing:
       - If `stubConflict.addedByPeer` is true (the latest `stub_text` has more `Added from "` / `Also came up in "` paragraphs than the previous `stubBase.text`): `"Another thread added to this stub while you were editing it. Saving again will discard that addition unless you copy it into your text below."`
       - Otherwise: `"This stub changed while you were editing it. Saving again will overwrite the version below."`
       - Read-only selectable display of the latest saved title and text.
     - `Title` field: `<label for="stub-edit-title">Title</label>` + `<input id="stub-edit-title" type="text">` initialized to `stubDraft.title` (do not use native `required` or `maxlength` that would block custom inline alerts or silently clip a >80-char existing title; enforce rules in submit validation).
     - `Text` field: `<label for="stub-edit-text">Text</label>` + `<textarea id="stub-edit-text" rows="5">` initialized to `stubDraft.text`.
     - Kept-attachments note (rendered only when `stubBase.attachments.length > 0`): `<p class="stub-attach-note dim">` showing `1 attached file will be kept` or `<N> attached files will be kept`.
     - Inline error element (`<p class="card-error" role="alert">` hidden when `stubEditError` is empty).
     - `.actions` row with `Save` (`type="submit"`, class `primary`; label changes to `Save and overwrite` while `stubConflict` is set) and `Cancel` (`type="button"`).
   - **Submit handling**:
     - Prevent default form submission; ignore double-submit while `stubSaving` is true.
     - Client-side validation (matching server rules):
       - Read `rawTitle = stubDraft.title`, `rawText = stubDraft.text`.
       - If `rawTitle !== stubBase.title`: collapse whitespace (`rawTitle.replace(/\s+/g, ' ').trim()`); if empty → show `Title is required` and focus `#stub-edit-title`; if length > 80 → show `Title must be 80 characters or fewer` and focus `#stub-edit-title`.
       - If `rawTitle === stubBase.title` and `!rawTitle.trim()` → show `Title is required` and focus `#stub-edit-title`.
       - If `!rawText.trim() && !stubBase.attachments.length && !t.saving_files` → show `A stub needs a message` and focus `#stub-edit-text`.
     - Capture `const reqGen = stubEditGen;`, set `stubSaving = true`, disable form inputs and buttons while saving.
     - Send `PUT` to `T + '/stub'` with `{ title: rawTitle, context: rawText, expected_title: stubBase.title, expected_text: stubBase.text }` using a `put(path, body)` helper matching `post()` (preserving status and JSON body on error).
     - On `200`: set `stubEditing = false`, `stubSaving = false`, clear `stubEditError`, `stubConflict`, `stubRecovery`, `stubBase`, `stubDraft`, clear `sigs.stub = null` and `sigs.head = null`, call `await poll(true)`, and dispatch `window.dispatchEvent(new Event('wc-threads-refresh'))` (even if `reqGen !== stubEditGen`, because the save succeeded so any recovery banner is stale).
     - On `409` or any other error: if `reqGen !== stubEditGen` (for example, a background poll already moved the form to recovery and the user may have dismissed it), set `stubSaving = false` and ignore the stale response.
     - On `409` with `body.conflict === true` (matching `reqGen`): set `stubSaving = false`; compare attribution paragraph count (`/(?:^|\n\n)(?:Added from|Also came up in) "/g`) between `body.stub_text || ''` and `stubBase.text || ''` to set `addedByPeer`; set `stubConflict = { title: body.title || '', text: body.stub_text ?? (body.context || ''), addedByPeer }`; advance `stubBase = { title: body.title || '', text: body.stub_text ?? (body.context || ''), attachments: Array.isArray(body.stub_attachments) ? body.stub_attachments.slice() : [] }` so clicking `Save and overwrite` overwrites against the latest server state; clear `stubEditError` (the `.stub-conflict` notice carries the explanation); keep `stubEditing = true` and `stubDraft` intact; redraw `#stub-open`.
     - On non-conflict `409` (matching `reqGen`, stub started, archived, frozen, or package): set `stubSaving = false`, `stubEditing = false`, `stubConflict = null`; if the draft is dirty (`stubDraft.title !== stubBase.title || stubDraft.text !== stubBase.text`), set `stubRecovery = { reason: body.detail || body.error || 'This stub can no longer be edited.', title: stubDraft.title, text: stubDraft.text }`; clear `sigs.stub = null`, and call `await poll(true)`.
     - On any other error (`400`, `5xx`, network, matching `reqGen`): set `stubSaving = false`, set `stubEditError`, keep `stubEditing = true` and `stubDraft` intact, and update the inline alert without losing input.
   - **Cancel handling**:
     - Clicking `Cancel` increments `stubEditGen`, clears `stubEditing = false`, `stubEditError = ''`, `stubConflict = null`, `stubBase = null`, `stubDraft = null`, `sigs.stub = null`, calls `renderStub()`, and if a conflict had been shown calls `poll(true)` so view mode reflects the latest server state.

5. **Read-only draft recovery inside `#stub-open` (`viewer/pages/thread.js`, no `thread.html` changes)**:
   - When `stubRecovery` is non-null, `renderStub()` keeps `stubEl.hidden = false` (even after the stub starts, archives, or freezes) and renders `#stub-open` with the reason (`<p class="warn">`), read-only `Title` (`<input readonly>`) and `Text` (`<textarea readonly>`) fields populated with `stubRecovery.title` and `stubRecovery.text` so the user can select and copy their unsaved text, and a single `Dismiss` button (no `Save` button, no `Copy` button).
   - Clicking `Dismiss` increments `stubEditGen`, sets `stubRecovery = null`, `sigs.stub = null`, and calls `renderStub()` (which hides `#stub-open` if the stub is no longer unopened).

6. **Polling stability (`render()` in `viewer/pages/thread.js`)**:
   - Update the stub signature in `render()` to include `[t.stub, t.sessions.length, t.archived, frozen(), Boolean(t.package_of), t.depends_on_parent, t.ready, Boolean(t.saving_files), t.title, t.context, t.parent_pr_url, Boolean(stubRecovery)]`.
   - If `stubEditing` is true and `!canEditStub(t)` (e.g., stub was started, archived, or handed off in another tab):
     - Increment `stubEditGen`.
     - If the draft is dirty (`stubDraft && stubBase && (stubDraft.title !== stubBase.title || stubDraft.text !== stubBase.text)`), populate `stubRecovery` with a plain reason ("This stub can no longer be edited because it was started, archived, or handed off. Your unsaved edits are below.") and the draft's `title` and `text`.
     - Set `stubEditing = false`, `stubSaving = false`, `stubEditError = ''`, `stubConflict = null`, `sigs.stub = null`, and let `renderStub()` render the read-only recovery state.
   - If `stubEditing` is true and `canEditStub(t)` is still true, or if `stubRecovery` is already rendered, skip calling `renderStub()` on background polls so the user's in-progress form inputs, focus, or text selection are never overwritten.

7. **Styling (`viewer/pages/thread.css`)**:
   - Style `.stub-edit-form`, `.stub-field`, `.stub-attach-note`, `.stub-attach-list`, `.stub-conflict`, and responsive `.actions` button layout (`flex: 1; min-height: 44px` on `<= 700px`) using existing `app.css` theme tokens (`--bg`, `--panel`, `--line`, `--ink`, `--dim`, `--accent`, etc.) to match the approved mockups in both dark and light themes.

### 4. User guide (`docs/guide/stubs.md`, `docs/guide/README.md`, shifted `Source:` checks)

Per `CONTRIBUTING.md`:
- Add a section `## Can I edit a saved stub before starting it?` in `docs/guide/stubs.md` explaining that unopened stubs can be edited (title and text) from the stub page using the `Edit` button, that already-attached files stay untouched, and that started threads and package parts cannot be edited this way. Include accurate `Source:` file:line references.
- Add the matching link under `## Stubs and follow-ups` in `docs/guide/README.md`.
- Check all existing `Source:` citations in `docs/guide/` pointing at any file modified by this change (`viewer/app/threads.js`, `viewer/app/routes.js`, `viewer/pages/thread.js`, `viewer/pages/threads.js`, `viewer/pages/thread.css` — note `viewer/pages/thread.html` is unchanged) and update any shifted line numbers in the same change.

### 5. Non-goals

- Editing threads that have already been started, archived, or handed off.
- Editing package member stubs (owned by the package coordinator).
- Adding or removing stub file attachments during editing.
- Changing parent dependency (`depends_on_parent`), project, or machine on a stub.
- Adding Edit shortcuts to the Threads list or Project board.
- Rewriting historical `stub` cards in a parent thread's chat log.

### 6. Validation

Targeted commands (per `AGENTS.md` — whole-suite full run is performed before push):
- **Node API & integration tests (`viewer/test/app-edit-stub.test.js`)**:
  - Covers `PUT /threads/:id/stub` success on saved-idea and parent-created stubs, changed title whitespace collapse and 80-char limit (400 if >80), preserving unchanged >80-char parent-stub titles verbatim, existing attachment-only stub with `title: undefined` submitting `title: ''` rejected with `400` (not `500`), preserving internal blank lines (3+ newlines) on a title-only edit, `stub_attachments: []` initialized on creation so literal `[attached: ...]` text in a newly created saved-idea or parent-created stub is editable and not misclassified as a kept attachment, uploaded `stub_attachments` preserved on edit (both new stubs and legacy stubs without `stub_attachments`, including legacy upload continuation with new paths or `done: true` + `paths: []`), background upload finishing while editing does NOT trigger a false `409` conflict (because `expected_text` compares `stubParts(thread).text`), saved idea with uploaded attachments + `adds_to` attribution paragraph keeping `[attached: ...]` lines above `Added from` after title or text edits, empty text allowed when attachments or `saving_files` exist and rejected with `400` otherwise, `400` validation errors, `404` unknown thread, `409` guards (started, archived, handed-off/frozen, non-stub, package member), `409` optimistic concurrency conflict when an agent `adds_to` or another edit changed the stub text, `openStub()` delivering the updated context (with `SAVED_IDEA`, attachments above attribution paragraphs, and `commits` intact), downstream endpoints (`GET /threads` title + context, `GET /threads?view=list` title, `GET /boards` title, `peers.js` title + summary), and historical parent `stub` card left unchanged.
  - Run: `node --test viewer/test/app-edit-stub.test.js viewer/test/app-new-stub.test.js`
- **Browser end-to-end tests (`viewer/test/app-edit-stub.spec.js`)**:
  - Covers desktop (`1280x800`) and phone (`390x844`) viewports: `Edit` button shown beside `Open and start`, attachment lines rendered in a muted paragraph in view mode, inline edit form saves updated title and text across header/stub card/sidebar list immediately, background poll does not wipe unsaved edits, `Cancel` discards edits, kept-attachments note displays and preserves uploaded attachments on save, blank-title and >80-char-title inline validation alerts fire via custom handler (`novalidate`) without losing input, concurrent `adds_to` conflict shows inline `.stub-conflict` notice naming the other thread's addition and relabels Submit to `Save and overwrite` without losing draft (and `Cancel` shows the latest saved stub), opening/archiving mid-edit keeps `#stub-open` visible read-only with unsaved draft and `Dismiss`, and `Edit` is hidden for package-member stubs and after opening a stub.
  - Run: `npm --prefix viewer run test:browser -- app-edit-stub.spec.js`

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| If a stub has a real uploaded file and a literal `[attached: <exact-uploaded-path>]` line also appears *after* an `Added from` / `Also came up in` attribution paragraph, `stubParts` scanning from the end removes the later duplicate line rather than the earlier upload line. | Rare path: requires an uploaded file's exact generated path to also be typed verbatim as a standalone `[attached: ...]` line after an agent attribution paragraph. | 3 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-02

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Concurrent `adds_to` append while edit form is open is silently overwritten on Save (`viewer/app/cards.js:323`). | upheld | Added optimistic concurrency check (`expected_title`, `expected_context`) returning `409 { conflict: true, ... }` and inline conflict resolution UI (Decision 8, Spec §2.1, §3.4). |
| intent | minor | 80-char editor title cap vs 60-char creation cap (`viewer/app/threads.js:95`). | upheld | Recorded 80-char cap for edited titles as Decision 9 (matching `title` cards at `viewer/app/cards.js:241`), while preserving unchanged >80-char parent-stub titles verbatim. |
| intent | minor | `splitStubContext` regex duplicated between server and client. | upheld | Server computes and returns `stub_text` and `stub_attachments` on `GET /threads/:id/chat`; client runs no regex (Decision 7, Spec §1.3). |
| mechanics | blocking | Saved title not carried into lead's startup context (`viewer/app/threads.js:178`). | declined | `viewer/test/app-new-stub.test.js:124` and `:141` and `protocol/app/lead.md:1069` explicitly contract that `[wc:context stub]` contains only `(saved from the New thread screen)\n` + `thread.context` + commits; `thread.title` is the thread display title on the record and is never injected into the context message. |
| mechanics | major | Save can silently overwrite concurrent tab edit or `adds_to` append. | upheld | Same fix as intent #1: optimistic concurrency check + conflict notice UI (Decision 8, Spec §2.1, §3.4). |
| mechanics | major | Regex treats literal `[attached: ...]` text typed in editor as a saved file. | upheld | Recorded uploaded paths explicitly in `thread.stub_attachments` (with one-time legacy fallback persisted on first edit), so literal text is never misclassified (Decision 7, Spec §1.1–1.2, §2.1). |
| mechanics | major | Saving a text-only change can silently shorten >80-char parent-stub titles, and `truncateTitle` can return 81 chars. | upheld | Unchanged titles are preserved verbatim; changed titles are whitespace-collapsed and rejected with `400` if >80 chars instead of silently truncated (Decision 9, Spec §2.1). |
| mechanics | major | Poll or `409` closing the editor discards everything typed into it. | upheld | Added `#stub-recovery` banner preserving dirty drafts with Copy/Dismiss when a stub becomes uneditable mid-edit (Decision 8, Spec §3.5–3.6). |
| mechanics | minor | Save and `409` recovery should use `poll(true)` rather than `poll()` (`viewer/pages/thread.js:2288`). | upheld | Updated Spec §3.4 to use `poll(true)`. |
| mechanics | minor | Immediate sidebar refresh needs `viewer/pages/threads.js` in scope (`viewer/pages/threads.js:548`). | upheld | Added `viewer/pages/threads.js` to Spec §3.1 with `wc-threads-refresh` event listener. |
| mechanics | minor | Desktop view mockup shows attachment lines in a separate muted paragraph, contradicting single-paragraph Spec text. | upheld | Updated Spec §3.3 to render `stub_attachments` in a separate muted paragraph matching `mockup-desktop-view.html`. |
| mechanics | minor | `required` on title input blocks native submit before inline alert handler runs. | upheld | Updated Spec §3.4 to use `novalidate` on `<form class="stub-edit-form">` and enforce rules in JS. |
| mechanics | minor | Targeted Playwright command should be `npm --prefix viewer run test:browser -- app-edit-stub.spec.js`. | upheld | Updated Spec §6 command. |
| mechanics | minor | `CONTRIBUTING.md:43` also requires updating any shifted `Source:` line citations in `docs/guide/`. | upheld | Added explicit shifted-citation check to Spec §4. |

### Round 2 — 2026-12-02

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 1:**
- Spec §1: Added explicit `thread.stub_attachments` tracking in `POST /threads/:id/stub-attachments`, server-side `stubParts()` with one-time legacy fallback, and `stub_text` / `stub_attachments` on `GET /threads/:id/chat` (eliminating client-side regex).
- Spec §2: Added optimistic concurrency check (`expected_title`, `expected_context` → `409 { conflict: true, ... }`); preserved unchanged titles verbatim and rejected changed titles >80 chars with `400` instead of calling `truncateTitle`.
- Spec §3: Added `wc-threads-refresh` listener in `viewer/pages/threads.js`; matched `mockup-desktop-view.html` muted attachment paragraph in view mode; used `novalidate` on edit form and `poll(true)` on Save/409; added inline conflict resolution UI (`Overwrite with my edits` / `Load latest`) and `#stub-recovery` banner to preserve dirty drafts if a stub becomes uneditable mid-edit.
- Spec §4 & §6: Added shifted `Source:` citation check in `docs/guide/`; fixed targeted Playwright command to `npm --prefix viewer run test:browser -- app-edit-stub.spec.js`; expanded test coverage for all new behaviors.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Two new UI surfaces (`.stub-conflict` two-button box and `#stub-recovery` amber card in `thread.html` with `Copy`/`Dismiss`) are heavier than needed and not in the approved mockups. | upheld | Simplified both states inline inside `#stub-open` (Decision 10, Spec §3.4–3.6): removed `#stub-recovery` from `thread.html`, removed `Copy` and extra conflict buttons; conflict advances `stubBase` and relabels Save to `Save and overwrite`; uneditable-mid-edit keeps `#stub-open` visible read-only with `Dismiss`. |
| intent | minor | Conflict notice does not distinguish an `adds_to` addition from another thread or clearly warn that overwriting discards it. | upheld | Updated `.stub-conflict` in Spec §3.4 to explicitly state when another thread added to the stub and that saving again discards that addition, and relabeled Submit to `Save and overwrite`. |
| mechanics | blocking | `joinStubContext` appends `[attached: ...]` at the end of `context`, moving user upload references below any `Added from` / `Also came up in` attribution paragraph (`protocol/app/lead.md:1066`). | upheld | Updated `joinStubContext` in Spec §1.2 to insert `[attached: ...]` immediately before the first `Added from "` / `Also came up in "` paragraph, and added a test in §6. |
| mechanics | blocking | Spec §2.4 and §6 claim `GET /boards` and `GET /threads?view=list` expose updated summary/context, but they only expose `title`. | upheld | Corrected Spec §2.4 and §6 to assert `title` + `context` on `GET /threads` and `GET /threads/:id/chat`, `title` only on `GET /threads?view=list` and `GET /boards`, and `title` + `summary` on `peers.js`. |
| mechanics | major | Newly created stubs without uploads still enter the legacy attachment regex parser on first edit, misclassifying literal `[attached: ...]` in the original message. | upheld | Initialized `stub_attachments: []` on stub creation in both `createThread()` and `createStub()` (Spec §1.1), and added a test in §6. |
| mechanics | major | Legacy stub receiving an upload batch (or `done: true` with `paths: []`) initializes `stub_attachments` without earlier legacy `[attached: ...]` paths. | upheld | Updated `POST /threads/:id/stub-attachments` in Spec §1.1 to seed `thread.stub_attachments` from `stubParts(thread).attachments` when not yet an array, and added a test in §6. |
| mechanics | minor | Existing attachment-only stub with `title: undefined` submitting `title: ''` hits `undefined.trim()` (`500` instead of `400`). | upheld | Guarded `existingTitle = typeof thread.title === 'string' ? thread.title : ''` in Spec §2.1 and added a test in §6. |
| mechanics | minor | Shifted `Source:` citation check in §4 omitted `viewer/pages/thread.html`. | upheld | Removed the `viewer/pages/thread.html` change entirely (per Decision 10) and aligned Spec §4's file list to all modified files. |

### Round 3 — 2026-12-02

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 2:**
- Spec §1.1: Initialized `stub_attachments: []` on stub creation in `createThread()` and `createStub()`; seeded `thread.stub_attachments` from `stubParts(thread).attachments` in `POST /threads/:id/stub-attachments` when absent (legacy upload continuation).
- Spec §1.2: Updated `joinStubContext` to insert `[attached: ...]` lines immediately before the first `Added from "` / `Also came up in "` paragraph; collapsed 3+ newlines in `stubParts` when removing middle attachment blocks.
- Spec §2.1 & §2.4: Guarded `thread.title === undefined` on unchanged-title check (`400` instead of `500`); aligned downstream endpoint claims (`GET /threads?view=list` and `GET /boards` expose `title` only).
- Spec §3 & Decision 10: Simplified conflict and draft-recovery UI inline inside `#stub-open` (removed `#stub-recovery` from `viewer/pages/thread.html`, removed `Copy` and extra conflict buttons, added explicit `adds_to` warning and `Save and overwrite` submit label on conflict, kept `#stub-open` visible read-only with `Dismiss` when a dirty draft becomes uneditable).
- Spec §4 & §6: Aligned modified file list for shifted `Source:` checks and added tests for all Round 2 fixes.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Comparing `expected_context` against raw `thread.context` triggers a false-positive conflict when background file uploads finish while the edit form is open. | upheld | Switched concurrency check to `expected_text` compared against `stubParts(thread).text` (Spec §2.1, §2.3, §3.4, §6). |
| mechanics | major | Literal `[attached: <path>]` after an attribution paragraph matching a real upload can be removed by `stubParts` scanning from the end. | accepted-risk | Rare path (requires an exact generated upload path to also be typed verbatim as a standalone `[attached: ...]` line after an attribution paragraph); logged in Accepted Risks. |
| mechanics | major | `stubParts` globally collapses `/\n{3,}/g` even with zero attachments, altering internal blank lines on title-only edits. | downgraded | Downgraded to `minor` (collapsing extra blank lines does not lose work or block implementation) and fixed in Spec §1.2 by only removing blank lines adjacent to removed `[attached: ...]` lines. |
| mechanics | major | Late `POST /threads/:id/stub-attachments` appends after an existing `Added from` paragraph rather than before it (`viewer/test/app-new-stub.test.js:91`). | declined | `viewer/test/app-new-stub.test.js:91-101` explicitly tests that `POST /threads/:id/stub-attachments` appends `[attached: /d]` after an `Added from` paragraph; changing that existing upload behavior is out of scope and would break existing tests. |
| mechanics | minor | Delayed `PUT /threads/:id/stub` response can recreate a dismissed recovery panel on `409` or leave recovery visible on `200`. | upheld | Added `stubEditGen` guard in Spec §3.2–3.6 so `200` clears any stale recovery banner and stale `409`/error responses are ignored. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Hub stub attachment tracking, `PUT /threads/:id/stub`, `GET /threads/:id/chat` computed fields, `API.md`, and Node tests | `viewer/app/threads.js`, `viewer/app/hub.js`, `viewer/app/routes.js`, `viewer/app/API.md`, `viewer/test/app-edit-stub.test.js` | standard / gpt-6.1-terra | `wc-87566a859b83-worker` | `node --test viewer/test/app-edit-stub.test.js viewer/test/app-new-stub.test.js` | done |
| T2 | Thread page inline stub editor, sidebar refresh hook, styles matching mockups, and Playwright E2E tests | `viewer/pages/thread.js`, `viewer/pages/thread.css`, `viewer/pages/threads.js`, `viewer/test/app-edit-stub.spec.js` | standard / gpt-6.1-terra | `wc-87566a859b83-worker-2` | `npm --prefix viewer run test:browser -- app-edit-stub.spec.js` | done |
| T3 | User guide update (`docs/guide/stubs.md`, `docs/guide/README.md`) and script-driven remap of shifted `Source:` citations | `docs/guide/` | standard / gpt-6.1-terra | `wc-87566a859b83-worker-3` | citation check script + `git diff docs/guide/` | done |

## Log

- 2026-12-02: IDEA.md confirmed. Created PLAN.md and checked `session leads` (two active threads in this project: `fd891ce1f25f` Project board search and quick manage, `11c3c30baf51` Auto-place threads into groups; no overlap with stub editing on the stub page).
- 2026-12-02: All planning questions and Watch List items settled; mockups approved and designer stopped. Second `session leads` check showed the same two non-overlapping threads. Set `status: ready-for-review` and launched Round 1 review.
- 2026-12-02: Triaged Round 1 (13 upheld, 1 declined with code/test evidence). Updated Spec, Decisions 7–9, and launched Round 2 review.
- 2026-12-02: Triaged Round 2 (8 upheld). Updated Spec, Decision 10, and launched Round 3 review.
- 2026-12-02: Triaged Round 3 (2 minor upheld, 1 downgraded to minor and fixed, 1 rare-path accepted-risk, 1 declined with test evidence — round clean). Added Spec Mermaid flow diagram and set `status: approved`.
- 2026-12-02 — Choice: T1, `viewer/app/threads.js`: remove legacy attachment lines from the end after collecting their positions, preserving their original order while avoiding index shifts from blank-line collapse.
- 2026-12-02 — Choice: T1, `viewer/test/app-edit-stub.test.js`: group the numbered cases into integration tests sharing isolated server fixtures, plus a focused split/join helper test.
- 2026-12-02 — T1 accepted (band: scout): merged `wc-87566a859b83-w1`, all 16 Node tests in `app-edit-stub.test.js` and `app-new-stub.test.js` pass.
- 2026-12-02 — Choice: T2, `viewer/test/app-edit-stub.spec.js`: used direct persisted-state mutation for the concurrent attribution and archive scenarios to exercise polling and conflict behavior without depending on another thread's lifecycle.
- 2026-12-02 — Choice: T2, `viewer/pages/thread.js`: displayed the latest conflict title as selectable bold text and latest message as a selectable pre-wrapped paragraph.
- 2026-12-02 — Choice: T2, `viewer/pages/thread.css`: used a decorative attachment glyph in the kept-files note to match the mockup.
- 2026-12-02 — T2 accepted (band: scout): posted 3 Built-vs-Mockup image cards, merged `wc-87566a859b83-w2`, all 7 Playwright tests in `app-edit-stub.spec.js` pass.
- 2026-12-02 — Choice: T3, `docs/guide/stubs.md`: placed the new answer before deferred work and used the requested level-two heading, although surrounding questions use level-three headings.
- 2026-12-02 — Choice: T3, `docs/guide/`: retained exact mechanically mapped lines for inherited citations rather than substituting different source locations.
- 2026-12-02 — T3 accepted (band: scout): merged `wc-87566a859b83-w3`, 119 existing citations checked with 0 unremapped shifts, new guide entry and README link added.
- 2026-12-02: All implementation tasks done; wrote `COMPLETION.md` and set `status: verifying`.
- 2026-12-02: Cross-family verification passed with 0 gaps and pre-push full run completed (`6a71e0db3`). Set `status: done` for push and PR.
